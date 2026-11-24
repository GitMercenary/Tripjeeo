-- 0020_hold_cap_per_room_type.sql: unpaid holds can never take every room of a room type.
-- Before: caps were per visitor (0016) and per phone. Many visitors (other networks, bots) could still hold
-- every room for 10 minutes, again and again, and the resort looked sold out to real guests.
-- Now: on each night, rooms in live unpaid website holds may use at most half of a room type (rounded up:
-- 24 rooms -> 12, 1 room -> 1). Paid bookings, the hotel's blocks and the sheet are never capped.
-- Checked under the same room lock the hold uses, so two checkouts at once can't both pass.

-- THE setting: share of a room type that unpaid holds may take. Change it here only.
create or replace function public.max_unpaid_rooms(p_room_count integer) returns integer
language sql immutable as $$ select ceil(greatest(p_room_count, 0) * 0.5)::integer $$;

-- Most rooms of this type held unpaid (live hold) on any one night in [p_from, p_to).
create or replace function public.live_unpaid_held_rooms(p_room_type_id uuid, p_from date, p_to date) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(max(n), 0)::integer from (
    select sum(h.rooms) n
      from generate_series(p_from, p_to - 1, interval '1 day') d
      join public.holds h on h.room_type_id = p_room_type_id
                         and h.from_date <= d::date and h.to_date > d::date
     where h.status = 'active' and h.expires_at > now()
     group by d
  ) x
$$;
revoke all on function public.live_unpaid_held_rooms(uuid, date, date) from public, anon, authenticated;
grant execute on function public.live_unpaid_held_rooms(uuid, date, date) to service_role;

create or replace function public.website_checkout(
  p_hotel_id uuid, p_check_in date, p_check_out date, p_items jsonb, p_guest jsonb,
  p_adults integer, p_children integer, p_arrival_window text, p_notes text, p_max_pending integer,
  p_ip text, p_max_rooms_per_ip integer
) returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone   text := p_guest->>'phone';
  v_ip_hash text := md5('dandeli-ip:' || coalesce(p_ip, 'unknown'));
  v_rooms   integer;
  v_same    public.bookings;
  v_new     public.bookings;
  v_ids     uuid[];
  v_over    boolean;
begin
  -- Same order everywhere (visitor, then phone, then room types by id) so two checkouts can't deadlock.
  perform pg_advisory_xact_lock(hashtext('website_checkout_ip:' || v_ip_hash));
  perform pg_advisory_xact_lock(hashtext('website_checkout:' || coalesce(v_phone, '')));

  select b.* into v_same
    from public.live_pending_bookings(v_phone) b
    join public.guests g on g.id = b.guest_id
   where lower(btrim(g.full_name)) = lower(btrim(p_guest->>'full_name'))
     and b.source = 'website'
     and b.hotel_id = p_hotel_id and b.check_in = p_check_in and b.check_out = p_check_out
     and b.adults = p_adults and b.children = p_children
     and (select coalesce(jsonb_agg(jsonb_build_object('t', i.room_type_id, 'r', i.rooms) order by i.room_type_id), '[]')
            from public.booking_items i where i.booking_id = b.id)
       = (select coalesce(jsonb_agg(jsonb_build_object('t', (x->>'room_type_id')::uuid, 'r', (x->>'rooms')::integer) order by (x->>'room_type_id')::uuid), '[]')
            from jsonb_array_elements(p_items) x)
   order by b.created_at desc
   limit 1;
  if found then return v_same; end if;

  if public.live_pending_for_phone(v_phone) >= p_max_pending then
    raise exception 'too_many_pending' using errcode = 'P0001';
  end if;

  select coalesce(sum((x->>'rooms')::integer), 0) into v_rooms from jsonb_array_elements(p_items) x;
  if public.live_held_rooms_for_ip(v_ip_hash) + v_rooms > p_max_rooms_per_ip then
    raise exception 'too_many_pending' using errcode = 'P0001';
  end if;

  -- Per room type cap, under the room lock (create_pending_booking takes the same lock again: same transaction).
  select array_agg(distinct (x->>'room_type_id')::uuid) into v_ids from jsonb_array_elements(p_items) x;
  if p_check_in is not null and p_check_out > p_check_in and v_ids is not null then
    perform public.lock_room_types(v_ids);
    select bool_or(public.live_unpaid_held_rooms(rt.id, p_check_in, p_check_out) + w.rooms > public.max_unpaid_rooms(rt.room_count))
      into v_over
      from (select (x->>'room_type_id')::uuid id, sum((x->>'rooms')::integer) rooms
              from jsonb_array_elements(p_items) x group by 1) w
      join public.room_types rt on rt.id = w.id;
    if v_over then raise exception 'rooms_being_paid' using errcode = 'P0001'; end if;
  end if;

  v_new := public.create_pending_booking(p_hotel_id, p_check_in, p_check_out, p_items, p_guest,
    p_adults, p_children, 'website', p_arrival_window, p_notes, null);
  update public.bookings set checkout_ip_hash = v_ip_hash where id = v_new.id returning * into v_new;
  return v_new;
end $$;
revoke all on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) from public, anon, authenticated;
grant execute on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) to service_role;

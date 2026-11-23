-- Free room holds: cap the rooms one visitor can hold without paying.
-- Before: the phone number is not verified, so one visitor could make 8 checkouts × 10 rooms with made-up
-- numbers = ~80 rooms held for 10 minutes, and resorts looked sold out.
-- Now: rooms in live unpaid holds are counted per visitor (the hosting platform's client address, stored
-- only as a hash), and a checkout that would go over the cap is refused with too_many_pending.
-- The checkout is the same as before otherwise (repeat check, per-phone cap, create_pending_booking).

alter table public.bookings add column if not exists checkout_ip_hash text;
create index if not exists bookings_checkout_ip_hash_pending
  on public.bookings (checkout_ip_hash) where status = 'pending_payment';

-- Rooms this visitor holds right now in unpaid website bookings whose hold is still running.
create or replace function public.live_held_rooms_for_ip(p_ip_hash text) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(h.rooms), 0)::integer
    from public.bookings b
    join public.holds h on h.booking_id = b.id
   where b.checkout_ip_hash = p_ip_hash
     and b.status = 'pending_payment'
     and h.status = 'active' and h.expires_at > now()
$$;
revoke all on function public.live_held_rooms_for_ip(text) from public, anon, authenticated;
grant execute on function public.live_held_rooms_for_ip(text) to service_role;

drop function if exists public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer);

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
begin
  -- Same order everywhere (visitor, then phone) so two checkouts can't deadlock.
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

  v_new := public.create_pending_booking(p_hotel_id, p_check_in, p_check_out, p_items, p_guest,
    p_adults, p_children, 'website', p_arrival_window, p_notes, null);
  update public.bookings set checkout_ip_hash = v_ip_hash where id = v_new.id returning * into v_new;
  return v_new;
end $$;
revoke all on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) from public, anon, authenticated;
grant execute on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) to service_role;

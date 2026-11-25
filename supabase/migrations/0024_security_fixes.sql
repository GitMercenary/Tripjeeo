-- 0024_security_fixes.sql: fixes from the security test (Test 4).
-- 1. website_checkout(): a repeat checkout gets the existing unpaid booking (and its secret link) back ONLY when
--    it comes from the same browser (a random checkout key the browser keeps). Someone who knows a guest's
--    name, phone and stay can no longer get that guest's booking link by sending the same checkout.
-- 2. nightly_prices / quote_paise: no longer callable by logged-in users directly (the hotel desk could read
--    other hotels' prices); the guest pages and checkout use them inside the server's own functions.

alter table public.bookings add column if not exists checkout_key uuid;
-- The key is never shown to staff (like access_token).
revoke select (checkout_key) on public.bookings from authenticated;

drop function if exists public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer);
create or replace function public.website_checkout(
  p_hotel_id uuid, p_check_in date, p_check_out date, p_items jsonb, p_guest jsonb,
  p_adults integer, p_children integer, p_arrival_window text, p_notes text, p_max_pending integer,
  p_ip text, p_max_rooms_per_ip integer, p_checkout_key uuid default null
) returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone   text := p_guest->>'phone';
  v_ip_hash text := md5('dandeli-ip:' || coalesce(p_ip, 'unknown'));
  v_rooms   integer;
  v_same    public.bookings;
  v_new     public.bookings;
  v_ids     uuid[];
  v_w       record;
begin
  -- Same order everywhere (visitor, then phone, then room types by id) so two checkouts can't deadlock.
  perform pg_advisory_xact_lock(hashtext('website_checkout_ip:' || v_ip_hash));
  perform pg_advisory_xact_lock(hashtext('website_checkout:' || coalesce(v_phone, '')));

  select b.* into v_same
    from public.live_pending_bookings(v_phone) b
    join public.guests g on g.id = b.guest_id
   where p_checkout_key is not null and b.checkout_key = p_checkout_key  -- only the browser that made it
     and lower(btrim(g.full_name)) = lower(btrim(p_guest->>'full_name'))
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
    raise exception 'too_many_rooms_held' using errcode = 'P0001';
  end if;

  -- Per room type, under the room lock (create_pending_booking takes the same lock again: same transaction).
  select array_agg(distinct (x->>'room_type_id')::uuid) into v_ids from jsonb_array_elements(p_items) x;
  if p_check_in is not null and p_check_out > p_check_in and v_ids is not null then
    perform public.lock_room_types(v_ids);
    for v_w in
      select rt.id, rt.room_count, w.rooms from (
        select (x->>'room_type_id')::uuid id, sum((x->>'rooms')::integer) rooms from jsonb_array_elements(p_items) x group by 1) w
      join public.room_types rt on rt.id = w.id
    loop
      if public.available_rooms(v_w.id, p_check_in, p_check_out) < v_w.rooms then
        raise exception 'not_available' using errcode = 'P0001';
      end if;
      if v_w.rooms > public.max_unpaid_rooms(v_w.room_count) then
        raise exception 'rooms_limit' using errcode = 'P0001';
      end if;
      if public.live_unpaid_held_rooms(v_w.id, p_check_in, p_check_out) + v_w.rooms > public.max_unpaid_rooms(v_w.room_count) then
        raise exception 'rooms_being_paid' using errcode = 'P0001';
      end if;
    end loop;
  end if;

  v_new := public.create_pending_booking(p_hotel_id, p_check_in, p_check_out, p_items, p_guest,
    p_adults, p_children, 'website', p_arrival_window, p_notes, null);
  update public.bookings set checkout_ip_hash = v_ip_hash, checkout_key = p_checkout_key where id = v_new.id returning * into v_new;
  return v_new;
end $$;
revoke all on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer, uuid) to service_role;

revoke execute on function public.nightly_prices(uuid, date, date) from public, anon, authenticated;
revoke execute on function public.quote_paise(uuid, date, date, integer) from public, anon, authenticated;
grant execute on function public.nightly_prices(uuid, date, date) to service_role;
grant execute on function public.quote_paise(uuid, date, date, integer) to service_role;

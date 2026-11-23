-- Website checkout, one at a time per phone number.
-- A double-click (or a retry after a slow network) sends the same checkout twice. Instead of a second held
-- booking, the guest gets back their own unpaid booking: same phone, same name, same stay, same dates,
-- same rooms, hold still running. The per-phone cap on unpaid bookings is checked under the same lock, so
-- two requests at the same moment can't both slip past it.
-- One definition of "this phone's unpaid bookings that still hold rooms", used by the cap and the repeat check.
create or replace function public.live_pending_bookings(p_phone text) returns setof public.bookings
language sql stable security definer set search_path = public, pg_temp as $$
  select b.*
    from public.bookings b
    join public.guests g on g.id = b.guest_id
   where g.phone = p_phone
     and b.status = 'pending_payment'
     and exists (select 1 from public.holds h where h.booking_id = b.id and h.status = 'active' and h.expires_at > now())
$$;

create or replace function public.live_pending_for_phone(p_phone text) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::integer from public.live_pending_bookings(p_phone)
$$;

create or replace function public.website_checkout(
  p_hotel_id uuid, p_check_in date, p_check_out date, p_items jsonb, p_guest jsonb,
  p_adults integer, p_children integer, p_arrival_window text, p_notes text, p_max_pending integer
) returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := p_guest->>'phone';
  v_same  public.bookings;
begin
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

  return public.create_pending_booking(p_hotel_id, p_check_in, p_check_out, p_items, p_guest,
    p_adults, p_children, 'website', p_arrival_window, p_notes, null);
end $$;
revoke all on function public.live_pending_bookings(text) from public, anon, authenticated;
grant execute on function public.live_pending_bookings(text) to service_role;
revoke all on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer) from public, anon, authenticated;
grant execute on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer) to service_role;

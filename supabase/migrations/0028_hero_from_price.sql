-- 0028_hero_from_price.sql: the "Riverside stays from ₹… a night" price on the home page.
-- The cheapest weekday price of a bookable ROOM (sleeps 2 or more) in a live stay. Dorm beds (max_guests = 1) are left
-- out, so the headline price never reads as a hostel bed. Falls back to the cheapest bed when a stay has only beds.
create or replace function public.guest_from_price() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with live as (
    select r.weekday_price_paise as price, r.max_guests
      from public.room_types r join public.hotels h on h.id = r.hotel_id
     where h.status = 'live' and r.is_active and r.room_count > 0
  )
  select coalesce(
    (select jsonb_build_object('price_paise', min(price), 'unit', 'room') from live where max_guests > 1 having count(*) > 0),
    (select jsonb_build_object('price_paise', min(price), 'unit', 'bed') from live having count(*) > 0))
$$;
revoke execute on function public.guest_from_price() from public, anon, authenticated;
grant execute on function public.guest_from_price() to service_role;

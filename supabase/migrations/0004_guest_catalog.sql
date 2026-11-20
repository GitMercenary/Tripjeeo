-- 0004_guest_catalog.sql: read functions for the guest website.
-- One round trip per page, price and availability computed here (never in the browser, never in JS).
-- Server-only: called with the service role. Guests still never query tables.
-- Never returned to guests: contact_phone, commission_pct, lat/lng (exact pin is shared after booking).

-- Dates a guest may search / book: in the future, check-out after check-in, 30 nights at most.
create or replace function public.guest_dates_ok(p_from date, p_to date) returns boolean
language sql stable as $$
  select p_from is not null and p_to is not null
     and p_to > p_from and p_to - p_from <= 30 and p_from >= public.today_ist()
$$;

-- Home / search. Without valid dates: every live resort with a "from" price.
-- With dates: the cheapest way to fit the party in ONE room type (need = rooms needed for p_guests),
-- total for the whole stay, and sold_out when no room type can take them.
create or replace function public.guest_search(p_from date default null, p_to date default null, p_guests integer default 2)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with q as (
    select public.guest_dates_ok(p_from, p_to) as dated, least(greatest(coalesce(p_guests, 2), 1), 60) as guests
  ),
  rt as (
    select r.hotel_id, r.id, r.weekday_price_paise,
           ceil(q.guests::numeric / r.max_guests)::integer as need,
           case when q.dated then public.available_rooms(r.id, p_from, p_to) end as free
      from public.room_types r cross join q
     where r.is_active and r.room_count > 0
  ),
  per as (
    select h.id, h.slug, h.name, h.area, h.amenities, h.photos,
           min(rt.weekday_price_paise) as from_paise,
           min(public.quote_paise(rt.id, p_from, p_to, rt.need)) filter (where rt.free >= rt.need) as total_paise,
           coalesce(sum(rt.free), 0)::integer as rooms_left
      from public.hotels h join rt on rt.hotel_id = h.id
     where h.status = 'live'
     group by h.id
  )
  select jsonb_build_object(
    'dated', q.dated,
    'nights', case when q.dated then p_to - p_from end,
    'guests', q.guests,
    'hotels', coalesce((
      select jsonb_agg(jsonb_build_object(
               'slug', per.slug, 'name', per.name, 'area', per.area,
               'amenities', to_jsonb(per.amenities), 'photo', per.photos -> 0,
               'from_paise', per.from_paise,
               'total_paise', per.total_paise,
               'rooms_left', case when q.dated then per.rooms_left end,
               'sold_out', q.dated and per.total_paise is null)
             order by (q.dated and per.total_paise is null), per.total_paise, per.from_paise, per.name)
        from per), '[]'::jsonb))
  from q
$$;

-- Resort page. null = not found / not live (the page shows 404).
-- Per room type: free rooms for every night of the stay, and the price of ONE room for the whole stay.
create or replace function public.guest_stay(p_slug text, p_from date default null, p_to date default null, p_guests integer default 2)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with q as (
    select public.guest_dates_ok(p_from, p_to) as dated, least(greatest(coalesce(p_guests, 2), 1), 60) as guests
  )
  select jsonb_build_object(
    'id', h.id, 'slug', h.slug, 'name', h.name, 'area', h.area, 'description', h.description,
    'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI'),
    'amenities', to_jsonb(h.amenities), 'cancellation_policy', h.cancellation_policy,
    'house_rules', h.house_rules, 'photos', h.photos,
    'dated', q.dated, 'nights', case when q.dated then p_to - p_from end, 'guests', q.guests,
    'room_types', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'name', r.name, 'description', r.description, 'max_guests', r.max_guests,
               'meals', r.meals, 'photos', r.photos,
               'weekday_price_paise', r.weekday_price_paise, 'weekend_price_paise', r.weekend_price_paise,
               'need', ceil(q.guests::numeric / r.max_guests)::integer,
               'free', case when q.dated then public.available_rooms(r.id, p_from, p_to) end,
               'stay_paise', case when q.dated then public.quote_paise(r.id, p_from, p_to, 1) end)
             order by r.sort_order, r.name)
        from public.room_types r
       where r.hotel_id = h.id and r.is_active and r.room_count > 0), '[]'::jsonb))
  from public.hotels h cross join q
 where h.slug = p_slug and h.status = 'live'
$$;

-- Checkout summary. Same price functions create_pending_booking() locks in, so what the guest sees is what
-- they pay. p_items: [{"room_type_id": "...", "rooms": 1}, ...]
create or replace function public.guest_quote(p_hotel_id uuid, p_from date, p_to date, p_items jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_hotel public.hotels;
  v_lines jsonb;
begin
  if not public.guest_dates_ok(p_from, p_to) then raise exception 'invalid_dates' using errcode = 'P0001'; end if;
  select * into v_hotel from public.hotels where id = p_hotel_id and status = 'live';
  if not found then raise exception 'hotel_not_live' using errcode = 'P0001'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_rooms' using errcode = 'P0001';
  end if;

  select jsonb_agg(jsonb_build_object(
           'room_type_id', r.id, 'name', r.name, 'meals', r.meals, 'max_guests', r.max_guests, 'rooms', i.rooms,
           'price_paise', public.quote_paise(r.id, p_from, p_to, i.rooms),
           'free', public.available_rooms(r.id, p_from, p_to),
           'nightly', (select jsonb_agg(jsonb_build_object('night', n.night, 'price_paise', n.price_paise) order by n.night)
                         from public.nightly_prices(r.id, p_from, p_to) n))
         order by r.sort_order, r.name)
    into v_lines
    from (select (e ->> 'room_type_id')::uuid as rt, (e ->> 'rooms')::integer as rooms
            from jsonb_array_elements(p_items) e) i
    join public.room_types r on r.id = i.rt and r.hotel_id = p_hotel_id and r.is_active
   where i.rooms between 1 and 20;
  if v_lines is null or jsonb_array_length(v_lines) <> jsonb_array_length(p_items) then
    raise exception 'invalid_room_type' using errcode = 'P0001';
  end if;

  return jsonb_build_object(
    'hotel', jsonb_build_object(
      'id', v_hotel.id, 'slug', v_hotel.slug, 'name', v_hotel.name, 'area', v_hotel.area,
      'check_in_time', to_char(v_hotel.check_in_time, 'HH24:MI'),
      'check_out_time', to_char(v_hotel.check_out_time, 'HH24:MI'),
      'cancellation_policy', v_hotel.cancellation_policy),
    'check_in', p_from, 'check_out', p_to, 'nights', p_to - p_from,
    'lines', v_lines,
    'total_paise', (select sum((l ->> 'price_paise')::integer) from jsonb_array_elements(v_lines) l),
    'capacity', (select sum((l ->> 'rooms')::integer * (l ->> 'max_guests')::integer) from jsonb_array_elements(v_lines) l));
end $$;

-- Booking page. Access = code + the secret token from the booking link. null = no such booking.
create or replace function public.guest_booking(p_code text, p_token uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'status', b.status, 'check_in', b.check_in, 'check_out', b.check_out,
    'nights', b.check_out - b.check_in, 'adults', b.adults, 'children', b.children,
    'arrival_window', b.arrival_window, 'total_paise', b.total_paise, 'paid_paise', b.paid_paise,
    'guest_name', g.full_name,
    'hold_expires_at', (select min(ho.expires_at) from public.holds ho where ho.booking_id = b.id and ho.status = 'active'),
    'hold_live', exists (select 1 from public.holds ho
                          where ho.booking_id = b.id and ho.status = 'active' and ho.expires_at > now()),
    'hotel', jsonb_build_object(
      'name', h.name, 'slug', h.slug, 'area', h.area,
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI'),
      'cancellation_policy', h.cancellation_policy,
      'maps_url', case when b.status in ('confirmed', 'checked_in') then h.maps_url end),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('name', r.name, 'rooms', bi.rooms, 'price_paise', bi.price_paise, 'meals', r.meals)
                       order by r.sort_order, r.name)
        from public.booking_items bi join public.room_types r on r.id = bi.room_type_id
       where bi.booking_id = b.id), '[]'::jsonb))
  from public.bookings b
  join public.hotels h on h.id = b.hotel_id
  join public.guests g on g.id = b.guest_id
 where b.code = p_code and b.access_token = p_token
$$;

-- Checkout: remember which payment order belongs to a pending booking. Set once, never changed.
create or replace function public.attach_payment_order(p_booking_id uuid, p_order_id text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.bookings set razorpay_order_id = p_order_id
   where id = p_booking_id and status = 'pending_payment' and razorpay_order_id is null;
  return found;
end $$;

-- Search and the availability grid filter by date range; these keep the per-night counts on indexes.
create index if not exists booking_items_rt_booking_idx on public.booking_items(room_type_id, booking_id);
create index if not exists hotels_live_idx on public.hotels(slug) where status = 'live';

revoke execute on function
  public.guest_dates_ok(date, date),
  public.guest_search(date, date, integer),
  public.guest_stay(text, date, date, integer),
  public.guest_quote(uuid, date, date, jsonb),
  public.guest_booking(text, uuid),
  public.attach_payment_order(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.guest_dates_ok(date, date),
  public.guest_search(date, date, integer),
  public.guest_stay(text, date, date, integer),
  public.guest_quote(uuid, date, date, jsonb),
  public.guest_booking(text, uuid),
  public.attach_payment_order(uuid, text)
to service_role;

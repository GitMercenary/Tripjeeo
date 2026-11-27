-- Guest messages after a booking can carry the resort's map link: notify_data now also returns the resort's
-- maps_url and lat/lng (the app picks the owner's own link first, else builds one from the pin).

create or replace function public.notify_data(p_order_id text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'token', b.access_token, 'check_in', b.check_in, 'check_out', b.check_out,
    'total_paise', b.total_paise, 'paid_paise', b.paid_paise, 'car_request', b.car_request,
    'hotel', jsonb_build_object('name', h.name, 'area', h.area, 'maps_url', h.maps_url, 'lat', h.lat, 'lng', h.lng),
    'guest', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('name', r.name, 'rooms', bi.rooms) order by r.sort_order, r.name)
                         from public.booking_items bi join public.room_types r on r.id = bi.room_type_id
                        where bi.booking_id = b.id), '[]'::jsonb),
    'desk_phones', coalesce((select jsonb_agg(p.phone) from public.profiles p
                              where p.hotel_id = b.hotel_id and p.is_active and p.phone is not null), '[]'::jsonb))
    from public.bookings b
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id
   where b.razorpay_order_id = p_order_id
$$;

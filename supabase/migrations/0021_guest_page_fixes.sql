-- 0021_guest_page_fixes.sql: fixes from the full website test (Test 1).
-- 1. guest_booking(): also the payment date + short payment id, guest phone and the refund, so the receipt
--    and booking page stay right after a cancel request, a cancellation or a refund.
-- 2. guest_request_cancel(): the booking is checked before the reason (a wrong link gets "not found").
-- 3. guest_add_request(): fields checked before "already requested"; a booking with a cancel request
--    gets its own answer; bike days can't go past the stay (nights + 1).
-- 4. website_checkout(): the 10-rooms-per-visitor cap gets its own code, too_many_rooms_held.
-- 5. notify_data_by_id() / notify_data_by_code(): what the guest cancel + refund messages need.

create or replace function public.guest_booking(p_code text, p_token uuid)
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'status', b.status, 'check_in', b.check_in, 'check_out', b.check_out,
    'nights', b.check_out - b.check_in, 'adults', b.adults, 'children', b.children,
    'arrival_window', b.arrival_window, 'total_paise', b.total_paise, 'paid_paise', b.paid_paise,
    'paid_at', b.paid_at,
    'payment_ref', case when b.razorpay_payment_id is not null then right(b.razorpay_payment_id, 8) end,
    'guest_name', g.full_name, 'guest_phone', g.phone,
    'hold_expires_at', (select min(ho.expires_at) from public.holds ho where ho.booking_id = b.id and ho.status = 'active'),
    'hold_live', exists (select 1 from public.holds ho
                          where ho.booking_id = b.id and ho.status = 'active' and ho.expires_at > now()),
    -- The refund that counts: one already sent, else one being sent, else a failed one (newest first in each).
    'refund', (select jsonb_build_object('amount_paise', r.amount_paise, 'status', r.status,
                                         'created_at', r.created_at, 'processed_at', r.processed_at)
                 from public.refunds r where r.booking_id = b.id and r.amount_paise > 0 and r.status <> 'not_applicable'
                order by case r.status when 'processed' then 0 when 'pending' then 1 else 2 end, r.created_at desc limit 1),
    'hotel', jsonb_build_object(
      'name', h.name, 'slug', h.slug, 'area', h.area,
      'check_in_time', to_char(h.check_in_time, 'HH24:MI'), 'check_out_time', to_char(h.check_out_time, 'HH24:MI'),
      'cancellation_policy', h.cancellation_policy,
      'maps_url', case when b.status in ('confirmed', 'checked_in', 'cancel_requested') then h.maps_url end),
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

create or replace function public.guest_request_cancel(p_code text, p_token uuid, p_reason text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where code = p_code and access_token = p_token;
  if not found then return 'not_found'; end if;
  if b.status = 'cancel_requested' then return 'already_requested'; end if;
  if b.status not in ('confirmed', 'checked_in') then return 'cannot_cancel'; end if;
  if p_reason is null or length(btrim(p_reason)) = 0 then return 'bad_reason'; end if;
  if length(btrim(p_reason)) > 300 then return 'too_long'; end if;
  perform public.request_cancel(b.id, 'Guest: ' || btrim(p_reason));
  return 'ok';
end $$;
revoke all on function public.guest_request_cancel(text, uuid, text) from public, anon, authenticated;
grant execute on function public.guest_request_cancel(text, uuid, text) to service_role;

create or replace function public.guest_add_request(p_code text, p_token uuid, p_kind text, p_details jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b      public.bookings;
  v_seats integer;
  v_bikes integer;
  v_days  integer;
  v_from  text := btrim(coalesce(p_details->>'from', ''));
  v_when  text := btrim(coalesce(p_details->>'when', ''));
  v_pick  text := btrim(coalesce(p_details->>'pickup', ''));
begin
  if p_kind not in ('car', 'bike') then return 'bad_kind'; end if;
  select * into b from public.bookings where code = p_code and access_token = p_token for update;
  if not found then return 'not_found'; end if;
  if b.status = 'cancel_requested' then return 'cancel_requested'; end if;
  if b.status not in ('confirmed', 'checked_in') then return 'not_confirmed'; end if;

  if p_kind = 'car' then
    begin v_seats := (p_details->>'seats')::integer; exception when others then v_seats := null; end;
    if v_seats is null or v_seats not in (5, 7) then return 'bad_seats'; end if;
    if v_from = '' then return 'bad_from'; end if;
    if length(v_from) > 80 or length(v_when) > 60 then return 'too_long'; end if;
    if b.car_request is not null then return 'already_requested'; end if;
    update public.bookings set car_request = jsonb_build_object('seats', v_seats, 'from', v_from, 'when', v_when, 'at', now()) where id = b.id;
  else
    begin v_bikes := (p_details->>'bikes')::integer; exception when others then v_bikes := null; end;
    begin v_days := (p_details->>'days')::integer; exception when others then v_days := null; end;
    if v_bikes is null or v_bikes not between 1 and 10 then return 'bad_bikes'; end if;
    -- A bike for at most the days of the stay: arrival day to departure day.
    if v_days is null or v_days < 1 or v_days > (b.check_out - b.check_in) + 1 then return 'bad_days'; end if;
    if length(v_pick) > 60 then return 'too_long'; end if;
    if b.bike_request is not null then return 'already_requested'; end if;
    update public.bookings set bike_request = jsonb_build_object('bikes', v_bikes, 'days', v_days, 'pickup', v_pick, 'at', now()) where id = b.id;
  end if;
  return 'ok';
end $$;
revoke all on function public.guest_add_request(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.guest_add_request(text, uuid, text, jsonb) to service_role;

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
    raise exception 'too_many_rooms_held' using errcode = 'P0001';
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

-- Guest messages after a cancel request or a cancellation. By booking id (owner's cancel) or by code (guest's request).
create or replace function public.notify_data_by_id(p_booking_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'token', b.access_token, 'check_in', b.check_in, 'check_out', b.check_out,
    'status', b.status, 'paid_paise', b.paid_paise,
    'hotel', jsonb_build_object('name', h.name, 'area', h.area),
    'guest', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
    -- Money going back (a ₹0 or "no refund" line never counts) and whether it has really been sent.
    'refund_paise', coalesce((select r.amount_paise from public.refunds r
                               where r.booking_id = b.id and r.amount_paise > 0 and r.status <> 'not_applicable'
                               order by r.created_at desc limit 1), 0),
    'refund_status', (select r.status from public.refunds r
                       where r.booking_id = b.id and r.amount_paise > 0 and r.status <> 'not_applicable'
                       order by r.created_at desc limit 1))
    from public.bookings b
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id
   where b.id = p_booking_id
$$;
create or replace function public.notify_data_by_code(p_code text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select public.notify_data_by_id(b.id) from public.bookings b where b.code = p_code
$$;
-- "Send refund now" knows only the refund line: which booking it belongs to.
create or replace function public.refund_booking_id(p_refund_id uuid) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select booking_id from public.refunds where id = p_refund_id
$$;
revoke all on function public.notify_data_by_id(uuid), public.notify_data_by_code(text), public.refund_booking_id(uuid) from public, anon, authenticated;
grant execute on function public.notify_data_by_id(uuid), public.notify_data_by_code(text), public.refund_booking_id(uuid) to service_role;

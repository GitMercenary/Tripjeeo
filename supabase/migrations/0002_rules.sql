-- 0002_rules.sql: the money + availability rules. All writes that matter go through these functions.
-- Error convention: raise exception '<code>' with errcode P0001 (business rule) or 42501 (forbidden).
--   not_available · invalid_dates · invalid_rooms · hotel_not_live · reason_required · forbidden · ...

-- ---------------------------------------------------------------- small guards
create or replace function public.require_reason(p_reason text) returns void
language plpgsql as $$
begin
  if p_reason is null or length(btrim(p_reason)) = 0 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;
  perform set_config('app.reason', btrim(p_reason), true);
end $$;

create or replace function public.set_action(p_action text) returns void
language sql as $$ select set_config('app.action', p_action, true); $$;

-- Who may operate (block / close / check in) a hotel's desk.
-- auth.uid() null = trusted server (service role) or SQL console.
create or replace function public.assert_can_operate_hotel(p_hotel_id uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return; end if;
  if public.is_owner_or_staff() then return; end if;
  if public.my_role() = 'reception' and public.my_hotel_id() = p_hotel_id then return; end if;
  raise exception 'forbidden' using errcode = '42501';
end $$;

create or replace function public.assert_owner() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return; end if;  -- server acting on owner's verified request
  if public.is_owner() then return; end if;
  raise exception 'forbidden' using errcode = '42501';
end $$;

create or replace function public.assert_dates(p_from date, p_to date) returns void
language plpgsql as $$
begin
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'invalid_dates' using errcode = 'P0001';
  end if;
  if p_to - p_from > 30 then
    raise exception 'stay_too_long' using errcode = 'P0001';
  end if;
end $$;

-- ---------------------------------------------------------------- table guards
-- Staff = toggles only: hotel status and room type on/off. Nothing else.
create or replace function public.guard_staff_hotels() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() = 'staff'
     and (to_jsonb(new) - 'status' - 'updated_at') <> (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'staff_toggles_only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger hotels_guard_staff before update on public.hotels
  for each row execute function public.guard_staff_hotels();

create or replace function public.guard_staff_room_types() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.my_role() = 'staff'
     and (to_jsonb(new) - 'is_active' - 'updated_at') <> (to_jsonb(old) - 'is_active' - 'updated_at') then
    raise exception 'staff_toggles_only' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger room_types_guard_staff before update on public.room_types
  for each row execute function public.guard_staff_room_types();

-- Bookings: price/date changes, cancellations and unusual status moves need a reason.
-- Applies to every writer, including the owner editing rows directly.
create or replace function public.guard_booking_update() returns trigger
language plpgsql as $$
declare
  has_reason boolean := coalesce(length(btrim(current_setting('app.reason', true))), 0) > 0;
  normal_move boolean := (old.status, new.status) in (
    ('pending_payment'::public.booking_status, 'confirmed'::public.booking_status),
    ('confirmed', 'checked_in'), ('confirmed', 'no_show'), ('checked_in', 'completed'),
    ('confirmed', 'cancel_requested'), ('checked_in', 'cancel_requested')
  );
begin
  if new.total_paise is distinct from old.total_paise and not has_reason then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'price change';
  end if;
  if (new.check_in, new.check_out, new.hotel_id) is distinct from (old.check_in, old.check_out, old.hotel_id)
     and not has_reason then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'date/hotel change';
  end if;
  if new.status is distinct from old.status and not normal_move and not has_reason then
    raise exception 'reason_required' using errcode = 'P0001', detail = old.status || ' -> ' || new.status;
  end if;
  if new.status = 'cancel_requested' and new.cancel_request_reason is null then
    raise exception 'reason_required' using errcode = 'P0001', detail = 'cancel request';
  end if;
  return new;
end $$;
create trigger bookings_guard before update on public.bookings
  for each row execute function public.guard_booking_update();

-- ---------------------------------------------------------------- pricing
-- Weekend = Friday and Saturday nights.
create or replace function public.nightly_prices(p_room_type_id uuid, p_from date, p_to date)
returns table (night date, price_paise integer)
language sql stable security definer set search_path = public, pg_temp as $$
  select n::date,
         coalesce(
           (select ro.price_paise from public.rate_overrides ro
             where ro.room_type_id = rt.id and ro.from_date <= n::date and ro.to_date > n::date
             order by ro.created_at desc, ro.id desc limit 1),
           case when extract(isodow from n) in (5, 6) then rt.weekend_price_paise else rt.weekday_price_paise end
         )
    from public.room_types rt
    cross join generate_series(p_from::timestamp, (p_to - 1)::timestamp, interval '1 day') as n
   where rt.id = p_room_type_id and p_to > p_from
   order by 1
$$;

create or replace function public.quote_paise(p_room_type_id uuid, p_from date, p_to date, p_rooms integer)
returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(price_paise), 0)::integer * p_rooms from public.nightly_prices(p_room_type_id, p_from, p_to)
$$;

-- ---------------------------------------------------------------- availability
-- free = room_count − booked − active holds − walk-in blocks, and 0 if closed. Never below 0.
-- "booked" counts confirmed, checked_in, completed and cancel_requested (still occupying until Sadik decides).
-- pending_payment bookings are counted through their holds; no_show and cancelled free the room.
create or replace function public.room_availability(p_room_type_id uuid, p_from date, p_to date)
returns table (night date, room_count integer, booked integer, held integer, blocked integer, closed boolean, free integer)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_hotel uuid;
begin
  select hotel_id into v_hotel from public.room_types where id = p_room_type_id;
  if v_hotel is null then raise exception 'room_type_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(v_hotel);
  perform public.assert_dates(p_from, p_to);
  return query
  with rt as (select * from public.room_types where id = p_room_type_id),
  nights as (select n::date as night from generate_series(p_from::timestamp, (p_to - 1)::timestamp, interval '1 day') n),
  c as (
    select ns.night, rt.room_count,
      coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                 where bi.room_type_id = rt.id
                   and b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested')
                   and b.check_in <= ns.night and b.check_out > ns.night), 0)::integer as booked,
      coalesce((select sum(h.rooms) from public.holds h
                 where h.room_type_id = rt.id and h.status = 'active' and h.expires_at > now()
                   and h.from_date <= ns.night and h.to_date > ns.night), 0)::integer as held,
      coalesce((select sum(bl.rooms) from public.blocks bl
                 where bl.room_type_id = rt.id and bl.kind = 'walk_in' and bl.released_at is null
                   and bl.from_date <= ns.night and bl.to_date > ns.night), 0)::integer as blocked,
      (not rt.is_active or exists (
         select 1 from public.blocks bl
          where bl.hotel_id = rt.hotel_id and bl.kind = 'closure' and bl.released_at is null
            and (bl.room_type_id is null or bl.room_type_id = rt.id)
            and bl.from_date <= ns.night and bl.to_date > ns.night)) as closed
    from rt cross join nights ns
  )
  select c.night, c.room_count, c.booked, c.held, c.blocked, c.closed,
         case when c.closed then 0 else greatest(0, c.room_count - c.booked - c.held - c.blocked) end
    from c order by c.night;
end $$;

-- Rooms free for EVERY night of the range (the minimum).
create or replace function public.available_rooms(p_room_type_id uuid, p_from date, p_to date)
returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(min(free), 0)::integer from public.room_availability(p_room_type_id, p_from, p_to)
$$;

-- Serialise everything that changes a room type's count. Sorted to avoid deadlocks.
create or replace function public.lock_room_types(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.room_types where id = any(p_ids) order by id for update;
end $$;

-- ---------------------------------------------------------------- holds
create or replace function public.create_hold(
  p_room_type_id uuid, p_from date, p_to date, p_rooms integer, p_booking_id uuid default null
) returns public.holds
language plpgsql security definer set search_path = public, pg_temp as $$
declare h public.holds;
begin
  perform public.assert_dates(p_from, p_to);
  if p_rooms is null or p_rooms < 1 then raise exception 'invalid_rooms' using errcode = 'P0001'; end if;
  if p_from < public.today_ist() then raise exception 'past_dates' using errcode = 'P0001'; end if;

  perform public.lock_room_types(array[p_room_type_id]);
  if public.available_rooms(p_room_type_id, p_from, p_to) < p_rooms then
    raise exception 'not_available' using errcode = 'P0001';
  end if;

  insert into public.holds (booking_id, room_type_id, from_date, to_date, rooms)
  values (p_booking_id, p_room_type_id, p_from, p_to, p_rooms)
  returning * into h;
  return h;
end $$;

-- Checkout: guest + pending booking + price locked + holds, in one transaction. Server-only.
-- p_items: [{"room_type_id": "...", "rooms": 1}, ...]   p_guest: {"full_name","phone","email"}
create or replace function public.create_pending_booking(
  p_hotel_id uuid, p_check_in date, p_check_out date, p_items jsonb, p_guest jsonb,
  p_adults integer default 1, p_children integer default 0,
  p_source public.booking_source default 'website',
  p_arrival_window text default null, p_notes text default null, p_car_request jsonb default null
) returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hotel   public.hotels;
  v_guest   uuid;
  v_booking public.bookings;
  v_item    record;
  v_total   integer := 0;
  v_cap     integer := 0;
  v_ids     uuid[];
begin
  perform public.assert_dates(p_check_in, p_check_out);
  select * into v_hotel from public.hotels where id = p_hotel_id;
  if not found then raise exception 'hotel_not_found' using errcode = 'P0001'; end if;
  if p_source = 'website' and v_hotel.status <> 'live' then
    raise exception 'hotel_not_live' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invalid_rooms' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_guest ->> 'full_name'), '') = '' or coalesce(btrim(p_guest ->> 'phone'), '') = '' then
    raise exception 'guest_details_required' using errcode = 'P0001';
  end if;

  select array_agg((e ->> 'room_type_id')::uuid order by (e ->> 'room_type_id')::uuid) into v_ids
    from jsonb_array_elements(p_items) e;
  if (select count(*) from public.room_types where id = any(v_ids) and hotel_id = p_hotel_id and is_active)
     <> cardinality(v_ids) or cardinality(v_ids) <> (select count(distinct x) from unnest(v_ids) x) then
    raise exception 'invalid_room_type' using errcode = 'P0001';
  end if;

  perform public.lock_room_types(v_ids);

  for v_item in
    select (e ->> 'room_type_id')::uuid as rt, (e ->> 'rooms')::integer as rooms
      from jsonb_array_elements(p_items) e
  loop
    if v_item.rooms is null or v_item.rooms < 1 then raise exception 'invalid_rooms' using errcode = 'P0001'; end if;
    v_total := v_total + public.quote_paise(v_item.rt, p_check_in, p_check_out, v_item.rooms);
    v_cap := v_cap + v_item.rooms * (select max_guests from public.room_types where id = v_item.rt);
  end loop;
  if coalesce(p_adults, 1) + coalesce(p_children, 0) > v_cap then
    raise exception 'too_many_guests' using errcode = 'P0001';
  end if;

  insert into public.guests (full_name, phone, email)
  values (btrim(p_guest ->> 'full_name'), btrim(p_guest ->> 'phone'), nullif(btrim(p_guest ->> 'email'), ''))
  returning id into v_guest;

  insert into public.bookings (hotel_id, guest_id, status, source, check_in, check_out, adults, children,
                               arrival_window, notes, car_request, total_paise)
  values (p_hotel_id, v_guest, 'pending_payment', p_source, p_check_in, p_check_out,
          coalesce(p_adults, 1), coalesce(p_children, 0), p_arrival_window, p_notes, p_car_request, v_total)
  returning * into v_booking;

  for v_item in
    select (e ->> 'room_type_id')::uuid as rt, (e ->> 'rooms')::integer as rooms
      from jsonb_array_elements(p_items) e
  loop
    insert into public.booking_items (booking_id, room_type_id, rooms, price_paise, nightly)
    values (v_booking.id, v_item.rt, v_item.rooms,
            public.quote_paise(v_item.rt, p_check_in, p_check_out, v_item.rooms),
            (select jsonb_agg(jsonb_build_object('night', night, 'price_paise', price_paise))
               from public.nightly_prices(v_item.rt, p_check_in, p_check_out)));
    perform public.create_hold(v_item.rt, p_check_in, p_check_out, v_item.rooms, v_booking.id);
  end loop;

  return v_booking;
end $$;

-- Razorpay webhook → confirm. Idempotent. Returns:
--   confirmed · already_processed · not_found · amount_mismatch · paid_no_room · paid_after_cancel
create or replace function public.confirm_booking_payment(p_order_id text, p_payment_id text, p_amount_paise integer)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b     public.bookings;
  v_ids uuid[];
  v_ok  boolean := true;
  v_item record;
begin
  perform set_config('app.actor', 'system:razorpay', true);
  select * into b from public.bookings where razorpay_order_id = p_order_id for update;
  if not found then return 'not_found'; end if;

  if b.razorpay_payment_id is not null and b.razorpay_payment_id = p_payment_id then
    return coalesce(b.needs_attention, 'already_processed');
  end if;

  if b.status <> 'pending_payment' then
    if b.status in ('confirmed', 'checked_in', 'completed') then return 'already_processed'; end if;
    perform public.set_action('booking.paid_after_cancel');
    update public.bookings set needs_attention = 'paid_after_cancel',
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = paid_paise + p_amount_paise, paid_at = now()
     where id = b.id;
    return 'paid_after_cancel';
  end if;

  if p_amount_paise <> b.total_paise then
    perform public.set_action('booking.amount_mismatch');
    update public.bookings set needs_attention = 'amount_mismatch', razorpay_payment_id = p_payment_id,
           paid_paise = p_amount_paise, paid_at = now()
     where id = b.id;
    return 'amount_mismatch';
  end if;

  select array_agg(room_type_id order by room_type_id) into v_ids from public.booking_items where booking_id = b.id;
  perform public.lock_room_types(v_ids);

  -- Holds expired (guest took > 10 min)? Release ours and re-check honestly.
  if exists (select 1 from public.holds where booking_id = b.id and (status <> 'active' or expires_at <= now()))
     or not exists (select 1 from public.holds where booking_id = b.id) then
    update public.holds set status = 'released' where booking_id = b.id and status = 'active';
    for v_item in select room_type_id, rooms from public.booking_items where booking_id = b.id loop
      if public.available_rooms(v_item.room_type_id, b.check_in, b.check_out) < v_item.rooms then
        v_ok := false;
      end if;
    end loop;
  end if;

  if not v_ok then
    perform public.set_action('booking.paid_no_room');
    update public.bookings set needs_attention = 'paid_no_room', razorpay_payment_id = p_payment_id,
           paid_paise = p_amount_paise, paid_at = now()
     where id = b.id;
    return 'paid_no_room';
  end if;

  update public.holds set status = 'converted' where booking_id = b.id and status = 'active';
  perform public.set_action('booking.confirm');
  update public.bookings set status = 'confirmed', razorpay_payment_id = p_payment_id,
         paid_paise = p_amount_paise, paid_at = now(), confirmed_at = now()
   where id = b.id;
  return 'confirmed';
end $$;

-- Housekeeping for pg_cron (optional; correctness never depends on it: expired holds are ignored anyway).
create or replace function public.expire_holds() returns integer
language sql security definer set search_path = public, pg_temp as $$
  with x as (update public.holds set status = 'expired' where status = 'active' and expires_at <= now() returning 1)
  select count(*)::integer from x
$$;

-- ---------------------------------------------------------------- walk-in blocks + closures
-- Same lock as holds → website and desk can't both take the last room.
-- Idempotent on p_client_op_id: the outbox can replay safely.
-- p_queued_at set = an offline action being replayed. If the room was sold meanwhile, the block is still
-- recorded with conflict = true (so the outbox stops retrying) and the owner sees it in "Needs you".
create or replace function public.create_block(
  p_client_op_id uuid, p_room_type_id uuid, p_from date, p_to date, p_rooms integer default 1,
  p_guest_name text default null, p_guest_phone text default null, p_note text default null,
  p_queued_at timestamptz default null
) returns public.blocks
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_hotel uuid;
  v_conflict boolean := false;
  r public.blocks;
begin
  if p_client_op_id is null then raise exception 'client_op_id_required' using errcode = 'P0001'; end if;
  select hotel_id into v_hotel from public.room_types where id = p_room_type_id;
  if v_hotel is null then raise exception 'room_type_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(v_hotel);
  perform public.assert_dates(p_from, p_to);
  if p_rooms is null or p_rooms < 1 then raise exception 'invalid_rooms' using errcode = 'P0001'; end if;

  perform public.lock_room_types(array[p_room_type_id]);

  select * into r from public.blocks where client_op_id = p_client_op_id;
  if found then
    if r.hotel_id <> v_hotel then raise exception 'forbidden' using errcode = '42501'; end if;
    return r;  -- replay: same answer, no second block
  end if;

  if public.available_rooms(p_room_type_id, p_from, p_to) < p_rooms then
    if p_queued_at is null then raise exception 'not_available' using errcode = 'P0001'; end if;
    v_conflict := true;
  end if;

  perform public.set_action(case when v_conflict then 'block.conflict' else 'block.create' end);
  insert into public.blocks (client_op_id, hotel_id, room_type_id, kind, from_date, to_date, rooms,
                             guest_name, guest_phone, note, conflict, queued_at)
  values (p_client_op_id, v_hotel, p_room_type_id, 'walk_in', p_from, p_to, p_rooms,
          p_guest_name, p_guest_phone, p_note, v_conflict, p_queued_at)
  returning * into r;
  return r;
end $$;

-- Close a room type (or whole hotel when p_room_type_id is null) for dates. Reason required.
create or replace function public.close_dates(
  p_client_op_id uuid, p_hotel_id uuid, p_room_type_id uuid, p_from date, p_to date, p_reason text,
  p_queued_at timestamptz default null
) returns public.blocks
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.blocks; v_ids uuid[];
begin
  if p_client_op_id is null then raise exception 'client_op_id_required' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(p_hotel_id);
  perform public.assert_dates(p_from, p_to);
  perform public.require_reason(p_reason);
  if p_room_type_id is not null and not exists (
       select 1 from public.room_types where id = p_room_type_id and hotel_id = p_hotel_id) then
    raise exception 'invalid_room_type' using errcode = 'P0001';
  end if;
  select array_agg(id) into v_ids from public.room_types
   where hotel_id = p_hotel_id and (p_room_type_id is null or id = p_room_type_id);
  perform public.lock_room_types(coalesce(v_ids, '{}'));

  select * into r from public.blocks where client_op_id = p_client_op_id;
  if found then return r; end if;

  perform public.set_action('block.close_dates');
  insert into public.blocks (client_op_id, hotel_id, room_type_id, kind, from_date, to_date, note, queued_at)
  values (p_client_op_id, p_hotel_id, p_room_type_id, 'closure', p_from, p_to, btrim(p_reason), p_queued_at)
  returning * into r;
  return r;
end $$;

-- Reception: only its own blocks, same day (IST). Owner/staff: any, with a reason.
create or replace function public.release_block(p_block_id uuid, p_reason text default null)
returns public.blocks
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.blocks;
begin
  select * into r from public.blocks where id = p_block_id for update;
  if not found then raise exception 'block_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(r.hotel_id);
  if r.released_at is not null then return r; end if;

  if public.my_role() = 'reception' then
    if r.created_by is distinct from auth.uid()
       or (r.created_at at time zone 'Asia/Kolkata')::date <> public.today_ist() then
      raise exception 'forbidden' using errcode = '42501', detail = 'reception releases own blocks, same day';
    end if;
    if p_reason is not null then perform set_config('app.reason', p_reason, true); end if;
  else
    perform public.require_reason(p_reason);
  end if;

  perform public.set_action('block.release');
  update public.blocks set released_at = now(), released_by = auth.uid(), release_reason = p_reason
   where id = p_block_id returning * into r;
  return r;
end $$;

-- ---------------------------------------------------------------- booking actions
-- Desk moves: confirmed→checked_in, confirmed→no_show, checked_in→completed.
-- Owner may set any status but must give a reason for anything outside those.
create or replace function public.set_booking_status(p_booking_id uuid, p_status public.booking_status, p_reason text default null)
returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings; v_desk boolean;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(b.hotel_id);
  if b.status = p_status then return b; end if;  -- replayed outbox op: already done
  v_desk := (b.status, p_status) in (
    ('confirmed'::public.booking_status, 'checked_in'::public.booking_status),
    ('confirmed', 'no_show'), ('checked_in', 'completed'));

  if not v_desk then
    perform public.assert_owner();
    if p_status = 'cancelled' then raise exception 'use_cancel_booking' using errcode = 'P0001'; end if;
    perform public.require_reason(p_reason);
  elsif p_reason is not null then
    perform set_config('app.reason', p_reason, true);
  end if;

  perform public.set_action('booking.status.' || p_status);
  update public.bookings set status = p_status,
         checked_in_at = case when p_status = 'checked_in' then now() else checked_in_at end
   where id = p_booking_id returning * into b;
  return b;
end $$;

-- Guest (via server), reception or staff ask; only the owner decides.
create or replace function public.request_cancel(p_booking_id uuid, p_reason text)
returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  perform public.assert_can_operate_hotel(b.hotel_id);
  perform public.require_reason(p_reason);
  if b.status not in ('confirmed', 'checked_in') then
    raise exception 'cannot_request_cancel' using errcode = 'P0001', detail = b.status::text;
  end if;
  perform public.set_action('booking.cancel_request');
  update public.bookings set status = 'cancel_requested', status_before_cancel_request = b.status,
         cancel_request_reason = btrim(p_reason), cancel_requested_by = auth.uid()
   where id = p_booking_id returning * into b;
  return b;
end $$;

create or replace function public.decline_cancel_request(p_booking_id uuid, p_reason text)
returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  perform public.assert_owner();
  perform public.require_reason(p_reason);
  select * into b from public.bookings where id = p_booking_id for update;
  if not found or b.status <> 'cancel_requested' then
    raise exception 'no_cancel_request' using errcode = 'P0001';
  end if;
  perform public.set_action('booking.cancel_declined');
  update public.bookings set status = coalesce(b.status_before_cancel_request, 'confirmed')
   where id = p_booking_id returning * into b;
  return b;
end $$;

-- ONLY the owner cancels and decides the refund. Creates the refund row; the server then calls
-- Razorpay's refund API and marks it processed (mark_refund_processed).
create or replace function public.cancel_booking(
  p_booking_id uuid, p_refund_kind public.refund_kind, p_reason text,
  p_refund_paise integer default null, p_deduct_from_payout boolean default false
) returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings; v_amount integer; r public.refunds;
begin
  perform public.assert_owner();
  perform public.require_reason(p_reason);
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  if b.status = 'cancelled' then raise exception 'already_cancelled' using errcode = 'P0001'; end if;

  v_amount := case p_refund_kind
    when 'full' then b.paid_paise
    when 'none' then 0
    else p_refund_paise end;
  if p_refund_kind = 'partial' and (v_amount is null or v_amount <= 0 or v_amount >= b.paid_paise) then
    raise exception 'invalid_refund_amount' using errcode = 'P0001';
  end if;

  perform public.set_action('booking.cancel');
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = p_booking_id;
  update public.holds set status = 'released' where booking_id = p_booking_id and status = 'active';

  insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, deduct_from_payout)
  values (p_booking_id, p_refund_kind, v_amount, btrim(p_reason),
          case when v_amount > 0 then 'pending' else 'not_applicable' end::public.refund_status,
          b.razorpay_payment_id, coalesce(p_deduct_from_payout, false))
  returning * into r;
  return r;
end $$;

create or replace function public.mark_refund_processed(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean default true)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'system:razorpay', true);
  perform public.set_action(case when p_ok then 'refund.processed' else 'refund.failed' end);
  update public.refunds set status = case when p_ok then 'processed' else 'failed' end::public.refund_status,
         razorpay_refund_id = p_razorpay_refund_id, processed_at = now()
   where id = p_refund_id returning * into r;
  return r;
end $$;

create or replace function public.override_booking_price(p_booking_id uuid, p_new_total_paise integer, p_reason text)
returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  perform public.assert_owner();
  perform public.require_reason(p_reason);
  if p_new_total_paise is null or p_new_total_paise < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  perform public.set_action('booking.price_override');
  update public.bookings set total_paise = p_new_total_paise where id = p_booking_id returning * into b;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  return b;
end $$;

create or replace function public.mark_bookings_seen(p_booking_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  update public.bookings set seen_by_reception_at = now()
   where id = any(p_booking_ids) and seen_by_reception_at is null
     and (auth.uid() is null or public.is_owner_or_staff() or hotel_id = public.my_hotel_id());
  get diagnostics n = row_count;
  return n;
end $$;

-- 0022_payment_record_fixes.sql: fixes from the API test (Test 2).
-- 1. confirm_booking_payment(): every payment is ADDED to what the guest paid (never overwritten), so a
--    wrong-amount payment followed by a right one is not forgotten. Paid enough in total → confirmed;
--    more than the booking → confirmed and flagged 'overpaid' (refund the extra). A repeat of a payment
--    already seen always answers 'already_processed', so the owner is alerted once, not on every retry.
--    New answer: 'confirmed_overpaid' (= confirmed + owner alert).
-- 2. cancel_booking(): a stay that is over (completed, no-show) can't be cancelled or refunded.
-- 3. apply_refund_event(): a late "failed" never undoes a refund Razorpay already confirmed (same id).
-- 4. mark_refund_manual(): the owner marks a pending/failed refund as paid by hand (Razorpay dashboard, cash, bank).
-- 5. guest_stay(): each room type also says how many can be booked online right now ('online_max': free rooms,
--    and never more than the unpaid-hold share of 0020), so the room picker never offers more.
--    website_checkout(): asking for more than free → not_available; more than one booking may hold → rooms_limit;
--    only when other guests' unpaid holds are in the way → rooms_being_paid.

create or replace function public.confirm_booking_payment(p_order_id text, p_payment_id text, p_amount_paise integer)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b      public.bookings;
  v_ids  uuid[];
  v_ok   boolean := true;
  v_item record;
  v_paid integer;
begin
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'bad_amount' using errcode = 'P0001'; end if;
  perform set_config('app.actor', 'system:razorpay', true);
  select * into b from public.bookings where razorpay_order_id = p_order_id for update;
  if not found then return 'not_found'; end if;
  -- The payment already on the booking (also bookings paid before payments_seen existed).
  if b.razorpay_payment_id is not null and b.razorpay_payment_id = p_payment_id then return 'already_processed'; end if;

  -- Seen this payment before (a webhook retry, or payment.captured + order.paid for one payment)? Nothing changes.
  insert into public.payments_seen (payment_id, order_id, amount_paise) values (p_payment_id, p_order_id, p_amount_paise)
  on conflict (payment_id) do nothing;
  if not found then return 'already_processed'; end if;

  v_paid := b.paid_paise + p_amount_paise;

  if b.status <> 'pending_payment' then
    if b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested') then
      perform public.set_action('booking.duplicate_payment');
      update public.bookings set needs_attention = case when needs_attention is null or needs_attention = 'duplicate_payment' then 'duplicate_payment'
             else needs_attention || ' + duplicate_payment' end, paid_paise = v_paid where id = b.id;
      return 'duplicate_payment';
    end if;
    perform public.set_action('booking.paid_after_cancel');
    update public.bookings set needs_attention = 'paid_after_cancel',
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    return 'paid_after_cancel';
  end if;

  -- Not enough yet (wrong amount): keep the money on record, stay unpaid, owner checks it.
  if v_paid < b.total_paise then
    perform public.set_action('booking.amount_mismatch');
    update public.bookings set needs_attention = 'amount_mismatch', razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    return 'amount_mismatch';
  end if;

  select array_agg(room_type_id order by room_type_id) into v_ids from public.booking_items where booking_id = b.id;
  perform public.lock_room_types(v_ids);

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
    update public.bookings set needs_attention = 'paid_no_room', razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    return 'paid_no_room';
  end if;

  update public.holds set status = 'converted' where booking_id = b.id and status = 'active';
  perform public.set_action('booking.confirm');
  update public.bookings set status = 'confirmed', razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
         paid_paise = v_paid, paid_at = coalesce(paid_at, now()), confirmed_at = now(),
         -- Paid more than the booking (e.g. a wrong amount, then the full amount): confirmed, extra to refund.
         needs_attention = case when v_paid > b.total_paise then 'overpaid' else null end
   where id = b.id;
  return case when v_paid > b.total_paise then 'confirmed_overpaid' else 'confirmed' end;
end $$;
revoke all on function public.confirm_booking_payment(text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(text, text, integer) to service_role;

-- Same as 0002 plus: only a booking that is still open can be cancelled.
create or replace function public.cancel_booking(
  p_booking_id uuid, p_refund_kind public.refund_kind, p_reason text,
  p_refund_paise integer default null, p_deduct_from_payout boolean default false
) returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings; v_amount integer; r public.refunds; v_line public.refunds; v_left integer; v_part integer; v_pay record;
begin
  perform public.assert_owner();
  perform public.require_reason(p_reason);
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  if b.status = 'cancelled' then raise exception 'already_cancelled' using errcode = 'P0001'; end if;
  if b.status not in ('pending_payment', 'confirmed', 'checked_in', 'cancel_requested') then
    raise exception 'cannot_cancel' using errcode = 'P0001', detail = b.status::text;
  end if;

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

  -- A refund can go back only to the payment it came from, and never more than that payment. When the guest
  -- paid more than once (wrong amount, then the full amount), the refund is split: biggest payment first.
  -- Money not matched to an online payment (paid another way) gets a line without a payment id.
  v_left := v_amount;
  for v_pay in
    select s.payment_id, s.amount_paise from public.payments_seen s
     where b.razorpay_order_id is not null and s.order_id = b.razorpay_order_id
     order by s.amount_paise desc, s.at
  loop
    exit when v_left <= 0;
    v_part := least(v_left, v_pay.amount_paise);
    insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, deduct_from_payout)
    values (p_booking_id, p_refund_kind, v_part, btrim(p_reason), 'pending', v_pay.payment_id, coalesce(p_deduct_from_payout, false))
    returning * into v_line;
    if r.id is null then r := v_line; end if;
    v_left := v_left - v_part;
  end loop;
  if v_left > 0 or r.id is null then
    insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, deduct_from_payout)
    values (p_booking_id, p_refund_kind, greatest(v_left, 0), btrim(p_reason),
            case when v_left > 0 then 'pending' else 'not_applicable' end::public.refund_status,
            case when r.id is null and v_left > 0 then b.razorpay_payment_id end, coalesce(p_deduct_from_payout, false))
    returning * into v_line;
    if r.id is null then r := v_line; end if;
  end if;
  return r;  -- the first (biggest) line; booking_open_refunds() lists them all
end $$;

-- Every refund line of the booking's latest cancel that still has to go out (the cancel route sends each).
create or replace function public.booking_open_refunds(p_booking_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'amount_paise', r.amount_paise, 'razorpay_payment_id', r.razorpay_payment_id)
                            order by r.amount_paise desc), '[]'::jsonb)
    from public.refunds r
   where r.booking_id = p_booking_id and r.status = 'pending' and r.amount_paise > 0
$$;
revoke all on function public.booking_open_refunds(uuid) from public, anon, authenticated;
grant execute on function public.booking_open_refunds(uuid) to service_role;

-- Guest page + messages: the latest cancel's refund, ALL its lines added up. Sent only when every line is sent.
create or replace function public.booking_refund_summary(p_booking_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with last as (
    select max(created_at) at from public.refunds
     where booking_id = p_booking_id and amount_paise > 0 and status <> 'not_applicable'
  ), lines as (
    select r.* from public.refunds r, last
     where r.booking_id = p_booking_id and r.created_at = last.at and r.amount_paise > 0 and r.status <> 'not_applicable'
  )
  select case when count(*) = 0 then null else jsonb_build_object(
    'amount_paise', sum(amount_paise),
    'status', case when bool_and(status = 'processed') then 'processed' when bool_or(status = 'pending') then 'pending' else 'failed' end,
    'created_at', min(created_at),
    'processed_at', case when bool_and(status = 'processed') then max(processed_at) end) end
  from lines
$$;
revoke all on function public.booking_refund_summary(uuid) from public, anon, authenticated;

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
    'refund', public.booking_refund_summary(b.id),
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

create or replace function public.notify_data_by_id(p_booking_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'token', b.access_token, 'check_in', b.check_in, 'check_out', b.check_out,
    'status', b.status, 'paid_paise', b.paid_paise,
    'hotel', jsonb_build_object('name', h.name, 'area', h.area),
    'guest', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
    'refund_paise', coalesce((public.booking_refund_summary(b.id)->>'amount_paise')::integer, 0),
    'refund_status', public.booking_refund_summary(b.id)->>'status',
    'refund_manual', exists (select 1 from public.refunds r where r.booking_id = b.id and r.reason like '%· Paid by hand:%'))
    from public.bookings b
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id
   where b.id = p_booking_id
$$;

-- Same as 0019 plus: "failed" for the refund already marked processed (same Razorpay id) changes nothing.
create or replace function public.apply_refund_event(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  if p_razorpay_refund_id is null or length(p_razorpay_refund_id) = 0 then return null; end if;
  if p_refund_id is not null then
    select * into r from public.refunds where id = p_refund_id for update;
  end if;
  if r.id is null then
    select * into r from public.refunds where razorpay_refund_id = p_razorpay_refund_id for update;
  end if;
  if r.id is null then return null; end if;  -- not one of ours: only logged

  perform set_config('app.actor', 'system:razorpay', true);
  perform set_config('app.reason', 'razorpay webhook', true);
  if p_ok then
    if r.status = 'processed' and r.razorpay_refund_id = p_razorpay_refund_id then return r; end if;  -- repeat
    if r.status = 'processed' and r.razorpay_refund_id is not null then
      raise warning 'refund % has two Razorpay refunds: % and %', r.id, r.razorpay_refund_id, p_razorpay_refund_id;
      return r;
    end if;
    -- Another of our lines already carries this Razorpay id: never take it twice (unique id).
    if exists (select 1 from public.refunds where razorpay_refund_id = p_razorpay_refund_id and id <> r.id) then
      raise warning 'Razorpay refund % already on another line, not % ', p_razorpay_refund_id, r.id;
      return r;
    end if;
    perform public.set_action('refund.processed');
    update public.refunds set status = 'processed', razorpay_refund_id = p_razorpay_refund_id,
           processed_at = coalesce(processed_at, now()), send_started_at = null
     where id = r.id returning * into r;
  else
    if r.status = 'processed' then return r; end if;        -- money already went: a late "failed" never undoes it
    if r.razorpay_refund_id is not null and r.razorpay_refund_id <> p_razorpay_refund_id then return r; end if;
    if r.status = 'failed' then return r; end if;           -- repeat
    if r.status <> 'pending' then return r; end if;
    if exists (select 1 from public.refunds where razorpay_refund_id = p_razorpay_refund_id and id <> r.id) then return r; end if;
    perform public.set_action('refund.failed');
    update public.refunds set status = 'failed', razorpay_refund_id = p_razorpay_refund_id,
           processed_at = now(), send_started_at = null
     where id = r.id returning * into r;
  end if;
  return r;
end $$;
revoke execute on function public.apply_refund_event(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_refund_event(uuid, text, boolean) to service_role;

-- The owner paid a refund another way (Razorpay dashboard, bank, cash): mark it done so the list is right.
create or replace function public.mark_refund_manual(p_refund_id uuid, p_note text)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  perform public.require_reason(p_note);
  select * into r from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'refund_not_found' using errcode = 'P0001'; end if;
  if r.status = 'processed' then raise exception 'refund_already_sent' using errcode = 'P0001'; end if;
  if r.status not in ('pending', 'failed') then raise exception 'refund_not_sendable' using errcode = 'P0001'; end if;
  -- Being sent through Razorpay right now (fresh claim): wait, so it is never paid twice.
  if r.send_started_at is not null and r.send_started_at > now() - interval '10 minutes' then
    raise exception 'refund_being_sent' using errcode = 'P0001';
  end if;
  perform set_config('app.reason', btrim(p_note), true);
  perform public.set_action('refund.manual');
  update public.refunds set status = 'processed', processed_at = now(), send_started_at = null,
         reason = reason || ' · Paid by hand: ' || btrim(p_note)
   where id = p_refund_id returning * into r;
  return r;
end $$;
revoke execute on function public.mark_refund_manual(uuid, text) from public, anon;
grant execute on function public.mark_refund_manual(uuid, text) to authenticated, service_role;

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
               'online_max', case when q.dated then least(public.available_rooms(r.id, p_from, p_to),
                               greatest(0, public.max_unpaid_rooms(r.room_count) - public.live_unpaid_held_rooms(r.id, p_from, p_to))) end,
               'stay_paise', case when q.dated then public.quote_paise(r.id, p_from, p_to, 1) end)
             order by r.sort_order, r.name)
        from public.room_types r
       where r.hotel_id = h.id and r.is_active and r.room_count > 0), '[]'::jsonb))
  from public.hotels h cross join q
 where h.slug = p_slug and h.status = 'live'
$$;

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
  v_w       record;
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
  update public.bookings set checkout_ip_hash = v_ip_hash where id = v_new.id returning * into v_new;
  return v_new;
end $$;
revoke all on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) from public, anon, authenticated;
grant execute on function public.website_checkout(uuid, date, date, jsonb, jsonb, integer, integer, text, text, integer, text, integer) to service_role;

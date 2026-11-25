-- 0025_payment_refund_fixes.sql: fixes from the payments and refunds test (Test 5).
-- 1. Extra money (paid twice, or more than the booking costs) gets its own pending refund line straight away, so
--    the owner can send it back ("Send refund now") or mark it "Paid by hand". A later cancel refunds only what
--    is still owed: money already refunded or waiting to be refunded is never counted twice.
-- 2. A payment on a no-show booking gets a refund line and its own warning (paid_after_no_show).
-- 3. clear_attention(): the owner marks a payment warning as sorted, so "payments to check" goes down.
-- 4. mark_refund_processed(): a send error never wipes the Razorpay id of a refund Razorpay already said failed
--    (so "Paid by hand" is not blocked for 30 minutes after a definite failure).
-- 5. refund_event(): also says when this event is what made the refund "sent", so the guest is told.
-- 6. The refund summary carries how much of it was paid by hand (manual_paise), for the guest's wording.

-- Money already refunded, or waiting to be refunded, from one payment (or from the whole booking: null payment).
create or replace function public.refunded_paise(p_booking_id uuid, p_payment_id text default null) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(sum(amount_paise), 0)::integer from public.refunds
   where booking_id = p_booking_id and status in ('pending', 'processed') and amount_paise > 0
     and (p_payment_id is null or razorpay_payment_id = p_payment_id)
$$;
revoke all on function public.refunded_paise(uuid, text) from public, anon, authenticated;

create or replace function public.add_extra_refund(p_booking_id uuid, p_payment_id text, p_amount integer, p_reason text)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_amount is null or p_amount <= 0 then return; end if;
  perform set_config('app.reason', p_reason, true);
  insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, created_by)
  values (p_booking_id, 'partial', p_amount, p_reason, 'pending', p_payment_id, null);
end $$;
revoke all on function public.add_extra_refund(uuid, text, integer, text) from public, anon, authenticated;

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
  if b.razorpay_payment_id is not null and b.razorpay_payment_id = p_payment_id then return 'already_processed'; end if;

  insert into public.payments_seen (payment_id, order_id, amount_paise) values (p_payment_id, p_order_id, p_amount_paise)
  on conflict (payment_id) do nothing;
  if not found then return 'already_processed'; end if;

  v_paid := b.paid_paise + p_amount_paise;

  if b.status <> 'pending_payment' then
    if b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested') then
      perform public.set_action('booking.duplicate_payment');
      update public.bookings set needs_attention = public.add_flag(needs_attention, 'duplicate_payment'), paid_paise = v_paid where id = b.id;
      perform public.add_extra_refund(b.id, p_payment_id, p_amount_paise, 'Paid twice for the same booking');
      return 'duplicate_payment';
    end if;
    -- Cancelled or no-show: this money is owed back in full. One pending line for this payment, grouped with the
    -- cancel's lines (same time) so the guest page and messages show the whole refund.
    perform public.set_action('booking.paid_after_cancel');
    update public.bookings set needs_attention = public.add_flag(needs_attention,
             case when b.status = 'no_show' then 'paid_after_no_show' else 'paid_after_cancel' end),
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    perform set_config('app.reason', 'payment arrived after the booking was closed', true);
    insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, created_by, created_at)
    values (b.id, 'full', p_amount_paise,
            case when b.status = 'no_show' then 'Payment arrived after a no-show' else 'Payment arrived after the booking was cancelled' end,
            'pending', p_payment_id, null,
            coalesce((select max(created_at) from public.refunds where booking_id = b.id), now()));
    return case when b.status = 'no_show' then 'paid_after_no_show' else 'paid_after_cancel' end;
  end if;

  if v_paid < b.total_paise then
    perform public.set_action('booking.amount_mismatch');
    update public.bookings set needs_attention = public.add_flag(needs_attention, 'amount_mismatch'),
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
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
    update public.bookings set needs_attention = public.add_flag(needs_attention, 'paid_no_room'),
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    return 'paid_no_room';
  end if;

  update public.holds set status = 'converted' where booking_id = b.id and status = 'active';
  perform public.set_action('booking.confirm');
  update public.bookings set status = 'confirmed', razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
         paid_paise = v_paid, paid_at = coalesce(paid_at, now()), confirmed_at = now(),
         needs_attention = case when v_paid > b.total_paise then 'overpaid' else null end
   where id = b.id;
  if v_paid > b.total_paise then
    -- The extra is part of this last payment (before it, less than the total had been paid).
    perform public.add_extra_refund(b.id, p_payment_id, v_paid - b.total_paise, 'Paid more than the booking costs');
    return 'confirmed_overpaid';
  end if;
  return 'confirmed';
end $$;
revoke all on function public.confirm_booking_payment(text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(text, text, integer) to service_role;

-- Same as 0022, but only what is still owed is refunded (an extra-money refund line may already exist).
create or replace function public.cancel_booking(
  p_booking_id uuid, p_refund_kind public.refund_kind, p_reason text,
  p_refund_paise integer default null, p_deduct_from_payout boolean default false
) returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings; v_amount integer; v_owed integer; r public.refunds; v_line public.refunds;
        v_left integer; v_part integer; v_pay record;
begin
  perform public.assert_owner();
  perform public.require_reason(p_reason);
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  if b.status = 'cancelled' then raise exception 'already_cancelled' using errcode = 'P0001'; end if;
  if b.status not in ('pending_payment', 'confirmed', 'checked_in', 'cancel_requested') then
    raise exception 'cannot_cancel' using errcode = 'P0001', detail = b.status::text;
  end if;

  v_owed := greatest(b.paid_paise - public.refunded_paise(b.id), 0);
  v_amount := case p_refund_kind
    when 'full' then v_owed
    when 'none' then 0
    else p_refund_paise end;
  if p_refund_kind = 'partial' and (v_amount is null or v_amount <= 0 or v_amount >= v_owed) then
    raise exception 'invalid_refund_amount' using errcode = 'P0001';
  end if;

  perform public.set_action('booking.cancel');
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = p_booking_id;
  update public.holds set status = 'released' where booking_id = p_booking_id and status = 'active';

  -- Back to the payments it came from, never more than what is left of each one; biggest first.
  v_left := v_amount;
  for v_pay in
    select s.payment_id, s.amount_paise - public.refunded_paise(b.id, s.payment_id) as left_paise, s.at
      from public.payments_seen s
     where b.razorpay_order_id is not null and s.order_id = b.razorpay_order_id
     order by 2 desc, s.at
  loop
    exit when v_left <= 0;
    continue when v_pay.left_paise <= 0;
    v_part := least(v_left, v_pay.left_paise);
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
  -- Extra-money lines still waiting join this cancel's refund, so the guest sees one total.
  update public.refunds set created_at = r.created_at
   where booking_id = p_booking_id and status = 'pending' and amount_paise > 0 and created_at < r.created_at;
  return r;
end $$;

-- The owner sorted out a payment warning (refunded the extra, called the guest, ...).
create or replace function public.clear_attention(p_booking_id uuid, p_note text) returns public.bookings
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  perform public.assert_owner();
  perform public.require_reason(p_note);
  perform set_config('app.reason', btrim(p_note), true);
  perform public.set_action('booking.attention_cleared');
  update public.bookings set needs_attention = null where id = p_booking_id returning * into b;
  if b.id is null then raise exception 'booking_not_found' using errcode = 'P0001'; end if;
  return b;
end $$;
revoke execute on function public.clear_attention(uuid, text) from public, anon;
grant execute on function public.clear_attention(uuid, text) to authenticated, service_role;

create or replace function public.mark_refund_processed(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean default true)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'system:razorpay', true);
  select * into r from public.refunds where id = p_refund_id for update;
  if not p_ok and r.status = 'processed' and r.razorpay_refund_id is not null then
    update public.refunds set send_started_at = null where id = p_refund_id returning * into r;
    return r;
  end if;
  perform public.set_action(case when p_ok then 'refund.processed' else 'refund.failed' end);
  update public.refunds set status = case when p_ok then 'processed' else 'failed' end::public.refund_status,
         -- a failed send keeps the Razorpay id Razorpay already reported for this line
         razorpay_refund_id = case when p_ok then p_razorpay_refund_id else coalesce(p_razorpay_refund_id, razorpay_refund_id) end,
         processed_at = now(), send_started_at = null
   where id = p_refund_id returning * into r;
  return r;
end $$;

create or replace function public.refund_event(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_before text; v_status text; r public.refunds;
begin
  select id into v_id from public.refunds where id = p_refund_id;
  if v_id is null then select id into v_id from public.refunds where razorpay_refund_id = p_razorpay_refund_id; end if;
  select double_refund_id, status::text into v_before, v_status from public.refunds where id = v_id;
  r := public.apply_refund_event(p_refund_id, p_razorpay_refund_id, p_ok);
  if r.id is null then return jsonb_build_object('id', null); end if;
  return jsonb_build_object('id', r.id, 'status', r.status,
    'alert', case when r.double_refund_id is distinct from v_before then 'double_refund' end,
    'sent', v_status is distinct from 'processed' and r.status = 'processed',
    'order_id', (select razorpay_order_id from public.bookings where id = r.booking_id));
end $$;
revoke execute on function public.refund_event(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.refund_event(uuid, text, boolean) to service_role;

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
    'manual_paise', coalesce(sum(amount_paise) filter (where status = 'processed' and reason like '%· Paid by hand:%'), 0),
    'status', case when bool_and(status = 'processed') then 'processed' when bool_or(status = 'pending') then 'pending' else 'failed' end,
    'created_at', min(created_at),
    'processed_at', case when bool_and(status = 'processed') then max(processed_at) end) end
  from lines
$$;
revoke all on function public.booking_refund_summary(uuid) from public, anon, authenticated;

create or replace function public.notify_data_by_id(p_booking_id uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'code', b.code, 'token', b.access_token, 'check_in', b.check_in, 'check_out', b.check_out,
    'status', b.status, 'paid_paise', b.paid_paise,
    'hotel', jsonb_build_object('name', h.name, 'area', h.area),
    'guest', jsonb_build_object('name', g.full_name, 'phone', g.phone, 'email', g.email),
    'refund_paise', coalesce((public.booking_refund_summary(b.id)->>'amount_paise')::integer, 0),
    'refund_manual_paise', coalesce((public.booking_refund_summary(b.id)->>'manual_paise')::integer, 0),
    'refund_status', public.booking_refund_summary(b.id)->>'status',
    'refund_manual', coalesce((public.booking_refund_summary(b.id)->>'manual_paise')::integer, 0) > 0)
    from public.bookings b
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id
   where b.id = p_booking_id
$$;

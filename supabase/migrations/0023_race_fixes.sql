-- 0023_race_fixes.sql: fixes from the repeated-request / race test (Test 3).
-- 1. add_flag(): a new warning on a booking is added to the earlier ones, never written over them.
-- 2. confirm_booking_payment(): money that arrives after the booking was cancelled gets its own pending refund
--    line (tied to that payment), so the owner can send it back or mark it paid by hand.
-- 3. Online bookings can start at most 365 days ahead (same as the date picker).
-- 4. guest_request_cancel(): locks the booking, so two requests at once give one "ok" and one "already_requested".
-- 5. Double refunds are flagged: a Razorpay refund on a line already paid (by Razorpay or by hand) marks the
--    booking "double_refund"; refund_event() tells the webhook to alert the owner, once.
-- 6. mark_refund_manual(): refused for 30 minutes after a send that timed out (the money may still have gone).
-- 7. A "failed" refund event never frees a send that is still running.

create or replace function public.add_flag(p_old text, p_new text) returns text
language sql immutable as $$
  select case when p_old is null or btrim(p_old) = '' then p_new
              when p_new = any (string_to_array(p_old, ' + ')) then p_old
              else p_old || ' + ' || p_new end
$$;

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
      return 'duplicate_payment';
    end if;
    perform public.set_action('booking.paid_after_cancel');
    update public.bookings set needs_attention = public.add_flag(needs_attention, 'paid_after_cancel'),
           razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
           paid_paise = v_paid, paid_at = coalesce(paid_at, now())
     where id = b.id;
    -- Cancelled: this money is owed back in full. One pending line for this payment, grouped with the cancel's
    -- lines (same time) so the guest page and messages show the whole refund.
    if b.status = 'cancelled' then
      perform set_config('app.reason', 'payment arrived after the booking was cancelled', true);
      insert into public.refunds (booking_id, kind, amount_paise, reason, status, razorpay_payment_id, created_by, created_at)
      values (b.id, 'full', p_amount_paise, 'Payment arrived after the booking was cancelled', 'pending', p_payment_id, null,
              coalesce((select max(created_at) from public.refunds where booking_id = b.id), now()));
    end if;
    return 'paid_after_cancel';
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
  -- Paid in full now: the earlier "amount_mismatch" is settled; paid more → "overpaid" (extra to refund).
  update public.bookings set status = 'confirmed', razorpay_payment_id = coalesce(razorpay_payment_id, p_payment_id),
         paid_paise = v_paid, paid_at = coalesce(paid_at, now()), confirmed_at = now(),
         needs_attention = case when v_paid > b.total_paise then 'overpaid' else null end
   where id = b.id;
  return case when v_paid > b.total_paise then 'confirmed_overpaid' else 'confirmed' end;
end $$;
revoke all on function public.confirm_booking_payment(text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(text, text, integer) to service_role;

-- Online (unpaid) bookings: check-in at most 365 days ahead, India date.
create or replace function public.bookings_book_ahead() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.status = 'pending_payment' and new.check_in > (now() at time zone 'Asia/Kolkata')::date + 365 then
    raise exception 'too_far_ahead' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists bookings_book_ahead on public.bookings;
create trigger bookings_book_ahead before insert on public.bookings for each row execute function public.bookings_book_ahead();

create or replace function public.guest_request_cancel(p_code text, p_token uuid, p_reason text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare b public.bookings;
begin
  select * into b from public.bookings where code = p_code and access_token = p_token for update;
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

-- The Razorpay refund id of a second refund on a line that was already paid (money went out twice).
alter table public.refunds add column if not exists double_refund_id text;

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
    if r.status = 'processed' then
      -- Already paid (by Razorpay with another id, or by hand) and Razorpay sent money again: the guest got it twice.
      if r.double_refund_id is distinct from p_razorpay_refund_id then
        perform public.set_action('refund.double');
        update public.refunds set double_refund_id = p_razorpay_refund_id where id = r.id returning * into r;
        update public.bookings set needs_attention = public.add_flag(needs_attention, 'double_refund') where id = r.booking_id;
      end if;
      return r;
    end if;
    if exists (select 1 from public.refunds where razorpay_refund_id = p_razorpay_refund_id and id <> r.id) then
      raise warning 'Razorpay refund % already on another line, not % ', p_razorpay_refund_id, r.id;
      return r;
    end if;
    perform public.set_action('refund.processed');
    update public.refunds set status = 'processed', razorpay_refund_id = p_razorpay_refund_id,
           processed_at = coalesce(processed_at, now()), send_started_at = null
     where id = r.id returning * into r;
  else
    if r.status = 'processed' then return r; end if;
    if r.razorpay_refund_id is not null and r.razorpay_refund_id <> p_razorpay_refund_id then return r; end if;
    if r.status = 'failed' then return r; end if;
    if r.status <> 'pending' then return r; end if;
    if exists (select 1 from public.refunds where razorpay_refund_id = p_razorpay_refund_id and id <> r.id) then return r; end if;
    perform public.set_action('refund.failed');
    -- A send still running keeps its claim: nobody can start a second send until it finishes.
    update public.refunds set status = 'failed', razorpay_refund_id = p_razorpay_refund_id, processed_at = now(),
           send_started_at = case when send_started_at > now() - interval '10 minutes' then send_started_at end
     where id = r.id returning * into r;
  end if;
  return r;
end $$;
revoke execute on function public.apply_refund_event(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_refund_event(uuid, text, boolean) to service_role;

-- What the webhook calls: apply_refund_event + whether this event newly found a double refund (alert the owner once).
create or replace function public.refund_event(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid; v_before text; r public.refunds;
begin
  select id into v_id from public.refunds where id = p_refund_id;
  if v_id is null then select id into v_id from public.refunds where razorpay_refund_id = p_razorpay_refund_id; end if;
  select double_refund_id into v_before from public.refunds where id = v_id;
  r := public.apply_refund_event(p_refund_id, p_razorpay_refund_id, p_ok);
  if r.id is null then return jsonb_build_object('id', null); end if;
  return jsonb_build_object('id', r.id, 'status', r.status,
    'alert', case when r.double_refund_id is distinct from v_before then 'double_refund' end,
    'order_id', (select razorpay_order_id from public.bookings where id = r.booking_id));
end $$;
revoke execute on function public.refund_event(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.refund_event(uuid, text, boolean) to service_role;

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
  if r.send_started_at is not null and r.send_started_at > now() - interval '10 minutes' then
    raise exception 'refund_being_sent' using errcode = 'P0001';
  end if;
  -- The last online send got no answer (timeout): Razorpay may still have sent it. Wait for its word first.
  if r.status = 'failed' and r.razorpay_refund_id is null and r.processed_at > now() - interval '30 minutes' then
    raise exception 'refund_may_have_gone' using errcode = 'P0001';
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

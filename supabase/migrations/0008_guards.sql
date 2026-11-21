-- Guards found in the security review.
-- 1. A phone number can only have a few unpaid bookings holding rooms at once (stops "hold every room" scripts).
-- 2. The Google Sheet can't set a room count below the rooms already booked on a future night.

-- Unpaid bookings for this phone that still hold rooms right now.
create or replace function public.live_pending_for_phone(p_phone text) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select count(distinct b.id)::integer
    from public.bookings b
    join public.guests g on g.id = b.guest_id
    join public.holds h on h.booking_id = b.id
   where g.phone = p_phone
     and b.status = 'pending_payment'
     and h.status = 'active' and h.expires_at > now()
$$;

-- Rooms in the sheet whose new count is below the most rooms already booked or held on any night from today.
-- Returns [{resort, room, sheet, booked, night}], empty when all is fine.
create or replace function public.sync_room_conflicts(p_rooms jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with x as (
    select r.id, h.name as resort, r.name as room, (y ->> 'room_count')::integer as new_count
      from jsonb_array_elements(coalesce(p_rooms, '[]')) y
      join public.hotels h on h.slug = y ->> 'hotel_slug'
      join public.room_types r on r.hotel_id = h.id and r.name = y ->> 'name'
  ),
  used as (
    select x.id, n.night::date as night,
      coalesce((select sum(bi.rooms) from public.booking_items bi join public.bookings b on b.id = bi.booking_id
                 where bi.room_type_id = x.id
                   and b.status in ('confirmed', 'checked_in', 'completed', 'cancel_requested')
                   and b.check_in <= n.night and b.check_out > n.night), 0)
      + coalesce((select sum(ho.rooms) from public.holds ho
                   where ho.room_type_id = x.id and ho.status = 'active' and ho.expires_at > now()
                     and ho.from_date <= n.night and ho.to_date > n.night), 0) as rooms
      from x
      cross join lateral generate_series(
        public.today_ist()::timestamp,
        greatest(public.today_ist(),
          (select max(b.check_out) - 1 from public.booking_items bi join public.bookings b on b.id = bi.booking_id
            where bi.room_type_id = x.id),
          (select max(ho.to_date) - 1 from public.holds ho where ho.room_type_id = x.id))::timestamp,
        interval '1 day') n(night)
  ),
  peak as (
    select distinct on (id) id, night, rooms from used where rooms > 0 order by id, rooms desc, night
  )
  select coalesce(jsonb_agg(jsonb_build_object('resort', x.resort, 'room', x.room, 'sheet', x.new_count,
                                               'booked', p.rooms, 'night', p.night) order by x.resort, x.room), '[]')
    from x join peak p on p.id = x.id
   where x.new_count < p.rooms
$$;

revoke all on function public.live_pending_for_phone(text) from public, anon, authenticated;
revoke all on function public.sync_room_conflicts(jsonb) from public, anon, authenticated;
grant execute on function public.live_pending_for_phone(text) to service_role;
grant execute on function public.sync_room_conflicts(jsonb) to service_role;

-- ---------------------------------------------------------------- payments: each Razorpay payment counts once
-- Every payment id is recorded once. A retry of the same payment changes nothing; a second, different payment
-- for an already-paid booking is recorded and flagged for the owner (the guest was charged twice).
create table if not exists public.payments_seen (
  payment_id    text primary key,
  order_id      text not null,
  amount_paise  integer not null,
  at            timestamptz not null default now()
);
alter table public.payments_seen enable row level security;
revoke all on public.payments_seen from public, anon, authenticated;
grant all on public.payments_seen to service_role;

-- Same as 0002 plus: duplicate_payment, and no double counting on retries.
-- Returns: confirmed · already_processed · not_found · amount_mismatch · paid_no_room · paid_after_cancel · duplicate_payment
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

  -- Seen this payment before (a webhook retry)? Then nothing changes.
  insert into public.payments_seen (payment_id, order_id, amount_paise) values (p_payment_id, p_order_id, p_amount_paise)
  on conflict (payment_id) do nothing;
  if not found then return coalesce(b.needs_attention, 'already_processed'); end if;

  if b.status <> 'pending_payment' then
    if b.status in ('confirmed', 'checked_in', 'completed') then
      perform public.set_action('booking.duplicate_payment');
      update public.bookings set needs_attention = 'duplicate_payment', paid_paise = paid_paise + p_amount_paise
       where id = b.id;
      return 'duplicate_payment';
    end if;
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

revoke all on function public.confirm_booking_payment(text, text, integer) from public, anon, authenticated;
grant execute on function public.confirm_booking_payment(text, text, integer) to service_role;

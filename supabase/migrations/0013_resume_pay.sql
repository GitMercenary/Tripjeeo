-- "Complete payment" on the booking page: the payment order of an unpaid booking whose hold is still running.
-- Needs the booking code + secret token, like every guest lookup. Returns null when there is nothing to pay.
create or replace function public.guest_payment_order(p_code text, p_token uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('order_id', b.razorpay_order_id, 'total_paise', b.total_paise)
    from public.bookings b
   where b.code = p_code and b.access_token = p_token
     and b.status = 'pending_payment' and b.paid_paise = 0
     and exists (select 1 from public.holds h where h.booking_id = b.id and h.status = 'active' and h.expires_at > now())
$$;
revoke all on function public.guest_payment_order(text, uuid) from public, anon, authenticated;
grant execute on function public.guest_payment_order(text, uuid) to service_role;

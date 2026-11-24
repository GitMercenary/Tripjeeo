-- 0018_refund_send.sql: "Send refund now" in the admin, for refunds still pending (or failed).
-- Before any money moves, the refund is CLAIMED: only one click / tab / server can send it at a time,
-- so a guest is never refunded twice. The claim is released when the refund is marked sent or failed.
-- A claim older than 10 minutes is treated as stuck (server died mid-send) and can be taken again.

alter table public.refunds add column if not exists send_started_at timestamptz;

create or replace function public.claim_refund_send(p_refund_id uuid)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  select * into r from public.refunds where id = p_refund_id for update;
  if not found then raise exception 'refund_not_found' using errcode = 'P0001'; end if;
  if r.status not in ('pending', 'failed') then raise exception 'refund_already_sent' using errcode = 'P0001'; end if;
  if r.kind = 'none' or r.amount_paise <= 0 or r.razorpay_payment_id is null then
    raise exception 'refund_not_sendable' using errcode = 'P0001';
  end if;
  if r.send_started_at is not null and r.send_started_at > now() - interval '10 minutes' then
    raise exception 'refund_being_sent' using errcode = 'P0001';
  end if;
  perform set_config('app.reason', 'send refund', true);
  perform public.set_action('refund.send');
  update public.refunds set send_started_at = now() where id = p_refund_id returning * into r;
  return r;
end $$;

-- Same as 0002, plus: releases the claim.
create or replace function public.mark_refund_processed(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean default true)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'system:razorpay', true);
  perform public.set_action(case when p_ok then 'refund.processed' else 'refund.failed' end);
  update public.refunds set status = case when p_ok then 'processed' else 'failed' end::public.refund_status,
         razorpay_refund_id = p_razorpay_refund_id, processed_at = now(), send_started_at = null
   where id = p_refund_id returning * into r;
  return r;
end $$;

revoke execute on function public.claim_refund_send(uuid) from public, anon;
grant execute on function public.claim_refund_send(uuid) to authenticated, service_role;

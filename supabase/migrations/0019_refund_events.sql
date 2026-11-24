-- 0019_refund_events.sql: the refund line shows what really happened at Razorpay.
-- 1. apply_refund_event(): Razorpay's webhook says a refund was processed or failed → update our line.
--    A late "failed" about an older Razorpay refund never undoes a newer one. Repeats change nothing.
-- 2. mark_refund_processed(): a "failed" mark never overwrites a line Razorpay already confirmed
--    (a timeout can come back after the webhook said the money went).
-- 3. release_refund_claim(): free the "being sent" claim when nothing was sent (Razorpay check failed).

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
      -- A second Razorpay refund for the same line: keep the first, flag it loudly.
      raise warning 'refund % has two Razorpay refunds: % and %', r.id, r.razorpay_refund_id, p_razorpay_refund_id;
      return r;
    end if;
    perform public.set_action('refund.processed');
    update public.refunds set status = 'processed', razorpay_refund_id = p_razorpay_refund_id,
           processed_at = coalesce(processed_at, now()), send_started_at = null
     where id = r.id returning * into r;
  else
    -- Only the Razorpay refund now on the line (or a line with none yet) can be failed.
    if r.razorpay_refund_id is not null and r.razorpay_refund_id <> p_razorpay_refund_id then return r; end if;
    if r.status = 'failed' then return r; end if;  -- repeat
    if r.status not in ('pending', 'processed') then return r; end if;
    perform public.set_action('refund.failed');
    update public.refunds set status = 'failed', razorpay_refund_id = p_razorpay_refund_id,
           processed_at = now(), send_started_at = null
     where id = r.id returning * into r;
  end if;
  return r;
end $$;

create or replace function public.mark_refund_processed(p_refund_id uuid, p_razorpay_refund_id text, p_ok boolean default true)
returns public.refunds
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.refunds;
begin
  perform public.assert_owner();
  perform set_config('app.actor', 'system:razorpay', true);
  if not p_ok then
    select * into r from public.refunds where id = p_refund_id for update;
    if r.status = 'processed' and r.razorpay_refund_id is not null then
      update public.refunds set send_started_at = null where id = p_refund_id returning * into r;
      return r;
    end if;
  end if;
  perform public.set_action(case when p_ok then 'refund.processed' else 'refund.failed' end);
  update public.refunds set status = case when p_ok then 'processed' else 'failed' end::public.refund_status,
         razorpay_refund_id = p_razorpay_refund_id, processed_at = now(), send_started_at = null
   where id = p_refund_id returning * into r;
  return r;
end $$;

create or replace function public.release_refund_claim(p_refund_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_owner();
  update public.refunds set send_started_at = null where id = p_refund_id and status in ('pending', 'failed');
end $$;

-- Webhook only (service role). The owner never calls apply_refund_event.
revoke execute on function public.apply_refund_event(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.apply_refund_event(uuid, text, boolean) to service_role;
revoke execute on function public.release_refund_claim(uuid) from public, anon;
grant execute on function public.release_refund_claim(uuid) to authenticated, service_role;

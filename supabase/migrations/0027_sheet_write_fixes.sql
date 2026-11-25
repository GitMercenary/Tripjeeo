-- 0027_sheet_write_fixes.sql: fixes from the sheet test (Test 6), writing side.
-- 1. One hotel sheet is written by one server at a time: a job is not handed out while another job for the same
--    sheet is being written (two servers could pick the same free box and one booking vanished from the grid).
-- 2. A server reports back with the claim it was given: a stalled server that wakes up late can no longer mark a
--    job failed/done while another server is running it.
-- 3. A cancel for a booking that was never tried in the sheet queues nothing (no Cancellations line for a booking
--    that never reached the sheet).
-- 4. "Try again now" gives jobs that stopped after 20 tries a fresh start (sheet_jobs_reset).

create or replace function public.queue_sheet_write() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Paid: only for hotels that keep a sheet.
  if new.status = 'confirmed' and old.status = 'pending_payment'
     and exists (select 1 from public.hotels h where h.id = new.hotel_id and h.availability_sheet is not null) then
    insert into public.sheet_writes (booking_id, kind) values (new.id, 'book') on conflict (booking_id, kind) do nothing;
  end if;
  -- Cancelled: only bookings that were (or were going to be) written.
  if new.status = 'cancelled' and old.status <> 'cancelled'
     and exists (select 1 from public.sheet_writes w where w.booking_id = new.id and w.kind = 'book') then
    update public.sheet_writes set status = 'skipped', done_at = now()
     where booking_id = new.id and kind = 'book' and status in ('pending', 'failed');
    -- Never tried at all: nothing is in the sheet, so there is nothing to clear and nothing to record.
    if not exists (select 1 from public.sheet_writes w where w.booking_id = new.id and w.kind = 'book' and w.tries = 0 and w.status = 'skipped') then
      insert into public.sheet_writes (booking_id, kind) values (new.id, 'cancel') on conflict (booking_id, kind) do nothing;
    end if;
  end if;
  return new;
end $$;

drop function if exists public.sheet_jobs_claim(integer);
create or replace function public.sheet_jobs_claim(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb;
begin
  -- One claim at a time, and one job per hotel sheet per claim, so two servers never write the same sheet together.
  perform pg_advisory_xact_lock(hashtext('sheet_jobs_claim'));
  with c as (
    select x.id from (select distinct on (coalesce(h.availability_sheet, w.id::text)) w.id, w.created_at
      from public.sheet_writes w
      join public.bookings b on b.id = w.booking_id
      join public.hotels h on h.id = b.hotel_id
     where (w.status in ('pending', 'failed') or (w.status = 'working' and w.claimed_at < now() - interval '5 minutes'))
       and w.tries < 20
       and not (w.kind = 'cancel' and exists (
             select 1 from public.sheet_writes bw where bw.booking_id = w.booking_id and bw.kind = 'book'
                and bw.status = 'working' and bw.claimed_at >= now() - interval '5 minutes'))
       -- another server is writing this same hotel sheet right now
       and not exists (
             select 1 from public.sheet_writes o
               join public.bookings ob on ob.id = o.booking_id
               join public.hotels oh on oh.id = ob.hotel_id
              where o.id <> w.id and o.status = 'working' and o.claimed_at >= now() - interval '5 minutes'
                and h.availability_sheet is not null and oh.availability_sheet = h.availability_sheet)
     order by coalesce(h.availability_sheet, w.id::text), w.created_at) x
     order by x.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
  ), u as (
    update public.sheet_writes w set status = 'working', claimed_at = now(), tries = w.tries + 1
      from c where w.id = c.id
    returning w.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'kind', u.kind, 'tries', u.tries, 'claimed', u.claimed_at,
      'sheet', h.availability_sheet, 'hotel', h.name,
      'code', b.code, 'check_in', b.check_in, 'check_out', b.check_out, 'guests', b.adults + b.children,
      'guest_name', g.full_name, 'phone', g.phone, 'paid_paise', b.paid_paise,
      'booked_on', (b.created_at at time zone 'Asia/Kolkata')::date,
      'cancelled_on', (b.cancelled_at at time zone 'Asia/Kolkata')::date,
      'reason', (select r.reason from public.refunds r where r.booking_id = b.id order by r.created_at desc limit 1),
      'refund_paise', (select r.amount_paise from public.refunds r where r.booking_id = b.id order by r.created_at desc limit 1),
      'rooms', coalesce((select jsonb_agg(jsonb_build_object('name', rt.name, 'rooms', bi.rooms) order by rt.sort_order, rt.name)
                           from public.booking_items bi join public.room_types rt on rt.id = bi.room_type_id
                          where bi.booking_id = b.id), '[]'::jsonb),
      'hotel_rooms', coalesce((select jsonb_agg(jsonb_build_object('name', rt.name, 'room_count', rt.room_count))
                                 from public.room_types rt where rt.hotel_id = h.id), '[]'::jsonb)
    ) order by u.created_at), '[]'::jsonb)
    into out
    from u
    join public.bookings b on b.id = u.booking_id
    join public.hotels h on h.id = b.hotel_id
    join public.guests g on g.id = b.guest_id;
  return out;
end $$;

-- The server reports back with the claim it was given. A late report from a server that lost its job is ignored.
drop function if exists public.sheet_job_done(uuid, boolean, text);
create or replace function public.sheet_job_done(p_id uuid, p_ok boolean, p_error text default null, p_claim timestamptz default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.sheet_writes
     set status = case when p_ok then 'done' else 'failed' end,
         last_error = case when p_ok then null else left(coalesce(p_error, 'unknown error'), 500) end,
         done_at = case when p_ok then now() else null end
   where id = p_id and status = 'working' and (p_claim is null or claimed_at = p_claim)
$$;

-- "Try again now": jobs that stopped after 20 tries start again.
create or replace function public.sheet_jobs_reset() returns integer
language sql security definer set search_path = public, pg_temp as $$
  with r as (update public.sheet_writes set tries = 0 where status = 'failed' and tries >= 20 returning 1)
  select count(*)::integer from r
$$;

revoke execute on function public.queue_sheet_write(), public.sheet_jobs_claim(integer), public.sheet_job_done(uuid, boolean, text, timestamptz),
  public.sheet_jobs_reset() from public, anon, authenticated;
grant execute on function public.sheet_jobs_claim(integer), public.sheet_job_done(uuid, boolean, text, timestamptz),
  public.sheet_jobs_reset() to service_role;

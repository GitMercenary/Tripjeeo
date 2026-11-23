-- 0017_sheet_writes.sql: online bookings are written back into the hotel's own availability sheet.
-- Paid booking  → "ONLINE · <code> · <guest> · <n> guests" in free boxes of the month tabs + a line in the Bookings tab.
-- Cancelled     → those boxes are cleared, the line moves from Bookings to Cancellations.
-- The database only keeps a to-do list (one row per booking and kind). A trigger fills it, so every way a booking gets
-- paid or cancelled is covered. The server does the Google part and marks each row done or failed; failed rows are
-- tried again after the next payment, cancel or Sync. Writing is idempotent (by booking code), so a retry never writes twice.

create table public.sheet_writes (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references public.bookings(id) on delete cascade,
  kind        text not null check (kind in ('book', 'cancel')),
  status      text not null default 'pending' check (status in ('pending', 'working', 'done', 'failed', 'skipped')),
  tries       integer not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz,
  done_at     timestamptz,
  unique (booking_id, kind)
);
create index sheet_writes_open_idx on public.sheet_writes(created_at) where status in ('pending', 'working', 'failed');
alter table public.sheet_writes enable row level security;
revoke all on public.sheet_writes from public, anon, authenticated;
grant all on public.sheet_writes to service_role;
grant select on public.sheet_writes to authenticated;
create policy sheet_writes_read on public.sheet_writes for select to authenticated using (public.is_owner());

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
    insert into public.sheet_writes (booking_id, kind) values (new.id, 'cancel') on conflict (booking_id, kind) do nothing;
  end if;
  return new;
end $$;

create trigger bookings_sheet_write after update of status on public.bookings
  for each row when (old.status is distinct from new.status) execute function public.queue_sheet_write();

-- Takes up to p_limit open to-dos (oldest first) with everything the sheet needs. A row left "working" for 5 minutes
-- (server stopped half way) is taken again. A cancel waits while its booking is still being written.
create or replace function public.sheet_jobs_claim(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb;
begin
  with c as (
    select w.id from public.sheet_writes w
     where (w.status in ('pending', 'failed') or (w.status = 'working' and w.claimed_at < now() - interval '5 minutes'))
       and w.tries < 20
       and not (w.kind = 'cancel' and exists (
             select 1 from public.sheet_writes b where b.booking_id = w.booking_id and b.kind = 'book'
                and b.status = 'working' and b.claimed_at >= now() - interval '5 minutes'))
     order by w.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 50))
     for update skip locked
  ), u as (
    update public.sheet_writes w set status = 'working', claimed_at = now(), tries = w.tries + 1
      from c where w.id = c.id
    returning w.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'kind', u.kind, 'tries', u.tries,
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

-- The server reports back. A failure keeps the reason (shown in the admin) and is tried again later.
create or replace function public.sheet_job_done(p_id uuid, p_ok boolean, p_error text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  update public.sheet_writes
     set status = case when p_ok then 'done' else 'failed' end,
         last_error = case when p_ok then null else left(coalesce(p_error, 'unknown error'), 500) end,
         done_at = case when p_ok then now() else null end
   where id = p_id and status = 'working'
$$;

-- To-dos that keep failing, for the admin.
create or replace function public.sheet_write_problems(p_limit integer default 20) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'at'), '[]'::jsonb) from (
    select jsonb_build_object('code', b.code, 'hotel', h.name, 'kind', w.kind, 'tries', w.tries, 'error', w.last_error, 'at', w.created_at) x
      from public.sheet_writes w
      join public.bookings b on b.id = w.booking_id
      join public.hotels h on h.id = b.hotel_id
     where w.status = 'failed'
     order by w.created_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
  ) t
$$;

revoke execute on function public.queue_sheet_write(), public.sheet_jobs_claim(integer), public.sheet_job_done(uuid, boolean, text),
  public.sheet_write_problems(integer) from public, anon, authenticated;
grant execute on function public.sheet_jobs_claim(integer), public.sheet_job_done(uuid, boolean, text),
  public.sheet_write_problems(integer) to service_role;

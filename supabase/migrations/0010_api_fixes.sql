-- Fixes from the API test round.

-- 1. Checkout limit per visitor, kept in the database so every server instance shares one count.
create table if not exists public.checkout_attempts (
  ip  text not null,
  at  timestamptz not null default now()
);
create index if not exists checkout_attempts_ip_at on public.checkout_attempts (ip, at);
alter table public.checkout_attempts enable row level security;
revoke all on public.checkout_attempts from public, anon, authenticated;
grant all on public.checkout_attempts to service_role;

-- true = allowed (and counted); false = this visitor already made p_limit checkouts in the window.
create or replace function public.checkout_attempt(p_ip text, p_limit integer, p_window_seconds integer) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(hashtext('checkout_attempt:' || p_ip));
  delete from public.checkout_attempts where at < now() - make_interval(secs => p_window_seconds * 2);
  select count(*) into n from public.checkout_attempts
   where ip = p_ip and at > now() - make_interval(secs => p_window_seconds);
  if n >= p_limit then return false; end if;
  insert into public.checkout_attempts (ip) values (p_ip);
  return true;
end $$;
revoke all on function public.checkout_attempt(text, integer, integer) from public, anon, authenticated;
grant execute on function public.checkout_attempt(text, integer, integer) to service_role;

-- 2. Car / bike requests: a missing or non-number seats/bikes/days is refused (before, null slipped past
--    "not in (5,7)" because null comparisons are never true). Returns a precise code per field.
create or replace function public.guest_add_request(p_code text, p_token uuid, p_kind text, p_details jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  b      public.bookings;
  v_seats integer;
  v_bikes integer;
  v_days  integer;
  v_from  text := btrim(coalesce(p_details->>'from', ''));
  v_when  text := btrim(coalesce(p_details->>'when', ''));
  v_pick  text := btrim(coalesce(p_details->>'pickup', ''));
begin
  if p_kind not in ('car', 'bike') then return 'bad_kind'; end if;
  select * into b from public.bookings where code = p_code and access_token = p_token for update;
  if not found then return 'not_found'; end if;
  if b.status not in ('confirmed', 'checked_in') then return 'not_confirmed'; end if;

  if p_kind = 'car' then
    if b.car_request is not null then return 'already_requested'; end if;
    begin v_seats := (p_details->>'seats')::integer; exception when others then v_seats := null; end;
    if v_seats is null or v_seats not in (5, 7) then return 'bad_seats'; end if;
    if v_from = '' then return 'bad_from'; end if;
    if length(v_from) > 80 or length(v_when) > 60 then return 'too_long'; end if;
    update public.bookings set car_request = jsonb_build_object('seats', v_seats, 'from', v_from, 'when', v_when, 'at', now()) where id = b.id;
  else
    if b.bike_request is not null then return 'already_requested'; end if;
    begin v_bikes := (p_details->>'bikes')::integer; exception when others then v_bikes := null; end;
    begin v_days := (p_details->>'days')::integer; exception when others then v_days := null; end;
    if v_bikes is null or v_bikes not between 1 and 10 then return 'bad_bikes'; end if;
    if v_days is null or v_days not between 1 and 14 then return 'bad_days'; end if;
    if length(v_pick) > 60 then return 'too_long'; end if;
    update public.bookings set bike_request = jsonb_build_object('bikes', v_bikes, 'days', v_days, 'pickup', v_pick, 'at', now()) where id = b.id;
  end if;
  return 'ok';
end $$;
revoke all on function public.guest_add_request(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.guest_add_request(text, uuid, text, jsonb) to service_role;

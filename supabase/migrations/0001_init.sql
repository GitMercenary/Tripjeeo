-- 0001_init.sql: tables, enums, role helpers, audit.
-- Money is always integer paise (₹1 = 100). Dates are hotel-local (Asia/Kolkata).
-- Night ranges are half-open: [from_date, to_date) = the nights slept. 12→14 Dec = nights of 12 and 13.

-- ---------------------------------------------------------------- enums
create type public.hotel_status   as enum ('draft', 'hidden', 'live', 'paused');
create type public.user_role      as enum ('owner', 'staff', 'reception');
create type public.booking_status as enum (
  'pending_payment', 'confirmed', 'checked_in', 'completed',
  'cancel_requested', 'cancelled', 'no_show'
);
create type public.booking_source as enum ('website', 'phone', 'walk_in');
create type public.hold_status    as enum ('active', 'converted', 'released', 'expired');
create type public.block_kind     as enum ('walk_in', 'closure');
create type public.refund_kind    as enum ('full', 'partial', 'none');
create type public.refund_status  as enum ('pending', 'processed', 'failed', 'not_applicable');
create type public.payout_status  as enum ('pending', 'paid');

-- ---------------------------------------------------------------- helpers
create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- hotels
create table public.hotels (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name                text not null,
  status              public.hotel_status not null default 'draft',  -- guests only see 'live'
  area                text,                       -- village / locality, e.g. Ganeshgudi
  address             text,
  description         text,
  lat                 numeric(9,6),               -- map pin
  lng                 numeric(9,6),
  maps_url            text,
  check_in_time       time not null default '13:00',
  check_out_time      time not null default '11:00',
  amenities           text[] not null default '{}',
  cancellation_policy text,                       -- shown to guests
  house_rules         text,                       -- children, extra bed, pets, ID
  photos              jsonb not null default '[]', -- [{path, alt}] in Storage bucket hotel-photos
  contact_phone       text,                       -- never shown to guests
  commission_pct      numeric(5,2) not null default 0 check (commission_pct between 0 and 100),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create trigger hotels_touch before update on public.hotels
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- room types
create table public.room_types (
  id                  uuid primary key default gen_random_uuid(),
  hotel_id            uuid not null references public.hotels(id) on delete restrict,
  name                text not null,
  description         text,
  room_count          integer not null check (room_count >= 0),   -- THE shared room count
  max_guests          integer not null default 2 check (max_guests > 0),
  weekday_price_paise integer not null check (weekday_price_paise >= 0),
  weekend_price_paise integer not null check (weekend_price_paise >= 0), -- Fri + Sat nights
  extra_adult_paise   integer not null default 0 check (extra_adult_paise >= 0),
  meals               text,                        -- e.g. 'Breakfast included'
  photos              jsonb not null default '[]',
  is_active           boolean not null default true,  -- false = not sold at all
  sort_order          integer not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (hotel_id, name)
);
create index room_types_hotel_idx on public.room_types(hotel_id);
create trigger room_types_touch before update on public.room_types
  for each row execute function public.touch_updated_at();

-- Season / peak prices for a date range. Latest created row wins on overlap.
create table public.rate_overrides (
  id            uuid primary key default gen_random_uuid(),
  room_type_id  uuid not null references public.room_types(id) on delete cascade,
  from_date     date not null,
  to_date       date not null,            -- exclusive
  price_paise   integer not null check (price_paise >= 0),
  label         text,                     -- e.g. 'Peak 20 Dec–2 Jan'
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  check (to_date > from_date)
);
create index rate_overrides_rt_idx on public.rate_overrides(room_type_id, from_date, to_date);

-- ---------------------------------------------------------------- people
-- One row per staff login. Guests have no profile (they never log in to tables).
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  role        public.user_role not null,
  hotel_id    uuid references public.hotels(id) on delete restrict,
  full_name   text not null,
  phone       text,               -- E.164, used for phone-OTP login
  is_active   boolean not null default true,   -- owner can remove access any time
  created_at  timestamptz not null default now(),
  check ((role = 'reception') = (hotel_id is not null))  -- reception = exactly one hotel
);
create index profiles_hotel_idx on public.profiles(hotel_id);

create table public.guests (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null,
  phone       text not null,      -- WhatsApp number, E.164
  email       text,
  created_at  timestamptz not null default now()
);
create index guests_phone_idx on public.guests(phone);

-- ---------------------------------------------------------------- role helpers
-- SECURITY DEFINER so RLS policies can call them without recursing into profiles' own RLS.
create or replace function public.my_role() returns public.user_role
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.profiles where id = auth.uid() and is_active
$$;

create or replace function public.my_hotel_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select hotel_id from public.profiles where id = auth.uid() and is_active and role = 'reception'
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() = 'owner', false)
$$;

create or replace function public.is_owner_or_staff() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.my_role() in ('owner', 'staff'), false)
$$;

-- ---------------------------------------------------------------- bookings
create sequence public.booking_code_seq;

-- Neutral prefix on purpose: brand not decided. Format BK-YYMM-NNNN (IST month).
create or replace function public.gen_booking_code() returns text
language sql volatile as $$
  select 'BK-' || to_char(now() at time zone 'Asia/Kolkata', 'YYMM') || '-'
         || lpad(nextval('public.booking_code_seq')::text, 4, '0')
$$;

create table public.bookings (
  id                     uuid primary key default gen_random_uuid(),
  code                   text not null unique default public.gen_booking_code(),
  access_token           uuid not null default gen_random_uuid(), -- secret for the guest's booking link
  hotel_id               uuid not null references public.hotels(id) on delete restrict,
  guest_id               uuid not null references public.guests(id) on delete restrict,
  status                 public.booking_status not null default 'pending_payment',
  source                 public.booking_source not null default 'website',
  check_in               date not null,
  check_out              date not null,
  adults                 integer not null default 1 check (adults >= 1),
  children               integer not null default 0 check (children >= 0),
  arrival_window         text,
  notes                  text,
  car_request            jsonb,                 -- {seats: 5|7, from: 'Hubli'} → WhatsApp to Sadik's team
  total_paise            integer not null check (total_paise >= 0),  -- price locked at checkout
  paid_paise             integer not null default 0 check (paid_paise >= 0),
  razorpay_order_id      text unique,
  razorpay_payment_id    text unique,
  paid_at                timestamptz,
  confirmed_at           timestamptz,
  checked_in_at          timestamptz,
  cancelled_at           timestamptz,
  status_before_cancel_request public.booking_status,
  cancel_request_reason  text,
  cancel_requested_by    uuid,
  needs_attention        text,                  -- e.g. 'paid_no_room', 'amount_mismatch' → owner's "Needs you"
  seen_by_reception_at   timestamptz,           -- red "New" dot
  created_by             uuid default auth.uid(),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (check_out > check_in),
  check (check_out - check_in <= 30)
);
create index bookings_hotel_dates_idx on public.bookings(hotel_id, check_in, check_out);
create index bookings_status_idx on public.bookings(status);
create trigger bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();

create table public.booking_items (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null references public.bookings(id) on delete cascade,
  room_type_id  uuid not null references public.room_types(id) on delete restrict,
  rooms         integer not null check (rooms > 0),
  price_paise   integer not null check (price_paise >= 0),  -- all nights × rooms
  nightly       jsonb not null default '[]',               -- [{night, price_paise}] per room
  unique (booking_id, room_type_id)
);
create index booking_items_rt_idx on public.booking_items(room_type_id);

-- 10-minute hold while the guest pays. Counted as taken while active and not expired.
create table public.holds (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid references public.bookings(id) on delete cascade,
  room_type_id  uuid not null references public.room_types(id) on delete cascade,
  from_date     date not null,
  to_date       date not null,
  rooms         integer not null check (rooms > 0),
  status        public.hold_status not null default 'active',
  expires_at    timestamptz not null default now() + interval '10 minutes',
  created_at    timestamptz not null default now(),
  check (to_date > from_date)
);
create index holds_active_idx on public.holds(room_type_id, from_date, to_date) where status = 'active';
create index holds_booking_idx on public.holds(booking_id);

-- Walk-in blocks (N rooms of a type) and closures (a type or the whole hotel shut for dates).
create table public.blocks (
  id             uuid primary key default gen_random_uuid(),
  client_op_id   uuid not null unique default gen_random_uuid(), -- offline outbox idempotency key
  hotel_id       uuid not null references public.hotels(id) on delete cascade,
  room_type_id   uuid references public.room_types(id) on delete cascade, -- null = whole hotel (closure only)
  kind           public.block_kind not null,
  from_date      date not null,
  to_date        date not null,
  rooms          integer,
  guest_name     text,
  guest_phone    text,
  note           text,                       -- closure reason, e.g. 'pool repair'
  conflict       boolean not null default false, -- offline replay found the room already sold → owner decides
  queued_at      timestamptz,                -- when reception tapped it (offline); null = made online
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  released_at    timestamptz,
  released_by    uuid,
  release_reason text,
  check (to_date > from_date),
  check ((kind = 'walk_in' and room_type_id is not null and rooms > 0)
      or (kind = 'closure' and rooms is null))
);
create index blocks_active_idx on public.blocks(hotel_id, room_type_id, from_date, to_date) where released_at is null;

-- ---------------------------------------------------------------- money
create table public.refunds (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          uuid not null references public.bookings(id) on delete restrict,
  kind                public.refund_kind not null,
  amount_paise        integer not null check (amount_paise >= 0),
  reason              text not null check (length(btrim(reason)) > 0),
  status              public.refund_status not null default 'pending',
  razorpay_payment_id text,
  razorpay_refund_id  text unique,
  deduct_from_payout  boolean not null default false, -- owner chooses whether the hotel bears it
  created_by          uuid default auth.uid(),
  created_at          timestamptz not null default now(),
  processed_at        timestamptz,
  check (kind <> 'none' or amount_paise = 0)
);
create index refunds_booking_idx on public.refunds(booking_id);

create table public.payouts (
  id               uuid primary key default gen_random_uuid(),
  hotel_id         uuid not null references public.hotels(id) on delete restrict,
  period_from      date not null,
  period_to        date not null,
  bookings_count   integer not null default 0,
  collected_paise  bigint not null default 0,
  refunded_paise   bigint not null default 0,
  commission_paise bigint not null default 0,
  payable_paise    bigint not null default 0,
  status           public.payout_status not null default 'pending',
  paid_at          timestamptz,
  reference        text,                    -- UTR / bank ref
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now(),
  check (period_to >= period_from)
);
create index payouts_hotel_idx on public.payouts(hotel_id, period_from);

-- Razorpay webhook dedupe (x-razorpay-event-id).
create table public.payment_events (
  event_id     text primary key,
  event        text not null,
  payload      jsonb not null,
  result       text,
  received_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- audit
create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid,          -- auth.uid(); null = server/system
  actor_role  text,
  actor_label text,          -- e.g. 'system:razorpay'
  action      text not null, -- e.g. 'booking.cancel' or 'blocks.insert'
  entity      text not null,
  entity_id   text,
  hotel_id    uuid,
  before      jsonb,
  after       jsonb,
  reason      text
);
create index audit_log_entity_idx on public.audit_log(entity, entity_id);
create index audit_log_hotel_idx on public.audit_log(hotel_id, at desc);

-- Functions set these transaction-local settings before writing:
--   app.reason  (why), app.action (named action), app.actor (label for server writes).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  rec_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  rec_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  rec     jsonb := coalesce(rec_new, rec_old);
begin
  if tg_op = 'UPDATE' and rec_old = rec_new then return null; end if;
  insert into public.audit_log (actor, actor_role, actor_label, action, entity, entity_id, hotel_id, before, after, reason)
  values (
    auth.uid(),
    public.my_role()::text,
    nullif(current_setting('app.actor', true), ''),
    coalesce(nullif(current_setting('app.action', true), ''), tg_table_name || '.' || lower(tg_op)),
    tg_table_name,
    rec ->> 'id',
    coalesce((rec ->> 'hotel_id')::uuid, case when tg_table_name = 'hotels' then (rec ->> 'id')::uuid end),
    rec_old,
    rec_new,
    nullif(current_setting('app.reason', true), '')
  );
  return null;
end $$;

create trigger audit_hotels         after insert or update or delete on public.hotels         for each row execute function public.audit_row();
create trigger audit_room_types     after insert or update or delete on public.room_types     for each row execute function public.audit_row();
create trigger audit_rate_overrides after insert or update or delete on public.rate_overrides for each row execute function public.audit_row();
create trigger audit_profiles       after insert or update or delete on public.profiles       for each row execute function public.audit_row();
create trigger audit_bookings       after insert or update or delete on public.bookings       for each row execute function public.audit_row();
create trigger audit_booking_items  after insert or update or delete on public.booking_items  for each row execute function public.audit_row();
create trigger audit_blocks         after insert or update or delete on public.blocks         for each row execute function public.audit_row();
create trigger audit_refunds        after insert or update or delete on public.refunds        for each row execute function public.audit_row();
create trigger audit_payouts        after insert or update or delete on public.payouts        for each row execute function public.audit_row();

-- Append-only.
create or replace function public.audit_log_immutable() returns trigger
language plpgsql as $$ begin raise exception 'audit_log is append-only' using errcode = '42501'; end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();

-- 0003_rls.sql: row-level security + grants.
-- Roles (profiles.role):
--   owner     = everything (Sadik).
--   staff     = read all; toggle hotel status / room type on-off; desk actions. No refunds, no price changes.
--   reception = ONE hotel: read its hotel, room types, bookings, blocks, guests; desk actions via functions.
--               Never refunds, rate overrides, payouts, audit log, other hotels.
-- Guests never touch tables: the Next.js server uses the service role (bypasses RLS) for guest flows.
-- Writes to bookings/blocks happen only through SECURITY DEFINER functions in 0002 (lock + rules + audit).

alter table public.hotels         enable row level security;
alter table public.room_types     enable row level security;
alter table public.rate_overrides enable row level security;
alter table public.profiles       enable row level security;
alter table public.guests         enable row level security;
alter table public.bookings       enable row level security;
alter table public.booking_items  enable row level security;
alter table public.holds          enable row level security;
alter table public.blocks         enable row level security;
alter table public.refunds        enable row level security;
alter table public.payouts        enable row level security;
alter table public.payment_events enable row level security;
alter table public.audit_log      enable row level security;

-- ---------------------------------------------------------------- grants
-- Supabase grants ALL to anon/authenticated by default. Take it back, then grant only what's needed.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.hotels, public.room_types, public.profiles, public.guests,
                public.bookings, public.booking_items, public.blocks,
                public.holds, public.rate_overrides, public.refunds, public.payouts, public.audit_log
  to authenticated;
grant insert, update, delete on public.hotels, public.room_types, public.rate_overrides,
                                public.profiles, public.payouts
  to authenticated;
grant update on public.bookings to authenticated;  -- owner only (policy) + reason guard (trigger)

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Functions a logged-in user may call (each checks role/hotel inside).
grant execute on function
  public.my_role(), public.my_hotel_id(), public.is_owner(), public.is_owner_or_staff(), public.today_ist(),
  public.room_availability(uuid, date, date), public.available_rooms(uuid, date, date),
  public.create_block(uuid, uuid, date, date, integer, text, text, text, timestamptz),
  public.close_dates(uuid, uuid, uuid, date, date, text, timestamptz),
  public.release_block(uuid, text),
  public.set_booking_status(uuid, public.booking_status, text),
  public.request_cancel(uuid, text),
  public.decline_cancel_request(uuid, text),
  public.cancel_booking(uuid, public.refund_kind, text, integer, boolean),
  public.override_booking_price(uuid, integer, text),
  public.mark_bookings_seen(uuid[]),
  public.nightly_prices(uuid, date, date), public.quote_paise(uuid, date, date, integer)
  to authenticated;
-- Server-only (service_role): create_hold, create_pending_booking, confirm_booking_payment,
-- mark_refund_processed, expire_holds, gen_booking_code.

-- ---------------------------------------------------------------- policies
-- hotels
create policy hotels_read on public.hotels for select to authenticated
  using (public.is_owner_or_staff() or id = public.my_hotel_id());
create policy hotels_insert on public.hotels for insert to authenticated with check (public.is_owner());
create policy hotels_update on public.hotels for update to authenticated
  using (public.is_owner_or_staff()) with check (public.is_owner_or_staff());  -- staff limited by trigger
create policy hotels_delete on public.hotels for delete to authenticated using (public.is_owner());

-- room_types (prices are public on the website anyway; reception may read, never write)
create policy room_types_read on public.room_types for select to authenticated
  using (public.is_owner_or_staff() or hotel_id = public.my_hotel_id());
create policy room_types_insert on public.room_types for insert to authenticated with check (public.is_owner());
create policy room_types_update on public.room_types for update to authenticated
  using (public.is_owner_or_staff()) with check (public.is_owner_or_staff());
create policy room_types_delete on public.room_types for delete to authenticated using (public.is_owner());

-- rate_overrides: owner writes; staff reads
create policy rate_overrides_read on public.rate_overrides for select to authenticated using (public.is_owner_or_staff());
create policy rate_overrides_write on public.rate_overrides for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- profiles: see yourself; owner/staff see all; owner manages logins
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_owner_or_staff());
create policy profiles_write on public.profiles for all to authenticated
  using (public.is_owner()) with check (public.is_owner());

-- guests: owner/staff all; reception only guests with a booking at its hotel
create policy guests_read on public.guests for select to authenticated
  using (public.is_owner_or_staff()
         or exists (select 1 from public.bookings b where b.guest_id = guests.id and b.hotel_id = public.my_hotel_id()));

-- bookings
create policy bookings_read on public.bookings for select to authenticated
  using (public.is_owner_or_staff() or hotel_id = public.my_hotel_id());
create policy bookings_update_owner on public.bookings for update to authenticated
  using (public.is_owner()) with check (public.is_owner());

create policy booking_items_read on public.booking_items for select to authenticated
  using (exists (select 1 from public.bookings b where b.id = booking_items.booking_id));  -- inherits bookings RLS

-- holds: owner/staff only (reception just sees the free count)
create policy holds_read on public.holds for select to authenticated using (public.is_owner_or_staff());

-- blocks: read own hotel; writes only via create_block / close_dates / release_block
create policy blocks_read on public.blocks for select to authenticated
  using (public.is_owner_or_staff() or hotel_id = public.my_hotel_id());

-- money + log: owner only
create policy refunds_read on public.refunds for select to authenticated using (public.is_owner());
create policy payouts_owner on public.payouts for all to authenticated
  using (public.is_owner()) with check (public.is_owner());
create policy audit_read on public.audit_log for select to authenticated using (public.is_owner());
-- payment_events: no policy = service role only.

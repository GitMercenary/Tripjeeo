-- Faster lookups for the busiest checks. Indexes only: nothing changes in what the site does.

-- "Does this booking still hold rooms?" (phone cap, repeat checkout, guest booking page).
create index if not exists holds_booking_active_idx on public.holds (booking_id, expires_at) where status = 'active';

-- A phone's unpaid bookings (guests -> bookings join).
create index if not exists bookings_guest_pending_idx on public.bookings (guest_id) where status = 'pending_payment';

-- The checkout-limit cleanup deletes old attempts by time on every checkout.
create index if not exists checkout_attempts_at_idx on public.checkout_attempts (at);

// Guest checkout: create pending booking + 10-min hold (one SQL transaction), then a payment order
// for the server-computed total. The browser opens Razorpay Checkout with the returned order id.
// Without Razorpay keys (dev / preview draft) the order is a stub; see src/lib/payments.ts.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { createOrder } from '@/lib/razorpay';
import { httpStatusFor } from '@/lib/db-errors';
import { paymentsMode, razorpayKeys, stubOrderId } from '@/lib/payments';
import { addDays, isIsoDate, nightsBetween, todayIST, MAX_BOOK_AHEAD_DAYS, MAX_GUESTS, MAX_NIGHTS } from '@/lib/dates';
import { isUuid, validateGuest } from '@/lib/validate';
import { clientIp, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  hotelId?: unknown;
  checkIn?: unknown;
  checkOut?: unknown;
  items?: unknown;
  guest?: { full_name?: unknown; phone?: unknown; email?: unknown };
  adults?: unknown;
  children?: unknown;
  arrivalWindow?: unknown;
  notes?: unknown;
  checkoutKey?: unknown; // random id the browser keeps: only it gets a repeat checkout's booking back
};

type Booking = { id: string; code: string; access_token: string; total_paise: number; razorpay_order_id: string | null };

const MAX_ROOMS_PER_BOOKING = 10;
const MAX_PENDING_PER_PHONE = 2;
const IP_LIMIT = 8; // checkouts per visitor per 10 minutes
// Rooms one visitor can hold unpaid at the same time (phones aren't verified, so the per-phone cap alone
// can be dodged with made-up numbers). Same as one full booking.
const MAX_HELD_ROOMS_PER_IP = MAX_ROOMS_PER_BOOKING;
const IP_WINDOW_SECONDS = 10 * 60;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const mode = paymentsMode();
  if (mode === 'off') return fail('not_configured', 503);

  const parsed = await readJson<Body>(req);
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  // Rate limits: checkout_attempt (per visitor), live_pending_for_phone (per phone) and held rooms per visitor, all in the database.

  // Shape checks here; every business rule (live hotel, free rooms, capacity, price) is enforced in SQL.
  if (!isUuid(b.hotelId)) return fail('hotel_not_found');
  if (!isIsoDate(b.checkIn) || !isIsoDate(b.checkOut) || b.checkOut <= b.checkIn) return fail('invalid_dates');
  if (nightsBetween(b.checkIn, b.checkOut) > MAX_NIGHTS) return fail('stay_too_long');
  if (b.checkIn > addDays(todayIST(), MAX_BOOK_AHEAD_DAYS)) return fail('too_far_ahead'); // same limit as the date picker
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length < 1 || items.length > 5) return fail('invalid_rooms');
  const cleanItems: { room_type_id: string; rooms: number }[] = [];
  for (const it of items as { room_type_id?: unknown; rooms?: unknown }[]) {
    if (!isUuid(it?.room_type_id) || !Number.isInteger(it.rooms) || (it.rooms as number) < 1 || (it.rooms as number) > 20) return fail('invalid_rooms');
    // The same room type twice is one line with the rooms added up.
    const same = cleanItems.find((c) => c.room_type_id === it.room_type_id);
    if (same) same.rooms += it.rooms as number;
    else cleanItems.push({ room_type_id: it.room_type_id, rooms: it.rooms as number });
  }
  // Guest counts must be real whole numbers: at least 1 adult, 0 or more children. Nothing is quietly changed.
  const adults = b.adults === undefined ? 1 : b.adults;
  const children = b.children === undefined ? 0 : b.children;
  if (!Number.isInteger(adults) || (adults as number) < 1 || (adults as number) > MAX_GUESTS) return fail('bad_adults');
  if (!Number.isInteger(children) || (children as number) < 0 || (children as number) > MAX_GUESTS) return fail('bad_children');

  const g = validateGuest({
    fullName: str(b.guest?.full_name),
    phone: str(b.guest?.phone),
    email: str(b.guest?.email),
    arrivalWindow: str(b.arrivalWindow),
    notes: str(b.notes),
  });
  // Name/phone missing is the usual case; a bad email or a too-long note gets its own words.
  if (!g.ok) return fail(g.errors.fullName || g.errors.phone ? 'guest_details_required' : g.errors.email ? 'bad_email' : 'notes_too_long');

  // Anti-abuse: unpaid checkouts hold rooms for 10 minutes, so cap how much one visitor / one phone can hold.
  if (cleanItems.reduce((n, it) => n + it.rooms, 0) > MAX_ROOMS_PER_BOOKING) return fail('too_many_rooms');
  const ip = clientIp(req);
  const attempt = await rpc<boolean>('checkout_attempt', { p_ip: ip, p_limit: IP_LIMIT, p_window_seconds: IP_WINDOW_SECONDS });
  if (attempt.error) return fail('failed', 500);
  // Over the limit: only a repeat of a checkout already made goes through (it gets that booking back);
  // with both caps at 0 nothing new can be created.
  const limited = attempt.data === false;

  // Same guest sending the same checkout again (double-click, retry) gets their own unpaid booking back.
  // The per-phone cap is checked inside, under one lock.
  const created = await rpc<Booking>('website_checkout', {
    p_hotel_id: b.hotelId,
    p_check_in: b.checkIn,
    p_check_out: b.checkOut,
    p_items: cleanItems,
    p_guest: { full_name: g.value.full_name, phone: g.value.phone, email: g.value.email ?? '' },
    p_adults: adults,
    p_children: children,
    p_arrival_window: g.value.arrivalWindow,
    p_notes: g.value.notes,
    p_max_pending: limited ? 0 : MAX_PENDING_PER_PHONE,
    p_ip: ip,
    p_max_rooms_per_ip: limited ? 0 : MAX_HELD_ROOMS_PER_IP,
    p_checkout_key: isUuid(b.checkoutKey) ? b.checkoutKey : null,
  });
  if (created.error || !created.data) {
    const code = (created.error ?? 'failed').trim();
    if (limited) return fail('too_many_attempts', 429);
    return fail(code, code === 'too_many_pending' || code === 'too_many_rooms_held' ? 429 : httpStatusFor(code));
  }
  const booking = created.data;

  if (mode === 'stub') {
    if (!booking.razorpay_order_id) await rpc('attach_payment_order', { p_booking_id: booking.id, p_order_id: stubOrderId(booking.code) });
    return NextResponse.json({ code: booking.code, token: booking.access_token, mode, holdMinutes: 10 });
  }

  const keys = razorpayKeys();
  // A repeat of the same checkout keeps the payment order it already has.
  let orderId = booking.razorpay_order_id;
  if (!orderId) {
    const order = await createOrder(keys, booking.total_paise, booking.code, { booking_id: booking.id, code: booking.code });
    const attached = await rpc<boolean>('attach_payment_order', { p_booking_id: booking.id, p_order_id: order.id });
    // Two identical clicks at the very same moment: the other one attached its order first. Ask to retry,
    // which then returns that order.
    if (attached.error || !attached.data) return fail('try_again', 409);
    orderId = order.id;
  }

  return NextResponse.json({
    code: booking.code,
    token: booking.access_token,
    mode,
    orderId,
    amountPaise: booking.total_paise,
    keyId: keys.keyId,
    holdMinutes: 10,
  });
}

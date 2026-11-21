// Guest checkout: create pending booking + 10-min hold (one SQL transaction), then a payment order
// for the server-computed total. The browser opens Razorpay Checkout with the returned order id.
// Without Razorpay keys (dev / preview draft) the order is a stub; see src/lib/payments.ts.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { createOrder } from '@/lib/razorpay';
import { requireEnv } from '@/lib/env';
import { httpStatusFor } from '@/lib/db-errors';
import { paymentsMode, stubOrderId } from '@/lib/payments';
import { isIsoDate, nightsBetween, MAX_GUESTS, MAX_NIGHTS } from '@/lib/dates';
import { isUuid, validateGuest } from '@/lib/validate';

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
};

type Booking = { id: string; code: string; access_token: string; total_paise: number };

const MAX_ROOMS_PER_BOOKING = 10;
const MAX_PENDING_PER_PHONE = 2;
const IP_LIMIT = 8; // checkouts per IP per 10 minutes
const IP_WINDOW_MS = 10 * 60 * 1000;
// Per server instance. Together with the per-phone limit in the database this stops one script holding every room.
const ipHits = new Map<string, number[]>();

function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for')?.split(',')[0] ?? req.headers.get('x-real-ip') ?? 'local').trim();
}

function ipAllowed(ip: string, now = Date.now()): boolean {
  const recent = (ipHits.get(ip) ?? []).filter((t) => now - t < IP_WINDOW_MS);
  if (recent.length >= IP_LIMIT) { ipHits.set(ip, recent); return false; }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 5000) for (const [k, v] of ipHits) if (!v.some((t) => now - t < IP_WINDOW_MS)) ipHits.delete(k);
  return true;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const mode = paymentsMode();
  if (mode === 'off') return fail('not configured', 503);

  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return fail('bad json', 400);
  }
  // Rate limits: see ipAllowed() and live_pending_for_phone below.

  // Shape checks here; every business rule (live hotel, free rooms, capacity, price) is enforced in SQL.
  if (!isUuid(b.hotelId)) return fail('hotel_not_found');
  if (!isIsoDate(b.checkIn) || !isIsoDate(b.checkOut) || b.checkOut <= b.checkIn) return fail('invalid_dates');
  if (nightsBetween(b.checkIn, b.checkOut) > MAX_NIGHTS) return fail('stay_too_long');
  const items = Array.isArray(b.items) ? b.items : [];
  if (items.length < 1 || items.length > 5) return fail('invalid_rooms');
  const cleanItems: { room_type_id: string; rooms: number }[] = [];
  for (const it of items as { room_type_id?: unknown; rooms?: unknown }[]) {
    if (!isUuid(it?.room_type_id) || !Number.isInteger(it.rooms) || (it.rooms as number) < 1 || (it.rooms as number) > 20) return fail('invalid_rooms');
    cleanItems.push({ room_type_id: it.room_type_id, rooms: it.rooms as number });
  }
  const adults = Number.isInteger(b.adults) ? Math.min(Math.max(b.adults as number, 1), MAX_GUESTS) : 1;
  const children = Number.isInteger(b.children) ? Math.min(Math.max(b.children as number, 0), MAX_GUESTS) : 0;

  const g = validateGuest({
    fullName: str(b.guest?.full_name),
    phone: str(b.guest?.phone),
    email: str(b.guest?.email),
    arrivalWindow: str(b.arrivalWindow),
    notes: str(b.notes),
  });
  if (!g.ok) return fail('guest_details_required');

  // Anti-abuse: unpaid checkouts hold rooms for 10 minutes, so cap how much one visitor / one phone can hold.
  if (cleanItems.reduce((n, it) => n + it.rooms, 0) > MAX_ROOMS_PER_BOOKING) return fail('too_many_rooms');
  if (!ipAllowed(clientIp(req))) return fail('too_many_attempts', 429);
  const pendingForPhone = await rpc<number>('live_pending_for_phone', { p_phone: g.value.phone });
  if (pendingForPhone.error) return fail('failed', 500);
  if ((pendingForPhone.data ?? 0) >= MAX_PENDING_PER_PHONE) return fail('too_many_pending', 429);

  const created = await rpc<Booking>('create_pending_booking', {
    p_hotel_id: b.hotelId,
    p_check_in: b.checkIn,
    p_check_out: b.checkOut,
    p_items: cleanItems,
    p_guest: { full_name: g.value.full_name, phone: g.value.phone, email: g.value.email ?? '' },
    p_adults: adults,
    p_children: children,
    p_source: 'website',
    p_arrival_window: g.value.arrivalWindow,
    p_notes: g.value.notes,
    p_car_request: null,
  });
  if (created.error || !created.data) {
    const code = (created.error ?? 'failed').trim();
    return fail(code, httpStatusFor(code));
  }
  const booking = created.data;

  if (mode === 'stub') {
    await rpc('attach_payment_order', { p_booking_id: booking.id, p_order_id: stubOrderId(booking.code) });
    return NextResponse.json({ code: booking.code, token: booking.access_token, mode, holdMinutes: 10 });
  }

  const keys = { keyId: requireEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID'), keySecret: requireEnv('RAZORPAY_KEY_SECRET') };
  const order = await createOrder(keys, booking.total_paise, booking.code, { booking_id: booking.id, code: booking.code });
  await rpc('attach_payment_order', { p_booking_id: booking.id, p_order_id: order.id });

  return NextResponse.json({
    code: booking.code,
    token: booking.access_token,
    mode,
    orderId: order.id,
    amountPaise: booking.total_paise,
    keyId: keys.keyId,
    holdMinutes: 10,
  });
}

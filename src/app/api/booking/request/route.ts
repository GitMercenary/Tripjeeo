// Car / bike request from the booking page. Needs the booking code + the secret token from the guest's link.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { isBookingCode, isUuid } from '@/lib/validate';
import { notifyRequest } from '@/lib/notify';
import { clientIp, readJson } from '@/lib/http';
import { loadBooking } from '@/lib/catalog';
import { pickupProblem } from '@/lib/dates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Text is passed on whole (the database refuses it when too long, so nothing is silently cut).
const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
// Whole numbers only (5 or "5"); anything else becomes null and the database answers bad_seats / bad_bikes / bad_days.
const n = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d{1,3}$/.test(v.trim()) ? Number(v) : null);

/** One visitor may send this many guest requests (cancel, car, bike) per 10 minutes. */
async function overLimit(req: Request): Promise<boolean> {
  const r = await rpc<boolean>('checkout_attempt', { p_ip: `guest-request:${clientIp(req)}`, p_limit: 20, p_window_seconds: 600 });
  return r.data === false;
}

export async function POST(req: Request) {
  type Body = { code?: unknown; token?: unknown; kind?: unknown; seats?: unknown; from?: unknown; when?: unknown; bikes?: unknown; days?: unknown; pickup?: unknown };
  const parsed = await readJson<Body>(req);
  if (!parsed.ok) return parsed.res;
  if (await overLimit(req)) return NextResponse.json({ error: 'too_many_attempts' }, { status: 429 });
  const b = parsed.body;
  if (!isBookingCode(b.code) || !isUuid(b.token) || (b.kind !== 'car' && b.kind !== 'bike')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const code = b.code;

  const details = b.kind === 'car'
    ? { seats: n(b.seats), from: s(b.from), when: s(b.when) }
    : { bikes: n(b.bikes), days: n(b.days), pickup: s(b.pickup) };

  if (b.kind === 'car' && details.when) {
    const bk = await loadBooking(code, b.token);
    if (bk.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
    if (!bk.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    // The booking's state comes first (same answers as the database gives), then the time.
    if (bk.data.status === 'cancel_requested') return NextResponse.json({ error: 'cancel_requested' }, { status: 400 });
    if (bk.data.status !== 'confirmed' && bk.data.status !== 'checked_in') return NextResponse.json({ error: 'not_confirmed' }, { status: 400 });
    const bad = pickupProblem(details.when, bk.data.check_in, bk.data.check_out);
    if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  }

  const r = await rpc<string>('guest_add_request', { p_code: code, p_token: b.token, p_kind: b.kind, p_details: details });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (r.data !== 'ok') {
    const status = r.data === 'not_found' ? 404 : 400;
    return NextResponse.json({ error: r.data }, { status });
  }
  if (b.kind === 'car') await notifyRequest(code, { kind: 'car', seats: details.seats!, from: details.from!, when: details.when! });
  else await notifyRequest(code, { kind: 'bike', bikes: details.bikes!, days: details.days!, pickup: details.pickup! });
  return NextResponse.json({ ok: true });
}

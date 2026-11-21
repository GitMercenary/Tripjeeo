// Car / bike request from the booking page. Needs the booking code + the secret token from the guest's link.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { isUuid } from '@/lib/validate';
import { notifyRequest } from '@/lib/notify';
import { loadBooking } from '@/lib/catalog';
import { pickupProblem } from '@/lib/dates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const n = (v: unknown) => (typeof v === 'number' ? v : Number.parseInt(String(v ?? ''), 10));

export async function POST(req: Request) {
  let b: { code?: unknown; token?: unknown; kind?: unknown; seats?: unknown; from?: unknown; when?: unknown; bikes?: unknown; days?: unknown; pickup?: unknown };
  try {
    b = (await req.json()) as typeof b;
  } catch {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  const code = typeof b.code === 'string' && /^[A-Z]{2}-\d{4}-\d{3,6}$/.test(b.code) ? b.code : null;
  if (!code || !isUuid(b.token) || (b.kind !== 'car' && b.kind !== 'bike')) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const details = b.kind === 'car'
    ? { seats: n(b.seats), from: s(b.from, 80), when: s(b.when, 60) }
    : { bikes: n(b.bikes), days: n(b.days), pickup: s(b.pickup, 60) };

  if (b.kind === 'car' && details.when) {
    const bk = await loadBooking(code, b.token);
    if (bk.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
    if (!bk.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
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

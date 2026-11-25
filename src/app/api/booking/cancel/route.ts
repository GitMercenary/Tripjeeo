// Guest asks to cancel from the booking page. Needs the booking code + the secret token from the guest's link.
// Only a request: the owner decides the refund.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { isBookingCode, isUuid } from '@/lib/validate';
import { notifyCancelRequest } from '@/lib/notify';
import { clientIp, readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One visitor may send this many guest requests (cancel, car, bike) per 10 minutes. */
async function overLimit(req: Request): Promise<boolean> {
  const r = await rpc<boolean>('checkout_attempt', { p_ip: `guest-request:${clientIp(req)}`, p_limit: 20, p_window_seconds: 600 });
  return r.data === false;
}

export async function POST(req: Request) {
  const parsed = await readJson<{ code?: unknown; token?: unknown; reason?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  if (await overLimit(req)) return NextResponse.json({ error: 'too_many_attempts' }, { status: 429 });
  const { code, token, reason } = parsed.body;
  if (!isBookingCode(code) || !isUuid(token)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const why = typeof reason === 'string' ? reason.trim() : '';

  const r = await rpc<string>('guest_request_cancel', { p_code: code, p_token: token, p_reason: why });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (r.data !== 'ok') {
    const status = r.data === 'not_found' ? 404 : r.data === 'already_requested' || r.data === 'cannot_cancel' ? 409 : 400;
    return NextResponse.json({ error: r.data }, { status });
  }
  await notifyCancelRequest(code, why);
  return NextResponse.json({ ok: true });
}

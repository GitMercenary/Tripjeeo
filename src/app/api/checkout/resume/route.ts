// "Complete payment" from the booking page: re-open the payment for an unpaid booking whose rooms are still held.
// Same order as at checkout, so the webhook confirms it exactly the same way.
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { paymentsMode, razorpayKeys } from '@/lib/payments';
import { isBookingCode, isUuid } from '@/lib/validate';
import { readJson } from '@/lib/http';
import { loadBooking } from '@/lib/catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const mode = paymentsMode();
  if (mode === 'off') return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  const parsed = await readJson<{ code?: unknown; token?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const { code, token } = parsed.body;
  if (!isBookingCode(code) || !isUuid(token)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });

  const r = await rpc<{ order_id: string | null; total_paise: number } | null>('guest_payment_order', { p_code: code, p_token: token });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (!r.data) {
    // Say why: wrong link, already paid, or the hold ran out.
    const bk = await loadBooking(code, token);
    if (bk.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
    if (!bk.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    if (bk.data.status !== 'pending_payment') return NextResponse.json({ error: 'already_paid' }, { status: 409 });
    if (bk.data.paid_paise > 0) return NextResponse.json({ error: 'part_paid' }, { status: 409 }); // wrong amount paid: the team sorts it out
    return NextResponse.json({ error: 'hold_expired' }, { status: 409 });
  }
  if (mode === 'stub') return NextResponse.json({ mode, amountPaise: r.data.total_paise });
  if (!r.data.order_id) return NextResponse.json({ error: 'try_again' }, { status: 409 });
  return NextResponse.json({ mode, orderId: r.data.order_id, amountPaise: r.data.total_paise, keyId: razorpayKeys().keyId });
}

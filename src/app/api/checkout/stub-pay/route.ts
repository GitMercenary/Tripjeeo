// TEST-ONLY payment for dev and preview drafts (no Razorpay keys). Calls the SAME SQL function the Razorpay
// webhook calls, so holds, price checks and "paid but room gone" behave exactly as in real life.
// Refuses to run whenever Razorpay keys are present (see paymentsMode).
import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { paymentsMode, stubOrderId, stubPaymentId } from '@/lib/payments';
import { isUuid } from '@/lib/validate';
import { notifyBookingConfirmed } from '@/lib/notify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (paymentsMode() !== 'stub') return NextResponse.json({ error: 'not found' }, { status: 404 });

  let body: { code?: unknown; token?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  const code = typeof body.code === 'string' && /^[A-Z]{2}-\d{4}-\d{3,6}$/.test(body.code) ? body.code : null;
  if (!code || !isUuid(body.token)) return NextResponse.json({ error: 'bad request' }, { status: 400 });

  // Only the person holding the booking link can "pay", and only the booked amount.
  const b = await rpc<{ total_paise: number; status: string } | null>('guest_booking', { p_code: code, p_token: body.token });
  if (b.error || !b.data) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (b.data.status !== 'pending_payment') return NextResponse.json({ ok: true, result: 'already_processed' });

  const r = await rpc<string>('confirm_booking_payment', {
    p_order_id: stubOrderId(code),
    p_payment_id: stubPaymentId(code),
    p_amount_paise: b.data.total_paise,
  });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (r.data === 'confirmed') await notifyBookingConfirmed(stubOrderId(code)); // the same step the real webhook does
  return NextResponse.json({ ok: true, result: r.data });
}

// TEST-ONLY payment for dev and preview drafts (no Razorpay keys). Calls the SAME SQL function the Razorpay
// webhook calls, so holds, price checks and "paid but room gone" behave exactly as in real life.
// Refuses to run whenever Razorpay keys are present (see paymentsMode).
import { after, NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { paymentsMode, stubOrderId, stubPaymentId } from '@/lib/payments';
import { isBookingCode, isUuid } from '@/lib/validate';
import { loadBooking } from '@/lib/catalog';
import { notifyPaymentResult } from '@/lib/notify';
import { writeOnlineBookings } from '@/lib/sheetWrite';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (paymentsMode() !== 'stub') return NextResponse.json({ error: 'not found' }, { status: 404 });

  const parsed = await readJson<{ code?: unknown; token?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const body = parsed.body;
  if (!isBookingCode(body.code) || !isUuid(body.token)) return NextResponse.json({ error: 'bad request' }, { status: 400 });
  const code = body.code;

  // Only the person holding the booking link can "pay", and only the booked amount.
  const b = await loadBooking(code, body.token);
  if (b.error || !b.data) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (b.data.status !== 'pending_payment') return NextResponse.json({ ok: true, result: 'already_processed' });

  const r = await rpc<string>('confirm_booking_payment', {
    p_order_id: stubOrderId(code),
    p_payment_id: stubPaymentId(code),
    p_amount_paise: b.data.total_paise,
  });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  await notifyPaymentResult(stubOrderId(code), r.data); // the same step the real webhook does
  if (r.data === 'confirmed') after(() => writeOnlineBookings());
  return NextResponse.json({ ok: true, result: r.data });
}

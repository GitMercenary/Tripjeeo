// TEST-ONLY payment for dev and preview drafts (no Razorpay keys). Calls the SAME SQL function the Razorpay
// webhook calls, so holds, price checks and "paid but room gone" behave exactly as in real life.
// Refuses to run whenever Razorpay keys are present (see paymentsMode).
import { after, NextResponse } from 'next/server';
import { rpc } from '@/lib/db';
import { paymentsMode, stubOrderId, stubPaymentId } from '@/lib/payments';
import { isBookingCode, isUuid } from '@/lib/validate';
import { isConfirmed, loadBooking } from '@/lib/catalog';
import { isPaidResult, notifyPaymentResult } from '@/lib/notify';
import { writeOnlineBookings } from '@/lib/sheetWrite';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (paymentsMode() !== 'stub') return NextResponse.json({ error: 'not_found' }, { status: 404 });

  const parsed = await readJson<{ code?: unknown; token?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const body = parsed.body;
  if (!isBookingCode(body.code) || !isUuid(body.token)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const code = body.code;

  // Only the person holding the booking link can "pay", and only the booked amount.
  const b = await loadBooking(code, body.token);
  if (b.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (!b.data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  if (isConfirmed(b.data.status)) return NextResponse.json({ ok: true, result: 'already_processed' }); // paid already: open the booking
  if (b.data.status !== 'pending_payment') return NextResponse.json({ error: 'not_payable' }, { status: 409 }); // cancelled etc.

  const r = await rpc<string>('confirm_booking_payment', {
    p_order_id: stubOrderId(code),
    p_payment_id: stubPaymentId(code),
    p_amount_paise: Math.max(b.data.total_paise - b.data.paid_paise, 1), // what is still owed
  });
  if (r.error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  const result = r.data ?? '';
  after(async () => {
    try { await notifyPaymentResult(stubOrderId(code), result); } catch (e) { console.error('[stub-pay] messages failed', e); }
    if (isPaidResult(result)) await writeOnlineBookings().catch(() => undefined);
  });
  // Paid, or a repeat of the same test payment: fine. "Room gone while paying" etc.: the booking page explains it.
  return NextResponse.json({ ok: true, result });
}

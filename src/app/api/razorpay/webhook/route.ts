// Razorpay → our server. The ONLY path that confirms a paid booking (the guest's browser is never trusted).
// 1. Verify HMAC-SHA256 of the raw body. 2. Log the event. 3. confirm_booking_payment() — idempotent in SQL,
// so Razorpay retries and duplicate events are harmless. 4. Messages go out AFTER the answer, so a message
// problem never makes Razorpay retry (the retry would find the booking done and the guest never told).
import { after, NextResponse } from 'next/server';
import { parsePaymentEvent, parseRefundEvent, verifyWebhookSignature, webhookEventId } from '@/lib/razorpay';
import { createServiceClient } from '@/lib/supabase/server';
import { env } from '@/lib/env';
import { isPaidResult, notifyNeedsAttention, notifyPaymentResult, notifyRefundSent } from '@/lib/notify';
import { writeOnlineBookings } from '@/lib/sheetWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_BYTES = 256 * 1024;
// Database answers that a retry can never fix (bad data in a signed event): logged, not retried forever.
const PERMANENT = /bad_amount|invalid input|out of range|violates|duplicate key/i;

export async function POST(req: Request) {
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) return NextResponse.json({ error: 'not_configured' }, { status: 503 });

  if (Number(req.headers.get('content-length') ?? '0') > MAX_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const raw = await req.text(); // raw bytes as sent; never re-serialise before verifying
  if (Buffer.byteLength(raw, 'utf8') > MAX_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  if (!verifyWebhookSignature(raw, req.headers.get('x-razorpay-signature'), secret)) {
    return NextResponse.json({ error: 'bad_signature' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'bad_json' }, { status: 400 });
  }

  const db = createServiceClient();
  const eventName = (body as { event?: unknown }).event;
  const event = typeof eventName === 'string' ? eventName.slice(0, 100) : 'unknown';
  const eventId = webhookEventId(req.headers.get('x-razorpay-event-id'), body);
  const logged = await db.from('payment_events').upsert({ event_id: eventId, event, payload: body }, { onConflict: 'event_id', ignoreDuplicates: true });
  if (logged.error) console.error('[webhook] event not logged', eventId, logged.error.message);
  const note = async (result: string) => {
    const u = await db.from('payment_events').update({ result }).eq('event_id', eventId);
    if (u.error) console.error('[webhook] result not logged', eventId, u.error.message);
  };

  // Refund sent or failed at Razorpay → our refund line shows what really happened (rules in apply_refund_event).
  const refund = parseRefundEvent(body);
  if (refund) {
    const { data: row, error: refundError } = await db.rpc('refund_event', {
      p_refund_id: refund.ourRefundId, p_razorpay_refund_id: refund.razorpayRefundId, p_ok: refund.ok,
    });
    if (refundError) {
      if (PERMANENT.test(refundError.message)) {
        console.error('[webhook] refund event can never apply', eventId, refundError.message);
        await note('refund:error');
        return NextResponse.json({ ok: true, result: 'refund:error' });
      }
      return NextResponse.json({ error: 'db' }, { status: 500 }); // Razorpay retries; safe to repeat
    }
    const r = row as { id?: string | null; status?: string; alert?: string | null; sent?: boolean; order_id?: string | null } | null;
    const result = r?.id ? `refund:${r.alert ?? r.status}` : 'refund:unknown';
    if (!r?.id) console.warn('[webhook] refund not ours', refund.razorpayRefundId);
    await note(result);
    // Money went to the guest twice: the owner is told (once; a retry of this event finds it already flagged).
    const orderId = r?.order_id;
    if (r?.alert && orderId) after(() => notifyNeedsAttention(orderId, r.alert as string).catch(() => undefined));
    // This event is what made the refund "sent" (e.g. after our send timed out): now the guest hears it is on its way.
    const refundId = r?.id;
    if (r?.sent && refundId) after(() => notifyRefundSent(refundId).catch(() => undefined));
    return NextResponse.json({ ok: true, result });
  }

  const pay = parsePaymentEvent(body);
  if (!pay) {
    await note('ignored');
    return NextResponse.json({ ok: true, ignored: event });
  }

  const { data: result, error } = await db.rpc('confirm_booking_payment', {
    p_order_id: pay.orderId,
    p_payment_id: pay.paymentId,
    p_amount_paise: pay.amountPaise,
  });
  if (error) {
    if (PERMANENT.test(error.message)) {
      console.error('[webhook] payment event can never apply', eventId, error.message);
      await note('error');
      after(() => notifyNeedsAttention(pay.orderId, 'payment_error').catch(() => undefined)); // the owner checks it by hand
      return NextResponse.json({ ok: true, result: 'error' });
    }
    return NextResponse.json({ error: 'db' }, { status: 500 }); // 5xx → Razorpay retries later; the SQL is idempotent
  }
  const res = result as string;
  await note(res);

  after(async () => {
    try { await notifyPaymentResult(pay.orderId, res); } catch (e) { console.error('[webhook] messages failed', pay.orderId, e); }
    if (isPaidResult(res)) await writeOnlineBookings().catch((e) => console.error('[webhook] sheet write failed', e)); // into the hotel's sheet
  });
  return NextResponse.json({ ok: true, result: res });
}

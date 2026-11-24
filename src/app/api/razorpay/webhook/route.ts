// Razorpay → our server. The ONLY path that confirms a paid booking (the guest's browser is never trusted).
// 1. Verify HMAC-SHA256 of the raw body. 2. Log the event. 3. confirm_booking_payment() — idempotent in SQL,
// so Razorpay retries and duplicate events are harmless. 4. Notify on the single 'confirmed' transition.
import { after, NextResponse } from 'next/server';
import { parsePaymentEvent, parseRefundEvent, verifyWebhookSignature } from '@/lib/razorpay';
import { createServiceClient } from '@/lib/supabase/server';
import { env } from '@/lib/env';
import { notifyPaymentResult } from '@/lib/notify';
import { writeOnlineBookings } from '@/lib/sheetWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const secret = env('RAZORPAY_WEBHOOK_SECRET');
  if (!secret) return NextResponse.json({ error: 'not configured' }, { status: 503 });

  if (Number(req.headers.get('content-length') ?? '0') > 256 * 1024) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const raw = await req.text(); // raw bytes as sent; never re-serialise before verifying
  if (raw.length > 256 * 1024) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  if (!verifyWebhookSignature(raw, req.headers.get('x-razorpay-signature'), secret)) {
    return NextResponse.json({ error: 'bad signature' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }

  const db = createServiceClient();
  const eventName = (body as { event?: string }).event ?? 'unknown';
  const eventId = req.headers.get('x-razorpay-event-id') ?? `${eventName}:${crypto.randomUUID()}`;
  await db.from('payment_events').upsert({ event_id: eventId, event: eventName, payload: body }, { onConflict: 'event_id', ignoreDuplicates: true });

  // Refund sent or failed at Razorpay → our refund line shows what really happened (rules in apply_refund_event).
  const refund = parseRefundEvent(body);
  if (refund) {
    const { data: row, error: refundError } = await db.rpc('apply_refund_event', {
      p_refund_id: refund.ourRefundId, p_razorpay_refund_id: refund.razorpayRefundId, p_ok: refund.ok,
    });
    if (refundError) return NextResponse.json({ error: 'db' }, { status: 500 }); // Razorpay retries; safe to repeat
    const r = row as { id?: string | null; status?: string } | null;
    const result = r?.id ? `refund:${r.status}` : 'refund:unknown';
    if (!r?.id) console.warn('[webhook] refund not ours', refund.razorpayRefundId);
    await db.from('payment_events').update({ result }).eq('event_id', eventId);
    return NextResponse.json({ ok: true, result });
  }

  const pay = parsePaymentEvent(body);
  if (!pay) return NextResponse.json({ ok: true, ignored: eventName });

  const { data: result, error } = await db.rpc('confirm_booking_payment', {
    p_order_id: pay.orderId,
    p_payment_id: pay.paymentId,
    p_amount_paise: pay.amountPaise,
  });
  if (error) {
    // 5xx → Razorpay retries later; the SQL is idempotent so that is safe.
    return NextResponse.json({ error: 'db' }, { status: 500 });
  }
  await db.from('payment_events').update({ result }).eq('event_id', eventId);

  await notifyPaymentResult(pay.orderId, result as string);
  if (result === 'confirmed') after(() => writeOnlineBookings()); // into the hotel's sheet, after Razorpay has its answer
  return NextResponse.json({ ok: true, result });
}

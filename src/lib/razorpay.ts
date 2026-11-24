// Razorpay without the SDK: one HMAC check + two REST calls. Keeps the bundle and deps small.
// Pure module (only node:crypto), so tests can import it directly.
import { createHmac, timingSafeEqual } from 'node:crypto';

/** Webhook check: HMAC-SHA256 of the RAW request body with the webhook secret, hex. */
export function verifyWebhookSignature(rawBody: string, signature: string | null | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Checkout callback check (browser hands back order_id|payment_id + signature). Not trusted for confirming. */
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string, keySecret: string): boolean {
  return verifyWebhookSignature(`${orderId}|${paymentId}`, signature, keySecret);
}

export type PaymentEvent = { event: string; orderId: string; paymentId: string; amountPaise: number };

type RazorpayWebhook = {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; amount?: number; status?: string } };
    order?: { entity?: { id?: string; amount_paid?: number } };
  };
};

/** Events that mean "money captured for this order". Everything else is logged, not acted on. */
export const CONFIRMING_EVENTS = ['order.paid', 'payment.captured'] as const;

export function parsePaymentEvent(body: unknown): PaymentEvent | null {
  const e = body as RazorpayWebhook;
  if (!e?.event || !(CONFIRMING_EVENTS as readonly string[]).includes(e.event)) return null;
  const pay = e.payload?.payment?.entity;
  const orderId = pay?.order_id ?? e.payload?.order?.entity?.id;
  const amount = pay?.amount ?? e.payload?.order?.entity?.amount_paid;
  if (!pay?.id || !orderId || typeof amount !== 'number') return null;
  return { event: e.event, orderId, paymentId: pay.id, amountPaise: amount };
}

type Keys = { keyId: string; keySecret: string };

async function call<T>(keys: Keys, path: string, body: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64'),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Razorpay ${path} ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

/** Order amount always comes from the DB-locked booking total, never from the browser. */
export function createOrder(keys: Keys, amountPaise: number, receipt: string, notes: Record<string, string>) {
  return call<{ id: string; amount: number; currency: string }>(keys, '/orders', {
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes,
  });
}

/** Only called after the refund row was claimed (claim_refund_send), so one refund row is sent once.
 *  `receipt` = our refund id, so each Razorpay refund can be matched to its row. */
export function createRefund(keys: Keys, paymentId: string, amountPaise: number, notes: Record<string, string>, receipt?: string) {
  return call<{ id: string; status: string }>(keys, `/payments/${paymentId}/refund`, {
    amount: amountPaise,
    speed: 'normal',
    notes,
    ...(receipt ? { receipt } : {}),
  });
}

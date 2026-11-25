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
    payment?: { entity?: { id?: unknown; order_id?: unknown; amount?: unknown; status?: unknown; currency?: unknown } };
    order?: { entity?: { id?: unknown; amount_paid?: unknown; status?: unknown } };
  };
};

/** Events that mean "money captured for this order". Everything else is logged, not acted on. */
export const CONFIRMING_EVENTS = ['order.paid', 'payment.captured'] as const;
/** Largest amount the database can store (paise, 32-bit). */
const MAX_PAISE = 2_147_483_647;
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 100;

/**
 * Only a real, captured payment in rupees confirms a booking: string ids, a whole positive amount,
 * currency INR and status captured. Anything else is ignored (logged by the route, never acted on).
 */
export function parsePaymentEvent(body: unknown): PaymentEvent | null {
  const e = body as RazorpayWebhook;
  if (!e?.event || !(CONFIRMING_EVENTS as readonly string[]).includes(e.event)) return null;
  const pay = e.payload?.payment?.entity;
  const order = e.payload?.order?.entity;
  const orderId = pay?.order_id ?? order?.id;
  const amount = pay?.amount ?? order?.amount_paid;
  if (!str(pay?.id) || !str(orderId)) return null;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0 || amount > MAX_PAISE) return null;
  if (pay?.currency !== undefined && pay.currency !== 'INR') return null;
  if (pay?.status !== undefined && pay.status !== 'captured') return null;
  if (e.event === 'order.paid' && order?.status !== undefined && order.status !== 'paid') return null;
  return { event: e.event, orderId, paymentId: pay.id as string, amountPaise: amount };
}

/** Same event sent again by Razorpay → same id, so the event log has one row per event. */
export function webhookEventId(headerId: string | null, body: unknown): string {
  if (headerId && headerId.length <= 200) return headerId;
  const e = body as { event?: unknown; payload?: Record<string, { entity?: { id?: unknown } }> };
  const ev = typeof e?.event === 'string' ? e.event : 'unknown';
  const ent = Object.values(e?.payload ?? {}).map((p) => p?.entity?.id).find((id): id is string => typeof id === 'string');
  return ent ? `${ev}:${ent}` : `${ev}:${Date.now()}`;
}

export type RefundEvent = { event: 'refund.processed' | 'refund.failed'; razorpayRefundId: string; ourRefundId: string | null; ok: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** refund.processed / refund.failed → which of our refund rows (receipt or notes.refund_id = our id) and the result. */
export function parseRefundEvent(body: unknown): RefundEvent | null {
  const e = body as { event?: string; payload?: { refund?: { entity?: { id?: string; receipt?: string | null; notes?: Record<string, unknown> | unknown[] } } } };
  if (e?.event !== 'refund.processed' && e?.event !== 'refund.failed') return null;
  const rf = e.payload?.refund?.entity;
  if (!rf?.id || typeof rf.id !== 'string') return null;
  const notes = rf.notes && !Array.isArray(rf.notes) ? rf.notes : {};
  const ours = [rf.receipt, notes.refund_id].find((v): v is string => typeof v === 'string' && UUID.test(v)) ?? null;
  return { event: e.event, razorpayRefundId: rf.id, ourRefundId: ours, ok: e.event === 'refund.processed' };
}

export type RazorpayRefund = { id: string; receipt?: string | null; status?: string; notes?: Record<string, unknown> | unknown[] };

/** Our refund already made on Razorpay (receipt or notes.refund_id = our id), ignoring ones that failed. */
export function findOurRefund(items: RazorpayRefund[], refundId: string): RazorpayRefund | null {
  return items.find((it) => {
    if (it.status === 'failed') return false;
    const notes = it.notes && !Array.isArray(it.notes) ? it.notes : {};
    return it.receipt === refundId || notes.refund_id === refundId;
  }) ?? null;
}

export type SendOnceResult =
  | { kind: 'already_sent'; razorpayRefundId: string }
  | { kind: 'sent'; razorpayRefundId: string }
  | { kind: 'check_failed' }
  | { kind: 'send_failed' };

/**
 * One refund send, never twice: first ask Razorpay if this refund was already made (an earlier try may have
 * timed out after the money went). Found → no send. Razorpay can't answer → no send (better wait than pay twice).
 */
export async function sendOnce(
  refundId: string,
  deps: { list: () => Promise<RazorpayRefund[]>; create: () => Promise<{ id: string }> },
): Promise<SendOnceResult> {
  let items: RazorpayRefund[];
  try {
    items = await deps.list();
  } catch (e) {
    console.error('[refund-send] check', e);
    return { kind: 'check_failed' };
  }
  const found = findOurRefund(items, refundId);
  if (found) return { kind: 'already_sent', razorpayRefundId: found.id };
  try {
    return { kind: 'sent', razorpayRefundId: (await deps.create()).id };
  } catch (e) {
    console.error('[refund-send] razorpay', e);
    return { kind: 'send_failed' };
  }
}

type Keys = { keyId: string; keySecret: string };

async function call<T>(keys: Keys, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${keys.keyId}:${keys.keySecret}`).toString('base64'),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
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

/** All refunds already made on one payment (to check before sending again). */
export async function listRefunds(keys: Keys, paymentId: string): Promise<RazorpayRefund[]> {
  const r = await call<{ items?: RazorpayRefund[] }>(keys, `/payments/${encodeURIComponent(paymentId)}/refunds?count=100`);
  if (!Array.isArray(r.items)) throw new Error('Razorpay refunds list: no items');
  return r.items;
}

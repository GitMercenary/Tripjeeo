// Runs with Node's built-in TypeScript type stripping (Node >= 22.18 / 23.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { findOurRefund, parsePaymentEvent, parseRefundEvent, sendOnce, verifyPaymentSignature, verifyWebhookSignature, webhookEventId } from '../../src/lib/razorpay.ts';

const secret = 'test_webhook_secret_not_real';
const body = JSON.stringify({
  event: 'payment.captured',
  payload: { payment: { entity: { id: 'pay_123', order_id: 'order_9', amount: 940000, status: 'captured' } } },
});
const sign = (s: string, k = secret) => createHmac('sha256', k).update(s).digest('hex');

test('accepts the exact raw body with the right secret', () => {
  assert.equal(verifyWebhookSignature(body, sign(body), secret), true);
});

test('rejects tampered body, wrong secret, missing or malformed signature', () => {
  assert.equal(verifyWebhookSignature(body.replace('940000', '100'), sign(body), secret), false);
  assert.equal(verifyWebhookSignature(body, sign(body, 'other'), secret), false);
  assert.equal(verifyWebhookSignature(body, null, secret), false);
  assert.equal(verifyWebhookSignature(body, 'abc', secret), false);
  assert.equal(verifyWebhookSignature(body, sign(body), ''), false);
});

test('re-serialised JSON (whitespace change) fails: the raw body must be used', () => {
  const pretty = JSON.stringify(JSON.parse(body), null, 2);
  assert.equal(verifyWebhookSignature(pretty, sign(body), secret), false);
});

test('checkout callback signature = HMAC(order_id|payment_id, key secret)', () => {
  const sig = sign('order_9|pay_123', 'key_secret');
  assert.equal(verifyPaymentSignature('order_9', 'pay_123', sig, 'key_secret'), true);
  assert.equal(verifyPaymentSignature('order_9', 'pay_999', sig, 'key_secret'), false);
});

test('parsePaymentEvent: payment.captured and order.paid confirm; others ignored', () => {
  assert.deepEqual(parsePaymentEvent(JSON.parse(body)), { event: 'payment.captured', orderId: 'order_9', paymentId: 'pay_123', amountPaise: 940000 });
  const orderPaid = {
    event: 'order.paid',
    payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 500 } }, order: { entity: { id: 'order_1', amount_paid: 500 } } },
  };
  assert.equal(parsePaymentEvent(orderPaid)?.orderId, 'order_1');
  assert.equal(parsePaymentEvent({ event: 'payment.failed', payload: {} }), null);
  assert.equal(parsePaymentEvent({ event: 'payment.captured', payload: {} }), null);
  assert.equal(parsePaymentEvent(null), null);
});

test('parsePaymentEvent: only a captured INR payment with string ids and a whole positive amount', () => {
  const ev = (entity: Record<string, unknown>) => parsePaymentEvent({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 500, status: 'captured', currency: 'INR', ...entity } } } });
  assert.ok(ev({}));
  assert.equal(ev({ currency: 'USD' }), null);
  assert.equal(ev({ status: 'failed' }), null);
  assert.equal(ev({ amount: 5.5 }), null);
  assert.equal(ev({ amount: 0 }), null);
  assert.equal(ev({ amount: 1e20 }), null);
  assert.equal(ev({ id: 123 }), null);
  assert.equal(ev({ order_id: { x: 1 } }), null);
});

test('webhookEventId: header first, else the same id for the same event', () => {
  const b = { event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1' } } } };
  assert.equal(webhookEventId('evt_1', b), 'evt_1');
  assert.equal(webhookEventId(null, b), 'payment.captured:pay_1');
  assert.equal(webhookEventId(null, b), webhookEventId(null, b));
});

// ---- refunds: never send twice, and read Razorpay's refund messages
const OUR = '55555555-5555-4555-8555-000000000001';

test('findOurRefund: matches our receipt (or notes.refund_id), ignores failed ones and others', () => {
  assert.equal(findOurRefund([{ id: 'rfnd_X', receipt: 'other' }, { id: 'rfnd_A', receipt: OUR, status: 'processed' }], OUR)?.id, 'rfnd_A');
  assert.equal(findOurRefund([{ id: 'rfnd_B', receipt: null, notes: { refund_id: OUR }, status: 'pending' }], OUR)?.id, 'rfnd_B');
  assert.equal(findOurRefund([{ id: 'rfnd_F', receipt: OUR, status: 'failed' }], OUR), null);
  assert.equal(findOurRefund([], OUR), null);
});

test('sendOnce: already on Razorpay (earlier try timed out) → marked sent, no second send', async () => {
  let creates = 0;
  const r = await sendOnce(OUR, {
    list: async () => [{ id: 'rfnd_A', receipt: OUR, status: 'processed' }],
    create: async () => { creates++; return { id: 'rfnd_NEW' }; },
  });
  assert.deepEqual(r, { kind: 'already_sent', razorpayRefundId: 'rfnd_A' });
  assert.equal(creates, 0);
});

test('sendOnce: not on Razorpay → sent once; only a failed one there → sent again', async () => {
  let creates = 0;
  const create = async () => { creates++; return { id: 'rfnd_NEW' }; };
  assert.deepEqual(await sendOnce(OUR, { list: async () => [], create }), { kind: 'sent', razorpayRefundId: 'rfnd_NEW' });
  assert.deepEqual(await sendOnce(OUR, { list: async () => [{ id: 'rfnd_F', receipt: OUR, status: 'failed' }], create }),
    { kind: 'sent', razorpayRefundId: 'rfnd_NEW' });
  assert.equal(creates, 2);
});

test('sendOnce: Razorpay cannot answer the check → nothing is sent; send error → send_failed', async () => {
  let creates = 0;
  const r = await sendOnce(OUR, { list: async () => { throw new Error('timeout'); }, create: async () => { creates++; return { id: 'x' }; } });
  assert.deepEqual(r, { kind: 'check_failed' });
  assert.equal(creates, 0);
  assert.deepEqual(await sendOnce(OUR, { list: async () => [], create: async () => { throw new Error('timeout'); } }), { kind: 'send_failed' });
});

test('parseRefundEvent: refund.processed / refund.failed, our id from receipt or notes; others ignored', () => {
  const ev = (event: string, entity: unknown) => ({ event, payload: { refund: { entity } } });
  assert.deepEqual(parseRefundEvent(ev('refund.processed', { id: 'rfnd_A', receipt: OUR })),
    { event: 'refund.processed', razorpayRefundId: 'rfnd_A', ourRefundId: OUR, ok: true });
  assert.deepEqual(parseRefundEvent(ev('refund.failed', { id: 'rfnd_A', receipt: null, notes: { refund_id: OUR } })),
    { event: 'refund.failed', razorpayRefundId: 'rfnd_A', ourRefundId: OUR, ok: false });
  assert.equal(parseRefundEvent(ev('refund.processed', { id: 'rfnd_A', receipt: 'not-a-uuid' }))?.ourRefundId, null);
  assert.equal(parseRefundEvent(ev('refund.created', { id: 'rfnd_A' })), null);
  assert.equal(parseRefundEvent(ev('refund.processed', {})), null);
  assert.equal(parsePaymentEvent(ev('refund.processed', { id: 'rfnd_A' })), null);
});

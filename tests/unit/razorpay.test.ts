// Runs with Node's built-in TypeScript type stripping (Node >= 22.18 / 23.6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { parsePaymentEvent, verifyPaymentSignature, verifyWebhookSignature } from '../../src/lib/razorpay.ts';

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

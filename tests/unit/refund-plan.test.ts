import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSendRefund, refundPlan } from '../../src/lib/refundPlan.ts';

test('refund: Razorpay on → real refund, whatever the payment id', () => {
  assert.equal(refundPlan('razorpay', 'pay_ABC123'), 'razorpay');
  assert.equal(refundPlan('razorpay', 'stub_pay_BK-2611-1001'), 'razorpay');
});

test('refund: only a test payment in test mode is marked done without sending money', () => {
  assert.equal(refundPlan('stub', 'stub_pay_BK-2611-1001'), 'fake');
});

test('refund: a real payment while Razorpay is off is held (stays pending, never faked)', () => {
  assert.equal(refundPlan('stub', 'pay_ABC123'), 'hold');
  assert.equal(refundPlan('off', 'pay_ABC123'), 'hold');
  assert.equal(refundPlan('off', 'stub_pay_BK-2611-1001'), 'hold');
  assert.equal(refundPlan('stub', 'xstub_pay_1'), 'hold');
  assert.equal(refundPlan('stub', ''), 'hold');
});

const owed = { kind: 'full', amount_paise: 470000, status: 'pending', razorpay_payment_id: 'pay_ABC123' };

test('send refund now: allowed only with Razorpay on, money still owed and an online payment', () => {
  assert.equal(canSendRefund('razorpay', owed), true);
  assert.equal(canSendRefund('razorpay', { ...owed, status: 'failed' }), true, 'failed last time → may retry');
  assert.equal(canSendRefund('stub', owed), false, 'Razorpay off');
  assert.equal(canSendRefund('off', owed), false, 'Razorpay off');
  assert.equal(canSendRefund('razorpay', { ...owed, status: 'processed' }), false, 'already sent');
  assert.equal(canSendRefund('razorpay', { ...owed, status: 'not_applicable' }), false);
  assert.equal(canSendRefund('razorpay', { ...owed, razorpay_payment_id: null }), false, 'not paid online');
  assert.equal(canSendRefund('razorpay', { ...owed, kind: 'none', amount_paise: 0 }), false, 'no refund');
});

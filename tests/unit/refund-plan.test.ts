import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refundPlan } from '../../src/lib/refundPlan.ts';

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

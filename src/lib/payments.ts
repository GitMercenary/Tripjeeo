import { env } from '@/lib/env';

/**
 * razorpay : keys are set. Real checkout; only the webhook confirms a booking.
 * stub     : NO Razorpay keys, and either `next dev` or PAYMENTS_STUB=1 (preview drafts). A "test payment"
 *            button calls the same SQL confirm function the webhook calls. No money moves.
 * off      : checkout is closed.
 * The stub can never be on while Razorpay keys are present, so it cannot leak into the live site.
 */
export type PaymentsMode = 'razorpay' | 'stub' | 'off';

export function paymentsMode(): PaymentsMode {
  if (env('RAZORPAY_KEY_SECRET')) return 'razorpay';
  if (process.env.NODE_ENV === 'development' || env('PAYMENTS_STUB') === '1') return 'stub';
  return 'off';
}

export const stubOrderId = (code: string) => `stub_order_${code}`;
export const stubPaymentId = (code: string) => `stub_pay_${code}`;

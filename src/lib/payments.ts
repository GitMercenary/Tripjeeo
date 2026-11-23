import { env, requireEnv } from '@/lib/env';

/**
 * razorpay : keys are set. Real checkout; only the webhook confirms a booking.
 * stub     : NO Razorpay keys, and either `next dev` or PAYMENTS_STUB=1 (preview drafts). A "test payment"
 *            button calls the same SQL confirm function the webhook calls. No money moves.
 * off      : checkout is closed.
 * The stub can never be on while Razorpay keys are present, and never on the live site: PAYMENTS_STUB=1 only
 * works on a Vercel preview, so a setting left over from a demo can't give away free bookings.
 */
export type PaymentsMode = 'razorpay' | 'stub' | 'off';

export function stubAllowed(): boolean {
  if (process.env.NODE_ENV === 'development') return true;
  return env('PAYMENTS_STUB') === '1' && process.env.VERCEL_ENV === 'preview';
}

export function paymentsMode(): PaymentsMode {
  if (env('RAZORPAY_KEY_SECRET')) return 'razorpay';
  if (stubAllowed()) return 'stub';
  if (env('PAYMENTS_STUB') === '1') console.error('PAYMENTS_STUB=1 is ignored outside a Vercel preview. Checkout is off.');
  return 'off';
}

/** The Razorpay key pair (throws when missing, so only call in razorpay mode). */
export const razorpayKeys = () => ({ keyId: requireEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID'), keySecret: requireEnv('RAZORPAY_KEY_SECRET') });

export const stubOrderId = (code: string) => `stub_order_${code}`;
export const stubPaymentId = (code: string) => `stub_pay_${code}`;

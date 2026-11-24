/**
 * How a refund is sent, decided before any money moves:
 *   razorpay : Razorpay keys are set → real refund through Razorpay.
 *   fake     : test-payment mode AND the booking was paid with a test payment (stub_pay_…) → nothing to send back,
 *              the refund is only marked done.
 *   hold     : anything else (checkout off, or a real payment while the keys are missing) → nothing is sent and the
 *              refund stays "pending", so a real guest's money is never marked as returned when it wasn't.
 */
export type RefundPlan = 'razorpay' | 'fake' | 'hold';

export function refundPlan(mode: 'razorpay' | 'stub' | 'off', paymentId: string): RefundPlan {
  if (mode === 'razorpay') return 'razorpay';
  if (mode === 'stub' && paymentId.startsWith('stub_pay_')) return 'fake';
  return 'hold';
}

export type SendableRefund = { kind: string; amount_paise: number; status: string; razorpay_payment_id: string | null };

/**
 * "Send refund now" in the admin: only with Razorpay on, only for money still owed (pending, or failed last time),
 * and only when the booking was paid online (there is a Razorpay payment to refund).
 */
export function canSendRefund(mode: 'razorpay' | 'stub' | 'off', r: SendableRefund): boolean {
  return mode === 'razorpay' && (r.status === 'pending' || r.status === 'failed')
    && r.kind !== 'none' && r.amount_paise > 0 && !!r.razorpay_payment_id;
}

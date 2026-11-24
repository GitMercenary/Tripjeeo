import 'server-only';
import type { createUserClient } from '@/lib/supabase/server';
import { createRefund, listRefunds, sendOnce } from '@/lib/razorpay';
import { paymentsMode, razorpayKeys } from '@/lib/payments';
import { httpStatusFor } from '@/lib/db-errors';
import { publicError } from '@/lib/http';
import { rpc } from '@/lib/db';

type UserDb = Awaited<ReturnType<typeof createUserClient>>;
type Refund = { id: string; amount_paise: number; razorpay_payment_id: string | null };
export type SendResult = { ok: true; refunded: number } | { ok: false; error: string; status: number };

/**
 * Sends one refund through Razorpay. Used by Cancel (right after the refund row is made) and by "Send refund now".
 * 1. claim_refund_send(): owner check + the row is still owed + nobody else is sending it (no double refund).
 *    With a logged-in owner (`user`) it runs as them; in the local demo (`null`) it runs on the server.
 * 2. Ask Razorpay if it was already made (receipt = our id); if not, send it. 3. mark_refund_processed().
 */
export async function sendRefund(user: UserDb | null, refundId: string): Promise<SendResult> {
  if (paymentsMode() !== 'razorpay') return { ok: false, error: 'razorpay_off', status: 409 };

  const args = { p_refund_id: refundId };
  const claim = user ? await user.rpc('claim_refund_send', args).single<Refund>() : await rpc<Refund>('claim_refund_send', args);
  const r = claim.data;
  if (claim.error || !r?.razorpay_payment_id) {
    const msg = typeof claim.error === 'string' ? claim.error : claim.error?.message;
    return { ok: false, error: publicError(msg, 'refund-send'), status: httpStatusFor(msg) };
  }

  const keys = razorpayKeys();
  const paymentId = r.razorpay_payment_id;
  const res = await sendOnce(r.id, {
    list: () => listRefunds(keys, paymentId),
    create: () => createRefund(keys, paymentId, r.amount_paise, { refund_id: r.id }, r.id),
  });

  if (res.kind === 'check_failed') {
    // Nothing sent and nothing changed: free the claim so the owner can try again.
    await rpc('release_refund_claim', { p_refund_id: r.id });
    return { ok: false, error: 'razorpay_check_failed', status: 502 };
  }
  if (res.kind === 'send_failed') {
    // A timeout may still have sent it: the next try checks Razorpay first, and the webhook corrects the line.
    await rpc('mark_refund_processed', { p_refund_id: r.id, p_razorpay_refund_id: null, p_ok: false });
    return { ok: false, error: 'razorpay_refund_failed', status: 502 };
  }
  const done = await rpc('mark_refund_processed', { p_refund_id: r.id, p_razorpay_refund_id: res.razorpayRefundId, p_ok: true });
  // Money went out but the row could not be updated: the next try finds it on Razorpay, and the webhook marks it.
  if (done.error) console.error('[refund-send] SENT but not marked', r.id, res.razorpayRefundId, done.error);
  return { ok: true, refunded: r.amount_paise };
}

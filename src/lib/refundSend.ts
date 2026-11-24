import 'server-only';
import type { createUserClient } from '@/lib/supabase/server';
import { createRefund } from '@/lib/razorpay';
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
 * 2. Razorpay refund API. 3. mark_refund_processed(): sent or failed, claim released.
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

  try {
    const rp = await createRefund(razorpayKeys(), r.razorpay_payment_id, r.amount_paise, { refund_id: r.id }, r.id);
    const done = await rpc('mark_refund_processed', { p_refund_id: r.id, p_razorpay_refund_id: rp.id, p_ok: true });
    // Money went out but the row could not be updated: it stays claimed (no second send for 10 min). Check by hand.
    if (done.error) console.error('[refund-send] SENT but not marked', r.id, rp.id, done.error);
    return { ok: true, refunded: r.amount_paise };
  } catch (e) {
    console.error('[refund-send] razorpay', e);
    await rpc('mark_refund_processed', { p_refund_id: r.id, p_razorpay_refund_id: null, p_ok: false });
    return { ok: false, error: 'razorpay_refund_failed', status: 502 };
  }
}

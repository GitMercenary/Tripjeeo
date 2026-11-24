// Owner-only cancel + refund. Order matters:
// 1. cancel_booking() as the OWNER (user session → SQL checks role + reason, writes refund row + audit).
// 2. Razorpay refund API with the server key. 3. mark_refund_processed().
// Without Razorpay keys a refund is only marked done for TEST payments in test mode (see refundPlan);
// otherwise it stays pending and the owner is told to refund from the Razorpay dashboard.
import { after, NextResponse } from 'next/server';
import { createServiceClient, createUserClient } from '@/lib/supabase/server';
import { createRefund } from '@/lib/razorpay';
import { paymentsMode, razorpayKeys } from '@/lib/payments';
import { httpStatusFor } from '@/lib/db-errors';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { writeOnlineBookings } from '@/lib/sheetWrite';
import { isSupabaseConfigured } from '@/lib/env';
import { dbMode, rpc } from '@/lib/db';
import { isOwner } from '@/lib/adminAuth';
import { refundPlan } from '@/lib/refundPlan';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = { bookingId: string; kind: 'full' | 'partial' | 'none'; amountPaise?: number; reason: string; deductFromPayout?: boolean };
type Refund = { id: string; amount_paise: number; razorpay_payment_id: string | null; status: string };

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  // Live: the owner's login, checked again inside SQL. Local demo (next dev, no Supabase): the open local admin.
  const local = !isSupabaseConfigured() && dbMode() === 'local';
  let user: Awaited<ReturnType<typeof createUserClient>> | null = null;
  if (local) {
    if (!(await isOwner())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  } else {
    const who = await staffUser(createUserClient);
    if (!who.ok) return who.res;
    user = who.db;
  }

  const parsed = await readJson<Partial<Body>>(req);
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  if (!isUuid(b.bookingId) || !['full', 'partial', 'none'].includes(b.kind as string) || typeof b.reason !== 'string' || !b.reason.trim()
      || b.reason.length > 500 || (b.deductFromPayout !== undefined && typeof b.deductFromPayout !== 'boolean')
      || (b.amountPaise !== undefined && (!Number.isInteger(b.amountPaise) || b.amountPaise < 0))) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const args = {
    p_booking_id: b.bookingId, p_refund_kind: b.kind, p_reason: b.reason,
    p_refund_paise: b.kind === 'partial' ? (b.amountPaise ?? null) : null, p_deduct_from_payout: b.deductFromPayout ?? false,
  };
  const res = user
    ? await user.rpc('cancel_booking', args).single<Refund>()
    : await rpc<Refund>('cancel_booking', args);
  const refund = res.data;
  if (res.error || !refund) {
    const msg = typeof res.error === 'string' ? res.error : res.error?.message;
    return NextResponse.json({ error: publicError(msg, 'refund') }, { status: httpStatusFor(msg) });
  }
  after(() => writeOnlineBookings()); // clear the boxes in the hotel's sheet

  if (refund.status !== 'pending') return NextResponse.json({ ok: true, refunded: 0 }); // nothing to give back
  // Money to give back but no online payment on record (e.g. paid another way): stays pending, owner is told.
  if (!refund.razorpay_payment_id) return NextResponse.json({ error: 'refund_not_sent' }, { status: 503 });

  const plan = refundPlan(paymentsMode(), refund.razorpay_payment_id);
  // Test payment in test mode: nothing to send back, mark it done so the list shows it.
  if (plan === 'fake') {
    const mark = { p_refund_id: refund.id, p_razorpay_refund_id: `stub_refund_${refund.id}`, p_ok: true };
    if (local) await rpc('mark_refund_processed', mark);
    else await createServiceClient().rpc('mark_refund_processed', mark);
    return NextResponse.json({ ok: true, refunded: refund.amount_paise, demo: true });
  }
  // Razorpay is not on: the booking is cancelled but the refund stays pending (never marked as sent).
  if (plan === 'hold') return NextResponse.json({ error: 'refund_not_sent' }, { status: 503 });

  const svc = createServiceClient();
  try {
    const rp = await createRefund(razorpayKeys(), refund.razorpay_payment_id, refund.amount_paise, { refund_id: refund.id });
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: rp.id, p_ok: true });
    return NextResponse.json({ ok: true, refunded: refund.amount_paise });
  } catch (e) {
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: null, p_ok: false });
    console.error('[refund] razorpay', e);
    // The booking IS cancelled; only the money transfer failed. The list shows "Refund failed".
    return NextResponse.json({ error: 'razorpay_refund_failed' }, { status: 502 });
  }
}

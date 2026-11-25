// Owner-only cancel + refund. Order matters:
// 1. cancel_booking() as the OWNER (user session → SQL checks role + reason, writes refund row + audit).
// 2. Razorpay refund API with the server key. 3. mark_refund_processed().
// Without Razorpay keys a refund is only marked done for TEST payments in test mode (see refundPlan);
// otherwise it stays pending and the owner is told to refund from the Razorpay dashboard.
import { after, NextResponse } from 'next/server';
import { createServiceClient, createUserClient } from '@/lib/supabase/server';
import { paymentsMode } from '@/lib/payments';
import { sendRefund } from '@/lib/refundSend';
import { httpStatusFor } from '@/lib/db-errors';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { writeOnlineBookings } from '@/lib/sheetWrite';
import { isSupabaseConfigured } from '@/lib/env';
import { dbMode, rpc } from '@/lib/db';
import { isOwner } from '@/lib/adminAuth';
import { refundPlan } from '@/lib/refundPlan';
import { notifyBookingCancelled } from '@/lib/notify';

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
      || (b.amountPaise !== undefined && (!Number.isInteger(b.amountPaise) || b.amountPaise < 0 || b.amountPaise > 2_147_483_647))) {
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
  after(() => notifyBookingCancelled(b.bookingId!)); // tell the guest, with the refund amount

  if (refund.status !== 'pending') return NextResponse.json({ ok: true, refunded: 0 }); // nothing to give back

  // From here the booking IS cancelled. A refund can be split into one line per payment (a guest who paid
  // twice): each goes back to its own payment. Lines that can't go out now stay pending, and the answer says
  // so (refundPending + why), so the owner sends them later ("Send refund now") or marks them "Paid by hand".
  const open = local
    ? await rpc<Refund[]>('booking_open_refunds', { p_booking_id: b.bookingId })
    : await createServiceClient().rpc('booking_open_refunds', { p_booking_id: b.bookingId });
  const lines = ((open.data as Refund[] | null) ?? [refund]);
  const mode = paymentsMode();
  let refunded = 0;
  const why = new Set<string>();
  let demo = false;
  for (const line of lines) {
    if (!line.razorpay_payment_id) { why.add('no_online_payment'); continue; } // paid another way
    const plan = refundPlan(mode, line.razorpay_payment_id);
    if (plan === 'fake') { // test payment in test mode: nothing to send back, mark it done so the list shows it
      const mark = { p_refund_id: line.id, p_razorpay_refund_id: `stub_refund_${line.id}`, p_ok: true };
      const m = local ? await rpc('mark_refund_processed', mark) : await createServiceClient().rpc('mark_refund_processed', mark);
      if (m.error) why.add('not_sent'); else { refunded += line.amount_paise; demo = true; }
      continue;
    }
    if (plan === 'hold') { why.add('payments_off'); continue; } // Razorpay not on: stays pending, never marked sent
    const sent = await sendRefund(user, line.id); // same sender as "Send refund now"
    if (sent.ok) refunded += sent.refunded;
    else why.add(sent.error === 'razorpay_refund_failed' ? 'razorpay_refund_failed' : 'not_sent');
  }
  return NextResponse.json({ ok: true, refunded, ...(demo ? { demo } : {}), ...(why.size ? { refundPending: true, why: [...why][0] } : {}) });
}
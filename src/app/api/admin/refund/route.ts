// Owner-only cancel + refund. Order matters:
// 1. cancel_booking() as the OWNER (user session → SQL checks role + reason, writes refund row + audit).
// 2. Razorpay refund API with the server key. 3. mark_refund_processed().
import { after, NextResponse } from 'next/server';
import { createServiceClient, createUserClient } from '@/lib/supabase/server';
import { createRefund } from '@/lib/razorpay';
import { razorpayKeys } from '@/lib/payments';
import { httpStatusFor } from '@/lib/db-errors';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { writeOnlineBookings } from '@/lib/sheetWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = { bookingId: string; kind: 'full' | 'partial' | 'none'; amountPaise?: number; reason: string; deductFromPayout?: boolean };

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  const who = await staffUser(createUserClient);
  if (!who.ok) return who.res;
  const user = who.db;
  const parsed = await readJson<Partial<Body>>(req);
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  if (!isUuid(b.bookingId) || !['full', 'partial', 'none'].includes(b.kind as string) || typeof b.reason !== 'string' || !b.reason.trim()
      || (b.amountPaise !== undefined && (!Number.isInteger(b.amountPaise) || b.amountPaise < 0))) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const { data: refund, error } = await user
    .rpc('cancel_booking', {
      p_booking_id: b.bookingId, p_refund_kind: b.kind, p_reason: b.reason,
      p_refund_paise: b.amountPaise ?? null, p_deduct_from_payout: b.deductFromPayout ?? false,
    })
    .single<{ id: string; amount_paise: number; razorpay_payment_id: string | null; status: string }>();
  if (error || !refund) return NextResponse.json({ error: publicError(error?.message, 'refund') }, { status: httpStatusFor(error?.message) });
  after(() => writeOnlineBookings()); // clear the boxes in the hotel's sheet

  if (refund.status !== 'pending' || !refund.razorpay_payment_id) return NextResponse.json({ ok: true, refund });

  const keys = razorpayKeys();
  const svc = createServiceClient();
  try {
    const rp = await createRefund(keys, refund.razorpay_payment_id, refund.amount_paise, { refund_id: refund.id });
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: rp.id, p_ok: true });
    return NextResponse.json({ ok: true, refundId: rp.id });
  } catch (e) {
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: null, p_ok: false });
    console.error('[refund] razorpay', e);
    return NextResponse.json({ error: 'razorpay_refund_failed' }, { status: 502 });
  }
}

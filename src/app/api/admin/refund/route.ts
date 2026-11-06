// Owner-only cancel + refund. Order matters:
// 1. cancel_booking() as the OWNER (user session → SQL checks role + reason, writes refund row + audit).
// 2. Razorpay refund API with the server key. 3. mark_refund_processed().
import { NextResponse } from 'next/server';
import { createServiceClient, createUserClient } from '@/lib/supabase/server';
import { createRefund } from '@/lib/razorpay';
import { requireEnv } from '@/lib/env';
import { httpStatusFor } from '@/lib/db-errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = { bookingId: string; kind: 'full' | 'partial' | 'none'; amountPaise?: number; reason: string; deductFromPayout?: boolean };

export async function POST(req: Request) {
  const user = await createUserClient();
  const { data: auth } = await user.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'login' }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Body | null;
  if (!b) return NextResponse.json({ error: 'bad json' }, { status: 400 });

  const { data: refund, error } = await user
    .rpc('cancel_booking', {
      p_booking_id: b.bookingId, p_refund_kind: b.kind, p_reason: b.reason,
      p_refund_paise: b.amountPaise ?? null, p_deduct_from_payout: b.deductFromPayout ?? false,
    })
    .single<{ id: string; amount_paise: number; razorpay_payment_id: string | null; status: string }>();
  if (error || !refund) return NextResponse.json({ error: error?.message }, { status: httpStatusFor(error?.message) });

  if (refund.status !== 'pending' || !refund.razorpay_payment_id) return NextResponse.json({ ok: true, refund });

  const keys = { keyId: requireEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID'), keySecret: requireEnv('RAZORPAY_KEY_SECRET') };
  const svc = createServiceClient();
  try {
    const rp = await createRefund(keys, refund.razorpay_payment_id, refund.amount_paise, { refund_id: refund.id });
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: rp.id, p_ok: true });
    return NextResponse.json({ ok: true, refundId: rp.id });
  } catch (e) {
    await svc.rpc('mark_refund_processed', { p_refund_id: refund.id, p_razorpay_refund_id: null, p_ok: false });
    return NextResponse.json({ error: 'razorpay_refund_failed', detail: String(e) }, { status: 502 });
  }
}

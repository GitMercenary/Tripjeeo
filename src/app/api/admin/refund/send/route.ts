// Owner-only "Send refund now": sends a refund that is still pending (or failed last time) through Razorpay.
// Works only when Razorpay is on. The SQL claim (claim_refund_send) makes sure one refund is never sent twice.
import { after, NextResponse } from 'next/server';
import { notifyRefundSent } from '@/lib/notify';
import { createUserClient } from '@/lib/supabase/server';
import { forbiddenOrigin, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { isSupabaseConfigured } from '@/lib/env';
import { dbMode } from '@/lib/db';
import { isOwner } from '@/lib/adminAuth';
import { paymentsMode } from '@/lib/payments';
import { sendRefund } from '@/lib/refundSend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  const local = !isSupabaseConfigured() && dbMode() === 'local';
  let user: Awaited<ReturnType<typeof createUserClient>> | null = null;
  if (local) {
    if (!(await isOwner())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  } else {
    const who = await staffUser(createUserClient);
    if (!who.ok) return who.res;
    user = who.db;
  }

  const parsed = await readJson<{ refundId?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const id = parsed.body.refundId;
  if (typeof id !== 'string' || !isUuid(id)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  if (paymentsMode() !== 'razorpay') return NextResponse.json({ error: 'razorpay_off' }, { status: 409 });

  const sent = await sendRefund(user, id);
  if (sent.ok) after(() => notifyRefundSent(id)); // the guest is told the money is now on its way
  return sent.ok ? NextResponse.json(sent) : NextResponse.json({ error: sent.error }, { status: sent.status });
}

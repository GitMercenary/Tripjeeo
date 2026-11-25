// Owner-only "Paid by hand": the owner refunded the guest another way (Razorpay dashboard, bank, cash).
// Marks the pending/failed refund as done (mark_refund_manual checks the owner, a note, and that it isn't being sent now).
import { after, NextResponse } from 'next/server';
import { notifyRefundSent } from '@/lib/notify';
import { createUserClient } from '@/lib/supabase/server';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { isSupabaseConfigured } from '@/lib/env';
import { dbMode, rpc } from '@/lib/db';
import { isOwner } from '@/lib/adminAuth';
import { httpStatusFor } from '@/lib/db-errors';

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

  const parsed = await readJson<{ refundId?: unknown; note?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const { refundId, note } = parsed.body;
  if (!isUuid(refundId) || typeof note !== 'string' || !note.trim() || note.length > 300) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }

  const args = { p_refund_id: refundId, p_note: note.trim() };
  const res = user ? await user.rpc('mark_refund_manual', args).single() : await rpc('mark_refund_manual', args);
  if (res.error) {
    const msg = typeof res.error === 'string' ? res.error : res.error.message;
    return NextResponse.json({ error: publicError(msg, 'refund-manual') }, { status: httpStatusFor(msg) });
  }
  after(() => notifyRefundSent(refundId)); // the guest hears the refund was sent
  return NextResponse.json({ ok: true });
}

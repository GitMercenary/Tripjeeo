// Owner-only booking actions that need a note: decline a guest's cancel request, or mark a payment warning sorted.
// decline_cancel_request / clear_attention check the owner and the note.
import { NextResponse } from 'next/server';
import { createUserClient } from '@/lib/supabase/server';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';
import { isUuid } from '@/lib/validate';
import { isSupabaseConfigured } from '@/lib/env';
import { dbMode, rpc } from '@/lib/db';
import { isOwner } from '@/lib/adminAuth';
import { httpStatusFor } from '@/lib/db-errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FN = { decline: 'decline_cancel_request', clear: 'clear_attention' } as const;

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

  const parsed = await readJson<{ bookingId?: unknown; action?: unknown; note?: unknown }>(req);
  if (!parsed.ok) return parsed.res;
  const { bookingId, action, note } = parsed.body;
  if (!isUuid(bookingId) || (action !== 'decline' && action !== 'clear') || typeof note !== 'string' || !note.trim() || note.length > 300) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  }
  const fn = FN[action];
  const args = action === 'decline' ? { p_booking_id: bookingId, p_reason: note.trim() } : { p_booking_id: bookingId, p_note: note.trim() };
  const res = user ? await user.rpc(fn, args).single() : await rpc(fn, args);
  if (res.error) {
    const msg = typeof res.error === 'string' ? res.error : res.error.message;
    return NextResponse.json({ error: publicError(msg, 'booking-action') }, { status: httpStatusFor(msg) });
  }
  return NextResponse.json({ ok: true });
}

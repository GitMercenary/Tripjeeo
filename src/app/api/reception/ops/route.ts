// Outbox replay target. Each op carries client_op_id → the SQL is idempotent, so replays are safe.
import { NextResponse } from 'next/server';
import { createUserClient } from '@/lib/supabase/server';
import { httpStatusFor } from '@/lib/db-errors';
import type { OutboxOp } from '@/lib/outbox';
import { forbiddenOrigin, publicError, readJson, sameOrigin, staffUser } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  const who = await staffUser(createUserClient);
  if (!who.ok) return who.res;
  const db = who.db;

  const parsed = await readJson<OutboxOp>(req);
  if (!parsed.ok) return parsed.res;
  const op = parsed.body;

  // Ops are replayed with p_queued_at: if the room was sold meanwhile, SQL records conflict=true
  // instead of failing (see docs/ARCHITECTURE.md "honest limit").
  const call =
    op.kind === 'block'
      ? db.rpc('create_block', {
          p_client_op_id: op.clientOpId, p_room_type_id: op.roomTypeId, p_from: op.from, p_to: op.to, p_rooms: op.rooms,
          p_guest_name: op.guestName ?? null, p_guest_phone: op.guestPhone ?? null, p_note: null, p_queued_at: op.queuedAt,
        })
      : op.kind === 'close'
        ? db.rpc('close_dates', {
            p_client_op_id: op.clientOpId, p_hotel_id: op.hotelId, p_room_type_id: op.roomTypeId,
            p_from: op.from, p_to: op.to, p_reason: op.reason, p_queued_at: op.queuedAt,
          })
        : op.kind === 'status'
          ? db.rpc('set_booking_status', { p_booking_id: op.bookingId, p_status: op.status, p_reason: null })
          : null;
  if (!call) return NextResponse.json({ error: 'unknown op' }, { status: 400 });

  const { data, error } = await call.single<{ conflict?: boolean; status?: string }>();
  if (error) {
    return NextResponse.json({ error: publicError(error.message, 'reception/ops') }, { status: httpStatusFor(error.message) });
  }
  return NextResponse.json({ ok: true, conflict: Boolean(data?.conflict) });
}

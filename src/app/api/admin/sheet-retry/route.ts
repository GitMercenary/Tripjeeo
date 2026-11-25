// Owner-only: "Try again now" for bookings not yet written into the hotel sheets (same writer Sync uses).
import { NextResponse } from 'next/server';
import { isOwner } from '@/lib/adminAuth';
import { forbiddenOrigin, sameOrigin } from '@/lib/http';
import { rpc } from '@/lib/db';
import { writeOnlineBookings } from '@/lib/sheetWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  if (!(await isOwner())) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  await rpc('sheet_jobs_reset', {}); // jobs that stopped after 20 tries start again
  const r = await writeOnlineBookings(50); // never throws; one run at a time
  return NextResponse.json({ ok: true, done: r.done, failed: r.failed.length, noKey: r.waiting });
}

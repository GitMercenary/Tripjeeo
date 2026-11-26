// Owner-only: change the guest details of an active booking (migration 0031), then update the hotel's Google Sheet.
import { after, NextResponse } from 'next/server';
import { isOwner } from '@/lib/adminAuth';
import { rpc } from '@/lib/db';
import { forbiddenOrigin, publicError, readJson, sameOrigin } from '@/lib/http';
import { ARRIVAL_WINDOWS, isUuid, normalizeIndianMobile } from '@/lib/validate';
import { writeOnlineBookings } from '@/lib/sheetWrite';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = { bookingId?: unknown; fullName?: unknown; phone?: unknown; email?: unknown; adults?: unknown; children?: unknown; arrivalWindow?: unknown; notes?: unknown };
const str = (v: unknown) => (typeof v === 'string' ? v : '');

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  if (!(await isOwner())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const parsed = await readJson<Body>(req);
  if (!parsed.ok) return parsed.res;
  const b = parsed.body;
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
  if (!isUuid(b.bookingId)) return bad('bad_request');
  const phone = normalizeIndianMobile(str(b.phone));
  if (!phone) return bad('bad_phone');
  const adults = Number(b.adults), children = b.children === '' || b.children == null ? 0 : Number(b.children);
  if (!Number.isInteger(adults) || !Number.isInteger(children)) return bad('bad_guests');
  const window = str(b.arrivalWindow);
  const res = await rpc<{ ok: boolean; sheet: boolean }>('admin_edit_guest', {
    p_booking: b.bookingId,
    p: { full_name: str(b.fullName), phone, email: str(b.email), adults, children, notes: str(b.notes),
         arrival_window: (ARRIVAL_WINDOWS as readonly string[]).includes(window) ? window : '' },
  });
  if (res.error) return NextResponse.json({ error: publicError(res.error, 'admin/booking-edit') }, { status: 400 });
  after(() => writeOnlineBookings()); // rewrite the guest's boxes and lines in the hotel's sheet
  return NextResponse.json({ ok: true, sheet: !!res.data?.sheet });
}

// Owner-only: save a resort, a room, a season price, or give a resort back to the Google Sheet (migration 0029).
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isOwner } from '@/lib/adminAuth';
import { rpc } from '@/lib/db';
import { forbiddenOrigin, publicError, readJson, sameOrigin } from '@/lib/http';
import { isUuid } from '@/lib/validate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = { action?: unknown; id?: unknown; hotel?: unknown; room?: unknown; data?: unknown };
const uuidOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : isUuid(v) ? v : undefined);
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  if (!(await isOwner())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const parsed = await readJson<Body>(req, 256 * 1024);
  if (!parsed.ok) return parsed.res;
  const { action, id, hotel, room, data } = parsed.body;
  const obj = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
  const bad = () => NextResponse.json({ error: 'bad_request' }, { status: 400 });

  let res: { data: unknown; error: string | null };
  switch (action) {
    case 'save_resort': {
      const rid = uuidOrNull(id);
      if (rid === undefined || !obj) return bad();
      res = await rpc<string>('admin_save_resort', { p_id: rid, p: obj });
      break;
    }
    case 'save_room': {
      const rid = uuidOrNull(id);
      if (!isUuid(hotel) || rid === undefined || !obj) return bad();
      res = await rpc<string>('admin_save_room', { p_hotel: hotel, p_id: rid, p: obj });
      break;
    }
    case 'delete_room':
      if (!isUuid(id)) return bad();
      res = await rpc('admin_delete_room', { p_id: id });
      break;
    case 'save_rate': {
      if (!isUuid(room) || !obj) return bad();
      const price = Number(obj.price_paise);
      if (!Number.isInteger(price)) return bad();
      res = await rpc<string>('admin_save_rate', { p_room: room, p_from: date(obj.from_date), p_to: date(obj.to_date), p_price: price,
        p_label: typeof obj.label === 'string' ? obj.label : null });
      break;
    }
    case 'delete_rate':
      if (!isUuid(id)) return bad();
      res = await rpc('admin_delete_rate', { p_id: id });
      break;
    case 'release':
      if (!isUuid(id)) return bad();
      res = await rpc('admin_release_resort', { p_id: id });
      break;
    default:
      return bad();
  }
  if (res.error) return NextResponse.json({ error: publicError(res.error, 'admin/resorts') }, { status: 400 });
  revalidatePath('/', 'layout'); // guests see the change straight away
  return NextResponse.json({ ok: true, id: res.data ?? null });
}

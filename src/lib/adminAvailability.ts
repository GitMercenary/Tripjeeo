import 'server-only';
import { isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';
import { dbMode, localQuery } from '@/lib/db';

/**
 * The owner's 30-day grid: free rooms per room type per night, from the SAME SQL the guests' search uses
 * (room_availability: online bookings + payments in progress + walk-ins + rooms taken in the hotel's sheet).
 */
export const DAYS = 30; // also the most room_availability allows in one call

export type Night = { night: string; room_count: number; booked: number; held: number; blocked: number; closed: boolean; free: number };
export type GridRow = { hotelId: string; hotel: string; hotelStatus: string; roomTypeId: string; room: string; nights: Night[] };

type RoomType = { id: string; name: string; hotel_id: string; hotel: string; status: string };

export async function availabilityGrid(from: string, hotel?: string, days: number = DAYS): Promise<{ rows: GridRow[]; error: string | null }> {
  const to = new Date(Date.parse(`${from}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

  if (isSupabaseConfigured()) {
    const db = await createUserClient();
    let q = db.from('room_types').select('id, name, hotel_id, sort_order, hotels!inner(name, status)').eq('is_active', true);
    if (hotel) q = q.eq('hotel_id', hotel);
    const { data, error } = await q;
    if (error) return { rows: [], error: 'Could not load the rooms. Try again.' };
    type Raw = { id: string; name: string; hotel_id: string; sort_order: number; hotels: { name: string; status: string } };
    const types: (RoomType & { sort: number })[] = (data as unknown as Raw[]).map((r) => ({
      id: r.id, name: r.name, hotel_id: r.hotel_id, hotel: r.hotels.name, status: r.hotels.status, sort: r.sort_order,
    })).sort((a, b) => a.hotel.localeCompare(b.hotel) || a.sort - b.sort || a.name.localeCompare(b.name));
    // One call per room type, all at once (a few dozen small queries).
    const results = await Promise.all(types.map((t) =>
      db.rpc('room_availability', { p_room_type_id: t.id, p_from: from, p_to: to })));
    if (results.some((r) => r.error)) return { rows: [], error: 'Could not load availability. Try again.' };
    return { rows: types.map((t, i) => row(t, (results[i].data ?? []) as Night[])), error: null };
  }
  if (dbMode() !== 'local') return { rows: [], error: 'The database is not connected.' };

  const rows = await localQuery<RoomType & { nights: Night[] }>(
    `select rt.id, rt.name, rt.hotel_id, h.name as hotel, h.status::text as status,
            (select json_agg(json_build_object('night', a.night::text, 'room_count', a.room_count, 'booked', a.booked, 'held', a.held,
                                               'blocked', a.blocked, 'closed', a.closed, 'free', a.free) order by a.night)
               from public.room_availability(rt.id, $1::date, $2::date) a) as nights
       from public.room_types rt join public.hotels h on h.id = rt.hotel_id
      where rt.is_active and ($3::uuid is null or rt.hotel_id = $3)
      order by h.name, rt.sort_order, rt.name`, [from, to, hotel ?? null]);
  return { rows: rows.map((r) => row(r, r.nights ?? [])), error: null };
}

const row = (t: RoomType, nights: Night[]): GridRow =>
  ({ hotelId: t.hotel_id, hotel: t.hotel, hotelStatus: t.status, roomTypeId: t.id, room: t.name, nights });

/** What one box shows and its colour. Over = more rooms taken than the hotel has (sheet + online together). */
export function cellState(n: Night): { text: string; kind: 'closed' | 'over' | 'full' | 'low' | 'ok' } {
  if (n.closed) return { text: 'Closed', kind: 'closed' };
  const taken = n.booked + n.held + n.blocked;
  if (taken > n.room_count) return { text: 'Over', kind: 'over' };
  if (n.free <= 0) return { text: 'Full', kind: 'full' };
  // "Last room" only when others are taken (a type with just 1 room is simply free).
  return { text: String(n.free), kind: n.free === 1 && n.room_count > 1 ? 'low' : 'ok' };
}

/** The hover note: "3 rooms · 1 booked online · 1 in the hotel sheet · 1 free". */
export function cellNote(n: Night): string {
  const parts = [`${n.room_count} room${n.room_count === 1 ? '' : 's'}`];
  if (n.booked) parts.push(`${n.booked} booked online`);
  if (n.held) parts.push(`${n.held} being paid for`);
  if (n.blocked) parts.push(`${n.blocked} taken at the hotel (sheet)`);
  parts.push(n.closed ? 'closed' : `${n.free} free`);
  return parts.join(' · ');
}

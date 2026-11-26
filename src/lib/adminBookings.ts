import 'server-only';
import { isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';
import { dbMode, localQuery } from '@/lib/db';
import { isUuid } from '@/lib/validate';
import { isUsableDate } from '@/lib/dates';

/**
 * The owner's bookings list. With Supabase it is read with the owner's own login, so the database rules (RLS)
 * decide what is visible; in the local demo it reads the in-process database.
 */
export const STATUSES = ['pending_payment', 'confirmed', 'checked_in', 'completed', 'cancel_requested', 'cancelled', 'no_show'] as const;
export type BookingStatus = (typeof STATUSES)[number];

export type BookingFilter = { hotel?: string; from?: string; to?: string; status?: BookingStatus };
/** Extra filters used by the Today page: arriving / leaving on one day, only some statuses. */
type QueryFilter = BookingFilter & { arriveOn?: string; leaveOn?: string; statuses?: BookingStatus[] };
export type AdminBooking = {
  id: string; code: string; status: BookingStatus; source: string;
  check_in: string; check_out: string; adults: number; children: number;
  total_paise: number; paid_paise: number; paid_at: string | null; created_at: string; needs_attention: string | null;
  arrival_window: string | null; notes: string | null; cancel_request_reason: string | null;
  hotel: string; guest: string; phone: string; email: string | null; capacity: number;
  rooms: { name: string; rooms: number }[];
  refunds: { id: string; kind: string; amount_paise: number; status: string; razorpay_payment_id: string | null }[];
};

export const LIMIT = 200;

/** Only well-formed filter values are used (anything else is ignored). */
export function cleanFilter(q: Record<string, string | string[] | undefined>): BookingFilter {
  const one = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : undefined);
  const f: BookingFilter = {};
  const hotel = one('hotel'), from = one('from'), to = one('to'), status = one('status');
  if (hotel && isUuid(hotel)) f.hotel = hotel;
  if (isUsableDate(from)) f.from = from;
  if (isUsableDate(to)) f.to = to;
  if (status && (STATUSES as readonly string[]).includes(status)) f.status = status as BookingStatus;
  return f;
}

export async function listHotels(): Promise<{ id: string; name: string }[]> {
  if (isSupabaseConfigured()) {
    const db = await createUserClient();
    const { data } = await db.from('hotels').select('id, name').order('name');
    return data ?? [];
  }
  if (dbMode() !== 'local') return [];
  return localQuery('select id, name from public.hotels order by name');
}

/**
 * Bookings, newest first. Dates: the stay touches the chosen days (arrives on or before "to", leaves after "from").
 * Returns `more` when there are over LIMIT, so the page can say "showing the newest 200".
 */
export async function listBookings(f: QueryFilter): Promise<{ rows: AdminBooking[]; more: boolean; error: string | null }> {
  if (isSupabaseConfigured()) {
    const db = await createUserClient();
    let q = db.from('bookings').select(
      'id, code, status, source, check_in, check_out, adults, children, total_paise, paid_paise, paid_at, created_at, needs_attention, arrival_window, notes, cancel_request_reason,'
      + ' hotels(name), guests(full_name, phone, email), booking_items(rooms, room_types(name, max_guests)), refunds(id, kind, amount_paise, status, razorpay_payment_id)');
    if (f.hotel) q = q.eq('hotel_id', f.hotel);
    if (f.status) q = q.eq('status', f.status);
    if (f.to) q = q.lte('check_in', f.to);
    if (f.from) q = q.gt('check_out', f.from);
    if (f.arriveOn) q = q.eq('check_in', f.arriveOn);
    if (f.leaveOn) q = q.eq('check_out', f.leaveOn);
    if (f.statuses) q = q.in('status', f.statuses);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(LIMIT + 1);
    if (error) return { rows: [], more: false, error: 'Could not load the bookings. Try again.' };
    type Raw = Record<string, unknown> & {
      hotels: { name: string } | null; guests: { full_name: string; phone: string; email: string | null } | null;
      booking_items: { rooms: number; room_types: { name: string; max_guests: number } | null }[]; refunds: AdminBooking['refunds'];
    };
    const rows = (data as unknown as Raw[]).map(({ hotels, guests, booking_items, refunds, ...b }) => ({
      ...(b as unknown as AdminBooking),
      hotel: hotels?.name ?? '', guest: guests?.full_name ?? '', phone: guests?.phone ?? '', email: guests?.email ?? null,
      capacity: (booking_items ?? []).reduce((n, i) => n + i.rooms * (i.room_types?.max_guests ?? 0), 0),
      rooms: (booking_items ?? []).map((i) => ({ name: i.room_types?.name ?? '', rooms: i.rooms })),
      refunds: refunds ?? [],
    }));
    return { rows: rows.slice(0, LIMIT), more: rows.length > LIMIT, error: null };
  }
  if (dbMode() !== 'local') return { rows: [], more: false, error: 'The database is not connected.' };

  const rows = await localQuery<AdminBooking>(
    `select b.id, b.code, b.status, b.source, b.check_in::text, b.check_out::text, b.adults, b.children, b.total_paise, b.paid_paise,
            b.paid_at, b.created_at, b.needs_attention, b.arrival_window, b.notes, b.cancel_request_reason, h.name as hotel, g.full_name as guest, g.phone, g.email,
            coalesce((select sum(i.rooms * rt.max_guests) from public.booking_items i join public.room_types rt on rt.id = i.room_type_id where i.booking_id = b.id), 0)::int as capacity,
            coalesce((select json_agg(json_build_object('name', rt.name, 'rooms', i.rooms) order by rt.name)
                        from public.booking_items i join public.room_types rt on rt.id = i.room_type_id where i.booking_id = b.id), '[]') as rooms,
            coalesce((select json_agg(json_build_object('id', r.id, 'kind', r.kind, 'amount_paise', r.amount_paise, 'status', r.status, 'razorpay_payment_id', r.razorpay_payment_id) order by r.created_at)
                        from public.refunds r where r.booking_id = b.id), '[]') as refunds
       from public.bookings b join public.hotels h on h.id = b.hotel_id join public.guests g on g.id = b.guest_id
      where ($1::uuid is null or b.hotel_id = $1) and ($2::text is null or b.status::text = $2)
        and ($3::date is null or b.check_in <= $3) and ($4::date is null or b.check_out > $4)
        and ($5::date is null or b.check_in = $5) and ($6::date is null or b.check_out = $6)
        and ($7::text[] is null or b.status::text = any($7))
      order by b.created_at desc limit ${LIMIT + 1}`,
    [f.hotel ?? null, f.status ?? null, f.to ?? null, f.from ?? null, f.arriveOn ?? null, f.leaveOn ?? null, f.statuses ?? null]);
  return { rows: rows.slice(0, LIMIT), more: rows.length > LIMIT, error: null };
}

/** Today's date in India (yyyy-mm-dd), whatever the server's clock zone. */
export const todayIst = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** Who arrives and who leaves on one day, all hotels. Only real stays (paid, not cancelled). A guest who asked to
 *  cancel still holds the room until the owner decides, so they are listed too (with a tag on the page). */
export async function listDay(date: string) {
  const [arriving, leaving] = await Promise.all([
    listBookings({ arriveOn: date, statuses: ['confirmed', 'checked_in', 'cancel_requested'] }),
    listBookings({ leaveOn: date, statuses: ['confirmed', 'checked_in', 'completed', 'cancel_requested'] }),
  ]);
  return { arriving: arriving.rows, leaving: leaving.rows, error: arriving.error ?? leaving.error };
}
/** The hotel box can hold a typed name (or an old link's id). Exact name first, then a name that contains what was typed
 *  (only if that is one hotel). `unknown` = something was typed but no hotel matches, so the page can say so. */
export function resolveHotel(raw: string | string[] | undefined, hotels: { id: string; name: string }[]): { id?: string; typed: string; unknown: boolean } {
  const typed = (typeof raw === 'string' ? raw : '').trim();
  if (!typed) return { typed: '', unknown: false };
  const t = typed.toLowerCase();
  if (isUuid(typed)) { const h = hotels.find((x) => x.id === typed); return { id: h?.id, typed: h?.name ?? '', unknown: !h }; }
  const exact = hotels.find((h) => h.name.toLowerCase() === t);
  if (exact) return { id: exact.id, typed: exact.name, unknown: false };
  const part = hotels.filter((h) => h.name.toLowerCase().includes(t));
  return part.length === 1 ? { id: part[0].id, typed: part[0].name, unknown: false } : { typed, unknown: true };
}

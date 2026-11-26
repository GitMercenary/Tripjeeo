import 'server-only';
import { env, isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';
import { dbMode, localQuery } from '@/lib/db';

/**
 * Online bookings / cancellations the website still has to write into a hotel's sheet (table sheet_writes, see 0017).
 * Read with the owner's login (RLS: owner only). "Waiting" = not tried yet or being written right now.
 */
export type OwedRow = {
  id: string; kind: 'book' | 'cancel' | 'edit'; status: 'pending' | 'working' | 'failed'; tries: number; last_error: string | null; created_at: string;
  code: string; hotel: string; guest: string; check_in: string; check_out: string;
};

export const OWED_LIMIT = 50;

export async function sheetOwed(): Promise<{ rows: OwedRow[]; error: string | null; keySet: boolean }> {
  const keySet = !!env('GOOGLE_SERVICE_ACCOUNT_KEY');
  if (isSupabaseConfigured()) {
    const db = await createUserClient();
    const { data, error } = await db.from('sheet_writes')
      .select('id, kind, status, tries, last_error, created_at, bookings(code, check_in, check_out, hotels(name), guests(full_name))')
      .in('status', ['pending', 'working', 'failed']).order('created_at').limit(OWED_LIMIT);
    if (error) return { rows: [], error: 'Could not check the hotel sheets list. Try again.', keySet };
    type Raw = Omit<OwedRow, 'code' | 'hotel' | 'guest' | 'check_in' | 'check_out'> & {
      bookings: { code: string; check_in: string; check_out: string; hotels: { name: string } | null; guests: { full_name: string } | null } | null;
    };
    const rows = (data as unknown as Raw[]).map(({ bookings: b, ...w }) => ({
      ...w, code: b?.code ?? '', hotel: b?.hotels?.name ?? '', guest: b?.guests?.full_name ?? '', check_in: b?.check_in ?? '', check_out: b?.check_out ?? '',
    }));
    return { rows, error: null, keySet };
  }
  if (dbMode() !== 'local') return { rows: [], error: null, keySet };
  const rows = await localQuery<OwedRow>(
    `select w.id, w.kind, w.status, w.tries, w.last_error, w.created_at, b.code, h.name as hotel, g.full_name as guest,
            b.check_in::text, b.check_out::text
       from public.sheet_writes w join public.bookings b on b.id = w.booking_id
       join public.hotels h on h.id = b.hotel_id join public.guests g on g.id = b.guest_id
      where w.status in ('pending', 'working', 'failed')
      order by w.created_at limit ${OWED_LIMIT}`);
  return { rows, error: null, keySet };
}

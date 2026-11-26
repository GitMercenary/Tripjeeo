import 'server-only';
import { rpc } from '@/lib/db';
import { env, isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';

// Admin Overview data (migration 0030). Every number is counted from the real tables; nothing is made up.
export type Overview = {
  today: string;
  resorts_live: number; resorts_other: number; room_types: number; rooms_total: number;
  arrivals: number; departures: number; to_confirm: number; to_confirm_old: number;
  cancel_requests: number; payments_check: number;
  no_price: { hotel_id: string; hotel: string; room: string }[];
  no_photos: { hotel_id: string; hotel: string }[];
  activity: { at: string; kind: 'sync' | 'sync_failed' | 'booking'; text: string }[];
};

export const overview = () => rpc<Overview>('admin_overview');

/** Name for the header: the signed-in owner's profile name. Without Supabase keys (local demo) there is no login. */
export async function signedInName(): Promise<{ name: string; canSignOut: boolean }> {
  if (!isSupabaseConfigured()) return { name: 'Owner (local demo)', canSignOut: false };
  const db = await createUserClient();
  const { data } = await db.auth.getUser();
  if (!data.user) return { name: 'Owner', canSignOut: true };
  const { data: p } = await db.from('profiles').select('full_name').eq('id', data.user.id).maybeSingle();
  return { name: p?.full_name || data.user.email || 'Owner', canSignOut: true };
}

/** True when the app reads the bundled test sheet instead of a real Google Sheet. */
export const usingTestSheet = () => !env('GOOGLE_SHEET_ID');

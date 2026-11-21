import 'server-only';
import { isSupabaseConfigured } from '@/lib/env';
import { createUserClient } from '@/lib/supabase/server';

/**
 * Is the caller the owner (Sadik)? Checked again on every admin action, not only in proxy.ts.
 * With Supabase: a phone-OTP session whose profile has role 'owner'.
 * Local dev without Supabase keys: the demo database has no logins, so the local admin is open (never in production).
 */
export async function isOwner(): Promise<boolean> {
  if (!isSupabaseConfigured()) return process.env.NODE_ENV === 'development';
  const db = await createUserClient();
  const { data } = await db.auth.getUser();
  if (!data.user) return false;
  const { data: p } = await db.from('profiles').select('role, is_active').eq('id', data.user.id).maybeSingle();
  return !!p?.is_active && p.role === 'owner';
}

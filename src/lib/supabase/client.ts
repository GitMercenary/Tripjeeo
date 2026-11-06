'use client';
import { createBrowserClient } from '@supabase/ssr';

/** Browser client for staff screens (phone-OTP login, reception reads). RLS applies. */
export function createBrowserSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY)');
  return createBrowserClient(url, key);
}

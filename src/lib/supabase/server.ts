import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { requireEnv } from '@/lib/env';

/**
 * Logged-in staff (owner / staff / reception) in Server Components, Route Handlers, Server Actions.
 * Uses the anon key + the user's session cookie → RLS applies.
 */
export async function createUserClient() {
  const cookieStore = await cookies();
  return createServerClient(requireEnv('NEXT_PUBLIC_SUPABASE_URL'), requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'), {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: cookies are read-only there; proxy.ts refreshes the session.
        }
      },
    },
  });
}

/**
 * Server-only service-role client. Bypasses RLS. Use ONLY for guest flows (search, checkout,
 * booking page), the Razorpay webhook, and owner actions already verified by role.
 * Never import this from a Client Component ('server-only' enforces it).
 */
export function createServiceClient() {
  return createClient(requireEnv('NEXT_PUBLIC_SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

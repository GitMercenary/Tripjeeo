// Reads env lazily so `next build` works with no secrets present.
export function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.length > 0 ? v : undefined;
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`Missing env ${name} (see .env.example and docs/SETUP-ACCOUNTS.md)`);
  return v;
}

export const isSupabaseConfigured = () =>
  Boolean(env('NEXT_PUBLIC_SUPABASE_URL') && env('NEXT_PUBLIC_SUPABASE_ANON_KEY'));

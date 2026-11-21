// Role guard for /reception and /admin (Next 16 "proxy", formerly middleware).
// Optimistic check only: it refreshes the Supabase session cookie and redirects the wrong role away.
// The real guard is Postgres RLS + the SQL functions; never rely on this file for security.
import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

const AREAS = [
  { prefix: '/admin', login: '/admin/login', roles: ['owner', 'staff'] },
  { prefix: '/reception', login: '/reception/login', roles: ['reception', 'owner'] },
] as const;

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const area = AREAS.find((a) => path === a.prefix || path.startsWith(a.prefix + '/'));
  if (!area || path === area.login) return NextResponse.next();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const toLogin = (why: string) => {
    const u = req.nextUrl.clone();
    u.pathname = area.login;
    u.search = `?next=${encodeURIComponent(path)}&why=${why}`;
    return NextResponse.redirect(u);
  };
  if (!url || !key) {
    // Local demo (`next dev`, no Supabase keys): no logins exist, so the admin opens directly. Never in production.
    if (process.env.NODE_ENV === 'development' && area.prefix === '/admin') return NextResponse.next();
    return toLogin('not-configured');
  }

  let res = NextResponse.next({ request: req });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  if (!data.user) return toLogin('login');

  const { data: profile } = await supabase.from('profiles').select('role, is_active').eq('id', data.user.id).maybeSingle();
  if (!profile?.is_active || !(area.roles as readonly string[]).includes(profile.role)) return toLogin('no-access');

  return res;
}

export const config = {
  matcher: ['/admin/:path*', '/reception/:path*', '/admin', '/reception'],
};

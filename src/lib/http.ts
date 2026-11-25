import 'server-only';
import { NextResponse } from 'next/server';
import { env, isSupabaseConfigured } from '@/lib/env';

/** Reads a JSON body, refusing anything bigger than maxBytes before parsing it. */
export async function readJson<T>(req: Request, maxBytes = 16 * 1024): Promise<{ ok: true; body: T } | { ok: false; res: NextResponse }> {
  // Only real JSON requests. A plain HTML form on another site can't send this type, so this also blocks
  // the simplest cross-site tricks.
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return { ok: false, res: NextResponse.json({ error: 'unsupported_type' }, { status: 415 }) };
  }
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) return { ok: false, res: NextResponse.json({ error: 'too_large' }, { status: 413 }) };
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) return { ok: false, res: NextResponse.json({ error: 'too_large' }, { status: 413 }) };
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
    return { ok: true, body: body as T };
  } catch {
    return { ok: false, res: NextResponse.json({ error: 'bad_json' }, { status: 400 }) };
  }
}

/**
 * The visitor's address as reported by the hosting platform, never a value the browser can set itself.
 * Vercel overwrites x-vercel-forwarded-for / x-real-ip with the real client address. In local dev any
 * header is accepted so tests can act as different visitors.
 */
export function clientIp(req: Request): string {
  const h = (k: string) => req.headers.get(k)?.split(',')[0]?.trim() || null;
  if (process.env.VERCEL) return h('x-vercel-forwarded-for') ?? h('x-real-ip') ?? 'unknown';
  if (process.env.NODE_ENV === 'development') return h('x-forwarded-for') ?? 'local';
  return h('x-real-ip') ?? 'unknown';
}

/**
 * Database errors to the browser: rule codes we raise ourselves (e.g. "not_available", "reason_required")
 * pass through; anything else (Postgres text, stack details) is logged on the server and replaced by "failed".
 */
export function publicError(message: string | undefined, where: string): string {
  const m = (message ?? '').trim();
  if (/^[a-z_]{3,40}$/.test(m)) return m;
  console.error(`[${where}]`, m);
  return 'failed';
}

/**
 * Logged-in staff actions (refund, sync, sheet retry) must come from our own pages. Browsers always send
 * Origin on POST, so a request started by another website is refused even if the login cookie rides along.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const allowed = new Set<string>();
  const site = env('NEXT_PUBLIC_SITE_URL');
  // Live site: only our real address counts (never a header a proxy could pass on).
  if (process.env.VERCEL_ENV === 'production' && site) {
    try { return origin === new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).origin; } catch { return false; }
  }
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') ?? new URL(req.url).protocol.replace(':', '');
  if (host) allowed.add(`${proto}://${host}`);
  if (site) { try { allowed.add(new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).origin); } catch { /* bad setting */ } }
  return allowed.has(origin);
}

/** Staff routes: a clean answer when the login system isn't set up (local demo) or the session can't be read. */
export async function staffUser<T extends { auth: { getUser: () => Promise<{ data: { user: unknown } }> } }>(make: () => Promise<T>):
  Promise<{ ok: true; db: T } | { ok: false; res: NextResponse }> {
  if (!isSupabaseConfigured()) return { ok: false, res: NextResponse.json({ error: 'not_configured' }, { status: 503 }) };
  try {
    const db = await make();
    const { data } = await db.auth.getUser();
    if (!data.user) return { ok: false, res: NextResponse.json({ error: 'login' }, { status: 401 }) };
    return { ok: true, db };
  } catch (e) {
    console.error('[staff auth]', e);
    return { ok: false, res: NextResponse.json({ error: 'login' }, { status: 401 }) };
  }
}

export const forbiddenOrigin = () => NextResponse.json({ error: 'forbidden' }, { status: 403 });

import 'server-only';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServiceClient } from '@/lib/supabase/server';
import { env, isSupabaseConfigured } from '@/lib/env';

/**
 * Server-side calls to the SQL functions (the rules live in SQL, see supabase/migrations).
 *
 *   supabase : the real thing. Service role, used on Vercel and whenever the Supabase env values are set.
 *   local    : no keys needed. Real Postgres in-process (PGlite) running the real migrations + seed data,
 *              then the resort catalog is synced from the sheet (demo CSVs unless GOOGLE_SHEET_ID is set).
 *              Only in `next dev`, or when LOCAL_DB=1. Data lives in memory and resets on restart.
 *   none     : not connected. Pages say so, nothing crashes.
 */
export type DbMode = 'supabase' | 'local' | 'none';

export function dbMode(): DbMode {
  if (isSupabaseConfigured() && env('SUPABASE_SERVICE_ROLE_KEY')) return 'supabase';
  if (process.env.NODE_ENV === 'development' || env('LOCAL_DB') === '1') return 'local';
  return 'none';
}

export type RpcResult<T> = { data: T; error: null } | { data: null; error: string };

type LocalDb = { query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>; exec: (sql: string) => Promise<unknown> };
const g = globalThis as unknown as { __localDb?: Promise<LocalDb> };

async function bootLocalDb(): Promise<LocalDb> {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = new PGlite() as unknown as LocalDb;
  const root = /* turbopackIgnore: true */ process.cwd(); // dev-only files; keep them out of the build trace
  const read = (...p: string[]) => readFileSync(join(/* turbopackIgnore: true */ root, ...p), 'utf8');
  await db.exec(read('tests', 'db', 'supabase-stub.sql'));
  const migDir = join(/* turbopackIgnore: true */ root, 'supabase', 'migrations');
  for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) await db.exec(read('supabase', 'migrations', f));
  await db.exec(read('supabase', 'seed.sql'));
  // Resorts + rooms come from the sheet (GOOGLE_SHEET_ID, or the demo CSVs), exactly like the admin "Sync" button.
  try {
    const { loadSheet, warningsMessage } = await import('@/lib/sheet');
    const { loadAvailability } = await import('@/lib/availability');
    const sheet = await loadSheet();
    const avail = await loadAvailability(sheet);
    const message = warningsMessage([...sheet.warnings, ...avail.warnings]);
    await db.query('select public.sync_all($1, $2, $3, $4, $5, $6, $7)', [JSON.stringify(sheet.hotels), JSON.stringify(sheet.rooms),
      JSON.stringify(avail.taken), avail.replace, JSON.stringify(avail.sheets), sheet.source, message]);
  } catch (e) {
    console.warn('[local db] sheet sync at start failed:', e instanceof Error ? e.message : e);
  }
  // Demo only: one test desk phone per hotel, so the "new booking" message to the hotel shows in the inbox.
  try {
    await db.exec(`
      with h as (select id, row_number() over (order by name) n from public.hotels),
      u as (insert into auth.users (id, phone)
              select gen_random_uuid(), '+9190000' || lpad((80000 + n)::text, 5, '0') from h returning id, phone)
      insert into public.profiles (id, role, hotel_id, full_name, phone)
        select u.id, 'reception', h.id, 'Demo desk', u.phone
          from u join h on '+9190000' || lpad((80000 + h.n)::text, 5, '0') = u.phone;`);
  } catch (e) {
    console.warn('[local db] demo desk phones not added:', e instanceof Error ? e.message : e);
  }
  return db;
}

// One database per dev server; survives hot reloads.
const localDb = () => (g.__localDb ??= bootLocalDb());

/** Local demo only: a read query on the in-process database (the admin pages use RLS-checked Supabase reads instead). */
export async function localQuery<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (dbMode() !== 'local') throw new Error('localQuery is for the local demo only');
  return (await (await localDb()).query(sql, params)).rows as T[];
}

const NAME = /^[a-z_][a-z0-9_]*$/;

// Local only: which arguments of a SQL function are Postgres arrays (text[] etc.), looked up once per function.
const arrayCache = new Map<string, Promise<Set<string>>>();
function arrayArgs(db: LocalDb, fn: string): Promise<Set<string>> {
  let hit = arrayCache.get(fn);
  if (!hit) {
    hit = db.query(`select a.name from pg_proc p join pg_namespace s on s.oid = p.pronamespace,
                      unnest(p.proargnames, p.proargtypes::oid[]) as a(name, typ)
                     join pg_type t on t.oid = a.typ
                    where s.nspname = 'public' and p.proname = $1 and t.typcategory = 'A'`, [fn])
      .then((r) => new Set(r.rows.map((x) => String(x.name))));
    arrayCache.set(fn, hit);
  }
  return hit;
}

/** Call public.<fn>(named args). Business-rule failures come back as `error` = the SQL code (e.g. 'not_available'). */
export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  const mode = dbMode();
  if (mode === 'none') return { data: null, error: 'not_connected' };

  if (mode === 'supabase') {
    const { data, error } = await createServiceClient().rpc(fn, args);
    return error ? { data: null, error: error.message } : { data: data as T, error: null };
  }

  const names = Object.keys(args);
  if (!NAME.test(fn) || names.some((n) => !NAME.test(n))) return { data: null, error: 'bad_rpc_name' };
  const sql = `select to_jsonb(public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})) as r`;
  try {
    const db = await localDb();
    // Objects/arrays go to jsonb parameters as JSON text (Supabase does this itself); a text[] parameter gets the array.
    const arrays = await arrayArgs(db, fn);
    const values = names.map((n) => {
      const v = args[n];
      if (Array.isArray(v) && arrays.has(n)) return v;
      return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    });
    const { rows } = await db.query(sql, values);
    return { data: (rows[0]?.r ?? null) as T, error: null };
  } catch (e) {
    return { data: null, error: e instanceof Error ? e.message : String(e) };
  }
}

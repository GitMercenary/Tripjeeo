// Real Postgres (PGlite, WASM) running the real migrations. No Docker, no network.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const migDir = join(root, 'supabase', 'migrations');

export const ID = {
  riverbend: '11111111-1111-4111-8111-000000000001',
  kali: '11111111-1111-4111-8111-000000000002',
  teak: '11111111-1111-4111-8111-000000000003',
  riverView: '22222222-2222-4222-8222-000000000011', // 8 rooms
  family: '22222222-2222-4222-8222-000000000012', // 4 rooms
  tent: '22222222-2222-4222-8222-000000000013', // 6 rooms
  jungleTent: '22222222-2222-4222-8222-000000000021',
  poolVilla: '22222222-2222-4222-8222-000000000031',
  owner: 'aaaaaaaa-0000-4000-8000-000000000001',
  staff: 'aaaaaaaa-0000-4000-8000-000000000002',
  recRiverbend: 'aaaaaaaa-0000-4000-8000-000000000003',
  recRiverbend2: 'aaaaaaaa-0000-4000-8000-000000000005',
  recKali: 'aaaaaaaa-0000-4000-8000-000000000004',
};

/** Fresh database: Supabase stub → migrations → seed → test logins. */
export async function freshDb({ seed = true } = {}) {
  const db = new PGlite();
  await db.exec(readFileSync(join(root, 'tests', 'db', 'supabase-stub.sql'), 'utf8'));
  for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
    try {
      await db.exec(readFileSync(join(migDir, f), 'utf8'));
    } catch (e) {
      throw new Error(`migration ${f} failed: ${e.message}`);
    }
  }
  if (seed) {
    await db.exec(readFileSync(join(root, 'supabase', 'seed.sql'), 'utf8'));
    await db.exec(`
      insert into auth.users (id, phone) values
        ('${ID.owner}', '+919000000001'), ('${ID.staff}', '+919000000002'),
        ('${ID.recRiverbend}', '+919000000003'), ('${ID.recKali}', '+919000000004'),
        ('${ID.recRiverbend2}', '+919000000005');
      insert into public.profiles (id, role, hotel_id, full_name) values
        ('${ID.owner}', 'owner', null, 'Sadik'),
        ('${ID.staff}', 'staff', null, 'Team member'),
        ('${ID.recRiverbend}', 'reception', '${ID.riverbend}', 'Ramesh'),
        ('${ID.recRiverbend2}', 'reception', '${ID.riverbend}', 'Night desk'),
        ('${ID.recKali}', 'reception', '${ID.kali}', 'Shabbir');
    `);
  }
  return db;
}

/** Run fn as a logged-in Supabase user (role authenticated + JWT sub), inside a transaction. */
export async function asUser(db, uid, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
    await tx.exec('set local role authenticated');
    return fn(tx);
  });
}

/** Run fn as the server (service_role, no user). */
export async function asServer(db, fn) {
  return db.transaction(async (tx) => {
    await tx.exec('set local role service_role');
    return fn(tx);
  });
}

/** Expect a promise to fail with a message containing `code`. */
export async function rejects(promise, code) {
  try {
    await promise;
  } catch (e) {
    if (!String(e.message).includes(code)) throw new Error(`expected "${code}", got "${e.message}"`);
    return e;
  }
  throw new Error(`expected error "${code}", but it succeeded`);
}

export const one = async (q, sql, params) => (await q.query(sql, params)).rows[0];
/** Free rooms of a room type for every night from a to b. */
export const free = async (db, rt, a, b) => (await one(db, 'select public.available_rooms($1, $2, $3) as n', [rt, a, b])).n;
export const rows = async (q, sql, params) => (await q.query(sql, params)).rows;

/** A date N days from today (IST-ish), as YYYY-MM-DD. */
export function day(n) {
  const d = new Date(Date.now() + 5.5 * 3600e3);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

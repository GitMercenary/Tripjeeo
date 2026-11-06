import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, rejects, day } from './helpers.mjs';

const free = async (db, rt, from, to) =>
  (await one(db, 'select public.available_rooms($1, $2, $3) as n', [rt, from, to])).n;

test('seed: free = room_count − booked − blocked, per night', async () => {
  const db = await freshDb();
  // River-view: 8 rooms. 12 Dec: Priya (1 booked) + Kiran walk-in (1 blocked) → 6. 13 Dec: Priya only → 7.
  const n = await rows(db, 'select night::text, booked, blocked, free from public.room_availability($1, $2, $3)',
    [ID.riverView, '2026-12-11', '2026-12-15']);
  assert.deepEqual(n.map((r) => [r.night, r.booked, r.blocked, r.free]), [
    ['2026-12-11', 0, 0, 8], ['2026-12-12', 1, 1, 6], ['2026-12-13', 1, 0, 7], ['2026-12-14', 0, 0, 8],
  ]);
  assert.equal(await free(db, ID.riverView, '2026-12-12', '2026-12-14'), 6, 'range = minimum night');
  assert.equal(await free(db, ID.tent, '2026-12-12', '2026-12-13'), 4, 'Arjun took 2 of 6 tents');
});

test('status rules: cancel_requested still occupies; cancelled and no_show free the room', async () => {
  const db = await freshDb();
  const priya = '44444444-4444-4444-8444-000000000001';
  const at = () => free(db, ID.riverView, '2026-12-13', '2026-12-14');
  assert.equal(await at(), 7);
  await db.query(`update bookings set status = 'cancel_requested', cancel_request_reason = 'trip postponed' where id = $1`, [priya]);
  assert.equal(await at(), 7, 'cancel_requested still holds the room until Sadik decides');
  await db.query(`select set_config('app.reason', 'test', false)`);
  await db.query(`update bookings set status = 'cancelled' where id = $1`, [priya]);
  assert.equal(await at(), 8);
  await db.query(`update bookings set status = 'no_show' where id = $1`, [priya]);
  assert.equal(await at(), 8, 'no_show frees the room');
  await db.query(`select set_config('app.reason', '', false)`);
});

test('closures: one room type, or the whole hotel; inactive room type = 0', async () => {
  const db = await freshDb();
  await db.query(`select public.close_dates(gen_random_uuid(), $1, $2, '2026-12-20', '2026-12-22', 'pool repair')`,
    [ID.riverbend, ID.family]);
  assert.equal(await free(db, ID.family, '2026-12-21', '2026-12-22'), 0);
  assert.equal(await free(db, ID.riverView, '2026-12-21', '2026-12-22'), 8, 'other types unaffected');
  assert.equal(await free(db, ID.family, '2026-12-22', '2026-12-23'), 4, 'to_date is exclusive');

  await db.query(`select public.close_dates(gen_random_uuid(), $1, null, '2026-12-25', '2026-12-26', 'hotel full')`, [ID.riverbend]);
  for (const rt of [ID.riverView, ID.family, ID.tent]) assert.equal(await free(db, rt, '2026-12-25', '2026-12-26'), 0);

  await db.query(`update room_types set is_active = false where id = $1`, [ID.tent]);
  assert.equal(await free(db, ID.tent, '2027-01-10', '2027-01-11'), 0);

  await rejects(db.query(`select public.close_dates(gen_random_uuid(), $1, null, '2026-12-25', '2026-12-26', '  ')`, [ID.riverbend]), 'reason_required');
});

test('pricing: weekday, weekend (Fri+Sat nights), season override', async () => {
  const db = await freshDb();
  const p = await rows(db, 'select night::text, price_paise from public.nightly_prices($1, $2, $3)',
    [ID.riverView, '2026-12-17', '2026-12-21']);
  assert.deepEqual(p.map((r) => [r.night, r.price_paise]), [
    ['2026-12-17', 420000], // Thu
    ['2026-12-18', 520000], // Fri
    ['2026-12-19', 520000], // Sat
    ['2026-12-20', 600000], // Sun, peak override
  ]);
  assert.equal((await one(db, 'select public.quote_paise($1, $2, $3, 2) as t', [ID.riverView, '2026-12-17', '2026-12-19'])).t,
    (420000 + 520000) * 2);
});

test('bad input is rejected', async () => {
  const db = await freshDb();
  await rejects(db.query('select public.available_rooms($1, $2, $2)', [ID.riverView, day(5)]), 'invalid_dates');
  await rejects(db.query('select public.available_rooms($1, $2, $3)', [ID.riverView, day(5), day(40)]), 'stay_too_long');
});

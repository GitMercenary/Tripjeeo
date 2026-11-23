import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, day } from './helpers.mjs';

// Made-up data only. Riverbend "River-view cottage" (ID.riverView) has 8 rooms in the seed.
const catalog = async (db) => {
  const h = await one(db, `select slug, name from public.hotels where id = $1`, [ID.riverbend]);
  const r = await one(db, `select name, room_count from public.room_types where id = $1`, [ID.riverView]);
  return { slug: h.slug, hotelName: h.name, room: r.name, count: r.room_count };
};
// The catalog part of a sync: just Riverbend with its River-view cottage, unchanged.
const hotels = (c) => [{ slug: c.slug, name: c.hotelName, status: 'live' }];
const rooms = (c) => [{ hotel_slug: c.slug, name: c.room, room_count: c.count, weekday_price_paise: 420000 }];

const sync = (db, c, taken, replace = [c.slug], sheets = []) => asServer(db, (tx) => one(tx,
  `select public.sync_all($1::jsonb, $2::jsonb, $3::jsonb, $4::text[], $5::jsonb, 'demo-csv', null) as r`,
  [JSON.stringify(hotels(c)), JSON.stringify(rooms(c)), JSON.stringify(taken), replace, JSON.stringify(sheets)])).then((x) => x.r);
const free = (db, from, to) => asServer(db, (tx) => one(tx, 'select public.available_rooms($1, $2, $3) as n', [ID.riverView, from, to])).then((x) => x.n);
const pending = (db, rooms) => asServer(db, (tx) => one(tx,
  `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
  [ID.riverbend, day(30), day(31), JSON.stringify([{ room_type_id: ID.riverView, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111177' }), 2]));

test('rooms taken in the hotel sheet are not sold online', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  assert.equal(await free(db, day(30), day(31)), c.count);
  const r = await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(30), rooms: 3 }]);
  assert.equal(r.ok, true);
  assert.equal(r.taken, 1);
  assert.deepEqual(r.overbooked, []);
  assert.equal(await free(db, day(30), day(31)), c.count - 3, 'the 3 sheet rooms are gone');
  assert.equal(await free(db, day(31), day(32)), c.count, 'the next night is untouched');
  assert.equal(await free(db, day(29), day(31)), c.count - 3, 'a stay is limited by its fullest night');
});

test('each sync replaces the counts: a cleared box frees the room again', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(30), rooms: 3 }]);
  await sync(db, c, []);
  assert.equal(await free(db, day(30), day(31)), c.count);
});

test('a hotel left out of the replace list keeps its last counts (its sheet could not be read)', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(30), rooms: 2 }]);
  await sync(db, c, [], []);
  assert.equal(await free(db, day(30), day(31)), c.count - 2);
});

test('past nights are not stored and the sheet link is saved', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(-2), rooms: 1 }], [c.slug],
    [{ hotel_slug: c.slug, availability_sheet: 'TEST_SHEET_ID_0000000000000' }]);
  assert.equal((await one(db, 'select count(*)::int as n from public.sheet_taken')).n, 0);
  assert.equal((await one(db, 'select availability_sheet from public.hotels where id = $1', [ID.riverbend])).availability_sheet, 'TEST_SHEET_ID_0000000000000');
});

test('sheet + online bookings above the room count are reported as overbooked', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  const b = await pending(db, 2);
  await db.query(`update public.bookings set status = 'confirmed' where id = $1`, [b.id]);
  const r = await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(30), rooms: c.count - 1 }]);
  assert.equal(r.overbooked.length, 1);
  assert.equal(r.overbooked[0].sheet, c.count - 1);
  assert.equal(r.overbooked[0].online, 2);
  assert.match(r.message, /^Overbooked: .*taken in the sheet \+ 2 online/);
  const run = await one(db, 'select message from public.sync_runs order by at desc, id desc limit 1');
  assert.equal(run.message, r.message, 'the admin sees it');
  assert.equal(await free(db, day(30), day(31)), 0, 'never below 0');
});

test('a count for an unknown room fails the whole sync and changes nothing', async () => {
  const db = await freshDb();
  const c = await catalog(db);
  await sync(db, c, [{ hotel_slug: c.slug, room: c.room, night: day(30), rooms: 1 }]);
  await assert.rejects(sync(db, c, [{ hotel_slug: c.slug, room: 'No such room', night: day(30), rooms: 5 }]), /sheet_unknown_room/);
  assert.equal(await free(db, day(30), day(31)), c.count - 1, 'the last good counts stay');
});

test('guests cannot read the sheet counts or call sync_all', async () => {
  const db = await freshDb();
  await assert.rejects(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select * from public.sheet_taken'); }), /permission denied/);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    await tx.query(`select public.sync_all('[]', '[]', '[]', '{}', '[]')`);
  }), /permission denied/);
});

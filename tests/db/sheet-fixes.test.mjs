import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, asServer, asUser, day } from './helpers.mjs';

// Made-up data only. Fixes from the sheet test (migrations 0026 and 0027).
const SHEET = 'TEST_SHEET_ID_0000000000000';
const cat = async (db) => {
  const h = await one(db, 'select slug, name from public.hotels where id = $1', [ID.riverbend]);
  const r = await one(db, 'select name, room_count from public.room_types where id = $1', [ID.riverView]);
  return { slug: h.slug, hotel: h.name, room: r.name, count: r.count ?? r.room_count };
};
const hot = (c) => [{ slug: c.slug, name: c.hotel, status: 'live' }];
const rm = (c, name = c.room) => [{ hotel_slug: c.slug, name, room_count: c.count, weekday_price_paise: 420000 }];
const sync = (db, h, r, keep = null) => asServer(db, (tx) => one(tx,
  `select public.sync_all($1::jsonb, $2::jsonb, '[]'::jsonb, '{}'::text[], '[]'::jsonb, 'demo-csv', null, $3::jsonb) as r`,
  [JSON.stringify(h), JSON.stringify(r), keep && JSON.stringify(keep)])).then((x) => x.r);
const removal = (db, h, r, keep = null) => asServer(db, (tx) => one(tx,
  'select public.sync_removal_conflicts($1::jsonb, $2::jsonb, $3::jsonb) as r', [JSON.stringify(h), JSON.stringify(r), keep && JSON.stringify(keep)])).then((x) => x.r);
const active = (db) => one(db, 'select is_active from public.room_types where id = $1', [ID.riverView]).then((x) => x.is_active);
const book = (db) => asServer(db, (tx) => one(tx, 'select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)',
  [ID.riverbend, day(30), day(32), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111166' }), 2]));

test('a room whose sheet row is broken stays on (kept), a room missing from the sheet is switched off', async () => {
  const db = await freshDb();
  const c = await cat(db);
  await sync(db, hot(c), [], { hotels: [], rooms: [{ hotel_slug: c.slug, name: c.room }] });
  assert.equal(await active(db), true);
  const r = await sync(db, hot(c), rm(c, 'Another room'));
  assert.equal(await active(db), false);
  assert.match(r.message, /Switched off/);
});

test('a renamed spelling updates the same room, no second room type', async () => {
  const db = await freshDb();
  const c = await cat(db);
  const before = (await rows(db, 'select id from public.room_types where hotel_id = $1', [ID.riverbend])).length;
  await sync(db, hot(c), rm(c, c.room.toUpperCase()));
  const after = await rows(db, 'select id, name from public.room_types where hotel_id = $1', [ID.riverbend]);
  assert.equal(after.length, before);
  assert.equal(after.find((x) => x.id === ID.riverView).name, c.room.toUpperCase());
});

test('a room with bookings cannot vanish from the sheet', async () => {
  const db = await freshDb();
  const c = await cat(db);
  const b = await book(db);
  await db.query(`update public.bookings set razorpay_order_id = 'order_x' where id = $1`, [b.id]);
  await asServer(db, (tx) => tx.query(`select public.confirm_booking_payment('order_x', 'pay_x', $1)`, [b.total_paise]));
  const gone = (await removal(db, hot(c), rm(c, 'Another room'))).filter((g) => g.room === c.room);
  assert.equal(gone.length, 1);
  assert.ok(gone[0].bookings >= 1);
  assert.equal((await removal(db, hot(c), rm(c))).filter((g) => g.room === c.room).length, 0);
  assert.equal((await removal(db, hot(c), rm(c, c.room.toLowerCase()))).filter((g) => g.room === c.room).length, 0, 'same room, other spelling');
});

test('sheet jobs: one hotel sheet at a time, and a late report from a lost claim is ignored', async () => {
  const db = await freshDb();
  await db.query('update public.hotels set availability_sheet = $1 where id = $2', [SHEET, ID.riverbend]);
  for (const order of ['o1', 'o2']) {
    const b = await book(db);
    await db.query('update public.bookings set razorpay_order_id = $1 where id = $2', [order, b.id]);
    await asServer(db, (tx) => tx.query('select public.confirm_booking_payment($1, $2, $3)', [order, `pay_${order}`, b.total_paise]));
  }
  const first = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim(20) j')).then((x) => x.j);
  assert.equal(first.length, 1, 'only one job of the same sheet is handed out');
  const second = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim(20) j')).then((x) => x.j);
  assert.equal(second.length, 0, 'the sheet is busy');
  // a report with another claim time does nothing
  await asServer(db, (tx) => tx.query(`select public.sheet_job_done($1, true, null, now() - interval '1 hour')`, [first[0].id]));
  assert.equal((await one(db, 'select status from public.sheet_writes where id = $1', [first[0].id])).status, 'working');
  await asServer(db, (tx) => tx.query('select public.sheet_job_done($1, true, null, $2)', [first[0].id, first[0].claimed]));
  assert.equal((await one(db, 'select status from public.sheet_writes where id = $1', [first[0].id])).status, 'done');
  const third = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim(20) j')).then((x) => x.j);
  assert.equal(third.length, 1, 'the next job goes after the first is done');
});

test('a cancel for a booking never tried in the sheet queues nothing; "try again" resets stopped jobs', async () => {
  const db = await freshDb();
  await db.query('update public.hotels set availability_sheet = $1 where id = $2', [SHEET, ID.riverbend]);
  const b = await book(db);
  await db.query(`update public.bookings set razorpay_order_id = 'o9' where id = $1`, [b.id]);
  await asServer(db, (tx) => tx.query(`select public.confirm_booking_payment('o9', 'pay_o9', $1)`, [b.total_paise]));
  await asUser(db, ID.owner, (tx) => tx.query(`select public.cancel_booking($1, 'full', 'Test: plans changed')`, [b.id]));
  const jobs = await rows(db, 'select kind, status from public.sheet_writes');
  assert.deepEqual(jobs, [{ kind: 'book', status: 'skipped' }]);
  await db.query(`insert into public.sheet_writes (booking_id, kind, status, tries) values ($1, 'cancel', 'failed', 20)`, [b.id]);
  const n = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_reset() n')).then((x) => x.n);
  assert.equal(n, 1);
});

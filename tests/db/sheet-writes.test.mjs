import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, asServer, asUser, day } from './helpers.mjs';

// Made-up data only. The to-do list that writes online bookings into the hotel's own sheet.
const SHEET = 'TEST_SHEET_ID_0000000000000';
const withSheet = (db) => db.query('update public.hotels set availability_sheet = $1 where id = $2', [SHEET, ID.riverbend]);

async function paid(db, order) {
  const b = await asServer(db, (tx) => one(tx, `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [ID.riverbend, day(30), day(32), JSON.stringify([{ room_type_id: ID.riverView, rooms: 2 }]),
     JSON.stringify({ full_name: 'Test Guest', phone: '+919811111188' }), 3]));
  await db.query('update public.bookings set razorpay_order_id = $1 where id = $2', [order, b.id]);
  const r = await asServer(db, (tx) => one(tx, 'select public.confirm_booking_payment($1, $2, $3) r', [order, `pay_${order}`, b.total_paise]));
  assert.equal(r.r, 'confirmed');
  return b;
}
const jobs = (db) => rows(db, 'select kind, status, tries, last_error from public.sheet_writes order by created_at, kind');
const claim = (db, n = 20) => asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim($1) j', [n])).then((x) => x.j);
const done = (db, id, ok, err = null) => asServer(db, (tx) => tx.query('select public.sheet_job_done($1, $2, $3)', [id, ok, err]));
const cancel = (db, id) => asUser(db, ID.owner, (tx) => tx.query(`select public.cancel_booking($1, 'full', 'Test: plans changed')`, [id]));

test('a paid booking of a hotel with a sheet goes on the to-do list once, with what the sheet needs', async () => {
  const db = await freshDb();
  await withSheet(db);
  const b = await paid(db, 'order_sw1');
  assert.deepEqual(await jobs(db), [{ kind: 'book', status: 'pending', tries: 0, last_error: null }]);
  const [j] = await claim(db);
  assert.equal(j.kind, 'book');
  assert.equal(j.sheet, SHEET);
  assert.equal(j.code, b.code);
  assert.equal(j.check_in, day(30));
  assert.equal(j.guests, 3);
  assert.equal(j.guest_name, 'Test Guest');
  assert.equal(j.rooms.length, 1);
  assert.equal(j.rooms[0].rooms, 2);
  assert.ok(j.hotel_rooms.length >= 1, 'all the hotel room names, for reading the sheet rows');
  assert.deepEqual(await claim(db), [], 'a to-do being worked on is not handed out twice');
  await done(db, j.id, true);
  assert.equal((await jobs(db))[0].status, 'done');
  assert.deepEqual(await claim(db), []);
});

test('no sheet link = nothing to write', async () => {
  const db = await freshDb();
  await paid(db, 'order_sw2');
  assert.deepEqual(await jobs(db), []);
});

test('a failed write keeps its reason, shows in the admin list, and is tried again', async () => {
  const db = await freshDb();
  await withSheet(db);
  const b = await paid(db, 'order_sw3');
  const [j] = await claim(db);
  await done(db, j.id, false, 'the sheet is not shared with robot@test');
  const p = await asServer(db, (tx) => one(tx, 'select public.sheet_write_problems(20) p')).then((x) => x.p);
  assert.equal(p.length, 1);
  assert.equal(p[0].code, b.code);
  assert.match(p[0].error, /not shared/);
  const [again] = await claim(db);
  assert.equal(again.id, j.id);
  assert.equal(again.tries, 2);
});

test('a to-do left half done by a stopped server is picked up again after 5 minutes', async () => {
  const db = await freshDb();
  await withSheet(db);
  await paid(db, 'order_sw4');
  await claim(db);
  await db.query(`update public.sheet_writes set claimed_at = now() - interval '6 minutes'`);
  assert.equal((await claim(db)).length, 1);
});

test('cancelling: a booking never tried is skipped and nothing is queued; one that was tried gets a cancel to-do', async () => {
  const db = await freshDb();
  await withSheet(db);
  const b = await paid(db, 'order_sw5');
  await cancel(db, b.id);
  assert.deepEqual((await jobs(db)).map((x) => `${x.kind}:${x.status}`), ['book:skipped']);
  const b2 = await paid(db, 'order_sw5b');
  const [first] = await claim(db);
  await done(db, first.id, false, 'Google down');
  await cancel(db, b2.id);
  assert.deepEqual((await jobs(db)).map((x) => `${x.kind}:${x.status}`).sort(), ['book:skipped', 'book:skipped', 'cancel:pending']);
  const [j] = await claim(db);
  assert.equal(j.kind, 'cancel');
  assert.equal(j.reason, 'Test: plans changed');
  assert.equal(j.refund_paise, b2.total_paise);
  assert.ok(j.cancelled_on);
});

test('a cancel waits while its booking is still being written', async () => {
  const db = await freshDb();
  await withSheet(db);
  const b = await paid(db, 'order_sw6');
  const [book] = await claim(db);
  await cancel(db, b.id);
  assert.deepEqual(await claim(db), [], 'cancel not handed out while the booking write is running');
  await done(db, book.id, true);
  const [c] = await claim(db);
  assert.equal(c.kind, 'cancel');
});

test('only the server can use the to-do list', async () => {
  const db = await freshDb();
  for (const who of [ID.recRiverbend, ID.owner]) {
    await assert.rejects(asUser(db, who, (tx) => tx.query('select public.sheet_jobs_claim(5)')), /permission denied/);
  }
});

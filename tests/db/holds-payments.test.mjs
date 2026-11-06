import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, rejects, asServer, day } from './helpers.mjs';

const ONE_ROOM = '22222222-2222-4222-8222-0000000000ff';
async function dbWithOneRoom() {
  const db = await freshDb();
  await db.query(`insert into room_types (id, hotel_id, name, room_count, max_guests, weekday_price_paise, weekend_price_paise)
                  values ($1, $2, 'Honeymoon hut', 1, 2, 300000, 300000)`, [ONE_ROOM, ID.riverbend]);
  return db;
}
const free = async (db, rt, a, b) => (await one(db, 'select public.available_rooms($1,$2,$3) n', [rt, a, b])).n;

test('last-room race: two holds for 1 free room → second fails', async () => {
  const db = await dbWithOneRoom();
  const a = await one(db, 'select * from public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(10), day(12)]);
  assert.equal(a.status, 'active');
  await rejects(db.query('select public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(11), day(13)]), 'not_available');
  // non-overlapping nights are fine
  await one(db, 'select * from public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(12), day(14)]);
});

test('hold and walk-in share one counter: held last room cannot be blocked at the desk', async () => {
  const db = await dbWithOneRoom();
  await db.query('select public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(3), day(4)]);
  await rejects(db.query('select public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ONE_ROOM, day(3), day(4)]), 'not_available');
});

test('hold expiry: after 10 min the room is free again without any cron', async () => {
  const db = await dbWithOneRoom();
  const h = await one(db, 'select * from public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(10), day(11)]);
  const mins = (new Date(h.expires_at) - new Date(h.created_at)) / 60000;
  assert.ok(Math.abs(mins - 10) < 0.01, `hold lasts 10 min (got ${mins})`);
  assert.equal(await free(db, ONE_ROOM, day(10), day(11)), 0);
  await db.query(`update holds set expires_at = now() - interval '1 second' where id = $1`, [h.id]);
  assert.equal(await free(db, ONE_ROOM, day(10), day(11)), 1);
  await one(db, 'select * from public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(10), day(11)]);
  assert.equal((await one(db, 'select public.expire_holds() n')).n, 1);
});

test('holds cannot be made for past dates or zero rooms', async () => {
  const db = await dbWithOneRoom();
  await rejects(db.query('select public.create_hold($1, $2, $3, 1)', [ONE_ROOM, day(-2), day(-1)]), 'past_dates');
  await rejects(db.query('select public.create_hold($1, $2, $3, 0)', [ONE_ROOM, day(2), day(3)]), 'invalid_rooms');
});

async function checkout(db, { rt = ONE_ROOM, rooms = 1, from = day(20), to = day(22), hotel = ID.riverbend, adults = 2 } = {}) {
  return asServer(db, (tx) => one(tx, `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [hotel, from, to, JSON.stringify([{ room_type_id: rt, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111111' }), adults]));
}

test('checkout → webhook confirm, idempotent', async () => {
  const db = await dbWithOneRoom();
  const b = await checkout(db);
  assert.equal(b.status, 'pending_payment');
  assert.equal(b.total_paise, 600000, '2 nights × ₹3,000, priced on the server');
  assert.match(b.code, /^BK-\d{4}-\d{4}$/);
  assert.equal(await free(db, ONE_ROOM, day(20), day(22)), 0, 'held while paying');

  await db.query(`update bookings set razorpay_order_id = 'order_1' where id = $1`, [b.id]);
  const confirm = () => asServer(db, (tx) => one(tx, `select public.confirm_booking_payment('order_1', 'pay_1', 600000) r`));
  assert.equal((await confirm()).r, 'confirmed');
  assert.equal((await confirm()).r, 'already_processed', 'Razorpay retries are harmless');

  const after = await one(db, 'select status, paid_paise from bookings where id = $1', [b.id]);
  assert.deepEqual(after, { status: 'confirmed', paid_paise: 600000 });
  assert.equal((await one(db, `select status from holds where booking_id = $1`, [b.id])).status, 'converted');
  assert.equal(await free(db, ONE_ROOM, day(20), day(22)), 0, 'now counted as booked, not twice');
  const log = await rows(db, `select action, actor_label from audit_log where entity = 'bookings' and entity_id = $1 order by id`, [b.id]);
  assert.ok(log.some((l) => l.action === 'booking.confirm' && l.actor_label === 'system:razorpay'));
});

test('webhook: wrong amount is not confirmed', async () => {
  const db = await dbWithOneRoom();
  const b = await checkout(db);
  await db.query(`update bookings set razorpay_order_id = 'order_2' where id = $1`, [b.id]);
  assert.equal((await one(db, `select public.confirm_booking_payment('order_2', 'pay_2', 100) r`)).r, 'amount_mismatch');
  assert.equal((await one(db, 'select status from bookings where id = $1', [b.id])).status, 'pending_payment');
  assert.equal((await one(db, `select public.confirm_booking_payment('nope', 'pay_x', 100) r`)).r, 'not_found');
});

test('webhook after hold expired: confirms if still free, flags paid_no_room if someone else took it', async () => {
  const db = await dbWithOneRoom();
  const a = await checkout(db);
  await db.query(`update bookings set razorpay_order_id = 'order_a' where id = $1`, [a.id]);
  await db.query(`update holds set expires_at = now() - interval '1 minute' where booking_id = $1`, [a.id]);
  assert.equal((await one(db, `select public.confirm_booking_payment('order_a', 'pay_a', 600000) r`)).r, 'confirmed', 'room still free');

  const db2 = await dbWithOneRoom();
  const late = await checkout(db2);
  await db2.query(`update bookings set razorpay_order_id = 'order_late' where id = $1`, [late.id]);
  await db2.query(`update holds set expires_at = now() - interval '1 minute' where booking_id = $1`, [late.id]);
  await db2.query('select public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ONE_ROOM, day(20), day(21)]);
  assert.equal((await one(db2, `select public.confirm_booking_payment('order_late', 'pay_l', 600000) r`)).r, 'paid_no_room');
  const b = await one(db2, 'select status, needs_attention from bookings where id = $1', [late.id]);
  assert.deepEqual(b, { status: 'pending_payment', needs_attention: 'paid_no_room' }, 'Sadik decides; never double-booked');
});

test('checkout rules: hotel must be live, guest count within capacity, room type must belong to hotel', async () => {
  const db = await freshDb();
  await rejects(checkout(db, { hotel: ID.teak, rt: ID.poolVilla }), 'hotel_not_live');
  await rejects(checkout(db, { rt: ID.tent, rooms: 1, adults: 3 }), 'too_many_guests');
  await rejects(checkout(db, { rt: ID.jungleTent }), 'invalid_room_type');
  await rejects(checkout(db, { rt: ID.tent, rooms: 7 }), 'not_available');
  assert.equal((await one(db, 'select count(*)::int n from bookings')).n, 3, 'failed checkouts leave nothing behind');
});

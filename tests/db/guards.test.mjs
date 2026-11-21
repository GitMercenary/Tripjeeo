import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, day } from './helpers.mjs';

const PHONE = '+919811111199';
const pending = (db, rooms = 1) => asServer(db, (tx) => one(tx,
  `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
  [ID.riverbend, day(30), day(32), JSON.stringify([{ room_type_id: ID.riverView, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE }), 2]));
const livePending = async (db) => (await one(db, 'select public.live_pending_for_phone($1) as n', [PHONE])).n;

test('live_pending_for_phone counts unpaid bookings that still hold rooms', async () => {
  const db = await freshDb();
  assert.equal(await livePending(db), 0);
  await pending(db);
  await pending(db);
  assert.equal(await livePending(db), 2);
  await db.query(`update public.holds set expires_at = now() - interval '1 minute'`);
  assert.equal(await livePending(db), 0, 'expired holds no longer count');
});

test('sync_room_conflicts flags a sheet room count below rooms already booked or held', async () => {
  const db = await freshDb();
  const rt = await one(db, `select h.slug, r.name, r.room_count from public.room_types r join public.hotels h on h.id = r.hotel_id where r.id = $1`, [ID.riverView]);
  await pending(db, 3); // 3 rooms held on day(30)
  const check = async (n) => (await one(db, 'select public.sync_room_conflicts($1::jsonb) as c',
    [JSON.stringify([{ hotel_slug: rt.slug, name: rt.name, room_count: n }])])).c;
  assert.deepEqual(await check(rt.room_count), [], 'unchanged count is fine');
  assert.deepEqual(await check(3), [], 'equal to the peak is fine');
  const c = await check(2);
  assert.equal(c.length, 1);
  assert.equal(c[0].room, rt.name);
  assert.equal(c[0].booked, 3);
  assert.equal(c[0].sheet, 2);
});

const pay = (db, order, payment, amount) =>
  asServer(db, (tx) => one(tx, 'select public.confirm_booking_payment($1, $2, $3) r', [order, payment, amount])).then((x) => x.r);

test('a second, different payment on a paid booking is flagged, and retries never add money twice', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await db.query(`update bookings set razorpay_order_id = 'order_dup' where id = $1`, [b.id]);
  assert.equal(await pay(db, 'order_dup', 'pay_a', b.total_paise), 'confirmed');
  assert.equal(await pay(db, 'order_dup', 'pay_a', b.total_paise), 'already_processed');
  assert.equal(await pay(db, 'order_dup', 'pay_b', b.total_paise), 'duplicate_payment', 'guest charged twice → owner told');
  assert.equal(await pay(db, 'order_dup', 'pay_b', b.total_paise), 'duplicate_payment', 'retry of the 2nd payment changes nothing');
  const after = await one(db, 'select status, paid_paise, needs_attention from bookings where id = $1', [b.id]);
  assert.deepEqual(after, { status: 'confirmed', paid_paise: b.total_paise * 2, needs_attention: 'duplicate_payment' });
});

test('payment after cancel: counted once even when Razorpay retries', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await db.query(`update bookings set razorpay_order_id = 'order_late' where id = $1`, [b.id]);
  await db.query(`select set_config('app.reason', 'test', false)`);
  await db.query(`update bookings set status = 'cancelled' where id = $1`, [b.id]);
  await db.query(`select set_config('app.reason', '', false)`);
  assert.equal(await pay(db, 'order_late', 'pay_x', b.total_paise), 'paid_after_cancel');
  assert.equal(await pay(db, 'order_late', 'pay_x', b.total_paise), 'paid_after_cancel');
  assert.equal(await pay(db, 'order_late', 'pay_x', b.total_paise), 'paid_after_cancel');
  assert.equal((await one(db, 'select paid_paise from bookings where id = $1', [b.id])).paid_paise, b.total_paise, 'not tripled');
});

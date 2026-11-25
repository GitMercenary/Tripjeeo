import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, asUser, day } from './helpers.mjs';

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
  assert.equal(await pay(db, 'order_dup', 'pay_b', b.total_paise), 'already_processed', 'retry of the 2nd payment changes nothing (owner told once)');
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
  assert.equal(await pay(db, 'order_late', 'pay_x', b.total_paise), 'already_processed');
  assert.equal(await pay(db, 'order_late', 'pay_x', b.total_paise), 'already_processed');
  assert.equal((await one(db, 'select paid_paise from bookings where id = $1', [b.id])).paid_paise, b.total_paise, 'not tripled');
});

test('reception and owner can read bookings but never the guest link token', async () => {
  const { asUser, rejects } = await import('./helpers.mjs');
  const db = await freshDb();
  for (const uid of [ID.recRiverbend, ID.owner]) {
    const r = await asUser(db, uid, (tx) => tx.query('select code, status from public.bookings limit 1'));
    assert.ok(r.rows.length >= 0);
    await rejects(asUser(db, uid, (tx) => tx.query('select access_token from public.bookings limit 1')), 'permission denied');
  }
});

test('checkout_attempt: shared per-visitor limit', async () => {
  const db = await freshDb();
  const go = async (ip) => (await one(db, 'select public.checkout_attempt($1, 3, 600) as ok', [ip])).ok;
  assert.deepEqual([await go('1.1.1.1'), await go('1.1.1.1'), await go('1.1.1.1'), await go('1.1.1.1')], [true, true, true, false]);
  assert.equal(await go('2.2.2.2'), true, 'another visitor is not affected');
  await db.query(`update public.checkout_attempts set at = now() - interval '11 minutes'`);
  assert.equal(await go('1.1.1.1'), true, 'old attempts stop counting');
});

test('car/bike requests: missing or non-number values get a precise refusal', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await db.query(`update bookings set razorpay_order_id = 'order_req' where id = $1`, [b.id]);
  await pay(db, 'order_req', 'pay_req', b.total_paise);
  const ask = async (kind, details) => (await one(db, 'select public.guest_add_request($1, $2, $3, $4::jsonb) as r',
    [b.code, b.access_token, kind, JSON.stringify(details)])).r;
  assert.equal(await ask('car', { seats: null, from: 'Hubli' }), 'bad_seats');
  assert.equal(await ask('car', { seats: 'x', from: 'Hubli' }), 'bad_seats');
  assert.equal(await ask('car', { seats: 6, from: 'Hubli' }), 'bad_seats');
  assert.equal(await ask('car', { seats: 5, from: ' ' }), 'bad_from');
  assert.equal(await ask('car', { seats: 5, from: 'x'.repeat(81) }), 'too_long');
  assert.equal(await ask('bike', { bikes: null, days: 2 }), 'bad_bikes');
  assert.equal(await ask('bike', { bikes: 2, days: 'x' }), 'bad_days');
  assert.equal(await ask('bike', { bikes: 2, days: 2, pickup: 'y'.repeat(61) }), 'too_long');
  assert.equal(await ask('car', { seats: 7, from: 'Hubli' }), 'ok');
  assert.equal(await ask('bike', { bikes: 2, days: 2 }), 'ok');
});

const KEY = '11111111-1111-4111-8111-111111111111';
const site = (db, { name = 'Test Guest', rooms = 1, adults = 2, phone = PHONE, ip = '203.0.113.5', maxRooms = 10, key = KEY } = {}) => asServer(db, (tx) => one(tx,
  `select * from public.website_checkout($1, $2, $3, $4::jsonb, $5::jsonb, $6, 0, null, null, 2, $7, $8, $9)`,
  [ID.riverbend, day(40), day(41), JSON.stringify([{ room_type_id: ID.riverView, rooms }]), JSON.stringify({ full_name: name, phone }), adults, ip, maxRooms, key]));

test('website_checkout: one visitor cannot hold more rooms than the cap, even with made-up phone numbers', async () => {
  const db = await freshDb();
  // River View has 8 rooms, so unpaid holds may take 4 in all (0020); the per-visitor cap here is 3.
  await site(db, { rooms: 2, phone: '+919800000001', maxRooms: 3 });
  await site(db, { rooms: 1, phone: '+919800000002', maxRooms: 3 });
  await assert.rejects(site(db, { rooms: 1, phone: '+919800000003', maxRooms: 3 }), /too_many_rooms_held/, 'over the per-visitor cap');
  const other = await site(db, { rooms: 1, phone: '+919800000004', ip: '198.51.100.9', maxRooms: 3 });
  assert.ok(other.id, 'another visitor is not affected');
  const stored = await one(db, 'select checkout_ip_hash from public.bookings where id = $1', [other.id]);
  assert.ok(stored.checkout_ip_hash && !stored.checkout_ip_hash.includes('198.51'), 'address stored only as a hash');
  await db.query(`update public.holds set expires_at = now() - interval '1 minute'`);
  await site(db, { rooms: 3, phone: '+919800000005', maxRooms: 3 });
});

test('website_checkout: the same checkout twice returns the same unpaid booking', async () => {
  const db = await freshDb();
  const a = await site(db);
  const b = await site(db);
  assert.equal(b.id, a.id, 'repeat gets the first booking back');
  assert.equal(await livePending(db), 1);
  const c = await site(db, { rooms: 2 });
  assert.notEqual(c.id, a.id, 'a different choice is a new booking');
  await assert.rejects(site(db, { adults: 1 }), /too_many_pending/, 'per-phone cap still applies');
  await db.query(`update public.holds set expires_at = now() - interval '1 minute'`);
  const d = await site(db);
  assert.notEqual(d.id, a.id, 'after the hold runs out, a fresh booking');
});

test('website_checkout: the same details from another browser never get the first booking (or its link)', async () => {
  const db = await freshDb();
  const a = await site(db);
  const b = await site(db, { key: '22222222-2222-4222-8222-222222222222', ip: '198.51.100.7' });
  assert.notEqual(b.id, a.id);
  assert.notEqual(b.access_token, a.access_token);
  await assert.rejects(site(db, { key: null }), /too_many_pending/, 'no key: never a repeat (and the per-phone cap holds)');
});

test('the hotel desk cannot call the price functions directly', async () => {
  const db = await freshDb();
  await assert.rejects(asUser(db, ID.recKali, (tx) => tx.query('select public.quote_paise($1, $2, $3, 1)', [ID.riverView, day(40), day(41)])), /permission denied/);
});

test('guest_payment_order: only for an unpaid booking whose hold is still running', async () => {
  const db = await freshDb();
  const b = await site(db);
  const get = async () => (await asServer(db, (tx) => one(tx, 'select public.guest_payment_order($1, $2) o', [b.code, b.access_token]))).o;
  assert.equal((await get()).total_paise, b.total_paise);
  assert.equal(await asServer(db, (tx) => one(tx, 'select public.guest_payment_order($1, $2) o', [b.code, '00000000-0000-4000-8000-000000000000'])).then((x) => x.o), null, 'wrong token');
  await db.query(`update public.holds set expires_at = now() - interval '1 minute'`);
  assert.equal(await get(), null, 'hold ran out');
});

// ---- 0020: unpaid holds may take at most half of a room type (rounded up), whoever makes them
const siteAt = (db, { rooms = 1, ip, phone, room = ID.riverView, hotel = ID.riverbend, from = 40, to = 41 }) => asServer(db, (tx) => one(tx,
  `select * from public.website_checkout($1, $2, $3, $4::jsonb, $5::jsonb, 2, 0, null, null, 2, $6, 10)`,
  [hotel, day(from), day(to), JSON.stringify([{ room_type_id: room, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone }), ip]));

test('hold cap per room type: many visitors together can hold only half the rooms; expiry frees them', async () => {
  const db = await freshDb();
  for (let i = 1; i <= 4; i++) await siteAt(db, { ip: `203.0.113.${i}`, phone: `+91980000010${i}` }); // 4 of 8
  await assert.rejects(siteAt(db, { ip: '203.0.113.9', phone: '+919800000109' }), /rooms_being_paid/, 'fifth unpaid hold refused');
  await assert.rejects(siteAt(db, { rooms: 2, ip: '203.0.113.8', phone: '+919800000108', from: 40, to: 42 }), /rooms_being_paid/, 'overlapping night counts');
  await siteAt(db, { rooms: 4, ip: '203.0.113.7', phone: '+919800000107', from: 41, to: 42 }); // next night is separate
  await db.query(`update public.holds set expires_at = now() - interval '1 minute'`);
  assert.ok((await siteAt(db, { rooms: 4, ip: '203.0.113.9', phone: '+919800000109' })).id, 'free again after the holds run out');
});

test('hold cap per room type: a room type with 1 room can still be held once; other room types unaffected', async () => {
  const db = await freshDb();
  await db.query(`update public.room_types set room_count = 1 where id = '22222222-2222-4222-8222-000000000022'`); // Treehouse: 1 room
  const tree = { room: '22222222-2222-4222-8222-000000000022', hotel: ID.kali };
  assert.ok((await siteAt(db, { ...tree, ip: '203.0.113.1', phone: '+919800000201' })).id, 'the only room can be held');
  await assert.rejects(siteAt(db, { ...tree, ip: '203.0.113.2', phone: '+919800000202' }), /rooms_being_paid|not_available/);
  assert.equal(await one(db, 'select public.max_unpaid_rooms(1) n').then((r) => r.n), 1);
  assert.equal(await one(db, 'select public.max_unpaid_rooms(24) n').then((r) => r.n), 12);
  assert.equal(await one(db, 'select public.max_unpaid_rooms(7) n').then((r) => r.n), 4);
  await siteAt(db, { rooms: 4, ip: '203.0.113.3', phone: '+919800000203' });
  assert.ok((await siteAt(db, { room: ID.family, rooms: 2, ip: '203.0.113.4', phone: '+919800000204' })).id, 'Family rooms have their own cap');
});

test('hold cap per room type: paid bookings are not capped; a held guest can still pay', async () => {
  const db = await freshDb();
  const held = [];
  for (let i = 1; i <= 4; i++) held.push(await siteAt(db, { ip: `203.0.113.${i}`, phone: `+91980000030${i}` }));
  // Paying turns a hold into a booking: the cap frees up and the paid rooms stay booked.
  await db.query(`select public.attach_payment_order($1, 'order_T1')`, [held[0].id]);
  const r = await one(db, `select public.confirm_booking_payment('order_T1', 'pay_T1', $1) r`, [held[0].total_paise]);
  assert.equal(r.r, 'confirmed');
  assert.ok((await siteAt(db, { ip: '203.0.113.9', phone: '+919800000309' })).id, 'one more unpaid hold fits after a payment');
  await assert.rejects(siteAt(db, { ip: '203.0.113.8', phone: '+919800000308' }), /rooms_being_paid/);
});

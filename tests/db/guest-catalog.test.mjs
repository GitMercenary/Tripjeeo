import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rejects, day } from './helpers.mjs';

// 0004_guest_catalog.sql: what the guest website reads. Future dates, so "no past dates" never bites.
const search = async (db, from, to, guests = 2) =>
  (await one(db, 'select public.guest_search($1, $2, $3) as r', [from, to, guests])).r;
const stay = async (db, slug, from = null, to = null, guests = 2) =>
  (await one(db, 'select public.guest_stay($1, $2, $3, $4) as r', [slug, from, to, guests])).r;
const quote = async (db, rt, from, to, n) =>
  (await one(db, 'select public.quote_paise($1, $2, $3, $4) as p', [rt, from, to, n])).p;
const pending = (db, hotel, from, to, items) =>
  one(db, `select * from public.create_pending_booking($1, $2, $3, $4,
      '{"full_name":"Test Guest","phone":"+919800000099"}'::jsonb, 2)`, [hotel, from, to, JSON.stringify(items)]);

test('search without dates: live resorts only, with a from-price', async () => {
  const db = await freshDb();
  const r = await search(db, null, null);
  assert.equal(r.dated, false);
  assert.deepEqual(r.hotels.map((h) => h.slug).sort(), ['kali-jungle-camp', 'riverbend-cottages'], 'draft Teak Grove is hidden');
  const rb = r.hotels.find((h) => h.slug === 'riverbend-cottages');
  assert.equal(rb.from_paise, 220000, 'cheapest weekday price (tent)');
  assert.equal(rb.total_paise, null);
  assert.equal(rb.sold_out, false);
});

test('search with dates: cheapest room type that fits the party, whole-stay total', async () => {
  const db = await freshDb();
  const from = day(40);
  const to = day(42);
  const r = await search(db, from, to, 2);
  assert.equal(r.dated, true);
  assert.equal(r.nights, 2);
  assert.equal(r.hotels.find((h) => h.slug === 'riverbend-cottages').total_paise, await quote(db, ID.tent, from, to, 1));

  // 5 guests: 3 tents (2 each) vs 1 family cottage (5) vs 2 river-view (3 each) → the cheapest wins.
  const r5 = await search(db, from, to, 5);
  const expected = Math.min(
    await quote(db, ID.tent, from, to, 3),
    await quote(db, ID.family, from, to, 1),
    await quote(db, ID.riverView, from, to, 2),
  );
  assert.equal(r5.hotels.find((h) => h.slug === 'riverbend-cottages').total_paise, expected);

  assert.equal((await search(db, day(-3), day(-1), 2)).dated, false, 'past dates are treated as no dates');
});

test('search: a whole-resort closure shows sold out and sorts last', async () => {
  const db = await freshDb();
  const from = day(50);
  const to = day(51);
  await db.query(`select public.close_dates(gen_random_uuid(), $1, null, $2, $3, 'wedding')`, [ID.riverbend, from, to]);
  const r = await search(db, from, to, 2);
  const last = r.hotels[r.hotels.length - 1];
  assert.equal(last.slug, 'riverbend-cottages');
  assert.equal(last.sold_out, true);
  assert.equal(last.total_paise, null);
  assert.equal(last.rooms_left, 0);
});

test('stay page: live only; free rooms + one-room price per type; no private fields', async () => {
  const db = await freshDb();
  assert.equal(await stay(db, 'teak-grove-villas'), null, 'draft = not found');
  assert.equal(await stay(db, 'no-such-place'), null);

  const from = day(60);
  const to = day(62);
  const s = await stay(db, 'riverbend-cottages', from, to, 4);
  assert.equal(s.dated, true);
  const rv = s.room_types.find((r) => r.id === ID.riverView);
  assert.equal(rv.free, 8);
  assert.equal(rv.need, 2, '4 guests / 3 per river-view = 2 rooms');
  assert.equal(rv.stay_paise, await quote(db, ID.riverView, from, to, 1));
  for (const k of ['contact_phone', 'commission_pct', 'lat', 'lng']) assert.equal(k in s, false, `${k} must not reach guests`);

  const plain = await stay(db, 'riverbend-cottages');
  assert.equal(plain.dated, false);
  assert.equal(plain.room_types[0].free, null);
});

test('quote = what create_pending_booking charges; rejects other resorts, drafts and past dates', async () => {
  const db = await freshDb();
  const from = day(70);
  const to = day(73);
  const items = [{ room_type_id: ID.riverView, rooms: 2 }];
  const q = (await one(db, 'select public.guest_quote($1, $2, $3, $4) as r', [ID.riverbend, from, to, JSON.stringify(items)])).r;
  assert.equal(q.nights, 3);
  assert.equal(q.capacity, 6);
  assert.equal(q.lines[0].nightly.length, 3);

  const b = await pending(db, ID.riverbend, from, to, items);
  assert.equal(b.total_paise, q.total_paise, 'checkout page price = locked price');

  const call = (hotel, f, t, its) => one(db, 'select public.guest_quote($1, $2, $3, $4)', [hotel, f, t, JSON.stringify(its)]);
  await rejects(call(ID.kali, from, to, items), 'invalid_room_type');
  await rejects(call(ID.riverbend, day(-2), day(-1), items), 'invalid_dates');
  await rejects(call(ID.teak, from, to, [{ room_type_id: ID.poolVilla, rooms: 1 }]), 'hotel_not_live');
});

test('booking page needs the secret token; payment order is attached once', async () => {
  const db = await freshDb();
  const b = await pending(db, ID.riverbend, day(80), day(81), [{ room_type_id: ID.tent, rooms: 1 }]);

  const seen = (await one(db, 'select public.guest_booking($1, $2) as r', [b.code, b.access_token])).r;
  assert.equal(seen.status, 'pending_payment');
  assert.equal(seen.hold_live, true);
  assert.equal(seen.items[0].rooms, 1);
  assert.equal((await one(db, 'select public.guest_booking($1, gen_random_uuid()) as r', [b.code])).r, null, 'wrong token');

  assert.equal((await one(db, 'select public.attach_payment_order($1, $2) as ok', [b.id, 'order_A'])).ok, true);
  assert.equal((await one(db, 'select public.attach_payment_order($1, $2) as ok', [b.id, 'order_B'])).ok, false, 'never replaced');
  assert.equal((await one(db, 'select public.confirm_booking_payment($1, $2, $3) as r', ['order_A', 'pay_1', b.total_paise])).r, 'confirmed');
  assert.equal((await one(db, 'select public.guest_booking($1, $2) as r', [b.code, b.access_token])).r.status, 'confirmed');
});

test('guest read functions are server-only (anon cannot call them)', async () => {
  const db = await freshDb();
  for (const fn of ['guest_search(null::date, null::date, 2)', "guest_stay('riverbend-cottages')"]) {
    await rejects(db.transaction(async (tx) => {
      await tx.exec('set local role anon');
      await tx.query(`select public.${fn}`);
    }), 'permission denied');
  }
});

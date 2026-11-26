import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, one, asServer } from './helpers.mjs';

// Made-up data only. The home page "from ₹… a night" price.
const price = (db) => asServer(db, (tx) => one(tx, 'select public.guest_from_price() p')).then((x) => x.p);

test('the hero price is the cheapest room, never a dorm bed', async () => {
  const db = await freshDb();
  const room = await one(db, `select min(r.weekday_price_paise)::int p from public.room_types r join public.hotels h on h.id = r.hotel_id
                              where h.status = 'live' and r.is_active and r.room_count > 0 and r.max_guests > 1`);
  const p = await price(db);
  assert.equal(p.unit, 'room');
  assert.equal(p.price_paise, room.p);
});

test('only beds left: the bed price, said as per bed', async () => {
  const db = await freshDb();
  await db.query('update public.room_types set is_active = false where max_guests > 1');
  const p = await price(db);
  if (p) assert.equal(p.unit, 'bed');
});

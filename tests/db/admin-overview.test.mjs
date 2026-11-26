import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, one, asServer, asUser, rejects, ID, day } from './helpers.mjs';

// Made-up data only. Admin Overview numbers (0030): counted from the real tables, owner only.
const ov = (db) => asServer(db, (tx) => one(tx, 'select public.admin_overview() o')).then((x) => x.o);

test('counts match the tables, and a non-owner is refused', async () => {
  const db = await freshDb();
  const o = await ov(db);
  const live = await one(db, "select count(*)::int n from public.hotels where status = 'live'");
  assert.equal(o.resorts_live, live.n);
  const rooms = await one(db, `select count(*)::int n from public.room_types r join public.hotels h on h.id = r.hotel_id where r.is_active and h.status = 'live'`);
  assert.equal(o.room_types, rooms.n);
  assert.equal(o.to_confirm, 0);
  await rejects(asUser(db, ID.staff, (tx) => tx.query('select public.admin_overview()')), 'forbidden');
});

test('unconfirmed bookings, old ones, missing prices and photos are listed; activity shows real events', async () => {
  const db = await freshDb();
  await asServer(db, (tx) => one(tx, 'select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)',
    [ID.riverbend, day(20), day(22), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111188' }), 2]));
  let o = await ov(db);
  assert.equal(o.to_confirm, 1);
  assert.equal(o.to_confirm_old, 0);
  await db.query("update public.bookings set created_at = now() - interval '3 hours'");
  assert.equal((await ov(db)).to_confirm_old, 1);
  await db.query('update public.room_types set weekday_price_paise = 0 where id = $1', [ID.riverView]);
  await db.query(`update public.hotels set photos = '[]' where id = $1`, [ID.kali]);
  o = await ov(db);
  assert.ok(o.no_price.some((r) => r.room === 'River view cottage' || r.hotel_id === ID.riverbend));
  assert.ok(o.no_photos.some((h) => h.hotel_id === ID.kali));
  assert.ok(o.activity.some((a) => a.kind === 'booking' && /New booking/.test(a.text)));
});

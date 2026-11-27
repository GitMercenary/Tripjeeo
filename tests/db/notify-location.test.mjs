import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, day } from './helpers.mjs';

// Made-up data only. The guest's confirmation can carry the resort's map link (0032).
test('notify_data returns the resort map link and pin', async () => {
  const db = await freshDb();
  await db.query(`update public.hotels set maps_url = 'https://maps.app.goo.gl/test123', lat = 15.25, lng = 74.6 where id = $1`, [ID.riverbend]);
  const b = await asServer(db, (tx) => one(tx, 'select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)',
    [ID.riverbend, day(30), day(32), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111188' }), 2]));
  await db.query('update public.bookings set razorpay_order_id = $1 where id = $2', ['order_nl1', b.id]);
  const d = (await one(db, 'select public.notify_data($1) d', ['order_nl1'])).d;
  assert.equal(d.hotel.maps_url, 'https://maps.app.goo.gl/test123');
  assert.equal(Number(d.hotel.lat), 15.25);
  assert.equal(Number(d.hotel.lng), 74.6);
});

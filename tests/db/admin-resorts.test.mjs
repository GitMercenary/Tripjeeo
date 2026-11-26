import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, one, asServer, asUser, rejects, ID, day } from './helpers.mjs';

// Made-up data only. Admin "Resorts" page (0029): the owner edits resorts and rooms; the sheet Sync leaves them alone.
const srv = (db, sql, p = []) => asServer(db, (tx) => one(tx, sql, p));
const saveResort = (db, id, p) => srv(db, 'select public.admin_save_resort($1, $2::jsonb) as id', [id, JSON.stringify(p)]).then((x) => x.id);
const saveRoom = (db, hotel, id, p) => srv(db, 'select public.admin_save_room($1, $2, $3::jsonb) as id', [hotel, id, JSON.stringify(p)]).then((x) => x.id);
const sync = (db, h, r) => srv(db,
  `select public.sync_all($1::jsonb, $2::jsonb, '[]'::jsonb, '{}'::text[], '[]'::jsonb, 'demo-csv', null, null) as r`,
  [JSON.stringify(h), JSON.stringify(r)]).then((x) => x.r);
const room = { name: 'River view cottage', room_count: 8, weekday_price_paise: 500000, weekend_price_paise: 600000, max_guests: 3 };

test('the owner edits a resort and its room; the guest page shows it', async () => {
  const db = await freshDb();
  await saveResort(db, ID.riverbend, { name: 'Riverbend Cottages', status: 'live', area: 'Ganeshgudi', description: 'New words.',
    amenities: ['Wi-Fi', 'Wi-Fi', ' Parking '], photos: [{ url: 'https://example.com/a.jpg' }, { url: 'javascript:alert(1)' }] });
  await saveRoom(db, ID.riverbend, ID.riverView, room);
  const h = await one(db, 'select description, amenities, photos, managed_on_site from public.hotels where id = $1', [ID.riverbend]);
  assert.equal(h.description, 'New words.');
  assert.deepEqual([...h.amenities].sort(), ['Parking', 'Wi-Fi']);
  assert.deepEqual(h.photos, [{ url: 'https://example.com/a.jpg', alt: null }]); // the script url is dropped
  assert.equal(h.managed_on_site, true);
  const r = await one(db, 'select weekday_price_paise, weekend_price_paise, max_guests from public.room_types where id = $1', [ID.riverView]);
  assert.deepEqual(r, { weekday_price_paise: 500000, weekend_price_paise: 600000, max_guests: 3 });
});

test('a non-owner cannot edit', async () => {
  const db = await freshDb();
  await rejects(asUser(db, ID.staff, (tx) => tx.query('select public.admin_save_resort($1, $2::jsonb)', [ID.riverbend, '{"name":"X Y"}'])), 'forbidden');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query('select public.admin_resorts()')), 'forbidden');
});

test('Sync does not overwrite, hide or switch off a resort edited on the website', async () => {
  const db = await freshDb();
  await saveResort(db, ID.riverbend, { name: 'Riverbend Cottages', status: 'live', description: 'Website words.' });
  await saveRoom(db, ID.riverbend, ID.riverView, room);
  // The sheet has other words and a price for it, and is missing its other rooms.
  await sync(db, [{ slug: 'riverbend-cottages', name: 'Riverbend', status: 'live', description: 'Sheet words.' },
                  { slug: 'kali-jungle-camp', name: 'Kali Jungle Camp', status: 'live' }],
             [{ hotel_slug: 'riverbend-cottages', name: 'River view cottage', room_count: 2, weekday_price_paise: 1 }]);
  const h = await one(db, 'select name, description, status from public.hotels where id = $1', [ID.riverbend]);
  assert.deepEqual(h, { name: 'Riverbend Cottages', description: 'Website words.', status: 'live' });
  const r = await one(db, 'select room_count, weekday_price_paise from public.room_types where id = $1', [ID.riverView]);
  assert.deepEqual(r, { room_count: 8, weekday_price_paise: 500000 });
  const on = await one(db, 'select is_active from public.room_types where id = $1', [ID.family]);
  assert.equal(on.is_active, true);
});

test('a new resort added on the website stays live after Sync, and gets its own address', async () => {
  const db = await freshDb();
  const id = await saveResort(db, null, { name: 'Riverbend Cottages', status: 'live' });
  const h = await one(db, 'select slug, status from public.hotels where id = $1', [id]);
  assert.equal(h.slug, 'riverbend-cottages-2');
  await saveRoom(db, id, null, room);
  await sync(db, [{ slug: 'kali-jungle-camp', name: 'Kali Jungle Camp', status: 'live' }], []);
  assert.equal((await one(db, 'select status from public.hotels where id = $1', [id])).status, 'live');
});

test('room count cannot go below rooms already booked; a booked room cannot be deleted', async () => {
  const db = await freshDb();
  await srv(db, 'select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)',
    [ID.riverbend, day(20), day(22), JSON.stringify([{ room_type_id: ID.family, rooms: 3 }]), JSON.stringify({ full_name: 'Test Guest', phone: '+919811111177' }), 2]);
  await rejects(saveRoom(db, ID.riverbend, ID.family, { ...room, name: 'Family room', room_count: 2 }), 'count_below_booked');
  await rejects(srv(db, 'select public.admin_delete_room($1)', [ID.family]), 'room_in_use');
  await saveRoom(db, ID.riverbend, ID.family, { ...room, name: 'Family room', room_count: 3 });
});

test('season price: saved, read back, deleted; bad dates refused', async () => {
  const db = await freshDb();
  const rid = await srv(db, 'select public.admin_save_rate($1, $2, $3, $4, $5) as id', [ID.riverView, day(40), day(45), 900000, 'Peak']).then((x) => x.id);
  const res = await srv(db, 'select public.admin_resort($1) as r', [ID.riverbend]).then((x) => x.r);
  const rv = res.rooms.find((r) => r.id === ID.riverView);
  assert.equal(rv.rates.find((x) => x.id === rid).price_paise, 900000);
  await rejects(srv(db, 'select public.admin_save_rate($1, $2, $3, $4, $5)', [ID.riverView, day(45), day(40), 1, null]), 'invalid_dates');
  await srv(db, 'select public.admin_delete_rate($1)', [rid]);
  assert.equal((await one(db, 'select count(*)::int n from public.rate_overrides where id = $1', [rid])).n, 0);
});

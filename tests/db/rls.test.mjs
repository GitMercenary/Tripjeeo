// Real RLS: these run with `set role authenticated` + a JWT sub, exactly like PostgREST does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, rejects, asUser, day } from './helpers.mjs';

const PRIYA = '44444444-4444-4444-8444-000000000001'; // Riverbend
const MEENA = '44444444-4444-4444-8444-000000000003'; // Kali Jungle Camp

test('reception sees only its own hotel', async () => {
  const db = await freshDb();
  await asUser(db, ID.recRiverbend, async (tx) => {
    const hotels = await rows(tx, 'select slug from hotels');
    assert.deepEqual(hotels.map((h) => h.slug), ['riverbend-cottages']);
    const bookings = await rows(tx, 'select hotel_id from bookings');
    assert.equal(bookings.length, 2);
    assert.ok(bookings.every((b) => b.hotel_id === ID.riverbend));
    assert.equal((await rows(tx, 'select 1 from booking_items')).length, 2);
    assert.equal((await rows(tx, 'select 1 from blocks')).length, 1);
    const guests = await rows(tx, 'select full_name from guests order by 1');
    assert.deepEqual(guests.map((g) => g.full_name), ['Arjun Rao', 'Priya Nair'], 'no Kali guests');
    assert.equal((await rows(tx, 'select 1 from room_types')).length, 3);
  });
});

test('reception never sees money tables or the log', async () => {
  const db = await freshDb();
  await db.query(`select public.cancel_booking($1, 'full', 'seed refund')`, [MEENA]);
  await db.query(`insert into payouts (hotel_id, period_from, period_to, payable_paise) values ($1, '2026-12-01', '2026-12-15', 100)`, [ID.riverbend]);
  await asUser(db, ID.recRiverbend, async (tx) => {
    for (const t of ['refunds', 'payouts', 'audit_log', 'rate_overrides', 'holds']) {
      assert.equal((await rows(tx, `select 1 from ${t}`)).length, 0, `${t} hidden`);
    }
  });
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query('select * from payment_events')), 'permission denied');
});

test('reception cannot write tables directly, nor touch another hotel', async () => {
  const db = await freshDb();
  // direct writes: no grant / no policy
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`insert into blocks (hotel_id, room_type_id, kind, from_date, to_date, rooms)
     values ($1, $2, 'walk_in', $3, $4, 1)`, [ID.riverbend, ID.riverView, day(2), day(3)])), 'permission denied');
  const upd = await asUser(db, ID.recRiverbend, (tx) => tx.query(`update bookings set notes = 'x' where id = $1`, [PRIYA]));
  assert.equal(upd.affectedRows, 0, 'update policy is owner-only');
  const price = await asUser(db, ID.recRiverbend, (tx) => tx.query(`update room_types set weekday_price_paise = 1 where id = $1`, [ID.riverView]));
  assert.equal(price.affectedRows, 0, 'no price changes');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`insert into rate_overrides (room_type_id, from_date, to_date, price_paise)
     values ($1, $2, $3, 1)`, [ID.riverView, day(2), day(3)])), 'row-level security');

  // functions: other hotel → forbidden
  await rejects(asUser(db, ID.recKali, (tx) => tx.query('select public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ID.riverView, day(2), day(3)])), 'forbidden');
  await rejects(asUser(db, ID.recKali, (tx) => tx.query('select public.available_rooms($1, $2, $3)', [ID.riverView, day(2), day(3)])), 'forbidden');
  await rejects(asUser(db, ID.recKali, (tx) => tx.query(`select public.set_booking_status($1, 'checked_in')`, [PRIYA])), 'forbidden');
  // server-only functions are not callable by logged-in users
  await rejects(asUser(db, ID.owner, (tx) => tx.query('select public.create_hold($1, $2, $3, 1)', [ID.riverView, day(2), day(3)])), 'permission denied');
  await rejects(asUser(db, ID.owner, (tx) => tx.query(`select public.confirm_booking_payment('o', 'p', 1)`)), 'permission denied');
});

test('reception desk actions: check in, no-show, ask to cancel. Never cancel or refund.', async () => {
  const db = await freshDb();
  const b = await asUser(db, ID.recRiverbend, (tx) => one(tx, `select * from public.set_booking_status($1, 'checked_in')`, [PRIYA]));
  assert.equal(b.status, 'checked_in');
  const again = await asUser(db, ID.recRiverbend, (tx) => one(tx, `select * from public.set_booking_status($1, 'checked_in')`, [PRIYA]));
  assert.equal(again.status, 'checked_in', 'replayed check-in is a no-op');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`select public.set_booking_status($1, 'confirmed', 'oops')`, [PRIYA])), 'forbidden');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`select public.cancel_booking($1, 'full', 'guest asked')`, [PRIYA])), 'forbidden');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`select public.request_cancel($1, '')`, [PRIYA])), 'reason_required');
  const rq = await asUser(db, ID.recRiverbend, (tx) => one(tx, `select * from public.request_cancel($1, 'room not as shown')`, [PRIYA]));
  assert.equal(rq.status, 'cancel_requested');
  assert.equal(rq.status_before_cancel_request, 'checked_in');
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query(`select public.override_booking_price($1, 1, 'discount')`, [PRIYA])), 'forbidden');
});

test('staff: toggles only. No refunds, no price changes.', async () => {
  const db = await freshDb();
  await asUser(db, ID.staff, (tx) => tx.query(`update hotels set status = 'paused' where id = $1`, [ID.kali]));
  assert.equal((await one(db, 'select status from hotels where id = $1', [ID.kali])).status, 'paused');
  await asUser(db, ID.staff, (tx) => tx.query(`update room_types set is_active = false where id = $1`, [ID.tent]));
  await rejects(asUser(db, ID.staff, (tx) => tx.query(`update hotels set commission_pct = 1 where id = $1`, [ID.kali])), 'staff_toggles_only');
  await rejects(asUser(db, ID.staff, (tx) => tx.query(`update room_types set weekday_price_paise = 1 where id = $1`, [ID.riverView])), 'staff_toggles_only');
  await rejects(asUser(db, ID.staff, (tx) => tx.query(`select public.cancel_booking($1, 'full', 'x')`, [PRIYA])), 'forbidden');
  assert.equal((await asUser(db, ID.staff, (tx) => rows(tx, 'select 1 from refunds'))).length, 0);
  // staff can still run a desk (block / close) for any hotel
  await asUser(db, ID.staff, (tx) => tx.query('select public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ID.jungleTent, day(2), day(3)]));
});

test('owner: cancel + refund needs a reason, writes refund row and audit log', async () => {
  const db = await freshDb();
  await rejects(asUser(db, ID.owner, (tx) => tx.query(`select public.cancel_booking($1, 'partial', '  ', 470000)`, [PRIYA])), 'reason_required');
  await rejects(asUser(db, ID.owner, (tx) => tx.query(`select public.cancel_booking($1, 'partial', 'late cancel', 940000)`, [PRIYA])), 'invalid_refund_amount');
  const r = await asUser(db, ID.owner, (tx) => one(tx, `select * from public.cancel_booking($1, 'partial', 'late cancel, 50%', 470000)`, [PRIYA]));
  assert.equal(r.amount_paise, 470000);
  assert.equal(r.status, 'pending');
  assert.equal((await one(db, 'select status from bookings where id = $1', [PRIYA])).status, 'cancelled');

  const log = await asUser(db, ID.owner, (tx) => rows(tx,
    `select action, entity, actor, actor_role, reason, before->>'status' b, after->>'status' a from audit_log where action = 'booking.cancel' order by id`));
  const bk = log.find((l) => l.entity === 'bookings');
  assert.deepEqual([bk.actor, bk.actor_role, bk.reason, bk.b, bk.a], [ID.owner, 'owner', 'late cancel, 50%', 'confirmed', 'cancelled']);
  assert.ok(log.some((l) => l.entity === 'refunds'));

  await rejects(asUser(db, ID.owner, (tx) => tx.query('delete from audit_log')), 'permission denied');
  await rejects(db.query('update audit_log set reason = null'), 'append-only');
});

test('owner direct edits are still guarded: price change without reason fails', async () => {
  const db = await freshDb();
  await rejects(asUser(db, ID.owner, (tx) => tx.query('update bookings set total_paise = 1 where id = $1', [PRIYA])), 'reason_required');
  const b = await asUser(db, ID.owner, (tx) => one(tx, `select * from public.override_booking_price($1, 900000, 'repeat guest discount')`, [PRIYA]));
  assert.equal(b.total_paise, 900000);
  const log = await one(db, `select reason, before->>'total_paise' b, after->>'total_paise' a from audit_log where action = 'booking.price_override'`);
  assert.deepEqual(log, { reason: 'repeat guest discount', b: '940000', a: '900000' });
});

test('anon (logged-out browser) can read nothing', async () => {
  const db = await freshDb();
  await rejects(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select * from hotels'); }), 'permission denied');
  await rejects(db.transaction(async (tx) => { await tx.exec('set local role anon'); await tx.query('select public.available_rooms($1, $2, $3)', [ID.riverView, day(2), day(3)]); }), 'permission denied');
});

test('deactivated login loses access at once', async () => {
  const db = await freshDb();
  await db.query('update profiles set is_active = false where id = $1', [ID.recRiverbend]);
  await asUser(db, ID.recRiverbend, async (tx) => assert.equal((await rows(tx, 'select 1 from bookings')).length, 0));
});

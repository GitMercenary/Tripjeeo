// 0022: payments are added (never overwritten), repeats say already_processed, finished stays can't be cancelled,
// late "failed" never undoes a sent refund, refunds paid by hand, and the online room limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, day } from './helpers.mjs';

const PHONE = '+919811113377';
async function pending(db, rooms = 1) {
  const b = await asServer(db, (tx) => one(tx,
    `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [ID.riverbend, day(40), day(42), JSON.stringify([{ room_type_id: ID.riverView, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE }), 2]));
  await db.query(`update bookings set razorpay_order_id = $2 where id = $1`, [b.id, `order_${b.code}`]);
  return b;
}
const pay = async (db, b, id, amount) =>
  (await asServer(db, (tx) => one(tx, 'select public.confirm_booking_payment($1, $2, $3) r', [`order_${b.code}`, id, amount]))).r;
const row = async (db, b) => one(db, 'select * from bookings where id = $1', [b.id]);

test('wrong amount then the right amount: both kept, confirmed, extra flagged', async () => {
  const db = await freshDb();
  const b = await pending(db);
  assert.equal(await pay(db, b, 'pay_A1', 100), 'amount_mismatch');
  assert.equal((await row(db, b)).paid_paise, 100);
  assert.equal(await pay(db, b, 'pay_A2', b.total_paise), 'confirmed_overpaid');
  const r = await row(db, b);
  assert.equal(r.status, 'confirmed');
  assert.equal(r.paid_paise, b.total_paise + 100, 'first payment not lost');
  assert.equal(r.needs_attention, 'overpaid');
  assert.equal(r.razorpay_payment_id, 'pay_A1', 'first payment id kept for the refund');
});

test('two short payments that add up confirm the booking', async () => {
  const db = await freshDb();
  const b = await pending(db);
  assert.equal(await pay(db, b, 'pay_B1', 100), 'amount_mismatch');
  assert.equal(await pay(db, b, 'pay_B2', b.total_paise - 100), 'confirmed');
  const r = await row(db, b);
  assert.equal(r.paid_paise, b.total_paise);
  assert.equal(r.needs_attention, null);
});

test('a repeated payment always answers already_processed (owner alerted once)', async () => {
  const db = await freshDb();
  const b = await pending(db);
  assert.equal(await pay(db, b, 'pay_C1', 100), 'amount_mismatch');
  assert.equal(await pay(db, b, 'pay_C1', 100), 'already_processed');
  assert.equal(await pay(db, b, 'pay_C2', b.total_paise), 'confirmed_overpaid');
  assert.equal(await pay(db, b, 'pay_C2', b.total_paise), 'already_processed');
  assert.equal(await pay(db, b, 'pay_C3', 500), 'duplicate_payment');
  assert.equal(await pay(db, b, 'pay_C3', 500), 'already_processed');
  assert.equal((await row(db, b)).paid_paise, b.total_paise + 600);
});

test('a zero or negative amount is refused', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await assert.rejects(pay(db, b, 'pay_D1', 0), /bad_amount/);
  await assert.rejects(pay(db, b, 'pay_D2', -5), /bad_amount/);
});

test('a completed or no-show stay cannot be cancelled', async () => {
  const db = await freshDb();
  for (const status of ['completed', 'no_show']) {
    const b = await pending(db);
    await pay(db, b, `pay_E_${status}`, b.total_paise);
    await db.query('begin');
    await db.query(`select set_config('app.reason', 'test', true)`);
    await db.query(`update bookings set status = $2 where id = $1`, [b.id, status]);
    await db.query('commit');
    await assert.rejects(db.query(`select * from public.cancel_booking($1, 'full', 'test')`, [b.id]), /cannot_cancel/);
  }
});

test('a late "failed" never undoes a refund that was sent (same Razorpay id)', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_F1', b.total_paise);
  const rf = await one(db, `select * from public.cancel_booking($1, 'full', 'test')`, [b.id]);
  const ev = async (ok) => (await asServer(db, (tx) => one(tx, 'select (public.apply_refund_event($1, $2, $3)).status s', [rf.id, 'rfnd_F1', ok]))).s;
  assert.equal(await ev(true), 'processed');
  assert.equal(await ev(false), 'processed');
});

test('a refund can be marked paid by hand, once, with a note', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_G1', b.total_paise);
  const rf = await one(db, `select * from public.cancel_booking($1, 'full', 'test')`, [b.id]);
  await assert.rejects(db.query(`select * from public.mark_refund_manual($1, '')`, [rf.id]));
  const done = await one(db, `select * from public.mark_refund_manual($1, 'Bank transfer')`, [rf.id]);
  assert.equal(done.status, 'processed');
  assert.match(done.reason, /Paid by hand: Bank transfer/);
  await assert.rejects(db.query(`select * from public.mark_refund_manual($1, 'again')`, [rf.id]), /refund_already_sent/);
});

test('the hotel page never offers more rooms than one guest can book online', async () => {
  const db = await freshDb();
  const slug = (await one(db, 'select slug from hotels where id = $1', [ID.riverbend])).slug;
  const st = (await one(db, 'select public.guest_stay($1, $2, $3, 2) v', [slug, day(40), day(42)])).v;
  const rt = st.room_types.find((r) => r.id === ID.riverView);
  const count = (await one(db, 'select room_count from room_types where id = $1', [ID.riverView])).room_count;
  const share = (await one(db, 'select public.max_unpaid_rooms($1) n', [count])).n;
  assert.equal(rt.online_max, Math.min(rt.free, share));
  if (share + 1 <= rt.free) {
    const ask = (rooms) => asServer(db, (tx) => tx.query(
      `select * from public.website_checkout($1, $2, $3, $4::jsonb, $5::jsonb, 2, 0, null, null, 2, 'test-ip', 20)`,
      [ID.riverbend, day(40), day(42), JSON.stringify([{ room_type_id: ID.riverView, rooms }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE })]));
    await assert.rejects(ask(share + 1), /rooms_limit/);
  }
});

test('overpaid then cancelled: refund split per payment, each no more than its payment; guest sees the total', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_H1', 100);
  await pay(db, b, 'pay_H2', b.total_paise);
  await one(db, `select * from public.cancel_booking($1, 'full', 'test')`, [b.id]);
  const lines = (await db.query(`select razorpay_payment_id p, amount_paise a from refunds where booking_id = $1 order by amount_paise desc`, [b.id])).rows;
  assert.deepEqual(lines, [{ p: 'pay_H2', a: b.total_paise }, { p: 'pay_H1', a: 100 }]);
  const open = (await one(db, 'select public.booking_open_refunds($1) v', [b.id])).v;
  assert.equal(open.length, 2);
  const v = (await one(db, 'select public.guest_booking($1, $2) v', [b.code, b.access_token])).v;
  assert.equal(v.refund.amount_paise, b.total_paise + 100);
  assert.equal(v.refund.status, 'pending');
});

test('a second payment keeps an earlier "overpaid" flag', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_I1', 100);
  await pay(db, b, 'pay_I2', b.total_paise);
  assert.equal(await pay(db, b, 'pay_I3', 50), 'duplicate_payment');
  assert.equal((await row(db, b)).needs_attention, 'overpaid + duplicate_payment');
});

// ---- 0023: race test fixes ----
const cancel = (db, b) => one(db, `select * from public.cancel_booking($1, 'full', 'test')`, [b.id]);

test('money paid after a cancel gets its own pending refund line, shown with the cancel', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await cancel(db, b);
  assert.equal(await pay(db, b, 'pay_J1', b.total_paise), 'paid_after_cancel');
  const open = (await one(db, 'select public.booking_open_refunds($1) v', [b.id])).v;
  assert.deepEqual(open.map((l) => [l.amount_paise, l.razorpay_payment_id]), [[b.total_paise, 'pay_J1']]);
  const v = (await one(db, 'select public.guest_booking($1, $2) v', [b.code, b.access_token])).v;
  assert.equal(v.refund.amount_paise, b.total_paise);
});

test('part paid, cancelled, then the rest arrives: every rupee has a refund line; flags are added', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_K1', 100);
  await cancel(db, b);
  await pay(db, b, 'pay_K2', b.total_paise - 100);
  const sum = (await one(db, `select sum(amount_paise)::int s from refunds where booking_id = $1 and status = 'pending'`, [b.id])).s;
  assert.equal(sum, b.total_paise);
  assert.equal((await row(db, b)).needs_attention, 'amount_mismatch + paid_after_cancel');
  const v = (await one(db, 'select public.guest_booking($1, $2) v', [b.code, b.access_token])).v;
  assert.equal(v.refund.amount_paise, b.total_paise);
});

test('a booking more than a year ahead is refused', async () => {
  const db = await freshDb();
  await assert.rejects(asServer(db, (tx) => tx.query(
    `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, 2)`,
    [ID.riverbend, day(400), day(401), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE })])), /too_far_ahead/);
});

const ev = (db, id, rz, ok) => asServer(db, async (tx) => (await one(tx, 'select public.refund_event($1, $2, $3) v', [id, rz, ok])).v);

test('a timed-out send blocks "paid by hand" for 30 minutes', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_L1', b.total_paise);
  const rf = await cancel(db, b);
  await one(db, 'select * from public.claim_refund_send($1)', [rf.id]);
  await one(db, 'select * from public.mark_refund_processed($1, null, false)', [rf.id]);
  await assert.rejects(db.query(`select * from public.mark_refund_manual($1, 'cash')`, [rf.id]), /refund_may_have_gone/);
  await db.query(`update refunds set processed_at = now() - interval '31 minutes' where id = $1`, [rf.id]);
  assert.equal((await one(db, `select * from public.mark_refund_manual($1, 'cash')`, [rf.id])).status, 'processed');
});

test('Razorpay refunding a line already paid (by hand or another id) flags a double refund, alerting once', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_M1', b.total_paise);
  const rf = await cancel(db, b);
  await one(db, `select * from public.mark_refund_manual($1, 'cash')`, [rf.id]);
  assert.equal((await ev(db, rf.id, 'rfnd_M1', true)).alert, 'double_refund');
  assert.equal((await ev(db, rf.id, 'rfnd_M1', true)).alert, null, 'a retry does not alert again');
  assert.equal((await row(db, b)).needs_attention, 'double_refund');

  const b2 = await pending(db);
  await pay(db, b2, 'pay_M2', b2.total_paise);
  const rf2 = await cancel(db, b2);
  await one(db, 'select * from public.claim_refund_send($1)', [rf2.id]);
  await one(db, `select * from public.mark_refund_processed($1, 'rfnd_M2a', true)`, [rf2.id]);
  const e = await ev(db, rf2.id, 'rfnd_M2b', true);
  assert.equal(e.alert, 'double_refund');
  assert.equal(e.order_id, `order_${b2.code}`);
});

test('a "failed" event never frees a send that is still running', async () => {
  const db = await freshDb();
  const b = await pending(db);
  await pay(db, b, 'pay_N1', b.total_paise);
  const rf = await cancel(db, b);
  await one(db, 'select * from public.claim_refund_send($1)', [rf.id]);
  await ev(db, rf.id, 'rfnd_N1', false);
  await assert.rejects(db.query('select * from public.claim_refund_send($1)', [rf.id]), /refund_being_sent/);
});

test('flags: add_flag never repeats a warning', async () => {
  const db = await freshDb();
  assert.equal((await one(db, `select public.add_flag(null, 'a') v`)).v, 'a');
  assert.equal((await one(db, `select public.add_flag('a + b', 'b') v`)).v, 'a + b');
  assert.equal((await one(db, `select public.add_flag('a', 'b') v`)).v, 'a + b');
});

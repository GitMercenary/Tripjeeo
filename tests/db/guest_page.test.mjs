// 0021: booking page + receipt data after cancel/refund, check order, bike days, messages by code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, asServer, day } from './helpers.mjs';

const PHONE = '+919811112299';
async function paidBooking(db, nights = 2) {
  const b = await asServer(db, (tx) => one(tx,
    `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [ID.riverbend, day(30), day(30 + nights), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE }), 2]));
  await db.query(`update bookings set razorpay_order_id = $2 where id = $1`, [b.id, `order_${b.code}`]);
  await asServer(db, (tx) => tx.query('select public.confirm_booking_payment($1, $2, $3)', [`order_${b.code}`, `pay_TEST${b.code.replace(/\D/g, '')}`, b.total_paise]));
  return b;
}
const view = async (db, b) => (await one(db, 'select public.guest_booking($1, $2) v', [b.code, b.access_token])).v;
const cancelAsk = async (db, b, reason, token = b.access_token) =>
  (await asServer(db, (tx) => one(tx, 'select public.guest_request_cancel($1, $2, $3) r', [b.code, token, reason]))).r;
const ask = async (db, b, kind, details) =>
  (await one(db, 'select public.guest_add_request($1, $2, $3, $4::jsonb) r', [b.code, b.access_token, kind, JSON.stringify(details)])).r;

test('guest_booking: payment date, short payment id and phone; still paid after a cancel request', async () => {
  const db = await freshDb();
  const b = await paidBooking(db);
  const v = await view(db, b);
  assert.ok(v.paid_at, 'payment date');
  assert.equal(v.payment_ref.length <= 8, true);
  assert.equal(v.guest_phone, PHONE);
  assert.equal(v.refund, null);
  assert.equal(await cancelAsk(db, b, 'plans changed'), 'ok');
  const after = await view(db, b);
  assert.equal(after.status, 'cancel_requested');
  assert.equal(after.paid_paise, b.total_paise, 'still paid');
});

test('guest_booking: shows the refund after the owner cancels', async () => {
  const db = await freshDb();
  const b = await paidBooking(db);
  await db.query(`select * from public.cancel_booking($1, 'full', 'guest asked')`, [b.id]);
  const v = await view(db, b);
  assert.equal(v.status, 'cancelled');
  assert.equal(v.refund.amount_paise, b.total_paise);
  assert.equal(v.refund.status, 'pending');
});

test('guest_request_cancel: wrong link → not_found even with no reason; repeat → already_requested', async () => {
  const db = await freshDb();
  const b = await paidBooking(db);
  assert.equal(await cancelAsk(db, b, '', '00000000-0000-4000-8000-000000000000'), 'not_found');
  assert.equal(await cancelAsk(db, b, ''), 'bad_reason');
  assert.equal(await cancelAsk(db, b, 'ok'), 'ok');
  assert.equal(await cancelAsk(db, b, ''), 'already_requested');
});

test('guest_add_request: fields checked first, bike days within the stay, closed after a cancel request', async () => {
  const db = await freshDb();
  const b = await paidBooking(db, 2); // 2 nights → bike for up to 3 days
  assert.equal(await ask(db, b, 'bike', { bikes: 1, days: 4 }), 'bad_days');
  assert.equal(await ask(db, b, 'bike', { bikes: 1, days: 3 }), 'ok');
  assert.equal(await ask(db, b, 'bike', { bikes: 0, days: 1 }), 'bad_bikes', 'bad field before already_requested');
  assert.equal(await ask(db, b, 'bike', { bikes: 1, days: 1 }), 'already_requested');
  assert.equal(await cancelAsk(db, b, 'plans changed'), 'ok');
  assert.equal(await ask(db, b, 'car', { seats: 5, from: 'Hubli' }), 'cancel_requested');
});

test('notify data: by code and by id; refund amount ignores ₹0 lines', async () => {
  const db = await freshDb();
  const b = await paidBooking(db);
  const byCode = (await one(db, 'select public.notify_data_by_code($1) d', [b.code])).d;
  assert.equal(byCode.code, b.code);
  assert.equal(byCode.guest.phone, PHONE);
  assert.equal((await one(db, 'select public.notify_data_by_code($1) d', [b.id])).d, null, 'an id is not a code');
  await db.query(`select * from public.cancel_booking($1, 'full', 'guest asked')`, [b.id]);
  await db.query(`insert into public.refunds (booking_id, kind, amount_paise, reason, status) values ($1, 'none', 0, 'later note', 'not_applicable')`, [b.id]);
  const byId = (await one(db, 'select public.notify_data_by_id($1) d', [b.id])).d;
  assert.equal(byId.refund_paise, b.total_paise, 'the real refund, not the newer ₹0 line');
  assert.equal(byId.refund_status, 'pending', 'not sent yet → the message must not promise the money');
  const rid = (await one(db, `select id from public.refunds where booking_id = $1 and amount_paise > 0`, [b.id])).id;
  assert.equal((await one(db, 'select public.refund_booking_id($1) b', [rid])).b, b.id);
  assert.equal((await view(db, b)).refund.amount_paise, b.total_paise);
});

test('receipt data: a guest who paid after the room was taken still counts as paid', async () => {
  const db = await freshDb();
  const b = await asServer(db, (tx) => one(tx,
    `select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [ID.riverbend, day(30), day(31), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]), JSON.stringify({ full_name: 'Test Guest', phone: PHONE }), 2]));
  await db.query(`update bookings set needs_attention = 'paid_no_room', paid_paise = total_paise, paid_at = now() where id = $1`, [b.id]);
  const v = await view(db, b);
  assert.equal(v.status, 'pending_payment');
  assert.ok(v.paid_paise > 0 && v.paid_at, 'receipt page shows it (wasPaid: paid_paise > 0)');
});

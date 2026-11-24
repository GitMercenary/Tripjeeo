// "Send refund now": the claim makes sure one refund row is sent once, and only by the owner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rejects, asUser } from './helpers.mjs';

const PRIYA = '44444444-4444-4444-8444-000000000001'; // Riverbend, paid

async function pendingRefund() {
  const db = await freshDb();
  const r = await one(db, `select * from public.cancel_booking($1, 'full', 'guest asked')`, [PRIYA]);
  await db.query(`update refunds set status = 'pending', razorpay_payment_id = 'pay_TEST1' where id = $1`, [r.id]);
  return { db, id: r.id };
}
const claim = (q, id) => one(q, 'select * from public.claim_refund_send($1)', [id]);

test('refund send: a second claim is refused while the first is sending (no double refund)', async () => {
  const { db, id } = await pendingRefund();
  const first = await asUser(db, ID.owner, (tx) => claim(tx, id));
  assert.ok(first.send_started_at);
  await rejects(asUser(db, ID.owner, (tx) => claim(tx, id)), 'refund_being_sent');
});

test('refund send: once sent it cannot be sent again; after a failure it can', async () => {
  const { db, id } = await pendingRefund();
  await claim(db, id);
  await db.query(`select public.mark_refund_processed($1, null, false)`, [id]);
  const again = await claim(db, id); // failed → claim released, owner may retry
  assert.equal(again.status, 'failed');
  await db.query(`select public.mark_refund_processed($1, 'rfnd_TEST1', true)`, [id]);
  await rejects(claim(db, id), 'refund_already_sent');
});

test('refund send: a stuck claim (over 10 min) can be taken again', async () => {
  const { db, id } = await pendingRefund();
  await claim(db, id);
  await db.query(`update refunds set send_started_at = now() - interval '11 minutes' where id = $1`, [id]);
  assert.ok(await claim(db, id));
});

test('refund send: only the owner; nothing to send without an online payment', async () => {
  const { db, id } = await pendingRefund();
  await rejects(asUser(db, ID.staff, (tx) => claim(tx, id)), 'forbidden');
  await db.query(`update refunds set razorpay_payment_id = null where id = $1`, [id]);
  await rejects(claim(db, id), 'refund_not_sendable');
});

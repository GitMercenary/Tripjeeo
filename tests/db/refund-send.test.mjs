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

// ---- Razorpay's webhook: refund.processed / refund.failed update the line (apply_refund_event)
const event = (q, id, rfnd, ok) => one(q, 'select * from public.apply_refund_event($1, $2, $3)', [id, rfnd, ok]);

test('refund webhook: processed → sent; repeats and a late failed change nothing; failed on a pending line → Send comes back', async () => {
  const { db, id } = await pendingRefund();
  let r = await event(db, id, 'rfnd_A', true);
  assert.equal(r.status, 'processed');
  assert.equal(r.razorpay_refund_id, 'rfnd_A');
  r = await event(db, id, 'rfnd_A', true);
  assert.equal(r.status, 'processed');
  r = await event(db, id, 'rfnd_A', false);
  assert.equal(r.status, 'processed', 'money already went: a late failed never undoes it');
  const other = await pendingRefund();
  r = await event(other.db, other.id, 'rfnd_B', false);
  assert.equal(r.status, 'failed');
  assert.ok(await claim(other.db, other.id)); // owner may send again
});

test('refund webhook: "processed" fixes a line we marked failed after a timeout', async () => {
  const { db, id } = await pendingRefund();
  await claim(db, id);
  await db.query(`select public.mark_refund_processed($1, null, false)`, [id]); // timeout → failed
  const r = await event(db, null, 'rfnd_A', true).catch(() => null); // unknown by rfnd id alone
  assert.equal(r?.id ?? null, null);
  const fixed = await event(db, id, 'rfnd_A', true); // found by our id (receipt)
  assert.equal(fixed.status, 'processed');
  await rejects(claim(db, id), 'refund_already_sent');
});

test('refund webhook: a late "failed" about an older try never undoes the newer sent refund', async () => {
  const { db, id } = await pendingRefund();
  await event(db, id, 'rfnd_OLD', false);
  await event(db, id, 'rfnd_NEW', true);
  const r = await event(db, id, 'rfnd_OLD', false);
  assert.equal(r.status, 'processed');
  assert.equal(r.razorpay_refund_id, 'rfnd_NEW');
  // also found by Razorpay's id alone
  assert.equal((await event(db, null, 'rfnd_NEW', true)).id, id);
});

test('refund send: a timeout "failed" mark never overwrites a refund the webhook already confirmed', async () => {
  const { db, id } = await pendingRefund();
  await claim(db, id);
  await event(db, id, 'rfnd_A', true); // webhook came first
  const r = await one(db, `select * from public.mark_refund_processed($1, null, false)`, [id]);
  assert.equal(r.status, 'processed');
  assert.equal(r.razorpay_refund_id, 'rfnd_A');
});

test('refund: claim released when the Razorpay check failed; webhook step is server-only', async () => {
  const { db, id } = await pendingRefund();
  await claim(db, id);
  await db.query('select public.release_refund_claim($1)', [id]);
  assert.ok(await claim(db, id));
  await rejects(asUser(db, ID.owner, (tx) => event(tx, id, 'rfnd_A', true)), 'permission denied');
});

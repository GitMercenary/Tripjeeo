import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rejects, asUser, day } from './helpers.mjs';

const free = async (db, rt, a, b) => (await one(db, 'select public.available_rooms($1,$2,$3) n', [rt, a, b])).n;
const OP = 'bbbbbbbb-0000-4000-8000-000000000001';

test('walk-in block is idempotent on client_op_id (outbox replay)', async () => {
  const db = await freshDb();
  const make = () => asUser(db, ID.recRiverbend, (tx) =>
    one(tx, `select * from public.create_block($1, $2, $3, $4, 2, 'Kiran', null, null, now())`, [OP, ID.riverView, day(5), day(6)]));
  const a = await make();
  const b = await make();
  const c = await make();
  assert.equal(a.id, b.id);
  assert.equal(b.id, c.id);
  assert.equal((await one(db, 'select count(*)::int n from blocks where client_op_id = $1', [OP])).n, 1);
  assert.equal(await free(db, ID.riverView, day(5), day(6)), 6, '8 − 2, counted once');
  assert.equal(a.created_by, ID.recRiverbend);
});

test('online block over capacity fails; offline replay over capacity is kept as a conflict for Sadik', async () => {
  const db = await freshDb();
  await rejects(db.query('select public.create_block(gen_random_uuid(), $1, $2, $3, 9)', [ID.riverView, day(5), day(6)]), 'not_available');
  const r = await one(db, `select * from public.create_block(gen_random_uuid(), $1, $2, $3, 9, null, null, null, now() - interval '20 min')`,
    [ID.riverView, day(5), day(6)]);
  assert.equal(r.conflict, true);
  assert.equal(await free(db, ID.riverView, day(5), day(6)), 0, 'never below zero');
  const log = await one(db, `select action from audit_log where entity = 'blocks' and entity_id = $1`, [r.id]);
  assert.equal(log.action, 'block.conflict');
});

test('release: reception = own block, same day; others need owner + reason', async () => {
  const db = await freshDb();
  const blk = await asUser(db, ID.recRiverbend, (tx) =>
    one(tx, 'select * from public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ID.tent, day(2), day(3)]));

  await rejects(asUser(db, ID.recRiverbend2, (tx) => tx.query('select public.release_block($1)', [blk.id])), 'forbidden');
  await rejects(asUser(db, ID.recKali, (tx) => tx.query('select public.release_block($1)', [blk.id])), 'forbidden');

  // yesterday's block: reception can't release it
  const old = await asUser(db, ID.recRiverbend, (tx) =>
    one(tx, 'select * from public.create_block(gen_random_uuid(), $1, $2, $3, 1)', [ID.tent, day(4), day(5)]));
  await db.query(`update blocks set created_at = now() - interval '2 days' where id = $1`, [old.id]);
  await rejects(asUser(db, ID.recRiverbend, (tx) => tx.query('select public.release_block($1)', [old.id])), 'forbidden');

  const rel = await asUser(db, ID.recRiverbend, (tx) => one(tx, 'select * from public.release_block($1)', [blk.id]));
  assert.ok(rel.released_at);
  assert.equal(await free(db, ID.tent, day(2), day(3)), 6);

  await rejects(asUser(db, ID.owner, (tx) => tx.query('select public.release_block($1)', [old.id])), 'reason_required');
  const r2 = await asUser(db, ID.owner, (tx) => one(tx, `select * from public.release_block($1, 'guest left early')`, [old.id]));
  assert.equal(r2.release_reason, 'guest left early');
});

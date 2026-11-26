import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freshDb, ID, one, rows, asServer, asUser, rejects, day } from './helpers.mjs';

// Made-up data only. Admin edits a booking's guest details (0031) and the sheet is told.
const SHEET = 'TEST_SHEET_ID_0000000000000';
async function booking(db, order, confirm = true) {
  await db.query('update public.hotels set availability_sheet = $1 where id = $2', [SHEET, ID.riverbend]);
  const b = await asServer(db, (tx) => one(tx, 'select * from public.create_pending_booking($1, $2, $3, $4::jsonb, $5::jsonb, $6)',
    [ID.riverbend, day(30), day(32), JSON.stringify([{ room_type_id: ID.riverView, rooms: 1 }]),
     JSON.stringify({ full_name: 'Test Guest', phone: '+919811111188' }), 2]));
  if (confirm) {
    await db.query('update public.bookings set razorpay_order_id = $1 where id = $2', [order, b.id]);
    await asServer(db, (tx) => one(tx, 'select public.confirm_booking_payment($1, $2, $3) r', [order, `pay_${order}`, b.total_paise]));
  }
  return b;
}
const edit = (db, id, p, who = ID.owner) => asUser(db, who, (tx) => one(tx, 'select public.admin_edit_guest($1, $2::jsonb) r', [id, JSON.stringify(p)]));
const good = { full_name: 'New  Name', phone: '+919876543210', email: 'a@b.co', adults: 2, children: 0, arrival_window: 'After 8 pm', notes: 'Late' };

test('edits the guest and booking, and queues one sheet edit that is handed out once', async () => {
  const db = await freshDb();
  const b = await booking(db, 'order_eg1');
  const r = await edit(db, b.id, good);
  assert.equal(r.r.sheet, true);
  const g = await one(db, 'select g.full_name, g.phone, g.email, b.adults, b.arrival_window, b.notes from public.bookings b join public.guests g on g.id = b.guest_id where b.id = $1', [b.id]);
  assert.deepEqual({ ...g }, { full_name: 'New Name', phone: '+919876543210', email: 'a@b.co', adults: 2, arrival_window: 'After 8 pm', notes: 'Late' });
  const q = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim(20) j'));
  assert.ok(q.j.some((j) => j.kind === 'book'));
  // the first job (book) is working: the edit waits for it
  assert.ok(!q.j.some((j) => j.kind === 'edit'));
  const w = await rows(db, 'select kind, status from public.sheet_writes order by kind');
  assert.deepEqual(w.map((x) => x.kind), ['book', 'edit']);
  // editing again re-queues the edit (not a second row)
  await edit(db, b.id, { ...good, full_name: 'Third Name' });
  assert.equal((await rows(db, "select 1 from public.sheet_writes where kind = 'edit'")).length, 1);
  const done = q.j.find((j) => j.kind === 'book');
  await asServer(db, (tx) => tx.query('select public.sheet_job_done($1, true, null, $2)', [done.id, done.claimed]));
  const q2 = await asServer(db, (tx) => one(tx, 'select public.sheet_jobs_claim(20) j'));
  const e = q2.j.find((j) => j.kind === 'edit');
  assert.equal(e.guest_name, 'Third Name');
});

test('rejects bad details, too many guests, non-owners and inactive bookings', async () => {
  const db = await freshDb();
  const b = await booking(db, 'order_eg2');
  await rejects(edit(db, b.id, { ...good, phone: '12345' }), 'bad_phone');
  await rejects(edit(db, b.id, { ...good, full_name: 'A' }), 'bad_name');
  await rejects(edit(db, b.id, { ...good, email: 'nope' }), 'bad_email');
  await rejects(edit(db, b.id, { ...good, adults: 0 }), 'bad_guests');
  await rejects(edit(db, b.id, { ...good, adults: 40, children: 40 }), 'too_many_guests');
  await rejects(edit(db, b.id, good, ID.staff), 'forbidden');
  await asUser(db, ID.owner, (tx) => tx.query(`select public.cancel_booking($1, 'none', 'Test')`, [b.id]));
  await rejects(edit(db, b.id, good), 'not_editable');
  const db2 = await freshDb();
  const p = await booking(db2, 'x', false);
  await rejects(edit(db2, p.id, good), 'not_editable'); // not paid yet
});

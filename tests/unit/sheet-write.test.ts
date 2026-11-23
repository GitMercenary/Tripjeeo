import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBooking, planCancel, onlineText, isBookingBox, readGrids, stayMonths, type GridTab } from '../../src/lib/grid.ts';

// Made-up hotel. Days 14-16 December, three Deluxe rooms and one Premium cottage.
const rooms = [{ name: 'Deluxe room', room_count: 3 }, { name: 'Premium cottage', room_count: 1 }];
const dec = (): GridTab => ({
  name: 'December 2026',
  cells: [
    ['DATE', 14, 15, 16],
    ['Deluxe room 1', 'Walk-in', '', ''],
    ['Deluxe room 2', '', '', ''],
    ['Deluxe room 3', '', '', 'Agent'],
    ['Premium cottage 1', '', '', ''],
  ],
});
const jan = (): GridTab => ({ name: 'January 2027', cells: [['DATE', 1, 2], ['Deluxe room 1', '', ''], ['Deluxe room 2', '', ''], ['Deluxe room 3', '', '']] });
const booking = (o: Partial<Parameters<typeof planBooking>[2]> = {}) =>
  ({ code: 'TEST-0001', guest: 'Test Guest', guests: 2, check_in: '2026-12-14', check_out: '2026-12-16', rooms: [{ name: 'Deluxe room', rooms: 1 }], ...o });
const apply = (tabs: GridTab[], writes: { tab: string; row: number; col: number; value: string }[]) => {
  for (const w of writes) tabs.find((t) => t.name === w.tab)!.cells[w.row][w.col] = w.value;
};

test('the box text starts with ONLINE, so Sync never counts the booking twice', () => {
  assert.equal(onlineText(booking()), 'ONLINE · TEST-0001 · Test Guest · 2 guests');
  assert.equal(onlineText(booking({ guests: 1 })), 'ONLINE · TEST-0001 · Test Guest · 1 guest');
  assert.ok(isBookingBox('ONLINE · TEST-0001 · Test Guest · 2 guests', 'test-0001'));
  assert.ok(!isBookingBox('ONLINE · TEST-00012 · X', 'TEST-0001'), 'a longer code is another booking');
  assert.ok(!isBookingBox('TEST-0001 walk-in', 'TEST-0001'), 'only boxes the website wrote');
  const tab = dec();
  apply([tab], planBooking([tab], rooms, booking()).writes);
  assert.deepEqual(readGrids([tab], rooms).nights.map((n) => `${n.night}:${n.taken}`).sort(), ['2026-12-14:1', '2026-12-16:1'], 'only walk-in and agent counted');
});

test('one free room for the whole stay, never over a filled box', () => {
  const tab = dec();
  const { writes, problems } = planBooking([tab], rooms, booking());
  assert.deepEqual(problems, []);
  assert.deepEqual(writes.map((w) => [w.row, w.col]), [[2, 1], [2, 2]], 'Deluxe room 2 on the 14th and 15th (room 1 has a walk-in)');
});

test('two rooms on a stay with no single free row: any free box each night', () => {
  const tab = dec();
  tab.cells[2][2] = 'Repair'; // Deluxe room 2 busy on the 15th
  const { writes, problems } = planBooking([tab], rooms, booking({ rooms: [{ name: 'Deluxe room', rooms: 2 }] }));
  assert.deepEqual(problems, []);
  assert.equal(writes.length, 4);
  for (const w of writes) assert.equal(String(tab.cells[w.row][w.col]), '', 'only empty boxes');
  assert.equal(new Set(writes.map((w) => `${w.row}|${w.col}`)).size, 4, 'never the same box twice');
});

test('running it again writes nothing new (the boxes are already there, even if the hotel moved them)', () => {
  const tab = dec();
  apply([tab], planBooking([tab], rooms, booking()).writes);
  assert.deepEqual(planBooking([tab], rooms, booking()).writes, []);
  // The hotel moved the 15th to Deluxe room 3: still counted as written.
  tab.cells[3][2] = tab.cells[2][2]; tab.cells[2][2] = '';
  assert.deepEqual(planBooking([tab], rooms, booking()).writes, []);
});

test('a stay across two months writes into both tabs', () => {
  const tabs = [{ ...dec(), cells: [['DATE', 31], ['Deluxe room 1', ''], ['Deluxe room 2', ''], ['Deluxe room 3', '']] }, jan()];
  const { writes, problems } = planBooking(tabs, rooms, booking({ check_in: '2026-12-31', check_out: '2027-01-02' }));
  assert.deepEqual(problems, []);
  assert.deepEqual(writes.map((w) => `${w.tab}:${w.row}:${w.col}`), ['December 2026:1:1', 'January 2027:1:1'], 'Deluxe room 1 both nights');
  assert.deepEqual(stayMonths('2026-12-31', '2027-01-02'), ['December 2026', 'January 2027']);
});

test('what cannot be written is said plainly, the rest is still written', () => {
  const full = dec();
  for (const r of [1, 2, 3]) full.cells[r][1] = 'Wedding';
  const a = planBooking([full], rooms, booking());
  assert.deepEqual(a.problems, ['Deluxe room has no free box on 2026-12-14 (the sheet is full)']);
  assert.equal(a.writes.length, 1, 'the 15th is still written');
  const b = planBooking([dec()], rooms, booking({ check_in: '2026-12-16', check_out: '2026-12-18' }));
  assert.ok(b.problems.some((p) => p.includes('no column for 17 December 2026')));
  const c = planBooking([dec()], rooms, booking({ check_in: '2027-03-01', check_out: '2027-03-02' }));
  assert.deepEqual(c.problems, ['no "March 2027" tab']);
});

test('cancel finds every box of the booking, wherever it was moved, and nothing else', () => {
  const tab = dec();
  apply([tab], planBooking([tab], rooms, booking()).writes);
  tab.cells[4][3] = 'ONLINE · TEST-0002 · Other Guest · 2 guests';
  tab.cells[3][1] = tab.cells[2][1]; tab.cells[2][1] = ''; // moved by the hotel
  const notes: GridTab = { name: 'Bookings', cells: [['TEST-0001', 'ONLINE · TEST-0001']] };
  assert.deepEqual(planCancel([tab, notes], 'TEST-0001'), [{ tab: 'December 2026', row: 2, col: 2 }, { tab: 'December 2026', row: 3, col: 1 }]);
});

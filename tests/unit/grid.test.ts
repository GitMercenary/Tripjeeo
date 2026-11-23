import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readGrid, readGrids, tabMonth } from '../../src/lib/grid.ts';

// Made-up names only.
const rooms = [
  { name: 'Deluxe room', room_count: 3 },
  { name: 'Premium cottage', room_count: 2 },
  { name: 'Dormitory (8 beds)', room_count: 1 },
];
const grid = (rows: unknown[][]) => ({ name: 'December 2026', cells: rows });
const count = (r: ReturnType<typeof readGrid>, room: string, night: string) => r.nights.find((n) => n.room === room && n.night === night)?.taken ?? 0;

test('tabMonth reads month tabs and skips other tabs', () => {
  assert.deepEqual(tabMonth('December 2026'), { year: 2026, month: 12 });
  assert.deepEqual(tabMonth('Feb 2027'), { year: 2027, month: 2 });
  assert.deepEqual(tabMonth(' sept-27 '), { year: 2027, month: 9 });
  assert.equal(tabMonth('Bookings'), null);
  assert.equal(tabMonth('How to use'), null);
  assert.equal(tabMonth('Foo 2026'), null);
});

test('counts filled boxes per room type per night', () => {
  const r = readGrid(grid([
    ['Test Resort · December 2026'],
    ['DATE', 1, 2, 3],
    ['DAY', 'Tue', 'Wed', 'Thu'],
    ['Deluxe room available', 2, 1, 3],
    ['Deluxe Room 1', 'Test Guest A', 'Test Guest A', ''],
    ['Deluxe Room 2', '', 'Agent booking', ''],
    ['Deluxe Room 3', '', '   ', ''],
    ['Premium Cottage 1', '', '', 'Maintenance'],
    ['Premium Cottage 2', '', '', 'Maintenance'],
    ['Dormitory 8 beds', 'Test Group', '', ''],
  ]), rooms);
  assert.deepEqual(r.warnings, []);
  assert.equal(count(r, 'Deluxe room', '2026-12-01'), 1);
  assert.equal(count(r, 'Deluxe room', '2026-12-02'), 2);
  assert.equal(count(r, 'Deluxe room', '2026-12-03'), 0);
  assert.equal(count(r, 'Premium cottage', '2026-12-03'), 2);
  assert.equal(count(r, 'Dormitory (8 beds)', '2026-12-01'), 1);
  assert.equal(r.nights.length, 4);
  // What is written in the boxes is never kept.
  assert.equal(JSON.stringify(r).includes('Test Guest'), false);
});

test('boxes the website wrote (ONLINE …) are not counted again', () => {
  const r = readGrid(grid([
    ['DATE', 1, 2],
    ['Deluxe room 1', 'ONLINE · TEST-0001 · Test Guest', 'online · TEST-0001'],
    ['Deluxe room 2', 'Test walk-in', ''],
  ]), [{ name: 'Deluxe room', room_count: 2 }]);
  assert.equal(count(r, 'Deluxe room', '2026-12-01'), 1);
  assert.equal(count(r, 'Deluxe room', '2026-12-02'), 0);
});

test('the tab name wins when the DATE row is for another year', () => {
  // 45992 = 1-Dec-2025 as a spreadsheet date number.
  const r = readGrid(grid([['DATE', 45992, 45993], ['Deluxe room 1', 'x', ''], ['Deluxe room 2'], ['Deluxe room 3'], ['Premium cottage 1'], ['Premium cottage 2'], ['Dormitory (8 beds)']]), rooms);
  assert.equal(count(r, 'Deluxe room', '2026-12-01'), 1);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /another month or year/);
});

test('reads dates written as text', () => {
  const r = readGrid(grid([['DATE', '2026-12-05', '6 Dec', '07/12/2026', 'Tue 8'], ['Deluxe room 1', 'a', 'b', 'c', 'd']]), [{ name: 'Deluxe room', room_count: 1 }]);
  assert.deepEqual(r.nights.map((n) => n.night).sort(), ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']);
  assert.deepEqual(r.warnings, []);
});

test('warns about rows that are not rooms, wrong row counts and bad days', () => {
  const r = readGrid({ name: 'November 2026', cells: [
    ['DATE', 30, 31, 30],
    ['Conference hall', 'Wedding', '', ''],
    ['Garden', '', '', ''],
    ['Deluxe room 1', 'x', 'x', 'x'],
  ] }, [{ name: 'Deluxe room', room_count: 2 }]);
  assert.equal(count(r, 'Deluxe room', '2026-11-30'), 1);
  assert.equal(r.nights.length, 1);
  assert.equal(r.warnings.length, 4);
  assert.ok(r.warnings.some((w) => /day 31 is not in this month/.test(w)));
  assert.ok(r.warnings.some((w) => /day 30 is there twice/.test(w)));
  assert.ok(r.warnings.some((w) => /"Conference hall" is not a room/.test(w)));
  assert.ok(r.warnings.some((w) => /Deluxe room has 1 row\(s\) here but the Rooms tab says 2/.test(w)));
});

test('a tab with no DATE row or a bad name is reported, not guessed', () => {
  assert.match(readGrid({ name: 'December 2026', cells: [['Deluxe room 1', 'x']] }, rooms).warnings[0], /no row starts with DATE/);
  assert.match(readGrid({ name: 'Sheet7', cells: [['DATE', 1]] }, rooms).warnings[0], /month and year/);
});

test('readGrids joins the month tabs and skips the rest', () => {
  const one = [{ name: 'Deluxe room', room_count: 1 }];
  const r = readGrids([
    { name: 'How to use', cells: [['Type a name to mark a room as taken']] },
    { name: 'December 2026', cells: [['DATE', 31], ['Deluxe room 1', 'x']] },
    { name: 'January 2027', cells: [['DATE', 1], ['Deluxe room 1', 'y']] },
    { name: 'Jan 2027', cells: [['DATE', 2], ['Deluxe room 1', 'z']] },
    { name: 'Bookings', cells: [['Code', 'Status']] },
  ], one);
  assert.deepEqual(r.nights.map((n) => n.night), ['2026-12-31', '2027-01-01']);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /there twice/);
});

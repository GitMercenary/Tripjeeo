import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlineText, planBooking, planCancel, stayMonths, tabMonth, type GridTab } from '../../src/lib/grid.ts';
import { writeBooking, writeCancel, writeEdit, type Job, type SheetApi } from '../../src/lib/sheetJobs.ts';

// A tiny in-memory Google sheet.
function fake(tabs: Record<string, unknown[][]>) {
  const ids: Record<string, number> = {};
  let n = 1;
  const idOf = (t: string) => (ids[t] ??= n++);
  Object.keys(tabs).forEach(idOf);
  const col = (c: number) => String.fromCharCode(65 + c);
  const ref = (tab: string, r: number, c: number) => `${tab}!${col(c)}${r + 1}`;
  const parse = (x: string) => { const [t, a] = x.split('!'); return { t, c: a.charCodeAt(0) - 65, r: Number(a.slice(1)) - 1 }; };
  const tabOf = (id: number) => Object.keys(ids).find((k) => ids[k] === id)!;
  const api: SheetApi = {
    tabInfo: async () => Object.keys(tabs).map((name) => ({ name, tabId: idOf(name) })),
    readTabs: async (_i, names) => names.map((name) => ({ name, cells: (tabs[name] ?? []).map((r) => [...(r ?? [])]) as GridTab['cells'] })),
    writeCells: async (_i, cells) => { for (const w of cells) { const p = parse(w.ref); (tabs[p.t][p.r] ??= [])[p.c] = w.value; } },
    clearCells: async (_i, refs) => { for (const x of refs) { const p = parse(x); tabs[p.t][p.r][p.c] = ''; } },
    appendRows: async (_i, tab, rows) => { (tabs[tab] ??= []).push(...rows.map((r) => r.map((v) => (typeof v === 'string' ? v.replace(/^'/, '') : v)))); },
    updateSheet: async (_i, reqs) => {
      for (const q of reqs as any[]) {
        if (q.addSheet) { tabs[q.addSheet.properties.title] = []; idOf(q.addSheet.properties.title); }
        if (q.insertDimension) tabs[tabOf(q.insertDimension.range.sheetId)].splice(q.insertDimension.range.startIndex, 0, []);
        if (q.deleteDimension) tabs[tabOf(q.deleteDimension.range.sheetId)].splice(q.deleteDimension.range.startIndex, 1);
      }
    },
    cellRef: ref, planBooking, planCancel, onlineText, stayMonths, tabMonth,
  };
  return { api, tabs };
}
const job = (o: Partial<Job> = {}): Job => ({
  id: 'j', kind: 'book', tries: 1, sheet: 's', hotel: 'H', code: 'TEST-0001', check_in: '2026-12-14', check_out: '2026-12-16',
  guests: 2, guest_name: 'Test Guest', phone: '9999999999', paid_paise: 840000, booked_on: '2026-11-01', cancelled_on: '2026-11-05',
  reason: 'plans', refund_paise: 420000, rooms: [{ name: 'Deluxe room', rooms: 1 }], hotel_rooms: [{ name: 'Deluxe room', room_count: 2 }], ...o,
});
const dec = () => ({ 'December 2026': [['DATE', 14, 15, 16], ['Deluxe room 1', '', '', ''], ['Deluxe room 2', '', '', '']] as unknown[][] });

test('book then cancel round trip; running twice writes once', async () => {
  const f = fake(dec());
  await writeBooking(f.api, job());
  await writeBooking(f.api, job());
  assert.equal(f.tabs.Bookings.length, 2, 'heading + one line');
  assert.match(String(f.tabs['December 2026'][1][1]), /^ONLINE · TEST-0001/);
  await writeCancel(f.api, job({ kind: 'cancel' }));
  await writeCancel(f.api, job({ kind: 'cancel' }));
  assert.equal(f.tabs['December 2026'][1][1], '');
  assert.equal(f.tabs.Bookings.length, 1, 'only the heading is left');
  assert.equal(f.tabs.Cancellations.length, 2, 'heading + one line');
});

test('a cancel for a booking that never reached the sheet records nothing', async () => {
  const f = fake(dec());
  await writeCancel(f.api, job({ kind: 'cancel' }));
  assert.equal(f.tabs.Cancellations, undefined);
});

test('a Bookings tab that lost its heading gets it back, and the cancel deletes the right row', async () => {
  const f = fake({ ...dec(), Bookings: [['TEST-0001', 'Confirmed'], ['OTHER-1', 'x']] });
  await writeCancel(f.api, job({ kind: 'cancel' }));
  assert.equal(f.tabs.Bookings.some((r) => r[0] === 'TEST-0001'), false);
  assert.equal(f.tabs.Bookings.some((r) => r[0] === 'OTHER-1'), true);
});

test('a box taken by someone else right after the write is planned again', async () => {
  const f = fake(dec());
  const real = f.api.writeCells;
  let once = true;
  f.api.writeCells = async (i, cells) => {
    await real(i, cells);
    if (once) { once = false; f.tabs['December 2026'][1][1] = 'Walk-in'; }
  };
  await writeBooking(f.api, job());
  const mine = f.tabs['December 2026'].flatMap((r) => r.slice(1)).filter((v) => String(v).startsWith('ONLINE'));
  assert.equal(mine.length, 2, 'both nights written');
  assert.equal(f.tabs['December 2026'][1][1], 'Walk-in');
});

test('editing the guest rewrites the boxes and the Bookings line, and a booking not in the sheet is left alone', async () => {
  const f = fake(dec());
  await writeBooking(f.api, job());
  await writeEdit(f.api, job({ kind: 'edit', guest_name: 'New Name', guests: 3, phone: '+919876543210' }));
  const boxes = f.tabs['December 2026'].flatMap((r) => r.slice(1)).filter((v) => String(v).startsWith('ONLINE'));
  assert.equal(boxes.length, 2);
  assert.ok(boxes.every((v) => v === 'ONLINE · TEST-0001 · New Name · 3 guests'));
  assert.deepEqual([f.tabs.Bookings[1][7], f.tabs.Bookings[1][8], f.tabs.Bookings[1][9]], ['New Name', '3', '+919876543210']);
  await writeEdit(f.api, job({ kind: 'edit', guest_name: 'New Name', guests: 3, phone: '+919876543210' })); // twice: same result
  assert.equal(f.tabs.Bookings.length, 2);
  const g = fake(dec());
  await writeEdit(g.api, job({ kind: 'edit' }));
  assert.equal(g.tabs.Bookings, undefined);
  assert.equal(g.tabs['December 2026'][1][1], '');
});

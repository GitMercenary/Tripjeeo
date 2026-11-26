// The Google-facing steps of writing an online booking into (or clearing it from) a hotel's own sheet.
// Pure: it only talks to the sheet through `SheetApi`, so tests can run it against an in-memory sheet. (sheetWrite.ts
// wires it to Google and the to-do list.) Only type imports, so tests can load this file directly.
import type { BoxWrite, GridRoom, GridTab, OnlineBooking } from '@/lib/grid';

export type Job = {
  id: string; kind: 'book' | 'cancel' | 'edit'; tries: number; claimed?: string; sheet: string | null; hotel: string;
  code: string; check_in: string; check_out: string; guests: number; guest_name: string; phone: string;
  paid_paise: number; booked_on: string; cancelled_on: string | null; reason: string | null; refund_paise: number | null;
  rooms: { name: string; rooms: number }[]; hotel_rooms: GridRoom[];
};
export type TabInfo = { name: string; tabId: number };

/** What the writer needs from Google and from the grid reader. The key is already inside the functions. */
export type SheetApi = {
  tabInfo(id: string): Promise<TabInfo[]>;
  readTabs(id: string, names: string[]): Promise<GridTab[]>;
  writeCells(id: string, cells: { ref: string; value: string }[]): Promise<void>;
  clearCells(id: string, refs: string[]): Promise<void>;
  appendRows(id: string, tab: string, rows: (string | number)[][]): Promise<void>;
  updateSheet(id: string, requests: unknown[]): Promise<void>;
  cellRef(tab: string, row: number, col: number): string;
  planBooking(tabs: GridTab[], rooms: GridRoom[], b: OnlineBooking): { writes: BoxWrite[]; problems: string[] };
  planCancel(tabs: GridTab[], code: string): Omit<BoxWrite, 'value'>[];
  onlineText(b: OnlineBooking): string;
  stayMonths(from: string, to: string): string[];
  tabMonth(name: string): { year: number; month: number } | null;
};

/** Something in the hotel's sheet the website can't fix itself (missing month tab, sheet full). */
export class SheetProblem extends Error {}

export const BOOKINGS = 'Bookings', CANCELS = 'Cancellations';
export const BOOK_HEAD = ['Booking code', 'Status', 'Room', 'Rooms', 'Check in', 'Check out', 'Nights', 'Guest name', 'Guests', 'Phone', 'Amount paid (Rs)', 'Booked on'];
export const CANCEL_HEAD = ['Booking code', 'Room', 'Rooms', 'Check in', 'Check out', 'Guest name', 'Phone', 'Amount paid (Rs)', 'Cancelled on', 'Reason', 'Refund (Rs)'];

// Lines are added as "typed" values so dates look like dates. Text gets a leading ' so it stays text: a guest name
// like "=IMPORTXML(…)" is never run as a formula.
export const text = (v: string | null | undefined) => `'${String(v ?? '').replace(/[\r\n]+/g, ' ').trim()}`;
const rupees = (paise: number | null | undefined) => Math.round(paise ?? 0) / 100;
const nights = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const same = (a: unknown, b: string) => String(a ?? '').trim().toUpperCase() === b.trim().toUpperCase();
const named = (tabs: TabInfo[], name: string) => tabs.find((t) => same(t.name, name));
const isEmptyRow = (r: unknown[] | undefined) => !r || r.every((c) => String(c ?? '').trim() === '');
/** A first line that is a booking (not a heading): "BK-2611-1001". */
const LOOKS_LIKE_CODE = /^[A-Z0-9]{2,8}-[A-Z0-9][A-Z0-9-]{2,}$/i;

/** The tabs this stay needs (by month, whatever the hotel typed: "Dec 2026" works too), plus the named extra tabs. */
function pick(api: SheetApi, info: TabInfo[], job: Job, extra: string[]) {
  const want = new Set(api.stayMonths(job.check_in, job.check_out).map((n) => { const m = api.tabMonth(n)!; return `${m.year}-${m.month}`; }));
  const months: string[] = [], seen = new Set<string>();
  for (const t of info) {
    const m = api.tabMonth(t.name);
    const k = m && `${m.year}-${m.month}`;
    if (k && want.has(k) && !seen.has(k)) { seen.add(k); months.push(t.name); }
  }
  return { months, extra: extra.map((n) => named(info, n)?.name).filter((n): n is string => !!n) };
}

/**
 * The Bookings / Cancellations tab with its heading line. A missing tab is added; a tab that has lost its heading
 * (an earlier try stopped half way, or it was made by hand) gets it back, without touching the owner's own headings.
 */
async function ensureTab(api: SheetApi, id: string, name: string, head: string[]): Promise<{ name: string; tabId: number; cells: unknown[][] }> {
  let info = await api.tabInfo(id);
  let t = named(info, name);
  if (!t) {
    await api.updateSheet(id, [{ addSheet: { properties: { title: name } } }]);
    info = await api.tabInfo(id);
    t = named(info, name);
    if (!t) throw new SheetProblem(`could not add the "${name}" tab`);
  }
  let cells = (await api.readTabs(id, [t.name]))[0]?.cells ?? [];
  const writeHead = () => api.writeCells(id, head.map((h, i) => ({ ref: api.cellRef(t!.name, 0, i), value: h })));
  const first = String(cells[0]?.[0] ?? '').trim();
  if (cells.every((r) => isEmptyRow(r))) {
    await writeHead();
  } else if (LOOKS_LIKE_CODE.test(first) && !same(first, head[0])) {
    // The first line is already a booking: push everything down and put the heading on top.
    await api.updateSheet(id, [{ insertDimension: { range: { sheetId: t.tabId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, inheritFromBefore: false } }]);
    await writeHead();
  } else {
    return { name: t.name, tabId: t.tabId, cells };
  }
  cells = (await api.readTabs(id, [t.name]))[0]?.cells ?? [];
  return { name: t.name, tabId: t.tabId, cells };
}

const ATTEMPTS = 3;

export async function writeBooking(api: SheetApi, job: Job) {
  const id = job.sheet!;
  const info = await api.tabInfo(id);
  const { months } = pick(api, info, job, []);
  const booking: OnlineBooking = { code: job.code, guest: job.guest_name, guests: job.guests, check_in: job.check_in, check_out: job.check_out, rooms: job.rooms };

  // Read the month tabs, pick free boxes, write, then read back. If another writer (or the owner) put something in the
  // same box a moment before, our text is not there any more: plan again with the fresh sheet (which now shows that box as taken).
  let problems: string[] = [];
  let settled = false;
  for (let attempt = 0; attempt < ATTEMPTS && !settled; attempt++) {
    const tabs = months.length ? await api.readTabs(id, months) : [];
    const plan = api.planBooking(tabs, job.hotel_rooms, booking);
    problems = plan.problems;
    if (!plan.writes.length) { settled = true; break; }
    await api.writeCells(id, plan.writes.map((w) => ({ ref: api.cellRef(w.tab, w.row, w.col), value: w.value })));
    const after = await api.readTabs(id, months);
    settled = plan.writes.every((w) => String(after.find((t) => t.name === w.tab)?.cells[w.row]?.[w.col] ?? '').trim() === w.value);
  }
  if (!settled) throw new SheetProblem('the boxes were taken by someone else while writing, will try again');

  const book = await ensureTab(api, id, BOOKINGS, BOOK_HEAD);
  if (!book.cells.some((r) => same(r?.[0], job.code))) {
    await api.appendRows(id, book.name, job.rooms.map((r, i) => [text(job.code), text('Confirmed'), text(r.name), r.rooms, job.check_in, job.check_out,
      nights(job.check_in, job.check_out), text(job.guest_name), job.guests, text(job.phone), i === 0 ? rupees(job.paid_paise) : '', job.booked_on]));
  }
  if (problems.length) throw new SheetProblem(problems.join('; '));
}

/** Guest details changed: rewrite the booking's boxes in the month tabs and its lines in "Bookings". Nothing is added or
 *  moved; a booking that is not in the sheet (never written, or cancelled meanwhile) is left alone. Safe to run twice. */
export async function writeEdit(api: SheetApi, job: Job) {
  const id = job.sheet!;
  const info = await api.tabInfo(id);
  const { months } = pick(api, info, job, []);
  const tabs = months.length ? await api.readTabs(id, months) : [];
  const value = api.onlineText({ code: job.code, guest: job.guest_name, guests: job.guests, check_in: job.check_in, check_out: job.check_out, rooms: job.rooms });
  const boxes = api.planCancel(tabs, job.code);
  const cells = boxes.map((c) => ({ ref: api.cellRef(c.tab, c.row, c.col), value }));

  const bookTab = named(info, BOOKINGS);
  if (bookTab) {
    const rows = (await api.readTabs(id, [bookTab.name]))[0]?.cells ?? [];
    const at = BOOK_HEAD.indexOf('Guest name');
    rows.forEach((r, i) => {
      if (!same(r?.[0], job.code)) return;
      cells.push({ ref: api.cellRef(bookTab.name, i, at), value: job.guest_name }, { ref: api.cellRef(bookTab.name, i, at + 1), value: String(job.guests) },
        { ref: api.cellRef(bookTab.name, i, at + 2), value: job.phone });
    });
  }
  if (cells.length) await api.writeCells(id, cells);
}

export async function writeCancel(api: SheetApi, job: Job) {
  const id = job.sheet!;
  const info = await api.tabInfo(id);
  const { months } = pick(api, info, job, []);
  const tabs = months.length ? await api.readTabs(id, months) : [];
  const boxes = api.planCancel(tabs, job.code);
  if (boxes.length) await api.clearCells(id, boxes.map((c) => api.cellRef(c.tab, c.row, c.col)));

  const readCells = async (name: string) => (await api.readTabs(id, [name]))[0]?.cells ?? [];
  const bookTab = named(info, BOOKINGS);
  const inBookings = bookTab ? (await readCells(bookTab.name)).some((r) => same(r?.[0], job.code)) : false;
  const cancelTab = named(info, CANCELS);
  const logged = cancelTab ? (await readCells(cancelTab.name)).some((r) => same(r?.[0], job.code)) : false;

  // First the Cancellations line, then remove from Bookings: stopping half way and retrying never loses the line.
  // A booking that never reached the sheet (no boxes, no line) is not recorded as cancelled.
  if (!logged && (boxes.length || inBookings)) {
    const tab = await ensureTab(api, id, CANCELS, CANCEL_HEAD);
    await api.appendRows(id, tab.name, job.rooms.map((r, i) => [text(job.code), text(r.name), r.rooms, job.check_in, job.check_out, text(job.guest_name),
      text(job.phone), i === 0 ? rupees(job.paid_paise) : '', job.cancelled_on ?? '', text(job.reason), i === 0 ? rupees(job.refund_paise) : '']));
  }

  // Rows are deleted by position, so read the Bookings tab again right before deleting: if the owner added or sorted
  // rows meanwhile, the positions are the fresh ones.
  if (bookTab && inBookings) {
    const fresh = await readCells(bookTab.name);
    const rows = fresh.flatMap((r, i) => (same(r?.[0], job.code) ? [i] : [])).sort((a, b) => b - a); // bottom first
    if (rows.length) {
      await api.updateSheet(id, rows.map((i) => ({ deleteDimension: { range: { sheetId: bookTab.tabId, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } })));
    }
  }
}

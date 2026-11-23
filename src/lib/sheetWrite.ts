import 'server-only';
import { rpc } from '@/lib/db';
import { env } from '@/lib/env';
import { appendRows, cellRef, clearCells, GoogleError, parseKey, readTabs, tabInfo, updateSheet, writeCells, type GoogleKey } from '@/lib/google';
import { planBooking, planCancel, stayMonths, tabMonth, type GridRoom, type GridTab } from '@/lib/grid';

/**
 * Online bookings → the hotel's own availability sheet (to-do list: table sheet_writes, filled by a database trigger).
 *   Paid:      "ONLINE · code · guest · n guests" in free boxes of the month tabs, and one line per room in "Bookings".
 *   Cancelled: those boxes are cleared, the lines move from "Bookings" to "Cancellations".
 * Runs right after a payment or cancel, and on every Sync (which retries what failed). Every step checks what is already
 * in the sheet first, so running it twice never writes twice. Needs GOOGLE_SERVICE_ACCOUNT_KEY; without it nothing is
 * taken from the to-do list, so the bookings are written once the key is set.
 */
type Job = {
  id: string; kind: 'book' | 'cancel'; tries: number; sheet: string | null; hotel: string;
  code: string; check_in: string; check_out: string; guests: number; guest_name: string; phone: string;
  paid_paise: number; booked_on: string; cancelled_on: string | null; reason: string | null; refund_paise: number | null;
  rooms: { name: string; rooms: number }[]; hotel_rooms: GridRoom[];
};

const BOOKINGS = 'Bookings', CANCELS = 'Cancellations';
const BOOK_HEAD = ['Booking code', 'Status', 'Room', 'Rooms', 'Check in', 'Check out', 'Nights', 'Guest name', 'Guests', 'Phone', 'Amount paid (Rs)', 'Booked on'];
const CANCEL_HEAD = ['Booking code', 'Room', 'Rooms', 'Check in', 'Check out', 'Guest name', 'Phone', 'Amount paid (Rs)', 'Cancelled on', 'Reason', 'Refund (Rs)'];

/** Something in the hotel's sheet the website can't fix itself (missing month tab, sheet full). */
class SheetProblem extends Error {}

// Lines are added as "typed" values so dates look like dates. Text gets a leading ' so it stays text: a guest name
// like "=IMPORTXML(…)" is never run as a formula.
const text = (v: string | null | undefined) => `'${String(v ?? '').replace(/[\r\n]+/g, ' ').trim()}`;
const rupees = (paise: number | null | undefined) => Math.round(paise ?? 0) / 100;
const nights = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
const same = (a: unknown, b: string) => String(a ?? '').trim().toUpperCase() === b.trim().toUpperCase();
const named = (tabs: { name: string; tabId: number }[], name: string) => tabs.find((t) => same(t.name, name));

/** The tabs this stay needs (by month, whatever the hotel typed: "Dec 2026" works too), plus the named extra tabs. */
function pick(info: { name: string; tabId: number }[], job: Job, extra: string[]) {
  const want = new Set(stayMonths(job.check_in, job.check_out).map((n) => { const m = tabMonth(n)!; return `${m.year}-${m.month}`; }));
  const months: string[] = [], seen = new Set<string>();
  for (const t of info) {
    const m = tabMonth(t.name);
    const k = m && `${m.year}-${m.month}`;
    if (k && want.has(k) && !seen.has(k)) { seen.add(k); months.push(t.name); }
  }
  return { months, extra: extra.map((n) => named(info, n)?.name).filter((n): n is string => !!n) };
}

/** Adds a missing Bookings / Cancellations tab with its header line. */
async function ensureTab(id: string, info: { name: string; tabId: number }[], name: string, head: string[], key: GoogleKey) {
  const t = named(info, name);
  if (t) return t.name;
  await updateSheet(id, [{ addSheet: { properties: { title: name } } }], key);
  await appendRows(id, name, [head.map(text)], key);
  return name;
}

async function writeBooking(job: Job, key: GoogleKey) {
  const id = job.sheet!;
  const info = await tabInfo(id, key);
  const { months, extra } = pick(info, job, [BOOKINGS]);
  const tabs: GridTab[] = await readTabs(id, [...months, ...extra], key);
  const plan = planBooking(tabs.filter((t) => months.includes(t.name)), job.hotel_rooms,
    { code: job.code, guest: job.guest_name, guests: job.guests, check_in: job.check_in, check_out: job.check_out, rooms: job.rooms });
  await writeCells(id, plan.writes.map((w) => ({ ref: cellRef(w.tab, w.row, w.col), value: w.value })), key);

  const book = tabs.find((t) => t.name === extra[0]);
  if (!book?.cells.some((r) => same(r?.[0], job.code))) {
    const tab = await ensureTab(id, info, BOOKINGS, BOOK_HEAD, key);
    await appendRows(id, tab, job.rooms.map((r, i) => [text(job.code), text('Confirmed'), text(r.name), r.rooms, job.check_in, job.check_out,
      nights(job.check_in, job.check_out), text(job.guest_name), job.guests, text(job.phone), i === 0 ? rupees(job.paid_paise) : '', job.booked_on]), key);
  }
  if (plan.problems.length) throw new SheetProblem(plan.problems.join('; '));
}

async function writeCancel(job: Job, key: GoogleKey) {
  const id = job.sheet!;
  const info = await tabInfo(id, key);
  const { months, extra } = pick(info, job, [BOOKINGS, CANCELS]);
  const tabs = await readTabs(id, [...months, ...extra], key);
  await clearCells(id, planCancel(tabs.filter((t) => months.includes(t.name)), job.code).map((c) => cellRef(c.tab, c.row, c.col)), key);

  const book = named(info, BOOKINGS);
  const bookCells = tabs.find((t) => book && t.name === book.name)?.cells ?? [];
  const cancelCells = tabs.find((t) => same(t.name, CANCELS))?.cells ?? [];
  // First the Cancellations line, then remove from Bookings: stopping half way and retrying never loses the line.
  if (!cancelCells.some((r) => same(r?.[0], job.code))) {
    const tab = await ensureTab(id, info, CANCELS, CANCEL_HEAD, key);
    await appendRows(id, tab, job.rooms.map((r, i) => [text(job.code), text(r.name), r.rooms, job.check_in, job.check_out, text(job.guest_name),
      text(job.phone), i === 0 ? rupees(job.paid_paise) : '', job.cancelled_on ?? '', text(job.reason), i === 0 ? rupees(job.refund_paise) : '']), key);
  }
  const rows = bookCells.flatMap((r, i) => (i > 0 && same(r?.[0], job.code) ? [i] : [])).sort((a, b) => b - a); // bottom first
  if (book && rows.length) {
    await updateSheet(id, rows.map((i) => ({ deleteDimension: { range: { sheetId: book.tabId, dimension: 'ROWS', startIndex: i, endIndex: i + 1 } } })), key);
  }
}

export type WriteResult = { done: number; failed: string[]; waiting: boolean };

async function run(limit: number): Promise<WriteResult> {
  const raw = env('GOOGLE_SERVICE_ACCOUNT_KEY');
  if (!raw) return { done: 0, failed: [], waiting: true };
  let key: GoogleKey;
  try { key = parseKey(raw); } catch { return { done: 0, failed: [], waiting: true }; }
  const jobs = await rpc<Job[]>('sheet_jobs_claim', { p_limit: limit });
  if (jobs.error) return { done: 0, failed: [`could not read the to-do list: ${jobs.error}`], waiting: false };
  const out: WriteResult = { done: 0, failed: [], waiting: false };
  for (const job of jobs.data ?? []) {
    try {
      if (job.sheet) await (job.kind === 'book' ? writeBooking(job, key) : writeCancel(job, key)); // link removed since: nothing to write
      await rpc('sheet_job_done', { p_id: job.id, p_ok: true, p_error: null });
      out.done++;
    } catch (e) {
      const why = e instanceof GoogleError || e instanceof SheetProblem ? e.message : 'unexpected error';
      if (!(e instanceof GoogleError || e instanceof SheetProblem)) console.error('[sheet write]', job.code, e);
      await rpc('sheet_job_done', { p_id: job.id, p_ok: false, p_error: why });
      out.failed.push(`${job.hotel} ${job.code}: ${why}`);
    }
  }
  return out;
}

// One run at a time per server; a second call waits for the running one.
const g = globalThis as unknown as { __sheetWrite?: Promise<WriteResult> };

/** Does the open to-dos. Never throws: a payment or cancel must not fail because Google is slow. */
export function writeOnlineBookings(limit = 20): Promise<WriteResult> {
  return (g.__sheetWrite ??= run(limit)
    .catch((e) => { console.error('[sheet write]', e); return { done: 0, failed: ['unexpected error'], waiting: false }; })
    .finally(() => { g.__sheetWrite = undefined; }));
}

/** Bookings that could not be written into a hotel sheet (for the admin). */
export async function sheetWriteProblems(): Promise<string[]> {
  const r = await rpc<{ code: string; hotel: string; kind: string; error: string | null }[]>('sheet_write_problems', { p_limit: 20 });
  return (r.data ?? []).map((p) => `${p.hotel}: booking ${p.code} ${p.kind === 'cancel' ? 'cancel ' : ''}not written in the sheet (${p.error ?? 'unknown'}), will retry`);
}

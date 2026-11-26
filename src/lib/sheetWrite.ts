import 'server-only';
import { rpc } from '@/lib/db';
import { env } from '@/lib/env';
import { appendRows, cellRef, clearCells, GoogleError, parseKey, readTabs, tabInfo, updateSheet, writeCells, type GoogleKey } from '@/lib/google';
import { onlineText, planBooking, planCancel, stayMonths, tabMonth } from '@/lib/grid';
import { SheetProblem, writeBooking, writeCancel, writeEdit, type Job, type SheetApi } from '@/lib/sheetJobs';

/**
 * Online bookings → the hotel's own availability sheet (to-do list: table sheet_writes, filled by a database trigger).
 *   Paid:      "ONLINE · code · guest · n guests" in free boxes of the month tabs, and one line per room in "Bookings".
 *   Cancelled: those boxes are cleared, the lines move from "Bookings" to "Cancellations".
 * The steps are in sheetJobs.ts. Runs right after a payment or cancel, and on every Sync (which retries what failed).
 * Every step checks what is already in the sheet first, so running it twice never writes twice. Needs
 * GOOGLE_SERVICE_ACCOUNT_KEY; without it nothing is taken from the to-do list, so the bookings are written once it is set.
 */
const apiFor = (key: GoogleKey): SheetApi => ({
  tabInfo: (id) => tabInfo(id, key),
  readTabs: (id, names) => readTabs(id, names, key),
  writeCells: (id, cells) => writeCells(id, cells, key),
  clearCells: (id, refs) => clearCells(id, refs, key),
  appendRows: (id, tab, rows) => appendRows(id, tab, rows, key),
  updateSheet: (id, reqs) => updateSheet(id, reqs, key),
  cellRef, planBooking, planCancel, onlineText, stayMonths, tabMonth,
});

export type WriteResult = { done: number; failed: string[]; waiting: boolean };

async function run(limit: number): Promise<WriteResult> {
  const raw = env('GOOGLE_SERVICE_ACCOUNT_KEY');
  if (!raw) return { done: 0, failed: [], waiting: true };
  let key: GoogleKey;
  try { key = parseKey(raw); } catch { return { done: 0, failed: [], waiting: true }; }
  const jobs = await rpc<Job[]>('sheet_jobs_claim', { p_limit: limit });
  if (jobs.error) return { done: 0, failed: [`could not read the to-do list: ${jobs.error}`], waiting: false };
  const out: WriteResult = { done: 0, failed: [], waiting: false };
  const api = apiFor(key);
  for (const job of jobs.data ?? []) {
    try {
      if (job.sheet) await (job.kind === 'book' ? writeBooking(api, job) : job.kind === 'edit' ? writeEdit(api, job) : writeCancel(api, job)); // link removed since: nothing to write
      await rpc('sheet_job_done', { p_id: job.id, p_ok: true, p_error: null, p_claim: job.claimed ?? null });
      out.done++;
    } catch (e) {
      const why = e instanceof GoogleError || e instanceof SheetProblem ? e.message : 'unexpected error';
      if (!(e instanceof GoogleError || e instanceof SheetProblem)) console.error('[sheet write]', job.code, e);
      await rpc('sheet_job_done', { p_id: job.id, p_ok: false, p_error: why, p_claim: job.claimed ?? null });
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

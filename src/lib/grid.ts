/**
 * A hotel's availability sheet: one tab per month ("December 2026"), one row per room, one column per night.
 * Any text in a box = that room is taken that night (walk-in, agent booking, maintenance, a wedding…).
 *
 *   DATE              | 1 Dec | 2 Dec | 3 Dec
 *   Deluxe room 1     | Ravi  | Ravi  |
 *   Deluxe room 2     |       | Agent |
 *   Premium cottage 1 |       |       | Closed
 *
 * The row name is the room name from the Rooms tab, plus a number when there are several ("Deluxe room 7").
 * The tab name gives the month and year; the DATE row only gives the day. Rows that are not rooms are ignored.
 * This file only counts boxes. It never keeps what is written in them (guest names stay in the sheet).
 * Boxes the website wrote for an online booking start with "ONLINE" and are skipped: those bookings
 * are already in the database, so counting them again would sell the room short twice.
 */

/** Tag at the start of every box the website writes for an online booking. */
export const ONLINE_TAG = 'ONLINE';
const isOnline = (v: unknown) => String(v ?? '').trim().toUpperCase().startsWith(ONLINE_TAG);

export type GridRoom = { name: string; room_count: number };
export type GridNight = { room: string; night: string; taken: number };
export type GridResult = { nights: GridNight[]; warnings: string[] };
export type GridTab = { name: string; cells: unknown[][] };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const filled = (v: unknown) => String(v ?? '').trim() !== '';
const pad = (n: number) => String(n).padStart(2, '0');

/** "December 2026", "Dec 2026", "dec-26" → { year: 2026, month: 12 }. Anything else (Bookings, Help…) → null. */
export function tabMonth(name: string): { year: number; month: number } | null {
  const m = /^\s*([a-z]{3,9})[\s\-_,.]*(\d{4}|\d{2})\s*$/i.exec(name);
  if (!m) return null;
  const word = m[1].toLowerCase();
  const month = MONTHS.findIndex((x) => x.startsWith(word)) + 1; // "dec", "sept", "december"
  if (!month) return null;
  const y = Number(m[2]);
  return { year: y < 100 ? 2000 + y : y, month };
}

/** A DATE-row cell → the day of the month, and the full date when the cell holds one (to cross-check the tab name). */
function dayOf(v: unknown): { day: number; full?: { year: number; month: number } } | null {
  if (typeof v === 'number' && Number.isFinite(v)) {
    if (Number.isInteger(v) && v >= 1 && v <= 31) return { day: v };
    if (v > 31) { // Google / Excel date number: days since 30-Dec-1899
      const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
      return { day: d.getUTCDate(), full: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 } };
    }
    return null;
  }
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return { day: Number(m[3]), full: { year: Number(m[1]), month: Number(m[2]) } };
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // Indian style: day first
  if (m) return { day: Number(m[1]), full: { year: Number(m[3]), month: Number(m[2]) } };
  m = /(?:^|\D)(\d{1,2})(?:\D|$)/.exec(s); // "1", "1 Dec", "Tue 1", "1-Dec"
  if (!m) return null;
  const day = Number(m[1]);
  return day >= 1 && day <= 31 ? { day } : null;
}

/** Row names that are part of the sheet's layout, not rooms. */
const isLayoutRow = (label: string) => label === 'day' || label === 'date' || label.endsWith('available') || label.endsWith('free');

/** Counts the taken rooms per room type per night in one month tab. */
export function readGrid(tab: GridTab, rooms: GridRoom[]): GridResult {
  const warnings: string[] = [];
  const where = `"${tab.name}" tab`;
  const ym = tabMonth(tab.name);
  if (!ym) return { nights: [], warnings: [`${where}: the tab name must be a month and year, like "December 2026"`] };
  const head = tab.cells.findIndex((r) => norm(r?.[0]) === 'date');
  if (head < 0) return { nights: [], warnings: [`${where}: no row starts with DATE`] };

  // Which column is which night.
  const daysInMonth = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const cols: { col: number; night: string }[] = [];
  const seenDay = new Set<number>();
  let mismatch = false;
  tab.cells[head].forEach((v, col) => {
    if (col === 0) return;
    const d = dayOf(v);
    if (!d) { if (filled(v)) warnings.push(`${where}: could not read the date "${String(v).trim()}"`); return; }
    if (d.full && (d.full.year !== ym.year || d.full.month !== ym.month)) mismatch = true;
    if (d.day > daysInMonth || seenDay.has(d.day)) return void warnings.push(`${where}: day ${d.day} is ${seenDay.has(d.day) ? 'there twice' : 'not in this month'}, column skipped`);
    seenDay.add(d.day);
    cols.push({ col, night: `${ym.year}-${pad(ym.month)}-${pad(d.day)}` });
  });
  if (mismatch) warnings.push(`${where}: the dates in the DATE row are for another month or year. The tab name was used.`);
  if (!cols.length) return { nights: [], warnings: [...warnings, `${where}: the DATE row has no dates`] };

  // Longest room name first, so "Deluxe room" never swallows "Deluxe room suite 2".
  const known = rooms.map((r) => ({ ...r, key: norm(r.name) })).filter((r) => r.key).sort((a, b) => b.key.length - a.key.length);
  const rowsOf = new Map<string, number>();
  const taken = new Map<string, number>(); // "room|night" → count
  for (let i = head + 1; i < tab.cells.length; i++) {
    const row = tab.cells[i] ?? [];
    const label = norm(row[0]);
    if (!label || isLayoutRow(label)) continue;
    const room = known.find((r) => label === r.key || (label.startsWith(r.key) && /^\d+$/.test(label.slice(r.key.length))));
    if (!room) {
      if (cols.some((c) => filled(row[c.col]))) warnings.push(`${where}: row "${String(row[0]).trim()}" is not a room in the Rooms tab, so it was not counted`);
      continue;
    }
    rowsOf.set(room.name, (rowsOf.get(room.name) ?? 0) + 1);
    for (const c of cols) if (filled(row[c.col]) && !isOnline(row[c.col])) taken.set(`${room.name}|${c.night}`, (taken.get(`${room.name}|${c.night}`) ?? 0) + 1);
  }
  for (const r of rooms) {
    const n = rowsOf.get(r.name) ?? 0;
    if (n !== r.room_count) warnings.push(`${where}: ${r.name} has ${n} row(s) here but the Rooms tab says ${r.room_count}`);
  }
  const nights = [...taken].map(([k, n]) => { const [room, night] = k.split('|'); return { room, night, taken: n }; });
  return { nights, warnings };
}

/** All month tabs of one hotel's sheet. Tabs that are not months (Bookings, How to use…) are skipped. */
export function readGrids(tabs: GridTab[], rooms: GridRoom[]): GridResult {
  const nights: GridNight[] = [], warnings: string[] = [];
  const seen = new Set<string>();
  for (const tab of tabs) {
    const ym = tabMonth(tab.name);
    if (!ym) continue;
    const key = `${ym.year}-${ym.month}`;
    if (seen.has(key)) { warnings.push(`"${tab.name}" tab: this month is there twice, the second tab was not counted`); continue; }
    seen.add(key);
    const r = readGrid(tab, rooms);
    nights.push(...r.nights);
    warnings.push(...r.warnings);
  }
  return { nights, warnings };
}

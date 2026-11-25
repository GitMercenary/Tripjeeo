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
export const isOnline = (v: unknown) => String(v ?? '').trim().toUpperCase().startsWith(ONLINE_TAG);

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

/** Where things are in one month tab: which column is which night, which row is which room. */
export type GridLayout = {
  cols: { col: number; night: string }[];
  rows: { row: number; room: string; label: string }[]; // label = the row name as written ("Deluxe room 4")
  other: number[]; // rows that are neither a room nor part of the layout
  warnings: string[];
};

/** The layout of a month tab, or null (with the reason in warnings) when it can't be read. */
export function gridLayout(tab: GridTab, rooms: GridRoom[]): GridLayout & { ok: boolean } {
  const warnings: string[] = [];
  const bad = (w: string) => ({ ok: false, cols: [], rows: [], other: [], warnings: [...warnings, w] });
  const where = `"${tab.name}" tab`;
  const ym = tabMonth(tab.name);
  if (!ym) return bad(`${where}: the tab name must be a month and year, like "December 2026"`);
  const head = tab.cells.findIndex((r) => norm(r?.[0]) === 'date');
  if (head < 0) return bad(`${where}: no row starts with DATE`);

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
  if (!cols.length) return bad(`${where}: the DATE row has no dates`);

  // Longest room name first, so "Deluxe room" never swallows "Deluxe room suite 2".
  const known = rooms.map((r) => ({ ...r, key: norm(r.name) })).filter((r) => r.key).sort((a, b) => b.key.length - a.key.length);
  const rows: GridLayout['rows'] = [], other: number[] = [];
  for (let i = head + 1; i < tab.cells.length; i++) {
    const label = norm(tab.cells[i]?.[0]);
    if (!label || isLayoutRow(label)) continue;
    const room = known.find((r) => label === r.key || (label.startsWith(r.key) && /^\d+$/.test(label.slice(r.key.length))));
    if (room) rows.push({ row: i, room: room.name, label: String(tab.cells[i][0]).trim() });
    else other.push(i);
  }
  return { ok: true, cols, rows, other, warnings };
}

/** Counts the taken rooms per room type per night in one month tab. */
export function readGrid(tab: GridTab, rooms: GridRoom[]): GridResult {
  const where = `"${tab.name}" tab`;
  const { ok, cols, rows, other, warnings } = gridLayout(tab, rooms);
  if (!ok) return { nights: [], warnings };
  for (const i of other) {
    const row = tab.cells[i] ?? [];
    if (cols.some((c) => filled(row[c.col]))) warnings.push(`${where}: row "${String(row[0]).trim()}" is not a room in the Rooms tab, so it was not counted`);
  }
  const rowsOf = new Map<string, number>();
  const taken = new Map<string, number>(); // "room|night" → count
  for (const { row: i, room } of rows) {
    const row = tab.cells[i] ?? [];
    rowsOf.set(room, (rowsOf.get(room) ?? 0) + 1);
    for (const c of cols) if (filled(row[c.col]) && !isOnline(row[c.col])) taken.set(`${room}|${c.night}`, (taken.get(`${room}|${c.night}`) ?? 0) + 1);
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

// ---------------------------------------------------------------- writing online bookings into the sheet

/** What the website writes in each box of an online booking. */
export type OnlineBooking = { code: string; guest: string; guests: number; check_in: string; check_out: string; rooms: { name: string; rooms: number }[] };
export type BoxWrite = { tab: string; row: number; col: number; value: string };

/** "ONLINE · TJ-4821 · Test Guest · 2 guests" */
// The "·" in a guest's name is dropped, so a name can never look like another booking's code.
export const onlineText = (b: OnlineBooking) =>
  `${ONLINE_TAG} · ${b.code} · ${b.guest.replace(/[·\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Guest'} · ${b.guests} guest${b.guests === 1 ? '' : 's'}`;

/** True when a box belongs to this online booking (the hotel may have moved it to another room, that's fine). */
export const isBookingBox = (v: unknown, code: string) => {
  if (!isOnline(v)) return false;
  const parts = String(v).split('·'); // ONLINE · code · guest · n guests: the code is always the second part
  return parts.length > 1 && parts[1].trim().toUpperCase() === code.trim().toUpperCase();
};

const nightsOf = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t < Date.parse(`${to}T00:00:00Z`); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const monthTitle = (night: string) => new Date(`${night}T00:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * Which free boxes to fill for an online booking. The same room row for the whole stay when one is free, otherwise
 * any free row per night. Boxes already holding this booking are counted first, so running it again writes nothing new.
 * `problems` lists what could not be written (missing month tab, no free box); the rest is still written.
 */
export function planBooking(tabs: GridTab[], rooms: GridRoom[], b: OnlineBooking): { writes: BoxWrite[]; problems: string[] } {
  const problems: string[] = [];
  const byMonth = new Map<string, { tab: GridTab; layout: GridLayout }>();
  for (const tab of tabs) {
    const ym = tabMonth(tab.name);
    if (!ym || byMonth.has(`${ym.year}-${ym.month}`)) continue;
    const layout = gridLayout(tab, rooms);
    if (layout.ok) byMonth.set(`${ym.year}-${ym.month}`, { tab, layout });
  }
  const at = (tab: GridTab, row: number, col: number) => tab.cells[row]?.[col];
  const planned = new Set<string>();
  const writes: BoxWrite[] = [];
  const value = onlineText(b);
  const once = (p: string) => { if (!problems.includes(p)) problems.push(p); };

  // Where each night is.
  const nights = nightsOf(b.check_in, b.check_out).flatMap((night) => {
    const [y, m] = night.split('-').map(Number);
    const month = byMonth.get(`${y}-${m}`);
    if (!month) return once(`no "${monthTitle(night)}" tab`), [];
    const col = month.layout.cols.find((c) => c.night === night)?.col;
    if (col === undefined) return once(`"${month.tab.name}" tab has no column for ${night.slice(8)} ${monthTitle(night)}`), [];
    return [{ night, col, ...month }];
  });

  // Boxes of this booking the hotel moved to a room type the booking doesn't have still count (never written twice).
  const mine = new Set(b.rooms.map((r) => r.name));
  const strays = new Map<string, number>();
  for (const n of nights) strays.set(n.night, n.layout.rows.filter((r) => !mine.has(r.room) && isBookingBox(at(n.tab, r.row, n.col), b.code)).length);

  for (const item of b.rooms) {
    const slots = nights.map((n) => {
      const rows = n.layout.rows.filter((r) => r.room === item.name);
      if (!rows.length) once(`"${n.tab.name}" tab has no rows for ${item.name}`);
      const have = rows.filter((r) => isBookingBox(at(n.tab, r.row, n.col), b.code)).length;
      let need = rows.length ? Math.max(0, item.rooms - have) : 0;
      const credit = Math.min(strays.get(n.night) ?? 0, need);
      strays.set(n.night, (strays.get(n.night) ?? 0) - credit);
      need -= credit;
      return { ...n, rows, need };
    });
    const free = (s: (typeof slots)[number], row: number) => !filled(at(s.tab, row, s.col)) && !planned.has(`${s.tab.name}|${row}|${s.col}`);
    const put = (s: (typeof slots)[number], row: number) => {
      planned.add(`${s.tab.name}|${row}|${s.col}`);
      writes.push({ tab: s.tab.name, row, col: s.col, value });
      s.need--;
    };
    while (slots.some((s) => s.need > 0)) {
      const open = slots.filter((s) => s.need > 0);
      // One room for the whole stay, if a row with the same name is free on every night still needed.
      const labels = [...new Set(open.flatMap((s) => s.rows.map((r) => norm(r.label))))];
      const same = labels.find((l) => open.every((s) => s.rows.some((r) => norm(r.label) === l && free(s, r.row))));
      if (same) { for (const s of open) put(s, s.rows.find((r) => norm(r.label) === same && free(s, r.row))!.row); continue; }
      for (const s of open) {
        const row = s.rows.find((r) => free(s, r.row));
        if (row) put(s, row.row);
        else { once(`${item.name} has no free box on ${s.night} (the sheet is full)`); s.need = 0; }
      }
    }
  }
  return { writes, problems };
}

/** Every box of this online booking in the given month tabs (wherever the hotel moved it), to clear on cancel. */
export function planCancel(tabs: GridTab[], code: string): Omit<BoxWrite, 'value'>[] {
  const out: Omit<BoxWrite, 'value'>[] = [];
  for (const tab of tabs) {
    if (!tabMonth(tab.name)) continue;
    tab.cells.forEach((r, row) => (r ?? []).forEach((v, col) => { if (col > 0 && isBookingBox(v, code)) out.push({ tab: tab.name, row, col }); }));
  }
  return out;
}

/** The month tab names a stay needs ("December 2026", "January 2027"). */
export const stayMonths = (from: string, to: string) => [...new Set(nightsOf(from, to).map(monthTitle))];

import 'server-only';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseCsv, type Sheet } from '@/lib/sheet';
import { readGrids, tabMonth, type GridTab } from '@/lib/grid';
import { todayIST } from '@/lib/dates';

/**
 * The hotels' availability sheets (one per hotel, one tab per month, see grid.ts) → rooms taken per night.
 *   Local demo: supabase/sheet-demo/availability/<resort slug>/<Month Year>.csv (made-up data).
 *   Real Google Sheets: read with the Google service account (part 3). Until then a hotel with a link
 *   keeps its last counts and the admin is told.
 */
export type Taken = { hotel_slug: string; room: string; night: string; rooms: number };
export type Availability = { taken: Taken[]; replace: string[]; sheets: { hotel_slug: string; availability_sheet: string | null }[]; warnings: string[] };

/** This month and the next 12, as tab names ("November 2026" … "November 2027"). Older months can't be booked. */
export function monthsAhead(today: string = todayIST(), count = 13): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return d.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  });
}

const demoDir = () => join(/* turbopackIgnore: true */ process.cwd(), 'supabase', 'sheet-demo', 'availability');

async function demoTabs(slug: string): Promise<GridTab[] | null> {
  const dir = join(demoDir(), slug);
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith('.csv'));
  return Promise.all(files.map(async (f) => ({ name: f.slice(0, -4), cells: parseCsv(await readFile(join(dir, f), 'utf8')) })));
}

/** Reads every hotel's month tabs. A tab that can't be read fails the whole sync (never half-counted numbers). */
export async function loadAvailability(sheet: Sheet): Promise<Availability> {
  const out: Availability = { taken: [], replace: [], sheets: [], warnings: [] };
  const months = new Set(monthsAhead().map((n) => { const t = tabMonth(n)!; return `${t.year}-${t.month}`; }));
  for (const h of sheet.hotels) {
    out.sheets.push({ hotel_slug: h.slug, availability_sheet: h.availability_sheet });
    const rooms = sheet.rooms.filter((r) => r.hotel_slug === h.slug).map((r) => ({ name: r.name, room_count: r.room_count }));
    let tabs: GridTab[] | null = null;
    if (sheet.source === 'demo-csv') tabs = await demoTabs(h.slug);
    else if (h.availability_sheet) {
      out.warnings.push(`${h.name}: reading the availability sheet needs the Google key (coming next), so its last counts were kept`);
      continue;
    }
    if (!tabs) { out.replace.push(h.slug); continue; } // no sheet: nothing taken
    // Only months that can still be booked.
    tabs = tabs.filter((t) => { const m = tabMonth(t.name); return m && months.has(`${m.year}-${m.month}`); });
    const r = readGrids(tabs, rooms);
    out.replace.push(h.slug);
    out.taken.push(...r.nights.map((n) => ({ hotel_slug: h.slug, room: n.room, night: n.night, rooms: n.taken })));
    out.warnings.push(...r.warnings.map((w) => `${h.name}: ${w}`));
  }
  return out;
}

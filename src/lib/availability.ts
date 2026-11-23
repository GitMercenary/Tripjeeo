import 'server-only';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseCsv, type Sheet } from '@/lib/sheet';
import { readGrids, tabMonth, type GridTab } from '@/lib/grid';
import { todayIST } from '@/lib/dates';
import { env } from '@/lib/env';
import { GoogleError, parseKey, readTabs, tabNames, type GoogleKey } from '@/lib/google';

/**
 * The hotels' availability sheets (one per hotel, one tab per month, see grid.ts) → rooms taken per night.
 *   Hotel with a sheet link: read from Google with the service account key (GOOGLE_SERVICE_ACCOUNT_KEY).
 *   Local demo without a link: supabase/sheet-demo/availability/<resort slug>/<Month Year>.csv (made-up data).
 * A hotel whose sheet can't be read keeps its last counts (it is left out of `replace`) and the admin is told why;
 * the other hotels still sync.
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

const monthKey = (name: string) => { const m = tabMonth(name); return m ? `${m.year}-${m.month}` : null; };

/** Only the tabs for months that can still be booked, read from Google by their exact names. */
async function googleTabs(id: string, key: GoogleKey, months: Set<string>): Promise<GridTab[]> {
  const names = (await tabNames(id, key)).filter((n) => months.has(monthKey(n) ?? ''));
  return readTabs(id, names, key);
}

/** Reads every hotel's month tabs. A hotel whose tabs can't be read keeps its last counts (never half-counted numbers). */
export async function loadAvailability(sheet: Sheet): Promise<Availability> {
  const out: Availability = { taken: [], replace: [], sheets: [], warnings: [] };
  const months = new Set(monthsAhead().map((n) => monthKey(n)!));
  const raw = env('GOOGLE_SERVICE_ACCOUNT_KEY');
  let key: GoogleKey | null = null, keyError: string | null = null;
  if (raw) { try { key = parseKey(raw); } catch (e) { keyError = e instanceof Error ? e.message : String(e); } }
  else keyError = 'GOOGLE_SERVICE_ACCOUNT_KEY is not set in Vercel';
  let keyWarned = false;
  for (const h of sheet.hotels) {
    out.sheets.push({ hotel_slug: h.slug, availability_sheet: h.availability_sheet });
    const rooms = sheet.rooms.filter((r) => r.hotel_slug === h.slug).map((r) => ({ name: r.name, room_count: r.room_count }));
    let tabs: GridTab[] | null = null;
    if (h.availability_sheet) {
      if (!key) {
        // One message for the key problem, then each hotel that waits on it.
        if (!keyWarned) { out.warnings.push(`Google key: ${keyError}`); keyWarned = true; }
        out.warnings.push(`${h.name}: availability sheet not read, last counts kept`);
        continue;
      }
      try { tabs = await googleTabs(h.availability_sheet, key, months); }
      catch (e) {
        const why = e instanceof GoogleError ? e.message : 'the sheet could not be read';
        out.warnings.push(`${h.name}: ${why}, last counts kept`);
        continue;
      }
    } else if (sheet.source === 'demo-csv') tabs = await demoTabs(h.slug);
    if (!tabs) { out.replace.push(h.slug); continue; } // no sheet: nothing taken
    // Only months that can still be booked.
    tabs = tabs.filter((t) => months.has(monthKey(t.name) ?? ''));
    const r = readGrids(tabs, rooms);
    out.replace.push(h.slug);
    out.taken.push(...r.nights.map((n) => ({ hotel_slug: h.slug, room: n.room, night: n.night, rooms: n.taken })));
    out.warnings.push(...r.warnings.map((w) => `${h.name}: ${w}`));
  }
  return out;
}

import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '@/lib/env';
import { GoogleError, parseKey, readTabs, tabNames } from '@/lib/google';
import { sheetSource } from '@/lib/sheetSource';
import { readSheet, readSheetCells, SheetFormatError, type Sheet } from '@/lib/sheetRead';

export { parseCsv, readSheet, readSheetCells, sheetId, warningsMessage, SheetFormatError } from '@/lib/sheetRead';
export type { Sheet, SheetHotel, SheetRoom, SheetPhoto, SheetKeep } from '@/lib/sheetRead';

/**
 * The owner's Google Sheet = the resort catalog. Two tabs (the reading rules are in sheetRead.ts):
 *   Resorts: slug, name, status, area, address, description, lat, lng, check_in, check_out, amenities,
 *            cancellation_policy, house_rules, photos, commission_pct, availability_sheet (link to the hotel's month grid)
 *   Rooms:   resort, room, description, rooms, max_guests, weekday_price, weekend_price, extra_adult,
 *            meals, photos, sort, active
 * Prices in rupees. Lists (amenities, photos) separated by ";" / "|" or new lines.
 * Private sheet: read ONLY with the Google robot key (GOOGLE_SERVICE_ACCOUNT_KEY); the sheet is shared only with the robot
 * email (Editor, because bookings are written back). Never "Anyone with the link": without the key the sync stops (sheetSource).
 * It must never hold guest data.
 * Without GOOGLE_SHEET_ID (local dev) the same two tabs are read from supabase/sheet-demo/*.csv (test data).
 */

/** The owner's sheet read with the robot key: only the Resorts and Rooms tabs, as the text shown in the sheet. */
async function privateSheet(id: string, raw: string): Promise<Sheet> {
  try {
    const key = parseKey(raw);
    const names = await tabNames(id, key);
    const find = (want: string) => {
      const n = names.find((t) => t.trim().toLowerCase() === want.toLowerCase());
      if (!n) throw new GoogleError(`the owner's sheet has no "${want}" tab`);
      return n;
    };
    const [resorts, rooms] = await readTabs(id, [find('Resorts'), find('Rooms')], key, fetch, 'FORMATTED_VALUE');
    const cells = (t: { cells: unknown[][] }) => t.cells.map((r) => (r ?? []).map((v) => String(v ?? '')));
    return readSheetCells(cells(resorts), cells(rooms), 'google-sheet');
  } catch (e) {
    // Layout problems (missing column, empty tab) are explained exactly; Google problems in a sentence; the rest is logged.
    if (e instanceof SheetFormatError) throw e;
    if (!(e instanceof GoogleError)) console.error('[sheet] unexpected error reading the owner sheet', e);
    throw new Error(`Could not read the owner's sheet: ${e instanceof GoogleError ? e.message : 'unexpected error'}`);
  }
}

/** Fetches the sheet (or the demo CSVs in local dev). Throws a readable message when it can't. */
export async function loadSheet(): Promise<Sheet> {
  const src = sheetSource(env('GOOGLE_SHEET_ID'), env('GOOGLE_SERVICE_ACCOUNT_KEY'),
    process.env.NODE_ENV === 'production' && env('LOCAL_DB') !== '1');
  if (src.kind === 'google') return privateSheet(src.id, src.rawKey);
  const dir = join(/* turbopackIgnore: true */ process.cwd(), 'supabase', 'sheet-demo');
  const [resorts, rooms] = await Promise.all([readFile(join(dir, 'Resorts.csv'), 'utf8'), readFile(join(dir, 'Rooms.csv'), 'utf8')]);
  return readSheet(resorts, rooms, 'demo-csv');
}

import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '@/lib/env';
import { GoogleError, parseKey, readTabs, tabNames } from '@/lib/google';

/**
 * The owner's Google Sheet = the resort catalog. Two tabs:
 *   Resorts: slug, name, status, area, address, description, lat, lng, check_in, check_out, amenities,
 *            cancellation_policy, house_rules, photos, commission_pct, availability_sheet (link to the hotel's month grid)
 *   Rooms:   resort, room, description, rooms, max_guests, weekday_price, weekend_price, extra_adult,
 *            meals, photos, sort, active
 * Prices in rupees. Lists (amenities, photos) separated by ";" / "|" or new lines.
 * Private sheet: read with the Google robot key (GOOGLE_SERVICE_ACCOUNT_KEY); the sheet is shared only with the robot
 * email (Viewer is enough). Without the key, the old way still works: shared "Anyone with the link can view", read as CSV.
 * It must never hold guest data.
 * Without GOOGLE_SHEET_ID (local dev) the same two tabs are read from supabase/sheet-demo/*.csv (test data).
 */

export type SheetPhoto = { url: string; alt: string };
export type SheetHotel = {
  slug: string; name: string; status: string; area: string | null; address: string | null; description: string | null;
  lat: number | null; lng: number | null; check_in_time: string | null; check_out_time: string | null; amenities: string[];
  cancellation_policy: string | null; house_rules: string | null; photos: SheetPhoto[]; commission_pct: number | null;
  availability_sheet: string | null;
};
export type SheetRoom = {
  hotel_slug: string; name: string; description: string | null; room_count: number; max_guests: number | null;
  weekday_price_paise: number; weekend_price_paise: number | null; extra_adult_paise: number | null; meals: string | null;
  photos: SheetPhoto[]; sort_order: number; is_active: boolean;
};
export type Sheet = { source: 'google-sheet' | 'demo-csv'; hotels: SheetHotel[]; rooms: SheetRoom[]; warnings: string[] };

/** RFC 4180 CSV: quotes, "" escapes, commas and new lines inside quotes. */
/** The note saved with a sync: what to check in the sheets (skipped rows, unclear boxes), or null. */
export const warningsMessage = (w: string[]) => (w.length ? `Please check the sheet (${w.length}): ${w.join(' · ')}` : null);

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Rows as objects keyed by lower-case header ("Weekday price" → "weekday_price"). */
function table(cells: string[][]): Record<string, string>[] {
  const [head, ...rows] = cells;
  if (!head) return [];
  const keys = head.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

const text = (v: string | undefined) => (v ? v : null);
const list = (v: string | undefined) => (v ?? '').split(/[;|\n]/).map((s) => s.trim()).filter(Boolean);
const num = (v: string | undefined) => {
  if (!v) return null;
  const n = Number(v.replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : NaN;
};
const paise = (v: string | undefined) => { const n = num(v); return n === null || Number.isNaN(n) ? n : Math.round(n * 100); };
const time = (v: string | undefined) => (v && /^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, '0') : null);
const yes = (v: string | undefined) => !/^(no|n|false|0|off)$/i.test(v ?? '');
const photoList = (v: string | undefined, alt: string) =>
  list(v).filter((u) => /^https:\/\//.test(u) || /^\/[\w\-./]+$/.test(u)).map((url) => ({ url, alt }));
const STATUS = ['live', 'hidden', 'draft', 'paused'];
/** A Google Sheet link (or its bare id) → the id. Anything else → null. */
export function sheetId(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  const m = /\/spreadsheets\/d\/([\w-]{20,})/.exec(s) ?? /^([\w-]{20,})$/.exec(s);
  return m ? m[1] : null;
}

/** Turns the two tabs into rows for sync_catalog(). Bad rows are skipped with a warning; nothing is guessed. */
export function readSheet(resortsCsv: string, roomsCsv: string, source: Sheet['source']): Sheet {
  return readSheetCells(parseCsv(resortsCsv.replace(/^﻿/, '')), parseCsv(roomsCsv.replace(/^﻿/, '')), source);
}

/** Same, from the boxes as text (what Google returns, or a parsed CSV). */
export function readSheetCells(resortCells: string[][], roomCells: string[][], source: Sheet['source']): Sheet {
  const warnings: string[] = [];
  const hotels: SheetHotel[] = [];
  const seen = new Set<string>();
  table(resortCells).forEach((r, i) => {
    const line = `Resorts row ${i + 2}`;
    const slug = (r.slug || r.name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!slug || !r.name) return void warnings.push(`${line}: needs a name`);
    if (seen.has(slug)) return void warnings.push(`${line}: "${slug}" is listed twice, kept the first`);
    const status = (r.status || 'live').toLowerCase();
    if (!STATUS.includes(status)) return void warnings.push(`${line}: status must be live, hidden, draft or paused`);
    const lat = num(r.lat), lng = num(r.lng), commission = num(r.commission_pct);
    if (Number.isNaN(lat) || Number.isNaN(lng) || Number.isNaN(commission)) return void warnings.push(`${line}: lat, lng and commission must be numbers`);
    seen.add(slug);
    hotels.push({
      slug, name: r.name, status, area: text(r.area), address: text(r.address), description: text(r.description),
      lat, lng, check_in_time: time(r.check_in), check_out_time: time(r.check_out), amenities: list(r.amenities),
      cancellation_policy: text(r.cancellation_policy), house_rules: text(r.house_rules),
      photos: photoList(r.photos, r.name), commission_pct: commission, availability_sheet: sheetId(r.availability_sheet),
    });
    if (r.availability_sheet && !sheetId(r.availability_sheet)) warnings.push(`${line}: availability_sheet must be the link to a Google Sheet`);
  });

  const rooms: SheetRoom[] = [];
  const roomSeen = new Set<string>();
  table(roomCells).forEach((r, i) => {
    const line = `Rooms row ${i + 2}`;
    const hotel = hotels.find((h) => h.slug === r.resort || h.name.toLowerCase() === (r.resort ?? '').toLowerCase());
    if (!hotel) return void warnings.push(`${line}: resort "${r.resort}" is not in the Resorts tab`);
    if (!r.room) return void warnings.push(`${line}: needs a room name`);
    const key = `${hotel.slug}|${r.room}`;
    if (roomSeen.has(key)) return void warnings.push(`${line}: "${r.room}" is listed twice for ${hotel.name}`);
    const count = num(r.rooms), guests = num(r.max_guests), wd = paise(r.weekday_price), we = paise(r.weekend_price), ex = paise(r.extra_adult);
    if (count === null || !Number.isInteger(count) || count < 0) return void warnings.push(`${line}: "rooms" must be a whole number`);
    if (wd === null || Number.isNaN(wd) || wd < 0) return void warnings.push(`${line}: weekday price missing`);
    if (wd === 0 || we === 0) return void warnings.push(`${line}: price can't be 0`);
    if ([guests, we, ex].some((v) => v !== null && (Number.isNaN(v) || v < 0))) return void warnings.push(`${line}: max guests and prices must be numbers`);
    if (guests !== null && guests < 1) return void warnings.push(`${line}: max guests must be 1 or more`);
    roomSeen.add(key);
    rooms.push({
      hotel_slug: hotel.slug, name: r.room, description: text(r.description), room_count: count,
      max_guests: guests, weekday_price_paise: wd, weekend_price_paise: we, extra_adult_paise: ex, meals: text(r.meals),
      photos: photoList(r.photos, r.room), sort_order: Number(num(r.sort)) || i + 1, is_active: yes(r.active),
    });
  });
  return { source, hotels, rooms, warnings };
}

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
    throw new Error(`Could not read the owner's sheet: ${e instanceof GoogleError ? e.message : 'unexpected error'}`);
  }
}

/** Fetches the sheet (or the demo CSVs in local dev). Throws a readable message when it can't. */
export async function loadSheet(): Promise<Sheet> {
  const id = env('GOOGLE_SHEET_ID');
  if (id) {
    if (!/^[\w-]{20,}$/.test(id)) throw new Error('GOOGLE_SHEET_ID looks wrong: use the long id from the sheet link');
    const raw = env('GOOGLE_SERVICE_ACCOUNT_KEY');
    if (raw) return privateSheet(id, raw);
    const tab = async (name: string) => {
      const url = `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(name)}`;
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      const body = await res.text();
      if (!res.ok || body.trimStart().startsWith('<')) {
        throw new Error(`Could not read the "${name}" tab. Check the tab name and that the sheet is shared "Anyone with the link can view".`);
      }
      return body;
    };
    const [resorts, rooms] = await Promise.all([tab('Resorts'), tab('Rooms')]);
    return readSheet(resorts, rooms, 'google-sheet');
  }
  if (process.env.NODE_ENV === 'production' && env('LOCAL_DB') !== '1') throw new Error('GOOGLE_SHEET_ID is not set');
  const dir = join(/* turbopackIgnore: true */ process.cwd(), 'supabase', 'sheet-demo');
  const [resorts, rooms] = await Promise.all([readFile(join(dir, 'Resorts.csv'), 'utf8'), readFile(join(dir, 'Rooms.csv'), 'utf8')]);
  return readSheet(resorts, rooms, 'demo-csv');
}

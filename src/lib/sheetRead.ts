// Reading the owner's two tabs (Resorts, Rooms) into catalog rows. No imports, so tests can load it directly.
// The rules (see docs): a bad row never switches anything off. The row is reported with its number, the last saved
// version of that hotel / room is kept ("keep"), and the sync goes on with the rest. A missing column, or an empty
// tab, stops the whole sync before anything is changed, because it would otherwise wipe data.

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
/** Hotels and rooms whose row in the sheet is broken: the sync leaves them exactly as they were. */
export type SheetKeep = { hotels: string[]; rooms: { hotel_slug: string; name: string }[] };
export type Sheet = { source: 'google-sheet' | 'demo-csv'; hotels: SheetHotel[]; rooms: SheetRoom[]; warnings: string[]; keep: SheetKeep };

/** The sheet's layout is wrong (missing column, empty tab). Its message is shown to the owner as it is. */
export class SheetFormatError extends Error {}

/** The note saved with a sync: what to check in the sheets (skipped rows, unclear boxes), or null. */
export const warningsMessage = (w: string[]) => (w.length ? `Please check the sheet (${w.length}): ${w.join(' · ')}` : null);

/** RFC 4180 CSV: quotes, "" escapes, commas and new lines inside quotes. */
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

// Columns the sync overwrites. If one is missing it would be wiped (or reset to a default), so the sync refuses.
export const RESORT_COLUMNS = ['name', 'status', 'area', 'description', 'check_in', 'check_out', 'amenities', 'cancellation_policy',
  'house_rules', 'photos', 'commission_pct', 'availability_sheet'];
export const ROOM_COLUMNS = ['resort', 'room', 'description', 'rooms', 'max_guests', 'weekday_price', 'weekend_price', 'meals', 'photos', 'active'];

const headKeys = (head: string[]) => head.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));

/** Rows as objects keyed by lower-case header ("Weekday price" → "weekday_price"). */
function table(cells: string[][]): Record<string, string>[] {
  const [head, ...rows] = cells;
  if (!head) return [];
  const keys = headKeys(head);
  return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

function checkColumns(cells: string[][], required: string[], tab: string): void {
  if (!cells.length || !cells[0].some((c) => c.trim())) throw new SheetFormatError(`The ${tab} tab is empty. Nothing was changed.`);
  const have = new Set(headKeys(cells[0]));
  const missing = required.filter((k) => !have.has(k));
  if (missing.length) {
    throw new SheetFormatError(`The ${tab} tab has no ${missing.map((m) => `"${m}"`).join(', ')} column${missing.length === 1 ? '' : 's'} `
      + `(the first row must hold the headings). Nothing was changed. Put the column back, or fix its name, and sync again.`);
  }
}

const clean = (v: string) => v.replace(/\s+/g, ' ').trim();
const text = (v: string | undefined) => (v ? v : null);
const list = (v: string | undefined) => (v ?? '').split(/[;|\n]/).map((s) => s.trim()).filter(Boolean);
/** Same room, whatever the spelling: case, spaces and dashes do not count. */
export const roomKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const NUMBER = /^-?\d+(\.\d+)?$/;
/** null = empty box, NaN = not a plain number ("₹4,200.50", "1,04,200" and "Rs. 4200" are fine; "0x10", "1e3" are not). */
function num(v: string | undefined): number | null {
  const s = (v ?? '').replace(/^\s*(₹|rs\.?|inr)\s*/i, '').replace(/[,\s]/g, '');
  if (!s) return null;
  return NUMBER.test(s) ? Number(s) : NaN;
}
const percent = (v: string | undefined) => num((v ?? '').replace(/%\s*$/, ''));

const MAX_RUPEES = 10_000_000; // ₹1 crore a night is the most a sheet can hold
const MAX_ROOMS = 10_000;
const MAX_GUESTS = 1_000;

/** "12:00", "9:30", "12:00 PM", "12:00:00", "12.30", "9 am" → "HH:MM". null = empty, undefined = not a time. */
export function parseTime(v: string | undefined): string | null | undefined {
  const s = (v ?? '').trim();
  if (!s) return null;
  const m = /^(\d{1,2})(?:[:.](\d{2})(?::\d{2})?)?\s*(am|pm)?$/i.exec(s);
  if (!m || (m[2] === undefined && !m[3])) return undefined;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (m[3]) {
    if (h < 1 || h > 12) return undefined;
    h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** yes/no boxes: empty = yes. undefined = not understood. */
const YES = /^(yes|y|true|1|on)$/i, NO = /^(no|n|false|0|off)$/i;
const yesNo = (v: string | undefined): boolean | undefined => (!v ? true : YES.test(v) ? true : NO.test(v) ? false : undefined);

const STATUS = ['live', 'hidden', 'draft', 'paused'];
const slugOf = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A Google Sheet link (or its bare id) → the id. Anything else → null. */
export function sheetId(v: string | undefined | null): string | null {
  const s = (v ?? '').trim();
  const m = /\/spreadsheets\/d\/([\w-]{20,})/.exec(s) ?? /^([\w-]{20,})$/.exec(s);
  return m ? m[1] : null;
}

/** Turns the two tabs into rows for sync_all(). Bad rows are reported and kept as they were; nothing is guessed. */
export function readSheet(resortsCsv: string, roomsCsv: string, source: Sheet['source']): Sheet {
  return readSheetCells(parseCsv(resortsCsv.replace(/^﻿/, '')), parseCsv(roomsCsv.replace(/^﻿/, '')), source);
}

/** Same, from the boxes as text (what Google returns, or a parsed CSV). */
export function readSheetCells(resortCells: string[][], roomCells: string[][], source: Sheet['source']): Sheet {
  checkColumns(resortCells, RESORT_COLUMNS, 'Resorts');
  checkColumns(roomCells, ROOM_COLUMNS, 'Rooms');

  const warnings: string[] = [];
  const hotels: SheetHotel[] = [];
  const keepHotels = new Set<string>();
  const keepRooms: SheetKeep['rooms'] = [];
  const seen = new Set<string>();
  const brokenHotel = new Set<string>(); // slug and lower-case name of hotels whose row is broken

  table(resortCells).forEach((r, i) => {
    if (Object.values(r).every((v) => !v)) return; // an empty row
    const line = `Resorts row ${i + 2}`;
    const slug = slugOf(r.slug || r.name || '');
    // From here a problem leaves this hotel as it was (it is in "keep"), and says so.
    const broken = (why: string) => {
      warnings.push(`${line}: ${why}. This resort was left as it was.`);
      if (slug) { keepHotels.add(slug); brokenHotel.add(slug); }
      if (r.name) brokenHotel.add(r.name.toLowerCase());
    };
    if (!slug || !r.name) return broken('needs a name');
    if (seen.has(slug)) return void warnings.push(`${line}: "${slug}" is listed twice, kept the first`);
    const status = (r.status || 'live').toLowerCase();
    if (!STATUS.includes(status)) return broken('status must be live, hidden, draft or paused');
    const lat = num(r.lat), lng = num(r.lng), commission = percent(r.commission_pct);
    if (Number.isNaN(lat) || (lat !== null && Math.abs(lat) > 90)) return broken('lat must be a number between -90 and 90');
    if (Number.isNaN(lng) || (lng !== null && Math.abs(lng) > 180)) return broken('lng must be a number between -180 and 180');
    if (Number.isNaN(commission) || (commission !== null && (commission < 0 || commission > 100))) return broken('commission_pct must be a number from 0 to 100');
    const inT = parseTime(r.check_in), outT = parseTime(r.check_out);
    if (inT === undefined) return broken(`check_in "${r.check_in}" is not a time like 12:00 or 2:00 PM`);
    if (outT === undefined) return broken(`check_out "${r.check_out}" is not a time like 11:00 or 10:00 AM`);
    seen.add(slug);
    hotels.push({
      slug, name: clean(r.name), status, area: text(r.area), address: text(r.address), description: text(r.description),
      lat, lng, check_in_time: inT, check_out_time: outT, amenities: list(r.amenities),
      cancellation_policy: text(r.cancellation_policy), house_rules: text(r.house_rules),
      photos: photoList(r.photos, r.name, line, warnings), commission_pct: commission, availability_sheet: sheetId(r.availability_sheet),
    });
    if (r.availability_sheet && !sheetId(r.availability_sheet)) warnings.push(`${line}: availability_sheet must be the link to a Google Sheet`);
  });

  const rooms: SheetRoom[] = [];
  const roomSeen = new Set<string>();
  table(roomCells).forEach((r, i) => {
    if (Object.values(r).every((v) => !v)) return;
    const line = `Rooms row ${i + 2}`;
    const want = (r.resort ?? '').toLowerCase();
    const hotel = hotels.find((h) => h.slug === want || h.name.toLowerCase() === want);
    if (!hotel) {
      return void warnings.push(brokenHotel.has(want) || brokenHotel.has(slugOf(want))
        ? `${line}: resort "${r.resort}" has a problem in the Resorts tab (see above), so its rooms were left as they were`
        : `${line}: resort "${r.resort}" is not in the Resorts tab`);
    }
    if (!r.room) return void warnings.push(`${line}: needs a room name`);
    const name = clean(r.room);
    const key = `${hotel.slug}|${roomKey(name)}`;
    if (roomSeen.has(key)) return void warnings.push(`${line}: "${r.room}" is listed twice for ${hotel.name}`);
    const broken = (why: string) => {
      warnings.push(`${line} (${hotel.name}, ${name}): ${why}. This room was left as it was.`);
      keepRooms.push({ hotel_slug: hotel.slug, name });
    };
    const rupees = (v: string | undefined, label: string, required: boolean): number | null | 'bad' => {
      const n = num(v);
      if (n === null) { if (required) broken(`${label} is missing`); return required ? 'bad' : null; }
      if (Number.isNaN(n)) { broken(`${label} must be a number like 4200`); return 'bad'; }
      if (n <= 0) { broken(`${label} must be more than 0`); return 'bad'; }
      if (n > MAX_RUPEES) { broken(`${label} is too big`); return 'bad'; }
      return Math.round(n * 100);
    };
    const whole = (v: string | undefined, label: string, min: number, max: number, required: boolean): number | null | 'bad' => {
      const n = num(v);
      if (n === null) { if (required) broken(`"${label}" is missing`); return required ? 'bad' : null; }
      if (Number.isNaN(n) || !Number.isInteger(n) || n < min || n > max) { broken(`"${label}" must be a whole number from ${min} to ${max}`); return 'bad'; }
      return n;
    };
    const count = whole(r.rooms, 'rooms', 0, MAX_ROOMS, true);
    if (count === 'bad') return;
    const guests = whole(r.max_guests, 'max_guests', 1, MAX_GUESTS, false);
    if (guests === 'bad') return;
    const wd = rupees(r.weekday_price, 'weekday price', true);
    if (wd === 'bad') return;
    const we = rupees(r.weekend_price, 'weekend price', false);
    if (we === 'bad') return;
    const exN = num(r.extra_adult);
    if (exN !== null && (Number.isNaN(exN) || exN < 0 || exN > MAX_RUPEES)) return broken('extra_adult must be a number (0 or more)');
    const sort = whole(r.sort, 'sort', 0, 1_000_000, false);
    if (sort === 'bad') return;
    const active = yesNo(r.active);
    if (active === undefined) return broken(`active must be yes or no, not "${r.active}"`);
    roomSeen.add(key);
    rooms.push({
      hotel_slug: hotel.slug, name, description: text(r.description), room_count: count as number,
      max_guests: guests as number | null, weekday_price_paise: wd as number, weekend_price_paise: we as number | null,
      extra_adult_paise: exN === null ? null : Math.round(exN * 100), meals: text(r.meals),
      photos: photoList(r.photos, name, line, warnings), sort_order: (sort as number | null) || i + 1, is_active: active,
    });
  });
  if (!rooms.length && !keepRooms.length && !keepHotels.size) throw new SheetFormatError('The Rooms tab has no rooms. Nothing was changed.');
  return { source, hotels, rooms, warnings, keep: { hotels: [...keepHotels], rooms: keepRooms } };
}

function photoList(v: string | undefined, alt: string, line: string, warnings: string[]): SheetPhoto[] {
  const out: SheetPhoto[] = [];
  for (const u of list(v)) {
    if (/^https:\/\//.test(u) || /^\/[\w\-./]+$/.test(u)) out.push({ url: u, alt });
    else warnings.push(`${line}: photo link "${u.slice(0, 40)}" was skipped (it must start with https:// or /)`);
  }
  return out;
}

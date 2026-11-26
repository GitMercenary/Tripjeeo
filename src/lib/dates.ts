// Dates are plain 'YYYY-MM-DD' strings in India time. No Date objects cross the wire.
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const MAX_NIGHTS = 30;
export const MAX_GUESTS = 30;
/** Online bookings can start at most this many days from today (the date picker and the server agree). */
export const MAX_BOOK_AHEAD_DAYS = 365;

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** A real date in a sensible range (2000–2100), for date filters in links (30 Feb or year 9999 are refused). */
export function isUsableDate(s: unknown): s is string {
  return isIsoDate(s) && s >= '2000-01-01' && s <= '2100-12-31';
}

/** Today in India (UTC+5:30), whatever the server's time zone is. */
export function todayIST(now: Date = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
}

// Car pickup: from now (India time) or the day before check-in, whichever is later, until the end of the
// check-out day (drop-off on the way home). Values look like "2026-12-10T09:00".
export function pickupWindow(checkIn: string, checkOut: string, now: Date = new Date()): { min: string; max: string } {
  const nowIst = new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 16);
  const from = `${addDays(checkIn, -1)}T00:00`;
  return { min: nowIst > from ? nowIst : from, max: `${checkOut}T23:59` };
}

export function pickupProblem(when: string, checkIn: string, checkOut: string, now: Date = new Date()): string | null {
  if (!when) return null;
  // A real date and a real clock time (00:00 to 23:59), not just the right shape.
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(when);
  if (!m || !isIsoDate(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59) return 'bad_time';
  const w = pickupWindow(checkIn, checkOut, now);
  return when < w.min || when > w.max ? 'bad_time' : null;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nightsBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400e3);
}

/** 'Fri 12 Dec' */
export function formatDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
}

/** 'Thu 10 Dec 2026'. For receipts, booking details and emails, where the year must be clear. */
export function formatDayYear(iso: string): string {
  return `${formatDay(iso)} ${iso.slice(0, 4)}`;
}

/** '12–14 Dec' or '30 Dec – 2 Jan' */
export function formatRange(from: string, to: string): string {
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${MON[b.getUTCMonth()]}`
    : `${a.getUTCDate()} ${MON[a.getUTCMonth()]} – ${b.getUTCDate()} ${MON[b.getUTCMonth()]}`;
}

/** '13:00' → '1 pm', '10:30' → '10:30 am' */
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`;
}

export type Search = {
  in: string | null;
  out: string | null;
  /** Total guests (adults + children): what the stay search and room fit use. */
  guests: number;
  adults: number;
  children: number;
  /** Both dates given and bookable. */
  dated: boolean;
  /** Dates were given but can't be used; say why. */
  problem: string | null;
  /** The guest count asked for was changed to fit (e.g. 50 → 30); say so. Only set when that happened. */
  note?: string;
};

type Raw = { in?: string | string[]; out?: string | string[]; guests?: string | string[]; adults?: string | string[]; children?: string | string[] };
export const MAX_CHILDREN = 10;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Read ?in=&out=&guests= from a URL. Never throws; bad input becomes "no dates" plus a message. */
export function parseSearch(q: Raw, today: string = todayIST()): Search {
  // ?adults=&children= when given; an older link with only ?guests= means that many adults.
  const rawAdults = first(q.adults), rawChildren = first(q.children), rawGuests = first(q.guests);
  const split = rawAdults !== undefined && rawAdults !== '';
  const num = (v: string | undefined) => Number.parseInt(v ?? '', 10);
  let adults: number, children: number, ok: boolean;
  if (split) {
    const a = num(rawAdults), c = num(rawChildren);
    adults = Number.isFinite(a) ? Math.min(Math.max(a, 1), MAX_GUESTS) : 2;
    children = Number.isFinite(c) ? Math.min(Math.max(c, 0), MAX_CHILDREN) : 0;
    children = Math.min(children, MAX_GUESTS - adults); // adults and children together fit the online limit
    ok = adults + children === (Number.isFinite(a) ? a : 2) + (Number.isFinite(c) ? c : 0);
  } else {
    const g = num(rawGuests);
    adults = Number.isFinite(g) ? Math.min(Math.max(g, 1), MAX_GUESTS) : 2;
    children = 0;
    ok = !(rawGuests !== undefined && rawGuests !== '') || adults === g;
  }
  const guests = adults + children;
  const extra = ok ? {} : { note: `We can book 1 to ${MAX_GUESTS} guests online, so we are showing ${guests} ${guests === 1 ? 'guest' : 'guests'}.` };
  const i = first(q.in);
  const o = first(q.out);
  if (!i && !o) return { in: null, out: null, guests, adults, children, dated: false, problem: null, ...extra };
  const none = (problem: string): Search => ({ in: isIsoDate(i) ? i : null, out: isIsoDate(o) ? o : null, guests, adults, children, dated: false, problem, ...extra });
  // A date that looks like one but doesn't exist (30 Feb) gets its own message.
  const fake = (d: string | undefined) => !!d && ISO.test(d) && !isIsoDate(d);
  if (fake(i) || fake(o)) return none('That date does not exist. Pick your dates from the calendar.');
  if (!isIsoDate(i) || !isIsoDate(o)) return none('Pick both a check-in and a check-out date.');
  if (i < today) return none('Check-in is in the past. Pick a new date.');
  if (o <= i) return none('Check-out must be after check-in.');
  if (nightsBetween(i, o) > MAX_NIGHTS) return none(`You can book up to ${MAX_NIGHTS} nights at a time.`);
  return { in: i, out: o, guests, adults, children, dated: true, problem: null, ...extra };
}

/** "2 adults", "2 adults, 1 child". Children are only mentioned when there are some. */
export function guestSummary(adults: number, children: number): string {
  const a = `${adults} ${adults === 1 ? 'adult' : 'adults'}`;
  return children > 0 ? `${a}, ${children} ${children === 1 ? 'child' : 'children'}` : a;
}

/** '?in=…&out=…&guests=…' to carry a search from page to page ('' when there is nothing to carry). */
export function searchQuery(s: Pick<Search, 'in' | 'out' | 'guests' | 'adults' | 'children'>, extra: Record<string, string | number> = {}): string {
  const p = new URLSearchParams();
  if (s.in) p.set('in', s.in);
  if (s.out) p.set('out', s.out);
  p.set('guests', String(s.guests));
  p.set('adults', String(s.adults));
  p.set('children', String(s.children));
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return `?${p.toString()}`;
}

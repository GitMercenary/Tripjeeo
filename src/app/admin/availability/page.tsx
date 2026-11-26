import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { listHotels, resolveHotel, todayIst } from '@/lib/adminBookings';
import { HotelInput } from '../HotelInput';
import { PickDate } from '../PickDate';
import { availabilityGrid, cellNote, cellState, DAYS, type GridRow } from '@/lib/adminAvailability';
import { isUsableDate } from '@/lib/dates';

export const metadata = { title: 'Availability' };
export const dynamic = 'force-dynamic';

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' });
/** The filter chips: which kind of night to look for. */
const FILTERS = [['', 'All'], ['free', 'Free'], ['low', 'Last room'], ['full', 'Full'], ['over', 'Over']] as const;
const KIND = { free: 'ok', low: 'low', full: 'full', over: 'over' } as const;
type Show = keyof typeof KIND;
const isWeekend = (d: string) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay());

/** Room types grouped under their hotel, keeping the order from the query (A–Z, then the sheet's sort). */
function byHotel(rows: GridRow[]) {
  const m = new Map<string, GridRow[]>();
  for (const r of rows) m.set(r.hotelId, [...(m.get(r.hotelId) ?? []), r]);
  return [...m.values()];
}

export default async function Availability({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const q = await searchParams;
  const today = todayIst();
  // ?on=date = one day only (from "Pick a date"); otherwise the 30-day grid starting at ?from=
  const one = isUsableDate(q.on) && q.on >= today ? q.on : null;
  const asked = one ?? (isUsableDate(q.from) ? q.from : today);
  const from = asked < today ? today : asked; // past nights are not shown
  const hotels = await listHotels();
  const h = resolveHotel(q.hotel, hotels);
  const hotel = h.id;
  const show: Show | undefined = typeof q.show === 'string' && q.show in KIND ? (q.show as Show) : undefined;
  const got = h.unknown ? { rows: [] as GridRow[], error: null } : await availabilityGrid(from, hotel, one ? 1 : DAYS);
  const grid = show ? { ...got, rows: got.rows.filter((r) => r.nights.some((n) => cellState(n).kind === KIND[show])) } : got;
  const span = one ? 1 : DAYS;
  const days = Array.from({ length: span }, (_, i) => addDays(from, i));
  const link = (f: string, sh: string | null = show ?? null, day = false) => `/admin/availability?${day ? 'on' : 'from'}=${f}${hotel ? `&hotel=${hotel}` : ''}${sh ? `&show=${sh}` : ''}`;
  const months = [...new Set(days.map((d) => fmt(d, { month: 'long', year: 'numeric' })))].join(' – ');

  return (
    <>
      <p className="small"><Link href="/admin">← Overview</Link></p>
      <h1>Availability</h1>
      <p className="mute">{one
        ? <>Free rooms on <strong>{fmt(from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</strong>. The same numbers guests see when they book.</>
        : <>Free rooms per night, {fmt(from, { day: 'numeric', month: 'short' })} to {fmt(days[DAYS - 1], { day: 'numeric', month: 'short', year: 'numeric' })}. The same numbers guests see when they book.</>}</p>

      <form className="today-bar" method="get">
        {one ? (from > today && <Link className="btn btn-ghost btn-small" href={link(addDays(from, -1), null, true)}>← Previous day</Link>)
          : from > today && <Link className="btn btn-ghost btn-small" href={link(addDays(from, -DAYS) < today ? today : addDays(from, -DAYS))}>← {DAYS} days earlier</Link>}
        <HotelInput hotels={hotels} defaultValue={h.typed} className="avail-hotel" />
        <input type="date" name="from" defaultValue={from} min={today} aria-label="Start date" />
        {show && <input type="hidden" name="show" value={show} />}
        <button className="btn btn-small" type="submit">Show</button>
        {one
          ? <><Link className="btn btn-ghost btn-small" href={link(addDays(from, 1), null, true)}>Next day →</Link>
              <Link className="btn btn-ghost btn-small" href={link(from)}>Show {DAYS} days from here</Link></>
          : <Link className="btn btn-ghost btn-small" href={link(addDays(from, DAYS))}>{DAYS} days later →</Link>}
        <PickDate min={today} hotel={hotel} show={show} />
        {(from !== today || one) && <Link className="btn btn-ghost btn-small" href={`/admin/availability?${new URLSearchParams(hotel ? { hotel } : {})}`}>Back to today</Link>}
      </form>

      <nav className="avail-filter" aria-label="Show only">
        <span className="small mute">Show only:</span>
        {FILTERS.map(([k, label]) => (
          <Link key={k || 'all'} href={link(from, k || null)} className={`avail-chip ${(show ?? '') === k ? 'is-on' : ''}`} aria-current={(show ?? '') === k ? 'true' : undefined}>{label}</Link>
        ))}
      </nav>

      <p className="avail-legend small">
        <span className="avail-cell avail-ok">3</span> rooms free
        <span className="avail-cell avail-low">1</span> last room
        <span className="avail-cell avail-full">Full</span>
        <span className="avail-cell avail-over">Over</span> more taken than the hotel has
        <span className="avail-cell avail-closed">Closed</span>
        <span className="mute">Hover over a box for details.</span>
      </p>

      {grid.error && <div className="card"><strong>{grid.error}</strong></div>}
      {!grid.error && !grid.rows.length && <div className="card mute">{h.unknown ? `No hotel is called “${h.typed}”. Pick one from the list.` : show ? `No room has a “${FILTERS.find((f) => f[0] === show)![1].toLowerCase()}” night between ${fmt(from, { day: 'numeric', month: 'short' })} and ${fmt(days[DAYS - 1], { day: 'numeric', month: 'short' })}.` : 'No rooms to show. Add rooms in the sheet and press Sync.'}</div>}

      {grid.rows.length > 0 && (
        <div className="admin-table-wrap avail-wrap">
          <table className={`avail-table ${one ? "avail-day" : ""}`}>
            <thead>
              <tr>
                <th className="avail-name">{months}</th>
                {days.map((d) => (
                  <th key={d} className={`${isWeekend(d) ? 'avail-we' : ''} ${d === from && from !== today ? 'avail-pick' : ''}`.trim() || undefined}>
                    <span className="avail-dow">{fmt(d, { weekday: 'short' })}</span>{fmt(d, { day: 'numeric' })}
                  </th>
                ))}
                {one && <th className="avail-detail">Details</th>}
              </tr>
            </thead>
            {byHotel(grid.rows).map((rooms) => (
              <tbody key={rooms[0].hotelId}>
                <tr className="avail-hotel-row">
                  <th className="avail-name" scope="rowgroup">
                    {rooms[0].hotel}
                    {rooms[0].hotelStatus !== 'live' && <span className="tag tag-warn">{rooms[0].hotelStatus}</span>}
                  </th>
                  <td colSpan={one ? 2 : span} />
                </tr>
                {rooms.map((r) => (
                  <tr key={r.roomTypeId}>
                    <th className="avail-name avail-room" scope="row">{r.room} <span className="mute">({r.nights[0]?.room_count ?? 0})</span></th>
                    {r.nights.map((n) => {
                      const s = cellState(n);
                      return (
                        <td key={n.night} className={isWeekend(n.night) ? 'avail-we' : undefined}>
                          <span className={`avail-cell avail-${s.kind} ${show && s.kind !== KIND[show] ? 'avail-dim' : ''}`} title={`${r.room}, ${fmt(n.night, { weekday: 'short', day: 'numeric', month: 'short' })}: ${cellNote(n)}`}>{s.text}</span>
                        </td>
                      );
                    })}
                    {one && r.nights[0] && <td className="avail-detail small">{cellNote(r.nights[0])}</td>}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  );
}

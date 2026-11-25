import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { listDay, todayIst, type AdminBooking } from '@/lib/adminBookings';
import { formatPaise } from '@/lib/money';
import { isUsableDate } from '@/lib/dates';
import { formatPhone } from '@/lib/validate';
import { attentionText } from '@/lib/waValues';

export const metadata = { title: 'Today' };
export const dynamic = 'force-dynamic';

const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const nights = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Bookings grouped by hotel name, hotels in A–Z order. */
function byHotel(rows: AdminBooking[]) {
  const m = new Map<string, AdminBooking[]>();
  for (const b of rows) m.set(b.hotel, [...(m.get(b.hotel) ?? []), b]);
  return [...m].sort(([a], [b]) => a.localeCompare(b));
}

function Guest({ b, leaving }: { b: AdminBooking; leaving: boolean }) {
  const guests = b.adults + b.children;
  return (
    <li className="today-guest">
      <div className="today-guest-head">
        <strong>{b.guest}</strong>
        <span className="small mute nowrap">{formatPhone(b.phone)}</span>
      </div>
      <div className="small">
        {b.rooms.map((r) => `${r.rooms} × ${r.name}`).join(', ')} · {plural(guests, 'guest')} · {plural(nights(b.check_in, b.check_out), 'night')}
      </div>
      <div className="small mute">
        {b.code} · {leaving ? `Arrived ${shortDay(b.check_in)}` : `Leaves ${shortDay(b.check_out)}`}
        {!leaving && b.arrival_window && <> · Arriving {b.arrival_window}</>}
      </div>
      {b.notes && <div className="small today-note">Note: {b.notes}</div>}
      <div>
        {b.paid_paise >= b.total_paise
          ? <span className="tag tag-ok">Paid {formatPaise(b.paid_paise)}</span>
          : <span className="tag tag-warn">Paid {formatPaise(b.paid_paise)} of {formatPaise(b.total_paise)}</span>}
        {b.status === 'checked_in' && <span className="tag tag-ok">Checked in</span>}
        {b.status === 'cancel_requested' && <span className="tag tag-warn" title="The guest asked to cancel. The room is still held until you decide (Bookings → Cancel).">Wants to cancel</span>}
      </div>
      {b.needs_attention && <div className="small"><span className="tag tag-no">Check: {attentionText(b.needs_attention)}</span> <Link href={`/admin/bookings?status=${b.status}`}>Open in Bookings</Link></div>}
    </li>
  );
}

function Section({ title, rows, leaving, empty }: { title: string; rows: AdminBooking[]; leaving: boolean; empty: string }) {
  return (
    <section className="today-col">
      <h2>{title} <span className="mute">({rows.length})</span></h2>
      {!rows.length && <div className="card mute">{empty}</div>}
      {byHotel(rows).map(([hotel, list]) => (
        <div className="card today-hotel" key={hotel}>
          <h3>{hotel} <span className="small mute">· {list.length}</span></h3>
          <ul>{list.map((b) => <Guest key={b.id} b={b} leaving={leaving} />)}</ul>
        </div>
      ))}
    </section>
  );
}

export default async function Today({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const today = todayIst();
  const asked = (await searchParams).date;
  const date = isUsableDate(asked) ? asked : today; // ?date=yyyy-mm-dd, a real date (anything else shows today)
  const { arriving, leaving, error } = await listDay(date);
  const isToday = date === today;

  return (
    <>
      <p className="small"><Link href="/admin">← Overview</Link></p>
      <h1>{isToday ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : 'Arrivals and departures'}</h1>
      <p className="mute">{longDay(date)}</p>

      <form className="today-bar" method="get">
        <Link className="btn btn-ghost btn-small" href={`/admin/today?date=${addDays(date, -1)}`}>← Day before</Link>
        <input type="date" name="date" defaultValue={date} aria-label="Pick a day" />
        <button className="btn btn-small" type="submit">Show</button>
        <Link className="btn btn-ghost btn-small" href={`/admin/today?date=${addDays(date, 1)}`}>Next day →</Link>
        {!isToday && <Link className="btn btn-ghost btn-small" href="/admin/today">Back to today</Link>}
      </form>

      {error ? <div className="card"><strong>{error}</strong></div> : (
        <>
          <p className="today-count"><strong>{arriving.length} arriving</strong> · <strong>{leaving.length} leaving</strong></p>
          <div className="today-cols">
            <Section title="Arriving (check-in)" rows={arriving} leaving={false} empty={isToday ? 'Nobody arrives today.' : 'Nobody arrives on this day.'} />
            <Section title="Leaving (check-out)" rows={leaving} leaving empty={isToday ? 'Nobody leaves today.' : 'Nobody leaves on this day.'} />
          </div>
        </>
      )}
    </>
  );
}

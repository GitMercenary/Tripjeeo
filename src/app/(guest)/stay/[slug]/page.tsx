import Link from 'next/link';
import { notFound } from 'next/navigation';
import { freeRooms, liveHotel } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ in?: string; out?: string }> };

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export default async function StayPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const q = await searchParams;
  const hotel = await liveHotel(slug);
  if (!hotel) notFound(); // draft / hidden / paused hotels are 404 for guests

  const dates = q.in && q.out && ISO.test(q.in) && ISO.test(q.out) && q.out > q.in ? { from: q.in, to: q.out } : null;
  const free = dates
    ? await Promise.all(hotel.room_types.map((r) => freeRooms(r.id, dates.from, dates.to)))
    : hotel.room_types.map(() => null);

  return (
    <>
      <p><Link href="/">← All stays</Link></p>
      <h1>{hotel.name}</h1>
      <p className="mute">
        {hotel.area} · Check-in {hotel.check_in_time.slice(0, 5)} · Check-out {hotel.check_out_time.slice(0, 5)}
      </p>
      <p>{hotel.description}</p>
      <p>{hotel.amenities.map((a) => <span key={a} className="pill" style={{ marginRight: 6 }}>{a}</span>)}</p>

      <h2>Choose rooms</h2>
      {hotel.room_types.map((r, i) => (
        <div key={r.id} className="card">
          <strong>{r.name}</strong> <span className="mute">· up to {r.max_guests} guests{r.meals ? ` · ${r.meals}` : ''}</span>
          <div>{formatPaise(r.weekday_price_paise)} weekdays · {formatPaise(r.weekend_price_paise)} Fri/Sat</div>
          {dates && <div className="mute">{free[i] === null ? '…' : free[i] === 0 ? 'Full on these dates' : `${free[i]} left`}</div>}
          {dates && (free[i] ?? 0) > 0 && (
            <Link className="btn" href={`/checkout?hotel=${hotel.id}&rt=${r.id}&in=${dates.from}&out=${dates.to}`}>Select</Link>
          )}
        </div>
      ))}

      <h2>Cancellation</h2>
      <p>{hotel.cancellation_policy}</p>
      <p className="mute">📍 Exact location is shared after booking.</p>
    </>
  );
}

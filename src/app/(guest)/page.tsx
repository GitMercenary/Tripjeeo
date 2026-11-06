import Link from 'next/link';
import { brand } from '@/config/brand';
import { liveHotels } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';

export const revalidate = 60; // cached HTML, refreshed each minute → instant first paint

export default async function Home() {
  const hotels = await liveHotels();
  return (
    <>
      <h1>{brand.tagline}</h1>
      <form action="/" className="card" style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr 1fr auto' }}>
        <input type="date" name="in" aria-label="Check in" />
        <input type="date" name="out" aria-label="Check out" />
        <select name="guests" aria-label="Guests" defaultValue="2">
          <option value="1">1 guest</option>
          <option value="2">2 guests</option>
          <option value="3">3 guests</option>
          <option value="4">4 guests</option>
        </select>
        <button className="btn" type="submit">Search</button>
      </form>
      {hotels.length === 0 ? (
        <p className="mute">No stays to show yet (database not connected, or no hotel is Live).</p>
      ) : (
        <div className="grid">
          {hotels.map((h) => (
            <Link key={h.id} href={`/stay/${h.slug}`} className="card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <strong>{h.name}</strong>
              <div className="mute">{h.area}</div>
              {h.from_paise !== null && <div>from {formatPaise(h.from_paise)} / night</div>}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

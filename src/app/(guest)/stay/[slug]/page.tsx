import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { loadStay } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatRange, formatTime, parseSearch, searchQuery } from '@/lib/dates';
import { SearchForm } from '@/components/SearchForm';
import { NotConnected } from '@/components/NotConnected';
import { Gallery } from '@/components/Gallery';
import { TagList } from '@/components/TagList';
import { WishButton } from '@/components/WishButton';
import { cookies } from 'next/headers';
import { WISH_COOKIE, parseWishlist } from '@/lib/wishlist';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ in?: string; out?: string; guests?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { data } = await loadStay(slug, null, null, 2);
  return data ? { title: data.name, description: data.description ?? undefined } : { title: 'Stay not found' };
}

export default async function StayPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const s = parseSearch(await searchParams);
  const wish = parseWishlist((await cookies()).get(WISH_COOKIE)?.value);
  const res = await loadStay(slug, s.in, s.out, s.guests);
  if (res.error) return <NotConnected error={res.error} />;
  const hotel = res.data;
  if (!hotel) notFound(); // draft / hidden / paused resorts are 404 for guests

  const back = s.dated ? `/${searchQuery(s)}#stays` : '/#stays';
  const nightsLabel = hotel.nights === 1 ? '1 night' : `${hotel.nights} nights`;

  return (
    <>
      <p className="small"><Link href={back}>← Back to stays</Link></p>
      <Gallery photos={(hotel.photos ?? []).flatMap((p) => (p.url ? [p.url] : []))} name={hotel.name} label={hotel.area ?? 'Dandeli'} />
      <div className="stay-title">
        <h1>{hotel.name}</h1>
        <WishButton slug={hotel.slug} name={hotel.name} saved={wish.includes(hotel.slug)} big />
      </div>
      <p className="mute small">
        {hotel.area} · Check-in {formatTime(hotel.check_in_time)} · Check-out {formatTime(hotel.check_out_time)}
      </p>
      {hotel.description && <p>{hotel.description}</p>}
      <TagList tags={hotel.amenities} />

      <h2 id="rooms">Choose your room</h2>
      {!hotel.dated && <p className="mute small">Pick dates to see what’s free and the price for your stay.</p>}
      {s.dated && s.in && s.out ? (
        // Dates already chosen: one short line; "Change" opens the full form (works without JavaScript).
        <details className="card trip">
          <summary>
            <span>📅 <strong>{formatRange(s.in, s.out)}</strong> · {s.guests} {s.guests === 1 ? 'guest' : 'guests'}</span>
            <span className="trip-change">Change</span>
          </summary>
          <SearchForm action={`/stay/${hotel.slug}#rooms`} in={s.in} out={s.out} guests={s.guests} />
        </details>
      ) : (
        <SearchForm action={`/stay/${hotel.slug}#rooms`} in={s.in} out={s.out} guests={s.guests} />
      )}
      {s.problem && <div className="alert">{s.problem}</div>}

      {hotel.room_types.length === 0 && <p className="mute">No rooms are open for booking here right now.</p>}

      {hotel.room_types.map((r) => {
        const fits = r.free !== null && r.free >= r.need;
        const maxRooms = Math.min(r.free ?? 0, 20);
        return (
          <div key={r.id} className="card room">
            <div className="room-head">
              {/* Room photo thumbnail (placeholder until photos arrive). Remove this div + .room-thumb CSS to undo. */}
              <div className="room-thumb">
                {r.photos?.[0]?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={r.photos[0].url} alt={r.name} loading="lazy" />
                ) : (
                  <span>Photo soon</span>
                )}
              </div>
              <div>
              <h3>{r.name}</h3>
              <div className="room-facts">
                <span>👤 Up to {r.max_guests} {r.max_guests === 1 ? 'guest' : 'guests'}</span>
                {r.meals && <span>🍽 {r.meals}</span>}
              </div>
              </div>
            </div>
            {r.description && <div className="small mute">{r.description}</div>}

            {!hotel.dated || r.free === null || r.stay_paise === null ? (
              <div className="small">
                {formatPaise(r.weekday_price_paise)} <span className="mute">/ night, Sun–Thu ·</span> {formatPaise(r.weekend_price_paise)} <span className="mute">Fri–Sat</span>
              </div>
            ) : r.free === 0 ? (
              <span className="tag tag-no">Full on these dates</span>
            ) : (
              <form action="/checkout" method="get" className="room-buy">
                <input type="hidden" name="hotel" value={hotel.id} />
                <input type="hidden" name="rt" value={r.id} />
                <input type="hidden" name="in" value={s.in ?? ''} />
                <input type="hidden" name="out" value={s.out ?? ''} />
                <input type="hidden" name="guests" value={s.guests} />
                <div className="room-price">
                  <div>
                    <span className="amount">{formatPaise(r.stay_paise)}</span>
                    <div className="mute small">per room · {nightsLabel}</div>
                  </div>
                  {r.free <= 3 ? <span className="tag tag-warn">Only {r.free} left</span> : <span className="tag tag-ok">{r.free} free</span>}
                </div>
                {!fits && <div className="small mute">{s.guests} guests need {r.need} of these rooms.</div>}
                <div className="room-actions">
                  <label htmlFor={`rooms-${r.id}`} className="small">Rooms</label>
                  <select id={`rooms-${r.id}`} name="rooms" defaultValue={String(Math.min(r.need, maxRooms))}>
                    {Array.from({ length: maxRooms }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <button className="btn" type="submit">Reserve</button>
                </div>
              </form>
            )}
          </div>
        );
      })}

      {hotel.dated && s.in && s.out && (
        <p className="mute small">Showing {formatRange(s.in, s.out)} · {nightsLabel} · {s.guests} {s.guests === 1 ? 'guest' : 'guests'}. Rooms are held for 10 minutes while you pay.</p>
      )}

      <h2>Cancellation</h2>
      <p>{hotel.cancellation_policy ?? 'See our cancellation policy.'} Refunds are handled by our team within 5–7 working days.</p>
      {hotel.house_rules && (<><h2>Good to know</h2><p>{hotel.house_rules}</p></>)}
      <h2>Where it is</h2>
      <p className="mute">{hotel.area}, Dandeli. The exact location pin is shared after booking.</p>
    </>
  );
}

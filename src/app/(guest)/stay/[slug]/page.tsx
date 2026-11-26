import Link from 'next/link';
import { ReserveBar, RoomPicker } from '@/components/RoomPicker';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { loadStay, searchStays } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatRange, formatTime, parseSearch, searchQuery } from '@/lib/dates';
import { SearchForm } from '@/components/SearchForm';
import { NotConnected } from '@/components/NotConnected';
import { Gallery } from '@/components/Gallery';
import { Offers } from '@/components/Offers';
import { RoomThumb } from '@/components/RoomThumb';
import { StayCard } from '@/components/StayCard';
import { roomFactIcon } from '@/lib/stayTags';
import { WishButton } from '@/components/WishButton';
import { brand } from '@/config/brand';
import { areaInfo, mapLinkUrl } from '@/lib/areas';
import { AreaMap } from '@/components/AreaMap';
import { serverWishlist } from '@/lib/wishlistServer';

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ in?: string; out?: string; guests?: string; adults?: string; children?: string; place?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { data } = await loadStay(slug, null, null, 2);
  return data ? { title: data.name, description: data.description ?? undefined } : { title: 'Stay not found' };
}

export default async function StayPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const q = await searchParams;
  const s = parseSearch(q);
  // The place filter from the list (only passed back, the home page checks it again).
  const place = typeof q.place === 'string' && /^[\p{L} .'-]{1,40}$/u.test(q.place) ? q.place : '';
  // The stay, the "more stays" list and the wishlist load together.
  const [wish, res, more] = await Promise.all([serverWishlist(), loadStay(slug, s.in, s.out, s.guests), searchStays(s.in, s.out, s.guests)]);
  if (res.error) return <NotConnected error={res.error} />;
  const hotel = res.data;
  if (!hotel) notFound(); // draft / hidden / paused resorts are 404 for guests

  const where = areaInfo(hotel.area);

  // "More stays": same area first, then the rest; free ones before sold-out; four at most.
  const near = (more.data?.hotels ?? [])
    .filter((h) => h.slug !== hotel.slug)
    .sort((a, b) => Number(b.area === hotel.area) - Number(a.area === hotel.area) || Number(a.sold_out) - Number(b.sold_out))
    .slice(0, 4);
  const carry = searchQuery(s);
  const back = s.dated || place ? `/${searchQuery(s, place ? { place } : {})}#stays` : '/#stays';
  const nightsLabel = hotel.nights === 1 ? '1 night' : `${hotel.nights} nights`;
  const page = `${hotel.id}:${s.in ?? ''}:${s.out ?? ''}:${s.guests}`;

  return (
    <>
      <p className="small"><Link href={back}>← Back to stays</Link></p>
      <Gallery photos={(hotel.photos ?? []).flatMap((p) => (p.url ? [p.url] : []))} name={hotel.name} label={hotel.area ?? 'Dandeli'} />
      <div className="stay-title">
        <h1>{hotel.name}</h1>
        <WishButton slug={hotel.slug} name={hotel.name} saved={wish.includes(hotel.slug)} big />
      </div>
      <p className="stay-loc">
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.6 7-12.2A7 7 0 0 0 5 9.8C5 15.4 12 22 12 22z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><circle cx="12" cy="9.8" r="2.6" fill="currentColor" /></svg>
        <span>{hotel.area ? `${hotel.area}, ` : ''}{brand.region}</span>
      </p>
      <p className="stay-times mute small">
        <span>🕑 Check-in {formatTime(hotel.check_in_time)}</span>
        <span>🕚 Check-out {formatTime(hotel.check_out_time)}</span>
      </p>
      {hotel.description && (
        <>
          <h2>About this place</h2>
          <p className="stay-about">{hotel.description}</p>
        </>
      )}

      <h2 id="rooms">Choose your room</h2>
      {!hotel.dated && <p className="mute small">Pick dates to see what’s free and the price for your stay.</p>}
      {s.dated && s.in && s.out ? (
        // Dates already chosen: one short line; "Change" opens the full form (works without JavaScript).
        <details className="card trip">
          <summary>
            <span>📅 <strong>{formatRange(s.in, s.out)}</strong> · {s.guests} {s.guests === 1 ? 'guest' : 'guests'}</span>
            <span className="trip-change">Change</span>
          </summary>
          <SearchForm action={`/stay/${hotel.slug}#rooms`} in={s.in} out={s.out} adults={s.adults} childCount={s.children} />
        </details>
      ) : (
        <SearchForm action={`/stay/${hotel.slug}#rooms`} in={s.in} out={s.out} adults={s.adults} childCount={s.children} />
      )}
      {s.problem && <div className="alert">{s.problem}</div>}
      {s.note && <div className="alert">{s.note}</div>}

      {hotel.room_types.length === 0 && <p className="mute">No rooms are open for booking here right now.</p>}

      {hotel.room_types.map((r) => {
        const fits = r.free !== null && r.free >= r.need;
        // Never offer more than can be booked online at once (free rooms and the unpaid-hold share).
        const maxRooms = Math.min(r.online_max ?? r.free ?? 0, r.free ?? 0, 20);
        return (
          <div key={r.id} className="card room">
            {/* Left: photo, name, facts. Right (PC) / below (phone): price and Reserve. */}
            <div className="room-main">
              <div className="room-head">
                <RoomThumb photos={(r.photos ?? []).flatMap((p) => (p.url ? [p.url] : []))} name={r.name} />
                <div>
                  <h3>{r.name}</h3>
                  <div className="room-facts">
                    <span>👤 Up to {r.max_guests} {r.max_guests === 1 ? 'guest' : 'guests'}</span>
                    {r.meals && <span>🍽 {r.meals}</span>}
                  </div>
                </div>
              </div>
              {r.description && (
                // Bed type, size, bathroom… written as "1 king bed · 240 sq ft · Attached bathroom".
                <ul className="room-desc">
                  {r.description.split('·').map((f) => f.trim()).filter(Boolean).map((f) => (
                    <li key={f}><span aria-hidden="true">{roomFactIcon(f)}</span> {f}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="room-side">
            {!hotel.dated || r.free === null || r.stay_paise === null ? (
              <div className="room-rates">
                <div className="rate"><span className="mute small">Sun–Thu</span><span><span className="amount">{formatPaise(r.weekday_price_paise)}</span> <span className="mute small">/ night</span></span></div>
                <div className="rate"><span className="mute small">Fri–Sat</span><span><span className="amount">{formatPaise(r.weekend_price_paise)}</span> <span className="mute small">/ night</span></span></div>
                <a className="btn btn-ghost btn-block" href="#rooms">Pick dates to reserve</a>
              </div>
            ) : r.free === 0 ? (
              <span className="tag tag-no">Full on these dates</span>
            ) : (
              <div className="room-buy">
                <div className="room-price">
                  <div>
                    <span className="amount">{formatPaise(r.stay_paise)}</span>
                    <div className="mute small">{r.max_guests === 1 ? 'per bed' : 'per room'} · {nightsLabel}</div>
                  </div>
                  {r.free <= 3 ? <span className="tag tag-warn">Only {r.free} left</span> : <span className="tag tag-ok">{r.free} free</span>}
                </div>
                {r.need > 1 && (
                  <div className="small mute">
                    {s.guests} guests need {r.need} of these rooms{fits ? '' : `, and only ${r.free} ${r.free === 1 ? 'is' : 'are'} free`}.
                  </div>
                )}
                {maxRooms > 0
                  ? <RoomPicker page={page} id={r.id} max={maxRooms} pricePaise={r.stay_paise} />
                  : <div className="small mute">Other guests are paying for these rooms right now. Try again in a few minutes.</div>}
              </div>
            )}
            </div>
          </div>
        );
      })}

      {hotel.dated && s.in && s.out && hotel.room_types.some((r) => (r.free ?? 0) > 0) && (
        <ReserveBar page={page} nightsLabel={nightsLabel}
          hidden={{ hotel: hotel.id, in: s.in, out: s.out, guests: String(s.guests), adults: String(s.adults), children: String(s.children) }} />
      )}
      {hotel.dated && s.in && s.out && (
        <p className="mute small">Showing {formatRange(s.in, s.out)} · {nightsLabel} · {s.guests} {s.guests === 1 ? 'guest' : 'guests'}. Rooms are held for 10 minutes while you pay.</p>
      )}

      {hotel.amenities.length > 0 && (
        <>
          <h2>What this place offers</h2>
          <Offers tags={hotel.amenities} />
        </>
      )}

      <h2>Cancellation</h2>
      <p>{hotel.cancellation_policy ?? 'See our cancellation policy.'} Refunds are handled by our team within 5–7 working days.</p>
      {hotel.house_rules && (<><h2>Good to know</h2><p>{hotel.house_rules}</p></>)}
      <h2>Where it is</h2>
      <p>
        <strong>{hotel.area ?? 'Dandeli'}</strong>, {where.note}. The map shows the area; the exact location pin is shared after booking.
      </p>
      <AreaMap lat={where.lat} lng={where.lng} label={hotel.area ?? 'Dandeli'} />
      <p className="small">
        <a href={mapLinkUrl(where.lat, where.lng)} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a>
      </p>

      {near.length > 0 && (
        <section className="more-stays">
          <h2>{near.every((h) => h.area === hotel.area) ? `More stays in ${hotel.area}` : 'More stays to explore'}</h2>
          <div className="grid">
            {near.map((h) => (
              <StayCard key={h.slug} h={h} dated={!!more.data?.dated} nights={more.data?.nights ?? null} carry={carry} saved={wish.includes(h.slug)} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

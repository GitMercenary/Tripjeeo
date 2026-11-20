import Link from 'next/link';
import { brand } from '@/config/brand';
import { searchStays } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatRange, parseSearch, searchQuery } from '@/lib/dates';
import { SearchForm } from '@/components/SearchForm';
import { NotConnected } from '@/components/NotConnected';

type Props = { searchParams: Promise<{ in?: string; out?: string; guests?: string }> };

// Rendered per request: availability changes minute to minute. One SQL call (guest_search) per page.
export default async function Home({ searchParams }: Props) {
  const s = parseSearch(await searchParams);
  const res = await searchStays(s.in, s.out, s.guests);
  const r = res.data;
  const carry = s.dated ? searchQuery(s) : `?guests=${s.guests}`;
  const free = r?.hotels.filter((h) => !h.sold_out).length ?? 0;

  return (
    <>
      {/* Big logo + heading only on the first page; after a search the results take the space. */}
      {s.dated ? (
        <SearchForm action="/" in={s.in} out={s.out} guests={s.guests} />
      ) : (
        // On PC this becomes a full-width green band holding logo, heading and search. Phones look as before.
        <section className="hero-band">
          <div className="hero">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.logo} alt={brand.name} width={320} height={195} fetchPriority="high" />
            <h1>{brand.tagline}</h1>
            <p className="mute">Riverside cottages, jungle camps and homestays in {brand.region}.</p>
          </div>
          <SearchForm action="/" in={s.in} out={s.out} guests={s.guests} />
        </section>
      )}
      {s.problem && <div className="alert">{s.problem}</div>}
      <p className="mute small">Every stay is checked by our team. Pay online, get your booking on WhatsApp.</p>

      <section id="stays">
        {res.error ? (
          <NotConnected error={res.error} />
        ) : r && r.hotels.length === 0 ? (
          <p className="mute">No stays are open for booking yet. Please check back soon.</p>
        ) : r ? (
          <>
            <h2>
              {r.dated && s.in && s.out
                ? `${free} ${free === 1 ? 'stay' : 'stays'} free · ${formatRange(s.in, s.out)} · ${r.guests} ${r.guests === 1 ? 'guest' : 'guests'}`
                : 'All stays'}
            </h2>
            {r.dated ? (
              <p className="mute small">Prices are the total for {r.nights} {r.nights === 1 ? 'night' : 'nights'}, for all {r.guests} guests.</p>
            ) : (
              <p className="mute small">Pick your dates to see what’s free and the price for your stay.</p>
            )}
            {/* First page: card grid. After a search: one resort per row (wide screens; phones keep the cards). */}
            <div className={r.dated ? 'grid results' : 'grid'}>
              {r.hotels.map((h) => (
                <Link key={h.slug} href={`/stay/${h.slug}${carry}`} className={`card stay${h.sold_out ? ' soldout' : ''}`}>
                  <div className="thumb">{h.area ?? brand.region}</div>
                  <div className="stay-info">
                    <h3>{h.name}</h3>
                    <div className="mute small">{h.area ?? brand.region}</div>
                    <div className="tags">
                      {h.amenities.slice(0, 3).map((a) => <span key={a} className="pill">{a}</span>)}
                    </div>
                  </div>
                  <div className="price">
                    {r.dated ? (
                      h.sold_out ? (
                        <span className="tag tag-no">Sold out on these dates</span>
                      ) : (
                        <>
                          <span className="mute small">
                            {h.rooms_left !== null && h.rooms_left <= 3 ? <span className="tag tag-warn">Only {h.rooms_left} left</span> : 'Total'}
                          </span>
                          <span className="amount">{formatPaise(h.total_paise ?? 0)}</span>
                          <span className="mute small nights">for {r.nights} {r.nights === 1 ? 'night' : 'nights'}</span>
                        </>
                      )
                    ) : (
                      <>
                        <span className="mute small">from</span>
                        <span><span className="amount">{h.from_paise !== null ? formatPaise(h.from_paise) : '—'}</span> <span className="mute small">/ night</span></span>
                      </>
                    )}
                  </div>
                </Link>
              ))}
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}

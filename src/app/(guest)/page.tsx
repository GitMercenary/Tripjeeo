import Link from 'next/link';
import { brand } from '@/config/brand';
import { heroFromPrice, searchStays } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { SearchAnyway } from '@/components/SearchAnyway';
import { HeroSearchDock } from '@/components/HeroSearchDock';
import { AreaStrip } from '@/components/AreaStrip';
import { FadeUpGrid } from '@/components/FadeUpGrid';
import { SmoothAnchors } from '@/components/SmoothAnchors';
import { StayPeek } from '@/components/StayPeek';
import { HeroScroll } from '@/components/HeroScroll';
import { StayCard } from '@/components/StayCard';
import { StayCarousel } from '@/components/StayCarousel';
import { HomeSections } from '@/components/HomeSections';
import { tiers } from '@/config/homeSections';
import { serverWishlist } from '@/lib/wishlistServer';
import { formatRange, parseSearch, searchQuery } from '@/lib/dates';
import { SearchForm } from '@/components/SearchForm';
import { NotConnected } from '@/components/NotConnected';
import { StayFilters } from '@/components/StayFilters';
import { TAG_FILTERS, hasTags } from '@/lib/stayTags';
import { SortMenu } from '@/components/SortMenu';

type Props = { searchParams: Promise<{ in?: string; out?: string; guests?: string; adults?: string; children?: string; area?: string; place?: string; pmin?: string; pmax?: string; avail?: string; sort?: string; tag?: string | string[] }> };

// Rendered per request: availability changes minute to minute. One SQL call (guest_search) per page.
export default async function Home({ searchParams }: Props) {
  const q = await searchParams;
  const wish = await serverWishlist();
  const s = parseSearch(q);
  const res = await searchStays(s.in, s.out, s.guests);
  const r = res.data;
  // Hero price from the database (never typed in): the cheapest room in a live stay, per room. Only the first page shows it.
  const hp = !s.dated ? (await heroFromPrice()).data : null;
  const fromPrice = hp ? { label: formatPaise(hp.price_paise), unit: hp.unit === 'bed' ? 'per bed' : 'per room' } : null;
  // Destination: the areas come from the live resorts themselves. Chosen area's stays are listed first, the rest follow.
  const areas = [...new Set((r?.hotels ?? []).map((h) => h.area).filter((a): a is string => !!a))].sort();
  const area = typeof q.area === 'string' && areas.includes(q.area) ? q.area : null;
  const sorted = area && r ? [...r.hotels].sort((a, b) => Number(b.area === area) - Number(a.area === area)) : r?.hotels ?? [];

  // Filters (Place, Price, Availability) narrow the list. Unknown values are ignored.
  const place = typeof q.place === 'string' && areas.includes(q.place) ? q.place : '';
  const avail = s.dated && q.avail === 'free' ? 'free' : '';
  // Links to a stay keep the dates, guests and the chosen place, so "Back to stays" returns to the same list.
  const carry = searchQuery(s, place ? { place } : {});
  // Price per night in rupees (after a date search: the trip total ÷ nights).
  const perNight = (h: (typeof sorted)[number]) => {
    const p = r?.dated && h.total_paise !== null && r.nights ? h.total_paise / r.nights : h.from_paise;
    return p === null ? null : p / 100;
  };
  // Slider bounds = our cheapest and dearest stay, rounded to ₹100.
  const prices = sorted.map(perNight).filter((p): p is number => p !== null);
  const lo = prices.length ? Math.floor(Math.min(...prices) / 100) * 100 : 0;
  const hi = prices.length ? Math.ceil(Math.max(...prices) / 100) * 100 : 0;
  const num = (v: unknown, d: number) => { const n = Number(v); return typeof v === 'string' && Number.isFinite(n) ? n : d; };
  const pmin = Math.max(lo, Math.min(hi, num(q.pmin, lo)));
  const pmax = Math.max(pmin, Math.min(hi, num(q.pmax, hi)));
  const priceOn = pmin > lo || pmax < hi;
  // Amenity chips (?tag=pool&tag=breakfast): a stay must have all of them. Only chips some live stay can match are offered.
  const tagsOffered = TAG_FILTERS.filter((t) => sorted.some((h) => hasTags(h.amenities, [t.key]))).map((t) => t.key);
  const tags = [...new Set([q.tag ?? []].flat())].filter((t) => (tagsOffered as string[]).includes(t));
  const hotels = sorted.filter((h) => {
    if (place && h.area !== place) return false;
    if (tags.length && !hasTags(h.amenities, tags)) return false;
    if (avail && h.sold_out) return false;
    if (priceOn) {
      const p = perNight(h);
      if (p === null || p < pmin || p > pmax) return false;
    }
    return true;
  });
  // Sort: recommended (as listed) or by price per night; unpriced stays go last.
  const sort = q.sort === 'low' || q.sort === 'high' ? q.sort : 'rec';
  if (sort !== 'rec') {
    const dir = sort === 'low' ? 1 : -1;
    hotels.sort((a, b) => {
      const pa = perNight(a), pb = perNight(b);
      if (pa === null || pb === null) return Number(pa === null) - Number(pb === null);
      return (pa - pb) * dir;
    });
  }
  // Current query as URL params (sort left out), for the sort menu and the chip / area links.
  const base = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (k !== 'sort') for (const x of [v ?? []].flat()) base.append(k, x);
  const linkWith = (edit: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(base);
    edit(p);
    if (sort !== 'rec') p.set('sort', sort);
    const qs = p.toString();
    return `/${qs ? `?${qs}` : ''}#stays`;
  };
  // Explore by area: a tile per area, photo from its first stay, count of stays there.
  const areaTiles = areas.map((a) => {
    const list = (r?.hotels ?? []).filter((h) => h.area === a);
    const on = place === a;
    return { name: a, count: list.length, photo: list.find((h) => h.photo?.url)?.photo?.url ?? null, on, href: linkWith((p) => { p.delete('place'); if (!on) p.set('place', a); }) };
  });
  const filtered = !!(place || priceOn || avail || tags.length);
  // The sliding row is only the plain first view; any search, filter, chosen area or price sort shows every result.
  // Luxury & Premium cards: how many live stays fall in each price range and the lowest price (rupees a night).
  const tierStats = Object.fromEntries(tiers.map((t) => {
    const ps = prices.filter((p) => p >= t.minPrice && (t.maxPrice === null || p <= t.maxPrice));
    return [t.key, { count: ps.length, from: ps.length ? Math.min(...ps) : null }];
  }));
  const slide = !r?.dated && !filtered && !area && sort === 'rec' && hotels.length > 1;
  const keep: Record<string, string> = {};
  if (s.in) keep.in = s.in;
  if (s.out) keep.out = s.out;
  keep.guests = String(s.guests);
  keep.adults = String(s.adults);
  keep.children = String(s.children);
  if (area) keep.area = area;
  if (q.sort === 'low' || q.sort === 'high') keep.sort = q.sort;
  const clearHref = `/${searchQuery(s, area ? { area } : {})}#stays`;

  const inArea = area ? hotels.filter((h) => h.area === area).length : 0;
  const free = hotels.filter((h) => !h.sold_out && (!area || h.area === area)).length;

  const trust = (
    <ul className="trust">
        {/* Brand icons: same green line style as the logo leaf. */}
        <li>
          <span className="trust-ic" aria-hidden="true">
            {/* Shield with a leaf: verified stays */}
            <svg viewBox="0 0 24 24"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" /><path d="M9 14c0-3 2.5-5 6-5 0 3.5-2 6-5 6l-1-1zm0 0l3-3" /></svg>
          </span>
          Every stay verified by our team
        </li>
        <li>
          <span className="trust-ic" aria-hidden="true">
            {/* Lock with a keyhole: secure payment */}
            <svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5M12 14.5v2.5" /></svg>
          </span>
          Secure online payment
        </li>
        <li>
          <span className="trust-ic" aria-hidden="true">
            {/* Chat bubble with a tick: confirmed on WhatsApp */}
            <svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 1 1 3.6 6.7L4 20l1.3-3.5A7.9 7.9 0 0 1 4 12z" /><path d="M8.5 12.2l2.3 2.3 4.7-4.7" /></svg>
          </span>
          Confirmed on WhatsApp
        </li>
      </ul>
  );

  return (
    <>
      {/* Big logo + heading only on the first page; after a search the results take the space. */}
      {s.dated ? (
        <SearchForm action="/" in={s.in} out={s.out} adults={s.adults} childCount={s.children} areas={areas} area={area} />
      ) : (
        // Full-screen river photo under the header; left-aligned headline, price + trust row, dark search panel, one line below.
        <HeroScroll>
        <section className="hero-band">
          {/* Stage 2 photo (computer and tablet; see HeroScroll). Replace public/photos/hero.jpg with a real Tripjeeo photo. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="hero-photo2" aria-hidden="true"><img src="/photos/hero.jpg" alt="" loading="lazy" decoding="async" /></div>
          <div className="hero">
            {/* Each sentence on its own line on wide screens ("Stay by the Kali." / "Book in a minute."); phones wrap freely. */}
            <h1>{brand.tagline.split(/(?<=\.)\s+/).map((part, i) => <span key={i} className="h1-line">{part} </span>)}</h1>
            <p className="hero-sub">Riverside cottages, jungle camps and homestays in {brand.region}.</p>
          </div>
          <div className="hero-facts">
            {fromPrice && (
              <p className="hero-price">
                Riverside stays from <strong>{fromPrice.label}</strong> a night <span className="hero-note">{fromPrice.unit}, taxes extra</span>
              </p>
            )}
            {trust}
          </div>
          {/* Dark search panel: the fields, then "search without dates" on the left and a reassurance on the right. */}
          {/* After scrolling away, the navbar gets a search pill that brings this same panel down (HeroSearchDock). */}
          <div className="hero-more">
          <HeroSearchDock>
            <div className="hero-panel">
              <SearchForm id="hero-search" compact action="/" in={s.in} out={s.out} adults={s.adults} childCount={s.children} areas={areas} area={area} submitLabel="Search stays" />
              <div className="hero-panel-foot">
                <SearchAnyway form="hero-search" />
                <span>You can add dates later</span>
              </div>
            </div>
          </HeroSearchDock>
          <p className="hero-how">
            Search, choose your stay, pay securely, then get confirmation on WhatsApp. Not sure yet?{' '}
            <a href="#areas">Browse by area →</a> or{' '}
            {/* TODO: point to the stay-finder once it exists (a few questions → matching stays). For now: all stays. */}
            <a href="#stays">Help me choose</a>
          </p>
          <a href="#stays" className="hero-cue">See all stays <span aria-hidden="true">↓</span></a>
          </div>
        </section>
        </HeroScroll>
      )}
      <SmoothAnchors />
      <StayPeek />
      {s.problem && <div className="alert">{s.problem}</div>}
      {s.note && <div className="alert">{s.note}</div>}
      {s.dated && trust}

      {/* Explore by area only on the first home page, not on search results. */}
      {!s.dated && areaTiles.length > 1 && (
        <section id="areas" className="areas" aria-labelledby="areas-h">
          <div className="areas-head">
            <h2 id="areas-h">Explore by area</h2>
            <span className="swipe-hint small mute" aria-hidden="true">Drag to explore →</span>
          </div>
          <AreaStrip tiles={areaTiles} />
        </section>
      )}

      <section id="stays">
        {res.error ? (
          <NotConnected error={res.error} />
        ) : r && r.hotels.length === 0 ? (
          <p className="mute">No stays are open for booking yet. Please check back soon.</p>
        ) : r ? (
          <>
            <StayFilters clearHref={clearHref} tagsOffered={tagsOffered} tags={tags} keep={keep} places={areas} place={place} price={{ lo, hi, min: pmin, max: pmax, on: priceOn }} avail={avail} dated={!!r.dated}
              sort={<SortMenu base={base.toString()} sort={sort} />}
              title={r.dated && s.in && s.out
                ? `${free} ${free === 1 ? 'stay' : 'stays'} free${area ? ` in ${area}` : ''} · ${formatRange(s.in, s.out)} · ${r.guests} ${r.guests === 1 ? 'guest' : 'guests'}`
                : area ? `Stays in ${area}` : 'All stays'} />
            {area && !place && <p className="small">{inArea} in {area} first, then other stays around Dandeli.</p>}
            {r.dated ? (
              <p className="mute small">Prices are the total for {r.nights} {r.nights === 1 ? 'night' : 'nights'}, for all {r.guests} guests.</p>
            ) : (
              <p className="mute small">Pick your dates to see what’s free and the price for your stay.</p>
            )}
            {filtered && (
              <p className="small filters-count">
                Showing {hotels.length} of {r.hotels.length} stays · <Link href={clearHref}>Clear filters</Link>
              </p>
            )}
            {filtered && hotels.length === 0 && <p className="mute">No stays match these filters. Try another price or place.</p>}
            {/* First page, no dates, no filters, no chosen area: a sliding row of 4 with arrows (StayCarousel). After any search or
                filter: every match as cards, one resort per row on wide screens (phones keep the cards). */}
            {slide ? (
              <StayCarousel>
                {hotels.map((h) => (
                  <StayCard key={h.slug} h={h} dated={false} nights={r.nights} carry={carry} saved={wish.includes(h.slug)} />
                ))}
              </StayCarousel>
            ) : (
              <FadeUpGrid className={r.dated ? 'grid results' : 'grid'}>
                {hotels.map((h) => (
                  <StayCard key={h.slug} h={h} dated={!!r.dated} nights={r.nights} carry={carry} saved={wish.includes(h.slug)} />
                ))}
              </FadeUpGrid>
            )}
          </>
        ) : null}
      </section>

      {/* Luxury & Premium, Activities, Why choose us, Reviews: first home page only, not on search results. */}
      {!s.dated && <HomeSections stats={tierStats} />}
    </>
  );
}

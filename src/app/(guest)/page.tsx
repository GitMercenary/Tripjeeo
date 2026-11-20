import Link from 'next/link';
import { brand } from '@/config/brand';
import { searchStays } from '@/lib/catalog';
import { cookies } from 'next/headers';
import { StayCard } from '@/components/StayCard';
import { WISH_COOKIE, parseWishlist } from '@/lib/wishlist';
import { formatRange, parseSearch, searchQuery } from '@/lib/dates';
import { SearchForm } from '@/components/SearchForm';
import { NotConnected } from '@/components/NotConnected';
import { StayFilters } from '@/components/StayFilters';
import { TAG_FILTERS, hasTags } from '@/lib/stayTags';

type Props = { searchParams: Promise<{ in?: string; out?: string; guests?: string; area?: string; place?: string; pmin?: string; pmax?: string; avail?: string; tag?: string | string[] }> };

// Rendered per request: availability changes minute to minute. One SQL call (guest_search) per page.
export default async function Home({ searchParams }: Props) {
  const q = await searchParams;
  const wish = parseWishlist((await cookies()).get(WISH_COOKIE)?.value);
  const s = parseSearch(q);
  const res = await searchStays(s.in, s.out, s.guests);
  const r = res.data;
  const carry = s.dated ? searchQuery(s) : `?guests=${s.guests}`;

  // Destination: the areas come from the live resorts themselves. Chosen area's stays are listed first, the rest follow.
  const areas = [...new Set((r?.hotels ?? []).map((h) => h.area).filter((a): a is string => !!a))].sort();
  const area = typeof q.area === 'string' && areas.includes(q.area) ? q.area : null;
  const sorted = area && r ? [...r.hotels].sort((a, b) => Number(b.area === area) - Number(a.area === area)) : r?.hotels ?? [];

  // Filters (Place, Price, Availability) narrow the list. Unknown values are ignored.
  const place = typeof q.place === 'string' && areas.includes(q.place) ? q.place : '';
  const avail = s.dated && q.avail === 'free' ? 'free' : '';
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
  const filtered = !!(place || priceOn || avail || tags.length);
  const keep: Record<string, string> = {};
  if (s.in) keep.in = s.in;
  if (s.out) keep.out = s.out;
  keep.guests = String(s.guests);
  if (area) keep.area = area;
  const clearHref = `/${searchQuery(s, area ? { area } : {})}#stays`;

  const inArea = area ? hotels.filter((h) => h.area === area).length : 0;
  const free = hotels.filter((h) => !h.sold_out && (!area || h.area === area)).length;

  return (
    <>
      {/* Big logo + heading only on the first page; after a search the results take the space. */}
      {s.dated ? (
        <SearchForm action="/" in={s.in} out={s.out} guests={s.guests} areas={areas} area={area} />
      ) : (
        // On PC this becomes a full-width green band holding logo, heading and search. Phones look as before.
        <section className="hero-band">
          <div className="hero">
            <h1>{brand.tagline}</h1>
            <p className="mute">Riverside cottages, jungle camps and homestays in {brand.region}.</p>
          </div>
          <SearchForm action="/" in={s.in} out={s.out} guests={s.guests} areas={areas} area={area} />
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
            <StayFilters clearHref={clearHref} tagsOffered={tagsOffered} tags={tags} keep={keep} places={areas} place={place} price={{ lo, hi, min: pmin, max: pmax, on: priceOn }} avail={avail} dated={!!r.dated}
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
            {/* First page: card grid. After a search: one resort per row (wide screens; phones keep the cards). */}
            <div className={r.dated ? 'grid results' : 'grid'}>
              {hotels.map((h) => (
                <StayCard key={h.slug} h={h} dated={!!r.dated} nights={r.nights} carry={carry} saved={wish.includes(h.slug)} />
              ))}
            </div>
          </>
        ) : null}
      </section>
    </>
  );
}

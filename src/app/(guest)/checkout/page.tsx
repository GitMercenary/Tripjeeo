import Link from 'next/link';
import { quoteStay } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatDay, formatTime, guestSummary, parseSearch } from '@/lib/dates';
import { checkoutErrorMessage, isUuid } from '@/lib/validate';
import { paymentsMode } from '@/lib/payments';
import { Row, StaySummary } from '@/components/StaySummary';
import { CheckoutForm } from './CheckoutForm';

export const metadata = { title: 'Checkout', robots: { index: false } };

type Q = { hotel?: string; r?: string | string[]; rt?: string; rooms?: string; in?: string; out?: string; guests?: string; adults?: string; children?: string };
type Props = { searchParams: Promise<Q> };

const MAX_TYPES = 5;
const count = (v: string | undefined) => Math.min(Math.max(Number.parseInt(v ?? '1', 10) || 1, 1), 20);

/** Rooms asked for: `r=<room type id>:<count>` (one per room type, from the hotel page), or the old `rt` + `rooms`. */
function pickedRooms(q: Q): { room_type_id: string; rooms: number }[] | 'too_many_types' | null {
  const list = (Array.isArray(q.r) ? q.r : q.r ? [q.r] : []).filter(Boolean);
  if (!list.length) return isUuid(q.rt) ? [{ room_type_id: q.rt, rooms: count(q.rooms) }] : null;
  const byType = new Map<string, number>();
  for (const v of list) {
    const [id, n] = v.split(':');
    if (!isUuid(id)) return null;
    byType.set(id, (byType.get(id) ?? 0) + count(n));
  }
  if (byType.size > MAX_TYPES) return 'too_many_types';
  return [...byType].map(([room_type_id, rooms]) => ({ room_type_id, rooms }));
}

// Server shows the price from SQL (guest_quote). The form only sends ids + counts; the server prices again
// inside create_pending_booking(), so a changed number in the browser changes nothing.
export default async function Checkout({ searchParams }: Props) {
  const q = await searchParams;
  const s = parseSearch(q);

  const bad = (msg: string, back = '/') => (
    <div className="card">
      <h1>Can’t continue</h1>
      {s.note && <p>{s.note}</p>}
      <p>{msg}</p>
      <p><Link href={back} className="btn">{back === '/' ? 'Back to stays' : 'Change rooms'}</Link></p>
    </div>
  );

  const items = pickedRooms(q);
  if (!isUuid(q.hotel) || !items) return bad('Choose a stay and a room first.');
  if (items === 'too_many_types') {
    // Back to this hotel's rooms (the hotel's page address comes from a quote for one of the rooms).
    const first = (Array.isArray(q.r) ? q.r : [q.r ?? '']).find(Boolean)?.split(':')[0] ?? '';
    const one = s.in && s.out && isUuid(first) ? await quoteStay(q.hotel, s.in, s.out, [{ room_type_id: first, rooms: 1 }]) : null;
    const slug = one?.data?.hotel.slug;
    return bad(`You can book up to ${MAX_TYPES} room types in one booking. Pick fewer, or make a second booking for the rest.`,
      slug ? `/stay/${slug}?in=${s.in}&out=${s.out}&guests=${s.guests}&adults=${s.adults}&children=${s.children}#rooms` : '/');
  }
  if (!s.dated || !s.in || !s.out) return bad(s.problem ?? 'Pick your dates first.');

  const res = await quoteStay(q.hotel, s.in, s.out, items);
  if (res.error || !res.data) return bad(checkoutErrorMessage(res.error ?? undefined));
  const quote = res.data;
  const lines = quote.lines;
  const back = `/stay/${quote.hotel.slug}?in=${s.in}&out=${s.out}&guests=${s.guests}&adults=${s.adults}&children=${s.children}#rooms`;
  const tooMany = s.guests > quote.capacity;

  // Every problem in one message, so the guest fixes it all in one go.
  const short = lines.filter((l) => l.free < l.rooms).map((l) =>
    l.free === 0 ? `${l.name} was just taken for your dates.` : `Only ${l.free} ${l.name} ${l.free === 1 ? 'room is' : 'rooms are'} left for your dates.`);
  if (short.length) {
    const fit = tooMany ? ` Also, ${s.guests} guests need more room than you picked: add a room or a bigger room.` : '';
    return bad(`Sorry. ${short.join(' ')}${fit}`, back);
  }
  const mode = paymentsMode();
  const roomsLabel = lines.map((l) => `${l.rooms} × ${l.name}`).join(', ');

  return (
    <>
      <p className="small"><Link href={back}>← Change rooms</Link></p>
      <h1>Your details</h1>
      {s.note && <div className="alert" role="status">{s.note}</div>}
      <div className="two">
        <div>
          {tooMany ? (
            <div className="card">
              <div className="alert alert-no">
                {roomsLabel} {lines.length === 1 && lines[0].rooms === 1 ? 'takes' : 'take'} up to {quote.capacity} guests, and you searched
                for {s.guests}. Please add another room, or pick a bigger room, to fit everyone.
              </div>
              <p><Link className="btn" href={back}>Add a room</Link></p>
            </div>
          ) : mode === 'off' ? (
            <div className="alert alert-no">Online booking is not switched on yet. Please try again later.</div>
          ) : (
            <CheckoutForm
              hotelId={quote.hotel.id}
              items={lines.map((l) => ({ room_type_id: l.room_type_id, rooms: l.rooms }))}
              checkIn={quote.check_in}
              checkOut={quote.check_out}
              adults={s.adults}
              childCount={s.children}
              totalLabel={formatPaise(quote.total_paise)}
              checkInLabel={formatTime(quote.hotel.check_in_time)}
              mode={mode}
              disabled={tooMany}
            />
          )}
        </div>

        <StaySummary hotel={quote.hotel} checkIn={quote.check_in} checkOut={quote.check_out}
          totalLabel="Total" total={formatPaise(quote.total_paise)}
          extra={(
            <details className="small" style={{ marginTop: 10 }}>
              <summary>Price per night</summary>
              <dl style={{ marginTop: 6 }}>
                {lines.flatMap((l) => l.nightly.map((n) => (
                  <Row key={`${l.room_type_id}-${n.night}`} label={`${formatDay(n.night)}${lines.length > 1 ? ` · ${l.name}` : ''}`} value={`${l.rooms} × ${formatPaise(n.price_paise)}`} />
                )))}
              </dl>
            </details>
          )}>
          {lines.map((l) => <Row key={l.room_type_id} label="Room" value={`${l.rooms} × ${l.name}`} />)}
          <Row label="Guests" value={`${tooMany ? `${s.guests} (rooms fit ${quote.capacity})` : s.guests}${s.children > 0 ? `: ${guestSummary(s.adults, s.children)}` : ''}`} />
          {lines.filter((l) => l.meals).map((l) => <Row key={`m-${l.room_type_id}`} label={lines.length > 1 ? `Meals · ${l.name}` : 'Meals'} value={l.meals!} />)}
        </StaySummary>
      </div>
    </>
  );
}

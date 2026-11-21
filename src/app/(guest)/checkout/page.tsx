import Link from 'next/link';
import { quoteStay } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatDay, formatTime, parseSearch } from '@/lib/dates';
import { checkoutErrorMessage, isUuid } from '@/lib/validate';
import { paymentsMode } from '@/lib/payments';
import { CheckoutForm } from './CheckoutForm';

export const metadata = { title: 'Checkout', robots: { index: false } };

type Q = { hotel?: string; rt?: string; rooms?: string; in?: string; out?: string; guests?: string };
type Props = { searchParams: Promise<Q> };

// Server shows the price from SQL (guest_quote). The form only sends ids + counts; the server prices again
// inside create_pending_booking(), so a changed number in the browser changes nothing.
export default async function Checkout({ searchParams }: Props) {
  const q = await searchParams;
  const s = parseSearch(q);
  const rooms = Math.min(Math.max(Number.parseInt(q.rooms ?? '1', 10) || 1, 1), 20);

  const bad = (msg: string) => (
    <div className="card">
      <h1>Can’t continue</h1>
      <p>{msg}</p>
      <p><Link href="/" className="btn">Back to stays</Link></p>
    </div>
  );

  if (!isUuid(q.hotel) || !isUuid(q.rt)) return bad('Choose a stay and a room first.');
  if (!s.dated || !s.in || !s.out) return bad(s.problem ?? 'Pick your dates first.');

  const res = await quoteStay(q.hotel, s.in, s.out, [{ room_type_id: q.rt, rooms }]);
  if (res.error || !res.data) return bad(checkoutErrorMessage(res.error ?? undefined));
  const quote = res.data;
  const line = quote.lines[0];
  const back = `/stay/${quote.hotel.slug}?in=${s.in}&out=${s.out}&guests=${s.guests}#rooms`;

  if (line.free < line.rooms) {
    return bad(line.free === 0 ? 'Sorry, this room was just taken for your dates.' : `Only ${line.free} of these rooms are left for your dates.`);
  }
  const tooMany = s.guests > quote.capacity;
  const mode = paymentsMode();

  return (
    <>
      <p className="small"><Link href={back}>← Change room</Link></p>
      <h1>Your details</h1>
      <div className="two">
        <div>
          {tooMany ? (
            <div className="card">
              <div className="alert alert-no">
                {line.rooms} × {line.name} takes up to {quote.capacity} guests, and you searched for {s.guests}. Please add
                another room, or pick a bigger room, to fit everyone.
              </div>
              <p><Link className="btn" href={back}>Add a room</Link></p>
            </div>
          ) : mode === 'off' ? (
            <div className="alert alert-no">Online booking is not switched on yet. Please try again later.</div>
          ) : (
            <CheckoutForm
              hotelId={quote.hotel.id}
              roomTypeId={line.room_type_id}
              rooms={line.rooms}
              checkIn={quote.check_in}
              checkOut={quote.check_out}
              guests={Math.min(s.guests, quote.capacity)}
              totalLabel={formatPaise(quote.total_paise)}
              mode={mode}
              disabled={tooMany}
            />
          )}
        </div>

        <aside className="card summary">
          <strong>{quote.hotel.name}</strong>
          <div className="mute small" style={{ marginBottom: 10 }}>{quote.hotel.area}</div>
          <dl>
            <dt>Check in</dt><dd>{formatDay(quote.check_in)}, from {formatTime(quote.hotel.check_in_time)}</dd>
            <dt>Check out</dt><dd>{formatDay(quote.check_out)}, by {formatTime(quote.hotel.check_out_time)}</dd>
            <dt>Room</dt><dd>{line.rooms} × {line.name}</dd>
            <dt>Guests</dt><dd>{Math.min(s.guests, quote.capacity)}</dd>
            {line.meals && (<><dt>Meals</dt><dd>{line.meals}</dd></>)}
          </dl>
          <details className="small" style={{ marginTop: 10 }}>
            <summary>Price per night</summary>
            <dl style={{ marginTop: 6 }}>
              {line.nightly.map((n) => (
                <FragmentRow key={n.night} label={formatDay(n.night)} value={`${line.rooms} × ${formatPaise(n.price_paise)}`} />
              ))}
            </dl>
          </details>
          <div className="total"><span>Total</span><span>{formatPaise(quote.total_paise)}</span></div>
          <p className="mute small" style={{ marginBottom: 0 }}>{quote.hotel.cancellation_policy}</p>
        </aside>
      </div>
    </>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (<><dt>{label}</dt><dd>{value}</dd></>);
}

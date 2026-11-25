import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isConfirmed, loadBooking, wasPaid } from '@/lib/catalog';
import { rpc } from '@/lib/db';
import { formatPaise } from '@/lib/money';
import { addDays, formatDay } from '@/lib/dates';
import { niceWhen } from '@/lib/messages';
import { isUuid, safeMapsUrl } from '@/lib/validate';
import { brand } from '@/config/brand';
import { paymentsMode } from '@/lib/payments';
import { NotConnected } from '@/components/NotConnected';
import { Row, StaySummary } from '@/components/StaySummary';
import { RefreshWhilePending } from './RefreshWhilePending';
import { PayNow } from './PayNow';
import { CancelRequest } from './CancelRequest';

// '3:42 pm' in India time.
const holdUntil = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();

export const metadata = { title: 'Your booking', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string; sent?: string }> };

const STATUS: Record<string, { title: string; tag: string }> = {
  pending_payment: { title: 'Waiting for your payment', tag: 'tag-warn' },
  confirmed: { title: 'You’re booked', tag: 'tag-ok' },
  checked_in: { title: 'Checked in. Enjoy your stay!', tag: 'tag-ok' },
  completed: { title: 'Thanks for staying with us', tag: 'tag-ok' },
  cancel_requested: { title: 'Cancellation requested', tag: 'tag-warn' },
  cancelled: { title: 'Cancelled', tag: 'tag-no' },
  no_show: { title: 'Marked as no-show', tag: 'tag-no' },
};

// Access = booking code + the secret token from the WhatsApp link. (Phone-OTP lookup is a later add-on.)
export default async function BookingPage({ params, searchParams }: Props) {
  const { code } = await params;
  const { t, sent } = await searchParams;
  if (!t || !isUuid(t)) {
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <h1>Booking not found</h1>
        <p>This link is incomplete, or the booking number is not right. Open the full link we sent you on WhatsApp to see your booking.</p>
        <p style={{ marginBottom: 0 }}><Link className="btn" href="/">Back to all stays</Link></p>
      </div>
    );
  }
  // Booking and its car/bike requests load together.
  const [res, reqRes] = await Promise.all([
    loadBooking(code, t),
    rpc<{ car: { seats: number; from: string; when?: string } | null; bike: { bikes: number; days: number } | null } | null>('guest_requests', { p_code: code, p_token: t }),
  ]);
  if (res.error) return <NotConnected error={res.error} />;
  const b = res.data;
  if (!b) notFound();
  const reqs = reqRes.data;
  const st = STATUS[b.status] ?? { title: b.status, tag: 'tag-warn' };
  const confirmed = isConfirmed(b.status);
  const paid = wasPaid(b);
  const refund = b.refund && b.refund.status !== 'not_applicable' ? b.refund : null;
  const pending = b.status === 'pending_payment';
  const maps = safeMapsUrl(b.hotel.maps_url);
  const wa = brand.whatsappNumber ? `https://wa.me/${brand.whatsappNumber}?text=${encodeURIComponent(`Booking ${b.code}`)}` : null;

  return (
    <div className="two">
      <div className="card">
        <div className="done">
          {confirmed && <div className="tick" aria-hidden>✓</div>}
          <h1>{st.title}</h1>
          <p>Booking <strong>{b.code}</strong> <span className={`tag ${st.tag}`}>{b.status.replace('_', ' ')}</span></p>
          {confirmed && <p className="mute small">Sent to your WhatsApp{b.guest_name ? `, ${b.guest_name.split(' ')[0]}` : ''}. Keep this link to see your booking any time.</p>}
        </div>

        {pending && (
          b.hold_live ? (
            <>
              <div className="alert">
                Your rooms are held{b.hold_expires_at ? ` until ${holdUntil(b.hold_expires_at)}` : ' for a few minutes'}. Complete the payment
                to confirm the booking. If you have already paid, this page updates by itself.
              </div>
              {b.paid_paise > 0 ? (
                // Part of the money already came in (a wrong amount): paying the full total again would overpay.
                <div className="alert alert-no">
                  We received {formatPaise(b.paid_paise)} of {formatPaise(b.total_paise)}. Please do not pay again: our team will
                  contact you on WhatsApp to sort out the rest.
                </div>
              ) : paymentsMode() !== 'off' && <PayNow code={b.code} token={t} amountLabel={formatPaise(b.total_paise)} guestName={b.guest_name} />}
              <RefreshWhilePending />
            </>
          ) : b.paid_paise > 0 && b.paid_paise < b.total_paise ? (
            // Only part of the money came in (owner is flagged: amount_mismatch).
            <div className="alert alert-no">
              We received {formatPaise(b.paid_paise)}, but the booking costs {formatPaise(b.total_paise)}, so it is not confirmed yet.
              Please do not pay again: our team will contact you on WhatsApp to confirm the booking or return your money.
            </div>
          ) : b.paid_paise > 0 ? (
            // Paid after the hold ran out and the rooms were taken meanwhile (owner is flagged: paid_no_room).
            <div className="alert alert-no">
              We received your payment, but the room was taken while the payment was going through. Our team will call
              you on WhatsApp to move you to another room or return your money in full.
            </div>
          ) : (
            <div className="alert alert-no">
              The 10-minute hold ran out before payment arrived, so nothing was booked. If money left your account, it will be
              returned or the booking confirmed by our team. <Link href={`/stay/${b.hotel.slug}`}>Book again</Link>
            </div>
          )
        )}

        {confirmed && (
          <>
            <h2>What happens next</h2>
            <ol className="steps">
              <li><strong>Now</strong> · Paid · the resort has been told.</li>
              <li><strong>{formatDay(addDays(b.check_in, -1))}</strong> · Reminder with directions and the resort’s number.</li>
              <li><strong>{formatDay(b.check_in)}</strong> · Show this booking at reception.</li>
            </ol>
            {sent && <div className="alert" style={{ marginTop: 14 }}>Request sent. Our team will contact you on WhatsApp with the price.</div>}
            <h2>Need a ride or a bike?</h2>
            <div className="req-grid">
              <RequestTile href={`/booking/${b.code}/request?kind=car&t=${t}`} icon="🚗" title="Request a car" done={reqs?.car ? `Requested: ${reqs.car.seats}-seater from ${reqs.car.from}${reqs.car.when ? `, ${niceWhen(reqs.car.when)}` : ''}` : null} hint="5 or 7 seater pickup" />
              <RequestTile href={`/booking/${b.code}/request?kind=bike&t=${t}`} icon="🏍️" title="Request a bike" done={reqs?.bike ? `Requested: ${reqs.bike.bikes} ${reqs.bike.bikes === 1 ? 'bike' : 'bikes'} for ${reqs.bike.days} ${reqs.bike.days === 1 ? 'day' : 'days'}` : null} hint="Rent for your stay" />
            </div>
            <div className="row-btns" style={{ marginTop: 14 }}>
              <Link className="btn" href={`/booking/${b.code}/receipt?t=${t}`}>Download receipt</Link>
              {maps && <a className="btn btn-ghost" href={maps} target="_blank" rel="noopener noreferrer">Get directions</a>}
              {wa && <a className="btn btn-ghost" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp us</a>}
            </div>
          </>
        )}
        {confirmed && paymentsMode() === 'stub' && (
          <div className="alert" style={{ marginTop: 14 }}>
            Demo only (not shown to real guests): see the WhatsApp messages and email this booking just sent.
            <p style={{ margin: '8px 0 0' }}><Link className="btn btn-ghost" href="/admin/messages">Open the messages</Link></p>
          </div>
        )}
        {(b.status === 'confirmed' || b.status === 'checked_in') && (
          <CancelRequest code={b.code} token={t} whatsapp={wa} />
        )}
        {b.status === 'cancel_requested' && (reqs?.car || reqs?.bike) && (
          <>
            <h2>Your requests</h2>
            <ul className="small">
              {reqs?.car && <li>🚗 Car: {reqs.car.seats}-seater from {reqs.car.from}{reqs.car.when ? `, ${niceWhen(reqs.car.when)}` : ''}</li>}
              {reqs?.bike && <li>🏍️ Bike: {reqs.bike.bikes} {reqs.bike.bikes === 1 ? 'bike' : 'bikes'} for {reqs.bike.days} {reqs.bike.days === 1 ? 'day' : 'days'}</li>}
            </ul>
          </>
        )}
        {b.status === 'cancel_requested' && (
          <div className="alert" style={{ marginTop: 16 }}>
            We have your cancellation request. Our team will message you on WhatsApp with the refund, as per the
            {' '}<Link href="/cancellation-policy">cancellation policy</Link>. Your booking stays as it is until then.
          </div>
        )}
        {b.status === 'cancelled' && (
          <div className="alert" style={{ marginTop: 16 }}>
            {refund
              ? refund.status === 'processed'
                ? <>Refund of <strong>{formatPaise(refund.amount_paise)}</strong> sent{refund.processed_at ? ` on ${formatDay(new Date(refund.processed_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))}` : ''}. It reaches the account you paid from in 5–7 working days.</>
                : <>Refund of <strong>{formatPaise(refund.amount_paise)}</strong> is on its way to the account you paid from. This usually takes 5–7 working days.</>
              : paid ? <>This booking was cancelled without a refund, as per the <Link href="/cancellation-policy">cancellation policy</Link>.</> : <>This booking was cancelled.</>}
          </div>
        )}
        {!confirmed && paid && (
          <div className="row-btns" style={{ marginTop: 14 }}>
            <Link className="btn" href={`/booking/${b.code}/receipt?t=${t}`}>Download receipt</Link>
            {b.status === 'cancel_requested' && maps && <a className="btn btn-ghost" href={maps} target="_blank" rel="noopener noreferrer">Get directions</a>}
            {wa && <a className="btn btn-ghost" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp us</a>}
          </div>
        )}
      </div>

      <StaySummary hotel={b.hotel} checkIn={b.check_in} checkOut={b.check_out} withYear
        totalLabel={paid ? 'Paid' : 'Total'} total={formatPaise(paid ? b.paid_paise : b.total_paise)}>
        {refund && <Row label="Refund" value={`${formatPaise(refund.amount_paise)} · ${refund.status === 'processed' ? 'sent' : 'on its way'}`} />}
        {b.items.map((i, n) => (<Row key={n} label="Room" value={`${i.rooms} × ${i.name}`} />))}
        <Row label="Guests" value={b.adults + b.children} />
        {b.arrival_window && <Row label="Arriving" value={b.arrival_window} />}
      </StaySummary>
    </div>
  );
}

function RequestTile({ href, icon, title, hint, done }: { href: string; icon: string; title: string; hint: string; done: string | null }) {
  return (
    <Link className="req-tile" href={href}>
      <span className="req-ic" aria-hidden>{icon}</span>
      <span><strong>{title}</strong><span className="small mute" style={{ display: 'block' }}>{done ?? hint}</span></span>
      <span className={`tag ${done ? 'tag-ok' : ''}`}>{done ? 'Sent' : 'Ask'}</span>
    </Link>
  );
}

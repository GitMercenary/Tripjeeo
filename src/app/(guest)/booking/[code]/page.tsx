import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadBooking } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { addDays, formatDay, formatTime } from '@/lib/dates';
import { isUuid } from '@/lib/validate';
import { brand } from '@/config/brand';
import { NotConnected } from '@/components/NotConnected';
import { RefreshWhilePending } from './RefreshWhilePending';

export const metadata = { title: 'Your booking', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string }> };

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
  const { t } = await searchParams;
  if (!t || !isUuid(t)) {
    return <div className="card"><h1>Booking {code}</h1><p>Open the link we sent you on WhatsApp to see this booking.</p></div>;
  }
  const res = await loadBooking(code, t);
  if (res.error) return <NotConnected error={res.error} />;
  const b = res.data;
  if (!b) notFound();

  const st = STATUS[b.status] ?? { title: b.status, tag: 'tag-warn' };
  const confirmed = ['confirmed', 'checked_in', 'completed'].includes(b.status);
  const pending = b.status === 'pending_payment';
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
              <div className="alert">We’re waiting for the payment to come through. This page updates by itself.</div>
              <RefreshWhilePending />
            </>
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
            <div className="row-btns" style={{ marginTop: 14 }}>
              {b.hotel.maps_url && <a className="btn btn-ghost" href={b.hotel.maps_url}>Get directions</a>}
              {wa && <a className="btn btn-ghost" href={wa}>WhatsApp us</a>}
            </div>
          </>
        )}
        <p className="mute small" style={{ marginTop: 16 }}>
          Need to cancel? {wa ? <a href={wa}>Message us on WhatsApp</a> : 'Message us on WhatsApp'}. Cancellations and refunds are handled by our team, not the resort.
        </p>
      </div>

      <aside className="card summary">
        <strong>{b.hotel.name}</strong>
        <div className="mute small" style={{ marginBottom: 10 }}>{b.hotel.area}</div>
        <dl>
          <dt>Check in</dt><dd>{formatDay(b.check_in)}, from {formatTime(b.hotel.check_in_time)}</dd>
          <dt>Check out</dt><dd>{formatDay(b.check_out)}, by {formatTime(b.hotel.check_out_time)}</dd>
          {b.items.map((i) => (<FragmentRow key={i.name} label="Room" value={`${i.rooms} × ${i.name}`} />))}
          <dt>Guests</dt><dd>{b.adults + b.children}</dd>
          {b.arrival_window && (<><dt>Arriving</dt><dd>{b.arrival_window}</dd></>)}
        </dl>
        <div className="total"><span>{confirmed ? 'Paid' : 'Total'}</span><span>{formatPaise(confirmed ? b.paid_paise : b.total_paise)}</span></div>
        <p className="mute small" style={{ marginBottom: 0 }}>{b.hotel.cancellation_policy}</p>
      </aside>
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return (<><dt>{label}</dt><dd>{value}</dd></>);
}

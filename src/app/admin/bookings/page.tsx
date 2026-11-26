import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { cleanFilter, listBookings, listHotels, resolveHotel, LIMIT, STATUSES, type AdminBooking } from '@/lib/adminBookings';
import { formatPaise } from '@/lib/money';
import { CancelBooking } from './CancelBooking';
import { EditGuest } from './EditGuest';
import { HotelInput } from '../HotelInput';
import { ManualRefund, SendRefund } from './SendRefund';
import { paymentsMode, type PaymentsMode } from '@/lib/payments';
import { canSendRefund } from '@/lib/refundPlan';
import { formatPhone } from '@/lib/validate';
import { attentionText } from '@/lib/waValues';
import { NoteAction } from './NoteAction';

export const metadata = { title: 'Bookings' };
export const dynamic = 'force-dynamic';

const STATUS_TEXT: Record<string, string> = {
  pending_payment: 'Not paid yet', confirmed: 'Confirmed', checked_in: 'Checked in', completed: 'Stayed',
  cancel_requested: 'Wants to cancel', cancelled: 'Cancelled', no_show: 'No show',
};
const STATUS_TAG: Record<string, string> = {
  pending_payment: 'tag-warn', confirmed: 'tag-ok', checked_in: 'tag-ok', completed: 'tag-ok',
  cancel_requested: 'tag-warn', cancelled: 'tag-no', no_show: 'tag-no',
};

// Stays that are over (stayed, no show) or already cancelled have no Cancel button.
const EDITABLE = new Set(['confirmed', 'checked_in', 'cancel_requested']);
const CANCELLABLE = new Set(['pending_payment', 'confirmed', 'checked_in', 'cancel_requested']);

const day =(d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// Money still owed back to the guest (paid, minus what is refunded or waiting to be refunded).
const owed = (b: AdminBooking) => Math.max(0, b.paid_paise - b.refunds
  .filter((r) => r.kind !== 'none' && (r.status === 'pending' || r.status === 'processed')).reduce((s, r) => s + r.amount_paise, 0));
const statusText = (b: AdminBooking) => b.status === 'pending_payment' && b.paid_paise > 0 ? 'Payment to check' : STATUS_TEXT[b.status] ?? b.status;
const nights = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function Paid({ b, mode }: { b: AdminBooking; mode: PaymentsMode }) {
  const refunded = b.refunds.filter((r) => r.kind !== 'none').reduce((s, r) => s + r.amount_paise, 0);
  if (b.paid_paise <= 0) return <span className="tag tag-warn">Not paid</span>;
  return (
    <>
      <span className={`tag ${b.paid_paise >= b.total_paise ? 'tag-ok' : 'tag-warn'}`}>
        {b.paid_paise >= b.total_paise ? 'Paid' : 'Part paid'} {formatPaise(b.paid_paise)}
      </span>
      {refunded > 0 && (
        <div className="small mute">
          Refund {formatPaise(refunded)}
          {b.refunds.some((r) => r.status === 'failed') ? <span className="tag tag-no"> failed: refund in Razorpay</span>
            : b.refunds.some((r) => r.status === 'pending') ? ' (pending)' : ' (sent)'}
        </div>
      )}
      {b.refunds.filter((r) => canSendRefund(mode, r)).map((r) => <SendRefund key={r.id} refundId={r.id} amountPaise={r.amount_paise} />)}
      {b.refunds.filter((r) => r.kind !== 'none' && r.amount_paise > 0 && (r.status === 'pending' || r.status === 'failed'))
        .map((r) => <ManualRefund key={'m' + r.id} refundId={r.id} amountPaise={r.amount_paise} />)}
      {mode !== 'razorpay' && b.refunds.some((r) => r.kind !== 'none' && r.amount_paise > 0 && (r.status === 'pending' || r.status === 'failed')) && (
        <div className="small mute">Refund from the Razorpay dashboard or by hand, then press &ldquo;Paid by hand&rdquo;.</div>
      )}
    </>
  );
}

export default async function Bookings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const sp = await searchParams;
  const f = cleanFilter({ ...sp, hotel: undefined });
  const hotels = await listHotels();
  const h = resolveHotel(sp.hotel, hotels);
  if (h.id) f.hotel = h.id;
  const list = h.unknown ? { rows: [], more: false, error: null } : await listBookings(f);
  const filtered = !!(h.typed || f.from || f.to || f.status);
  const mode = paymentsMode();

  return (
    <>
      <p className="small"><Link href="/admin">← Overview</Link></p>
      <h1>Bookings</h1>

      <form className="card admin-filters" method="get">
        <label>Hotel
          <HotelInput hotels={hotels} defaultValue={h.typed} />
        </label>
        <label>Staying from<input type="date" name="from" defaultValue={f.from ?? ''} /></label>
        <label>to<input type="date" name="to" defaultValue={f.to ?? ''} /></label>
        <label>Status
          <select name="status" defaultValue={f.status ?? ''}>
            <option value="">All</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_TEXT[s]}</option>)}
          </select>
        </label>
        <div className="row-btns">
          <button className="btn" type="submit">Show</button>
          {filtered && <Link className="btn btn-ghost" href="/admin/bookings">Clear</Link>}
        </div>
      </form>

      {list.error && <div className="card"><strong>{list.error}</strong></div>}
      {!list.error && !list.rows.length && <div className="card mute">{h.unknown ? `No hotel is called “${h.typed}”. Pick one from the list.` : filtered ? 'No bookings match these filters.' : 'No bookings yet.'}</div>}

      {list.rows.length > 0 && (
        <>
          <p className="small mute">
            {list.more ? `Showing the newest ${LIMIT}. Use the filters to find older ones.` : `${list.rows.length} booking${list.rows.length === 1 ? '' : 's'}`}
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>Booking</th><th>Guest</th><th>Hotel and rooms</th><th>Stay</th><th>Payment</th><th className="admin-act">Cancel</th><th className="admin-act">Edit</th></tr>
              </thead>
              <tbody>
                {list.rows.map((b) => (
                  <tr key={b.id}>
                    <td className="nowrap">
                      <strong>{b.code}</strong>
                      <div><span className={`tag ${STATUS_TAG[b.status] ?? ''}`}>{statusText(b)}</span></div>
                      {b.status === 'cancel_requested' && b.cancel_request_reason && (
                        <div className="small" style={{ whiteSpace: 'normal', maxWidth: 220 }}>Reason: {b.cancel_request_reason.replace(/^Guest:\s*/, '')}</div>
                      )}
                      {b.status === 'cancel_requested' && <div><NoteAction bookingId={b.id} action="decline" /></div>}
                      {b.needs_attention && (
                        <div style={{ whiteSpace: 'normal', maxWidth: 240 }}>
                          <span className="tag tag-no">Check: {attentionText(b.needs_attention)}</span>
                          <div><NoteAction bookingId={b.id} action="clear" /></div>
                        </div>
                      )}
                      <div className="small mute">{b.source === 'website' ? 'Online' : b.source.replace('_', '-')}</div>
                    </td>
                    <td>{b.guest}<div className="small mute nowrap">{formatPhone(b.phone)}</div></td>
                    <td>{b.hotel}<div className="small mute">{b.rooms.map((r) => `${r.rooms} × ${r.name}`).join(', ')}</div></td>
                    <td className="nowrap">{day(b.check_in)} → {day(b.check_out)}<div className="small mute">{nights(b.check_in, b.check_out)} night{nights(b.check_in, b.check_out) === 1 ? '' : 's'} · {b.adults + b.children} guest{b.adults + b.children === 1 ? '' : 's'}</div></td>
                    <td className="nowrap">{formatPaise(b.total_paise)}<div><Paid b={b} mode={mode} /></div></td>
                    <td className="admin-act">{CANCELLABLE.has(b.status)
                      ? <CancelBooking bookingId={b.id} code={b.code} paidPaise={owed(b)} guestReason={b.status === 'cancel_requested' ? b.cancel_request_reason : null} />
                      : <span className="small mute" title="Cancelled, stayed or no-show">—</span>}</td>
                    <td className="admin-act">{EDITABLE.has(b.status)
                      ? <EditGuest bookingId={b.id} code={b.code} maxGuests={b.capacity}
                          guest={{ fullName: b.guest, phone: b.phone, email: b.email ?? '', adults: b.adults, children: b.children, arrivalWindow: b.arrival_window, notes: b.notes }} />
                      : <span className="small mute" title="Only active bookings can be edited">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

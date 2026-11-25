import Link from 'next/link';
import { notFound } from 'next/navigation';
import { loadBooking, wasPaid } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatDayYear } from '@/lib/dates';
import { formatPhone, isUuid } from '@/lib/validate';
import { paymentsMode } from '@/lib/payments';
import { brand } from '@/config/brand';
import { PrintButton } from './PrintButton';

export const metadata = { title: 'Receipt', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string }> };

const day = (iso: string) => formatDayYear(new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }));
const REFUND_STATUS: Record<string, string> = { pending: 'being sent', processed: 'sent', failed: 'not sent yet, our team will retry' };

export default async function Receipt({ params, searchParams }: Props) {
  const { code } = await params;
  const { t } = await searchParams;
  if (!t || !isUuid(t)) notFound();
  const res = await loadBooking(code, t);
  const b = res.data;
  if (!b) notFound();
  // A paid booking keeps its receipt, also after a cancel request, a cancellation or a refund.
  if (!wasPaid(b)) {
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        {b.status === 'cancelled' ? (
          <>
            <h1>No receipt</h1>
            <p>Booking <strong>{b.code}</strong> was cancelled before any payment, so there is nothing to show.</p>
          </>
        ) : (
          <>
            <h1>Receipt not ready yet</h1>
            <p>Your receipt will be ready once the payment for booking <strong>{b.code}</strong> is confirmed.</p>
          </>
        )}
        <p style={{ marginBottom: 0 }}><Link className="btn" href={`/booking/${encodeURIComponent(b.code)}?t=${t}`}>See your booking</Link></p>
      </div>
    );
  }
  const refund = b.refund && b.refund.status !== 'not_applicable' ? b.refund : null;
  const test = paymentsMode() !== 'razorpay';

  return (
    <div className="receipt card">
      <div className="receipt-head">
        <div>
          <h1 style={{ margin: 0 }}>Payment receipt</h1>
          <div className="mute small">Booking {b.code}</div>
        </div>
        <strong>{brand.name}</strong>
      </div>
      {test && <div className="alert" role="note">Test payment. No real money was taken.</div>}
      {b.status === 'pending_payment' && (b.paid_paise < b.total_paise ? (
        <div className="alert" role="note">Part payment received ({formatPaise(b.paid_paise)} of {formatPaise(b.total_paise)}). The booking is not confirmed yet: our team will contact you to confirm it or return your money.</div>
      ) : (
        <div className="alert" role="note">Payment received. The room was taken while you paid, so our team will move you to another room or return your money in full.</div>
      ))}
      <dl className="receipt-grid">
        <dt>Guest</dt><dd>{b.guest_name}</dd>
        <dt>Phone</dt><dd>{formatPhone(b.guest_phone)}</dd>
        <dt>Resort</dt><dd>{b.hotel.name}, {b.hotel.area}</dd>
        <dt>Check in</dt><dd>{formatDayYear(b.check_in)}</dd>
        <dt>Check out</dt><dd>{formatDayYear(b.check_out)} ({b.nights} {b.nights === 1 ? 'night' : 'nights'})</dd>
        {b.paid_at && (<><dt>Paid on</dt><dd>{day(b.paid_at)}</dd></>)}
        {b.payment_ref && (<><dt>Payment ref</dt><dd>…{b.payment_ref}</dd></>)}
        {b.status === 'cancelled' && (<><dt>Status</dt><dd>Cancelled</dd></>)}
      </dl>
      <table className="receipt-table">
        <thead><tr><th>Room</th><th className="r">Amount</th></tr></thead>
        <tbody>
          {b.items.map((i, n) => <tr key={n}><td>{i.rooms} × {i.name}</td><td className="r">{formatPaise(i.price_paise)}</td></tr>)}
        </tbody>
        <tfoot>
          <tr><th>Total paid</th><th className="r">{formatPaise(b.paid_paise)}</th></tr>
          {refund && (
            <tr><td>Refund ({REFUND_STATUS[refund.status] ?? refund.status}{refund.processed_at && refund.status === 'processed' ? `, ${day(refund.processed_at)}` : ''})</td>
              <td className="r">− {formatPaise(refund.amount_paise)}</td></tr>
          )}
        </tfoot>
      </table>
      <p className="mute small">
        Sold by {brand.legalName || brand.name}, {brand.region}{brand.gstNumber ? ` · GSTIN ${brand.gstNumber}` : ''}. This receipt is generated automatically.
      </p>
      <PrintButton />
    </div>
  );
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { isConfirmed, loadBooking } from '@/lib/catalog';
import { formatPaise } from '@/lib/money';
import { formatDayYear } from '@/lib/dates';
import { isUuid } from '@/lib/validate';
import { brand } from '@/config/brand';
import { PrintButton } from './PrintButton';

export const metadata = { title: 'Receipt', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string }> };

export default async function Receipt({ params, searchParams }: Props) {
  const { code } = await params;
  const { t } = await searchParams;
  if (!t || !isUuid(t)) notFound();
  const res = await loadBooking(code, t);
  const b = res.data;
  if (!b) notFound();
  if (!isConfirmed(b.status)) {
    return (
      <div className="card" style={{ maxWidth: 560 }}>
        <h1>Receipt not ready yet</h1>
        <p>Your receipt will be ready once the payment for booking <strong>{b.code}</strong> is confirmed.</p>
        <p style={{ marginBottom: 0 }}><Link className="btn" href={`/booking/${encodeURIComponent(b.code)}?t=${t}`}>See your booking</Link></p>
      </div>
    );
  }

  return (
    <div className="receipt card">
      <div className="receipt-head">
        <div>
          <h1 style={{ margin: 0 }}>Payment receipt</h1>
          <div className="mute small">Booking {b.code}</div>
        </div>
        <strong>{brand.name}</strong>
      </div>
      <dl className="receipt-grid">
        <dt>Guest</dt><dd>{b.guest_name}</dd>
        <dt>Resort</dt><dd>{b.hotel.name}, {b.hotel.area}</dd>
        <dt>Check in</dt><dd>{formatDayYear(b.check_in)}</dd>
        <dt>Check out</dt><dd>{formatDayYear(b.check_out)} ({b.nights} {b.nights === 1 ? 'night' : 'nights'})</dd>
      </dl>
      <table className="receipt-table">
        <thead><tr><th>Room</th><th className="r">Amount</th></tr></thead>
        <tbody>
          {b.items.map((i) => <tr key={i.name}><td>{i.rooms} × {i.name}</td><td className="r">{formatPaise(i.price_paise)}</td></tr>)}
        </tbody>
        <tfoot><tr><th>Total paid</th><th className="r">{formatPaise(b.paid_paise)}</th></tr></tfoot>
      </table>
      <p className="mute small">
        Sold by {brand.legalName || brand.name}, {brand.region}{brand.gstNumber ? ` · GSTIN ${brand.gstNumber}` : ''}. This receipt is generated automatically.
      </p>
      <PrintButton />
    </div>
  );
}

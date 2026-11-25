import Link from 'next/link';
import { notFound } from 'next/navigation';
import { rpc } from '@/lib/db';
import { loadBooking } from '@/lib/catalog';
import { isUuid } from '@/lib/validate';
import { RequestForm } from './RequestForm';

export const metadata = { title: 'Request', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string; kind?: string }> };
type Reqs = { car: { seats: number; from: string; when?: string } | null; bike: { bikes: number; days: number; pickup?: string } | null; status: string } | null;

// One page for both: /booking/BK-…/request?kind=car|bike&t=…
export default async function RequestPage({ params, searchParams }: Props) {
  const { code } = await params;
  const { t, kind } = await searchParams;
  if (!t || !isUuid(t) || (kind !== 'car' && kind !== 'bike')) notFound();
  const res = await rpc<Reqs>('guest_requests', { p_code: code, p_token: t });
  if (res.error) return <div className="card"><h1>Something went wrong</h1><p>We could not load this page. Please try again in a moment.</p></div>;
  const r = res.data;
  if (!r) notFound();
  const bkRes = await loadBooking(code, t);
  if (bkRes.error) return <div className="card"><h1>Something went wrong</h1><p>We could not load this page. Please try again in a moment.</p></div>;
  const bk = bkRes.data;
  if (!bk) notFound();
  const back = `/booking/${encodeURIComponent(code)}?t=${t}`;
  const title = kind === 'car' ? 'Request a car' : 'Request a bike';

  if (r.status === 'cancel_requested') {
    return <div className="card"><h1>{title}</h1><p>You’ve asked to cancel this booking, so new requests are closed.</p><Link className="btn" href={back}>Back to booking</Link></div>;
  }
  if (!['confirmed', 'checked_in'].includes(r.status)) {
    return <div className="card"><h1>{title}</h1><p>You can ask for this once your booking is confirmed.</p><Link className="btn" href={back}>Back to booking</Link></div>;
  }
  const done = kind === 'car' ? r.car : r.bike;
  if (done) {
    return (
      <div className="card">
        <h1>{title}</h1>
        <div className="alert">Already sent. Our team will contact you on WhatsApp.</div>
        <p><Link className="btn" href={back}>Back to booking</Link></p>
      </div>
    );
  }
  return (
    <>
      <p className="small"><Link href={back}>← Back to booking {code}</Link></p>
      <h1>{title}</h1>
      <RequestForm kind={kind} code={code} token={t} checkIn={bk.check_in} checkOut={bk.check_out} maxDays={bk.nights + 1} />
    </>
  );
}

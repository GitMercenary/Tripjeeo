import Link from 'next/link';
import { redirect } from 'next/navigation';
import { env } from '@/lib/env';
import { isOwner } from '@/lib/adminAuth';
import { overview, type Overview } from '@/lib/adminOverview';
import { syncStatus } from '@/lib/sync';
import { SyncPanel } from './SyncPanel';
import { SheetOwed } from './SheetOwed';
import { OWED_LIMIT, sheetOwed } from '@/lib/adminSheetOwed';

export const dynamic = 'force-dynamic';

type Item = { key: string; text: string; sub?: string; label: string; href: string };

/** What needs the owner, from the real numbers: only rows that are true right now. */
function attention(o: Overview): Item[] {
  const items: Item[] = [];
  const n = (c: number, one: string, many: string) => `${c} ${c === 1 ? one : many}`;
  if (o.to_confirm_old > 0) items.push({ key: 'old', text: `${n(o.to_confirm_old, 'booking is', 'bookings are')} still unconfirmed after 2 hours`, sub: 'Payment has not come through. Check Razorpay or call the guest.', label: 'Review bookings', href: '/admin/bookings?status=pending_payment' });
  if (o.cancel_requests > 0) items.push({ key: 'cancel', text: `${n(o.cancel_requests, 'guest has', 'guests have')} asked to cancel`, sub: 'Waiting for your decision and refund.', label: 'Decide', href: '/admin/bookings?status=cancel_requested' });
  if (o.payments_check > 0) items.push({ key: 'pay', text: `${n(o.payments_check, 'payment needs', 'payments need')} checking`, sub: 'The amount or room did not match.', label: 'Check payments', href: '/admin/bookings' });
  if (o.no_price.length > 0) {
    const first = o.no_price[0];
    items.push({ key: 'price', text: `${n(o.no_price.length, 'room has', 'rooms have')} no price`, sub: o.no_price.slice(0, 3).map((r) => `${r.hotel}: ${r.room}`).join(' · ') + (o.no_price.length > 3 ? ' · …' : ''), label: 'Add price', href: `/admin/resorts/${first.hotel_id}` });
  }
  if (o.no_photos.length > 0) {
    const first = o.no_photos[0];
    items.push({ key: 'photo', text: `${n(o.no_photos.length, 'live resort has', 'live resorts have')} no photos`, sub: o.no_photos.slice(0, 3).map((h) => h.hotel).join(' · ') + (o.no_photos.length > 3 ? ' · …' : ''), label: 'Add photos', href: `/admin/resorts/${first.hotel_id}` });
  }
  return items;
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// Owner's Overview: four numbers, what needs doing, the sheet sync, and the latest events.
export default async function AdminHome() {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const [ov, status, owed] = await Promise.all([overview(), syncStatus(), sheetOwed()]);
  const sheetId = env('GOOGLE_SHEET_ID');
  const o = ov.data;
  const items = o ? attention(o) : [];

  return (
    <>
      <h1>Overview</h1>

      {ov.error && <div className="card alert" role="alert"><strong>Could not load the numbers.</strong> {ov.error}</div>}

      {o && (
        <section className="adm-stats" aria-label="Today at a glance">
          <div className="adm-stat"><span className="adm-stat-l">Resorts</span><strong>{o.resorts_live}</strong><span className="adm-stat-s">live{o.resorts_other > 0 ? ` · ${o.resorts_other} not live` : ''}</span></div>
          <div className="adm-stat"><span className="adm-stat-l">Rooms</span><strong>{o.room_types}</strong><span className="adm-stat-s">room types · {o.rooms_total} rooms to sell</span></div>
          <div className="adm-stat"><span className="adm-stat-l">Arrivals today</span><strong>{o.arrivals}</strong><span className="adm-stat-s">{o.departures} leaving today</span></div>
          <div className="adm-stat"><span className="adm-stat-l">Bookings to confirm</span><strong>{o.to_confirm}</strong><span className="adm-stat-s">{o.to_confirm_old > 0 ? `${o.to_confirm_old} older than 2 hours` : 'waiting for payment'}</span></div>
        </section>
      )}

      <SyncPanel last={status.last} lastOk={status.last_ok} sheetUrl={sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : null} />
      <SheetOwed rows={owed.rows} keySet={owed.keySet} error={owed.error} more={owed.rows.length >= OWED_LIMIT} />
      <section className="card adm-attn" aria-labelledby="attn-h">
        <h2 id="attn-h">Needs attention</h2>
        {!o ? <p className="mute">The list could not be loaded.</p> : items.length === 0 ? (
          <p className="adm-empty"><span className="status-pill status-ok"><span aria-hidden="true">✓</span> All clear</span> Nothing needs your attention.</p>
        ) : (
          <ul>
            {items.map((i) => (
              <li key={i.key}>
                <div><strong>{i.text}</strong>{i.sub && <div className="small mute">{i.sub}</div>}</div>
                <Link className="btn btn-ghost btn-small" href={i.href}>{i.label}</Link>
              </li>
            ))}
          </ul>
        )}
      </section>


      {o && o.activity.length > 0 && (
        <section className="card" aria-labelledby="act-h">
          <h2 id="act-h">Recent activity</h2>
          <ul className="adm-activity">
            {o.activity.map((a, i) => (
              <li key={i}>
                <span className={`adm-act-kind ${a.kind === 'sync_failed' ? 'bad' : ''}`}>{a.kind === 'booking' ? 'Booking' : a.kind === 'sync' ? 'Sync' : 'Sync failed'}</span>
                <span>{a.text}</span>
                <time dateTime={a.at} className="small mute">{when(a.at)}</time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

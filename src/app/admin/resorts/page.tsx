import Link from 'next/link';
import { redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { listResorts } from '@/lib/adminResorts';
import { formatPaise } from '@/lib/money';
import { AddResort } from './AddResort';

export const metadata = { title: 'Resorts' };
export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = { live: 'Live', draft: 'Draft', hidden: 'Hidden', paused: 'Paused' };

// Owner's list of every resort (live, draft, hidden, paused). Click one to edit everything about it.
export default async function Resorts() {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const res = await listResorts();
  const rows = res.data ?? [];

  return (
    <>
      <p className="small"><Link href="/admin">← Overview</Link></p>
      <div className="res-head">
        <div>
          <h1>Resorts</h1>
          <p className="mute">{rows.length} resorts. Click one to change its details, rooms, prices and photos.</p>
        </div>
        <AddResort />
      </div>
      {res.error && <div className="card"><strong>Could not load the resorts.</strong> {res.error}</div>}
      <ul className="res-list">
        {rows.map((r) => (
          <li key={r.id}>
            <Link href={`/admin/resorts/${r.id}`} className="res-card">
              <span className="res-thumb">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {r.photo?.url ? <img src={r.photo.url} alt="" loading="lazy" /> : <span>No photo</span>}
              </span>
              <span className="res-body">
                <span className="res-name">{r.name}</span>
                <span className="mute small">{r.area ?? 'No area set'}</span>
                <span className="res-meta">
                  <span className={`res-status res-${r.status}`}>{STATUS[r.status] ?? r.status}</span>
                  <span className="small">{r.rooms} room type{r.rooms === 1 ? '' : 's'}</span>
                  {r.from_paise !== null && <span className="small">from {formatPaise(r.from_paise)}</span>}
                </span>
                <span className="small mute">{r.managed ? 'Edited on the website' : 'From the Google Sheet'}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

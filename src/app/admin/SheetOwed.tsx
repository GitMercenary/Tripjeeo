'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { OwedRow } from '@/lib/adminSheetOwed';

const day = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const since = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Overview box: what the website still has to write into (or clear from) the hotels' sheets, and why. */
export function SheetOwed({ rows, keySet, error, more }: { rows: OwedRow[]; keySet: boolean; error: string | null; more: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch('/api/admin/sheet-retry', { method: 'POST' });
      const b = (await res.json().catch(() => null)) as { ok?: boolean; done?: number; failed?: number; noKey?: boolean } | null;
      if (!b?.ok) setNote(`Could not try again (${res.status}).`);
      else if (b.noKey) setNote('The Google key is not set yet, so nothing can be written. It will be written once the key is set.');
      else setNote(`${b.done} written${b.failed ? `, ${b.failed} still failing (see the reasons below)` : ''}.`);
      router.refresh();
    } catch {
      setNote('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <div className="card"><strong>Hotel sheets:</strong> {error}</div>;
  // Green only when the check really passed: no error and nothing owed.
  if (!rows.length) return <p className="owed-ok"><Link href="/admin/bookings" className="status-pill status-ok"><span aria-hidden="true">✓</span> All online bookings are in the hotel sheets</Link></p>;

  const failed = rows.filter((r) => r.status === 'failed');
  return (
    <section className={`card owed ${failed.length ? 'owed-bad' : ''}`}>
      <div className="owed-head">
        <h2><span className="status-pill status-warn"><span aria-hidden="true">!</span> Warning</span> {rows.length}{more ? '+' : ''} booking{rows.length === 1 ? '' : 's'} not yet in the hotel sheets</h2>
        <button type="button" className="btn btn-small" onClick={retry} disabled={busy || !keySet}>{busy ? 'Trying…' : 'Try again now'}</button>
      </div>
      {!keySet && <p className="small"><strong>The Google key is not set yet.</strong> These are written into the sheets once the key is in Vercel.</p>}
      {note && <p className="small" role="status">{note}</p>}
      <ul className="owed-list">
        {rows.map((r) => (
          <li key={r.id}>
            <div>
              <strong>{r.hotel}</strong> · {r.code} · {r.guest} · {day(r.check_in)} → {day(r.check_out)}
              {' '}<span className={`tag ${r.kind === 'cancel' ? 'tag-no' : 'tag-ok'}`}>{r.kind === 'cancel' ? 'Cancellation to clear' : r.kind === 'edit' ? 'Guest details to update' : 'New booking to write'}</span>
            </div>
            {r.status === 'failed'
              ? <div className="small owed-why">Problem: {r.last_error ?? 'unknown'} · tried {r.tries} time{r.tries === 1 ? '' : 's'} since {since(r.created_at)}{r.tries >= 20 ? ' · stopped trying, fix the problem and press Try again now' : ''}</div>
              : <div className="small mute">{keySet ? 'On its way (usually within a minute)' : 'Waiting for the Google key'} · since {since(r.created_at)}</div>}
          </li>
        ))}
      </ul>
      <p className="small mute">After fixing a problem (e.g. sharing the sheet with the robot as Editor), press Try again now. Every Sync also tries again.</p>
    </section>
  );
}

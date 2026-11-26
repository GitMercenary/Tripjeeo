'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SyncRun } from '@/lib/sync';

const exact = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });

function ago(iso: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Sync from Google Sheet": the button, what the last run did (real counts), and the last good sync as a relative time. */
export function SyncPanel({ last, lastOk, sheetUrl }: { last: SyncRun | null; lastOk: SyncRun | null; sheetUrl: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ hotels: number; rooms: number; at: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  async function sync() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const res = await fetch('/api/admin/sync', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string; run?: SyncRun } | null;
      if (body?.ok && body.run) setDone({ hotels: body.run.hotels, rooms: body.run.rooms, at: body.run.at });
      else setError(body?.error ?? `Sync failed (${res.status})`);
      setNow(Date.now());
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const failedLast = !!last && !last.ok;
  const shownLast = done ? { at: done.at } : lastOk;
  return (
    <section className="card sync" aria-labelledby="sync-h">
      <div className="sync-head">
        <div>
          <h2 id="sync-h">Resorts &amp; rooms</h2>
          <p className="mute small">
            Edit names, prices, rooms and photos in the {sheetUrl ? <a href={sheetUrl} target="_blank" rel="noopener noreferrer">Google Sheet ↗</a> : 'Google Sheet'},
            then press Sync. Guests see the change at once.
          </p>
        </div>
        <button className="btn sync-btn" type="button" onClick={sync} disabled={busy} aria-busy={busy}>
          <svg className={busy ? 'spin' : ''} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {busy ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {/* One live region for the result, so a screen reader hears "Syncing…", the success line or the error. */}
      <div aria-live="polite">
        {busy && <p className="sync-state">Syncing…</p>}
        {!busy && done && <p className="sync-state sync-good"><span aria-hidden="true">✓</span> Synced {plural(done.hotels, 'resort')} and {plural(done.rooms, 'room')} just now</p>}
        {!busy && error && <p className="alert small" role="alert"><strong>Sync failed.</strong> {error}</p>}
        {!busy && !done && !error && failedLast && <p className="alert small"><strong>Last sync failed</strong> ({exact(last!.at)}): {last!.message}</p>}
      </div>

      <p className="sync-last">
        {shownLast ? (
          <>
            <span className={`sync-dot ${error || failedLast ? '' : 'ok'}`} aria-hidden="true" />
            Last good sync:&nbsp;<time dateTime={shownLast.at} title={exact(shownLast.at)}><strong>{ago(shownLast.at, now)}</strong></time>
            {lastOk && !done && <> · {plural(lastOk.hotels, 'resort')}, {plural(lastOk.rooms, 'room')}</>}
            {lastOk && !done && lastOk.hidden > 0 && <> · {lastOk.hidden} switched off (not in the sheet)</>}
          </>
        ) : (
          <><span className="sync-dot" aria-hidden="true" />Never synced yet</>
        )}
      </p>
      {(error || failedLast) && shownLast && <p className="small mute">The site still shows the last good sync.</p>}
      {lastOk?.message && !failedLast && !error && <p className="small sync-warn">{lastOk.message}</p>}
    </section>
  );
}

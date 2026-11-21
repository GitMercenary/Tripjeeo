'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { SyncRun } from '@/lib/sync';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function ago(iso: string, now: number) {
  const m = Math.round((now - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

/** "Sync from Google Sheet" button + when it last worked. */
export function SyncPanel({ last, lastOk, sheetUrl, demo }: { last: SyncRun | null; lastOk: SyncRun | null; sheetUrl: string | null; demo: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  async function sync() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/sync', { method: 'POST' });
      const body = (await res.json().catch(() => null)) as { ok: boolean; error?: string } | null;
      if (!body?.ok) setError(body?.error ?? `Sync failed (${res.status})`);
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const failedLast = last && !last.ok;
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
        <button className="btn" type="button" onClick={sync} disabled={busy} aria-busy={busy}>
          <svg className={busy ? 'spin' : ''} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {busy ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      <p className="sync-last" aria-live="polite">
        {lastOk ? (
          <>
            <span className="sync-dot ok" aria-hidden="true" />
            Last synced <strong>{ago(lastOk.at, now)}</strong> · {fmt(lastOk.at)} · {lastOk.hotels} resorts, {lastOk.rooms} rooms
            {lastOk.hidden > 0 && <> · {lastOk.hidden} switched off (not in the sheet)</>}
          </>
        ) : (
          <><span className="sync-dot" aria-hidden="true" />Never synced yet</>
        )}
      </p>
      {demo && <p className="small mute">Local demo: reading the test sheet in <code>supabase/sheet-demo/</code>. Set <code>GOOGLE_SHEET_ID</code> to use the real Google Sheet.</p>}
      {(error || failedLast) && (
        <p className="alert small" role="alert">Last sync failed{last && !error ? ` (${fmt(last.at)})` : ''}: {error ?? last?.message}. The site still shows the last good sync.</p>
      )}
      {lastOk?.message && !failedLast && <p className="small sync-warn">{lastOk.message}</p>}
    </section>
  );
}

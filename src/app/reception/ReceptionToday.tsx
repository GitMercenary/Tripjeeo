'use client';
import { useEffect, useState } from 'react';
import { pending, startOutbox, type ReplayResult } from '@/lib/outbox';

type Today = {
  offline?: boolean;
  today?: string;
  savedAt?: string;
  bookings: { id: string; code: string; status: string; check_in: string; guests: { full_name: string } | null }[];
};

// Skeleton of the Today tab. Calendar, walk-in sheet and Bookings tabs come in the build phase.
export function ReceptionToday() {
  const [data, setData] = useState<Today | null>(null);
  const [queued, setQueued] = useState(0);
  const [last, setLast] = useState<ReplayResult | null>(null);

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/reception-sw.js', { scope: '/reception' }).catch(() => undefined);
    fetch('/api/reception/today')
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData({ offline: true, bookings: [] }));
    const stop = startOutbox((r) => {
      setLast(r);
      pending().then((p) => setQueued(p.length));
    });
    return stop;
  }, []);

  const arriving = data?.bookings.filter((b) => b.check_in === data.today) ?? [];
  return (
    <>
      {(data?.offline || queued > 0) && (
        <p className="pill badge-warn">
          {queued > 0 ? `${queued} action(s) waiting for signal` : 'No signal: showing saved bookings'}
        </p>
      )}
      {last && last.conflicts.length > 0 && <p className="pill badge-warn">A walk-in clashed with an online booking. Sadik has been told.</p>}
      <h1>Today</h1>
      <div className="card">
        <strong>{arriving.length}</strong> arriving
        {data?.savedAt && <div className="mute">Updated {new Date(data.savedAt).toLocaleTimeString('en-IN')}</div>}
      </div>
      {arriving.map((b) => (
        <div key={b.id} className="card">
          <strong>{b.guests?.full_name}</strong> <span className="mute">{b.code}</span> <span className="pill">{b.status}</span>
        </div>
      ))}
    </>
  );
}

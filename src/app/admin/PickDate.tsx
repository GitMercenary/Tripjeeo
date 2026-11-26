'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';

/** "Pick a date" button: opens the calendar, and as soon as a day is chosen the grid starts on that day. */
export function PickDate({ min, hotel, show, label = 'Pick a date' }: { min: string; hotel?: string; show?: string; label?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const go = (d: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const q = new URLSearchParams({ on: d });
    if (hotel) q.set('hotel', hotel);
    if (show) q.set('show', show);
    router.push(`/admin/availability?${q}`);
  };
  return (
    <span className="pick-date">
      <button type="button" className="btn btn-ghost btn-small" onClick={() => { const el = ref.current; if (el?.showPicker) el.showPicker(); else el?.focus(); }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></svg>
        {label}
      </button>
      <input ref={ref} type="date" min={min} tabIndex={-1} aria-label="Choose the day to show" onChange={(e) => go(e.target.value)} />
    </span>
  );
}

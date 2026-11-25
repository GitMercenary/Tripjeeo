'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { Dropdown } from '@/components/Dropdown';
import { formatPaise } from '@/lib/money';

// Rooms picked on the hotel page, shared by every room's picker and the one Reserve bar.
type Pick = { n: number; pricePaise: number };
let picks: Record<string, Pick> = {};
const subs = new Set<() => void>();
const store = {
  set(id: string, p: Pick) { picks = { ...picks, [id]: p }; subs.forEach((f) => f()); },
  sub(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  get: () => picks,
};
const EMPTY: Record<string, Pick> = {};
const usePicks = () => useSyncExternalStore(store.sub, store.get, () => EMPTY);

export const RESERVE_FORM = 'reserve';
/** Most room types in one booking (the checkout API takes up to 5). */
export const MAX_TYPES = 5;

/** "Rooms: 0 / 1 / 2 …" on one room type. Sends `r=<room type id>:<count>` with the Reserve form. */
// Picks are kept per page (hotel + dates + guests), so another hotel or other dates start empty.
const mine = (all: Record<string, Pick>, page: string) =>
  Object.entries(all).filter(([k, p]) => k.startsWith(`${page}|`) && p.n > 0).map(([k, p]) => ({ id: k.slice(page.length + 1), ...p }));

export function RoomPicker({ page, id, max, pricePaise }: { page: string; id: string; max: number; pricePaise: number }) {
  const all = usePicks();
  const n = all[`${page}|${id}`]?.n ?? 0;
  const otherTypes = mine(all, page).filter((p) => p.id !== id).length;
  // A pick kept from earlier on this page: fit it to the rooms free now and today's price, so the bar total is right.
  const saved = all[`${page}|${id}`];
  useEffect(() => {
    if (saved && saved.n > 0 && (saved.n > max || saved.pricePaise !== pricePaise)) {
      store.set(`${page}|${id}`, { n: Math.min(saved.n, max), pricePaise });
    }
  }, [saved, max, pricePaise, page, id]);
  const full = n === 0 && otherTypes >= MAX_TYPES;
  return (
    <div className="room-actions">
      <span id={`rooms-l-${id}`} className="small">Rooms</span>
      {full ? <span className="small mute">Up to {MAX_TYPES} room types per booking</span> : (
        // The value always comes from the shared picks, so the dropdown and the Reserve bar can never disagree.
        <Dropdown id={`rooms-${id}`} name="r" form={RESERVE_FORM} ariaLabelledBy={`rooms-l-${id}`} defaultValue="" value={n ? `${id}:${n}` : ''}
          onChange={(v) => store.set(`${page}|${id}`, { n: v ? Number(v.split(':')[1]) : 0, pricePaise })}
          options={[{ value: '', label: '0 rooms' }, ...Array.from({ length: max }, (_, i) => ({ value: `${id}:${i + 1}`, label: `${i + 1} ${i ? 'rooms' : 'room'}` }))]} />
      )}
    </div>
  );
}

/** The one Reserve button for everything picked above, with the running total. */
export function ReserveBar({ page, nightsLabel, hidden }: { page: string; nightsLabel: string; hidden: Record<string, string> }) {
  const chosen = mine(usePicks(), page);
  const rooms = chosen.reduce((s, p) => s + p.n, 0);
  const total = chosen.reduce((s, p) => s + p.n * p.pricePaise, 0);
  return (
    <form id={RESERVE_FORM} action="/checkout" method="get" className={`reserve-bar${rooms ? ' on' : ''}`} aria-live="polite">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {rooms ? (
        <>
          <div>
            <strong>{rooms} {rooms === 1 ? 'room' : 'rooms'} · {formatPaise(total)}</strong>
            <div className="small mute">Total for {nightsLabel}</div>
          </div>
          <button className="btn" type="submit">Reserve</button>
        </>
      ) : (
        <span className="small mute">Choose how many rooms you want above, then reserve them all at once.</span>
      )}
    </form>
  );
}

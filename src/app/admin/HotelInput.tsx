'use client';

import { useId } from 'react';

/** Hotel filter you can type into (suggestions drop down as you type) or pick from the list. Sends the name; the page matches it. */
export function HotelInput({ hotels, defaultValue, className }: { hotels: { id: string; name: string }[]; defaultValue?: string; className?: string }) {
  const id = useId();
  return (
    <>
      <input name="hotel" type="text" list={id} defaultValue={defaultValue ?? ''} placeholder="All hotels" aria-label="Hotel" autoComplete="off" className={className} />
      <datalist id={id}>{hotels.map((h) => <option key={h.id} value={h.name} />)}</datalist>
    </>
  );
}

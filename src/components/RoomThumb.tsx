'use client';

import { useState } from 'react';
import { Lightbox } from '@/components/Lightbox';

/** Room photo; tap to see the room's photos full screen. "Photo soon" until photos arrive. */
export function RoomThumb({ photos, name }: { photos: string[]; name: string }) {
  const [at, setAt] = useState<number | null>(null);
  if (photos.length === 0) return <div className="room-thumb"><span>Photo soon</span></div>;
  const pics = photos.map((url, i) => ({ url, alt: `${name}, photo ${i + 1}` }));
  return (
    <>
      <button type="button" className="room-thumb room-thumb-btn" onClick={() => setAt(0)} aria-label={`View photos of ${name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photos[0]} alt={name} loading="lazy" />
        <span className="room-thumb-zoom" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {photos.length > 1 && photos.length}
        </span>
      </button>
      {at !== null && <Lightbox photos={pics} index={at} onIndex={setAt} onClose={() => setAt(null)} title={name} />}
    </>
  );
}

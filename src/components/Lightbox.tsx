'use client';

import { useEffect, useRef } from 'react';

export type Pic = { url: string; alt: string };
type Props = { photos: Pic[]; index: number; onIndex: (i: number) => void; onClose: () => void; title: string };

/** Full-screen photo viewer: arrows, keyboard (← → Esc), swipe on phones. */
export function Lightbox({ photos, index, onIndex, onClose, title }: Props) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const touchX = useRef<number | null>(null);
  const last = photos.length - 1;
  const go = (i: number) => onIndex(Math.max(0, Math.min(last, i)));

  // Lock the page behind and move focus into the viewer.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtn.current?.focus();
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === 'ArrowRight') go(index + 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const pic = photos[index];
  return (
    <div className="lb" role="dialog" aria-modal="true" aria-label={`${title} photos`}
      onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 50) go(index + (dx < 0 ? 1 : -1));
      }}>
      <div className="lb-top">
        <span className="lb-count">{index + 1} / {photos.length}</span>
        <span className="lb-title">{title}</span>
        <button ref={closeBtn} type="button" className="lb-close" onClick={onClose} aria-label="Close photos">✕ Close</button>
      </div>
      <div className="lb-stage" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={pic.url + index} className="lb-img" src={pic.url} alt={pic.alt} />
        <button type="button" className="lb-nav prev" onClick={() => go(index - 1)} disabled={index === 0} aria-label="Previous photo">‹</button>
        <button type="button" className="lb-nav next" onClick={() => go(index + 1)} disabled={index === last} aria-label="Next photo">›</button>
      </div>
      <p className="lb-cap">{pic.alt}</p>
    </div>
  );
}

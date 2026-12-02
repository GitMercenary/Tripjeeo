'use client';
import { useRef, useState } from 'react';

type Photo = { src: string; alt: string };

/** Photo slider for a Luxury / Premium card: one big rounded photo at a time, swipe on touch, small arrows for the mouse and
 *  dots under it. Native scroll-snap does the sliding; the dots just follow the scroll position and can be clicked. */
export function TierSlider({ photos, label }: { photos: readonly Photo[]; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const go = (n: number) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: n * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  };
  const last = photos.length - 1;
  return (
    <div className="ts" role="group" aria-roledescription="carousel" aria-label={label}>
      <div className="ts-track" ref={track} onScroll={(e) => { const el = e.currentTarget; setI(Math.round(el.scrollLeft / el.clientWidth)); }}>
        {photos.map((p, n) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.src} src={p.src} alt={p.alt} loading="lazy" decoding="async" aria-hidden={n === i ? undefined : true} />
        ))}
      </div>
      <button type="button" className="ts-arrow ts-prev" onClick={() => go(Math.max(0, i - 1))} disabled={i === 0} aria-label="Previous photo">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <button type="button" className="ts-arrow ts-next" onClick={() => go(Math.min(last, i + 1))} disabled={i === last} aria-label="Next photo">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      <div className="ts-dots">
        {photos.map((p, n) => (
          <button key={p.src} type="button" className={n === i ? 'on' : undefined} onClick={() => go(n)} aria-label={`Photo ${n + 1} of ${photos.length}`} aria-current={n === i ? 'true' : undefined} />
        ))}
      </div>
    </div>
  );
}

'use client';

import { useRef, useState } from 'react';
import { Lightbox } from '@/components/Lightbox';

type Props = { photos: string[]; name: string; label: string };

/**
 * Swipeable photo strip: native scroll-snap (smooth on phones, no library), dots + arrows.
 * Until real photos arrive it shows numbered placeholder slides so the swipe can be demoed.
 */
export function Gallery({ photos, name, label }: Props) {
  const slides = photos.length > 0 ? photos : [null, null, null, null];
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  // PC: big photo + 4 small ones (needs 5+ photos); any photo opens the full-screen viewer.
  const [lb, setLb] = useState<number | null>(null);
  const grid = photos.length >= 5;
  const pics = photos.map((url, i) => ({ url, alt: `${name}, photo ${i + 1}` }));

  const onScroll = () => {
    const el = track.current;
    if (el) setAt(Math.round(el.scrollLeft / el.clientWidth));
  };
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const n = Math.max(0, Math.min(slides.length - 1, i));
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  };

  // Mouse drag-to-swipe on PC (touch already swipes natively). Hold left button, drag, release → nearest photo.
  const drag = useRef<{ x: number; left: number; start: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = track.current;
    if (!el || e.pointerType !== 'mouse' || e.button !== 0) return;
    drag.current = { x: e.clientX, left: el.scrollLeft, start: Math.round(el.scrollLeft / el.clientWidth) };
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = track.current;
    if (!el || !drag.current) return;
    el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = track.current;
    const d = drag.current;
    if (!el || !d) return;
    drag.current = null;
    el.classList.remove('dragging');
    const moved = d.x - e.clientX;
    // A short flick (60 px) is enough to change photo; otherwise snap back.
    go(Math.abs(moved) > 60 ? d.start + Math.sign(moved) : d.start);
  };

  return (
    <>
    {grid && (
      <div className="pg-wrap">
        <div className="photo-grid">
          {pics.slice(0, 5).map((p, i) => (
            <button key={i} type="button" className="pg-cell" onClick={() => setLb(i)} aria-label={`Open photo ${i + 1} of ${pics.length}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.url} alt={p.alt} loading={i === 0 ? 'eager' : 'lazy'} />
            </button>
          ))}
        </div>
        <button type="button" className="pg-all" onClick={() => setLb(0)}>
          <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" fill="none" stroke="currentColor" strokeWidth="2" /></svg>
          Show all {pics.length} photos
        </button>
      </div>
    )}
    {lb !== null && <Lightbox photos={pics} index={lb} onIndex={setLb} onClose={() => setLb(null)} title={name} />}
    <div className={`gallery${grid ? ' has-grid' : ''}`} aria-roledescription="carousel" aria-label={`Photos of ${name}`}>
      <div className="gallery-track" ref={track} onScroll={onScroll}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onDragStart={(e) => e.preventDefault()}>
        {slides.map((src, i) => (
          <div key={i} className="gallery-slide thumb stay-hero" aria-label={`Photo ${i + 1} of ${slides.length}`}>
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={src} alt={`${name}, photo ${i + 1}`} loading={i === 0 ? 'eager' : 'lazy'} />
            ) : (
              <span>{label} · Photo {i + 1} coming soon</span>
            )}
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <>
          <button type="button" className="gallery-arrow prev" onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous photo">‹</button>
          <button type="button" className="gallery-arrow next" onClick={() => go(at + 1)} disabled={at === slides.length - 1} aria-label="Next photo">›</button>
          <div className="gallery-count">{at + 1}/{slides.length}</div>
          <div className="gallery-dots">
            {slides.map((_, i) => (
              <button key={i} type="button" className={i === at ? 'on' : ''} onClick={() => go(i)} aria-label={`Go to photo ${i + 1}`} />
            ))}
          </div>
        </>
      )}
    </div>
    </>
  );
}

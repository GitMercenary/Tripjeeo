'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

const EVERY_MS = 5000;

/**
 * First-page "All stays": a row that shows 4 stays at a time (fewer on small screens, set in the CSS) with arrows at the
 * sides. It moves one stay every 5 seconds by itself and glides back to the start after the last one. It pauses while the
 * pointer is over it, while something inside has keyboard focus, for 10 seconds after a visitor presses an arrow or swipes,
 * and while it is off screen. Reduced motion never starts it. The cards are server-rendered children.
 */
export function StayCarousel({ children, label = 'All stays', className, bars }: { children: React.ReactNode; label?: string; className?: string; bars?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const [prog, setProg] = useState({ pos: 0, pages: 1 }); // progress bars: one per scroll position
  const touched = useRef(0); // when the visitor last pressed an arrow or touched the row
  const [calm, setCalm] = useState(false); // reduced motion: no auto-advance at all
  const [hold, setHold] = useState(false); // hover or focus inside
  const [seen, setSeen] = useState(true); // row is on screen

  const step = () => {
    const el = track.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return 0;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    return first.offsetWidth + gap;
  };
  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
    const st = step();
    if (st) setProg({ pos: Math.round(el.scrollLeft / st), pages: Math.max(1, Math.round((el.scrollWidth - el.clientWidth) / st) + 1) });
  }, []);
  const move = useCallback((dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * step(), behavior: reduce ? 'auto' : 'smooth' });
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setCalm(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => { ro.disconnect(); io.disconnect(); };
  }, [measure]);

  const running = !calm && !hold && seen;
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const el = track.current;
      if (!el || document.hidden || Date.now() - touched.current < 10000) return;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 4) el.scrollTo({ left: 0, behavior: 'smooth' });
      else move(1);
    }, EVERY_MS);
    return () => window.clearInterval(id);
  }, [running, move]);

  const press = (dir: 1 | -1) => { touched.current = Date.now(); move(dir); };
  const goTo = useCallback((n: number) => {
    const el = track.current;
    if (!el) return;
    touched.current = Date.now();
    el.scrollTo({ left: n * step(), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, []);

  return (
    <div
      className={className ? `sc ${className}` : 'sc'}
      role="region"
      aria-roledescription="carousel"
      aria-label={label}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHold(true); }}
      onPointerLeave={() => setHold(false)}
      onFocusCapture={() => setHold(true)}
      onBlurCapture={() => setHold(false)}
      onTouchStart={() => { touched.current = Date.now(); }}
    >
      <div className="sc-track" ref={track} onScroll={measure} aria-live={running ? 'off' : 'polite'}>{children}</div>
      <button type="button" className="sc-arrow sc-prev" onClick={() => press(-1)} disabled={edge.start} aria-label="Previous stay">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <button type="button" className="sc-arrow sc-next" onClick={() => press(1)} disabled={edge.end} aria-label="Next stay">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      {bars && prog.pages > 1 && (
        <div className="sc-bars">
          {Array.from({ length: prog.pages }, (_, n) => (
            <button key={n} type="button" className={n === prog.pos ? 'on' : undefined} onClick={() => goTo(n)} aria-label={`Show position ${n + 1} of ${prog.pages}`} aria-current={n === prog.pos ? 'true' : undefined} />
          ))}
        </div>
      )}
    </div>
  );
}

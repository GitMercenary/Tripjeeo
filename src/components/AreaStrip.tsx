'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react';
import { glideTo } from '@/components/SmoothAnchors';

export type AreaTile = { name: string; count: number; photo: string | null; on: boolean; href: string };

const DRIFT = 48; // px per second, to the left
const COAST = 0.95; // how much of a flick is left each frame

// "Explore by area": an endless strip of photo cards that drifts by itself, can be dragged and flicked,
// and stops while the pointer is over it or a card has focus so a card is easy to click.
export function AreaStrip({ tiles }: { tiles: AreaTile[] }) {
  const track = useRef<HTMLDivElement>(null);
  const set0 = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const pos = useRef(0);
  const vel = useRef(0);
  const drag = useRef<{ x: number; at: number; moved: number; caught: boolean } | null>(null);
  const hold = useRef(false); // pointer over, or focus inside
  const seen = useRef(true); // strip is on screen
  const router = useRouter();
  const [pending, start] = useTransition();
  const waiting = useRef(false);
  const [grabbing, setGrabbing] = useState(false);
  const [repeat, setRepeat] = useState(1);
  const [still, setStill] = useState(false); // reduced motion: no drift, plain sideways scroll

  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setStill(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);

  // Enough copies that half of the track is wider than the screen, so the loop never shows a gap.
  const fit = useCallback(() => {
    const w = set0.current?.offsetWidth ?? 0;
    if (w > 0) setRepeat(Math.max(1, Math.ceil((window.innerWidth + w) / w)));
  }, []);
  useLayoutEffect(() => {
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit, tiles.length]);

  const place = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const half = el.scrollWidth / 2;
    if (half > 0) {
      while (pos.current <= -half) pos.current += half;
      while (pos.current > 0) pos.current -= half;
    }
    el.style.transform = `translate3d(${pos.current}px,0,0)`;
  }, []);

  useEffect(() => {
    if (still) {
      if (track.current) track.current.style.transform = '';
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 64);
      last = now;
      if (seen.current && !drag.current) {
        if (Math.abs(vel.current) > 0.1) {
          pos.current += vel.current * (dt / 16.67);
          vel.current *= Math.pow(COAST, dt / 16.67);
        } else {
          vel.current = 0;
          if (!hold.current) pos.current -= (DRIFT * dt) / 1000;
        }
        place();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const io = new IntersectionObserver(([e]) => { seen.current = e.isIntersecting; }, { rootMargin: '80px' });
    if (root.current) io.observe(root.current);
    return () => { cancelAnimationFrame(raf); io.disconnect(); };
  }, [still, place]);

  const down = (e: React.PointerEvent) => {
    if (still || (e.pointerType === 'mouse' && e.button !== 0)) return;
    drag.current = { x: e.clientX, at: performance.now(), moved: 0, caught: false };
    vel.current = 0;
    setGrabbing(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const now = performance.now();
    const dx = e.clientX - d.x;
    d.moved += Math.abs(dx);
    // Only once it is really a drag: capturing on a plain press would send the click to the strip instead of the card.
    if (!d.caught && d.moved > 6) { d.caught = true; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not needed */ } }
    vel.current = (dx / Math.max(now - d.at, 1)) * 16.67;
    d.at = now;
    d.x = e.clientX;
    pos.current += dx;
    place();
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    suppress.current = d.moved > 6;
    setGrabbing(false);
    if (d.caught) { try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ } }
  };
  // A drag that ends over a card must not open it.
  const suppress = useRef(false);
  const click = (e: React.MouseEvent) => {
    if (suppress.current) { e.preventDefault(); e.stopPropagation(); }
    suppress.current = false;
  };

  // The new stays are on screen: glide down to them, so the guest does not have to scroll.
  useEffect(() => {
    if (!pending && waiting.current) { waiting.current = false; glideTo('#stays', true); }
  }, [pending]);
  const pick = (e: React.MouseEvent, href: string) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    waiting.current = true;
    start(() => router.push(href.split('#')[0], { scroll: false }));
  };

  const set = (i: number) => (
    <div className="area-set" key={i} ref={i === 0 ? set0 : undefined} aria-hidden={i > 0 ? true : undefined}>
      {tiles.map((t) => (
        <Link key={t.name} href={t.href} scroll={false} draggable={false} tabIndex={i > 0 ? -1 : undefined} onClick={(e) => pick(e, t.href)}
          className={`area-tile${t.on ? ' on' : ''}`} aria-current={t.on ? 'true' : undefined}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {t.photo ? <img src={t.photo} alt="" loading="lazy" draggable={false} /> : <span className="area-ph" />}
          <span className="area-txt"><strong>{t.name}</strong><span>{t.count} {t.count === 1 ? 'stay' : 'stays'}</span></span>
        </Link>
      ))}
    </div>
  );

  const copies = still ? 1 : repeat * 2;
  return (
    <div ref={root} className={`area-strip${still ? ' still' : ''}${grabbing ? ' grabbing' : ''}`}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') hold.current = true; }}
      onPointerLeave={() => { hold.current = false; }}
      onFocusCapture={() => { hold.current = true; }}
      onBlurCapture={() => { hold.current = false; }}>
      <div ref={track} className="area-track" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClickCapture={click}>
        {Array.from({ length: copies }, (_, i) => set(i))}
      </div>
    </div>
  );
}

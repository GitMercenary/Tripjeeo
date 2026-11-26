'use client';
import { useEffect, useRef } from 'react';

const WIDE = '(min-width:860px) and (min-height:620px) and (prefers-reduced-motion:no-preference)';
const GAP = 150; // ms without wheel events = the scroll gesture is over (trackpads keep sending events while they coast)
const COOL = 950; // ms a stage change takes; another change waits until it is done

// Stage-by-stage hero (computer and tablet screens). Stage 1: headline, price and trust points. Stage 2: the photo
// changes and the search box and the rest come in. One scroll gesture (wheel flick, swipe, arrow/page/space key) moves
// one stage, however far it scrolls. A second gesture then scrolls the page on; scrolling up at the very top goes back
// to stage 1. Phones, short screens and reduced motion show the whole hero at once and nothing here runs.
export function HeroScroll({ children }: { children: React.ReactNode }) {
  const run = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = run.current;
    if (!el) return;
    const mq = window.matchMedia(WIDE);
    const stage = () => el.dataset.stage;
    let last = 0; // time of the last wheel event
    let lastAbs = 0; // size of the last wheel event
    let swallow = false; // the current gesture already changed a stage: eat the rest of it
    let changed = 0; // time of the last stage change
    let touchY = 0;
    let touched = false;

    const go = (to: '1' | '2') => {
      const now = performance.now();
      if (stage() === to || now - changed < COOL) return;
      changed = now;
      if (to === '1') delete el.dataset.jump;
      el.dataset.stage = to;
    };
    const atTop = () => window.scrollY <= 2;
    // Down on stage 1 -> stage 2. Up on stage 2 at the very top -> stage 1. Anything else scrolls as normal.
    const move = (down: boolean) => {
      if (down && stage() === '1' && atTop()) { go('2'); return true; }
      if (!down && stage() === '2' && atTop()) { go('1'); return true; }
      return false;
    };

    const onWheel = (e: WheelEvent) => {
      if (!mq.matches || e.ctrlKey) return;
      const now = performance.now();
      const a = Math.abs(e.deltaY);
      if (now - last > GAP) swallow = false; // a new gesture
      // Still inside the gesture that changed the stage? A coasting trackpad sends smaller and smaller events; a person who
      // keeps turning the wheel sends events that are not shrinking. Once the stage change has had a moment, those count
      // as a new scroll and the page moves as usual.
      if (swallow && now - changed > 450 && a >= 30 && a >= lastAbs) swallow = false;
      last = now;
      lastAbs = a;
      if (swallow) { e.preventDefault(); return; }
      if (Math.abs(e.deltaY) < 4 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (move(e.deltaY > 0)) { swallow = true; e.preventDefault(); }
    };
    const onTouchStart = (e: TouchEvent) => { touchY = e.touches[0]?.clientY ?? 0; touched = false; };
    const onTouchMove = (e: TouchEvent) => {
      if (!mq.matches) return;
      if (touched) { e.preventDefault(); return; }
      const dy = touchY - (e.touches[0]?.clientY ?? touchY);
      if (Math.abs(dy) < 24) return;
      if (move(dy > 0)) { touched = true; e.preventDefault(); }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!mq.matches || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const down = ['ArrowDown', 'PageDown', 'End'].includes(e.key) || (e.key === ' ' && !e.shiftKey);
      const up = ['ArrowUp', 'PageUp', 'Home'].includes(e.key) || (e.key === ' ' && e.shiftKey);
      if ((down || up) && move(down)) e.preventDefault();
    };
    // Dragging the scrollbar, a link or a restored position: the hero is left behind, so show everything.
    const onScroll = () => {
      if (mq.matches && stage() === '1' && window.scrollY > 30) { el.dataset.jump = '1'; el.dataset.stage = '2'; changed = performance.now(); }
    };

    // Arriving already scrolled (refresh, back button): no animation, everything shown.
    if (window.scrollY > 30 || location.hash) { el.dataset.jump = '1'; el.dataset.stage = '2'; }
    const ready = requestAnimationFrame(() => { el.dataset.ready = '1'; }); // switch the fades on after the first paint

    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(ready);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <div ref={run} className="hero-run" data-stage="1">
      {/* Without JavaScript the hero is shown whole. */}
      <noscript><style>{'.hero-run .hero-more{opacity:1!important;visibility:visible!important}.hero-run .hero-more .hero-panel,.hero-run .hero-more>.hero-how{translate:none!important}.hero-run .hero-photo2{display:none!important}'}</style></noscript>
      {children}
    </div>
  );
}

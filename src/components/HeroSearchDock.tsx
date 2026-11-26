'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

/**
 * Keeps the hero search one click away after the guest scrolls past it.
 *   1. When the hero's search panel leaves the screen, a small search pill appears in the middle of the (glass) navbar
 *      (under the logo on phones). It just says "Search stays", nothing else.
 *   2. Clicking it brings THE SAME search panel down under the navbar (not a copy: whatever the guest picked stays).
 *   3. Click outside, Escape, or scrolling back up to the hero puts it back; searching runs as usual.
 * The panel's place in the hero keeps its height while it is down, so the page never jumps.
 */
export function HeroSearchDock({ children }: { children: React.ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const [away, setAway] = useState(false); // the hero panel is off screen
  const [open, setOpen] = useState(false);
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false); // browser only. The pill lives in <body>, outside the hero's own layer, so it stays above the navbar

  // 1. Watch the panel's place in the hero (the header covers the top 57px of the screen).
  useEffect(() => {
    const el = slot.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      const gone = !e.isIntersecting;
      setAway(gone);
      if (!gone) setOpen(false); // back at the hero: the panel is right there
    }, { rootMargin: '-57px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // 2. While down: hold the panel's place, move focus into it.
  const show = () => {
    const el = slot.current;
    if (el) el.style.minHeight = `${el.getBoundingClientRect().height}px`;
    setOpen(true);
  };
  useEffect(() => {
    const el = slot.current;
    if (!el) return;
    if (open) {
      el.querySelector<HTMLElement>('.hero-panel button, .hero-panel input:not([type=hidden])')?.focus({ preventScroll: true });
    } else {
      el.style.minHeight = '';
    }
  }, [open]);

  // 3. Escape or a click outside puts it back; focus returns to the pill.
  useEffect(() => {
    if (!open) return;
    const close = () => { setOpen(false); requestAnimationFrame(() => pill.current?.focus({ preventScroll: true })); };
    const onKey = (e: KeyboardEvent) => {
      // The guest picker handles its own Escape first (it stops the event); this one closes the panel.
      if (e.key === 'Escape' && !e.defaultPrevented) close();
    };
    const onDown = (e: PointerEvent) => {
      const panel = slot.current?.querySelector('.hero-panel');
      if (panel && !panel.contains(e.target as Node) && !pill.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open]);

  return (
    <>
      <div ref={slot} className={`dock-slot${open ? ' dock-open' : ''}`}>{children}</div>
      {open && <div className="dock-shade" aria-hidden="true" />}
      {mounted && createPortal(
        <button ref={pill} type="button" className={`dock-pill${away && !open ? ' on' : ''}`} onClick={show}
          aria-label="Search stays" aria-expanded={open} tabIndex={away && !open ? 0 : -1} aria-hidden={!away || open}>
          <svg className="dock-pill-ic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M16 16l4.5 4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          <span className="dock-pill-txt">Search stays</span>
        </button>,
        document.body)}
    </>
  );
}

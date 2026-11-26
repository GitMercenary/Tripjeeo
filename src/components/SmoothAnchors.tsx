'use client';
import { useEffect } from 'react';

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // slow start, slow finish

// Links like "Browse by area" and "See all stays" glide to their section instead of jumping.
// Any touch, wheel or key press during the glide hands the page back to the guest at once.
let raf = 0;
export const stopGlide = () => cancelAnimationFrame(raf);

/** Glide the page to the element named by `hash` (like "#stays"). `replace` edits the current history entry instead of adding one. */
export function glideTo(hash: string, replace = false) {
  const target = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (!target) return false;
  stopGlide();
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const from = window.scrollY;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const to = Math.max(0, Math.min(max, target.getBoundingClientRect().top + from - margin));
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = calm ? 0 : Math.min(1300, 750 + Math.abs(to - from) * 0.3);
  const t0 = performance.now();
  const step = (now: number) => {
    const p = ms ? Math.min(1, (now - t0) / ms) : 1;
    window.scrollTo(0, from + (to - from) * ease(p));
    if (p < 1) { raf = requestAnimationFrame(step); return; }
    if (replace) history.replaceState(null, '', hash); else history.pushState(null, '', hash);
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  };
  raf = requestAnimationFrame(step);
  return true;
}

// Links like "Browse by area" and "See all stays" glide to their section instead of jumping.
// Any touch, wheel or key press during the glide hands the page back to the guest at once.
export function SmoothAnchors() {
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; // the browser's normal jump
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href*="#"]') as HTMLAnchorElement | null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin || u.pathname !== location.pathname || u.search !== location.search || !u.hash) return;
      if (!document.getElementById(decodeURIComponent(u.hash.slice(1)))) return;
      e.preventDefault();
      glideTo(u.hash);
    };
    document.addEventListener('click', onClick);
    window.addEventListener('wheel', stopGlide, { passive: true });
    window.addEventListener('touchstart', stopGlide, { passive: true });
    window.addEventListener('keydown', stopGlide);
    return () => {
      stopGlide();
      document.removeEventListener('click', onClick);
      window.removeEventListener('wheel', stopGlide);
      window.removeEventListener('touchstart', stopGlide);
      window.removeEventListener('keydown', stopGlide);
    };
  }, []);
  return null;
}

'use client';
import { useLayoutEffect, useRef } from 'react';

// Cards fade up when their row scrolls into view, left to right inside the row. Each row only plays once.
export function FadeUpGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const io = useRef<IntersectionObserver | null>(null);

  // Runs after every render, so cards added by a new search or filter get the same treatment.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!io.current) {
      io.current = new IntersectionObserver((entries) => {
        const hit = entries.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement);
        const rows = new Map<number, HTMLElement[]>();
        for (const t of hit) rows.set(t.offsetTop, [...(rows.get(t.offsetTop) ?? []), t]);
        for (const row of rows.values()) {
          row.sort((a, b) => a.offsetLeft - b.offsetLeft).forEach((t, i) => {
            io.current?.unobserve(t);
            t.style.setProperty('--d', `${i * 160}ms`);
            t.classList.add('rv-in');
            t.addEventListener('animationend', () => { t.classList.remove('rv', 'rv-in'); t.style.removeProperty('--d'); }, { once: true });
          });
        }
      }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    }
    for (const c of Array.from(el.children) as HTMLElement[]) {
      if (c.dataset.rv) continue;
      c.dataset.rv = '1';
      c.classList.add('rv');
      io.current.observe(c);
    }
  });
  // On unmount (React dev mode also does this once at start) drop the observer so the next render makes a fresh one.
  useLayoutEffect(() => () => {
    io.current?.disconnect();
    io.current = null;
    for (const c of Array.from(box.current?.children ?? []) as HTMLElement[]) delete c.dataset.rv;
  }, []);

  return <div ref={box} className={className}>{children}</div>;
}

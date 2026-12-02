'use client';
import { useEffect, useRef } from 'react';
import { reasons } from '@/config/homeSections';

// Line icons drawn with pathLength=1 so the CSS can "draw" them in (stroke-dashoffset 1 → 0) when the section comes into view.
const ICONS: Record<(typeof reasons)[number]['icon'], React.ReactNode> = {
  shield: <><path pathLength={1} d="M12 3l7.5 3v5.5c0 4.6-3.2 8.3-7.5 9.5-4.3-1.2-7.5-4.9-7.5-9.5V6z" /><path pathLength={1} d="M8.5 12.2l2.4 2.4 4.6-4.8" /></>,
  tag: <><path pathLength={1} d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l7.9 7.9a1.5 1.5 0 0 1 0 2.1l-6.5 6.5a1.5 1.5 0 0 1-2.1 0z" /><circle pathLength={1} cx="8.3" cy="8.3" r="1.4" /></>,
  chat: <><path pathLength={1} d="M4 12a8 8 0 1 1 3.6 6.7L4 20l1.3-3.5A7.9 7.9 0 0 1 4 12z" /><path pathLength={1} d="M8.6 12.1l2.2 2.2 4.4-4.5" /></>,
  lock: <><rect pathLength={1} x="4.5" y="10.5" width="15" height="10" rx="2" /><path pathLength={1} d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /><path pathLength={1} d="M12 14.5v2.5" /></>,
};

/** Why choose us: four reasons. Icons draw themselves in once, one after another, when the row scrolls into view, and give a
 *  small lift on hover. Reduced motion: icons are shown drawn, with no movement (CSS). */
export function WhyUs() {
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { el.classList.add('why-in'); io.disconnect(); }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <ul className="why" ref={box}>
      {reasons.map((r, i) => (
        <li key={r.title} className="why-item" style={{ '--i': i } as React.CSSProperties}>
          <span className="why-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICONS[r.icon]}</svg>
          </span>
          <h3>{r.title}</h3>
          <p>{r.line}</p>
        </li>
      ))}
    </ul>
  );
}

'use client';
import { useEffect, useRef } from 'react';
import { reasons } from '@/config/homeSections';

// Line icons drawn with pathLength=1 so the CSS can "draw" them in (stroke-dashoffset 1 → 0) when the section comes into view.
const ICONS: Record<(typeof reasons)[number]['icon'], React.ReactNode> = {
  shield: <>
    <path pathLength={1} d="M12 2.8l7.6 3v5.7c0 4.7-3.2 8.4-7.6 9.7-4.4-1.3-7.6-5-7.6-9.7V5.8z" />
    <path pathLength={1} className="wi-gold" d="M8.4 12.2l2.5 2.5 4.8-5" />
  </>,
  tag: <>
    <path pathLength={1} d="M3.4 12.7V4.4a1 1 0 0 1 1-1h8.3l8 8a1.5 1.5 0 0 1 0 2.1l-6.6 6.6a1.5 1.5 0 0 1-2.1 0z" />
    <circle pathLength={1} className="wi-gold" cx="8.2" cy="8.2" r="1.5" />
    <path pathLength={1} className="wi-gold" d="M12.4 13.6l3-3M10.6 15.4l1 1" />
  </>,
  chat: <>
    <path pathLength={1} d="M4 12a8 8 0 1 1 3.7 6.8L4 20.2l1.3-3.7A7.9 7.9 0 0 1 4 12z" />
    <path pathLength={1} className="wi-gold" d="M8.4 12.2l2.5 2.5 4.8-5" />
  </>,
  lock: <>
    <g className="wi-shackle"><path pathLength={1} d="M7.8 10.5V7.6a4.2 4.2 0 0 1 8.4 0v2.9" /></g>
    <rect pathLength={1} x="4.4" y="10.5" width="15.2" height="10.3" rx="2.2" />
    <path pathLength={1} className="wi-gold" d="M12 14.4v2.6" />
    <circle pathLength={1} className="wi-gold" cx="12" cy="14.2" r=".6" />
  </>,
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
        <li key={r.title} className={`why-item why-${r.icon}`} style={{ '--i': i } as React.CSSProperties}>
          <span className="why-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{ICONS[r.icon]}</svg>
          </span>
          <h3>{r.title}</h3>
          <p>{r.line}</p>
        </li>
      ))}
    </ul>
  );
}

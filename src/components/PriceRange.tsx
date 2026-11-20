'use client';

import { useState } from 'react';

type Props = {
  /** Cheapest and dearest price per night across the stays, in rupees. */
  lo: number;
  hi: number;
  /** Current selection, in rupees. */
  min: number;
  max: number;
  step?: number;
};

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Two-handle price slider. Two native range inputs on one track, so it works with touch, mouse and keyboard. */
export function PriceRange({ lo, hi, min, max, step = 100 }: Props) {
  const [a, setA] = useState(min);
  const [b, setB] = useState(max);
  const span = Math.max(hi - lo, 1);
  const left = ((a - lo) / span) * 100;
  const right = ((b - lo) / span) * 100;
  const changed = a > lo || b < hi;

  return (
    <div className="pr">
      <div className="pr-track">
        <div className="pr-fill" style={{ left: `${left}%`, right: `${100 - right}%` }} />
        <input type="range" className="pr-in" min={lo} max={hi} step={step} value={a} aria-label="Lowest price per night"
          onChange={(e) => setA(Math.min(Number(e.target.value), b - step))} />
        <input type="range" className="pr-in" min={lo} max={hi} step={step} value={b} aria-label="Highest price per night"
          onChange={(e) => setB(Math.max(Number(e.target.value), a + step))} />
      </div>
      <div className="pr-ticks" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <span key={i} />)}</div>
      <div className="pr-vals">
        <span className="pr-box">{a <= lo ? 'Min' : inr(a)}</span>
        <span className="mute small">to</span>
        <span className="pr-box">{b >= hi ? `${inr(hi)}+` : inr(b)}</span>
      </div>
      {/* Sent only when narrowed, so an untouched slider doesn't count as a filter. */}
      {changed && <><input type="hidden" name="pmin" value={a} /><input type="hidden" name="pmax" value={b} /></>}
    </div>
  );
}

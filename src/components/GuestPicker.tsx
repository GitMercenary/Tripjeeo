'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { guestSummary, MAX_CHILDREN } from '@/lib/dates';

export const MAX_ADULTS = 30;
const MAX_TOTAL = 30; // the most guests one online booking can hold

type Props = { adultCount: number; childCount: number };

/**
 * Guests field of the search form: a button showing the totals, and a small panel with Adults and Children.
 * Submits `adults`, `children` and `guests` (the total, so older links and pages keep working) through hidden inputs,
 * so the GET form works as before.
 */
export function GuestPicker({ adultCount: a0, childCount: c0 }: Props) {
  const [adults, setAdults] = useState(a0);
  const [children, setChildren] = useState(c0);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const total = adults + children;
  const full = total >= MAX_TOTAL; // the 30-guest limit covers adults and children together

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Opening moves focus into the panel (its first usable button); closing with Done or Escape returns it to the field.
  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  };
  const onBlur = (e: React.FocusEvent) => {
    if (open && !root.current?.contains(e.relatedTarget as Node | null) && e.relatedTarget) setOpen(false);
  };

  const row = (label: string, sub: string, value: number, min: number, max: number, set: (n: number) => void, noun: string, canAdd: boolean) => (
    <div className="gp-row">
      <div className="gp-txt"><strong>{label}</strong><span className="small mute">{sub}</span></div>
      <div className="gp-step">
        <button type="button" className="gp-btn" aria-label={`Remove ${noun}`} disabled={value <= min} onClick={() => set(value - 1)}>−</button>
        <output className="gp-n" aria-label={`${label}: ${value}`}>{value}</output>
        <button type="button" className="gp-btn" aria-label={`Add ${noun}`} disabled={value >= max || !canAdd} onClick={() => set(value + 1)}>+</button>
      </div>
    </div>
  );

  return (
    <div className={`dd gp${open ? ' open' : ''}`} ref={root} onKeyDown={onKeyDown} onBlur={onBlur}>
      <input type="hidden" name="adults" value={adults} />
      <input type="hidden" name="children" value={children} />
      <input type="hidden" name="guests" value={total} />
      <button type="button" id="guests" ref={trigger} className="dd-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={panelId}
        aria-labelledby="guests-l guests" onClick={() => setOpen((o) => !o)}>
        <span>{guestSummary(adults, children)}</span>
        <svg className="dd-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {/* Always in the page so it can fade out; inert (not focusable, not read) while closed. */}
      <div className="gp-panel" id={panelId} ref={panel} role="dialog" aria-label="Choose guests" data-open={open} inert={!open}>
        {row('Adults', 'Ages 18 and above', adults, 1, MAX_ADULTS, setAdults, 'an adult', !full)}
        {row('Children', 'Ages 6 to 17', children, 0, MAX_CHILDREN, setChildren, 'a child', !full)}
        <p className="gp-note">Children must be above 5 years of age.</p>
        {full && <p className="gp-note">An online booking can hold up to {MAX_TOTAL} guests in total.</p>}
        <button type="button" className="btn gp-done" onClick={() => { setOpen(false); trigger.current?.focus(); }}>Done</button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">{guestSummary(adults, children)}</span>
    </div>
  );
}

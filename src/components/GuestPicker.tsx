'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { guestSummary, MAX_CHILDREN } from '@/lib/dates';

export const MAX_ADULTS = 30;
const MAX_TOTAL = 30; // the most guests one online booking can hold

type Props = { adultCount: number; childCount: number };

// One row: a number box you can type in (digits only, kept inside min..max), with minus and plus buttons beside it.
function Counter({ label, sub, value, min, max, set, noun }: { label: string; sub: string; value: number; min: number; max: number; set: (n: number) => void; noun: string }) {
  const [draft, setDraft] = useState<string | null>(null); // what is being typed; null = show the real value
  const type = (raw: string) => {
    const d = raw.replace(/\D/g, '').slice(0, 2);
    if (d === '') { setDraft(''); return; }
    const n = Math.min(Number(d), max);
    setDraft(String(n));
    if (n >= min) set(n);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); setDraft(null); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      setDraft(null);
      set(Math.max(min, Math.min(max, value + (e.key === 'ArrowUp' ? 1 : -1))));
    }
  };
  return (
    <div className="gp-row">
      <div className="gp-txt"><strong>{label}</strong><span className="small mute">{sub}</span></div>
      <div className="gp-step">
        <button type="button" className="gp-btn" aria-label={`Remove ${noun}`} disabled={value <= min} onClick={() => { setDraft(null); set(value - 1); }}>−</button>
        <input className="gp-n" type="text" inputMode="numeric" autoComplete="off" aria-label={`${label}, number of guests`}
          value={draft ?? String(value)} onChange={(e) => type(e.target.value)} onKeyDown={onKey}
          onFocus={(e) => e.currentTarget.select()} onBlur={() => setDraft(null)} />
        <button type="button" className="gp-btn" aria-label={`Add ${noun}`} disabled={value >= max} onClick={() => { setDraft(null); set(value + 1); }}>+</button>
      </div>
    </div>
  );
}

/**
 * Guests field of the search form: a button showing the totals, and a small panel with Adults and Children.
 * Submits `adults`, `children` and `guests` (the total, so older links and pages keep working) through hidden inputs,
 * so the GET form works as before.
 */
export function GuestPicker({ adultCount: a0, childCount: c0 }: Props) {
  const [adults, setAdults] = useState(a0);
  const [children, setChildren] = useState(c0);
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false); // opens upward when there is no room below the field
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

  // Before it shows, check the room: if the panel would run past the bottom of the screen, open it above the field.
  useLayoutEffect(() => {
    if (!open || !trigger.current || !panel.current) return;
    const t = trigger.current.getBoundingClientRect();
    const need = panel.current.offsetHeight + 12;
    const below = window.innerHeight - t.bottom;
    const above = t.top - 57; // under the 57px header
    setUp(below < need && above > below);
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
      <div className="gp-panel" id={panelId} ref={panel} role="dialog" aria-label="Choose guests" data-open={open} data-up={up || undefined} inert={!open}>
        <Counter label="Adults" sub="Ages 18 and above" value={adults} min={1} max={Math.min(MAX_ADULTS, MAX_TOTAL - children)} set={setAdults} noun="an adult" />
        <Counter label="Children" sub="Ages 6 to 17" value={children} min={0} max={Math.min(MAX_CHILDREN, MAX_TOTAL - adults)} set={setChildren} noun="a child" />
        <p className="gp-note">Children must be above 5 years of age.</p>
        {full && <p className="gp-note">An online booking can hold up to {MAX_TOTAL} guests in total.</p>}
        <button type="button" className="btn gp-done" onClick={() => { setOpen(false); trigger.current?.focus(); }}>Done</button>
      </div>
      <span className="sr-only" role="status" aria-live="polite">{guestSummary(adults, children)}</span>
    </div>
  );
}

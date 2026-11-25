'use client';

import { useEffect, useId, useRef, useState } from 'react';

type Option = { value: string; label: string };
type Props = {
  id: string; name: string; options: Option[]; defaultValue: string; ariaLabelledBy?: string; onChange?: (value: string) => void; form?: string;
  /** Set it to drive the value from outside (then onChange must update it); leave it out to let the dropdown keep its own. */
  value?: string;
};

/**
 * Styled dropdown for the search form (the browser's own <select> list can't be styled).
 * Submits through a hidden input, so the GET form works exactly as before.
 */
export function Dropdown({ id, name, options, defaultValue, ariaLabelledBy, onChange, form, value: controlled }: Props) {
  const [own, setValue] = useState(defaultValue);
  const value = controlled ?? own;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const show = () => { setActive(Math.max(0, options.findIndex((o) => o.value === value))); setOpen(true); };
  const pick = (i: number) => {
    const v = options[i].value;
    setValue(v);
    setOpen(false);
    if (v !== value) onChange?.(v);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape' || e.key === 'Tab') setOpen(false);
  };

  return (
    <div className={`dd${open ? ' open' : ''}`} ref={root}>
      <input type="hidden" name={name} value={value} form={form} />
      <button type="button" id={id} className="dd-btn" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        aria-labelledby={ariaLabelledBy ? `${ariaLabelledBy} ${id}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        <span>{current.label}</span>
        <svg className="dd-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <ul className="dd-list" id={listId} role="listbox" ref={list} aria-activedescendant={open ? `${listId}-${active}` : undefined}>
        {options.map((o, i) => (
          <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={o.value === value}
            className={i === active ? 'hl' : ''} onPointerEnter={() => setActive(i)} onClick={() => pick(i)}>
            {o.label}
            {o.value === value && <span className="dd-tick" aria-hidden="true">✓</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

'use client';

type Props = { id: string; name: string; min: string; max: string; defaultValue: string; placeholder?: string };

/** A date box that opens the calendar on any tap or click (not only on the small icon). Same native date input. */
export function DateField({ id, name, min, max, defaultValue, placeholder = 'Select date' }: Props) {
  const open = (e: React.MouseEvent<HTMLInputElement>) => {
    try { e.currentTarget.showPicker?.(); } catch { /* older browsers: the normal date box still works */ }
  };
  return (
    <span className="date">
      <input id={id} type="date" name={name} min={min} max={max} defaultValue={defaultValue} required onClick={open} />
      <span className="date-ph" aria-hidden="true">{placeholder}</span>
    </span>
  );
}

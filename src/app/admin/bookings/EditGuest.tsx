'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ARRIVAL_WINDOWS } from '@/lib/validate';

/** Plain sentences for the codes the edit route / SQL can answer with. */
const ERRORS: Record<string, string> = {
  bad_name: 'Enter the guest\u2019s full name (2 to 80 letters).',
  bad_phone: 'Enter a valid 10-digit Indian mobile number.',
  bad_email: 'This email does not look right.',
  bad_guests: 'Enter at least 1 adult, and whole numbers.',
  too_many_guests: 'That is more guests than the booked rooms can hold.',
  not_editable: 'This booking is no longer active, so it cannot be edited.',
  booking_not_found: 'This booking no longer exists. Reload the page.',
  forbidden: 'Only the owner can edit bookings. Log in again.',
  bad_request: 'Check the details and try again.',
};

type Guest = { fullName: string; phone: string; email: string; adults: number; children: number; arrivalWindow: string | null; notes: string | null };

/** Edit button → small form with the guest's details. Saving also updates the hotel's Google Sheet. */
export function EditGuest({ bookingId, code, guest, maxGuests }: { bookingId: string; code: string; guest: Guest; maxGuests: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ fullName: guest.fullName, phone: guest.phone.replace(/^\+91/, ''), email: guest.email, adults: String(guest.adults),
    children: String(guest.children), arrivalWindow: guest.arrivalWindow ?? '', notes: guest.notes ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const id = (k: string) => `eg-${bookingId}-${k}`;

  if (!open) return <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>Edit</button>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/booking-edit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bookingId, ...f }) });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!body?.ok) return setError(ERRORS[body?.error ?? ''] ?? `Could not save (${res.status}). Try again.`);
      setOpen(false);
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cancel-form edit-guest" onSubmit={submit}>
      <strong>Edit {code}</strong>
      <label className="small" htmlFor={id('n')}>Guest name</label>
      <input id={id('n')} value={f.fullName} onChange={set('fullName')} maxLength={80} required autoComplete="off" />
      <label className="small" htmlFor={id('p')}>Mobile (WhatsApp)</label>
      <input id={id('p')} type="tel" inputMode="numeric" value={f.phone} onChange={set('phone')} required autoComplete="off" />
      <label className="small" htmlFor={id('e')}>Email (optional)</label>
      <input id={id('e')} type="email" value={f.email} onChange={set('email')} maxLength={200} autoComplete="off" />
      <div className="edit-guest-pair">
        <div><label className="small" htmlFor={id('a')}>Adults</label><input id={id('a')} type="number" min="1" max={maxGuests} value={f.adults} onChange={set('adults')} required /></div>
        <div><label className="small" htmlFor={id('c')}>Children</label><input id={id('c')} type="number" min="0" max={maxGuests} value={f.children} onChange={set('children')} /></div>
      </div>
      <p className="small mute" style={{ margin: 0 }}>The booked rooms hold up to {maxGuests} guest{maxGuests === 1 ? '' : 's'}.</p>
      <label className="small" htmlFor={id('w')}>Arrival time</label>
      <select id={id('w')} value={f.arrivalWindow} onChange={set('arrivalWindow')}>
        <option value="">Not told</option>
        {ARRIVAL_WINDOWS.map((w) => <option key={w} value={w}>{w}</option>)}
      </select>
      <label className="small" htmlFor={id('o')}>Note</label>
      <textarea id={id('o')} rows={2} maxLength={500} value={f.notes} onChange={set('notes')} />
      {error && <p className="small cancel-error" role="alert">{error}</p>}
      <div className="row-btns">
        <button className="btn btn-small" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="btn btn-ghost btn-small" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Close</button>
      </div>
    </form>
  );
}

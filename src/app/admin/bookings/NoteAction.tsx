'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ERRORS: Record<string, string> = {
  no_cancel_request: 'The guest has no open cancel request any more. Reload the page.',
  booking_not_found: 'This booking no longer exists. Reload the page.',
  reason_required: 'Write a short note first.',
  forbidden: 'Only the owner can do this. Log in again.',
  login: 'Your login ran out. Log in again.',
};

const TEXT = {
  decline: { button: 'Decline request…', label: 'Why the booking stays (saved with it; tell the guest on WhatsApp)', placeholder: 'e.g. Talked to the guest, they will come', save: 'Keep the booking' },
  clear: { button: 'Mark sorted…', label: 'What you did (saved with the booking)', placeholder: 'e.g. Refunded the extra by bank transfer', save: 'Mark sorted' },
};

/** A button that opens a note field, then POSTs /api/admin/booking-action (decline a cancel request / clear a warning). */
export function NoteAction({ bookingId, action }: { bookingId: string; action: 'decline' | 'clear' }) {
  const router = useRouter();
  const t = TEXT[action];
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>{t.button}</button>;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return setError(ERRORS.reason_required);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/booking-action', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bookingId, action, note: note.trim() }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { setError(ERRORS[j.error ?? ''] ?? 'Could not save. Try again.'); return; }
      setOpen(false);
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="send-refund" onSubmit={save}>
      <label className="small">{t.label}
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t.placeholder} />
      </label>
      <button type="submit" className="btn btn-small" disabled={busy}>{busy ? 'Saving…' : t.save}</button>{' '}
      <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => setOpen(false)}>Back</button>
      {error && <p className="small cancel-error" role="alert">{error}</p>}
    </form>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatPaise } from '@/lib/money';

/** Plain sentences for the codes the cancel route / SQL can answer with. */
const ERRORS: Record<string, string> = {
  already_cancelled: 'This booking is already cancelled.',
  reason_required: 'Write a reason first.',
  invalid_refund_amount: 'A part refund must be more than ₹0 and less than what was paid.',
  booking_not_found: 'This booking no longer exists. Reload the page.',
  forbidden: 'Only the owner can cancel bookings. Log in again.',
  login: 'Your login ran out. Log in again.',
  razorpay_refund_failed: 'The booking is cancelled, but Razorpay did not send the money back. Refund it from the Razorpay dashboard.',
  refund_not_sent: 'The booking is cancelled, but the money was NOT sent back automatically. The refund stays pending: refund the guest from the Razorpay dashboard (or by hand).',
  bad_request:'Check the refund amount and the reason.',
};

/** Cancel button → small form: refund (full / part / none), reason (required), who pays, then confirm. */
export function CancelBooking({ bookingId, code, paidPaise, guestReason }: { bookingId: string; code: string; paidPaise: number; guestReason?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'full' | 'partial' | 'none'>(paidPaise > 0 ? 'full' : 'none');
  const [rupees, setRupees] = useState('');
  const [reason, setReason] = useState('');
  const [hotelPays, setHotelPays] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>Cancel…</button>;

  const amountPaise = kind === 'partial' ? Math.round(Number(rupees) * 100) : kind === 'full' ? paidPaise : 0;
  const partBad = kind === 'partial' && !(Number.isFinite(amountPaise) && amountPaise > 0 && amountPaise < paidPaise);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) return setError(ERRORS.reason_required);
    if (partBad) return setError(ERRORS.invalid_refund_amount);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/refund', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bookingId, kind, reason: reason.trim(), deductFromPayout: hotelPays, ...(kind === 'partial' ? { amountPaise } : {}) }),
      });
      const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!body?.ok) {
        setError(ERRORS[body?.error ?? ''] ?? `Could not cancel (${res.status}). Try again.`);
        if (body?.error === 'razorpay_refund_failed' || body?.error === 'refund_not_sent') router.refresh();
        return;
      }
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="cancel-form" onSubmit={submit}>
      <strong>Cancel {code}</strong>
      {guestReason && <p className="small" style={{ margin: '4px 0' }}>Guest&apos;s reason: <em>{guestReason.replace(/^Guest:\s*/, '')}</em></p>}
      {paidPaise > 0 ? (
        <fieldset>
          <legend className="small">Refund to the guest (paid {formatPaise(paidPaise)})</legend>
          <label><input type="radio" name={`k-${bookingId}`} checked={kind === 'full'} onChange={() => setKind('full')} /> Full {formatPaise(paidPaise)}</label>
          <label><input type="radio" name={`k-${bookingId}`} checked={kind === 'partial'} onChange={() => setKind('partial')} /> Part</label>
          {kind === 'partial' && (
            <label className="small">Amount in ₹
              <input type="number" inputMode="decimal" min="1" step="1" value={rupees} onChange={(e) => setRupees(e.target.value)} required />
            </label>
          )}
          <label><input type="radio" name={`k-${bookingId}`} checked={kind === 'none'} onChange={() => setKind('none')} /> No refund</label>
        </fieldset>
      ) : <p className="small mute">Not paid, so there is nothing to refund.</p>}
      <label className="small">Reason (saved with the booking)
        <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} required placeholder="e.g. Guest's plans changed" />
      </label>
      {kind !== 'none' && paidPaise > 0 && (
        <label className="small"><input type="checkbox" checked={hotelPays} onChange={(e) => setHotelPays(e.target.checked)} /> Take the refund from the hotel&apos;s payout</label>
      )}
      {error && <p className="small cancel-error" role="alert">{error}</p>}
      <div className="row-btns">
        <button className="btn btn-danger btn-small" type="submit" disabled={busy}>{busy ? 'Cancelling…' : 'Confirm cancel'}</button>
        <button className="btn btn-ghost btn-small" type="button" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Back</button>
      </div>
    </form>
  );
}

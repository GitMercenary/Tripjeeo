'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatPaise } from '@/lib/money';

const ERRORS: Record<string, string> = {
  razorpay_off: 'Razorpay is not on yet. Refund from the Razorpay dashboard.',
  refund_being_sent: 'This refund is already being sent. Wait a minute and reload.',
  refund_may_have_gone: 'The last online send got no answer, so Razorpay may still have sent it. Check the Razorpay dashboard, and try again in 30 minutes.',
  refund_already_sent: 'This refund was already sent. Reload the page.',
  refund_not_sendable: 'This refund has no online payment to send back. Refund the guest by hand.',
  refund_not_found: 'This refund no longer exists. Reload the page.',
  razorpay_refund_failed: 'Razorpay did not send the money. Try again later or refund from the Razorpay dashboard.',
  razorpay_check_failed: 'Could not check with Razorpay. Nothing was sent. Try again in a minute.',
  forbidden: 'Only the owner can send refunds. Log in again.',
  login: 'Your login ran out. Log in again.',
};

/** "I refunded it another way" → note → POST /api/admin/refund/manual. Shown for every pending/failed refund. */
export function ManualRefund({ refundId, amountPaise }: { refundId: string; amountPaise: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(true)}>Paid by hand…</button>;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) return setError('Write how it was paid, e.g. "Bank transfer 12 Dec".');
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/refund/manual', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refundId, note: note.trim() }),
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
      <label className="small">You refunded {formatPaise(amountPaise)} another way? How (saved with the refund)
        <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Razorpay dashboard, bank transfer" />
      </label>
      <button type="submit" className="btn btn-small" disabled={busy}>{busy ? 'Saving…' : 'Mark as paid'}</button>{' '}
      <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => setOpen(false)}>Back</button>
      {error && <p className="small cancel-error" role="alert">{error}</p>}
    </form>
  );
}

/** "Send refund now" → confirm → POST /api/admin/refund/send. Only shown when Razorpay is on. */
export function SendRefund({ refundId, amountPaise }: { refundId: string; amountPaise: number }) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/refund/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refundId }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) setError(ERRORS[j.error ?? ''] ?? 'Could not send the refund. Try again.');
      setAsk(false);
      router.refresh();
    } catch {
      setError('No connection. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="send-refund">
      {!ask ? (
        <button type="button" className="btn btn-small" onClick={() => setAsk(true)}>Send refund now</button>
      ) : (
        <span>
          Send {formatPaise(amountPaise)} to the guest?{' '}
          <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Yes, send'}</button>{' '}
          <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={() => setAsk(false)}>No</button>
        </span>
      )}
      {error && <p className="small cancel-error" role="alert">{error}</p>}
    </div>
  );
}

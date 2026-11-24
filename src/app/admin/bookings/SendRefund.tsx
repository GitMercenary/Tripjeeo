'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatPaise } from '@/lib/money';

const ERRORS: Record<string, string> = {
  razorpay_off: 'Razorpay is not on yet. Refund from the Razorpay dashboard.',
  refund_being_sent: 'This refund is already being sent. Wait a minute and reload.',
  refund_already_sent: 'This refund was already sent. Reload the page.',
  refund_not_sendable: 'This refund has no online payment to send back. Refund the guest by hand.',
  refund_not_found: 'This refund no longer exists. Reload the page.',
  razorpay_refund_failed: 'Razorpay did not send the money. Try again later or refund from the Razorpay dashboard.',
  razorpay_check_failed: 'Could not check with Razorpay. Nothing was sent. Try again in a minute.',
  forbidden: 'Only the owner can send refunds. Log in again.',
  login: 'Your login ran out. Log in again.',
};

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

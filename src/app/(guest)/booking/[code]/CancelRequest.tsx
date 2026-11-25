'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { postJson } from '@/lib/postJson';

const MESSAGES: Record<string, string> = {
  bad_reason: 'Please tell us why you want to cancel.',
  too_long: 'Please keep the reason to 300 letters or fewer.',
  already_requested: 'We already have your cancellation request.',
  too_many_attempts: 'Too many tries from this device. Please wait a few minutes and try again.',
  cannot_cancel: 'This booking can no longer be cancelled online. Please message us.',
  not_found: 'We could not find this booking. Open the full link we sent you on WhatsApp or email.',
  bad_request: 'We could not find this booking. Open the full link we sent you on WhatsApp or email.',
};

// "Need to cancel?" on the booking page: the guest asks, the owner decides the refund.
export function CancelRequest({ code, token, whatsapp }: { code: string; token: string; whatsapp: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) { setProblem(MESSAGES.bad_reason); return; }
    setBusy(true); setProblem(null);
    try {
      await postJson('/api/booking/cancel', { code, token, reason });
      router.refresh();
    } catch (err) {
      const m = err instanceof Error ? err.message : '';
      setProblem(MESSAGES[m] ?? (m === 'offline' ?'You seem to be offline. Check your connection and try again.' : 'Something went wrong on our side. Please try again.'));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <p className="mute small" style={{ marginTop: 16 }}>
        Need to cancel?{' '}
        <button type="button" className="linkish" onClick={() => setOpen(true)}>Request a cancellation</button>
        {whatsapp && <> or <a href={whatsapp}>message us on WhatsApp</a></>}. Refunds follow the{' '}
        <Link href="/cancellation-policy">cancellation policy</Link> and are handled by our team, not the resort.
      </p>
    );
  }
  return (
    <form className="card" style={{ marginTop: 16 }} onSubmit={send} noValidate>
      <h2 style={{ marginTop: 0 }}>Request a cancellation</h2>
      <p className="small mute">Our team checks the refund under the <Link href="/cancellation-policy">cancellation policy</Link> and replies on WhatsApp. Your booking stays as it is until then.</p>
      <label htmlFor="cancel-reason">Why do you want to cancel?</label>
      <textarea id="cancel-reason" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} aria-invalid={!!problem} />
      {problem && <div className="err" role="alert">{problem}</div>}
      <div className="row-btns" style={{ marginTop: 10 }}>
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Send request'}</button>
        <button className="btn btn-ghost" type="button" onClick={() => { setOpen(false); setProblem(null); }}>Keep my booking</button>
      </div>
    </form>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson } from '@/lib/postJson';
import { loadRazorpay } from '@/lib/razorpayClient';
import { checkoutErrorMessage } from '@/lib/validate';
import { DemoPay } from '../../checkout/DemoPay';

type Reply = { mode: 'stub' | 'razorpay'; amountPaise: number; orderId?: string; keyId?: string };

const MESSAGES: Record<string, string> = {
  hold_expired: 'The 10-minute hold has run out, so this booking can no longer be paid. Please book again.',
  try_again: 'Your payment is still being set up. Press the button once more.',
};

/** "Complete payment" on an unpaid booking whose rooms are still held. */
export function PayNow({ code, token, amountLabel, guestName }: { code: string; token: string; amountLabel: string; guestName: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setProblem(null);
    try {
      const r = await postJson<Reply>('/api/checkout/resume', { code, token });
      if (r.mode === 'stub') { setDemo(true); setBusy(false); return; }
      const Razorpay = await loadRazorpay();
      const rz = new Razorpay({
        key: r.keyId, order_id: r.orderId, amount: r.amountPaise, currency: 'INR', name: 'Booking ' + code,
        prefill: { name: guestName ?? '' },
        // The webhook confirms the booking; this only refreshes the page.
        handler: () => router.refresh(),
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on('payment.failed', () => setProblem('The payment did not go through. You can try again; nothing was charged.'));
      rz.open();
    } catch (err) {
      const m = err instanceof Error ? err.message : '';
      setProblem(MESSAGES[m] ?? checkoutErrorMessage(m));
      if (m === 'hold_expired' || m === 'already_paid') router.refresh();
      setBusy(false);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <button className="btn" type="button" onClick={pay} disabled={busy}>{busy ? 'Please wait…' : `Complete payment (${amountLabel})`}</button>
      {problem && <div className="alert alert-no" role="alert" style={{ marginTop: 10 }}>{problem}</div>}
      {demo && (
        <DemoPay code={code} token={token} amountLabel={amountLabel}
          onPaid={() => { setDemo(false); router.refresh(); }}
          onFailed={() => { setDemo(false); setProblem('Payment cancelled. Nothing was charged. Your rooms are still held for now, so you can pay again.'); }}
          onClose={() => setDemo(false)} />
      )}
    </div>
  );
}

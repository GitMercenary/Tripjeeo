'use client';

import { useEffect, useState } from 'react';

type Props = {
  code: string;
  token: string;
  amountLabel: string;
  onPaid: () => void;
  onFailed: () => void;
  onClose: () => void;
};

const METHODS = [
  { id: 'upi', label: 'UPI', hint: 'Pay with any UPI app' },
  { id: 'card', label: 'Card', hint: 'Credit or debit card' },
  { id: 'net', label: 'Netbanking', hint: 'All major banks' },
];

function Icon({ id }: { id: string }) {
  const c = { width: 34, height: 34, viewBox: '0 0 34 34', 'aria-hidden': true, className: 'dp-ic' } as const;
  if (id === 'upi') {
    return (
      <svg {...c}>
        <rect width="34" height="34" rx="8" fill="#fff" stroke="#d9ddd6" />
        <path d="M9 9h4l-2.2 11.2c-.2 1 .4 1.8 1.4 1.8h3.2c1 0 1.8-.7 2-1.6L20 9h4l-2.1 11.4c-.4 2.6-2.2 4.1-4.9 4.1h-4.2c-3.2 0-5-2-4.4-4.9L9 9z" fill="#3d3d8f" />
        <path d="M20 12l5 5-5 5z" fill="#e8742a" />
        <path d="M23 12l5 5-5 5z" fill="#2e9b55" opacity=".9" />
      </svg>
    );
  }
  if (id === 'card') {
    return (
      <svg {...c}>
        <rect width="34" height="34" rx="8" fill="#eef3ee" />
        <rect x="6" y="10" width="22" height="15" rx="2.5" fill="#1a4d2e" />
        <rect x="6" y="13.5" width="22" height="3.5" fill="#0d2a19" />
        <rect x="9" y="20.5" width="7" height="2" rx="1" fill="#fff" opacity=".85" />
        <rect x="21" y="20" width="4.5" height="3" rx=".8" fill="#e0b64a" />
      </svg>
    );
  }
  return (
    <svg {...c}>
      <rect width="34" height="34" rx="8" fill="#eef3ee" />
      <path d="M17 7l10 5v2H7v-2l10-5z" fill="#1a4d2e" />
      <rect x="9.5" y="15.5" width="2.6" height="8" fill="#1a4d2e" />
      <rect x="15.7" y="15.5" width="2.6" height="8" fill="#1a4d2e" />
      <rect x="21.9" y="15.5" width="2.6" height="8" fill="#1a4d2e" />
      <rect x="7" y="25" width="20" height="2.4" rx="1" fill="#1a4d2e" />
    </svg>
  );
}

// Demo payment window. Looks like the real checkout, moves no money. "Pay" calls the same confirm step the
// real Razorpay webhook uses; "Cancel" shows what a guest sees when they stop the payment.
export function DemoPay({ code, token, amountLabel, onPaid, onFailed, onClose }: Props) {
  const [method, setMethod] = useState('upi');
  const [state, setState] = useState<'idle' | 'working' | 'error'>('idle');
  const [error, setError] = useState('');

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && state !== 'working' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose, state]);

  async function pay() {
    setState('working');
    try {
      await new Promise((r) => setTimeout(r, 1100)); // so the "processing" step is visible in a demo
      const res = await fetch('/api/checkout/stub-pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, token }),
      });
      if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? 'failed');
      onPaid();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'failed');
      setState('error');
    }
  }

  async function fail() {
    setState('working');
    await new Promise((r) => setTimeout(r, 700));
    onFailed();
  }

  const working = state === 'working';
  return (
    <div className="dp-back" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !working && onClose()}>
      <div className="dp" role="dialog" aria-modal="true" aria-labelledby="dp-title">
        <div className="dp-head">
          <div>
            <div id="dp-title" className="dp-title">Secure payment</div>
            <div className="dp-sub">Booking {code}</div>
          </div>
          <span className="dp-demo">Demo mode</span>
        </div>

        <div className="dp-amount"><span>Amount to pay</span><strong>{amountLabel}</strong></div>

        <div className="dp-methods" role="radiogroup" aria-label="Payment method">
          {METHODS.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={method === m.id} className={method === m.id ? 'on' : ''}
              disabled={working} onClick={() => setMethod(m.id)}>
              <Icon id={m.id} />
              <span className="dp-lbl"><strong>{m.label}</strong><span>{m.hint}</span></span>
            </button>
          ))}
        </div>

        {state === 'error' && <div className="alert alert-no" role="alert">Something went wrong ({error}). Please try again.</div>}

        <button className="btn btn-block" type="button" onClick={pay} disabled={working}>
          {working ? 'Processing…' : `Pay ${amountLabel}`}
        </button>
        <button className="btn btn-ghost btn-block" type="button" onClick={fail} disabled={working}>Cancel payment</button>
        <p className="dp-note">No money moves in demo mode. The real Razorpay window replaces this once the keys are added.</p>
      </div>
    </div>
  );
}

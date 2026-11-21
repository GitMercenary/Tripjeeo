'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ARRIVAL_WINDOWS, checkoutErrorMessage, validateGuest, type GuestInput } from '@/lib/validate';
import type { PaymentsMode } from '@/lib/payments';
import { DemoPay } from './DemoPay';

type Props = {
  hotelId: string;
  roomTypeId: string;
  rooms: number;
  checkIn: string;
  checkOut: string;
  guests: number;
  totalLabel: string;
  mode: Exclude<PaymentsMode, 'off'>;
  disabled?: boolean;
};

type CheckoutReply = {
  code: string;
  token: string;
  mode: 'razorpay' | 'stub';
  orderId?: string;
  keyId?: string;
  amountPaise?: number;
  error?: string;
};

type RazorpayCtor = new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: () => void) => void };

// Razorpay's script is loaded only here, only when the guest presses Pay.
function loadRazorpay(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('razorpay')));
    s.onerror = () => reject(new Error('razorpay'));
    document.head.appendChild(s);
  });
}

export function CheckoutForm(p: Props) {
  const router = useRouter();
  const [f, setF] = useState<GuestInput>({ fullName: '', phone: '', email: '', arrivalWindow: '', notes: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof GuestInput, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Demo mode: the booking is created once; a failed payment can be retried on the same booking.
  const [pending, setPending] = useState<CheckoutReply | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const set = (k: keyof GuestInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setProblem(null);
    const v = validateGuest(f);
    const noTime = f.arrivalWindow ? {} : { arrivalWindow: 'Choose when you will arrive.' };
    if (!v.ok || !f.arrivalWindow) {
      setErrors({ ...(v.ok ? {} : v.errors), ...noTime });
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      if (pending) {
        setPayOpen(true);
        setBusy(false);
        return;
      }
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hotelId: p.hotelId,
          checkIn: p.checkIn,
          checkOut: p.checkOut,
          items: [{ room_type_id: p.roomTypeId, rooms: p.rooms }],
          guest: { full_name: v.value.full_name, phone: v.value.phone, email: v.value.email ?? undefined },
          adults: p.guests,
          arrivalWindow: v.value.arrivalWindow ?? undefined,
          notes: v.value.notes ?? undefined,
        }),
      });
      const r = (await res.json()) as CheckoutReply;
      if (!res.ok) throw new Error(r.error ?? 'failed');
      const bookingUrl = `/booking/${encodeURIComponent(r.code)}?t=${r.token}`;

      if (r.mode === 'stub') {
        setPending(r);
        setPayOpen(true);
        setBusy(false);
        return;
      }

      const Razorpay = await loadRazorpay();
      const rz = new Razorpay({
        key: r.keyId,
        order_id: r.orderId,
        amount: r.amountPaise,
        currency: 'INR',
        name: 'Booking ' + r.code,
        prefill: { name: v.value.full_name, contact: v.value.phone, email: v.value.email ?? '' },
        // The browser only moves the guest along. The booking is confirmed by the webhook, never here.
        handler: () => router.push(bookingUrl),
        modal: { ondismiss: () => setBusy(false) },
      });
      rz.on('payment.failed', () => setProblem('The payment did not go through. You can try again; nothing was charged.'));
      rz.open();
    } catch (err) {
      setProblem(checkoutErrorMessage(err instanceof Error ? err.message : undefined));
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <label htmlFor="fullName">Full name</label>
      <input id="fullName" autoComplete="name" value={f.fullName} onChange={set('fullName')} aria-invalid={!!errors.fullName} />
      {errors.fullName && <div className="err">{errors.fullName}</div>}

      <label htmlFor="phone">Mobile (WhatsApp)</label>
      <input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="98xxxxxxxx" value={f.phone} onChange={set('phone')} aria-invalid={!!errors.phone} />
      {errors.phone && <div className="err">{errors.phone}</div>}

      <label htmlFor="email">Email <span className="mute">(optional, for the invoice)</span></label>
      <input id="email" type="email" inputMode="email" autoComplete="email" value={f.email} onChange={set('email')} aria-invalid={!!errors.email} />
      {errors.email && <div className="err">{errors.email}</div>}

      <label htmlFor="arrival">When will you arrive?</label>
      <select id="arrival" value={f.arrivalWindow} onChange={set('arrivalWindow')} aria-invalid={!!errors.arrivalWindow}>
        <option value="" disabled>Choose a time</option>
        {ARRIVAL_WINDOWS.map((w) => <option key={w} value={w}>{w}</option>)}
      </select>
      {errors.arrivalWindow && <div className="err">{errors.arrivalWindow}</div>}

      <label htmlFor="notes">Anything the resort should know? <span className="mute">(optional)</span></label>
      <textarea id="notes" rows={2} maxLength={500} value={f.notes} onChange={set('notes')} />
      {errors.notes && <div className="err">{errors.notes}</div>}

      {problem && <div className="alert alert-no" role="alert">{problem}</div>}

      <p className="mute small">By paying you agree to the cancellation policy. No account needed. Your booking link comes on WhatsApp.</p>
      <button className="btn btn-block" type="submit" disabled={busy || p.disabled}>
        {busy ? 'Please wait…' : pending ? `Try payment again (${p.totalLabel})` : `Pay ${p.totalLabel}`}
      </button>
      <p className="mute small" style={{ textAlign: 'center', marginBottom: 0 }}>
        {p.mode === 'stub' ? 'Demo mode: a practice payment window opens. No money moves.' : 'UPI · Cards · Netbanking, by Razorpay'}
      </p>
      {payOpen && pending && (
        <DemoPay code={pending.code} token={pending.token} amountLabel={p.totalLabel}
          onPaid={() => router.push(`/booking/${encodeURIComponent(pending.code)}?t=${pending.token}`)}
          onFailed={() => { setPayOpen(false); setProblem('Payment cancelled. Nothing was charged. Your rooms are held for a few minutes, so you can pay again.'); }}
          onClose={() => setPayOpen(false)} />
      )}
    </form>
  );
}

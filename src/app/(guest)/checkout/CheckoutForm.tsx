'use client';
import { postJson } from '@/lib/postJson';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ARRIVAL_WINDOWS, checkoutErrorMessage, validateGuest, type GuestInput } from '@/lib/validate';
import type { PaymentsMode } from '@/lib/payments';
import { loadRazorpay } from '@/lib/razorpayClient';
import { DemoPay } from './DemoPay';

type Props = {
  hotelId: string;
  items: { room_type_id: string; rooms: number }[];
  checkIn: string;
  checkOut: string;
  adults: number;
  childCount: number;
  totalLabel: string;
  /** e.g. '1 pm', the resort's check-in time. */
  checkInLabel: string;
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

// What the guest typed (and their unpaid booking) survive a refresh or a trip back: kept in this tab only.
type Draft = { f: GuestInput; pending: CheckoutReply | null; at: number };
const HOLD_MS = 10 * 60e3;
const readDraft = (key: string): Draft | null => {
  try { const d = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft | null; return d && Date.now() - d.at < HOLD_MS ? d : null; } catch { return null; }
};
// A random id for this browser tab. A retry of the same checkout gets the booking back only with it, so nobody
// else can get this guest's booking link by sending the same details.
const checkoutKey = () => {
  try {
    let k = sessionStorage.getItem('checkout-key');
    if (!k) { k = crypto.randomUUID(); sessionStorage.setItem('checkout-key', k); }
    return k;
  } catch { return undefined; }
};
const saveDraft = (key: string, d: Draft) => { try { sessionStorage.setItem(key, JSON.stringify(d)); } catch { /* private mode: fine */ } };
// After paying, the same stay remembers its booking, so Back + Pay does not quietly book (and charge) a second time.
type Paid = { code: string; url: string };
const readPaid = (key: string): Paid | null => {
  try { return JSON.parse(sessionStorage.getItem(key + ':paid') ?? 'null') as Paid | null; } catch { return null; }
};
const markPaid = (key: string, paid: Paid) => {
  try { sessionStorage.removeItem(key); sessionStorage.setItem(key + ':paid', JSON.stringify(paid)); } catch { /* fine */ }
};

export function CheckoutForm(p: Props) {
  const router = useRouter();
  const [f, setF] = useState<GuestInput>({ fullName: '', phone: '', email: '', arrivalWindow: '', notes: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof GuestInput, string>>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Demo mode: the booking is created once; a failed payment can be retried on the same booking.
  const [pending, setPending] = useState<CheckoutReply | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const draftKey = `checkout:${p.hotelId}:${p.items.map((i) => `${i.room_type_id}x${i.rooms}`).join(',')}:${p.checkIn}:${p.checkOut}:${p.adults}:${p.childCount}`;
  const [restored, setRestored] = useState(false);
  const [paid, setPaid] = useState<Paid | null>(null);
  const [again, setAgain] = useState(false);

  // Bring back the draft after a refresh (read after the first render so server and browser HTML match).
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setPaid(readPaid(draftKey));
      const d = readDraft(draftKey);
      if (d) {
        setF(d.f);
        if (d.pending) setPending(d.pending);
      }
      setRestored(true);
    });
    return () => cancelAnimationFrame(id);
  }, [draftKey]);
  useEffect(() => {
    if (restored) saveDraft(draftKey, { f, pending, at: pending ? readDraft(draftKey)?.at ?? Date.now() : Date.now() });
  }, [draftKey, f, pending, restored]);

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
    if (paid && !again) {
      setProblem('You already paid for this stay. Open your booking at the top, or tick the box there to book these rooms a second time.');
      return;
    }
    setBusy(true);
    try {
      if (pending) {
        setPayOpen(true);
        setBusy(false);
        return;
      }
      const r = await postJson<CheckoutReply>('/api/checkout', {
        hotelId: p.hotelId,
        checkIn: p.checkIn,
        checkOut: p.checkOut,
        items: p.items,
        guest: { full_name: v.value.full_name, phone: v.value.phone, email: v.value.email ?? undefined },
        adults: p.adults,
        children: p.childCount,
        arrivalWindow: v.value.arrivalWindow ?? undefined,
        notes: v.value.notes ?? undefined,
        checkoutKey: checkoutKey(),
      });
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
        handler: () => { markPaid(draftKey, { code: r.code, url: bookingUrl }); router.push(bookingUrl); },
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
      {paid && (
        <div className="alert" role="status" style={{ marginTop: 0 }}>
          You already booked this stay: <strong>{paid.code}</strong>. <a href={paid.url}>Open your booking</a>
          <label className="check-again">
            <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} />
            I want to book these rooms a second time
          </label>
        </div>
      )}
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
      <p className="small mute" style={{ marginTop: 4 }}>Check-in is from {p.checkInLabel}. Arriving earlier? We will ask the resort to keep your bags or have the room ready if they can.</p>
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
          onPaid={() => {
            const url = `/booking/${encodeURIComponent(pending.code)}?t=${pending.token}`;
            markPaid(draftKey, { code: pending.code, url });
            router.push(url);
          }}
          onFailed={() => { setPayOpen(false); setProblem('Payment cancelled. Nothing was charged. Your rooms are held for a few minutes, so you can pay again.'); }}
          onClose={() => setPayOpen(false)} />
      )}
    </form>
  );
}

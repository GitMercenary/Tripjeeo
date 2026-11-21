'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Props = { kind: 'car' | 'bike'; code: string; token: string };

const MESSAGES: Record<string, string> = {
  already_requested: 'You have already sent this request. Our team will contact you.',
  bad_details: 'Please check the details and try again.',
  not_confirmed: 'This booking is not confirmed yet.',
};

export function RequestForm({ kind, code, token }: Props) {
  const router = useRouter();
  const [seats, setSeats] = useState('5');
  const [from, setFrom] = useState('');
  const [when, setWhen] = useState('');
  const [bikes, setBikes] = useState('1');
  const [days, setDays] = useState('1');
  const [pickup, setPickup] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (kind === 'car' && !from.trim()) return setError('Please tell us where we should pick you up from.');
    setBusy(true);
    try {
      const res = await fetch('/api/booking/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, token, kind, seats, from, when, bikes, days, pickup }),
      });
      const r = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(r.error ?? 'failed');
      router.push(`/booking/${encodeURIComponent(code)}?t=${token}&sent=${kind}`);
    } catch (err) {
      setError(MESSAGES[err instanceof Error ? err.message : ''] ?? 'Could not send the request. Please try again.');
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      {kind === 'car' ? (
        <>
          <label htmlFor="seats">Car size</label>
          <select id="seats" value={seats} onChange={(e) => setSeats(e.target.value)}>
            <option value="5">5 seats</option>
            <option value="7">7 seats</option>
          </select>
          <label htmlFor="from">Pickup place</label>
          <input id="from" placeholder="For example Hubli station" maxLength={80} value={from} onChange={(e) => setFrom(e.target.value)} />
          <label htmlFor="when">Pickup date and time <span className="mute">(optional)</span></label>
          <input id="when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
        </>
      ) : (
        <>
          <label htmlFor="bikes">Number of bikes</label>
          <select id="bikes" value={bikes} onChange={(e) => setBikes(e.target.value)}>
            {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
          <label htmlFor="days">Number of days</label>
          <select id="days" value={days} onChange={(e) => setDays(e.target.value)}>
            {Array.from({ length: 14 }, (_, i) => <option key={i} value={i + 1}>{i + 1} {i ? 'days' : 'day'}</option>)}
          </select>
          <label htmlFor="pickup">Pickup time <span className="mute">(optional)</span></label>
          <input id="pickup" placeholder="For example 9 am on arrival day" maxLength={60} value={pickup} onChange={(e) => setPickup(e.target.value)} />
        </>
      )}
      {error && <div className="alert alert-no" role="alert">{error}</div>}
      <p className="mute small">This is a request, not a booking. There is nothing to pay now. Our team will contact you on WhatsApp with the price.</p>
      <button className="btn btn-block" type="submit" disabled={busy}>{busy ? 'Sending…' : `Send ${kind} request`}</button>
    </form>
  );
}

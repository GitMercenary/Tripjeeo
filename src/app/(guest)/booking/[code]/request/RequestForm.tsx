'use client';
import { postJson } from '@/lib/postJson';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatDay, pickupProblem, pickupWindow } from '@/lib/dates';

type Props = { kind: 'car' | 'bike'; code: string; token: string; checkIn: string; checkOut: string; maxDays: number };

const MESSAGES: Record<string, string> = {
  already_requested: 'You have already sent this request. Our team will contact you.',
  too_many_attempts: 'Too many tries from this device. Please wait a few minutes and try again.',
  bad_seats: 'Please choose a 5 or 7 seater car.',
  bad_from: 'Please tell us where we should pick you up from.',
  bad_bikes: 'Please choose between 1 and 10 bikes.',
  bad_days: 'Please choose a number of days within your stay.',
  too_long: 'That text is too long. Please keep the pickup place to 80 characters and the pickup time to 60.',
  not_confirmed: 'This booking is not confirmed yet.',
  cancel_requested: 'You’ve asked to cancel this booking, so new requests are closed.',
  not_found: 'We could not find this booking. Open the full link we sent you on WhatsApp or email.',
  bad_request: 'We could not find this booking. Open the full link we sent you on WhatsApp or email.',
  offline: 'You seem to be offline. Check your connection and try again.',
  bad_time: 'Please pick a pickup time between the day before your check-in and your check-out day.',
};

export function RequestForm({ kind, code, token, checkIn, checkOut, maxDays }: Props) {
  const router = useRouter();
  const pickup_ = pickupWindow(checkIn, checkOut);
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
    if (kind === 'car' && !from.trim()) return setError(MESSAGES.bad_from);
    if (kind === 'car' && pickupProblem(when, checkIn, checkOut)) return setError(MESSAGES.bad_time);
    setBusy(true);
    try {
      await postJson('/api/booking/request', { code, token, kind, seats, from, when, bikes, days, pickup });
      router.push(`/booking/${encodeURIComponent(code)}?t=${token}&sent=${kind}`);
    } catch (err) {
      setError(MESSAGES[err instanceof Error ? err.message : ''] ?? 'Could not send the request. Please try again.');
      setBusy(false);
    }
  }

  return (
    <form className="card" style={{ maxWidth: 620 }} onSubmit={submit} noValidate>
      {kind === 'car' ? (
        <>
          <label htmlFor="seats">Car size</label>
          <select id="seats" value={seats} onChange={(e) => setSeats(e.target.value)}>
            <option value="5">5 seats</option>
            <option value="7">7 seats</option>
          </select>
          <label htmlFor="from">Pickup place</label>
          <input id="from" placeholder="For example Hubli station" maxLength={80} value={from} onChange={(e) => setFrom(e.target.value)} aria-describedby="from-count" />
          <p id="from-count" className="small mute" style={{ textAlign: 'right', marginTop: 2 }}>{from.length}/80</p>
          <label htmlFor="when">Pickup date and time <span className="mute">(optional)</span></label>
          <input id="when" type="datetime-local" value={when} min={pickup_.min} max={pickup_.max} onChange={(e) => setWhen(e.target.value)} />
          <p className="small mute">Between {formatDay(pickup_.min.slice(0, 10))} and {formatDay(checkOut)}.</p>
        </>
      ) : (
        <>
          <label htmlFor="bikes">Number of bikes</label>
          <select id="bikes" value={bikes} onChange={(e) => setBikes(e.target.value)}>
            {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
          </select>
          <label htmlFor="days">Number of days</label>
          <select id="days" value={days} onChange={(e) => setDays(e.target.value)}>
            {Array.from({ length: Math.max(1, maxDays) },(_, i) => <option key={i} value={i + 1}>{i + 1} {i ? 'days' : 'day'}</option>)}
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

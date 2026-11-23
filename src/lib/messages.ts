// The wording of every message, in one place. Same text is used for the demo inbox and (later) the real WhatsApp
// templates + email, so what the client sees in the demo is what guests will get.
import type { WhatsAppTemplate } from '@/lib/whatsapp';
import { formatPaise } from '@/lib/money';
import { formatDay, formatDayYear } from '@/lib/dates';

const ATTENTION: Record<string, string> = {
  amount_mismatch: 'the amount paid does not match the booking',
  paid_no_room: 'the guest paid but the rooms were no longer free',
  paid_after_cancel: 'the guest paid after the booking was cancelled',
  duplicate_payment: 'the guest paid twice for the same booking, refund the extra payment',
};

// "2026-12-10T09:00" (from the date-time field) → "Thu 10 Dec, 9:00 am". Anything else is shown as typed.
export function niceWhen(v: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return v;
  const h = Number(m[2]);
  return `${formatDay(m[1])}, ${h % 12 || 12}:${m[3]} ${h < 12 ? 'am' : 'pm'}`;
}

export function waText(m: WhatsAppTemplate): string {
  switch (m.name) {
    case 'booking_confirmed_guest':
      return `Hi ${m.params.guestName}, your stay at ${m.params.hotel} is confirmed ✅\n\nDates: ${m.params.dates}\nBooking: ${m.params.code}\n\nYour booking and receipt:\n${m.params.link}`;
    case 'booking_new_reception':
      return `New booking at ${m.params.hotel}\n${m.params.rooms}\n${m.params.dates}\nBooking ${m.params.code}`;
    case 'booking_new_owner':
      return `New booking ${m.params.code} at ${m.params.hotel}.\nAmount paid: ${m.params.amount}`;
    case 'needs_attention_owner':
      return `Needs you: booking ${m.params.code}, ${ATTENTION[m.params.what] ?? m.params.what}.`;
    case 'car_request_owner':
      return `Car request on booking ${m.params.code}: ${m.params.seats}-seater, pickup from ${m.params.from}${m.params.when ? `, ${niceWhen(m.params.when)}` : ''}.`;
    case 'cancel_request_owner':
      return `Cancel request on booking ${m.params.code}. Guest's reason: ${m.params.reason}\nDecide the refund in admin.`;
    case 'bike_request_owner':
      return `Bike request on booking ${m.params.code}: ${m.params.bikes} ${m.params.bikes === '1' ? 'bike' : 'bikes'} for ${m.params.days} ${m.params.days === '1' ? 'day' : 'days'}${m.params.pickup ? `, pickup ${m.params.pickup}` : ''}.`;
  }
}

export type ReceiptData = {
  code: string;
  hotel: string;
  area: string | null;
  guestName: string;
  checkIn: string;
  checkOut: string;
  rooms: { name: string; rooms: number }[];
  paidPaise: number;
  link: string;
  receiptLink: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function emailReceipt(d: ReceiptData): { subject: string; text: string; html: string } {
  const rooms = d.rooms.map((r) => `${r.rooms} × ${r.name}`);
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 0;color:#667064">${esc(k)}</td><td style="padding:6px 0;text-align:right"><strong>${esc(v)}</strong></td></tr>`;
  const subject = `Booking confirmed · ${d.code} · ${d.hotel}`;
  const text = [
    `Hi ${d.guestName},`, '', `Your stay at ${d.hotel} is confirmed.`, '',
    `Booking: ${d.code}`, `Check in: ${formatDayYear(d.checkIn)}`, `Check out: ${formatDayYear(d.checkOut)}`,
    ...rooms.map((r) => `Room: ${r}`), `Paid: ${formatPaise(d.paidPaise)}`, '',
    `Your booking: ${d.link}`, `Receipt: ${d.receiptLink}`,
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f3f5f1;font-family:Arial,Helvetica,sans-serif;color:#1d241c">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
<div style="background:#fff;border-radius:12px;padding:28px">
<div style="width:44px;height:44px;border-radius:50%;background:#2e9b55;color:#fff;font-size:24px;line-height:44px;text-align:center">✓</div>
<h1 style="font-size:22px;margin:16px 0 4px">Your stay is confirmed</h1>
<p style="margin:0 0 18px;color:#667064">Hi ${esc(d.guestName)}, we’ve got your payment. See you soon at ${esc(d.hotel)}${d.area ? `, ${esc(d.area)}` : ''}.</p>
<table style="width:100%;border-collapse:collapse;border-top:1px solid #e3e8df;border-bottom:1px solid #e3e8df">
${row('Booking', d.code)}${row('Check in', formatDayYear(d.checkIn))}${row('Check out', formatDayYear(d.checkOut))}${rooms.map((r) => row('Room', r)).join('')}${row('Paid', formatPaise(d.paidPaise))}
</table>
<p style="margin:22px 0 8px"><a href="${esc(d.link)}" style="background:#1a4d2e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">View your booking</a></p>
<p style="margin:0"><a href="${esc(d.receiptLink)}" style="color:#1a4d2e">Open receipt</a></p>
</div>
<p style="font-size:12px;color:#667064;text-align:center">Demo email. Real emails will look like this one.</p>
</div></body></html>`;
  return { subject, text, html };
}

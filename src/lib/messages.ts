// The wording of every message, in one place. Same text is used for the demo inbox and (later) the real WhatsApp
// templates + email, so what the client sees in the demo is what guests will get.
import type { WhatsAppTemplate } from '@/lib/whatsapp';
import { formatPaise } from '@/lib/money';
import { formatDayYear } from '@/lib/dates';
import { attentionText, niceWhen } from '@/lib/waValues';

export { niceWhen };

export function waText(m: WhatsAppTemplate): string {
  switch (m.name) {
    case 'booking_confirmed_guest':
      return `Hi ${m.params.guestName}, your stay at ${m.params.hotel} is confirmed ✅\n\nDates: ${m.params.dates}\nBooking: ${m.params.code}\nPaid: ${m.params.amount}\nLocation: ${m.params.location || 'the resort will share it before your stay'}\n\nYour booking and receipt:\n${m.params.link}`;
    case 'booking_new_reception':
      return `New booking at ${m.params.hotel}\n${m.params.rooms}\n${m.params.dates}\nBooking ${m.params.code}`;
    case 'booking_new_owner':
      return `New booking ${m.params.code} at ${m.params.hotel}.\n${m.params.dates}\nAmount paid: ${m.params.amount}`;
    case 'needs_attention_owner':
      return `Needs you: booking ${m.params.code}, ${attentionText(m.params.what)}.`;
    case 'car_request_owner':
      return `Car request on booking ${m.params.code}: ${m.params.seats}-seater, pickup from ${m.params.from}${m.params.when ? `, ${niceWhen(m.params.when)}` : ''}.`;
    case 'cancel_request_owner':
      return `Cancel request on booking ${m.params.code}. Guest's reason: ${m.params.reason}\nDecide the refund in admin.`;
    case 'cancel_received_guest':
      return `Hi ${m.params.guestName}, we got your request to cancel booking ${m.params.code} at ${m.params.hotel}. Our team will message you about the refund soon. Your booking stays as it is until then.\n\n${m.params.link}`;
    case 'booking_cancelled_guest':
      return `Hi ${m.params.guestName}, booking ${m.params.code} at ${m.params.hotel} is cancelled. Refund: ${m.params.refund}.\n\n${m.params.link}`;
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
  /** The resort's Google Maps link, when there is one. */
  mapUrl?: string | null;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Short plain email (cancel request received, booking cancelled). */
export function emailNote(d: { guestName: string; title: string; lines: string[]; link: string }): { subject: string; text: string; html: string } {
  const text = [`Hi ${d.guestName},`, '', ...d.lines, '', `Your booking: ${d.link}`].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#f3f5f1;font-family:Arial,Helvetica,sans-serif;color:#1d241c">
<div style="max-width:520px;margin:0 auto;padding:24px 16px"><div style="background:#fff;border-radius:12px;padding:28px">
<h1 style="font-size:22px;margin:0 0 12px">${esc(d.title)}</h1>
<p style="margin:0 0 10px">Hi ${esc(d.guestName)},</p>
${d.lines.map((l) => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}
<p style="margin:18px 0 0"><a href="${esc(d.link)}" style="background:#1a4d2e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;display:inline-block">View your booking</a></p>
</div></div></body></html>`;
  return { subject: d.title, text, html };
}

export function emailReceipt(d: ReceiptData): { subject: string; text: string; html: string } {
  const rooms = d.rooms.map((r) => `${r.rooms} × ${r.name}`);
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 0;color:#667064">${esc(k)}</td><td style="padding:6px 0;text-align:right"><strong>${esc(v)}</strong></td></tr>`;
  const subject = `Booking confirmed · ${d.code} · ${d.hotel}`;
  const text = [
    `Hi ${d.guestName},`, '', `Your stay at ${d.hotel} is confirmed.`, '',
    `Booking: ${d.code}`, `Check in: ${formatDayYear(d.checkIn)}`, `Check out: ${formatDayYear(d.checkOut)}`,
    ...rooms.map((r) => `Room: ${r}`), `Paid: ${formatPaise(d.paidPaise)}`, '',
    ...(d.mapUrl ? [`Location: ${d.mapUrl}`] : []),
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
${d.mapUrl ? `<p style="margin:0 0 8px"><a href="${esc(d.mapUrl)}" style="color:#1a4d2e">Get directions (Google Maps)</a></p>` : ''}<p style="margin:0"><a href="${esc(d.receiptLink)}" style="color:#1a4d2e">Open receipt</a></p>
</div>
<p style="font-size:12px;color:#667064;text-align:center">Demo email. Real emails will look like this one.</p>
</div></body></html>`;
  return { subject, text, html };
}

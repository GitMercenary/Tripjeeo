// The values sent into the approved WhatsApp templates. No imports (only a type), so tests can load it directly.
import type { WhatsAppTemplate } from '@/lib/whatsapp';

/** Payment problems in plain words (also used by the demo inbox text in messages.ts). */
export const ATTENTION: Record<string, string> = {
  amount_mismatch: 'the amount paid does not match the booking',
  paid_no_room: 'the guest paid but the rooms were no longer free',
  paid_after_cancel: 'the guest paid after the booking was cancelled, refund it',
  paid_after_no_show: 'the guest paid after being marked no-show, refund it',
  duplicate_payment: 'the guest paid twice for the same booking, refund the extra payment',
  overpaid: 'the guest paid more than the booking costs, refund the extra amount',
  double_refund: 'the guest was refunded twice for the same refund, check Razorpay and ask the guest to return the extra',
  payment_error: 'a payment arrived that could not be recorded, check Razorpay',
};

/** "overpaid + duplicate_payment" → plain words, joined with "; also ". */
export function attentionText(flags: string): string {
  return flags.split(' + ').map((f) => ATTENTION[f.trim()] ?? f.trim().replace(/_/g, ' ')).join('; also ');
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-10T09:00" (from the date-time field) → "Thu 10 Dec, 9:00 am". Anything else is shown as typed.
export function niceWhen(v: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return v;
  const d = new Date(`${m[1]}T00:00:00Z`);
  const h = Number(m[2]);
  return `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}, ${h % 12 || 12}:${m[3]} ${h < 12 ? 'am' : 'pm'}`;
}

/** One template value as Meta accepts it: never empty, no line breaks / tabs / runs of spaces, not too long. */
export function cleanValue(v: string | null | undefined, empty = 'not given'): string {
  const t = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (!t) return empty;
  return t.length > 1000 ? `${t.slice(0, 999).trimEnd()}…` : t;
}

/**
 * The values for the real WhatsApp template, in the order of {{1}}, {{2}}, … in docs/SETUP-ACCOUNTS.md.
 * Meta refuses a message with an empty value, so every value is filled; codes become plain sentences.
 */
export function templateValues(m: WhatsAppTemplate): string[] {
  const c = cleanValue;
  switch (m.name) {
    case 'booking_confirmed_guest':
      return [c(m.params.guestName, 'Guest'), c(m.params.hotel), c(m.params.dates), c(m.params.code), c(m.params.amount), c(m.params.location, 'the resort will share it before your stay'), c(m.params.link)];
    case 'booking_new_reception':
      return [c(m.params.hotel), c(m.params.rooms), c(m.params.dates), c(m.params.code)];
    case 'booking_new_owner':
      return [c(m.params.hotel), c(m.params.amount), c(m.params.code), c(m.params.dates)];
    case 'needs_attention_owner':
      return [c(attentionText(m.params.what)), c(m.params.code)];
    case 'car_request_owner':
      return [c(m.params.code), c(m.params.seats), c(m.params.from), c(m.params.when ? niceWhen(m.params.when) : '', 'time not given')];
    case 'bike_request_owner':
      return [c(m.params.code), c(m.params.bikes), c(m.params.days), c(m.params.pickup)];
    case 'cancel_request_owner':
      return [c(m.params.code), c(m.params.reason)];
    case 'cancel_received_guest':
      return [c(m.params.guestName, 'Guest'), c(m.params.code), c(m.params.hotel), c(m.params.link)];
    case 'booking_cancelled_guest':
      return [c(m.params.guestName, 'Guest'), c(m.params.code), c(m.params.hotel), c(m.params.refund), c(m.params.link)];
  }
}

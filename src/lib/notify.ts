import 'server-only';
import { rpc } from '@/lib/db';
import { sendEmail, sendWhatsApp } from '@/lib/msgbox';
import { emailNote, emailReceipt } from '@/lib/messages';
import { formatPaise } from '@/lib/money';
import { formatDay, formatDayYear } from '@/lib/dates';
import { env } from '@/lib/env';
import { stubAllowed } from '@/lib/payments';
import { mapLinkUrl } from '@/lib/areas';
import { safeMapsUrl } from '@/lib/validate';

type NotifyData = {
  code: string; token: string; check_in: string; check_out: string; total_paise: number; paid_paise: number;
  car_request: { seats?: number; from?: string } | null;
  hotel: { name: string; area: string | null; maps_url?: string | null; lat?: number | null; lng?: number | null };
  guest: { name: string; phone: string; email: string | null };
  rooms: { name: string; rooms: number }[];
  desk_phones: string[];
};
type ByCode = {
  code: string; token: string; status: string; paid_paise: number; refund_paise: number; refund_status: string | null; refund_manual?: boolean; refund_manual_paise?: number;
  hotel: { name: string; area: string | null };
  guest: { name: string; phone: string; email: string | null };
};

// Owner number is a setting. In demo mode a placeholder is used so the owner's messages show up in the inbox too.
const ownerNumber = () => env('WHATSAPP_OWNER_NUMBER') ?? (stubAllowed() ? '+919000000000' : undefined);

/**
 * The site address for links in messages. Guests tap these on their phone, so they must be full links.
 * Order: NEXT_PUBLIC_SITE_URL, else the Vercel deploy address, else localhost in dev. Nothing: null, guest messages not sent.
 */
export function siteUrl(): string | null {
  const raw = env('NEXT_PUBLIC_SITE_URL')?.trim().replace(/\/+$/, '');
  // "dandeli.in" → "https://dandeli.in"
  const set = raw && !/^https?:\/\//i.test(raw) ? `https://${raw}` : raw;
  if (set) {
    try { if (new URL(set).hostname) return set; } catch { console.error('[notify] NEXT_PUBLIC_SITE_URL is not a web address:', raw); }
  }
  if (process.env.VERCEL_ENV === 'preview' && process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`; // preview deploys know their own address
  if (process.env.NODE_ENV === 'development') return `http://localhost:${process.env.PORT ?? 3000}`;
  console.error('[notify] NEXT_PUBLIC_SITE_URL is not set: guest messages with links are NOT sent');
  return null;
}

/** The resort's map link for guests: the owner's own Google Maps link first, else one built from the resort's pin, else none. */
export function resortMapUrl(h: { maps_url?: string | null; lat?: number | null; lng?: number | null }): string | null {
  const own = safeMapsUrl(h.maps_url);
  if (own) return own;
  return typeof h.lat === 'number' && typeof h.lng === 'number' ? mapLinkUrl(h.lat, h.lng) : null;
}

const load = async (orderId: string) => (await rpc<NotifyData | null>('notify_data', { p_order_id: orderId })).data;
const loadByCode = async (code: string) => (await rpc<ByCode | null>('notify_data_by_code', { p_code: code })).data;
const loadById = async (id: string) => (await rpc<ByCode | null>('notify_data_by_id', { p_booking_id: id })).data;

/** Guest (WhatsApp + email) + the hotel + owner, at the same moment. Failures never break the payment. */
export async function notifyBookingConfirmed(orderId: string) {
  const b = await load(orderId);
  if (!b) return;
  const site = siteUrl();
  const hotel = b.hotel.name;
  const dates = `${formatDay(b.check_in)} → ${formatDayYear(b.check_out)}`; // the year once, so a stay next year is clear
  const rooms = b.rooms.map((i) => `${i.rooms} × ${i.name}`).join(', ');
  const mapUrl = resortMapUrl(b.hotel);
  const sends: Promise<unknown>[] = [];

  if (site) {
    const link = `${site}/booking/${b.code}?t=${b.token}`;
    const receiptLink = `${site}/booking/${b.code}/receipt?t=${b.token}`;
    sends.push(sendWhatsApp({ name: 'booking_confirmed_guest', to: b.guest.phone, params: { guestName: b.guest.name, hotel, dates, code: b.code, amount: formatPaise(b.paid_paise || b.total_paise), link, location: mapUrl ?? '' } }, b.code));
    if (b.guest.email) {
      const mail = emailReceipt({ code: b.code, hotel, area: b.hotel.area, guestName: b.guest.name, checkIn: b.check_in, checkOut: b.check_out,
        rooms: b.rooms, paidPaise: b.paid_paise, link, receiptLink, mapUrl });
      sends.push(sendEmail({ to: b.guest.email, template: 'booking_receipt', code: b.code, ...mail }));
    }
  }
  if (!b.desk_phones.length) console.warn(`[notify] ${hotel} has no desk phone: the hotel was not told about ${b.code}`);
  for (const phone of new Set(b.desk_phones)) {
    sends.push(sendWhatsApp({ name: 'booking_new_reception', to: phone, params: { hotel, rooms, dates, code: b.code } }, b.code));
  }
  const owner = ownerNumber();
  if (owner) {
    sends.push(sendWhatsApp({ name: 'booking_new_owner', to: owner, params: { hotel, amount: formatPaise(b.paid_paise || b.total_paise), code: b.code, dates } }, b.code));
    if (b.car_request) {
      sends.push(sendWhatsApp({ name: 'car_request_owner', to: owner, params: { code: b.code, seats: String(b.car_request.seats ?? ''), from: b.car_request.from ?? '', when: '' } }, b.code));
    }
  }
  await Promise.allSettled(sends);
}

/** A car or bike request from the booking page → WhatsApp to the owner's team. */
export async function notifyRequest(code: string, req:
  | { kind: 'car'; seats: number; from: string; when: string }
  | { kind: 'bike'; bikes: number; days: number; pickup: string }) {
  const owner = ownerNumber();
  if (!owner) return;
  const msg = req.kind === 'car'
    ? { name: 'car_request_owner' as const, to: owner, params: { code, seats: String(req.seats), from: req.from, when: req.when } }
    : { name: 'bike_request_owner' as const, to: owner, params: { code, bikes: String(req.bikes), days: String(req.days), pickup: req.pickup } };
  await sendWhatsApp(msg, code).catch(() => undefined);
}

/** Guest asked to cancel → owner (with the reason) + the guest ("we got it"). */
export async function notifyCancelRequest(code: string, reason: string) {
  const sends: Promise<unknown>[] = [];
  const owner = ownerNumber();
  if (owner) sends.push(sendWhatsApp({ name: 'cancel_request_owner', to: owner, params: { code, reason } }, code));
  const b = await loadByCode(code).catch(() => null);
  const site = siteUrl();
  if (b && site) {
    const link = `${site}/booking/${b.code}?t=${b.token}`;
    const params = { guestName: b.guest.name, code: b.code, hotel: b.hotel.name, link };
    sends.push(sendWhatsApp({ name: 'cancel_received_guest', to: b.guest.phone, params }, b.code));
    if (b.guest.email) {
      sends.push(sendEmail({ to: b.guest.email, template: 'cancel_received', code: b.code, ...emailNote({
        guestName: b.guest.name, title: `Cancel request received · ${b.code}`, link,
        lines: [`We got your request to cancel booking ${b.code} at ${b.hotel.name}.`, 'Our team will message you about the refund soon. Your booking stays as it is until then.'],
      }) }));
    }
  }
  await Promise.allSettled(sends);
}

/**
 * The owner cancelled a booking → the guest is told, with the refund amount.
 * refundSent: a refund that was waiting has now gone (sent later, or paid by hand): same WhatsApp template
 * (the approved one), but the email says "Refund sent".
 */
export async function notifyBookingCancelled(bookingId: string, refundSent = false) {
  const b = await loadById(bookingId).catch(() => null);
  const site = siteUrl();
  if (!b || !site) return;
  const link = `${site}/booking/${b.code}?t=${b.token}`;
  // Only promise money that has really been sent; otherwise the team follows up.
  const refund = b.paid_paise <= 0 ? 'nothing to refund, as no payment was made'
    : b.refund_paise <= 0 ? 'no refund, as per the cancellation policy'
    : b.refund_status === 'processed' && b.refund_manual && (b.refund_manual_paise ?? b.refund_paise) < b.refund_paise
      ? `${formatPaise(b.refund_paise - (b.refund_manual_paise ?? 0))} sent to the account you paid from (arrives in 5 to 7 working days) and ${formatPaise(b.refund_manual_paise ?? 0)} refunded by our team`
    : b.refund_status === 'processed' && b.refund_manual ? `${formatPaise(b.refund_paise)} refunded by our team`
    : b.refund_status === 'processed' ? `${formatPaise(b.refund_paise)} sent to the account you paid from, it arrives in 5 to 7 working days`
    : `${formatPaise(b.refund_paise)}, our team will contact you about sending it`;
  const sends: Promise<unknown>[] = [
    sendWhatsApp({ name: 'booking_cancelled_guest', to: b.guest.phone, params: { guestName: b.guest.name, code: b.code, hotel: b.hotel.name, refund, link } }, b.code),
  ];
  if (b.guest.email) {
    sends.push(sendEmail({ to: b.guest.email, template: refundSent ? 'refund_sent' : 'booking_cancelled', code: b.code, ...emailNote({
      guestName: b.guest.name, title: refundSent ? `Refund sent · ${b.code}` : `Booking cancelled · ${b.code}`, link,
      lines: refundSent ? [`Your refund for booking ${b.code} at ${b.hotel.name} has been sent.`, `Refund: ${refund}.`]
        : [`Booking ${b.code} at ${b.hotel.name} is cancelled.`, `Refund: ${refund}.`],
    }) }));
  }
  await Promise.allSettled(sends);
}

/** A pending refund was sent later ("Send refund now") → the guest hears the money is on its way. */
export async function notifyRefundSent(refundId: string) {
  const r = await rpc<string | null>('refund_booking_id', { p_refund_id: refundId }).catch(() => null);
  if (!r?.data) return;
  // A refund split into several lines: tell the guest once, when the last line has gone.
  const b = await loadById(r.data).catch(() => null);
  if (b?.refund_status === 'pending') return;
  await notifyBookingCancelled(r.data, true);
}

export async function notifyNeedsAttention(orderId: string, what: string) {
  const owner = ownerNumber();
  const b = await load(orderId);
  if (owner && b) await sendWhatsApp({ name: 'needs_attention_owner', to: owner, params: { what, code: b.code } }, b.code).catch(() => undefined);
}

/** confirm_booking_payment answers that mean "the booking is now paid" (guest + hotel told, sheet updated). */
export const isPaidResult = (result: string | null | undefined) => result === 'confirmed' || result === 'confirmed_overpaid';

/**
 * After a payment is processed (webhook or demo pay): tell the guest and team, or flag a problem to the owner.
 * Only the first time: a repeat of a payment answers 'already_processed', which sends nothing.
 */
export async function notifyPaymentResult(orderId: string, result: string | null) {
  if (isPaidResult(result)) await notifyBookingConfirmed(orderId);
  if (result === 'confirmed_overpaid') await notifyNeedsAttention(orderId, 'overpaid');
  else if (result && ['amount_mismatch', 'paid_no_room', 'paid_after_cancel', 'paid_after_no_show', 'duplicate_payment'].includes(result)) {
    await notifyNeedsAttention(orderId, result);
  }
}

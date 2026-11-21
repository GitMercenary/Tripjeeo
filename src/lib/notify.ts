import 'server-only';
import { rpc } from '@/lib/db';
import { sendEmail, sendWhatsApp } from '@/lib/msgbox';
import { emailReceipt } from '@/lib/messages';
import { formatPaise } from '@/lib/money';
import { formatDay } from '@/lib/dates';
import { env } from '@/lib/env';

type NotifyData = {
  code: string; token: string; check_in: string; check_out: string; total_paise: number; paid_paise: number;
  car_request: { seats?: number; from?: string } | null;
  hotel: { name: string; area: string | null };
  guest: { name: string; phone: string; email: string | null };
  rooms: { name: string; rooms: number }[];
  desk_phones: string[];
};

const load = async (orderId: string) => (await rpc<NotifyData | null>('notify_data', { p_order_id: orderId })).data;

/** Guest (WhatsApp + email) + reception + owner, at the same moment. Failures never break the payment. */
export async function notifyBookingConfirmed(orderId: string) {
  const b = await load(orderId);
  if (!b) return;
  const site = env('NEXT_PUBLIC_SITE_URL') ?? '';
  const hotel = b.hotel.name;
  const dates = `${formatDay(b.check_in)} → ${formatDay(b.check_out)}`;
  const rooms = b.rooms.map((i) => `${i.rooms} × ${i.name}`).join(', ');
  const link = `${site}/booking/${b.code}?t=${b.token}`;
  const receiptLink = `${site}/booking/${b.code}/receipt?t=${b.token}`;
  const sends: Promise<unknown>[] = [];

  sends.push(sendWhatsApp({ name: 'booking_confirmed_guest', to: b.guest.phone, params: { guestName: b.guest.name, hotel, dates, code: b.code, link } }, b.code));
  if (b.guest.email) {
    const mail = emailReceipt({ code: b.code, hotel, area: b.hotel.area, guestName: b.guest.name, checkIn: b.check_in, checkOut: b.check_out,
      rooms: b.rooms, paidPaise: b.paid_paise, link, receiptLink });
    sends.push(sendEmail({ to: b.guest.email, template: 'booking_receipt', code: b.code, ...mail }));
  }
  for (const phone of new Set(b.desk_phones)) {
    sends.push(sendWhatsApp({ name: 'booking_new_reception', to: phone, params: { hotel, rooms, dates, code: b.code } }, b.code));
  }
  // Owner number is a setting. In demo mode a placeholder is used so Sadik's message shows up in the inbox too.
  const demo = process.env.NODE_ENV === 'development' || env('PAYMENTS_STUB') === '1';
  const owner = env('WHATSAPP_OWNER_NUMBER') ?? (demo ? '+91 90000 00000' : undefined);
  if (owner) {
    sends.push(sendWhatsApp({ name: 'booking_new_owner', to: owner, params: { hotel, amount: formatPaise(b.paid_paise || b.total_paise), code: b.code } }, b.code));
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
  const demo = process.env.NODE_ENV === 'development' || env('PAYMENTS_STUB') === '1';
  const owner = env('WHATSAPP_OWNER_NUMBER') ?? (demo ? '+91 90000 00000' : undefined);
  if (!owner) return;
  const msg = req.kind === 'car'
    ? { name: 'car_request_owner' as const, to: owner, params: { code, seats: String(req.seats), from: req.from, when: req.when } }
    : { name: 'bike_request_owner' as const, to: owner, params: { code, bikes: String(req.bikes), days: String(req.days), pickup: req.pickup } };
  await sendWhatsApp(msg, code).catch(() => undefined);
}

export async function notifyNeedsAttention(orderId: string, what: string) {
  const owner = env('WHATSAPP_OWNER_NUMBER');
  const b = await load(orderId);
  if (owner && b) await sendWhatsApp({ name: 'needs_attention_owner', to: owner, params: { what, code: b.code } }, b.code).catch(() => undefined);
}

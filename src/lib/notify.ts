import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { whatsapp } from '@/lib/whatsapp';
import { formatPaise } from '@/lib/money';
import { env } from '@/lib/env';

type BookingRow = {
  code: string;
  access_token: string;
  check_in: string;
  check_out: string;
  total_paise: number;
  car_request: { seats?: number; from?: string } | null;
  hotel_id: string;
  hotels: { name: string } | null;
  guests: { full_name: string; phone: string } | null;
  booking_items: { rooms: number; room_types: { name: string } | null }[];
};

async function load(db: SupabaseClient, orderId: string) {
  const { data } = await db
    .from('bookings')
    .select('code, access_token, check_in, check_out, total_paise, car_request, hotel_id, hotels(name), guests(full_name, phone), booking_items(rooms, room_types(name))')
    .eq('razorpay_order_id', orderId)
    .single<BookingRow>();
  return data;
}

/** Guest + reception + owner, at the same moment. Failures never break the webhook. */
export async function notifyBookingConfirmed(db: SupabaseClient, orderId: string) {
  const b = await load(db, orderId);
  if (!b) return;
  const wa = whatsapp();
  const hotel = b.hotels?.name ?? '';
  const dates = `${b.check_in} → ${b.check_out}`;
  const rooms = b.booking_items.map((i) => `${i.rooms} × ${i.room_types?.name ?? ''}`).join(', ');
  const site = env('NEXT_PUBLIC_SITE_URL') ?? '';
  const sends: Promise<unknown>[] = [];

  if (b.guests) {
    sends.push(wa.send({ name: 'booking_confirmed_guest', to: b.guests.phone, params: {
      guestName: b.guests.full_name, hotel, dates, code: b.code, link: `${site}/booking/${b.code}?t=${b.access_token}` } }));
  }
  const { data: desks } = await db.from('profiles').select('phone').eq('hotel_id', b.hotel_id).eq('is_active', true);
  for (const d of desks ?? []) {
    if (d.phone) sends.push(wa.send({ name: 'booking_new_reception', to: d.phone, params: { hotel, rooms, dates, code: b.code } }));
  }
  const owner = env('WHATSAPP_OWNER_NUMBER');
  if (owner) {
    sends.push(wa.send({ name: 'booking_new_owner', to: owner, params: { hotel, amount: formatPaise(b.total_paise), code: b.code } }));
    if (b.car_request) {
      sends.push(wa.send({ name: 'car_request_owner', to: owner, params: {
        code: b.code, seats: String(b.car_request.seats ?? ''), from: b.car_request.from ?? '' } }));
    }
  }
  await Promise.allSettled(sends);
}

export async function notifyNeedsAttention(db: SupabaseClient, orderId: string, what: string) {
  const owner = env('WHATSAPP_OWNER_NUMBER');
  const b = await load(db, orderId);
  if (owner && b) await whatsapp().send({ name: 'needs_attention_owner', to: owner, params: { what, code: b.code } }).catch(() => undefined);
}

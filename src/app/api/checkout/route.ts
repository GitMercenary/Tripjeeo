// Guest checkout: create pending booking + 10-min hold (one SQL transaction), then a Razorpay order
// for the server-computed total. The browser opens Razorpay Checkout with the returned order id.
import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/supabase/server';
import { createOrder } from '@/lib/razorpay';
import { env, requireEnv } from '@/lib/env';
import { httpStatusFor } from '@/lib/db-errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Body = {
  hotelId: string;
  checkIn: string;
  checkOut: string;
  items: { room_type_id: string; rooms: number }[];
  guest: { full_name: string; phone: string; email?: string };
  adults?: number;
  children?: number;
  arrivalWindow?: string;
  notes?: string;
  carRequest?: { seats: 5 | 7; from: string } | null;
};

export async function POST(req: Request) {
  if (!env('RAZORPAY_KEY_SECRET')) return NextResponse.json({ error: 'not configured' }, { status: 503 });
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: 'bad json' }, { status: 400 });
  }
  // TODO(build): rate-limit per IP/phone; validate phone format (+91…).

  const db = createServiceClient();
  const { data: booking, error } = await db
    .rpc('create_pending_booking', {
      p_hotel_id: b.hotelId,
      p_check_in: b.checkIn,
      p_check_out: b.checkOut,
      p_items: b.items,
      p_guest: b.guest,
      p_adults: b.adults ?? 1,
      p_children: b.children ?? 0,
      p_source: 'website',
      p_arrival_window: b.arrivalWindow ?? null,
      p_notes: b.notes ?? null,
      p_car_request: b.carRequest ?? null,
    })
    .single<{ id: string; code: string; total_paise: number }>();
  if (error || !booking) {
    return NextResponse.json({ error: error?.message ?? 'failed' }, { status: httpStatusFor(error?.message) });
  }

  const keys = { keyId: requireEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID'), keySecret: requireEnv('RAZORPAY_KEY_SECRET') };
  const order = await createOrder(keys, booking.total_paise, booking.code, { booking_id: booking.id, code: booking.code });
  await db.from('bookings').update({ razorpay_order_id: order.id }).eq('id', booking.id);

  return NextResponse.json({
    code: booking.code,
    orderId: order.id,
    amountPaise: booking.total_paise,
    keyId: keys.keyId,
    holdMinutes: 10,
  });
}

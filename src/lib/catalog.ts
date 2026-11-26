import 'server-only';
import { rpc } from '@/lib/db';

// Guest-side reads. Every function is one SQL call (supabase/migrations/0004_guest_catalog.sql).
// Only 'live' resorts, and price + availability are computed in SQL. Nothing here is hard-coded per resort.

export type Photo = { url?: string; path?: string; alt?: string };

export type SearchHotel = {
  slug: string;
  name: string;
  area: string | null;
  amenities: string[];
  photo: Photo | null;
  from_paise: number | null;
  /** Whole stay, for the cheapest room type that fits the party. null without dates or when sold out. */
  total_paise: number | null;
  rooms_left: number | null;
  sold_out: boolean;
};
export type SearchResult = { dated: boolean; nights: number | null; guests: number; hotels: SearchHotel[] };

export type StayRoomType = {
  id: string;
  name: string;
  description: string | null;
  max_guests: number;
  meals: string | null;
  photos: Photo[];
  weekday_price_paise: number;
  weekend_price_paise: number;
  /** Rooms of this type needed for the party. */
  need: number;
  /** Rooms free on every night of the stay. null without dates. */
  free: number | null;
  /** Most rooms of this type one guest can book online right now (free, and within the unpaid-hold share). */
  online_max?: number | null;
  /** One room, whole stay. null without dates. */
  stay_paise: number | null;
};
export type Stay = {
  id: string;
  slug: string;
  name: string;
  area: string | null;
  description: string | null;
  check_in_time: string;
  check_out_time: string;
  amenities: string[];
  cancellation_policy: string | null;
  house_rules: string | null;
  photos: Photo[];
  dated: boolean;
  nights: number | null;
  guests: number;
  room_types: StayRoomType[];
};

export type QuoteLine = {
  room_type_id: string;
  name: string;
  meals: string | null;
  max_guests: number;
  rooms: number;
  price_paise: number;
  free: number;
  nightly: { night: string; price_paise: number }[];
};
export type Quote = {
  hotel: { id: string; slug: string; name: string; area: string | null; check_in_time: string; check_out_time: string; cancellation_policy: string | null };
  check_in: string;
  check_out: string;
  nights: number;
  lines: QuoteLine[];
  total_paise: number;
  capacity: number;
};

/** Paid bookings: the guest sees "You're booked", the receipt and the car/bike requests. */
export const isConfirmed = (status: string) => ['confirmed', 'checked_in', 'completed'].includes(status);
/** Money was taken for this booking (also while a cancel request is open, or after a cancellation). */
export const wasPaid = (b: { status: string; paid_paise: number }) => isConfirmed(b.status) || b.paid_paise > 0;

export type GuestBooking = {
  code: string;
  status: 'pending_payment' | 'confirmed' | 'checked_in' | 'completed' | 'cancel_requested' | 'cancelled' | 'no_show';
  check_in: string;
  check_out: string;
  nights: number;
  adults: number;
  children: number;
  arrival_window: string | null;
  total_paise: number;
  paid_paise: number;
  paid_at: string | null;
  payment_ref: string | null;
  guest_name: string;
  guest_phone: string;
  refund: { amount_paise: number; status: 'pending' | 'processed' | 'failed' | 'not_applicable'; created_at: string; processed_at: string | null } | null;
  hold_expires_at: string | null;
  hold_live: boolean;
  hotel: { name: string; slug: string; area: string | null; check_in_time: string; check_out_time: string; cancellation_policy: string | null; maps_url: string | null };
  items: { name: string; rooms: number; price_paise: number; meals: string | null }[];
};

/** Home hero price: the cheapest room (sleeps 2+) of any live stay; a bed only when there are no rooms. */
export function heroFromPrice() {
  return rpc<{ price_paise: number; unit: 'room' | 'bed' } | null>('guest_from_price', {});
}

export function searchStays(from: string | null, to: string | null, guests: number) {
  return rpc<SearchResult>('guest_search', { p_from: from, p_to: to, p_guests: guests });
}

/** data = null with error = null means "no such live resort" (show 404). */
export function loadStay(slug: string, from: string | null, to: string | null, guests: number) {
  return rpc<Stay | null>('guest_stay', { p_slug: slug, p_from: from, p_to: to, p_guests: guests });
}

export function quoteStay(hotelId: string, from: string, to: string, items: { room_type_id: string; rooms: number }[]) {
  return rpc<Quote>('guest_quote', { p_hotel_id: hotelId, p_from: from, p_to: to, p_items: items });
}

export function loadBooking(code: string, token: string) {
  return rpc<GuestBooking | null>('guest_booking', { p_code: code, p_token: token });
}

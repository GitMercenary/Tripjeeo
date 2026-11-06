import 'server-only';
import { createServiceClient } from '@/lib/supabase/server';
import { isSupabaseConfigured, env } from '@/lib/env';

// Guest-side reads. Service role on the server (guests never query tables), always filtered to status = 'live'.
export type HotelCard = { id: string; slug: string; name: string; area: string | null; from_paise: number | null };
export type RoomType = {
  id: string;
  name: string;
  max_guests: number;
  weekday_price_paise: number;
  weekend_price_paise: number;
  meals: string | null;
  room_count: number;
};
export type HotelDetail = {
  id: string;
  slug: string;
  name: string;
  area: string | null;
  description: string | null;
  check_in_time: string;
  check_out_time: string;
  amenities: string[];
  cancellation_policy: string | null;
  room_types: RoomType[];
};

const ready = () => isSupabaseConfigured() && Boolean(env('SUPABASE_SERVICE_ROLE_KEY'));

export async function liveHotels(): Promise<HotelCard[]> {
  if (!ready()) return [];
  const { data } = await createServiceClient()
    .from('hotels')
    .select('id, slug, name, area, room_types(weekday_price_paise, is_active)')
    .eq('status', 'live')
    .order('name');
  return (data ?? []).map((h) => {
    const prices = (h.room_types as { weekday_price_paise: number; is_active: boolean }[])
      .filter((r) => r.is_active)
      .map((r) => r.weekday_price_paise);
    return { id: h.id, slug: h.slug, name: h.name, area: h.area, from_paise: prices.length ? Math.min(...prices) : null };
  });
}

export async function liveHotel(slug: string): Promise<HotelDetail | null> {
  if (!ready()) return null;
  const { data } = await createServiceClient()
    .from('hotels')
    .select('id, slug, name, area, description, check_in_time, check_out_time, amenities, cancellation_policy, room_types(id, name, max_guests, weekday_price_paise, weekend_price_paise, meals, room_count, is_active, sort_order)')
    .eq('slug', slug)
    .eq('status', 'live')
    .maybeSingle();
  if (!data) return null;
  const rts = (data.room_types as (RoomType & { is_active: boolean; sort_order: number })[])
    .filter((r) => r.is_active)
    .sort((a, b) => a.sort_order - b.sort_order);
  return { ...(data as unknown as HotelDetail), room_types: rts };
}

export async function freeRooms(roomTypeId: string, from: string, to: string): Promise<number | null> {
  if (!ready()) return null;
  const { data, error } = await createServiceClient().rpc('available_rooms', { p_room_type_id: roomTypeId, p_from: from, p_to: to });
  return error ? null : (data as number);
}

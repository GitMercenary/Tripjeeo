import 'server-only';
import { rpc } from '@/lib/db';

// Admin "Resorts" page (migration 0029). Every caller checks isOwner() first; the SQL checks again (assert_owner).

export type AdminPhoto = { url: string; alt?: string | null };
export type AdminResortRow = {
  id: string; slug: string; name: string; status: string; area: string | null; managed: boolean;
  photo: AdminPhoto | null; rooms: number; from_paise: number | null;
};
export type AdminRate = { id: string; from_date: string; to_date: string; price_paise: number; label: string | null };
export type AdminRoom = {
  id: string; name: string; description: string | null; room_count: number; max_guests: number;
  weekday_price_paise: number; weekend_price_paise: number; extra_adult_paise: number; meals: string | null;
  photos: AdminPhoto[]; is_active: boolean; sort_order: number; rates: AdminRate[]; booked: boolean;
};
export type AdminResort = {
  id: string; slug: string; name: string; status: string; area: string | null; address: string | null; description: string | null;
  lat: number | null; lng: number | null; maps_url: string | null; check_in_time: string; check_out_time: string;
  amenities: string[]; cancellation_policy: string | null; house_rules: string | null; photos: AdminPhoto[];
  contact_phone: string | null; commission_pct: number; managed_on_site: boolean; rooms: AdminRoom[];
};

export const listResorts = () => rpc<AdminResortRow[]>('admin_resorts');
export const loadResort = (id: string) => rpc<AdminResort | null>('admin_resort', { p_id: id });

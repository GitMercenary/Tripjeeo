// Today's + tomorrow's bookings for the logged-in reception's hotel. RLS does the hotel filter.
// The service worker caches this response so the desk still sees arrivals with no signal.
import { NextResponse } from 'next/server';
import { createUserClient } from '@/lib/supabase/server';
import { publicError, staffUser } from '@/lib/http';

export const dynamic = 'force-dynamic';

export async function GET() {
  const who = await staffUser(createUserClient);
  if (!who.ok) return who.res;
  const db = who.db;

  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 29.5 * 3600e3).toISOString().slice(0, 10);
  const { data, error } = await db
    .from('bookings')
    .select('id, code, status, check_in, check_out, adults, children, arrival_window, seen_by_reception_at, guests(full_name, phone), booking_items(rooms, room_type_id)')
    .in('status', ['confirmed', 'checked_in', 'cancel_requested'])
    .lte('check_in', tomorrow)
    .gte('check_out', today)
    .order('check_in');
  if (error) return NextResponse.json({ error: publicError(error.message, 'reception/today') }, { status: 500 });

  // Small payload on purpose: no money fields, no photos.
  return NextResponse.json({ today, tomorrow, savedAt: new Date().toISOString(), bookings: data });
}

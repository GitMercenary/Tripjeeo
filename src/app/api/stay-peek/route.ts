// Small public summary of one live stay for the hover preview on the home page (StayPeek): location note, description,
// a few amenities. Area-level location only, like the stay page; the exact address stays private until booking.
import { NextResponse } from 'next/server';
import { loadStay } from '@/lib/catalog';
import { areaInfo } from '@/lib/areas';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get('slug') ?? '';
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  const { data, error } = await loadStay(slug, null, null, 2);
  if (error) return NextResponse.json({ error: 'failed' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const about = (data.description ?? '').trim();
  return NextResponse.json(
    {
      name: data.name,
      area: data.area,
      note: areaInfo(data.area).note,
      about: about.length > 360 ? `${about.slice(0, 357).trimEnd()}…` : about,
      amenities: data.amenities.slice(0, 6),
    },
    { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } },
  );
}

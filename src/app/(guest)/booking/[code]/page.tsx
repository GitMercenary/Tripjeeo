import { notFound } from 'next/navigation';
import { createServiceClient } from '@/lib/supabase/server';
import { env, isSupabaseConfigured } from '@/lib/env';

export const metadata = { title: 'Your booking', robots: { index: false } };

type Props = { params: Promise<{ code: string }>; searchParams: Promise<{ t?: string }> };

const STATUS: Record<string, string> = {
  pending_payment: 'Waiting for payment',
  confirmed: "You're booked",
  checked_in: 'Checked in',
  completed: 'Completed',
  cancel_requested: 'Cancellation requested',
  cancelled: 'Cancelled',
  no_show: 'No-show',
};

// Access = code + secret token from the WhatsApp link. (Phone-OTP lookup is a build-phase add-on.)
export default async function BookingPage({ params, searchParams }: Props) {
  const { code } = await params;
  const { t } = await searchParams;
  if (!t || !/^[0-9a-f-]{36}$/i.test(t)) {
    return <div className="card"><h1>Booking {code}</h1><p>Open the link we sent you on WhatsApp to see this booking.</p></div>;
  }
  if (!isSupabaseConfigured() || !env('SUPABASE_SERVICE_ROLE_KEY')) notFound();

  const { data: b } = await createServiceClient()
    .from('bookings')
    .select('code, status, check_in, check_out, adults, children, hotels(name, check_in_time, check_out_time)')
    .eq('code', code)
    .eq('access_token', t)
    .maybeSingle();
  if (!b) notFound();
  const hotel = b.hotels as unknown as { name: string; check_in_time: string; check_out_time: string } | null;

  return (
    <div className="card">
      <h1>{STATUS[b.status] ?? b.status}</h1>
      <p>Booking <strong>{b.code}</strong></p>
      <p>{hotel?.name}</p>
      <p>{b.check_in} from {hotel?.check_in_time.slice(0, 5)} → {b.check_out} by {hotel?.check_out_time.slice(0, 5)}</p>
      <p className="mute">Cancellation requests go to our team. Refunds are made by us, not the hotel.</p>
    </div>
  );
}

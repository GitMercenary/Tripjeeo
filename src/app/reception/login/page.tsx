import { PhoneOtpLogin } from '@/components/PhoneOtpLogin';

type Props = { searchParams: Promise<{ next?: string; why?: string }> };

export default async function ReceptionLogin({ searchParams }: Props) {
  const { next, why } = await searchParams;
  return (
    <>
      <h1>Reception login</h1>
      {why === 'no-access' && <p style={{ color: 'var(--danger)' }}>This number has no reception access. Ask Sadik.</p>}
      {why === 'not-configured' && <p className="mute">Server not configured yet (Supabase keys missing).</p>}
      <PhoneOtpLogin next={next?.startsWith('/reception') ? next : '/reception'} />
    </>
  );
}

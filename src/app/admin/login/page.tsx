import { PhoneOtpLogin } from '@/components/PhoneOtpLogin';

type Props = { searchParams: Promise<{ next?: string; why?: string }> };

export default async function AdminLogin({ searchParams }: Props) {
  const { next, why } = await searchParams;
  return (
    <>
      <h1>Admin login</h1>
      {why === 'no-access' && <p style={{ color: 'var(--danger)' }}>No admin access for this number.</p>}
      {why === 'not-configured' && <p className="mute">Server not configured yet (Supabase keys missing).</p>}
      <p className="mute small">Owner login: enter Sadik’s phone number and the 6-digit code sent by SMS.</p>
      <PhoneOtpLogin next={next?.startsWith('/admin') ? next : '/admin'} />
    </>
  );
}

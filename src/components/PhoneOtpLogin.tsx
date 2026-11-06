'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserSupabase } from '@/lib/supabase/client';

// Staff login by phone one-time code (Supabase Auth phone OTP). No passwords.
// Only numbers the owner added in Team & access have a profile; others log in but see nothing.
export function PhoneOtpLogin({ next }: { next: string }) {
  const router = useRouter();
  const [phone, setPhone] = useState('+91');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState('');

  async function send() {
    setMsg('');
    const { error } = await createBrowserSupabase().auth.signInWithOtp({ phone, options: { shouldCreateUser: false } });
    if (error) setMsg(error.message);
    else setSent(true);
  }
  async function verify() {
    setMsg('');
    const { error } = await createBrowserSupabase().auth.verifyOtp({ phone, token: code, type: 'sms' });
    if (error) setMsg(error.message);
    else router.replace(next);
  }

  return (
    <div className="card">
      <label htmlFor="phone">Mobile number</label>
      <input id="phone" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} />
      {sent && (
        <>
          <label htmlFor="code">6-digit code</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
        </>
      )}
      <p>
        <button className="btn" onClick={sent ? verify : send}>{sent ? 'Log in' : 'Send code'}</button>
      </p>
      {msg && <p style={{ color: 'var(--danger)' }}>{msg}</p>}
    </div>
  );
}

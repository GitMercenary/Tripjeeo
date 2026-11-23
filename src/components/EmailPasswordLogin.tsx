'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createBrowserSupabase } from '@/lib/supabase/client';

// Owner login by email + password (Supabase Auth). No SMS provider needed.
// The account is made by us in Supabase → Authentication → Users; only accounts with an active profile get in.
export function EmailPasswordLogin({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function logIn(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setBusy(true);
    const { error } = await createBrowserSupabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setMsg('Wrong email or password.');
    else router.replace(next);
  }

  return (
    <form className="card" onSubmit={logIn}>
      <label htmlFor="email">Email</label>
      <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      <p>
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </p>
      {msg && <p style={{ color: 'var(--danger)' }}>{msg}</p>}
    </form>
  );
}

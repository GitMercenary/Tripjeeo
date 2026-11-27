'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { brand } from '@/config/brand';
import { createBrowserSupabase } from '@/lib/supabase/client';

const NAV = [
  { href: '/admin', label: 'Overview', exact: true, icon: <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="13.5" width="7" height="7" rx="1.5" /></> },
  { href: '/admin/resorts', label: 'Resorts', icon: <><path d="M4 20V9l8-5 8 5v11" /><path d="M9.5 20v-6h5v6" /></> },
  { href: '/admin/bookings', label: 'Bookings', icon: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></> },
  { href: '/admin/today', label: 'Today', icon: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></> },
  { href: '/admin/availability', label: 'Availability', icon: <><path d="M4 6h16M4 12h16M4 18h16" /><path d="M8 4v4M14 10v4M10 16v4" /></> },
  { href: '/admin/messages', label: 'Messages', icon: <path d="M4 5h16v11H9l-5 4z" /> },
];

const onNavChange = (cb: () => void) => { window.addEventListener('adm-nav', cb); window.addEventListener('storage', cb); return () => { window.removeEventListener('adm-nav', cb); window.removeEventListener('storage', cb); }; };
const navOpen = () => { try { return localStorage.getItem('adm-nav') !== 'closed'; } catch { return true; } };

type Props = { name: string; canSignOut: boolean; demo: boolean; badges: Record<string, number>; children: React.ReactNode };

/** Admin frame: header (logo, "Demo data" badge, who is signed in, sign out) and a sidebar that becomes a scrolling menu on small screens. */
export function AdminShell({ name, canSignOut, demo, badges, children }: Props) {
  const path = usePathname();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // The menu can be closed to give the page the full width. The choice is remembered in this browser.
  const open = useSyncExternalStore(onNavChange, navOpen, () => true);
  const toggle = () => { try { localStorage.setItem('adm-nav', open ? 'closed' : 'open'); } catch { /* private mode: not remembered */ } window.dispatchEvent(new Event('adm-nav')); };
  const here = (n: (typeof NAV)[number]) => (n.exact ? path === n.href : path === n.href || path.startsWith(n.href + '/'));

  async function signOut() {
    setBusy(true);
    await createBrowserSupabase().auth.signOut().catch(() => null);
    router.replace('/admin/login');
    router.refresh();
  }

  return (
    <div className={`adm${open ? '' : ' adm-collapsed'}`}>
      <a className="adm-skip" href="#adm-main">Skip to the page</a>
      <header className="adm-top">
        <Link href="/admin" className="adm-brand" aria-label={`${brand.name} admin home`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.mark} alt="" width={44} height={27} />
          <span>{brand.name}</span>
          <span className="adm-tag">Admin</span>
        </Link>
        {demo && <span className="adm-demo" title="Reading the bundled test sheet, not a real Google Sheet">Demo data</span>}
        <div className="adm-user">
          <span className="adm-name" title="Signed in as">{name}</span>
          {canSignOut && <button type="button" className="btn btn-ghost btn-small" onClick={signOut} disabled={busy}>{busy ? 'Signing out…' : 'Sign out'}</button>}
        </div>
      </header>
      <div className="adm-bar">
        <button type="button" className="adm-burger" onClick={toggle} aria-expanded={open} aria-controls="adm-nav">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {open ? <><path d="M4 6h16M4 12h10M4 18h16" /><path d="M20 9l-3 3 3 3" /></> : <path d="M4 6h16M4 12h16M4 18h16" />}
          </svg>
          {open ? 'Close menu' : 'Open menu'}
        </button>
      </div>
      <div className="adm-body">
        <nav id="adm-nav" className="adm-nav" aria-label="Admin" inert={!open}>
          <ul>
            {NAV.map((n) => {
              const count = badges[n.href] ?? 0;
              return (
                <li key={n.href}>
                  <Link href={n.href} aria-current={here(n) ? 'page' : undefined}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{n.icon}</svg>
                    <span>{n.label}</span>
                    {count > 0 && <span className="adm-badge" aria-label={`${count} waiting`}>{count > 99 ? '99+' : count}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main id="adm-main" className="adm-main">{children}</main>
      </div>
    </div>
  );
}

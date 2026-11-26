import type { Metadata } from 'next';
import { brand } from '@/config/brand';
import { isOwner } from '@/lib/adminAuth';
import { overview, signedInName, usingTestSheet } from '@/lib/adminOverview';
import { AdminShell } from './AdminShell';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };

// Signed-in owner: sidebar + header around every admin page. Not signed in (the login page): just the plain bar.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await isOwner())) {
    return (
      <>
        <header className="top"><strong>{brand.name} · Admin</strong></header>
        <main className="wrap admin-wrap">{children}</main>
      </>
    );
  }
  const [who, ov] = await Promise.all([signedInName(), overview()]);
  // A number is shown only when it is real: bookings waiting for payment confirmation + guests asking to cancel.
  const bookingsBadge = ov.data ? ov.data.to_confirm + ov.data.cancel_requests : 0;
  return (
    <AdminShell name={who.name} canSignOut={who.canSignOut} demo={usingTestSheet()} badges={{ '/admin/bookings': bookingsBadge }}>
      {children}
    </AdminShell>
  );
}

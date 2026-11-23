import type { Metadata } from 'next';
import { brand } from '@/config/brand';

export const metadata: Metadata = { title: 'Admin', robots: { index: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top"><strong>{brand.name} · Admin</strong></header>
      <main className="wrap admin-wrap">{children}</main>
    </>
  );
}

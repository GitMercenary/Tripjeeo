import type { Metadata } from 'next';
import { brand } from '@/config/brand';

export const metadata: Metadata = {
  title: 'Reception',
  manifest: '/reception.webmanifest',
  appleWebApp: { capable: true, title: 'Reception', statusBarStyle: 'default' },
  robots: { index: false },
};

export default function ReceptionLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top"><strong>Reception · {brand.shortName}</strong></header>
      <main className="wrap">{children}</main>
    </>
  );
}

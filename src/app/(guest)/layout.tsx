import Link from 'next/link';
import { brand } from '@/config/brand';

// Guest pages: server-rendered, no client JS unless a page needs it. Budget: first screen < 3 s on slow 3G.
export default function GuestLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="top">
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.logo} alt="" width={28} height={28} />
          <strong>{brand.name}</strong>
        </Link>
      </header>
      <main className="wrap">{children}</main>
      <footer className="foot">
        © {new Date().getFullYear()} {brand.name} · {brand.region}
      </footer>
    </>
  );
}

import Link from 'next/link';
import { brand } from '@/config/brand';
import { dbMode } from '@/lib/db';
import { cookies } from 'next/headers';
import { WishNav } from '@/components/WishNav';
import { WISH_COOKIE, parseWishlist } from '@/lib/wishlist';

// Guest pages: server-rendered, no client JS unless a page needs it (only checkout does). Budget: first screen < 3 s on slow 3G.
export default async function GuestLayout({ children }: { children: React.ReactNode }) {
  const local = dbMode() === 'local';
  const wishCount = parseWishlist((await cookies()).get(WISH_COOKIE)?.value).length;
  return (
    <>
      {local && (
        <div className="small" style={{ background: '#fbf0dc', color: '#6b4a0a', textAlign: 'center', padding: '4px 8px' }}>
          Local demo data · test payments only
        </div>
      )}
      <header className="top">
        <Link href="/" className="brand" aria-label={`${brand.name} home`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brand.mark} alt="" width={59} height={36} />
          <span>{brand.name}</span>
        </Link>
        <nav className="nav">
          <Link href="/#stays">Stays</Link>
          <WishNav count={wishCount} />
        </nav>
      </header>
      <main className="wrap">{children}</main>
      <footer className="foot">
        <div>
          <Link href="/cancellation-policy">Cancellation policy</Link>·
          {brand.whatsappNumber ? <a href={`https://wa.me/${brand.whatsappNumber}`}>WhatsApp us</a> : <span>WhatsApp us (number coming soon)</span>}
        </div>
        <div>© {new Date().getFullYear()} {brand.name} · {brand.region}</div>
      </footer>
    </>
  );
}

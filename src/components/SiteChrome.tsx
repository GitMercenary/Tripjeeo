import Link from 'next/link';
import { brand } from '@/config/brand';
import { dbMode } from '@/lib/db';
import { WishNav } from '@/components/WishNav';
import { serverWishlist } from '@/lib/wishlistServer';

/** Guest pages' top bar (demo note, logo, Stays, Wishlist). Shared by the guest layout and the not-found page. */
export async function SiteHeader() {
  const local = dbMode() === 'local';
  const wishCount = (await serverWishlist()).length;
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
    </>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot">
      <div>
        <Link href="/cancellation-policy">Cancellation policy</Link>·
        {brand.whatsappNumber ? <a href={`https://wa.me/${brand.whatsappNumber}`}>WhatsApp us</a> : <span>WhatsApp us (number coming soon)</span>}
      </div>
      <div>© {new Date().getFullYear()} {brand.name} · {brand.region}</div>
    </footer>
  );
}

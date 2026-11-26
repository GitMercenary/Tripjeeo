import Link from 'next/link';
import { brand } from '@/config/brand';
import { dbMode } from '@/lib/db';
import { WishNav } from '@/components/WishNav';
import { serverWishlist } from '@/lib/wishlistServer';
import { searchStays } from '@/lib/catalog';
import { FootSection } from '@/components/FootSection';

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

const wa = (text: string, num: string = brand.whatsappNumber) => `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
const ownerText = `Hi, I own a resort in Dandeli and would like to list it on ${brand.name}.`;

// Social icons (simple line marks in the footer's sage); a network with an empty link in brand.ts is not shown.
const socials = [
  { name: 'Instagram', href: brand.instagram ? `https://instagram.com/${brand.instagram}` : '',
    icon: <><rect x="4" y="4" width="16" height="16" rx="4.5" /><circle cx="12" cy="12" r="3.6" /><circle cx="17" cy="7" r=".9" fill="currentColor" stroke="none" /></> },
  { name: 'Facebook', href: brand.facebook as string,
    icon: <path d="M14.5 8.5h2V5h-2.6C11.4 5 10 6.5 10 9v2H8v3.4h2V21h3.5v-6.6h2.4l.5-3.4h-2.9V9.3c0-.5.3-.8 1-.8z" /> },
  { name: 'YouTube', href: brand.youtube as string,
    icon: <><rect x="3" y="6" width="18" height="12" rx="3.5" /><path d="M10.5 9.5l4 2.5-4 2.5z" fill="currentColor" /></> },
].filter((x) => x.href);

// Payment method logos (public/payments/, from Wikimedia Commons; see public/photos/CREDITS.md), each on a small white tile.
const payments = [
  { name: 'UPI', src: '/payments/upi.svg', h: 20 },
  { name: 'Visa', src: '/payments/visa.svg', h: 17 },
  { name: 'Mastercard', src: '/payments/mastercard.svg', h: 28 },
  { name: 'RuPay', src: '/payments/rupay.png', h: 34 },
  { name: 'Razorpay', src: '/payments/razorpay.svg', h: 13 },
];

/**
 * Site footer (every guest page): deep green band. Brand + "Talk to us", Explore (area chips from the same live list the
 * stay filters use), Help, Policies; then payment methods, social icons and the copyright line. On phones the three link
 * columns become an accordion (FootSection). Items Sadik has not given yet stay hidden or show a placeholder (TODOs).
 */
export async function SiteFooter() {
  const res = await searchStays(null, null, 1).catch(() => null);
  // Same rule as the home page's area filter (src/app/(guest)/page.tsx): areas of the live stays, A to Z.
  const areas = [...new Set((res?.data?.hotels ?? []).map((h) => h.area).filter((a): a is string => !!a))].sort().slice(0, 8);
  const year = new Date().getFullYear();
  const rentNum = brand.rentalWhatsappNumber || brand.whatsappNumber;
  return (
    <footer className="foot">
      <div className="foot-in">
        <div className="foot-brand">
          <Link href="/" className="foot-logo" aria-label={`${brand.name} home`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.mark} alt="" width={52} height={32} />
            <span>{brand.name}</span>
          </Link>
          <p className="foot-tag">{brand.tagline}</p>
          <p className="foot-about">Verified riverside cottages, jungle camps and homestays in {brand.region}.</p>
          <div className="foot-talk">
            <p className="foot-talk-h">Talk to us</p>
            <p className="foot-talk-hours">{brand.supportHours}</p>
            {/* TODO: the WhatsApp number (brand.whatsappNumber) from Sadik. Until then the button opens the Contact page. */}
            <a className="foot-wa" href={brand.whatsappNumber ? wa(`Hi ${brand.name}, I have a question about a stay.`) : '/contact'}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12a8 8 0 1 1 3.6 6.7L4 20l1.3-3.5A7.9 7.9 0 0 1 4 12z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /><path d="M9.2 9.3c.3 2.2 2.6 4.6 5.5 5.3l.9-1.3-1.6-.9-.8.7c-1-.4-2-1.3-2.4-2.4l.7-.8-.9-1.6z" fill="currentColor" /></svg>
              WhatsApp us
            </a>
            <p className="foot-talk-num">{brand.whatsappNumber ? `+${brand.whatsappNumber}` : '+91 number coming soon'}</p>
          </div>
        </div>

        <FootSection title="Explore" open>
          <ul className="foot-chips">
            <li><Link href="/#stays">All stays</Link></li>
            {areas.map((a) => <li key={a}><Link href={`/?place=${encodeURIComponent(a)}#stays`}>{a}</Link></li>)}
          </ul>
        </FootSection>

        <FootSection title="Help">
          <ul className="foot-list">
            <li><Link href="/contact#how">How booking works</Link></li>
            <li><Link href="/contact">Contact us</Link></li>
            {/* TODO: a real FAQ page. For now the questions guests ask most are answered under "How booking works". */}
            <li><Link href="/contact#how">FAQ</Link></li>
          </ul>
          {/* Opens WhatsApp with a ready message once the number is set; until then the owner section of Contact. */}
          <a className="foot-owner" href={brand.whatsappNumber ? wa(ownerText) : '/contact#owners'}>List your resort with us</a>
        </FootSection>

        <div className="foot-last">
          <FootSection title="Policies">
            <ul className="foot-list">
              <li><Link href="/cancellation-policy">Cancellation policy</Link></li>
              {/* TODO: its own refund page if Sadik wants one; refunds are covered on the cancellation page for now. */}
              <li><Link href="/cancellation-policy">Refund policy</Link></li>
              <li><Link href="/terms">Terms &amp; conditions</Link></li>
              <li><Link href="/privacy">Privacy policy</Link></li>
            </ul>
          </FootSection>
            {/* Below Policies: same box as "Talk to us", for renting a vehicle; its button wears the amber outline of "List your resort". */}
            <div className="foot-talk foot-rent">
              <p className="foot-talk-h">For Rental Vehicles</p>
              <p className="foot-talk-hours">{brand.supportHours}</p>
              {/* TODO: brand.rentalWhatsappNumber from Sadik (falls back to the main number, then to the Contact page). */}
              <a className="foot-wa foot-wa-amber" href={rentNum ? wa(`Hi ${brand.name}, I would like to rent a vehicle in Dandeli.`, rentNum) : '/contact'}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12a8 8 0 1 1 3.6 6.7L4 20l1.3-3.5A7.9 7.9 0 0 1 4 12z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /><path d="M9.2 9.3c.3 2.2 2.6 4.6 5.5 5.3l.9-1.3-1.6-.9-.8.7c-1-.4-2-1.3-2.4-2.4l.7-.8-.9-1.6z" fill="currentColor" /></svg>
                WhatsApp us
              </a>
              <p className="foot-talk-num">{rentNum ? `+${rentNum}` : '+91 number coming soon'}</p>
            </div>
        </div>
      </div>

      <div className="foot-bottom">
        <div className="foot-row">
          <ul className="foot-pay" aria-label="Payment methods">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {payments.map((p) => <li key={p.name}><img src={p.src} alt={p.name} style={{ height: p.h }} loading="lazy" decoding="async" /></li>)}
          </ul>
          {socials.length > 0 && (
            <ul className="foot-social">
              {socials.map((x) => (
                <li key={x.name}>
                  <a href={x.href} aria-label={x.name}>
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">{x.icon}</svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="foot-base">
          <p className="foot-copy">
            © {year} {brand.legalName || brand.name} · {brand.region}
            {brand.gstNumber && <> · GSTIN {brand.gstNumber}</>}
          </p>
          <p className="foot-copy foot-caps">· Site by Black Arrow Technologies</p>
        </div>
      </div>
    </footer>
  );
}

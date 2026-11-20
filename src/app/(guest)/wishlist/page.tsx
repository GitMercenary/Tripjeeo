import Link from 'next/link';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { searchStays } from '@/lib/catalog';
import { NotConnected } from '@/components/NotConnected';
import { StayCard } from '@/components/StayCard';
import { WISH_COOKIE, parseWishlist } from '@/lib/wishlist';

export const metadata: Metadata = { title: 'Your wishlist' };

// Saved resorts, newest first. The list lives in a cookie on this device only.
export default async function WishlistPage() {
  const wish = parseWishlist((await cookies()).get(WISH_COOKIE)?.value);
  const res = await searchStays(null, null, 2);
  if (res.error) return <NotConnected error={res.error} />;
  const all = res.data?.hotels ?? [];
  // Keep the saved order; resorts no longer live just drop out.
  const saved = wish.flatMap((slug) => all.filter((h) => h.slug === slug));

  return (
    <section id="stays">
      <h1>Your wishlist</h1>
      {saved.length === 0 ? (
        <div className="card wish-empty">
          <p>No saved stays yet. Tap the ♡ on any resort to keep it here.</p>
          <Link className="btn" href="/#stays">Browse stays</Link>
        </div>
      ) : (
        <>
          <p className="mute small">{saved.length} saved {saved.length === 1 ? 'stay' : 'stays'} · kept on this device. Tap ♥ to remove.</p>
          <div className="grid">
            {saved.map((h) => <StayCard key={h.slug} h={h} dated={false} nights={null} carry="" saved removeOnUnsave />)}
          </div>
        </>
      )}
    </section>
  );
}

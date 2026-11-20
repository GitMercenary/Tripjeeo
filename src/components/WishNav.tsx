'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { WISH_EVENT } from '@/lib/wishlist';

/** "Wishlist (n)" link in the top bar; the count updates as hearts are tapped. */
export function WishNav({ count }: { count: number }) {
  const [n, setN] = useState(count);
  useEffect(() => {
    const on = (e: Event) => setN((e as CustomEvent<number>).detail);
    window.addEventListener(WISH_EVENT, on);
    return () => window.removeEventListener(WISH_EVENT, on);
  }, []);
  return (
    <Link href="/wishlist" className="wish-nav">
      Wishlist{n > 0 && <span className="wish-count">{n}</span>}
    </Link>
  );
}

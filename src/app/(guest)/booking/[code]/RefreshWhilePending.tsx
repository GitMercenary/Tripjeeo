'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// While a payment is on its way, re-render the page every 4 s (up to ~2 min) so the webhook's confirmation shows up.
export function RefreshWhilePending() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      if (++n > 30) clearInterval(id);
      else router.refresh();
    }, 4000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}

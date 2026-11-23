'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toggleWishlist } from '@/lib/wishlist';

type Props = { slug: string; name: string; saved: boolean; big?: boolean; removeCard?: boolean };

/** Heart button: tap to save / remove a resort from the wishlist. */
export function WishButton({ slug, name, saved, big, removeCard }: Props) {
  const router = useRouter();
  const [on, setOn] = useState(saved);
  const [pop, setPop] = useState(false);
  return (
    <button type="button" className={`wish${on ? ' on' : ''}${pop ? ' pop' : ''}${big ? ' wish-big' : ''}`}
      aria-pressed={on} aria-label={on ? `Remove ${name} from wishlist` : `Save ${name} to wishlist`}
      onClick={(e) => {
        const v = toggleWishlist(slug);
        setOn(v);
        setPop(v);
        // On the wishlist page an unsaved resort fades out, then the list and its count reload without it.
        if (!v && removeCard) {
          e.currentTarget.closest('.stay-wrap')?.classList.add('gone');
          setTimeout(() => router.refresh(), 250);
        }
      }}
      onAnimationEnd={() => setPop(false)}>
      <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.5s-7.5-4.6-9.3-9.3C1.4 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.6 3.3 4.3 6.7-1.8 4.7-9.3 9.3-9.3 9.3z"
          fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
      {big && <span>{on ? 'Saved' : 'Save'}</span>}
    </button>
  );
}

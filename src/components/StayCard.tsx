import Link from 'next/link';
import { brand } from '@/config/brand';
import { formatPaise } from '@/lib/money';
import type { SearchHotel } from '@/lib/catalog';
import { WishButton } from '@/components/WishButton';

type Props = { h: SearchHotel; dated: boolean; nights: number | null; carry: string; saved: boolean; removeOnUnsave?: boolean };

/** One resort in a list (home page, wishlist). The heart sits beside the link, not inside it. */
export function StayCard({ h, dated, nights, carry, saved, removeOnUnsave }: Props) {
  return (
    <div className="stay-wrap">
      <Link href={`/stay/${h.slug}${carry}`} className={`card stay${h.sold_out ? ' soldout' : ''}`}>
        <div className="thumb">
          {h.photo?.url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={h.photo.url} alt={h.photo.alt ?? h.name} loading="lazy" />
          ) : (
            h.area ?? brand.region
          )}
        </div>
        <div className="stay-info">
          <h3>{h.name}</h3>
          <div className="mute small">{h.area ?? brand.region}</div>
          <div className="tags">
            {h.amenities.slice(0, 3).map((a) => <span key={a} className="pill">{a}</span>)}
          </div>
        </div>
        <div className="price">
          {dated ? (
            h.sold_out ? (
              <span className="tag tag-no">Sold out on these dates</span>
            ) : (
              <>
                <span className="mute small">
                  {h.rooms_left !== null && h.rooms_left <= 3 ? <span className="tag tag-warn">Only {h.rooms_left} left</span> : 'Total'}
                </span>
                <span className="amount">{formatPaise(h.total_paise ?? 0)}</span>
                <span className="mute small nights">for {nights} {nights === 1 ? 'night' : 'nights'}</span>
              </>
            )
          ) : (
            <>
              <span className="mute small">from</span>
              <span><span className="amount">{h.from_paise !== null ? formatPaise(h.from_paise) : '—'}</span> <span className="mute small">/ night</span></span>
            </>
          )}
        </div>
      </Link>
      <WishButton slug={h.slug} name={h.name} saved={saved} removeCard={removeOnUnsave} />
    </div>
  );
}

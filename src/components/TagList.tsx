import { amenityIcon, groupOffers } from '@/lib/stayTags';
import { Ico } from '@/components/Ico';

/** "What this place offers": every amenity, grouped (Food & drink, In your room, …), each with an icon. */
export function TagList({ tags }: { tags: string[] }) {
  return (
    <div className="offers">
      {groupOffers(tags).map((g) => (
        <section key={g.title} className="offer-group">
          <h3>{g.title}</h3>
          <ul>
            {g.items.map((t) => (
              <li key={t}><span className="am-icon" aria-hidden="true"><Ico name={amenityIcon(t)} /></span>{t}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

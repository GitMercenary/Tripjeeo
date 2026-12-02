import { activities, reviews, tiers } from '@/config/homeSections';
import { StayCarousel } from '@/components/StayCarousel';
import { WhyUs } from '@/components/WhyUs';
import { TierSlider } from '@/components/TierSlider';

type Stat = { count: number; from: number | null };

/** The four home sections below "All stays". `stats` gives, per tier key, how many live stays fall in its price range and the
 *  lowest price (rupees a night), counted on the page from the same live list. */
export function HomeSections({ stats }: { stats: Record<string, Stat> }) {
  return (
    <>
      <section className="home-sec" aria-labelledby="tiers-h">
        <h2 id="tiers-h" className="home-h">Luxury &amp; premium stays</h2>
        <p className="home-sub">Handpicked stays for a special trip.</p>
        <div className="tiers">
          {tiers.map((t) => {
            const s = stats[t.key] ?? { count: 0, from: null };
            const qs = new URLSearchParams({ pmin: String(t.minPrice), ...(t.maxPrice ? { pmax: String(t.maxPrice) } : {}) });
            return (
              <article key={t.key} className={`tier tier-${t.key}`}>
                <TierSlider photos={t.photos} label={`${t.title} photos`} />
                <h3>{t.title}</h3>
                <p className="tier-line">{t.line}</p>
                <ul className="tier-chips" aria-label={`${t.title} highlights`}>
                  {t.chips.map((c) => <li key={c}>{c}</li>)}
                </ul>
                <div className="tier-foot">
                  {s.count > 0 && s.from !== null && (
                    <p className="tier-price">From <strong>₹{s.from.toLocaleString('en-IN')}</strong> a night · {s.count} {s.count === 1 ? 'stay' : 'stays'}</p>
                  )}
                  <a className="tier-btn" href={`/?${qs}#stays`}>{t.button}</a>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="home-sec" aria-labelledby="act-h">
        <h2 id="act-h" className="home-h">Things to do in Dandeli</h2>
        <p className="home-sub">Adventure on the Kali and quiet days in the jungle.</p>
        <StayCarousel label="Things to do in Dandeli">
          {activities.map((a) => (
            <article key={a.name} className="act">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.photo} alt="" loading="lazy" decoding="async" />
              <div className="act-text">
                <h3>{a.name}</h3>
                <p>{a.line}</p>
              </div>
            </article>
          ))}
        </StayCarousel>
      </section>

      <section className="home-sec" aria-labelledby="why-h">
        <h2 id="why-h" className="home-h">Why book with us</h2>
        <WhyUs />
      </section>

      <section className="home-sec" aria-labelledby="rev-h">
        <h2 id="rev-h" className="home-h">What our guests say</h2>
        <StayCarousel label="Guest reviews" className="sc-text">
          {reviews.map((r) => (
            <figure key={r.name} className="rev">
              <div className="rev-stars" role="img" aria-label={`${r.stars} out of 5 stars`}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <svg key={n} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className={n <= r.stars ? 'on' : undefined}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>
                ))}
              </div>
              <blockquote>“{r.text}”</blockquote>
              <figcaption>
                <span className="rev-av" aria-hidden="true">{r.name[0]}</span>
                <span><strong>{r.name}</strong><span className="rev-meta">{r.from} · stayed at {r.stay}</span></span>
              </figcaption>
            </figure>
          ))}
        </StayCarousel>
      </section>
    </>
  );
}

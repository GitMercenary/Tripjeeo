import { activities, reviews, tiers } from '@/config/homeSections';
import { StayCarousel } from '@/components/StayCarousel';
import { WhyUs } from '@/components/WhyUs';
import { TierSlider } from '@/components/TierSlider';
import { brand } from '@/config/brand';

type Stat = { count: number; from: number | null };

// Small line icons for the Luxury & Premium section (the tag, the chips and the arrows).
const ICON_PATHS: Record<string, React.ReactNode> = {
  bed: <><path d="M3 18V7M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" /><circle cx="7" cy="11" r="1.6" /></>,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  paw: <><circle cx="6" cy="11" r="1.8" /><circle cx="10" cy="6.5" r="1.8" /><circle cx="14.5" cy="6.5" r="1.8" /><circle cx="18.5" cy="11" r="1.8" /><path d="M12 11.5c-3 0-5.5 3-5.5 5.2 0 1.6 1.6 2.3 3 2.3 1 0 1.6-.4 2.5-.4s1.5.4 2.5.4c1.4 0 3-.7 3-2.3 0-2.2-2.5-5.2-5.5-5.2z" /></>,
  waves: <><path d="M3 8c1.5 0 1.5-1.4 3-1.4S7.5 8 9 8s1.5-1.4 3-1.4S13.5 8 15 8s1.5-1.4 3-1.4S19.5 8 21 8M3 13c1.5 0 1.5-1.4 3-1.4s1.5 1.4 3 1.4 1.5-1.4 3-1.4 1.5 1.4 3 1.4 1.5-1.4 3-1.4 1.5 1.4 3 1.4M3 18c1.5 0 1.5-1.4 3-1.4s1.5 1.4 3 1.4 1.5-1.4 3-1.4 1.5 1.4 3 1.4 1.5-1.4 3-1.4 1.5 1.4 3 1.4" /></>,
  peak: <path d="M3 19L12 5l9 14zM9 19l3-5 3 5" />,
  falls: <path d="M5 20V6M9 20V4M13 20V7M17 20V4M21 20V6M3 20h18M3 4h18" />,
  pool: <><path d="M3 15c1.5 0 1.5-1.2 3-1.2s1.5 1.2 3 1.2 1.5-1.2 3-1.2 1.5 1.2 3 1.2 1.5-1.2 3-1.2" /><path d="M3 19c1.5 0 1.5-1.2 3-1.2s1.5 1.2 3 1.2 1.5-1.2 3-1.2 1.5 1.2 3 1.2 1.5-1.2 3-1.2M8 12V6a2 2 0 0 1 4 0M14 12V6a2 2 0 0 1 4 0" /></>,
  river: <><path d="M3 19l6-10 4 6 2-3 6 7z" /><path d="M16 6.5h.01" /></>,
  meals: <><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1.5-3 4-3 7v3h3zM17 13v8" /></>,
  breakfast: <><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM16 10h2a2.5 2.5 0 0 1 0 5h-2M8 3v3M12 3v3" /></>,
  jungle: <><path d="M12 21v-7M12 14c-4 0-6-3-6-7 4 0 6 3 6 7zM12 17c3 0 5-2 5-5-3 0-5 2-5 5z" /></>,
};
function TierIcon({ name }: { name: string }) {
  return (
    <svg className="ti" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON_PATHS[name]}</svg>
  );
}

// Soft nature shapes behind the Activities panel: a leafy branch top right, a few birds, a leaf at the left (decoration only).
// The branch is a curved stem with leaves along it, alternating sides, smaller toward the tip, and one leaf at the tip.
const r1 = (n: number) => Math.round(n * 10) / 10;
function branchLeaves() {
  const P0 = [300, -6], C = [200, 22], P1 = [104, 156];
  const at = (t: number) => {
    const x = (1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * C[0] + t ** 2 * P1[0];
    const y = (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * C[1] + t ** 2 * P1[1];
    const dx = 2 * (1 - t) * (C[0] - P0[0]) + 2 * t * (P1[0] - C[0]);
    const dy = 2 * (1 - t) * (C[1] - P0[1]) + 2 * t * (P1[1] - C[1]);
    return { x, y, deg: (Math.atan2(dy, dx) * 180) / Math.PI };
  };
  const ts = [0.1, 0.2, 0.3, 0.41, 0.52, 0.63, 0.75, 0.87];
  const out = ts.map((t, i) => {
    const q = at(t);
    return { x: r1(q.x), y: r1(q.y), rot: r1(q.deg + (i % 2 ? 52 : -52)), k: r1(1.05 - i * 0.07) };
  });
  const tip = at(1);
  out.push({ x: r1(tip.x), y: r1(tip.y), rot: r1(tip.deg), k: 0.6 });
  return out;
}
function ActDeco() {
  const leaf = 'M0 0C12-13 38-13 54 0 38 13 12 13 0 0z';
  return (
    <>
      <svg className="act-deco act-branch" viewBox="0 0 300 190" aria-hidden="true">
        <path d="M300-6Q200 22 104 156" fill="none" stroke="#6f8c5e" strokeWidth="2.4" strokeLinecap="round" opacity=".7" />
        <g opacity=".5">
          {branchLeaves().map((l, i) => (
            <g key={i} transform={`translate(${l.x} ${l.y}) rotate(${l.rot}) scale(${l.k})`}>
              <path d={leaf} fill="#86a56f" />
              <path d="M2 0H50" stroke="#e9f0df" strokeWidth="1.2" strokeLinecap="round" opacity=".8" />
            </g>
          ))}
        </g>
      </svg>
      <svg className="act-deco act-birds" viewBox="0 0 120 50" aria-hidden="true">
        <path d="M4 20q9-9 18 0q9-9 18 0M62 8q7-7 14 0q7-7 14 0M84 36q6-6 12 0q6-6 12 0" fill="none" stroke="#5b6b52" strokeWidth="1.6" strokeLinecap="round" opacity=".6" />
      </svg>
      <svg className="act-deco act-leaf" viewBox="0 0 90 160" aria-hidden="true">
        <g opacity=".5" fill="#6f8f5f">
          {[[8, 40, -70, 1.1], [4, 80, -40, 1.2], [10, 118, -15, 1]].map(([x, y, rot, k], i) => (
            <path key={i} d={leaf} transform={`translate(${x} ${y}) rotate(${rot}) scale(${k})`} />
          ))}
        </g>
      </svg>
    </>
  );
}

/** The four home sections below "All stays". `stats` gives, per tier key, how many live stays fall in its price range and the
 *  lowest price (rupees a night), counted on the page from the same live list. */
export function HomeSections({ stats }: { stats: Record<string, Stat> }) {
  return (
    <>
      <section className="home-sec tiers-band" aria-labelledby="tiers-h">
        <p className="tiers-eyebrow"><span>Stays at Dandeli</span></p>
        <h2 id="tiers-h" className="home-h">Luxury <span className="amp">&amp;</span> premium stays</h2>
        <p className="home-sub">Handpicked stays for a special trip.</p>
        <div className="tiers">
          {tiers.map((t) => {
            const s = stats[t.key] ?? { count: 0, from: null };
            const qs = new URLSearchParams({ pmin: String(t.minPrice), ...(t.maxPrice ? { pmax: String(t.maxPrice) } : {}) });
            return (
              <article key={t.key} className={`tier tier-${t.key}`}>
                <div className="tier-card">
                  <TierSlider photos={t.photos} label={`${t.title} photos`} />
                  <span className="tier-tag"><TierIcon name="bed" />{t.title}</span>
                  <div className="tier-cap">
                    <div>
                      <h3>{t.title}</h3>
                      <p className="tier-line">{t.line}</p>
                      {s.count > 0 && s.from !== null && (
                        <p className="tier-price">From <strong>₹{s.from.toLocaleString('en-IN')}</strong> a night · {s.count} {s.count === 1 ? 'stay' : 'stays'}</p>
                      )}
                    </div>
                    <a className="tier-go" href={`/?${qs}#stays`} aria-label={t.button}><TierIcon name="arrow" /></a>
                  </div>
                </div>
                <ul className="tier-chips" aria-label={`${t.title} highlights`}>
                  {t.chips.map((c) => <li key={c.label}><TierIcon name={c.icon} />{c.label}</li>)}
                </ul>
              </article>
            );
          })}
        </div>
        <div className="tiers-cta">
          <a className="tiers-btn" href="#stays">Explore stays <TierIcon name="arrow" /></a>
        </div>
      </section>

      <section className="home-sec act-band" aria-labelledby="act-h">
        <ActDeco />
        <div className="act-in">
        <p className="act-eyebrow">Explore Dandeli</p>
        <h2 id="act-h" className="home-h">Things to do in <em>Dandeli</em></h2>
        <p className="home-sub">Adventure on the Kali and quiet days in the jungle.</p>
        <StayCarousel label="Things to do in Dandeli" className="sc-act" bars>
          {activities.map((a) => {
            const ask = brand.whatsappNumber
              ? `https://wa.me/${brand.whatsappNumber}?text=${encodeURIComponent(`Hi ${brand.name}, I would like to know about ${a.name} in Dandeli.`)}`
              : '/contact';
            return (
              <article key={a.name} className="act">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={a.photo} alt="" loading="lazy" decoding="async" />
                <span className="act-tag"><TierIcon name={a.icon} />{a.tag}</span>
                <div className="act-text">
                  <div>
                    <h3>{a.name}</h3>
                    <p>{a.line}</p>
                  </div>
                  <a className="act-go" href={ask} aria-label={`Ask about ${a.name}`}><TierIcon name="arrow" /></a>
                </div>
              </article>
            );
          })}
        </StayCarousel>
        </div>
      </section>

      <section className="home-sec" aria-labelledby="why-h">
        <p className="why-eyebrow"><span>Why Tripjeeo</span></p>
        <h2 id="why-h" className="home-h">Why book with <em>us</em></h2>
        <p className="home-sub why-sub">Everything you need for a calm, stress-free stay in Dandeli.</p>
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

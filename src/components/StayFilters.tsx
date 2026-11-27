'use client';

import { useState } from 'react';
import { Dropdown } from '@/components/Dropdown';
import { Ico } from '@/components/Ico';
import { PriceRange } from '@/components/PriceRange';
import { TAG_FILTERS } from '@/lib/stayTags';

type Props = {
  /** Sort menu shown beside the Filters button. */
  sort?: React.ReactNode;
  /** Search to keep while filtering (dates, guests, destination). */
  keep: Record<string, string>;
  places: string[];
  place: string;
  /** Price slider bounds (cheapest / dearest per night) and current selection, in rupees. */
  price: { lo: number; hi: number; min: number; max: number; on: boolean };
  avail: string;
  dated: boolean;
  /** Heading shown on the left of the Filters button. */
  title: string;
  /** Same page with every filter removed. */
  clearHref: string;
  /** Amenity chips to offer, and the ones switched on. */
  tagsOffered: string[];
  tags: string[];
};

/** Filter bar above the stay list. A GET form: nothing changes until "Apply filters"; then the filters go in the URL. */
export function StayFilters({ keep, places, place, price, avail, dated, title, clearHref, tagsOffered, tags, sort }: Props) {
  const active = [place, price.on, avail].filter(Boolean).length + tags.length;
  // Always closed on load, so after "Apply filters" the bar folds away; the count on the button shows what is on.
  const [open, setOpen] = useState(false);

  return (
    <>
    <div className="stays-head">
      <h2>{title}</h2>
      <div className="stays-tools">
      {sort}
      <button type="button" className={`filter-btn${open ? ' on' : ''}`} aria-expanded={open} aria-controls="stay-filters" onClick={() => setOpen(!open)}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4h12M4.5 8h7M7 12h2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        Filters{active > 0 && <span className="filter-count">{active}</span>}
      </button>
      </div>
    </div>
    <div className={`filters-wrap${open ? ' open' : ''}`}>
    <form id="stay-filters" action="/#stays" method="get" className="filters" aria-label="Filter stays" inert={!open}>
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div>
        <span id="f-place-l" className="filters-l">Place</span>
        <Dropdown id="f-place" name="place" ariaLabelledBy="f-place-l" defaultValue={place}
          options={[{ value: '', label: 'All places' }, ...places.map((p) => ({ value: p, label: p }))]} />
      </div>
      <div>
        <span className="filters-l">Price per night</span>
        {price.hi > price.lo ? (
          <PriceRange lo={price.lo} hi={price.hi} min={price.min} max={price.max} />
        ) : (
          <div className="filters-note">All stays are the same price</div>
        )}
      </div>
      <div>
        <span id="f-avail-l" className="filters-l">Availability</span>
        {dated ? (
          <Dropdown id="f-avail" name="avail" ariaLabelledBy="f-avail-l" defaultValue={avail}
            options={[{ value: '', label: 'Show all' }, { value: 'free', label: 'Only free stays' }]} />
        ) : (
          <div className="filters-note">Pick dates above to see what’s free</div>
        )}
      </div>
      {tagsOffered.length > 0 && (
        <fieldset className="filters-tags">
          <legend className="filters-l">Amenities</legend>
          {TAG_FILTERS.filter((t) => tagsOffered.includes(t.key)).map((t) => (
            <label key={t.key} className="chip">
              <input type="checkbox" name="tag" value={t.key} defaultChecked={tags.includes(t.key)} />
              <span><Ico name={t.icon} size={18} /> {t.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="filters-apply">
        {/* Goes back to the list with no filters (dates, guests and destination are kept). */}
        <a className="btn btn-ghost" href={clearHref}>Clear filters</a>
        <button className="btn" type="submit">Apply filters</button>
      </div>
    </form>
    </div>
    </>
  );
}

'use client';

import { useRef } from 'react';
import { amenityIcon, groupOffers } from '@/lib/stayTags';
import { Ico } from '@/components/Ico';
import { TagList } from '@/components/TagList';

/** "What this place offers": a short mix from every group, and "Show all N" opens the full grouped list. */
export function Offers({ tags, top = 10 }: { tags: string[]; top?: number }) {
  const dlg = useRef<HTMLDialogElement>(null);
  const groups = groupOffers(tags);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  // Take one from each group in turn (food, room, outdoors…) so the short list shows a bit of everything.
  const picks: string[] = [];
  for (let i = 0; picks.length < top; i++) {
    const row = groups.map((g) => g.items[i]).filter(Boolean);
    if (row.length === 0) break;
    picks.push(...row.slice(0, top - picks.length));
  }

  return (
    <>
      <ul className="offers-top">
        {picks.map((t) => (
          <li key={t}><span className="am-icon" aria-hidden="true"><Ico name={amenityIcon(t)} /></span>{t}</li>
        ))}
      </ul>
      {total > picks.length && (
        <button type="button" className="btn btn-ghost offers-all" onClick={() => dlg.current?.showModal()}>
          Show all {total} amenities
        </button>
      )}
      <dialog ref={dlg} className="offers-dlg" aria-label="What this place offers"
        onClick={(e) => { if (e.target === dlg.current) dlg.current.close(); }}>
        <div className="offers-dlg-head">
          <h2>What this place offers</h2>
          <button type="button" className="lb-close dark" onClick={() => dlg.current?.close()} aria-label="Close">✕</button>
        </div>
        <TagList tags={tags} />
      </dialog>
    </>
  );
}

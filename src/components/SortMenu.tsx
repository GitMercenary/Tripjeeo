'use client';

import { useRouter } from 'next/navigation';
import { Dropdown } from '@/components/Dropdown';

export const SORTS = [
  { value: 'rec', label: 'Recommended' },
  { value: 'low', label: 'Price: low to high' },
  { value: 'high', label: 'Price: high to low' },
];

/** Sort the stay list. `base` is the current query without `sort`; picking an option reloads the list at once. */
export function SortMenu({ base, sort }: { base: string; sort: string }) {
  const router = useRouter();
  return (
    <div className="sort-menu">
      <span id="sort-lbl" className="sort-lbl">Sort</span>
      <Dropdown id="sort" name="sort" ariaLabelledBy="sort-lbl" options={SORTS} defaultValue={sort}
        onChange={(v) => {
          const p = new URLSearchParams(base);
          if (v === 'rec') p.delete('sort'); else p.set('sort', v);
          const qs = p.toString();
          router.push(`/${qs ? `?${qs}` : ''}#stays`, { scroll: false });
        }} />
    </div>
  );
}

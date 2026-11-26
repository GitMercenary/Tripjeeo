import { todayIST, addDays, MAX_BOOK_AHEAD_DAYS } from '@/lib/dates';
import { Dropdown } from '@/components/Dropdown';
import { GuestPicker } from '@/components/GuestPicker';
import { DateField } from '@/components/DateField';

type Props = {
  action: string;
  in: string | null;
  out: string | null;
  adults: number;
  childCount: number;
  compact?: boolean;
  /** Destinations to offer (home page only). Without it the form has no Destination field. */
  areas?: string[];
  area?: string | null;
  /** For a button outside the form ("Search anyway"). */
  id?: string;
  submitLabel?: string;
};

// Plain HTML form (GET): works with no JavaScript, keeps the search in the URL so it can be shared.
export function SearchForm({ action, in: checkIn, out: checkOut, adults, childCount, compact, areas, area, id, submitLabel = 'Search' }: Props) {
  const today = todayIST();
  const dest = areas && areas.length > 0;
  return (
    <form id={id} action={action} method="get" className={`${compact ? '' : 'card '}search${dest ? ' has-dest' : ''}`} role="search">
      {dest && (
        <div className="f-dest">
          <label id="area-l" htmlFor="area">Destination</label>
          <Dropdown id="area" name="area" ariaLabelledBy="area-l" defaultValue={area ?? ''}
            options={[{ value: '', label: 'Dandeli' }, ...areas.map((a) => ({ value: a, label: a }))]} />
        </div>
      )}
      <div>
        <label htmlFor="in">Check in</label>
        <DateField id="in" name="in" min={today} max={addDays(today, MAX_BOOK_AHEAD_DAYS)} defaultValue={checkIn ?? ''} />
      </div>
      <div>
        <label htmlFor="out">Check out</label>
        <DateField id="out" name="out" min={addDays(today, 1)} max={addDays(today, MAX_BOOK_AHEAD_DAYS + 1)} defaultValue={checkOut ?? ''} />
      </div>
      <div className="f-guests">
        <label id="guests-l" htmlFor="guests">Guests</label>
        <GuestPicker adultCount={adults} childCount={childCount} />
      </div>
      <button className="btn" type="submit">{submitLabel}</button>
    </form>
  );
}

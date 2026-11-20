import { todayIST, addDays, MAX_GUESTS } from '@/lib/dates';

type Props = { action: string; in: string | null; out: string | null; guests: number; compact?: boolean };

// Plain HTML form (GET): works with no JavaScript, keeps the search in the URL so it can be shared.
export function SearchForm({ action, in: checkIn, out: checkOut, guests, compact }: Props) {
  const today = todayIST();
  return (
    <form action={action} method="get" className={compact ? 'search' : 'card search'} role="search">
      <div>
        <label htmlFor="in">Check in</label>
        <input id="in" type="date" name="in" min={today} max={addDays(today, 365)} defaultValue={checkIn ?? ''} required />
      </div>
      <div>
        <label htmlFor="out">Check out</label>
        <input id="out" type="date" name="out" min={addDays(today, 1)} max={addDays(today, 366)} defaultValue={checkOut ?? ''} required />
      </div>
      <div className="f-guests">
        <label htmlFor="guests">Guests</label>
        <select id="guests" name="guests" defaultValue={String(guests)}>
          {Array.from({ length: MAX_GUESTS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>{n} {n === 1 ? 'guest' : 'guests'}</option>
          ))}
        </select>
      </div>
      <button className="btn" type="submit">Search</button>
    </form>
  );
}

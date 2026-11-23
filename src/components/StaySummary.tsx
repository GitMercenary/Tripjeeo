import type { ReactNode } from 'react';
import { formatDay, formatDayYear, formatTime } from '@/lib/dates';

type Hotel = { name: string; area: string | null; check_in_time: string; check_out_time: string; cancellation_policy: string | null };

/** The side card on checkout and booking pages: stay, dates, rows (rooms, guests…), total, cancellation policy. */
export function StaySummary({ hotel, checkIn, checkOut, withYear = false, children, extra, totalLabel, total }: {
  hotel: Hotel; checkIn: string; checkOut: string; withYear?: boolean;
  children: ReactNode; extra?: ReactNode; totalLabel: string; total: string;
}) {
  const day = withYear ? formatDayYear : formatDay;
  return (
    <aside className="card summary">
      <strong>{hotel.name}</strong>
      <div className="mute small" style={{ marginBottom: 10 }}>{hotel.area}</div>
      <dl>
        <dt>Check in</dt><dd>{day(checkIn)}, from {formatTime(hotel.check_in_time)}</dd>
        <dt>Check out</dt><dd>{day(checkOut)}, by {formatTime(hotel.check_out_time)}</dd>
        {children}
      </dl>
      {extra}
      <div className="total"><span>{totalLabel}</span><span>{total}</span></div>
      <p className="mute small" style={{ marginBottom: 0 }}>{hotel.cancellation_policy}</p>
    </aside>
  );
}

/** One label/value pair inside a <dl>. */
export function Row({ label, value }: { label: string; value: ReactNode }) {
  return (<><dt>{label}</dt><dd>{value}</dd></>);
}

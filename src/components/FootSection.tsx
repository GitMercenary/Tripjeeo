'use client';
import { useId, useState, useSyncExternalStore } from 'react';

const PHONE = '(max-width:599px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/**
 * One footer column (Explore, Help, Policies). Wide screens: a plain heading and its list. Phones (under 600px): the
 * heading becomes a real button that opens and closes the list (accordion, aria-expanded). The server renders the wide
 * version; the CSS already hides closed lists on phones, so nothing jumps when the buttons arrive.
 */
export function FootSection({ title, open: start = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const phone = useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
  const [open, setOpen] = useState(start);
  const id = useId();
  return (
    <section className="foot-sec" data-open={open || undefined} aria-labelledby={`${id}-h`}>
      <h2 className="foot-h" id={`${id}-h`}>
        {phone ? (
          <button type="button" className="foot-toggle" aria-expanded={open} aria-controls={`${id}-p`} onClick={() => setOpen((o) => !o)}>
            {title}
            <span className="foot-sign" aria-hidden="true" />
          </button>
        ) : title}
      </h2>
      <div className="foot-panel" id={`${id}-p`}>
        <div className="foot-panel-in">{children}</div>
      </div>
    </section>
  );
}

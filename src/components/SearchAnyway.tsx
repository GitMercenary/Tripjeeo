'use client';
import { useEffect, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { glideTo } from '@/components/SmoothAnchors';

/**
 * "Dates not decided? Search anyway": sends the search form without its dates (destination and guests are kept),
 * then glides down to the list of stays. Works without JavaScript too: formNoValidate skips the "pick a date" check,
 * empty dates mean "no dates", and the page simply opens at #stays.
 */
export function SearchAnyway({ form }: { form: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const waiting = useRef(false);

  // The new results are on screen: glide to them.
  useEffect(() => {
    if (!pending && waiting.current) { waiting.current = false; glideTo('#stays', true); }
  }, [pending]);

  const onClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    const f = e.currentTarget.form;
    if (!f) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // Same fields the form would send, minus the dates.
    const q = new URLSearchParams();
    new FormData(f).forEach((v, k) => {
      const el = f.elements.namedItem(k);
      const isDate = el instanceof HTMLInputElement && el.type === 'date';
      if (!isDate && typeof v === 'string' && v !== '') q.append(k, v);
    });
    e.preventDefault();
    waiting.current = true;
    start(() => router.push(`/${q.toString() ? `?${q}` : ''}`, { scroll: false }));
  };
  return (
    <button type="submit" form={form} formNoValidate formAction="/#stays" className="linkish" onClick={onClick}>
      Dates not decided? Search anyway
    </button>
  );
}

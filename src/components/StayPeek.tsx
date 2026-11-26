'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const DWELL = 1500; // ms the mouse must rest on a resort before the bigger view opens
const EARLY = 300; // the details are fetched this long after the mouse arrives, so they are ready by 1.5 s
const MARGIN = 32; // how far outside the bigger view the mouse can go before it closes

type Info = { name: string; area: string | null; note: string; about: string; amenities: string[] };
type Open = { href: string; img: string | null; name: string; card: DOMRect };

// Hover preview for the "All stays" cards (mouse only). Rest the mouse on a resort for 1.5 seconds and a bigger view
// opens over a blurred page: a larger photo on the left, location and about on the right. It closes when the mouse
// leaves it, on Escape, on scroll or on a click outside; a click on it opens the stay.
export function StayPeek() {
  const router = useRouter();
  const [open, setOpen] = useState<Open | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ox: number; oy: number } | null>(null);
  const panel = useRef<HTMLAnchorElement>(null);
  const cache = useRef(new Map<string, Info>());

  // 1. Watch the cards: start a timer when the mouse arrives, cancel it when it leaves or the page moves.
  useEffect(() => {
    if (!window.matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    let timer = 0;
    let early = 0;
    let ctl: AbortController | null = null;
    const cancel = () => { clearTimeout(timer); clearTimeout(early); ctl?.abort(); ctl = null; };
    const cardOf = (t: EventTarget | null) => (t as Element | null)?.closest?.('#stays .grid > .stay-wrap') as HTMLElement | null;

    const load = (slug: string) => {
      if (cache.current.has(slug)) return;
      ctl = new AbortController();
      fetch(`/api/stay-peek?slug=${encodeURIComponent(slug)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: Info | null) => { if (d) cache.current.set(slug, d); })
        .catch(() => {});
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const card = cardOf(e.target);
      if (!card || card.contains(e.relatedTarget as Node | null)) return; // moving inside the same card: keep counting
      cancel();
      const a = card.querySelector<HTMLAnchorElement>('a.stay');
      const slug = a?.getAttribute('href')?.match(/\/stay\/([a-z0-9-]+)/)?.[1];
      if (!a || !slug) return;
      early = window.setTimeout(() => load(slug), EARLY);
      timer = window.setTimeout(() => {
        const img = card.querySelector<HTMLImageElement>('.thumb img')?.currentSrc || card.querySelector<HTMLImageElement>('.thumb img')?.src || null;
        const name = card.querySelector('h3')?.textContent ?? '';
        setInfo(cache.current.get(slug) ?? null);
        setPos(null);
        setOpen({ href: a.href, img, name, card: card.getBoundingClientRect() });
        if (!cache.current.has(slug)) {
          load(slug); // slow connection: fill the right side in when it arrives
          const wait = window.setInterval(() => {
            const d = cache.current.get(slug);
            if (d) { setInfo(d); clearInterval(wait); }
          }, 150);
          window.setTimeout(() => clearInterval(wait), 8000);
        }
      }, DWELL);
    };
    const onOut = (e: PointerEvent) => {
      const card = cardOf(e.target);
      if (card && !card.contains(e.relatedTarget as Node | null)) cancel();
    };
    document.addEventListener('pointerover', onOver);
    document.addEventListener('pointerout', onOut);
    window.addEventListener('scroll', cancel, { passive: true });
    window.addEventListener('wheel', cancel, { passive: true });
    return () => {
      cancel();
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerout', onOut);
      window.removeEventListener('scroll', cancel);
      window.removeEventListener('wheel', cancel);
    };
  }, []);

  // 2. Place the bigger view over the card it came from, kept inside the screen, growing out of the card.
  useLayoutEffect(() => {
    if (!open || !panel.current) return;
    const w = panel.current.offsetWidth;
    const h = panel.current.offsetHeight;
    const cx = open.card.left + open.card.width / 2;
    const cy = open.card.top + open.card.height / 2;
    const left = Math.max(16, Math.min(window.innerWidth - w - 16, cx - w / 2));
    const top = Math.max(72, Math.min(window.innerHeight - h - 16, cy - h / 2));
    setPos({ left, top, ox: cx - left, oy: cy - top });
  }, [open, info]);

  // 3. Close: mouse leaves it, Escape, scroll, or a click outside (the click on the panel itself opens the stay).
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const onMove = (e: PointerEvent) => {
      const r = panel.current?.getBoundingClientRect();
      if (!r) return;
      if (e.clientX < r.left - MARGIN || e.clientX > r.right + MARGIN || e.clientY < r.top - MARGIN || e.clientY > r.bottom + MARGIN) close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, { passive: true });
    window.addEventListener('wheel', close, { passive: true });
    return () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close);
      window.removeEventListener('wheel', close);
    };
  }, [open]);

  if (!open) return null;
  return (
    <>
      <div className="peek-shade" aria-hidden="true" onClick={() => setOpen(null)} />
      <a ref={panel} href={open.href} className="peek" role="dialog" aria-label={open.name}
        data-ready={pos ? '1' : undefined}
        style={pos ? { left: pos.left, top: pos.top, transformOrigin: `${pos.ox}px ${pos.oy}px` } : { left: 0, top: 0, visibility: 'hidden' }}
        onClick={(e) => { if (!(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); router.push(open.href.replace(location.origin, '')); } }}>
        <div className="peek-img">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {open.img ? <img src={open.img} alt="" /> : <span className="peek-ph" />}
        </div>
        <div className="peek-info">
          <h3>{open.name}</h3>
          <p className="peek-h">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /><circle cx="12" cy="10" r="2.3" fill="currentColor" /></svg>
            Location
          </p>
          <p className="peek-loc">{info ? <><strong>{info.area ?? 'Dandeli'}</strong> · {info.note}</> : <span className="peek-skel" />}</p>
          <p className="peek-h">About</p>
          <p className="peek-about">{info ? info.about || 'Open the stay to see its rooms, photos and rules.' : <span className="peek-skel" />}</p>
          {info && info.amenities.length > 0 && (
            <ul className="peek-tags">{info.amenities.slice(0, 5).map((a) => <li key={a}>{a}</li>)}</ul>
          )}
          <span className="peek-go">View stay →</span>
        </div>
      </a>
    </>
  );
}

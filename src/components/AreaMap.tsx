'use client';

import { useEffect, useRef, useState } from 'react';
import 'leaflet/dist/leaflet.css';

type Props = { lat: number; lng: number; label: string };

// Red house on a white circle, drawn in SVG so no image files are needed.
const PIN = `<div class="house-pin"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M12 3 2.5 11h2.5v9h5.5v-6h3v6H19v-9h2.5z" fill="#e0384b"/></svg></div>`;

/** OpenStreetMap map (via Leaflet) with our own house pin on the resort's area, plus a full-screen button. */
export function AreaMap({ lat, lng, label }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<import('leaflet').Map | null>(null);
  const [full, setFull] = useState(false);

  useEffect(() => {
    let dead = false;
    import('leaflet').then((L) => {
      if (dead || !box.current) return;
      const m = L.map(box.current, { scrollWheelZoom: false }).setView([lat, lng], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      const icon = L.divIcon({ html: PIN, className: '', iconSize: [44, 44], iconAnchor: [22, 22] });
      L.marker([lat, lng], { icon, title: label, alt: label }).addTo(m);
      map.current = m;
    });
    return () => { dead = true; map.current?.remove(); map.current = null; };
  }, [lat, lng, label]);

  // After entering / leaving full screen: let the map redraw at its new size; wheel zoom only while full screen.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    setTimeout(() => m.invalidateSize(), 50);
    if (full) m.scrollWheelZoom.enable(); else m.scrollWheelZoom.disable();
    if (!full) return;
    // Esc closes the overlay (real browser full screen already closes itself on Esc).
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [full]);

  // Browser full screen when allowed; phones that refuse (iPhone) get a full-window overlay instead.
  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFull(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const enter = () => {
    setFull(true);
    wrap.current?.requestFullscreen?.().catch(() => { /* overlay fallback is already on */ });
  };
  const exit = () => {
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };

  return (
    <div ref={wrap} className={`map-wrap${full ? ' map-full' : ''}`}>
      <div ref={box} className="map-box" role="region" aria-label={`Map of ${label}`} />
      <button type="button" className="map-fs" onClick={full ? exit : enter} aria-label={full ? 'Exit full screen' : 'Full screen map'}>
        {full ? (
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        )}
        <span>{full ? 'Exit' : 'Full screen'}</span>
      </button>
    </div>
  );
}

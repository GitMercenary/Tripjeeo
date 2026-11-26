'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson } from '@/lib/postJson';
import type { AdminPhoto, AdminRate, AdminResort, AdminRoom } from '@/lib/adminResorts';

// Owner's editor for one resort (admin Resorts page). Each block saves on its own button; guests see a save at once.

const MESSAGES: Record<string, string> = {
  bad_name: 'The name must be 2 to 80 letters.',
  bad_status: 'Pick a status.',
  bad_count: 'Number of rooms must be 0 to 500.',
  bad_price: 'Check the prices: whole rupees, 0 or more.',
  duplicate_room: 'This resort already has a room with that name.',
  count_below_booked: 'Guests have already booked more of these rooms on some nights. Use a bigger number.',
  room_in_use: 'This room has bookings, so it can’t be deleted. Switch it off instead (untick “Guests can book it”).',
  invalid_dates: 'The last night must be on or after the first night.',
  offline: 'No connection. Try again.',
  forbidden: 'Only the owner can change resorts.',
};
const say = (e: unknown) => MESSAGES[e instanceof Error ? e.message : ''] ?? 'Could not save. Try again.';
const rupees = (p: number | null | undefined) => (p === null || p === undefined ? '' : String(Math.round(p / 100)));
const paise = (r: string) => (r.trim() === '' ? null : Math.round(Number(r) * 100));
const hhmm = (t: string | null) => (t ?? '').slice(0, 5);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const nice = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

async function save(body: Record<string, unknown>) {
  return postJson<{ ok: true; id: string | null }>('/api/admin/resorts', body);
}

/** Saved / error line under each block's button. */
function Status({ state }: { state: { kind: 'idle' | 'busy' | 'ok' | 'err'; msg?: string } }) {
  if (state.kind === 'ok') return <span className="ed-ok" role="status">Saved ✓</span>;
  if (state.kind === 'err') return <span className="ed-err" role="alert">{state.msg}</span>;
  return null;
}
type St = { kind: 'idle' | 'busy' | 'ok' | 'err'; msg?: string };

/** Photo list: upload, move left/right (the first one is the cover), remove. */
function Photos({ photos, onChange, label }: { photos: AdminPhoto[]; onChange: (p: AdminPhoto[]) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const move = (i: number, d: number) => {
    const p = [...photos];
    [p[i], p[i + d]] = [p[i + d], p[i]];
    onChange(p);
  };
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setErr(null);
    const added: AdminPhoto[] = [];
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append('file', f);
      try {
        const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
        const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!res.ok || !body.url) throw new Error(body.error ?? 'failed');
        added.push({ url: body.url, alt: null });
      } catch (e) {
        const m = e instanceof Error ? e.message : '';
        setErr(m === 'too_large' ? `${f.name} is bigger than 8 MB.` : m === 'not_an_image' ? `${f.name} is not a JPG, PNG or WebP photo.` : `${f.name} did not upload.`);
      }
    }
    if (added.length) onChange([...photos, ...added]);
    setBusy(false);
    if (input.current) input.current.value = '';
  }
  return (
    <div className="ed-photos">
      <ul>
        {photos.map((p, i) => (
          <li key={p.url + i}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" />
            {i === 0 && <span className="ed-cover">Cover</span>}
            <span className="ed-ph-btns">
              <button type="button" aria-label="Move left" disabled={i === 0} onClick={() => move(i, -1)}>←</button>
              <button type="button" aria-label="Move right" disabled={i === photos.length - 1} onClick={() => move(i, 1)}>→</button>
              <button type="button" aria-label="Remove photo" onClick={() => onChange(photos.filter((_, j) => j !== i))}>✕</button>
            </span>
          </li>
        ))}
        <li className="ed-ph-add">
          <button type="button" onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Uploading…' : '+ Add photos'}</button>
        </li>
      </ul>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label={label} onChange={(e) => upload(e.target.files)} />
      {err && <p className="ed-err small" role="alert">{err}</p>}
      <p className="small mute">JPG, PNG or WebP, up to 8 MB each. The first photo is the cover. Press Save to keep the changes.</p>
    </div>
  );
}

function Details({ r }: { r: AdminResort }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: r.name, status: r.status, area: r.area ?? '', address: r.address ?? '', description: r.description ?? '',
    check_in_time: hhmm(r.check_in_time), check_out_time: hhmm(r.check_out_time), amenities: r.amenities.join('\n'),
    cancellation_policy: r.cancellation_policy ?? '', house_rules: r.house_rules ?? '', contact_phone: r.contact_phone ?? '',
    maps_url: r.maps_url ?? '', lat: r.lat?.toString() ?? '', lng: r.lng?.toString() ?? '', commission_pct: String(r.commission_pct ?? 0),
  });
  const [photos, setPhotos] = useState<AdminPhoto[]>(r.photos ?? []);
  const [st, setSt] = useState<St>({ kind: 'idle' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setF({ ...f, [k]: e.target.value });
    setSt({ kind: 'idle' });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSt({ kind: 'busy' });
    try {
      await save({ action: 'save_resort', id: r.id, data: { ...f, amenities: f.amenities.split(/\n|,/).map((a) => a.trim()).filter(Boolean), photos } });
      setSt({ kind: 'ok' });
      router.refresh();
    } catch (err) {
      setSt({ kind: 'err', msg: say(err) });
    }
  }

  return (
    <form className="card ed-block" onSubmit={submit}>
      <h2>Resort details</h2>
      <div className="ed-grid">
        <div className="ed-wide"><label htmlFor="r-name">Name</label><input id="r-name" value={f.name} onChange={set('name')} maxLength={80} required /></div>
        <div>
          <label htmlFor="r-status">Shown to guests?</label>
          <select id="r-status" value={f.status} onChange={set('status')}>
            <option value="live">Live (bookable)</option>
            <option value="paused">Paused (not bookable)</option>
            <option value="hidden">Hidden</option>
            <option value="draft">Draft (not ready yet)</option>
          </select>
        </div>
        <div><label htmlFor="r-area">Area</label><input id="r-area" value={f.area} onChange={set('area')} placeholder="e.g. Ganeshgudi" maxLength={60} /></div>
        <div className="ed-wide"><label htmlFor="r-desc">About this place</label><textarea id="r-desc" rows={4} value={f.description} onChange={set('description')} maxLength={3000} /></div>
        <div><label htmlFor="r-in">Check-in time</label><input id="r-in" type="time" value={f.check_in_time} onChange={set('check_in_time')} /></div>
        <div><label htmlFor="r-out">Check-out time</label><input id="r-out" type="time" value={f.check_out_time} onChange={set('check_out_time')} /></div>
        <div className="ed-wide">
          <label htmlFor="r-am">What this place offers</label>
          <textarea id="r-am" rows={5} value={f.amenities} onChange={set('amenities')} placeholder={'One per line, e.g.\nWi-Fi\nParking\nBreakfast included'} />
        </div>
        <div className="ed-wide"><label htmlFor="r-cancel">Cancellation (shown to guests)</label><textarea id="r-cancel" rows={2} value={f.cancellation_policy} onChange={set('cancellation_policy')} maxLength={2000} /></div>
        <div className="ed-wide"><label htmlFor="r-rules">Good to know / house rules</label><textarea id="r-rules" rows={2} value={f.house_rules} onChange={set('house_rules')} maxLength={2000} /></div>
        <div className="ed-wide"><label htmlFor="r-addr">Full address (not shown on the website)</label><input id="r-addr" value={f.address} onChange={set('address')} maxLength={300} /></div>
        <div><label htmlFor="r-phone">Resort phone (never shown to guests)</label><input id="r-phone" value={f.contact_phone} onChange={set('contact_phone')} maxLength={20} inputMode="tel" /></div>
        <div><label htmlFor="r-maps">Google Maps link</label><input id="r-maps" value={f.maps_url} onChange={set('maps_url')} maxLength={500} /></div>
        <div><label htmlFor="r-lat">Map pin latitude</label><input id="r-lat" value={f.lat} onChange={set('lat')} inputMode="decimal" placeholder="15.24" /></div>
        <div><label htmlFor="r-lng">Map pin longitude</label><input id="r-lng" value={f.lng} onChange={set('lng')} inputMode="decimal" placeholder="74.59" /></div>
        <div><label htmlFor="r-com">Our commission %</label><input id="r-com" type="number" min={0} max={100} step="0.5" value={f.commission_pct} onChange={set('commission_pct')} /></div>
      </div>
      <h3>Resort photos</h3>
      <Photos photos={photos} onChange={(p) => { setPhotos(p); setSt({ kind: 'idle' }); }} label="Upload resort photos" />
      <div className="ed-actions">
        <button className="btn" disabled={st.kind === 'busy'}>{st.kind === 'busy' ? 'Saving…' : 'Save resort details'}</button>
        <Status state={st} />
      </div>
    </form>
  );
}

function Rates({ room }: { room: AdminRoom }) {
  const router = useRouter();
  const [f, setF] = useState({ from: '', last: '', price: '', label: '' });
  const [st, setSt] = useState<St>({ kind: 'idle' });
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setSt({ kind: 'busy' });
    try {
      await save({ action: 'save_rate', room: room.id, data: { from_date: f.from, to_date: f.last ? addDay(f.last, 1) : '', price_paise: paise(f.price), label: f.label } });
      setF({ from: '', last: '', price: '', label: '' });
      setSt({ kind: 'ok' });
      router.refresh();
    } catch (err) {
      setSt({ kind: 'err', msg: say(err) });
    }
  }
  async function remove(rate: AdminRate) {
    if (!confirm(`Remove the ${rate.label ?? 'season'} price?`)) return;
    try {
      await save({ action: 'delete_rate', id: rate.id });
      router.refresh();
    } catch (err) {
      setSt({ kind: 'err', msg: say(err) });
    }
  }
  return (
    <div className="ed-rates">
      <h4>Season prices <span className="mute small">(a different price a night for some dates, e.g. Christmas)</span></h4>
      {room.rates.length > 0 && (
        <ul>
          {room.rates.map((x) => (
            <li key={x.id}>
              <span><strong>₹{rupees(x.price_paise)}</strong> a night · {nice(x.from_date)} to {nice(addDay(x.to_date, -1))}{x.label ? ` · ${x.label}` : ''}</span>
              <button type="button" className="btn btn-ghost btn-small" onClick={() => remove(x)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="ed-rate-add" onSubmit={add}>
        <div><label htmlFor={`f-${room.id}`}>First night</label><input id={`f-${room.id}`} type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} required /></div>
        <div><label htmlFor={`l-${room.id}`}>Last night</label><input id={`l-${room.id}`} type="date" value={f.last} min={f.from || undefined} onChange={(e) => setF({ ...f, last: e.target.value })} required /></div>
        <div><label htmlFor={`p-${room.id}`}>Price a night (₹)</label><input id={`p-${room.id}`} type="number" min={0} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required /></div>
        <div><label htmlFor={`n-${room.id}`}>Name (optional)</label><input id={`n-${room.id}`} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="Peak season" maxLength={60} /></div>
        <div className="ed-rate-btn"><button className="btn btn-ghost btn-small" disabled={st.kind === 'busy'}>Add season price</button></div>
      </form>
      <Status state={st} />
    </div>
  );
}

function Room({ hotel, room, onDone }: { hotel: string; room: AdminRoom | null; onDone?: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    name: room?.name ?? '', room_count: String(room?.room_count ?? 1), max_guests: String(room?.max_guests ?? 2),
    weekday: rupees(room?.weekday_price_paise), weekend: rupees(room?.weekend_price_paise), extra: rupees(room?.extra_adult_paise ?? 0),
    meals: room?.meals ?? '', description: room?.description ?? '', is_active: room?.is_active ?? true,
  });
  const [photos, setPhotos] = useState<AdminPhoto[]>(room?.photos ?? []);
  const [st, setSt] = useState<St>({ kind: 'idle' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
    setSt({ kind: 'idle' });
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSt({ kind: 'busy' });
    try {
      await save({ action: 'save_room', hotel, id: room?.id ?? null, data: {
        name: f.name, room_count: Number(f.room_count), max_guests: Number(f.max_guests),
        weekday_price_paise: paise(f.weekday), weekend_price_paise: paise(f.weekend) ?? paise(f.weekday), extra_adult_paise: paise(f.extra) ?? 0,
        meals: f.meals, description: f.description, is_active: f.is_active, photos,
      } });
      setSt({ kind: 'ok' });
      onDone?.();
      router.refresh();
    } catch (err) {
      setSt({ kind: 'err', msg: say(err) });
    }
  }
  async function remove() {
    if (!room || !confirm(`Delete “${room.name}”? This can’t be undone.`)) return;
    try {
      await save({ action: 'delete_room', id: room.id });
      router.refresh();
    } catch (err) {
      setSt({ kind: 'err', msg: say(err) });
    }
  }

  const k = room?.id ?? 'new';
  return (
    <section className={`card ed-block ed-room${f.is_active ? '' : ' ed-off'}`}>
      <form onSubmit={submit}>
        <div className="ed-room-head">
          <h3>{room ? room.name : 'New room type'}</h3>
          <label className="ed-check"><input type="checkbox" checked={f.is_active} onChange={set('is_active')} /> Guests can book it</label>
        </div>
        <div className="ed-grid">
          <div className="ed-wide"><label htmlFor={`rn-${k}`}>Room name</label><input id={`rn-${k}`} value={f.name} onChange={set('name')} maxLength={80} required placeholder="e.g. River view cottage" /></div>
          <div><label htmlFor={`rc-${k}`}>How many of these rooms</label><input id={`rc-${k}`} type="number" min={0} max={500} value={f.room_count} onChange={set('room_count')} required /></div>
          <div><label htmlFor={`rg-${k}`}>Guests per room (max)</label><input id={`rg-${k}`} type="number" min={1} max={30} value={f.max_guests} onChange={set('max_guests')} required /></div>
          <div><label htmlFor={`rw-${k}`}>Price a night, Sun–Thu (₹)</label><input id={`rw-${k}`} type="number" min={0} value={f.weekday} onChange={set('weekday')} required /></div>
          <div><label htmlFor={`re-${k}`}>Price a night, Fri–Sat (₹)</label><input id={`re-${k}`} type="number" min={0} value={f.weekend} onChange={set('weekend')} placeholder="Same as Sun–Thu" /></div>
          <div><label htmlFor={`rx-${k}`}>Extra adult, a night (₹)</label><input id={`rx-${k}`} type="number" min={0} value={f.extra} onChange={set('extra')} /></div>
          <div><label htmlFor={`rm-${k}`}>Meals</label><input id={`rm-${k}`} value={f.meals} onChange={set('meals')} maxLength={80} placeholder="e.g. Breakfast included" /></div>
          <div className="ed-wide">
            <label htmlFor={`rd-${k}`}>Room details</label>
            <input id={`rd-${k}`} value={f.description} onChange={set('description')} maxLength={500} placeholder="1 king bed · 240 sq ft · Attached bathroom" />
            <p className="small mute">Separate each detail with a · dot; each shows as its own tag with an icon.</p>
          </div>
        </div>
        <h4>Room photos</h4>
        <Photos photos={photos} onChange={(p) => { setPhotos(p); setSt({ kind: 'idle' }); }} label={`Upload photos for ${f.name || 'the room'}`} />
        <div className="ed-actions">
          <button className="btn" disabled={st.kind === 'busy'}>{st.kind === 'busy' ? 'Saving…' : room ? 'Save room' : 'Add room'}</button>
          {!room && onDone && <button type="button" className="btn btn-ghost" onClick={onDone}>Cancel</button>}
          {room && !room.booked && <button type="button" className="btn btn-ghost ed-del" onClick={remove}>Delete room</button>}
          <Status state={st} />
        </div>
      </form>
      {room && <Rates room={room} />}
    </section>
  );
}

export function ResortEditor({ resort }: { resort: AdminResort }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  async function release() {
    if (!confirm('Give this resort back to the Google Sheet? The next Sync will overwrite everything here with the sheet’s values.')) return;
    await save({ action: 'release', id: resort.id }).catch(() => null);
    router.refresh();
  }
  return (
    <>
      <div className="res-head">
        <div>
          <h1>{resort.name}</h1>
          <p className="mute small">
            {resort.managed_on_site
              ? 'Edited on the website: the Google Sheet Sync no longer changes this resort.'
              : 'Comes from the Google Sheet. Saving here takes it over, and Sync will stop changing it.'}
          </p>
        </div>
        <div className="row-btns">
          {resort.status === 'live' && <a className="btn btn-ghost btn-small" href={`/stay/${resort.slug}`} target="_blank" rel="noopener noreferrer">View as a guest ↗</a>}
          {resort.managed_on_site && <button type="button" className="btn btn-ghost btn-small" onClick={release}>Give back to the sheet</button>}
        </div>
      </div>

      <Details key={`d-${resort.id}`} r={resort} />

      <h2 className="ed-rooms-h">Rooms and prices</h2>
      {resort.rooms.length === 0 && !adding && <p className="mute">No rooms yet. Add one so guests can book.</p>}
      {resort.rooms.map((rm) => <Room key={rm.id} hotel={resort.id} room={rm} />)}
      {adding
        ? <Room hotel={resort.id} room={null} onDone={() => setAdding(false)} />
        : <button type="button" className="btn" onClick={() => setAdding(true)}>+ Add a room type</button>}
    </>
  );
}

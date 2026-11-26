'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { postJson } from '@/lib/postJson';

/** "Add a resort": asks for the name only, creates it as a draft (hidden from guests) and opens its page. */
export function AddResort() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await postJson<{ id: string }>('/api/admin/resorts', { action: 'save_resort', id: null, data: { name, status: 'draft' } });
      router.push(`/admin/resorts/${r.id}`);
    } catch (err) {
      setError(err instanceof Error && err.message === 'bad_name' ? 'Give it a name of 2 to 80 letters.' : 'Could not add it. Try again.');
      setBusy(false);
    }
  }

  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>+ Add a resort</button>;
  return (
    <form className="res-add card" onSubmit={create}>
      <label htmlFor="new-resort">Name of the new resort</label>
      <input id="new-resort" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus />
      <p className="small mute">It starts as a draft, so guests don&apos;t see it until you set it to Live.</p>
      {error && <p className="small err" role="alert">{error}</p>}
      <div className="row-btns">
        <button className="btn btn-small" disabled={busy || name.trim().length < 2}>{busy ? 'Adding…' : 'Add and edit'}</button>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

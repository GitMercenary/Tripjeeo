import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createUserClient } from '@/lib/supabase/server';
import { isSupabaseConfigured, env } from '@/lib/env';
import { isOwner } from '@/lib/adminAuth';
import { syncStatus } from '@/lib/sync';
import { SyncPanel } from './SyncPanel';
import { SheetOwed } from './SheetOwed';
import { OWED_LIMIT, sheetOwed } from '@/lib/adminSheetOwed';

export const dynamic = 'force-dynamic';

// Owner's Overview: the sheet sync on top, then what needs attention.
export default async function AdminHome() {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const status = await syncStatus();
  const sheetId = env('GOOGLE_SHEET_ID');
  const owed = await sheetOwed();

  // Counts read with the owner's session → RLS decides what is visible. Not available in the local demo.
  let counts: { cancelAsks: number; attention: number; conflicts: number } | null = null;
  if (isSupabaseConfigured()) {
    const db = await createUserClient();
    const [a, b, c] = await Promise.all([
      db.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'cancel_requested'),
      db.from('bookings').select('id', { count: 'exact', head: true }).not('needs_attention', 'is', null),
      db.from('blocks').select('id', { count: 'exact', head: true }).eq('conflict', true).is('released_at', null),
    ]);
    counts = { cancelAsks: a.count ?? 0, attention: b.count ?? 0, conflicts: c.count ?? 0 };
  }

  return (
    <>
      <h1>Overview</h1>
      <SyncPanel last={status.last} lastOk={status.last_ok} demo={!sheetId}
        sheetUrl={sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}/edit` : null} />
      <SheetOwed rows={owed.rows} keySet={owed.keySet} error={owed.error} more={owed.rows.length >= OWED_LIMIT} />
      <p className="row-btns">
        <Link className="btn" href="/admin/bookings">Bookings</Link>
        <Link className="btn" href="/admin/today">Today</Link>
        <Link className="btn" href="/admin/availability">Availability</Link>
        <Link className="btn btn-ghost" href="/admin/messages">Messages (WhatsApp and email)</Link>
      </p>
      {counts && (
        <>
          <h2>Needs you</h2>
          <div className="grid">
            <div className="card"><strong>{counts.cancelAsks}</strong> cancel requests</div>
            <div className="card"><strong>{counts.attention}</strong> payments to check</div>
            <div className="card"><strong>{counts.conflicts}</strong> walk-in clashes</div>
          </div>
        </>
      )}
    </>
  );
}

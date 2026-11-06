import { createUserClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

// Skeleton of the owner's Overview. Reads with the owner's session → RLS decides what is visible.
export default async function AdminHome() {
  const db = await createUserClient();
  const [{ count: cancelAsks }, { count: attention }, { count: conflicts }] = await Promise.all([
    db.from('bookings').select('id', { count: 'exact', head: true }).eq('status', 'cancel_requested'),
    db.from('bookings').select('id', { count: 'exact', head: true }).not('needs_attention', 'is', null),
    db.from('blocks').select('id', { count: 'exact', head: true }).eq('conflict', true).is('released_at', null),
  ]);
  return (
    <>
      <h1>Needs you</h1>
      <div className="grid">
        <div className="card"><strong>{cancelAsks ?? 0}</strong> cancel requests</div>
        <div className="card"><strong>{attention ?? 0}</strong> payments to check</div>
        <div className="card"><strong>{conflicts ?? 0}</strong> walk-in clashes</div>
      </div>
      <p className="mute">[Skeleton: Bookings, Availability, Cancels &amp; refunds, Hotels &amp; rooms, Payouts, Team, Activity log come in the build phase.]</p>
    </>
  );
}

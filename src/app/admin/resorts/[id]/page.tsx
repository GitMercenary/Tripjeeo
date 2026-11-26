import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { isOwner } from '@/lib/adminAuth';
import { loadResort } from '@/lib/adminResorts';
import { isUuid } from '@/lib/validate';
import { ResortEditor } from './ResortEditor';

export const metadata = { title: 'Edit resort' };
export const dynamic = 'force-dynamic';

// The owner's own page for one resort: details, photos, rooms, prices and season prices.
export default async function EditResort({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isOwner())) redirect('/admin/login?why=no-access');
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const res = await loadResort(id);
  if (res.error) return <div className="card"><strong>Could not load this resort.</strong> {res.error}</div>;
  if (!res.data) notFound();
  const r = res.data;
  return (
    <>
      <p className="small"><Link href="/admin/resorts">← All resorts</Link></p>
      <ResortEditor resort={r} />
    </>
  );
}

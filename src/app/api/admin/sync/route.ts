// Owner-only: pull resorts + rooms from the Google Sheet into the catalog.
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isOwner } from '@/lib/adminAuth';
import { runSync } from '@/lib/sync';
import { forbiddenOrigin, sameOrigin } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// One sync at a time per server; a double click just waits for the same run.
const g = globalThis as unknown as { __sync?: ReturnType<typeof runSync> };

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  if (!(await isOwner())) return NextResponse.json({ ok: false, error: 'Only the owner can sync' }, { status: 403 });
  const run = (g.__sync ??= runSync().finally(() => { g.__sync = undefined; }));
  const res = await run;
  if (res.ok) revalidatePath('/', 'layout'); // guest pages show the new prices / resorts straight away
  return NextResponse.json(res, { status: res.ok ? 200 : 502 });
}

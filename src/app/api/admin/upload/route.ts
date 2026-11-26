// Owner-only photo upload for resorts and rooms. Returns { url } to put in the photo list.
// Production (Supabase): the public Storage bucket "resort-photos" (made by migration 0029).
// Local demo: saved under public/uploads/resorts/ so the dev server can show it.
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isOwner } from '@/lib/adminAuth';
import { dbMode } from '@/lib/db';
import { createServiceClient } from '@/lib/supabase/server';
import { forbiddenOrigin, sameOrigin } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX = 8 * 1024 * 1024;
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// The first bytes of the file must really be a JPEG, PNG or WebP (the browser's type can be anything).
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbiddenOrigin();
  if (!(await isOwner())) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (Number(req.headers.get('content-length') ?? '0') > MAX + 64 * 1024) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'bad_request' }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) return NextResponse.json({ error: 'not_an_image' }, { status: 415 });
  const name = `${randomUUID()}.${TYPES[type]}`;

  const mode = dbMode();
  if (mode === 'supabase') {
    const store = createServiceClient().storage.from('resort-photos');
    const { error } = await store.upload(name, bytes, { contentType: type, cacheControl: '31536000', upsert: false });
    if (error) {
      console.error('[admin/upload]', error.message);
      return NextResponse.json({ error: 'upload_failed' }, { status: 502 });
    }
    return NextResponse.json({ url: store.getPublicUrl(name).data.publicUrl });
  }
  if (mode === 'local') {
    const dir = join(/* turbopackIgnore: true */ process.cwd(), 'public', 'uploads', 'resorts');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), bytes);
    return NextResponse.json({ url: `/uploads/resorts/${name}` });
  }
  return NextResponse.json({ error: 'not_connected' }, { status: 503 });
}

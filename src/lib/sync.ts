import 'server-only';
import { rpc } from '@/lib/db';
import { loadSheet } from '@/lib/sheet';

export type SyncRun = { ok: boolean; at: string; source: string | null; hotels: number; rooms: number; hidden: number; message: string | null };
export type SyncStatus = { last: SyncRun | null; last_ok: SyncRun | null };

/** Reads the Google Sheet and writes it to the catalog in one transaction. Every attempt is logged in sync_runs. */
export async function runSync(): Promise<{ ok: true; run: SyncRun } | { ok: false; error: string }> {
  let source = 'google-sheet';
  try {
    const sheet = await loadSheet();
    source = sheet.source;
    if (!sheet.hotels.length) throw new Error(sheet.warnings[0] ?? 'The Resorts tab is empty');
    const message = sheet.warnings.length ? `Skipped ${sheet.warnings.length} row(s): ${sheet.warnings.join(' · ')}` : null;
    const res = await rpc<SyncRun>('sync_catalog', { p_hotels: sheet.hotels, p_rooms: sheet.rooms, p_source: sheet.source, p_message: message });
    if (res.error || !res.data) throw new Error(res.error ?? 'Sync returned nothing');
    return { ok: true, run: res.data };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await rpc('log_sync_failure', { p_source: source, p_message: error });
    return { ok: false, error };
  }
}

export async function syncStatus(): Promise<SyncStatus> {
  const res = await rpc<SyncStatus>('sync_status');
  return res.data ?? { last: null, last_ok: null };
}

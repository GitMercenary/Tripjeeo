import 'server-only';
import { rpc } from '@/lib/db';
import { loadSheet, warningsMessage } from '@/lib/sheet';
import { loadAvailability } from '@/lib/availability';
import { sheetWriteProblems, writeOnlineBookings } from '@/lib/sheetWrite';

export type SyncRun = { ok: boolean; at: string; source: string | null; hotels: number; rooms: number; hidden: number; message: string | null };
export type SyncStatus = { last: SyncRun | null; last_ok: SyncRun | null };

/** Reads the Google Sheet and writes it to the catalog in one transaction. Every attempt is logged in sync_runs. */
export async function runSync(): Promise<{ ok: true; run: SyncRun } | { ok: false; error: string }> {
  let source = 'google-sheet';
  try {
    const sheet = await loadSheet();
    source = sheet.source;
    if (!sheet.hotels.length) throw new Error(sheet.warnings[0] ?? 'The Resorts tab is empty');
    // A room or live hotel that has bookings can't leave the sheet: a rename looks the same as a removal, and the
    // new room would start with no bookings (double booking). To stop selling, set active to no / the hotel to hidden.
    const gone = await rpc<{ kind: string; resort: string; room: string | null; bookings: number; night: string }[]>('sync_removal_conflicts',
      { p_hotels: sheet.hotels, p_rooms: sheet.rooms, p_keep: sheet.keep });
    if (gone.error) throw new Error(gone.error);
    if (gone.data?.length) {
      throw new Error('Nothing was changed. ' + gone.data.map((g) => g.kind === 'hotel'
        ? `${g.resort}: not in the Resorts tab any more, but it has ${g.bookings} booking${g.bookings === 1 ? '' : 's'} from ${g.night}`
        : `${g.resort}, ${g.room}: not in the Rooms tab any more (or its name changed), but it has ${g.bookings} booking${g.bookings === 1 ? '' : 's'} from ${g.night}`).join(' · ')
        + '. To stop selling it, set "active" to no in the Rooms tab (or the status to hidden in the Resorts tab) instead of deleting or renaming the row, and sync again.');
    }
    // Never let the sheet drop a room count below rooms guests have already booked.
    const clash = await rpc<{ resort: string; room: string; sheet: number; booked: number; night: string }[]>('sync_room_conflicts', { p_rooms: sheet.rooms });
    if (clash.error) throw new Error(clash.error);
    if (clash.data?.length) {
      throw new Error('Nothing was changed. ' + clash.data.map((c) => `${c.resort}, ${c.room}: the sheet says ${c.sheet} rooms but ${c.booked} are already booked on ${c.night}`).join(' · ') + '. Fix the room count in the sheet and sync again.');
    }
    // Rooms the hotels marked as taken in their own month sheets (walk-ins, agents, maintenance).
    // First write the online bookings still owed to the hotels' sheets (retries what failed before).
    await writeOnlineBookings(50);
    const avail = await loadAvailability(sheet);
    const message = warningsMessage([...sheet.warnings, ...avail.warnings, ...(await sheetWriteProblems())]);
    const res = await rpc<SyncRun>('sync_all', {
      p_hotels: sheet.hotels, p_rooms: sheet.rooms, p_taken: avail.taken, p_replace: avail.replace, p_sheets: avail.sheets,
      p_source: sheet.source, p_message: message, p_keep: sheet.keep,
    });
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

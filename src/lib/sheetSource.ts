// Where the owner's sheet is read from. Pure (no imports), so tests can check it directly.
// Only two ways: the Google key (private sheet, shared with the key's email) or the local demo CSVs.
// There is no "Anyone with the link" reading: without the key, the sync stops with a clear message.

export type SheetSource = { kind: 'google'; id: string; rawKey: string } | { kind: 'demo' };

export function sheetSource(id: string | undefined, rawKey: string | undefined, liveSite: boolean): SheetSource {
  if (id) {
    if (!/^[\w-]{20,}$/.test(id)) throw new Error('GOOGLE_SHEET_ID looks wrong: use the long id from the sheet link');
    if (!rawKey) throw new Error('Google key is not set in Vercel (GOOGLE_SERVICE_ACCOUNT_KEY). Ask Arsalan to add it. Nothing was changed.');
    return { kind: 'google', id, rawKey };
  }
  if (liveSite) throw new Error('GOOGLE_SHEET_ID is not set');
  return { kind: 'demo' };
}

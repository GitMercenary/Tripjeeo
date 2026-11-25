import { createSign } from 'node:crypto';

/**
 * Google Sheets with the service account ("robot") key. No Google package: the sign-in is a small signed token (JWT, RS256).
 * The key is the JSON file from Google Cloud, pasted whole into GOOGLE_SERVICE_ACCOUNT_KEY. It is never logged or returned:
 * every error below is a plain sentence without the key in it.
 * Each hotel shares its sheet with the robot email (client_email) as Editor (Editor because bookings are written back later).
 */
export type GoogleKey = { client_email: string; private_key: string; token_uri: string };
export type SheetTab = { name: string; cells: unknown[][] };

export class GoogleError extends Error {}

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const API = 'https://sheets.googleapis.com/v4/spreadsheets';

/** The pasted key → the three fields we use. Throws a readable error (never echoes the key). */
export function parseKey(raw: string): GoogleKey {
  let k: Record<string, unknown>;
  try { k = JSON.parse(raw.trim()); } catch { throw new GoogleError('The Google key is not valid JSON: paste the whole .json file into GOOGLE_SERVICE_ACCOUNT_KEY'); }
  const email = k?.client_email, pem = k?.private_key;
  if (typeof email !== 'string' || typeof pem !== 'string' || !pem.includes('PRIVATE KEY')) {
    throw new GoogleError('The Google key is missing client_email or private_key: use the service account .json file');
  }
  const uri = typeof k.token_uri === 'string' && k.token_uri.startsWith('https://') ? k.token_uri : 'https://oauth2.googleapis.com/token';
  return { client_email: email, private_key: pem.replace(/\\n/g, '\n'), token_uri: uri };
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url');

/** The signed sign-in request Google swaps for an access token. */
export function signedJwt(key: GoogleKey, now = Math.floor(Date.now() / 1000)): string {
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat: now, exp: now + 3600 }));
  let sig: string;
  try { sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(key.private_key, 'base64url'); }
  catch { throw new GoogleError('The Google key could not be used (private_key is damaged): download a new key'); }
  return `${head}.${body}.${sig}`;
}

type Fetch = typeof fetch;
const cache = new Map<string, { token: string; until: number }>();

/** Access token for the robot, kept until a minute before it runs out. */
export async function accessToken(key: GoogleKey, f: Fetch = fetch): Promise<string> {
  const hit = cache.get(key.client_email);
  if (hit && hit.until > Date.now()) return hit.token;
  let res: Response;
  try {
    res = await f(key.token_uri, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedJwt(key) }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    if (e instanceof GoogleError) throw e;
    throw new GoogleError('Could not reach Google to sign in: try again in a minute');
  }
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !j.access_token) throw new GoogleError('Google refused the key (it may be deleted or wrong): check GOOGLE_SERVICE_ACCOUNT_KEY');
  cache.set(key.client_email, { token: j.access_token, until: Date.now() + ((j.expires_in ?? 3600) - 60) * 1000 });
  return j.access_token;
}

/** One request to the Sheets API. A network problem becomes a sentence for the admin page. */
async function send(url: string, token: string, f: Fetch, body?: unknown): Promise<Response> {
  const init: RequestInit = body === undefined
    ? { headers: { authorization: `Bearer ${token}` } }
    : { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) };
  try { return await f(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(15000) }); }
  catch { throw new GoogleError('Could not reach Google Sheets: try again in a minute'); }
}

/** Calls the Sheets API and turns Google's errors into sentences for the admin page. */
async function call<T>(url: string, token: string, key: GoogleKey, f: Fetch, body?: unknown): Promise<T> {
  let res = await send(url, token, f, body);
  if (res.status === 401) {
    // The saved sign-in ran out or was revoked: drop it and sign in again, once (otherwise every retry reuses the bad one).
    cache.delete(key.client_email);
    res = await send(url, await accessToken(key, f), f, body);
  }
  if (res.status === 403) {
    const why = await res.text().catch(() => '');
    if (/SERVICE_DISABLED|accessNotConfigured|has not been used in project/i.test(why)) {
      throw new GoogleError('the Google Sheets API is switched off in the Google Cloud project of the key (turn on "Google Sheets API" there)');
    }
    if (/rateLimitExceeded|RATE_LIMIT|quota/i.test(why)) throw new GoogleError('Google says the quota is used up: sync again in a minute');
    throw new GoogleError(`the sheet is not shared with ${key.client_email} (Share → add that email as Editor)`);
  }
  if (res.status === 404) throw new GoogleError('the sheet link is wrong or the sheet was deleted');
  if (res.status === 429) throw new GoogleError('Google says too many requests: sync again in a minute');
  if (res.status === 401) throw new GoogleError('Google refused the sign-in again: check GOOGLE_SERVICE_ACCOUNT_KEY');
  if (!res.ok) throw new GoogleError(`Google Sheets error ${res.status}: try again later`);
  try { return (await res.json()) as T; }
  catch { throw new GoogleError('Google sent an answer we could not read: try again in a minute'); }
}

/** Tab names in a spreadsheet. */
export async function tabNames(id: string, key: GoogleKey, f: Fetch = fetch): Promise<string[]> {
  return (await tabInfo(id, key, f)).map((t) => t.name);
}

/** Tab names with Google's tab number (needed to delete rows or add a tab). */
export async function tabInfo(id: string, key: GoogleKey, f: Fetch = fetch): Promise<{ name: string; tabId: number }[]> {
  const token = await accessToken(key, f);
  const j = await call<{ sheets?: { properties?: { title?: string; sheetId?: number } }[] }>(
    `${API}/${encodeURIComponent(id)}?fields=sheets.properties(title,sheetId)`, token, key, f);
  return (j.sheets ?? []).map((s) => ({ name: s.properties?.title ?? '', tabId: s.properties?.sheetId ?? 0 })).filter((t) => t.name);
}

/** 'Tab name'!E7 for row and column numbers counted from 0. */
export function cellRef(tab: string, row: number, col: number): string {
  let c = '', n = col + 1;
  while (n > 0) { const r = (n - 1) % 26; c = String.fromCharCode(65 + r) + c; n = Math.floor((n - 1) / 26); }
  return `${quoteTab(tab)}!${c}${row + 1}`;
}
const quoteTab = (n: string) => `'${n.replace(/'/g, "''")}'`;

/** Writes text into single boxes, exactly as given (RAW: nothing is turned into a formula). */
export async function writeCells(id: string, cells: { ref: string; value: string }[], key: GoogleKey, f: Fetch = fetch): Promise<void> {
  if (!cells.length) return;
  const token = await accessToken(key, f);
  await call(`${API}/${encodeURIComponent(id)}/values:batchUpdate`, token, key, f,
    { valueInputOption: 'RAW', data: cells.map((c) => ({ range: c.ref, values: [[c.value]] })) });
}

/** Empties boxes (their colours and borders stay). */
export async function clearCells(id: string, refs: string[], key: GoogleKey, f: Fetch = fetch): Promise<void> {
  if (!refs.length) return;
  const token = await accessToken(key, f);
  await call(`${API}/${encodeURIComponent(id)}/values:batchClear`, token, key, f, { ranges: refs });
}

/**
 * Adds rows at the bottom of a tab. Dates and numbers are read like typed values (so they look like dates);
 * every text must already start with ' so a guest name can never become a formula (see asText).
 */
export async function appendRows(id: string, tab: string, rows: (string | number)[][], key: GoogleKey, f: Fetch = fetch): Promise<void> {
  if (!rows.length) return;
  const token = await accessToken(key, f);
  const q = new URLSearchParams({ valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' });
  await call(`${API}/${encodeURIComponent(id)}/values/${encodeURIComponent(`${quoteTab(tab)}!A1`)}:append?${q}`, token, key, f, { values: rows });
}

/** Changes to the spreadsheet itself (add a tab, delete rows). */
export async function updateSheet(id: string, requests: unknown[], key: GoogleKey, f: Fetch = fetch): Promise<void> {
  if (!requests.length) return;
  const token = await accessToken(key, f);
  await call(`${API}/${encodeURIComponent(id)}:batchUpdate`, token, key, f, { requests });
}

/**
 * Reads the chosen tabs by their exact names, in one request. Dates come as day numbers (like Excel), text as text,
 * so grid.ts reads them the same way as an .xlsx file. A tab that is not asked for is never read.
 */
export async function readTabs(id: string, names: string[], key: GoogleKey, f: Fetch = fetch,
  render: 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE' = 'UNFORMATTED_VALUE'): Promise<SheetTab[]> {
  if (!names.length) return [];
  const token = await accessToken(key, f);
  // FORMATTED_VALUE = every box as the text shown in the sheet (like a CSV download).
  const q = new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: render === 'FORMATTED_VALUE' ? 'FORMATTED_STRING' : 'SERIAL_NUMBER', majorDimension: 'ROWS' });
  for (const n of names) q.append('ranges', `'${n.replace(/'/g, "''")}'`);
  const j = await call<{ valueRanges?: { values?: unknown[][] }[] }>(`${API}/${encodeURIComponent(id)}/values:batchGet?${q}`, token, key, f);
  return names.map((name, i) => ({ name, cells: j.valueRanges?.[i]?.values ?? [] }));
}

/** For tests only. */
export const clearTokenCache = () => cache.clear();

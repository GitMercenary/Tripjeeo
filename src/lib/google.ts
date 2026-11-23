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

/** Calls the Sheets API and turns Google's errors into sentences for the admin page. */
async function call<T>(url: string, token: string, key: GoogleKey, f: Fetch): Promise<T> {
  let res: Response;
  try { res = await f(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: AbortSignal.timeout(15000) }); }
  catch { throw new GoogleError('Could not reach Google Sheets: try again in a minute'); }
  if (res.status === 403) throw new GoogleError(`the sheet is not shared with ${key.client_email} (Share → add that email as Editor)`);
  if (res.status === 404) throw new GoogleError('the sheet link is wrong or the sheet was deleted');
  if (res.status === 429) throw new GoogleError('Google says too many requests: sync again in a minute');
  if (!res.ok) throw new GoogleError(`Google Sheets error ${res.status}: try again later`);
  return (await res.json()) as T;
}

/** Tab names in a spreadsheet. */
export async function tabNames(id: string, key: GoogleKey, f: Fetch = fetch): Promise<string[]> {
  const token = await accessToken(key, f);
  const j = await call<{ sheets?: { properties?: { title?: string } }[] }>(`${API}/${encodeURIComponent(id)}?fields=sheets.properties.title`, token, key, f);
  return (j.sheets ?? []).map((s) => s.properties?.title ?? '').filter(Boolean);
}

/**
 * Reads the chosen tabs by their exact names, in one request. Dates come as day numbers (like Excel), text as text,
 * so grid.ts reads them the same way as an .xlsx file. A tab that is not asked for is never read.
 */
export async function readTabs(id: string, names: string[], key: GoogleKey, f: Fetch = fetch): Promise<SheetTab[]> {
  if (!names.length) return [];
  const token = await accessToken(key, f);
  const q = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' });
  for (const n of names) q.append('ranges', `'${n.replace(/'/g, "''")}'`);
  const j = await call<{ valueRanges?: { values?: unknown[][] }[] }>(`${API}/${encodeURIComponent(id)}/values:batchGet?${q}`, token, key, f);
  return names.map((name, i) => ({ name, cells: j.valueRanges?.[i]?.values ?? [] }));
}

/** For tests only. */
export const clearTokenCache = () => cache.clear();

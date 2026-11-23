import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { parseKey, signedJwt, accessToken, tabNames, readTabs, clearTokenCache, GoogleError } from '../../src/lib/google.ts';

// A throwaway key made for the test. No real Google account is used; "Google" below is a fake fetch.
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const raw = JSON.stringify({ type: 'service_account', client_email: 'robot@test-project.iam.gserviceaccount.com', private_key: pem, token_uri: 'https://oauth2.googleapis.com/token' });
const key = parseKey(raw);
const ID = 'TEST_SHEET_ID_00000000000';

type Call = { url: string; init?: RequestInit };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
/** Fake Google: answers the sign-in, then hands each Sheets call to `sheets`. */
function fakeGoogle(sheets: (url: URL) => Response, token = { ok: true }) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === key.token_uri) return token.ok ? json(200, { access_token: 'fake-token', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
    return sheets(new URL(url));
  }) as typeof fetch;
  return { f, calls };
}

beforeEach(() => clearTokenCache());

test('parseKey takes the pasted .json and rejects anything else without echoing it', () => {
  assert.equal(key.client_email, 'robot@test-project.iam.gserviceaccount.com');
  // Some pastes keep "\n" as two characters inside the key: they are turned back into new lines.
  const escaped = JSON.stringify({ client_email: 'a@b.c', private_key: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----' });
  assert.equal(parseKey(escaped).private_key, '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----');
  assert.throws(() => parseKey('not json SECRET123'), (e: Error) => e instanceof GoogleError && !e.message.includes('SECRET123'));
  assert.throws(() => parseKey('{"client_email":"a@b.c"}'), /missing client_email or private_key/);
});

test('the sign-in token is signed with the key and asks only for Sheets access', () => {
  const [h, b, s] = signedJwt(key, 1_800_000_000).split('.');
  const body = JSON.parse(Buffer.from(b, 'base64url').toString());
  assert.equal(body.iss, key.client_email);
  assert.equal(body.scope, 'https://www.googleapis.com/auth/spreadsheets');
  assert.equal(body.exp - body.iat, 3600);
  assert.ok(createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, s, 'base64url'), 'signature checks out');
});

test('reads only the asked tabs, by exact name, with dates as day numbers', async () => {
  const g = fakeGoogle((u) => {
    if (u.pathname.endsWith(`/${ID}`)) return json(200, { sheets: [{ properties: { title: 'How to use' } }, { properties: { title: 'December 2026' } }] });
    assert.ok(u.pathname.endsWith(`/${ID}/values:batchGet`));
    assert.deepEqual(u.searchParams.getAll('ranges'), ["'December 2026'", "'Guest''s tab'"]);
    assert.equal(u.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE');
    assert.equal(u.searchParams.get('dateTimeRenderOption'), 'SERIAL_NUMBER');
    return json(200, { valueRanges: [{ values: [['DATE', 46357], ['Deluxe room 1', 'TEST']] }, {}] });
  });
  assert.deepEqual(await tabNames(ID, key, g.f), ['How to use', 'December 2026']);
  const tabs = await readTabs(ID, ['December 2026', "Guest's tab"], key, g.f);
  assert.deepEqual(tabs, [{ name: 'December 2026', cells: [['DATE', 46357], ['Deluxe room 1', 'TEST']] }, { name: "Guest's tab", cells: [] }]);
  const sheetCall = g.calls.find((c) => c.url.includes('batchGet'))!;
  assert.equal((sheetCall.init?.headers as Record<string, string>).authorization, 'Bearer fake-token');
  assert.equal(g.calls.filter((c) => c.url === key.token_uri).length, 1, 'signed in once, then reused the token');
});

test('a sheet not shared with the robot names the robot email to share with', async () => {
  const g = fakeGoogle(() => json(403, { error: { message: 'The caller does not have permission' } }));
  await assert.rejects(tabNames(ID, key, g.f), (e: Error) => e instanceof GoogleError && e.message.includes('not shared with robot@test-project.iam.gserviceaccount.com'));
});

test('a wrong link and a refused key give plain messages', async () => {
  await assert.rejects(tabNames(ID, key, fakeGoogle(() => json(404, {})).f), /link is wrong or the sheet was deleted/);
  clearTokenCache();
  await assert.rejects(tabNames(ID, key, fakeGoogle(() => json(200, {}), { ok: false }).f), /Google refused the key/);
  const down = (async () => { throw new Error('network'); }) as unknown as typeof fetch;
  await assert.rejects(tabNames(ID, key, down), /Could not reach Google/);
});

test('no Google error message ever contains the private key', async () => {
  const msgs: string[] = [];
  for (const status of [400, 401, 403, 404, 429, 500]) {
    clearTokenCache();
    await tabNames(ID, key, fakeGoogle(() => json(status, {})).f).catch((e: Error) => msgs.push(e.message));
  }
  assert.equal(msgs.length, 6);
  for (const m of msgs) assert.ok(!m.includes('PRIVATE KEY') && !m.includes(pem.slice(40, 80)));
});

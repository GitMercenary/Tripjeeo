import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetSource } from '../../src/lib/sheetSource.ts';

const ID = 'TEST_SHEET_ID_00000000000';

test('sheet: with the Google key → read privately with the key', () => {
  assert.deepEqual(sheetSource(ID, '{"k":1}', true), { kind: 'google', id: ID, rawKey: '{"k":1}' });
});

test('sheet: no key → clear error, never the public "anyone with the link" way', () => {
  for (const live of [true, false]) {
    assert.throws(() => sheetSource(ID, undefined, live), /Google key is not set in Vercel/);
    assert.throws(() => sheetSource(ID, '', live), /GOOGLE_SERVICE_ACCOUNT_KEY/);
  }
});

test('sheet: bad sheet id refused; no sheet id → demo files locally, error on the live site', () => {
  assert.throws(() => sheetSource('short', '{"k":1}', true), /GOOGLE_SHEET_ID looks wrong/);
  assert.deepEqual(sheetSource(undefined, undefined, false), { kind: 'demo' });
  assert.throws(() => sheetSource(undefined, '{"k":1}', true), /GOOGLE_SHEET_ID is not set/);
});

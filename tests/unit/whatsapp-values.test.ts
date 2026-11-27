import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanValue, templateValues } from '../../src/lib/waValues.ts';
import type { WhatsAppTemplate } from '../../src/lib/whatsapp.ts';

// The order of {{1}}, {{2}}, … for each template in docs/SETUP-ACCOUNTS.md.
const ALL: WhatsAppTemplate[] = [
  { name: 'booking_confirmed_guest', to: '+919000000000', params: { guestName: 'Test Guest', hotel: 'Test Resort', dates: '10 Dec → 12 Dec', code: 'TEST-0001', amount: '₹9,400', link: 'https://example.test/b', location: 'https://www.google.com/maps/search/?api=1&query=15.2,74.6' } },
  { name: 'booking_new_reception', to: '+919000000000', params: { hotel: 'Test Resort', rooms: '1 × Deluxe', dates: '10 Dec → 12 Dec', code: 'TEST-0001' } },
  { name: 'booking_new_owner', to: '+919000000000', params: { hotel: 'Test Resort', amount: '₹9,400', code: 'TEST-0001', dates: 'Fri 1 Jan → Sun 3 Jan 2027' } },
  { name: 'needs_attention_owner', to: '+919000000000', params: { what: 'amount_mismatch', code: 'TEST-0001' } },
  { name: 'car_request_owner', to: '+919000000000', params: { code: 'TEST-0001', seats: '7', from: 'Hubli', when: '' } },
  { name: 'bike_request_owner', to: '+919000000000', params: { code: 'TEST-0001', bikes: '2', days: '1', pickup: '' } },
  { name: 'cancel_request_owner', to: '+919000000000', params: { code: 'TEST-0001', reason: 'Plans changed' } },
  { name: 'cancel_received_guest', to: '+919000000000', params: { guestName: 'Test Guest', code: 'TEST-0001', hotel: 'Test Resort', link: 'https://example.test/b' } },
  { name: 'booking_cancelled_guest', to: '+919000000000', params: { guestName: '', code: 'TEST-0001', hotel: 'Test Resort', refund: '₹9,400', link: 'https://example.test/b' } },
];
const COUNT: Record<string, number> = {
  booking_confirmed_guest: 7, booking_new_reception: 4, booking_new_owner: 4, needs_attention_owner: 2,
  car_request_owner: 4, bike_request_owner: 4, cancel_request_owner: 2, cancel_received_guest: 4, booking_cancelled_guest: 5,
};

test('whatsapp: each template gets the right number of values, in the guide order, never empty', () => {
  for (const m of ALL) {
    const v = templateValues(m);
    assert.equal(v.length, COUNT[m.name], m.name);
    for (const x of v) assert.ok(x.trim().length > 0 && !/[\n\r\t]| {5}/.test(x), `${m.name}: "${x}"`);
  }
  assert.deepEqual(templateValues(ALL[0]), ['Test Guest', 'Test Resort', '10 Dec → 12 Dec', 'TEST-0001', '₹9,400', 'https://www.google.com/maps/search/?api=1&query=15.2,74.6', 'https://example.test/b']);
  const noMap = templateValues({ ...ALL[0], params: { ...(ALL[0] as { params: object }).params, location: '' } } as never);
  assert.equal(noMap[5], 'the resort will share it before your stay', 'no map link: a sentence, never an empty value');
  assert.deepEqual(templateValues(ALL[2]), ['Test Resort', '₹9,400', 'TEST-0001', 'Fri 1 Jan → Sun 3 Jan 2027']);
  assert.deepEqual(templateValues(ALL[8]), ['Guest', 'TEST-0001', 'Test Resort', '₹9,400', 'https://example.test/b'], 'empty name → Guest');
});

test('whatsapp: payment problem is a sentence, not a code word', () => {
  assert.deepEqual(templateValues(ALL[3]), ['the amount paid does not match the booking', 'TEST-0001']);
  const other = templateValues({ name: 'needs_attention_owner', to: 'x', params: { what: 'some_new_problem', code: 'TEST-0002' } });
  assert.equal(other[0], 'some new problem');
});

test('whatsapp: car time "time not given" when empty, nice date when set; empty bike pickup "not given"', () => {
  assert.equal(templateValues(ALL[4])[3], 'time not given');
  const withTime = templateValues({ name: 'car_request_owner', to: 'x', params: { code: 'TEST-0001', seats: '7', from: 'Hubli', when: '2026-12-10T09:00' } });
  assert.match(withTime[3], /10 Dec, 9:00 am/);
  assert.equal(templateValues(ALL[5])[3], 'not given');
});

test('whatsapp: a reason with line breaks, tabs and spaces becomes one clean line; very long text is cut', () => {
  const r = templateValues({ name: 'cancel_request_owner', to: 'x', params: { code: 'TEST-0001', reason: 'Plans\r\nchanged\t\tsorry      really' } });
  assert.equal(r[1], 'Plans changed sorry really');
  const long = cleanValue('a'.repeat(5000));
  assert.ok(long.length <= 1000 && long.endsWith('…'));
  assert.equal(cleanValue('   \n  '), 'not given');
});

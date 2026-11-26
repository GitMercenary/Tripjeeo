import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, formatRange, formatTime, isIsoDate, parseSearch, pickupProblem, todayIST } from '../../src/lib/dates.ts';
import { checkoutErrorMessage, formatPhone, normalizeIndianMobile, validateGuest } from '../../src/lib/validate.ts';

test('todayIST: India date even when UTC is still the day before', () => {
  assert.equal(todayIST(new Date('2026-11-19T20:00:00Z')), '2026-11-20');
  assert.equal(todayIST(new Date('2026-11-19T10:00:00Z')), '2026-11-19');
});

test('isIsoDate rejects impossible dates', () => {
  assert.equal(isIsoDate('2026-12-12'), true);
  assert.equal(isIsoDate('2026-02-30'), false);
  assert.equal(isIsoDate('12-12-2026'), false);
});

test('parseSearch: bad or past input never throws, explains instead', () => {
  const t = '2026-11-20';
  assert.deepEqual(parseSearch({}, t), { in: null, out: null, guests: 2, adults: 2, children: 0, dated: false, problem: null });
  assert.equal(parseSearch({ in: '2026-12-12', out: '2026-12-14', guests: '4' }, t).dated, true);
  assert.match(parseSearch({ in: '2026-11-01', out: '2026-11-03' }, t).problem ?? '', /past/);
  assert.match(parseSearch({ in: '2026-12-14', out: '2026-12-12' }, t).problem ?? '', /after/);
  assert.match(parseSearch({ in: '2026-12-01', out: addDays('2026-12-01', 31) }, t).problem ?? '', /30 nights/);
  assert.equal(parseSearch({ guests: '999' }, t).guests, 30);
  assert.equal(parseSearch({ guests: 'abc' }, t).guests, 2);
});

test('formatting', () => {
  assert.equal(formatRange('2026-12-12', '2026-12-14'), '12–14 Dec');
  assert.equal(formatRange('2026-12-30', '2027-01-02'), '30 Dec – 2 Jan');
  assert.equal(formatTime('13:00'), '1 pm');
  assert.equal(formatTime('10:30'), '10:30 am');
});

test('Indian mobile numbers', () => {
  for (const ok of ['9876543210', '+91 98765 43210', '09876543210', '919876543210', '98765-43210']) {
    assert.equal(normalizeIndianMobile(ok), '+919876543210', ok);
  }
  for (const bad of ['12345', '5876543210', '+1 415 555 0100', '']) assert.equal(normalizeIndianMobile(bad), null, bad);
});

test('phone numbers are shown one way', () => {
  assert.equal(formatPhone('+919000000001'), '+91 90000 00001');
  assert.equal(formatPhone('+91 90000 00000'), '+91 90000 00000');
  assert.equal(formatPhone('test@example.com'), 'test@example.com');
  assert.equal(formatPhone(null), '');
});

test('checkout messages: reversed dates and the 10-rooms cap have their own words', () => {
  assert.match(checkoutErrorMessage('invalid_dates'), /Check-out must be after check-in/);
  assert.match(checkoutErrorMessage('too_many_rooms_held'), /holding 10 rooms/);
  assert.doesNotMatch(checkoutErrorMessage('too_many_pending'), /10 rooms/);
});

test('validateGuest', () => {
  const ok = validateGuest({ fullName: '  Test   Guest ', phone: '98765 43210', email: '', arrivalWindow: 'nonsense', notes: '' });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.full_name, 'Test Guest');
    assert.equal(ok.value.email, null);
    assert.equal(ok.value.arrivalWindow, null, 'unknown arrival window is dropped');
  }
  const bad = validateGuest({ fullName: 'A', phone: '123', email: 'x@', arrivalWindow: '', notes: '' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(Object.keys(bad.errors).sort(), ['email', 'fullName', 'phone']);
});

test('parseSearch: impossible dates and changed guest counts are explained', () => {
  const t = '2026-11-23';
  assert.equal(parseSearch({ in: '2027-02-30', out: '2027-03-02' }, t).problem, 'That date does not exist. Pick your dates from the calendar.');
  assert.match(parseSearch({ guests: '50' }, t).note ?? '', /showing 30 guests/);
  assert.match(parseSearch({ guests: '0' }, t).note ?? '', /showing 1 guest\./);
  assert.equal(parseSearch({ guests: '4' }, t).note, undefined);
});

test('pickupProblem: only real clock times', () => {
  const now = new Date('2026-11-23T00:00:00Z');
  assert.equal(pickupProblem('2027-01-10T25:00', '2027-01-10', '2027-01-12', now), 'bad_time');
  assert.equal(pickupProblem('2027-01-10T23:99', '2027-01-10', '2027-01-12', now), 'bad_time');
  assert.equal(pickupProblem('2027-01-10T23:59', '2027-01-10', '2027-01-12', now), null);
});

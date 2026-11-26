import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSearch, searchQuery, guestSummary } from '../../src/lib/dates.ts';

test('adults and children are read separately; guests is the total', () => {
  const s = parseSearch({ adults: '3', children: '2' });
  assert.deepEqual([s.adults, s.children, s.guests], [3, 2, 5]);
});
test('an older link with only guests means that many adults', () => {
  const s = parseSearch({ guests: '4' });
  assert.deepEqual([s.adults, s.children, s.guests], [4, 0, 4]);
});
test('defaults are 2 adults, 0 children', () => {
  const s = parseSearch({});
  assert.deepEqual([s.adults, s.children, s.guests, s.note], [2, 0, 2, undefined]);
});
test('limits: adults 1-30, children 0-10, 30 in total; a changed number is explained', () => {
  assert.equal(parseSearch({ adults: '0', children: '0' }).adults, 1);
  assert.equal(parseSearch({ adults: '5', children: '99' }).children, 10);
  const s = parseSearch({ adults: '28', children: '10' });
  assert.deepEqual([s.adults, s.children, s.guests], [28, 2, 30]);
  assert.ok(s.note);
  assert.equal(parseSearch({ adults: 'x', children: '-3' }).children, 0);
});
test('searchQuery keeps all three counts', () => {
  const q = new URLSearchParams(searchQuery(parseSearch({ adults: '2', children: '1' })));
  assert.deepEqual([q.get('adults'), q.get('children'), q.get('guests')], ['2', '1', '3']);
});
test('summary mentions children only when there are some', () => {
  assert.equal(guestSummary(2, 0), '2 adults');
  assert.equal(guestSummary(1, 1), '1 adult, 1 child');
  assert.equal(guestSummary(2, 3), '2 adults, 3 children');
});

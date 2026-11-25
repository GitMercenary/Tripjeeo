import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSheet, SheetFormatError, parseTime } from '../../src/lib/sheetRead.ts';

const RH = 'slug,name,status,area,address,description,lat,lng,check_in,check_out,amenities,cancellation_policy,house_rules,photos,commission_pct,availability_sheet';
const MH = 'resort,room,description,rooms,max_guests,weekday_price,weekend_price,extra_adult,meals,photos,sort,active';
const resort = (o: Record<string, string> = {}) => {
  const v: Record<string, string> = { slug: 'riverside', name: 'Riverside', status: 'live', area: 'Dandeli', address: '', description: 'd', lat: '15.2', lng: '74.6', check_in: '12:00', check_out: '11:00', amenities: 'wifi', cancellation_policy: '', house_rules: '', photos: '', commission_pct: '10', availability_sheet: '', ...o };
  return RH.split(',').map((k) => v[k]).join(',');
};
const room = (o: Record<string, string> = {}) => {
  const v: Record<string, string> = { resort: 'riverside', room: 'Deluxe', description: '', rooms: '3', max_guests: '2', weekday_price: '4200', weekend_price: '5000', extra_adult: '500', meals: '', photos: '', sort: '', active: 'yes', ...o };
  return MH.split(',').map((k) => v[k]).join(',');
};
const read = (rs: string[], ms: string[]) => readSheet([RH, ...rs].join('\n'), [MH, ...ms].join('\n'), 'demo-csv');

test('a good sheet reads clean', () => {
  const s = read([resort()], [room()]);
  assert.equal(s.hotels.length, 1);
  assert.equal(s.rooms.length, 1);
  assert.deepEqual(s.warnings, []);
  assert.equal(s.rooms[0].weekday_price_paise, 420000);
});

test('a missing column stops the sync before anything changes', () => {
  assert.throws(() => readSheet('slug,name\nx,y', [MH, room()].join('\n'), 'demo-csv'), SheetFormatError);
  assert.throws(() => readSheet([RH, resort()].join('\n'), 'resort,room\nriverside,Deluxe', 'demo-csv'), /column/);
});

test('an empty Rooms tab stops the sync', () => {
  assert.throws(() => read([resort()], []), /no rooms/);
});

test('a bad room price keeps the old room instead of switching it off', () => {
  const s = read([resort()], [room({ weekday_price: 'abc' }), room({ room: 'Suite' })]);
  assert.equal(s.rooms.length, 1);
  assert.deepEqual(s.keep.rooms, [{ hotel_slug: 'riverside', name: 'Deluxe' }]);
  assert.match(s.warnings[0], /Rooms row 2/);
});

test('a bad hotel row is kept, and its rooms are kept too', () => {
  const s = read([resort({ lat: '999' })], [room()]);
  assert.equal(s.hotels.length, 0);
  assert.deepEqual(s.keep.hotels, ['riverside']);
  assert.match(s.warnings.join(' '), /left as it was/);
});

test('strict numbers, yes/no and times', () => {
  assert.equal(read([resort()], [room({ weekday_price: '"₹4,200"' })]).rooms[0].weekday_price_paise, 420000);
  assert.equal(read([resort()], [room({ weekday_price: '1e3' }), room({ room: 'B' })]).rooms.length, 1);
  assert.equal(read([resort()], [room({ rooms: '2.5' }), room({ room: 'B' })]).rooms.length, 1);
  assert.equal(read([resort()], [room({ active: 'maybe' }), room({ room: 'B' })]).rooms.length, 1);
  assert.equal(read([resort()], [room({ active: 'No' })]).rooms[0].is_active, false);
  assert.equal(parseTime('2:00 PM'), '14:00');
  assert.equal(parseTime('12 am'), '00:00');
  assert.equal(parseTime('25:00'), undefined);
  assert.equal(read([resort({ check_in: 'noon' })], [room()]).hotels.length, 0);
});

test('same room twice with different spelling is reported', () => {
  const s = read([resort()], [room(), room({ room: 'deluxe ' })]);
  assert.equal(s.rooms.length, 1);
  assert.match(s.warnings[0], /twice/);
});

test('bad photo links are skipped with a warning', () => {
  const s = read([resort()], [room({ photos: 'javascript:alert(1);https://x.com/a.jpg' })]);
  assert.equal(s.rooms[0].photos.length, 1);
  assert.match(s.warnings[0], /photo/);
});

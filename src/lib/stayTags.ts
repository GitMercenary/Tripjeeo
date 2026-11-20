// Amenity filters on the stay list. Each one matches the free-text tags resorts already use (hotels.amenities),
// so a new resort written "Swimming pool" or "Pool" is found either way. Add a line here to add a filter.
export const TAG_FILTERS = [
  { key: 'breakfast', label: 'Breakfast', icon: '☕', match: /breakfast|all meals|meals included/i },
  { key: 'meals', label: 'All meals', icon: '🍽', match: /all meals|meals included/i },
  { key: 'pool', label: 'Swimming pool', icon: '🏊', match: /pool/i },
  { key: 'river', label: 'River / water view', icon: '🌊', match: /river|backwater|lake/i },
  { key: 'jungle', label: 'Jungle & treehouse', icon: '🌳', match: /jungle|treehouse|forest|bird/i },
  { key: 'adventure', label: 'Rafting & kayaking', icon: '🛶', match: /raft|kayak|adventure/i },
  { key: 'campfire', label: 'Campfire', icon: '🔥', match: /campfire/i },
  { key: 'family', label: 'Family friendly', icon: '👨‍👩‍👧', match: /family|kids|indoor games/i },
  { key: 'wifi', label: 'Wi-Fi', icon: '📶', match: /wi-?fi/i },
  { key: 'parking', label: 'Parking', icon: '🅿', match: /parking/i },
  { key: 'pets', label: 'Pet friendly', icon: '🐾', match: /pet/i },
] as const;

export type TagKey = (typeof TAG_FILTERS)[number]['key'];

// Icon for any amenity text on the resort page (first match wins; ✓ when nothing fits).
const ICONS: [RegExp, string][] = [
  [/breakfast/i, '🍳'], [/tea|coffee/i, '☕'], [/bbq|barbecue/i, '🍖'], [/veg/i, '🥗'], [/buffet|meal|restaurant|food|room service/i, '🍽'],
  [/kitchen/i, '🍳'], [/\btv\b/i, '📺'], [/air cond|ac rooms?/i, '❄'], [/drinking water/i, '💧'], [/hot water/i, '🚿'], [/fan/i, '🌀'],
  [/fridge/i, '🧊'], [/kettle/i, '🫖'], [/wardrobe/i, '🚪'], [/hair dryer/i, '💨'], [/iron/i, '👔'], [/intercom/i, '☎'],
  [/charging/i, '🔌'], [/reading light|lantern|torch|solar/i, '💡'], [/clothes line/i, '👕'],
  [/towel|toiletr/i, '🧴'], [/mosquito/i, '🦟'], [/power/i, '🔌'], [/wi-?fi/i, '📶'], [/locker/i, '🔒'],
  [/housekeeping/i, '🧹'], [/smoke-free/i, '🚭'], [/fire ext/i, '🧯'], [/luggage/i, '🧳'], [/upi|card/i, '💳'],
  [/pool/i, '🏊'], [/river|backwater|lake/i, '🌊'], [/sunset|viewpoint/i, '🌅'], [/forest view/i, '🌲'], [/treehouse/i, '🛖'],
  [/balcony|sit-?out/i, '🪑'], [/hammock/i, '🛏'], [/garden|lawn/i, '🌿'], [/plantation|farm/i, '🌾'], [/campfire/i, '🔥'],
  [/bird/i, '🦜'], [/naturalist|jungle|trek|trail|walk/i, '🥾'], [/raft|kayak|river crossing/i, '🛶'], [/zip/i, '🧗'],
  [/life jacket|guide/i, '🦺'], [/indoor games|common room/i, '🎲'], [/adventure/i, '🎯'], [/kids|family/i, '👨‍👩‍👧'],
  [/parking/i, '🅿'], [/pet/i, '🐾'], [/bike/i, '🚲'], [/budget/i, '💰'], [/laundry/i, '🧺'], [/reception/i, '🛎'],
  [/cctv/i, '📹'], [/doctor/i, '🩺'], [/first aid/i, '🩹'],
];
export function amenityIcon(a: string): string {
  return ICONS.find(([re]) => re.test(a))?.[1] ?? '✓';
}

// "What this place offers": every amenity lands in one group (first match wins; the rest go to "Services & safety").
export const OFFER_GROUPS: { title: string; match: RegExp }[] = [
  { title: 'Food & drink', match: /breakfast|meal|food|tea|coffee|bbq|veg|kitchen|restaurant|room service/i },
  { title: 'In your room', match: /\btv\b|air cond|ac rooms?|hot water|drinking water|fan|towel|toiletr|mosquito|wi-?fi|balcony|power|locker|fridge|kettle|wardrobe|hair dryer|iron on|intercom|charging|reading light|lantern|torch|solar|smoke-free|clothes line/i },
  { title: 'Outdoors & views', match: /pool|river|backwater|lake|view|sunset|garden|lawn|campfire|hammock|sit-?out|treehouse|plantation|farm/i },
  { title: 'Activities', match: /raft|kayak|zip|crossing|jungle|walk|trek|trail|bird|naturalist|adventure|games|bike|guide|life jacket/i },
  { title: 'Family & groups', match: /family|kids|dorm|common room|pet/i },
  { title: 'Services & safety', match: /.*/ },
];

export function groupOffers(amenities: string[]): { title: string; items: string[] }[] {
  const groups = OFFER_GROUPS.map((g) => ({ title: g.title, items: [] as string[] }));
  for (const a of new Set(amenities)) groups[OFFER_GROUPS.findIndex((g) => g.match.test(a))].items.push(a);
  return groups.filter((g) => g.items.length > 0);
}

/** Icon for a room fact like "1 king bed", "240 sq ft", "Attached bathroom". */
export function roomFactIcon(f: string): string {
  if (/bed/i.test(f)) return '🛏';
  if (/sq ?ft|m²/i.test(f)) return '📐';
  if (/bath|washroom|toilet/i.test(f)) return '🚿';
  if (/balcony|sit-?out|deck/i.test(f)) return '🪑';
  if (/\bac\b|air/i.test(f)) return '❄';
  if (/view/i.test(f)) return '🌄';
  return '•';
}

/** True when the resort's tags cover every chosen filter. */
export function hasTags(amenities: string[], keys: string[]): boolean {
  return keys.every((k) => {
    const f = TAG_FILTERS.find((t) => t.key === k);
    return !f || amenities.some((a) => f.match.test(a));
  });
}

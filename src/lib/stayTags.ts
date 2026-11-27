// Amenity filters on the stay list. Each one matches the free-text tags resorts already use (hotels.amenities),
// so a new resort written "Swimming pool" or "Pool" is found either way. Add a line here to add a filter.
export const TAG_FILTERS = [
  { key: 'breakfast', label: 'Breakfast', icon: 'egg', match: /breakfast|all meals|meals included/i },
  { key: 'meals', label: 'All meals', icon: 'utensils', match: /all meals|meals included/i },
  { key: 'pool', label: 'Swimming pool', icon: 'pool', match: /pool/i },
  { key: 'river', label: 'River / water view', icon: 'waves', match: /river|backwater|lake/i },
  { key: 'jungle', label: 'Jungle & treehouse', icon: 'tree', match: /jungle|treehouse|forest|bird/i },
  { key: 'adventure', label: 'Rafting & kayaking', icon: 'boat', match: /raft|kayak|adventure/i },
  { key: 'campfire', label: 'Campfire', icon: 'fire', match: /campfire/i },
  { key: 'family', label: 'Family friendly', icon: 'family', match: /family|kids|indoor games/i },
  { key: 'wifi', label: 'Wi-Fi', icon: 'wifi', match: /wi-?fi/i },
  { key: 'parking', label: 'Parking', icon: 'parking', match: /parking/i },
  { key: 'pets', label: 'Pet friendly', icon: 'paw', match: /pet/i },
] as const;

export type TagKey = (typeof TAG_FILTERS)[number]['key'];

// Icon for any amenity text on the resort page (first match wins; ✓ when nothing fits).
const ICONS: [RegExp, string][] = [
  [/breakfast/i, 'egg'], [/tea|coffee/i, 'cup'], [/bbq|barbecue/i, 'grill'], [/veg/i, 'leaf'], [/buffet|meal|restaurant|food|room service/i, 'utensils'],
  [/kitchen/i, 'egg'], [/\btv\b/i, 'tv'], [/air cond|ac rooms?/i, 'snow'], [/drinking water/i, 'drop'], [/hot water/i, 'shower'], [/fan/i, 'fan'],
  [/fridge/i, 'fridge'], [/kettle/i, 'cup'], [/wardrobe/i, 'wardrobe'], [/hair dryer/i, 'wind'], [/iron/i, 'shirt'], [/intercom/i, 'phone'],
  [/charging/i, 'plug'], [/reading light|lantern|torch|solar/i, 'bulb'], [/clothes line/i, 'shirt'],
  [/towel|toiletr/i, 'soap'], [/mosquito/i, 'bug'], [/power/i, 'plug'], [/wi-?fi/i, 'wifi'], [/locker/i, 'lock'],
  [/housekeeping/i, 'broom'], [/smoke-free/i, 'nosmoke'], [/fire ext/i, 'fire'], [/luggage/i, 'bag'], [/upi|card/i, 'card'],
  [/pool/i, 'pool'], [/river|backwater|lake/i, 'waves'], [/sunset|viewpoint/i, 'sunset'], [/forest view/i, 'tree'], [/treehouse/i, 'house'],
  [/balcony|sit-?out/i, 'chair'], [/hammock/i, 'bed'], [/garden|lawn/i, 'flower'], [/plantation|farm/i, 'wheat'], [/campfire/i, 'fire'],
  [/bird/i, 'bird'], [/naturalist|jungle|trek|trail|walk/i, 'walk'], [/raft|kayak|river crossing/i, 'boat'], [/zip/i, 'mountain'],
  [/life jacket|guide/i, 'buoy'], [/indoor games|common room/i, 'dice'], [/adventure/i, 'target'], [/kids|family/i, 'family'],
  [/parking/i, 'parking'], [/pet/i, 'paw'], [/bike/i, 'bike'], [/budget/i, 'wallet'], [/laundry/i, 'laundry'], [/reception/i, 'bell'],
  [/cctv/i, 'camera'], [/doctor/i, 'medical'], [/first aid/i, 'bandage'],
];
export function amenityIcon(a: string): string {
  return ICONS.find(([re]) => re.test(a))?.[1] ?? 'check';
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
  if (/bed/i.test(f)) return 'bed';
  if (/sq ?ft|m²/i.test(f)) return 'ruler';
  if (/bath|washroom|toilet/i.test(f)) return 'shower';
  if (/balcony|sit-?out|deck/i.test(f)) return 'chair';
  if (/\bac\b|air/i.test(f)) return 'snow';
  if (/view/i.test(f)) return 'sunrise';
  return 'dot';
}

/** True when the resort's tags cover every chosen filter. */
export function hasTags(amenities: string[], keys: string[]): boolean {
  return keys.every((k) => {
    const f = TAG_FILTERS.find((t) => t.key === k);
    return !f || amenities.some((a) => f.match.test(a));
  });
}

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

/** True when the resort's tags cover every chosen filter. */
export function hasTags(amenities: string[], keys: string[]): boolean {
  return keys.every((k) => {
    const f = TAG_FILTERS.find((t) => t.key === k);
    return !f || amenities.some((a) => f.match.test(a));
  });
}

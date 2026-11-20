// Approximate centre of each Dandeli area, for the "Where it is" map on the resort page.
// Area level on purpose: the exact pin is shared with the guest after booking.
export const AREAS: Record<string, { lat: number; lng: number; note: string }> = {
  Ganeshgudi: { lat: 15.247, lng: 74.59, note: 'on the Kali river, about 20 km from Dandeli town' },
  Kulgi: { lat: 15.226, lng: 74.64, note: 'inside the Kulgi nature camp forest, about 12 km from Dandeli town' },
  Supa: { lat: 15.272, lng: 74.523, note: 'beside the Supa dam backwaters' },
  Jagalbet: { lat: 15.22, lng: 74.47, note: 'a quiet farming village west of Dandeli' },
  'Dandeli town': { lat: 15.2675, lng: 74.6185, note: 'in the town centre, close to shops and the bus stand' },
  Kumbarwada: { lat: 15.16, lng: 74.47, note: 'near Syntheri Rocks, deep in the forest' },
  Ambikanagar: { lat: 15.205, lng: 74.565, note: 'near the Kali river, about 15 km from Dandeli town' },
};

const DANDELI = { lat: 15.2675, lng: 74.6185, note: 'in the Dandeli forest region' };

export function areaInfo(area: string | null) {
  return (area && AREAS[area]) || DANDELI;
}

export function mapLinkUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

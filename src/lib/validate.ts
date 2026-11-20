// Guest input checks shared by the checkout form (browser) and the checkout API (server). No imports.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);

/** Indian mobile → '+91XXXXXXXXXX'. Accepts spaces, dashes, a leading 0, 91 or +91. null = not a mobile number. */
export function normalizeIndianMobile(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

export function isEmail(s: string): boolean {
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

export const ARRIVAL_WINDOWS = ['12 pm – 2 pm', '2 pm – 5 pm', 'After 5 pm'] as const;

export type GuestInput = { fullName: string; phone: string; email: string; arrivalWindow: string; notes: string };
export type GuestClean = { full_name: string; phone: string; email: string | null; arrivalWindow: string | null; notes: string | null };

/** Returns the cleaned values, or a field → message map of what to fix. */
export function validateGuest(g: GuestInput): { ok: true; value: GuestClean } | { ok: false; errors: Partial<Record<keyof GuestInput, string>> } {
  const errors: Partial<Record<keyof GuestInput, string>> = {};
  const full_name = g.fullName.trim().replace(/\s+/g, ' ');
  if (full_name.length < 2) errors.fullName = 'Enter your full name.';
  else if (full_name.length > 80) errors.fullName = 'Name is too long.';

  const phone = normalizeIndianMobile(g.phone);
  if (!phone) errors.phone = 'Enter a 10-digit mobile number.';

  const email = g.email.trim();
  if (email && !isEmail(email)) errors.email = 'This email does not look right.';

  const notes = g.notes.trim();
  if (notes.length > 500) errors.notes = 'Keep the note under 500 characters.';

  const arrivalWindow = (ARRIVAL_WINDOWS as readonly string[]).includes(g.arrivalWindow) ? g.arrivalWindow : null;

  if (Object.keys(errors).length > 0 || !phone) return { ok: false, errors };
  return { ok: true, value: { full_name, phone, email: email || null, arrivalWindow, notes: notes || null } };
}

/** SQL rule codes → words a guest understands. */
export function checkoutErrorMessage(code: string | undefined): string {
  switch ((code ?? '').trim()) {
    case 'not_available':
      return 'Sorry, these rooms were just taken. Go back and pick another room or other dates.';
    case 'invalid_dates':
    case 'past_dates':
    case 'stay_too_long':
      return 'These dates can no longer be booked. Go back and pick new dates.';
    case 'too_many_guests':
      return 'That is more guests than these rooms can take. Add a room or reduce the number of guests.';
    case 'hotel_not_live':
    case 'hotel_not_found':
    case 'invalid_room_type':
    case 'invalid_rooms':
      return 'This stay is not open for booking right now. Go back and choose another.';
    case 'guest_details_required':
      return 'Enter your name and mobile number.';
    case 'not_connected':
    case 'not configured':
      return 'Booking is not switched on yet. Please try again later.';
    default:
      return 'Something went wrong on our side. Nothing was charged. Please try again.';
  }
}

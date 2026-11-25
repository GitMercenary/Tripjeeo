// Guest input checks shared by the checkout form (browser) and the checkout API (server). No imports.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID.test(s);
/** Booking codes look like 'BK-2611-1001'. */
export const isBookingCode = (s: unknown): s is string => typeof s === 'string' && /^[A-Z]{2}-\d{4}-\d{3,6}$/.test(s);

/** Indian mobile → '+91XXXXXXXXXX'. Accepts spaces, dashes, a leading 0, 91 or +91. null = not a mobile number. */
export function normalizeIndianMobile(input: string): string | null {
  let d = input.replace(/[\s\-().]/g, '');
  if (d.startsWith('+91')) d = d.slice(3);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

/** '+919000000001' → '+91 90000 00001' (one way of showing numbers everywhere). Anything else is shown as given. */
export function formatPhone(p: string | null | undefined): string {
  const n = p ? normalizeIndianMobile(p) : null;
  return n ? `+91 ${n.slice(3, 8)} ${n.slice(8)}` : (p ?? '');
}

export function isEmail(s: string): boolean {
  return s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
}

// '2 pm – 5 pm' and 'After 5 pm' are kept as saved values from older bookings.
export const ARRIVAL_WINDOWS = ['Before 12 pm', '12 pm – 2 pm', '2 pm – 5 pm', '5 pm – 8 pm', 'After 8 pm'] as const;
const OLD_WINDOWS = ['After 5 pm'];

export type GuestInput = { fullName: string; phone: string; email: string; arrivalWindow: string; notes: string };
export type GuestClean = { full_name: string; phone: string; email: string | null; arrivalWindow: string | null; notes: string | null };

/** Returns the cleaned values, or a field → message map of what to fix. */
export function validateGuest(g: GuestInput): { ok: true; value: GuestClean } | { ok: false; errors: Partial<Record<keyof GuestInput, string>> } {
  const errors: Partial<Record<keyof GuestInput, string>> = {};
  const full_name = g.fullName.trim().replace(/\s+/g, ' ');
  const nameLen = [...full_name].length; // letters as people count them (an emoji is 1)
  if (nameLen < 2) errors.fullName = 'Enter your full name.';
  else if (nameLen > 80) errors.fullName = 'Name is too long.';

  const phone = normalizeIndianMobile(g.phone);
  if (!phone) errors.phone = 'Enter a 10-digit mobile number.';

  const email = g.email.trim();
  if (email && !isEmail(email)) errors.email = 'This email does not look right.';

  const notes = g.notes.trim();
  if (notes.length > 500) errors.notes = 'Keep the note to 500 characters or fewer.';

  const arrivalWindow = [...ARRIVAL_WINDOWS, ...OLD_WINDOWS].includes(g.arrivalWindow) ? g.arrivalWindow : null;

  if (Object.keys(errors).length > 0 || !phone) return { ok: false, errors };
  return { ok: true, value: { full_name, phone, email: email || null, arrivalWindow, notes: notes || null } };
}

/** SQL rule codes → words a guest understands. */
export function checkoutErrorMessage(code: string | undefined): string {
  switch ((code ?? '').trim()) {
    case 'not_available':
      return 'Sorry, these rooms were just taken. Go back and pick another room or other dates.';
    case 'invalid_dates':
      return 'Check-out must be after check-in. Go back and pick the dates again.';
    case 'past_dates':
    case 'stay_too_long':
      return 'These dates can no longer be booked. Go back and pick new dates.';
    case 'too_far_ahead':
      return 'You can book up to one year ahead. Go back and pick dates within the next 12 months.';
    case 'too_many_guests':
      return 'That is more guests than these rooms can take. Add a room or reduce the number of guests.';
    case 'hotel_not_live':
    case 'hotel_not_found':
    case 'invalid_room_type':
    case 'invalid_rooms':
      return 'This stay is not open for booking right now. Go back and choose another.';
    case 'bad_adults':
    case 'bad_children':
      return 'The number of guests is not right. Go back and choose the guests again.';
    case 'try_again':
      return 'Your booking is still being set up. Press the button once more.';
    case 'too_many_rooms':
      return 'You can book up to 10 rooms online at once. For a bigger group, message us on WhatsApp.';
    case 'too_many_attempts':
      return 'Too many tries from this device. Please wait a few minutes and try again.';
    case 'rooms_being_paid':
      return 'Other guests are paying for some of these rooms right now. Try again in a few minutes, or pick fewer rooms.';
    case 'too_many_pending':
      return 'You already have unpaid bookings waiting. Finish or let them run out (10 minutes), then try again.';
    case 'too_many_rooms_held':
      return 'You are already holding 10 rooms. Finish paying for them or wait 10 minutes, then try again.';
    case 'guest_details_required':
      return 'Enter your name and mobile number.';
    case 'bad_email':
      return 'This email does not look right. Check it, or leave it empty.';
    case 'notes_too_long':
      return 'Keep the note for the resort to 500 characters or fewer.';
    case 'not_payable':
      return 'This booking can no longer be paid. Open your booking to see why, or book again.';
    case 'not_found':
      return 'We could not find this booking. Open the full link we sent you, or book again.';
    case 'hold_expired':
      return 'The 10-minute hold ran out, so the rooms were let go. Go back and book again.';
    case 'part_paid':
      return 'We received a payment that does not match this booking. Our team will contact you on WhatsApp to sort it out. Please do not pay again.';
    case 'already_paid':
      return 'This booking is already paid. Open your booking to see it.';
    case 'rooms_limit':
      return 'You can book only part of this room type online at once. Pick fewer of these rooms, or message us on WhatsApp for more.';
    case 'offline':
      return 'You seem to be offline. Nothing was charged. Check your connection and tap the button again.';
    case 'not_connected':
    case 'not configured':
    case 'not_configured':
      return 'Booking is not switched on yet. Please try again later.';
    default:
      return 'Something went wrong on our side. Nothing was charged. Please try again.';
  }
}

// Only real Google Maps links may become a "Get directions" button. Anything else (javascript:, other sites) is dropped.
const MAPS_HOSTS = /^(www\.)?(google\.[a-z.]+|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl)$/i;
export function safeMapsUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' || !MAPS_HOSTS.test(u.hostname)) return null;
    if (/^goo\.gl$/i.test(u.hostname) && !u.pathname.startsWith('/maps')) return null;
    if (/^(www\.)?google\./i.test(u.hostname) && !u.pathname.startsWith('/maps')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

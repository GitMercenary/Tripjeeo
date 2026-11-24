// Map SQL rule errors (raise exception '<code>') to HTTP.
const CONFLICT = ['not_available', 'rooms_being_paid'];
const FORBIDDEN = ['forbidden', 'staff_toggles_only'];

export function httpStatusFor(message: string | undefined): number {
  const code = (message ?? '').trim();
  if (CONFLICT.includes(code)) return 409;
  if (FORBIDDEN.includes(code) || code.includes('permission denied')) return 403;
  if (/^[a-z_]+$/.test(code)) return 422; // other business rules: invalid_dates, reason_required, ...
  return 500;
}

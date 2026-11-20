// Wishlist: resort slugs kept in a cookie on the guest's own device (guests don't log in).
// A cookie, not localStorage, so the server can render /wishlist and the hearts already filled.
export const WISH_COOKIE = 'wishlist';
export const WISH_EVENT = 'wishlist-change';
const MAX = 50;

const SLUG = /^[a-z0-9-]{1,80}$/;

/** Parse the cookie value into a clean list of slugs (newest first). */
export function parseWishlist(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return [...new Set(decodeURIComponent(raw).split(',').filter((s) => SLUG.test(s)))].slice(0, MAX);
}

/** Browser only: read, change and save the list; tells the navbar count to update. */
export function readWishlist(): string[] {
  const m = document.cookie.match(new RegExp(`(?:^|; )${WISH_COOKIE}=([^;]*)`));
  return parseWishlist(m?.[1]);
}

export function toggleWishlist(slug: string): boolean {
  const list = readWishlist();
  const on = !list.includes(slug);
  const next = on ? [slug, ...list].slice(0, MAX) : list.filter((s) => s !== slug);
  document.cookie = `${WISH_COOKIE}=${encodeURIComponent(next.join(','))}; path=/; max-age=31536000; samesite=lax`;
  window.dispatchEvent(new CustomEvent(WISH_EVENT, { detail: next.length }));
  return on;
}

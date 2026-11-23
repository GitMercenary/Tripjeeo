import 'server-only';
import { cookies } from 'next/headers';
import { WISH_COOKIE, parseWishlist } from '@/lib/wishlist';

/** Server pages: the saved stays from this guest's wishlist cookie. */
export async function serverWishlist(): Promise<string[]> {
  return parseWishlist((await cookies()).get(WISH_COOKIE)?.value);
}

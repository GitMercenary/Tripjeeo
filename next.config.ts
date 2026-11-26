import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : 'example.supabase.co';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false, // no Next.js badge in the corner while developing
  // Local demo database (src/lib/db.ts): load PGlite + its WASM from node_modules, don't bundle it.
  serverExternalPackages: ['@electric-sql/pglite'],
  // db.ts reads these .sql files from disk at runtime; tell Vercel to ship them with every route.
  outputFileTracingIncludes: {
    '/**': ['./supabase/migrations/*.sql', './supabase/seed.sql', './supabase/seed-demo.sql', './tests/db/supabase-stub.sql'],
  },
  turbopack: { root: process.cwd() }, // a stray lockfile in a parent folder must not change the root
  images: {
    // Hotel photos live in Supabase Storage; Next resizes them per phone width.
    remotePatterns: [{ protocol: 'https', hostname: supabaseHost, pathname: '/storage/v1/object/public/**' }],
    formats: ['image/avif', 'image/webp'],
  },
  async headers() {
    // Safety headers for every page. No other site may show our pages in a frame (clickjacking), the browser
    // must not guess file types, and links out never carry the full URL (booking links have a secret ?t=).
    // Scripts only from our own site and Razorpay's checkout (Next.js needs inline scripts; dev also needs eval).
    const dev = process.env.NODE_ENV !== 'production';
    const csp = [
      "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
      `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''} https://checkout.razorpay.com`,
    ].join('; ');
    const security = [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")' },
      ...(process.env.NODE_ENV === 'production'
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
        : []),
    ];
    return [
      { source: '/:path*', headers: security },
      // Pages with the secret booking token in the URL send no referrer at all.
      { source: '/booking/:path*', headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }] },
    ];
  },
};

export default nextConfig;

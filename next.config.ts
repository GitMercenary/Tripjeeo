import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : 'example.supabase.co';

const nextConfig: NextConfig = {
  poweredByHeader: false,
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
    return [
      {
        source: '/reception-sw.js',
        headers: [{ key: 'Cache-Control', value: 'no-cache' }],
      },
    ];
  },
};

export default nextConfig;

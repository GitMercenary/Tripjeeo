import Link from 'next/link';
import { brand } from '@/config/brand';

export default function NotFound() {
  return (
    <main className="wrap" style={{ minHeight: '70vh', display: 'grid', placeItems: 'center' }}>
      <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <Link href="/" className="brand" style={{ justifyContent: 'center', textDecoration: 'none', color: 'var(--primary)' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/tripjeeo-mark.webp" alt="" width={59} height={36} />
          <span>{brand.name}</span>
        </Link>
        <h1 style={{ marginTop: 18 }}>Page not found</h1>
        <p className="mute">This page does not exist or the link is wrong.</p>
        <p style={{ marginBottom: 0 }}><Link className="btn" href="/">Back to all stays</Link></p>
      </div>
    </main>
  );
}

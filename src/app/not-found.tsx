import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

// Same top bar and footer as the guest pages, so a wrong link still feels like the same site.
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="wrap" style={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}>
        <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
          <h1>Page not found</h1>
          <p className="mute">This page does not exist or the link is wrong.</p>
          <p style={{ marginBottom: 0 }}><Link className="btn" href="/">Back to all stays</Link></p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

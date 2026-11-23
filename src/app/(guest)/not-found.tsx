import Link from 'next/link';

// "Not found" inside guest pages (a stay or booking that doesn't exist). The guest layout already gives the
// top bar and footer; the site-wide not-found.tsx adds them itself for unknown addresses.
export default function GuestNotFound() {
  return (
    <div style={{ minHeight: '55vh', display: 'grid', placeItems: 'center' }}>
      <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center' }}>
        <h1>Page not found</h1>
        <p className="mute">This page does not exist or the link is wrong.</p>
        <p style={{ marginBottom: 0 }}><Link className="btn" href="/">Back to all stays</Link></p>
      </div>
    </div>
  );
}

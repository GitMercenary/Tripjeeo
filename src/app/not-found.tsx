import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="wrap">
      <h1>Not found</h1>
      <p><Link href="/">Back to all stays</Link></p>
    </main>
  );
}

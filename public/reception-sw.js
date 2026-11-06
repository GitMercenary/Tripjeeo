// Reception service worker. Scope: /reception. Tiny on purpose (< 2 MB/day budget).
// - App shell: cache-first (HTML/CSS/JS of /reception), refreshed in the background.
// - /api/reception/today: network-first, falls back to the last saved JSON when there is no signal.
// - POSTs (desk actions) are NOT handled here; the page's IndexedDB outbox queues and replays them.
const VERSION = 'reception-v1';
const SHELL = ['/reception', '/reception.webmanifest', '/brand/icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/api/reception/today') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || new Response('{"offline":true,"bookings":[]}', {
            headers: { 'Content-Type': 'application/json', 'X-Offline': '1' },
          })),
        ),
    );
    return;
  }

  if (url.pathname.startsWith('/reception') || url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      caches.match(req).then((hit) => {
        const net = fetch(req)
          .then((res) => {
            if (res.ok) caches.open(VERSION).then((c) => c.put(req, res.clone()));
            return res;
          })
          .catch(() => hit);
        return hit || net;
      }),
    );
  }
});

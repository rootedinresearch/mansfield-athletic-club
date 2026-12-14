/* MAC service worker. Bump VERSION to roll out an update cleanly. */
const VERSION = 'v1';
const CACHE = 'mac-shell-' + VERSION;
const OFFLINE_URL = '/offline';
const SHELL = [
  OFFLINE_URL,
  '/assets/portal.css',
  '/assets/theme.js',
  '/assets/pwa.js',
  '/assets/icons/icon-192.png',
  '/assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mac-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never touch cross-origin requests or anything under /api/ (customer data, sessions, payments).
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Page loads: always network, so members never see stale or cached account pages. Offline page on failure.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.open(CACHE).then((c) => c.match(OFFLINE_URL)).then((r) => r || Response.error()))
    );
    return;
  }

  // Static shell assets only: cache first, refresh in the background.
  if (SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.open(CACHE).then((c) =>
        c.match(req).then((hit) => {
          const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});

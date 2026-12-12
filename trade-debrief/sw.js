const CACHE = 'debrief-v9';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './js/app.js',
  './js/router.js',
  './js/ui.js',
  './js/db.js',
  './js/calc.js',
  './js/rates.js',
  './js/utils.js',
  './js/theme.js',
  './js/backup.js',
  './js/screenshots.js',
  './js/migrate-legacy.js',
  './js/import/mt5.js',
  './js/import/sync.js',
  './js/pages/dashboard.js',
  './js/pages/trades.js',
  './js/pages/new-trade.js',
  './js/pages/review.js',
  './js/pages/settings.js',
  './assets/fonts/fonts.css',
  './assets/fonts/Inter-latin-400.woff2',
  './assets/fonts/Inter-latin-500.woff2',
  './assets/fonts/JetBrainsMono-latin-400.woff2',
  './assets/fonts/JetBrainsMono-latin-500.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache Frankfurter/rate API calls.
  if (url.hostname.includes('frankfurter')) return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    try {
      const res = await fetch(event.request);
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const shell = await caches.match('./index.html');
        if (shell) return shell;
      }
      return new Response('offline', { status: 503, statusText: 'offline', headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  })());
});

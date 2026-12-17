/* Trade Debrief · Ibrahim's Lab · © 2026 Ibrahim Umar · All rights reserved */
const CACHE = 'debrief-v35';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './manifest.webmanifest?v=26',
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
  './js/storage.js',
  './js/self-check.js',
  './js/backup.js',
  './js/screenshots.js',
  './js/migrate-legacy.js',
  './js/import/mt5.js',
  './js/import/sync.js',
  './js/welcome.js',
  './js/brand.js',
  './js/about.js',
  './js/share-card.js',
  './js/pages/dashboard.js',
  './js/pages/trades.js',
  './js/pages/new-trade.js',
  './js/pages/review.js',
  './js/pages/systems.js',
  './js/pages/unexecuted-ideas.js',
  './js/pages/settings.js',
  './assets/fonts/fonts.css',
  './assets/fonts/Inter-latin-400.woff2',
  './assets/fonts/Inter-latin-500.woff2',
  './assets/fonts/JetBrainsMono-latin-400.woff2',
  './assets/fonts/JetBrainsMono-latin-500.woff2',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192-v26.png',
  './assets/icons/icon-512-v26.png',
  './assets/icons/apple-touch-icon-v26.png'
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
  // Never handle/caches cross-origin (e.g. Frankfurter rates API).
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Network-first for app shell/code so fixes show up immediately.
    try {
      const res = await fetch(event.request);
      if (res && res.ok) cache.put(event.request, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      if (event.request.mode === 'navigate') {
        const shell = await cache.match('./index.html') || await caches.match('./index.html');
        if (shell) return shell;
      }
      return new Response('offline', { status: 503, statusText: 'offline', headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
  })());
});

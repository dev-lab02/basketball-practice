const cacheName = 'court-trace-lite-v4';
const assets = ['./', './index.html', './apple-touch-icon.png', './style.css', './app.js', './analysis.mjs', './auto-track.mjs', './rim-detection.mjs', '../shot-analysis/detector.js', '../shot-analysis/tracker.js', '../shot-analysis/analysis.js'];
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(key => key.startsWith('court-trace-lite-') && key !== cacheName).map(key => caches.delete(key)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  if (!urls.has(url.href)) return;
  event.respondWith(caches.open(cacheName).then(async cache => {
    const cached = await cache.match(url.href);
    return cached ?? fetch(request);
  }));
});

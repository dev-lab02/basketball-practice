const name = 'shot-arc-v6';
const resources = ['./', './index.html', './style.css', './analysis.js', './detector.js', './tracker.js', './vendor/tf.min.js', './learning.js', './app.js', './training-ui.js',
  './manifest.webmanifest', './assets/icon-192.png', './assets/icon-512.png', './assets/sample.mp4'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(resources)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('shot-arc-') && key !== name)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith(caches.open(name).then(async cache => {
    const key = event.request.mode === 'navigate' ? './index.html' : event.request;
    return await cache.match(key) ?? fetch(event.request);
  }));
});

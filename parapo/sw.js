// Opens the page without a connection. Live data is never cached.
const NAME = 'parapo-2';
const FILES = ['./', 'index.html', 'driver.html', 'demo.html', 'style.css', 'driver.css', 'demo.css', 'config.js', 'js/app.js', 'js/store.js', 'js/sim.js', 'js/map.js', 'js/messages.js', 'js/driver.js', 'js/drive.js', 'js/demo.js', 'js/install.js', 'app.webmanifest', 'driver.webmanifest', 'core/config.js', 'core/engine.js', 'core/seats.js', 'core/eta.js', 'core/route.js', 'core/forecast.js', 'core/companion.js', 'routes/model.json', 'font/geist.woff2', 'img/logo.svg', 'img/logo-white.svg', 'img/icon.svg', 'img/icon-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('parapo-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then((c) => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => l[0]?.focus())); });

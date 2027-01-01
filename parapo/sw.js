// Opens ParaPo without a connection. Live data is never cached.
const NAME = 'parapo-4';
const MAP = 'parapo-map';
self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(['./', './app.html', './driver.html', './config.js', './img/logo.svg', './img/icon-192.png', './app.webmanifest'])).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('parapo-') && n !== NAME && n !== MAP).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // map pieces that were seen once also open without a connection
  if (e.request.method === 'GET' && u.host === 'tiles.openfreemap.org') return e.respondWith(caches.open(MAP).then(async (c) => {
    const old = await c.match(e.request);
    if (old && /\.pbf$/.test(u.pathname)) return old;
    return fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()).then(async () => { const k = await c.keys(); if (k.length > 500) await Promise.all(k.slice(0, 120).map((x) => c.delete(x))); }); return r; }).catch(() => old || Response.error());
  }));
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  const save = (r) => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then((c) => c.put(e.request, copy)); } return r; };
  // files with a code in their name never change; everything else asks the network first
  if (u.pathname.includes('/assets/')) return e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then(save)));
  e.respondWith(fetch(e.request).then(save).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./app.html'))));
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => l[0]?.focus())); });

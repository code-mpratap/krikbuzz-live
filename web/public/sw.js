// Network first, saved copy when offline: the app shell and the last scorecard seen keep working without a connection.
const CACHE = 'krikbuzz-v2';
const keep = (url) => url.origin === location.origin && (!url.pathname.startsWith('/api/') || /^\/api\/matches(\/[^/]+)?$/.test(url.pathname));

self.addEventListener('install', (e) => e.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !keep(url)) return;
  const key = e.request.mode === 'navigate' ? '/' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (url.pathname.startsWith('/assets/')) {
      const hit = await cache.match(key);
      if (hit) return hit;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok) await cache.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw err;
    }
  })());
});

self.addEventListener('push', (e) => {
  const n = e.data?.json() ?? { title: 'Wicket!', body: '', matchId: 'demo' };
  // Same tag per match: a new wicket replaces the old notice instead of piling up.
  e.waitUntil(self.registration.showNotification(n.title, {
    body: n.body, tag: `wicket-${n.matchId}`, renotify: true, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: `/?match=${encodeURIComponent(n.matchId)}` },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url } = e.notification.data;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    if (!open.length) return self.clients.openWindow(url);
    const client = await open[0].focus();
    return client.navigate(url).catch(() => self.clients.openWindow(url));
  }));
});

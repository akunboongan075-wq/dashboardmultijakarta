/* Service worker dashboard: hanya menyimpan TAMPILAN aplikasi.
   File Excel (data) & API GitHub TIDAK pernah di-cache, jadi data selalu terbaru. */
const CACHE = 'dash-shell-v1';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;      // API GitHub dll: biarkan langsung
  if (/\.xlsx?$/i.test(url.pathname)) return;                              // data: selalu dari jaringan
  e.respondWith(
    fetch(req).then(res => {                                               // tampilan: jaringan dulu, cache bila offline
      if (res.ok){ const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html')))
  );
});

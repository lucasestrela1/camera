const C = 'smartcam-v9';
const APP = ['./', 'index.html', 'app.js', 'compose.js', 'scene.js', 'media.js', 'tracker.js', 'label.js', 'anchor.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(APP)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(Promise.all(['smartcam-v1', 'smartcam-v2', 'smartcam-v3', 'smartcam-v4', 'smartcam-v5', 'smartcam-v6', 'smartcam-v7', 'smartcam-v8'].map(k => caches.delete(k))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const own = new URL(e.request.url).origin === location.origin;
  e.respondWith((async () => {
    const c = await caches.open(C), hit = await c.match(e.request);
    if (hit && !own) return hit; // IA e modelo: cache primeiro
    try { // CORS nos arquivos externos, senão não dá para guardar para uso offline.
      const r = await (own ? fetch(e.request) : fetch(e.request.url, { mode: 'cors' })); if (r.ok && !r.redirected) c.put(e.request, r.clone()); return r; }
    catch (err) { if (hit) return hit; throw err; }
  })());
});

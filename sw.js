const C = 'smartcam-v15';
const APP = ['./', 'index.html', 'app.js', 'media.js', 'tracker.js', 'brain.js', 'composer.js', 'scenery.js', 'anchor.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(APP.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('smartcam-') && k !== C).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const own = new URL(e.request.url).origin === location.origin;
  e.respondWith((async () => {
    const c = await caches.open(C), hit = await c.match(e.request);
    if (hit && !own) return hit; // IA e modelo: cache primeiro
    try { // CORS nos arquivos externos, senão não dá para guardar para uso offline.
      const r = await (own ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request.url, { mode: 'cors' })); if (r.ok && (!own || !r.redirected)) c.put(e.request, r.clone()); return r; }
    catch (err) { if (hit) return hit; throw err; }
  })());
});

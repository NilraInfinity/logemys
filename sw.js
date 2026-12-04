/* Logemys · funcionamiento sin conexión. © 2026 Arlington Fernando Martínez Quintero. Todos los derechos reservados. */
const CACHE = 'logemys-0.0.5-barras';
const ARCHIVOS = ['./', './index.html', './app.js', './catalogo.json', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-180.png', './fonts/nunito-latin-400-normal.woff2', './fonts/nunito-latin-700-normal.woff2', './fonts/nunito-latin-800-normal.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Responde desde la caché y actualiza en segundo plano (la siguiente apertura usa la versión nueva).
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const enCache = await cache.match(req, { ignoreSearch: true });
    const red = fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
    return enCache || (await red) || cache.match('./index.html');
  }));
});

// Guarda toda la app en el teléfono para que funcione sin conexión.
const V = 'lector-v5';
const FILES = ['./', 'index.html', 'app.js', 'align.js', 'epub.js', 'jszip.min.js', 'dict.json', 'fonts.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', "fonts/atkinson-hyperlegible-latin-400-italic.woff2","fonts/atkinson-hyperlegible-latin-400-normal.woff2","fonts/atkinson-hyperlegible-latin-700-normal.woff2","fonts/crimson-pro-latin-400-italic.woff2","fonts/crimson-pro-latin-400-normal.woff2","fonts/crimson-pro-latin-700-normal.woff2","fonts/eb-garamond-latin-400-italic.woff2","fonts/eb-garamond-latin-400-normal.woff2","fonts/eb-garamond-latin-700-normal.woff2","fonts/familjen-grotesk-latin-400-italic.woff2","fonts/familjen-grotesk-latin-400-normal.woff2","fonts/familjen-grotesk-latin-700-normal.woff2","fonts/literata-latin-400-italic.woff2","fonts/literata-latin-400-normal.woff2","fonts/literata-latin-700-normal.woff2","fonts/lora-latin-400-italic.woff2","fonts/lora-latin-400-normal.woff2","fonts/lora-latin-700-normal.woff2","fonts/merriweather-latin-400-italic.woff2","fonts/merriweather-latin-400-normal.woff2","fonts/merriweather-latin-700-normal.woff2"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
// Primero lo guardado; si hay conexión, se actualiza en segundo plano para la próxima vez.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (e.request.mode === 'navigate' ? c.match('index.html') : Response.error());
  }));
});

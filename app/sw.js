/* Service worker: offline app shell + cross-origin isolation (COOP/COEP) so WASM can use threads and memory can be
 * measured.  Only same-origin GETs are handled; nothing is sent anywhere. Bump VERSION to refresh the cache. */
const VERSION = 'tc-app-0.2.0', SHELL = ['./', 'index.html', 'styles.css', 'src/main.js', 'src/viewer.js', 'src/diag.js', 'src/worker.js', 'src/core/metadata.js', 'manifest.webmanifest', 'icons/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tc-app-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
function isolate(r) {
  if (!r || r.status === 0 || r.type === 'opaque') return r; const h = new Headers(r.headers);
  h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/models/')) return;                                  // large optional model files: never cached here
  e.respondWith((async () => {
    const c = await caches.open(VERSION); const hit = await c.match(e.request, { ignoreSearch: true }); if (hit) return isolate(hit);
    const r = await fetch(e.request); if (r.ok && r.status === 200) c.put(e.request, r.clone()); return isolate(r);
  })());
});

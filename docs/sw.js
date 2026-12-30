// Halaman & kod: rangkaian dahulu. Fail besar dalam lib/: simpanan dahulu. Naikkan nombor bila fail lib berubah.
const C = 'petik-v1';
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(['./', 'app.js', 'worker.js', 'flow.js', 'manifest.webmanifest', 'icons/icon-192.png', 'lib/syne.woff2', 'lib/vision_bundle.js', 'lib/vision_wasm_internal.js', 'lib/vision_wasm_internal.wasm', 'lib/hand_landmarker.bin'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('petik-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const net = () => fetch(e.request, e.request.mode === 'navigate' ? {} : { cache: 'no-cache' }).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; });
  e.respondWith(e.request.url.includes('/lib/') ? caches.match(e.request).then(r => r || net()) : net().catch(() => caches.match(e.request)));
});

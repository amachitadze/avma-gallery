// AvmaDrive service worker. Every same-origin request goes to the network first (so a new version published on the
// server is picked up automatically, no version bumps needed) and falls back to the saved copy when offline or slow.
const CACHE = 'avmadrive';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'assets/css/inter.css', 'assets/css/fontawesome.css', 'assets/css/tailwind.css', 'assets/css/googlesans.css', 'assets/css/theme.css', 'assets/js/i18n.js', 'assets/lang/es.js', 'assets/js/app.js', 'assets/js/extras.js', 'assets/js/features.js', 'assets/js/editor.js', 'assets/js/trash.js', 'assets/js/update.js', 'version.js', 'assets/js/changelog.js', 'assets/fonts/googlesans-latin.woff2', 'assets/fonts/googlesans-latin-ext.woff2', 'assets/fonts/googlesans-georgian.woff2', 'assets/vendor/leaflet/leaflet.css', 'assets/vendor/leaflet/leaflet.js', 'assets/vendor/leaflet/images/layers.png', 'assets/vendor/leaflet/images/layers-2x.png', 'assets/vendor/leaflet/images/marker-icon.png', 'assets/vendor/leaflet/images/marker-icon-2x.png', 'assets/vendor/leaflet/images/marker-shadow.png', 'assets/fonts/fa-solid-900.woff2', 'assets/fonts/inter-latin-ext.woff2', 'assets/fonts/inter-latin.woff2', 'assets/icons/icon-192.png', 'assets/icons/icon-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(CORE.map((u) => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('avmadrive') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function networkFirst(r, ms) {
  return new Promise((resolve) => {
    let done = false;
    const fallback = () => caches.match(r, { ignoreSearch: true })
      .then((m) => m || (r.mode === 'navigate' ? caches.match('index.html', { ignoreSearch: true }) : null))
      .then((m) => m || (r.mode === 'navigate' ? caches.match('./', { ignoreSearch: true }) : null));
    const timer = setTimeout(() => { fallback().then((m) => { if (m && !done) { done = true; resolve(m); } }); }, ms);
    fetch(r).then((res) => {
      clearTimeout(timer);
      if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(r, cp)); }
      if (!done) { done = true; resolve(res); }
    }).catch(() => {
      clearTimeout(timer);
      if (done) return;
      fallback().then((m) => { done = true; resolve(m || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })); });
    });
  });
}
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(networkFirst(r, 4000));
});

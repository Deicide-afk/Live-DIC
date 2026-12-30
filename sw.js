// RR Dashboard – offline copy of the app itself (your data is kept by Firebase on the phone, not here).
// index.html, firebase-sync.js and the other app files are "network first": when there is a signal you always get the newest
// version; with no signal the last saved copy opens, so the app still starts.
const CACHE = 'rr-app-v5';
const SHELL = ['./', 'index.html', 'firebase-sync.js', 'firebase-config.js', 'manifest.webmanifest', 'dic-history.js', 'sales-plan.js',
               'icons/favicon.svg', 'icons/favicon-64.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  // No skipWaiting here: a new version waits until the person taps "Update", so nothing is reloaded in the middle of typing.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), 4000))]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? await cache.match('./') : undefined) || Response.error();
  }
}
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res && res.ok) cache.put(req, res.clone());
  return res;
}
async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const fresh = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || fresh;
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.includes('/videos/')) return;                       // big files and range requests: leave to the browser
    if (url.pathname.startsWith('/icons/') || /\/icons\//.test(url.pathname)) { e.respondWith(cacheFirst(req)); return; }
    e.respondWith(networkFirst(req));
    return;
  }
  // Firebase JavaScript from Google's CDN: keep a copy so the app can start offline
  if (url.hostname === 'www.gstatic.com' && url.pathname.includes('/firebasejs/')) { e.respondWith(staleWhileRevalidate(req)); return; }
  // everything else (Firestore data, sign-in) goes straight to the network
});

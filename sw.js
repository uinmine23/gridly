// Offline support for the installed web app (iPhone / iPad / browsers).
// Online: always fetch the newest files (and refresh the cache).
// Offline: use the cached copy, so Gridly still opens without internet.
const CACHE = 'gridly-20261212092528';
const FILES = [
    './',
    './index.html',
    './styles.css',
    './manifest.webmanifest',
    './icon.png',
    './icons/apple-touch-icon.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    "./js/adjust.js",
    "./js/app.js",
    "./js/crop.js",
    "./js/editor.js",
    "./js/export.js",
    "./js/geometry.js",
    "./js/grid.js",
    "./js/history.js",
    "./js/layers.js",
    "./js/layouts.js",
    "./js/platform.js",
    "./js/photoedit.js",
    "./js/position.js",
    "./js/projects.js",
    "./js/render.js",
    "./js/slides.js",
    "./js/state.js",
    "./js/storage.js",
    "./js/util.js",
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
  );
});

// App-shell cache. Bump CACHE_VERSION whenever the shell changes so installed
// clients pick up the new files.

const CACHE_VERSION = 'v1';
const CACHE_NAME = `picklevision-${CACHE_VERSION}`;

const APP_SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'styles/main.css',
  'js/main.js',
  'js/app.js',
  'js/ball.js',
  'js/camera.js',
  'js/court.js',
  'js/dom.js',
  'js/players.js',
  'js/scoring.js',
  'js/state.js',
  'js/ui.js',
  'js/viewport.js',
  'js/lib/ball-detect.js',
  'js/lib/ball-track.js',
  'js/lib/court-detect.js',
  'js/lib/geometry.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin) {
    // Network-first: pick up app updates immediately, fall back to cache when offline.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Model and font CDNs: cache-first so the app still works offline after one visit.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});

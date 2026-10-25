// Service Worker for CleverSplit PWA
const CACHE_NAME = 'cleversplit-cache-v4';
const STATIC_ASSETS = [
  '/',
  '/split',
  '/favicon.ico',
  '/manifest.json',
  '/split/manifest.json',
  '/assets/qrcode.min.js',
  '/assets/favicon-48.png',
  '/assets/favicon-96.png',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/apple-touch-icon.png',
  '/assets/favicon-32.png'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  // Let network handle Firebase, Google Auth, and dynamic API queries
  if (
    event.request.url.includes('googleapis.com') ||
    event.request.url.includes('google.com') ||
    event.request.url.includes('gstatic.com') ||
    event.request.url.includes('firebaseio.com') ||
    event.request.url.includes('/api/') ||
    event.request.method !== 'GET'
  ) {
    return;
  }

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});

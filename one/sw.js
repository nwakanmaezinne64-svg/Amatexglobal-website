const CACHE_PREFIX = 'amatex-one-';
const CACHE = 'amatex-one-v3';
const APP_SHELL = [
  '/one/',
  '/one/index.html',
  '/one/manifest.json',
  '/one/icon.svg',
  '/one/market.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Keep this worker limited to this app's own same-origin directory.
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/one/')) {
    return;
  }

  // Never cache API-like, query-string, or other potentially user-specific URLs.
  if (url.search || url.pathname.startsWith('/one/api/')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch {
        return (await caches.match('/one/index.html')) ||
          new Response('You are offline. Please reconnect and try again.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
      }
    })());
    return;
  }

  // Cache only the app's known static files; do not intercept arbitrary GETs.
  const isAppStaticFile = APP_SHELL.includes(url.pathname) ||
    url.pathname === '/one/sw.js';

  if (!isAppStaticFile) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone());
      }
      return response;
    } catch {
      return new Response('This app resource is unavailable offline.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});

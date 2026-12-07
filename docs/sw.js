/* Maa Ashapura CRM service worker (PWA shell, modelled on Shashwat Group CRM).
   - Navigations: network-first, cached app-shell fallback (offline launch).
   - Static assets (scripts/styles/images/fonts): cache-first.
   - Everything cross-origin (Supabase, GitHub, Google) is NEVER intercepted.
   Bump CACHE_NAME on shell changes to invalidate old caches. */
const CACHE_NAME = 'mae-crm-shell-v1';
const PRECACHE_URLS = ['./', './index.html', './manifest.webmanifest', './logo-cylinders.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch Supabase/GitHub/Google APIs

  // App-shell navigations: network first, cached shell fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // Static assets: cache-first, then network (and refresh the cache copy).
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});

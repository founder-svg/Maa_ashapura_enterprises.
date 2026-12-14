/* Maa Ashapura CRM service worker (PWA shell).
   - Navigations: network-first, cached app-shell fallback (offline launch).
   - Static assets: network-first with cache fallback. This guarantees a new
     deploy is picked up on the next load (previously cache-first kept old
     hashed JS — and therefore old PDF/bill branding — alive on devices).
   - Everything cross-origin (Supabase, GitHub, Google) is NEVER intercepted.
   Bump CACHE_NAME on shell changes to force a clean cache. */
const CACHE_NAME = 'mae-crm-shell-v5';
const PRECACHE_URLS = ['./', './index.html', './manifest.webmanifest'];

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

  // Never cache update probes.
  if (url.searchParams.has('app-update-check')) return;

  // App-shell navigations: network first, cached shell fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // Static assets: network-first (so new bundles always win), cache fallback offline.
  event.respondWith(
    fetch(request)
      .then((response) => {
        const len = response.headers.get('content-length');
        const ctype = (response.headers.get('content-type') || '').toLowerCase();
        const isJsOrCss = /\.(js|css|webmanifest)(\?|$)/.test(url.pathname);
        const validPayload = len !== '0' && (!isJsOrCss || !ctype.includes('text/html'));
        if (response && response.status === 200 && response.type === 'basic' && validPayload) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});

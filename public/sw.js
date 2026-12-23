const CACHE_NAME = '__CACHE_VERSION__'.startsWith('__') ? 'airshare-dev-v2' : '__CACHE_VERSION__';
const PRECACHE_ASSETS = /*__PRECACHE_ASSETS__*/ [];
const FALLBACK_PRECACHE = PRECACHE_ASSETS.length > 0
  ? PRECACHE_ASSETS
  : ['/', '/index.html', '/manifest.json', '/icon.svg'];

const SHARE_DB_NAME = 'airshare-share-target';
const SHARE_STORE_NAME = 'inbox';

function saveSharedToIndexedDB(payload) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SHARE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
        db.createObjectStore(SHARE_STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
      tx.objectStore(SHARE_STORE_NAME).put(payload, 'latest');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
    req.onerror = () => reject(req.error);
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(FALLBACK_PRECACHE))
      .catch((err) => {
        console.warn('[SW] Precache warning:', err);
      })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
      )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Web Share Target POST receiver (stores files/text in IndexedDB & redirects to /?shared=1)
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get('title') || '');
          const text = String(formData.get('text') || '');
          const sharedUrl = String(formData.get('url') || '');
          const files = formData
            .getAll('files')
            .filter((entry) => entry && typeof entry !== 'string');

          await saveSharedToIndexedDB({
            title,
            text,
            url: sharedUrl,
            files,
            timestamp: Date.now(),
          });
        } catch (err) {
          console.warn('[SW] Share target error:', err);
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
    return;
  }

  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  // Never cache local signaling API or WebSocket endpoints
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return;

  // Network-first for HTML navigations so online updates apply immediately, offline falls back cleanly
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', clone));
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
    );
    return;
  }

  // Cache-first for static bundled assets (hashed JS/CSS/icons/manifest)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      });
    })
  );
});

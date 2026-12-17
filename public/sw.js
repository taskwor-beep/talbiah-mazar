importScripts("https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js");

const CACHE_NAME = 'mazar-v5';
const STATIC_ASSETS = [
  '/manifest.json',
  '/logo-app.png',
  '/logo-circle.png',
  '/icons/icon-192.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept APK downloads
  if (url.pathname.startsWith('/downloads/')) return;

  // 1. Navigation requests (SPA HTML pages): NETWORK FIRST with safe fallback to index.html
  if (event.request.mode === 'navigate' || event.request.destination === 'document') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          const indexFallback = (await caches.match('/index.html')) || (await caches.match('/'));
          return indexFallback || new Response('Offline', { status: 503, statusText: 'Offline' });
        })
    );
    return;
  }

  // 2. Static Assets: Cache first with Network fallback
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      return cachedResponse || fetch(event.request).catch(() => new Response('', { status: 504 }));
    })
  );
});

// 3. Handle Push Notifications while app is closed (Fallback for non-OneSignal pushes)
self.addEventListener('push', (event) => {
  if (!event.data) return;
  try {
    const rawData = event.data.json();
    const broadcastToOpenClients = self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          client.postMessage({ type: 'mazar:push-received', payload: rawData });
        }
      })
      .catch(() => {});

    // OneSignalSDK.sw.js handles its own push notifications natively
    if (rawData && (rawData.custom || rawData.onesignal || rawData.notificationId)) {
      event.waitUntil(broadcastToOpenClients);
      return;
    }
    const options = {
      body: rawData.body || 'لديك تحديث جديد حول رحلتك',
      icon: rawData.icon || '/logo-circle.png',
      badge: '/logo-circle.png',
      vibrate: [200, 100, 200, 100, 200],
      data: {
        url: rawData.url || '/'
      }
    };
    event.waitUntil(
      Promise.all([
        broadcastToOpenClients,
        self.registration.showNotification(rawData.title || 'مزار - إشعار جديد', options)
      ])
    );
  } catch (e) {
    // Non-JSON push payload
  }
});

// 4. Open app when notification is clicked
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let client of windowClients) {
        if (client.url.includes(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});

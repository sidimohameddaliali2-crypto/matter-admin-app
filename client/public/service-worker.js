/* eslint-disable no-restricted-globals */

const CACHE_NAME = 'delivery-tracker-v5-bag-reminders';
const OFFLINE_URL = '/driver-mobile';

const isDriverAuditPath = pathname => pathname === '/driver-audit-view'
  || pathname === '/api/driver-audits/session'
  || pathname === '/api/session' || pathname === '/api/session/refresh'
  || pathname.startsWith('/api/reporting/')
  || pathname.startsWith('/report-data/') || pathname.startsWith('/report-assets/');
const isCustomerServiceApi = pathname => /^\/api\/customer-service(?:-capture)?(?:\/|$)/i.test(pathname);
const isDeliveryHistoryPath = pathname => /\/api\/deliveries\/[^/]+\/history\/?$/i.test(pathname);
const isDispatcherFleetPath = pathname => /^\/api\/dispatcher-fleet(?:\/|$)/i.test(pathname);
const isKitchenComponentsPath = pathname => /^\/api\/menus\/[^/]+\/kitchen-components\/?$/.test(pathname);

const STATIC_ASSETS = [
  '/driver-mobile',
  '/static/css/main.css',
  '/manifest.json',
  '/images/delivery-bag.png',
  '/images/location-icon.png'
];

self.addEventListener('install', (event) => {
  console.log('[Service Worker] Installing...');
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[Service Worker] Caching static assets');
      return cache.addAll(STATIC_ASSETS).catch(err => {
        console.error('[Service Worker] Cache addAll error:', err);
      });
    }).then(() => {
      console.log('[Service Worker] Skip waiting');
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  console.log('[Service Worker] Activating...');
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Deleting old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(async () => {
      const cache = await caches.open(CACHE_NAME);
      const requests = await cache.keys();
      await Promise.all(requests.filter(request => {
        const url = new URL(request.url);
        return url.origin === location.origin && (isDriverAuditPath(url.pathname) || isCustomerServiceApi(url.pathname) || isDispatcherFleetPath(url.pathname) || isDeliveryHistoryPath(url.pathname)
          || url.pathname.startsWith('/api/traceability/') || isKitchenComponentsPath(url.pathname));
      }).map(request => cache.delete(request)));
      console.log('[Service Worker] Claiming clients');
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (url.origin !== location.origin) {
    return;
  }

  if (isDriverAuditPath(url.pathname)) return;
  if (isCustomerServiceApi(url.pathname)) {
    event.respondWith(fetch(request, { cache: 'no-store' }).catch(() => new Response(
      JSON.stringify({ success: false, offline: true, message: 'Connect to access Customer Service.' }),
      { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    )));
    return;
  }
  if (isDeliveryHistoryPath(url.pathname) || isDispatcherFleetPath(url.pathname) || url.pathname.startsWith('/api/traceability/')) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (url.pathname === '/api/matter/subscriptions/kitchen-inputs'
    || url.pathname === '/api/matter/subscriptions/delivery-on-date'
    || isKitchenComponentsPath(url.pathname)
    || /^\/api\/bag-refunds(?:\/|$)/.test(url.pathname)
    || /^\/api\/bag-followups(?:\/|$)/.test(url.pathname)
    || /^\/api\/collections(?:\/|$)/.test(url.pathname)
      || /^\/api\/collection-refund-portal(?:\/|$)/.test(url.pathname)
      || /^\/api\/collection-refund-links(?:\/|$)/.test(url.pathname)
    || /^\/api\/bag-operations(?:\/|$)/.test(url.pathname)
    || /^\/api\/matter\/subscriptions\/[^/]+\/delivery-comparison$/.test(url.pathname)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && request.method === 'GET') {
            const responseClone = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return response;
        })
        .catch(async () => {
          if (request.method === 'GET') {
            const cachedResponse = await caches.match(request);
            if (cachedResponse) {
              console.log('[Service Worker] Serving cached API response for:', request.url);
              return cachedResponse;
            }
          }
          
          return new Response(
            JSON.stringify({ 
              success: false, 
              offline: true,
              message: 'You are offline. Changes will be synced when online.' 
            }),
            { 
              status: 503,
              headers: { 'Content-Type': 'application/json' }
            }
          );
        })
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });
          return response;
        })
        .catch(async () => {
          const cachedResponse = await caches.match(request);
          if (cachedResponse) return cachedResponse;
          return caches.match(OFFLINE_URL);
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).then((response) => {
        if (response.ok) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });
        }
        return response;
      });
    })
  );
});

self.addEventListener('sync', (event) => {
  console.log('[Service Worker] Background sync:', event.tag);
  
  if (event.tag === 'sync-deliveries') {
    event.waitUntil(syncOfflineData());
  }
});

async function syncOfflineData() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const requests = await cache.keys();
    
    const offlineRequests = requests.filter(req => 
      ['POST', 'PUT', 'PATCH'].includes(req.method)
    );

    console.log('[Service Worker] Syncing', offlineRequests.length, 'offline requests');

    for (const request of offlineRequests) {
      try {
        await fetch(request.clone());
        await cache.delete(request);
        console.log('[Service Worker] Synced request:', request.url);
      } catch (error) {
        console.error('[Service Worker] Failed to sync request:', error);
      }
    }

    const clients = await self.clients.matchAll();
    clients.forEach(client => {
      client.postMessage({ type: 'SYNC_COMPLETE' });
    });
  } catch (error) {
    console.error('[Service Worker] Sync error:', error);
  }
}

self.addEventListener('message', (event) => {
  console.log('[Service Worker] Message received:', event.data);

  if (event.data?.type === 'DELIVERY_HISTORY_NETWORK_ONLY') {
    event.ports[0]?.postMessage('delivery-history-v1');
    return;
  }
  if (event.data?.type === 'DRIVER_AUDIT_NETWORK_ONLY') {
    event.ports[0]?.postMessage('reporting-v1');
    return;
  }
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  
  if (event.data && event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.delete(CACHE_NAME).then(() => {
        console.log('[Service Worker] Cache cleared');
        return self.registration.update();
      })
    );
  }
});

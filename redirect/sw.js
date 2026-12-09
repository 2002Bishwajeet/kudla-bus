importScripts('moved.js');

self.addEventListener('install', () => self.skipWaiting());

// Workbox names its caches after the scope; the offline map cache is left for the new app to move.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.includes(self.registration.scope)) await caches.delete(name);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(moved(client.url));
    })(),
  );
});

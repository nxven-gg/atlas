const shell = __FILES__
const prefix = 'atlas-' + self.registration.scope + '-'
const cacheName = prefix + '__VERSION__'
self.addEventListener('install', (event) => {
  const files = shell.map((path) => new Request(new URL(path, self.registration.scope), { cache: 'reload' }))
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      await Promise.all(
        keys.filter((key) => key.startsWith(prefix) && key !== cacheName).map((key) => caches.delete(key)),
      )
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return
  const path =
    request.mode === 'navigate'
      ? 'index.html'
      : request.url.slice(self.registration.scope.length).split('?')[0]
  if (!shell.includes(path)) return
  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(path)) || fetch(request)))
})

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
      // A previous cache-first worker may have served the retired page on
      // this launch. Refresh only the explicit planner link on upgrade.
      const upgrading = keys.some((key) => key.startsWith(prefix) && key !== cacheName)
      await self.clients.claim()
      if (upgrading) {
        const tabs = await self.clients.matchAll({ type: 'window' })
        // Navigation waits for activation to complete, so don't block it here.
        for (const tab of tabs) {
          if (tab.url.startsWith(self.registration.scope) && new URL(tab.url).searchParams.has('directions'))
            void tab.navigate(tab.url).catch(() => {})
        }
      }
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
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request, { cache: 'no-cache', signal: AbortSignal.timeout(5000) })
          if (response.ok) return response
        } catch {
          /* The installed shell is available offline. */
        }
        return (await (await caches.open(cacheName)).match('index.html')) || Response.error()
      })(),
    )
    return
  }
  event.respondWith(caches.open(cacheName).then(async (cache) => (await cache.match(path)) || fetch(request)))
})

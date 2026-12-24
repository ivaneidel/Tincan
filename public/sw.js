// The build fills in the file list and version (see vite.config.ts).
const FILES = ['__FILES__'].flat()
const PREFIX = 'tincan-', CACHE = PREFIX + '__VERSION__'

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE)
  // Skip the browser's own cache, which may still hold the previous version.
  await cache.addAll(['./', ...FILES].map(f => new Request(f, { cache: 'reload' })))
  await self.skipWaiting()
})()))

self.addEventListener('activate', e => e.waitUntil((async () => {
  // Other apps may live on the same domain: only ever touch our own caches.
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name)
  await self.clients.claim()
})()))

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return
  const kept = async key => (await caches.open(CACHE)).match(key, { ignoreSearch: true })
  if (e.request.mode === 'navigate') {
    // Newest page when there is a network, the kept one when there is none or it is too slow.
    e.respondWith((async () => {
      const page = await kept('./')
      const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => (r.ok || !page ? r : page))
      if (!page) return fresh
      return Promise.race([fresh.catch(() => page), new Promise(ok => setTimeout(() => ok(page), 3000))])
    })())
  } else e.respondWith(kept(e.request).then(hit => hit || fetch(e.request)))
})

// Opens without a network. Pages: network first. Hashed assets never change: cache first.
const CACHE = 'tincan-1'
self.addEventListener('install', e => e.waitUntil(self.skipWaiting()))
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== location.origin) return
  const save = r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)) } return r }
  const cached = () => caches.match(e.request, { ignoreSearch: true })
  e.respondWith(url.pathname.includes('/assets/')
    ? cached().then(hit => hit || fetch(e.request).then(save))
    : fetch(e.request).then(save).catch(async () => (await cached()) || Response.error()))
})

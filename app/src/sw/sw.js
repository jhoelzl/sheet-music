// Service worker template. The Vite build (see vite.config.ts) replaces the
// placeholders with the real asset list and a version hash.
const VERSION = '__VERSION__'
const PRECACHE = /*PRECACHE*/[]
const CACHE = `sm-shell-${VERSION}`
const SCOPE = self.registration.scope
const NAV_TIMEOUT_MS = 4000

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(PRECACHE.map((url) => new Request(new URL(url, SCOPE), { cache: 'reload' })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('sm-shell-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})

async function navigate(request) {
  const cache = await caches.open(CACHE)
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), NAV_TIMEOUT_MS)
    const response = await fetch(request, { signal: controller.signal })
    clearTimeout(timer)
    if (response.ok) await cache.put(SCOPE, response.clone())
    return response
  } catch {
    return (await cache.match(SCOPE)) ?? Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return
  if (request.mode === 'navigate') { event.respondWith(navigate(request)); return }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    const hit = await cache.match(request, { ignoreSearch: false })
    if (hit) return hit
    const response = await fetch(request)
    if (response.ok && new URL(request.url).pathname.includes('/assets/')) await cache.put(request, response.clone())
    return response
  })())
})

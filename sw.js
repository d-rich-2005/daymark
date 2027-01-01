// Keeps a copy of the app on the phone so it opens without a connection. The build fills in the version and files.
const version = '9ebf58184abf', files = ["./","account.mjs","config.mjs","core.mjs","host.mjs","icon-180.png","icon-192.png","icon-512.png","index.html","manifest.webmanifest","phone.css","phone.mjs","privacy.html","screens.mjs","store.mjs","style.css","sync.mjs","ui.mjs"], pictures = 'daymark-pictures'
const cacheName = `daymark-app-${version}`

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName)
  await cache.addAll(files.map(file => new Request(file, { cache: 'reload' })))
  await self.skipWaiting()
})()))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('daymark-app-') && name !== cacheName) await caches.delete(name)
  await self.clients.claim()
})()))
self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  event.respondWith((async () => {
    if (url.pathname.includes('/pictures/')) return await (await caches.open(pictures)).match(url.pathname) ?? new Response('', { status: 404 })
    const cache = await caches.open(cacheName)
    return await cache.match(request.mode === 'navigate' && !url.pathname.endsWith('/privacy.html') ? './' : request, { ignoreSearch: true }) ?? fetch(request)
  })())
})

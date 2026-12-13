// The offline app shell. vite.config.ts fills in VERSION (a hash of the build) and FILES (every built file
// plus public/) and writes this to dist/sw.js. Built files are cache-first (their names change with their
// content); the page itself is network-first, so the first load with any network gets a new deploy.
// /api is never cached: interviews recorded offline are kept in IndexedDB and uploaded by the app.
const VERSION = '__VERSION__'
const FILES = __FILES__
const CACHE = `shell-${VERSION}`
const NETWORK_WAIT_MS = 4000 // slower than this (2G), the saved page opens; the update still installs

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  const url = new URL(req.url)
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (req.mode === 'navigate') {
    // Every route is the same index.html. This build's copy is in the cache with the files it names.
    const saved = () => caches.match('/index.html', { cacheName: CACHE })
    const net = fetch(req)
    e.respondWith(
      new Promise((resolve) => {
        const timer = setTimeout(() => saved().then((r) => r && resolve(r)), NETWORK_WAIT_MS)
        net.then(
          (r) => (clearTimeout(timer), resolve(r)),
          () => (clearTimeout(timer), saved().then((r) => resolve(r ?? Response.error()))),
        )
      }),
    )
    return
  }
  e.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit ?? fetch(req)))
})

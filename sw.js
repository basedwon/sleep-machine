// sw.js

const scope = self.registration.scope
const prefix = 'sleep-machine:' + scope + ':'
const cacheName = prefix + '7d4e1e0cbacd2fcf54f1860969f4f8371e593b3dc4cfe499dd1267ca56e1160b'
const assets = {
  "index.html": "sha256-8o4ObvSzsx76SYys5EY2/nIwIp2H1aLOTbKprl6cZ2s=",
  "manifest.webmanifest": "sha256-iA9dTKd46TH1golMKYgdQjM80uT4oJ9qPA7DchYuR2E=",
  "icon-192.png": "sha256-2KCNVRVJYxClJAVLNgw2b3xkxPKjC9Wg5WH9Xrp2kIk=",
  "icon-512.png": "sha256-MKff27D6OozPKohdAsTf8EtGkDo0MOq0lykBf8g/BKQ="
}
const urls = new Map(Object.keys(assets).map(file => [
  new URL(file, scope).href, assets[file],
]))
const page = new URL('index.html', scope).href

async function install() {
  const cache = await caches.open(cacheName)
  const requests = [...urls].map(([url, integrity]) =>
    new Request(url, { cache: 'reload', integrity })
  )
  // Cache.addAll rejects the whole batch if any resource is unavailable
  // or fails integrity. Keep the previous active worker in that case.
  await cache.addAll(requests)
  await self.skipWaiting()
}

async function activate() {
  const names = await caches.keys()
  await Promise.all(names.filter(name =>
    name.startsWith(prefix) && name !== cacheName
  ).map(name => caches.delete(name)))
  // Claim navigation without forcing an open clock or alarm to reload.
  await self.clients.claim()
}

function cacheKey(request) {
  if (request.method !== 'GET') return null
  const url = new URL(request.url)
  url.search = ''
  url.hash = ''
  if (url.href === scope) return page
  return urls.has(url.href) ? url.href : null
}

async function serve(key) {
  const cache = await caches.open(cacheName)
  const response = await cache.match(key)
  if (response) return response
  // A cache can be evicted. Recover only this release's expected bytes.
  const fresh = await fetch(new Request(key, {
    cache: 'reload',
    integrity: urls.get(key),
  }))
  if (fresh.ok) await cache.put(key, fresh.clone())
  return fresh
}

self.addEventListener('install', event => event.waitUntil(install()))
self.addEventListener('activate', event => event.waitUntil(activate()))
self.addEventListener('fetch', event => {
  const key = cacheKey(event.request)
  if (key) event.respondWith(serve(key))
})

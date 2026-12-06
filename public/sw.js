const version = 'marknad-shell-1.0.6';
const root = new URL('./', self.registration.scope);
const assets = ['./', './app.js', './style.css', './manifest.webmanifest', './icon.png', './icon192.png', './icon-maskable.png', './apple-touch-icon.png'];
const urls = assets.map(path => new URL(path, root).href);

self.oninstall = event => event.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(urls.map(url => new Request(url, {cache: 'reload'})));
  await self.skipWaiting();
})());

self.onactivate = event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('marknad-shell-') && key !== version) await caches.delete(key);
  }
  await self.clients.claim();
})());

self.onfetch = event => {
  const request = event.request;
  if (request.method !== 'GET' || !urls.includes(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    return await cache.match(request) || fetch(request);
  })());
};

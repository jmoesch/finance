const cache='marknad-shell-1.0.1';
self.oninstall=e=>e.waitUntil(caches.open(cache).then(c=>c.addAll(['./','./app.js','./style.css','./manifest.webmanifest','./icon.png','./icon192.png'])));
self.onfetch=e=>{if(new URL(e.request.url).pathname.includes('/api/'))return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)))};

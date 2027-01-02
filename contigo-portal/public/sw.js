// Guarda solo la parte fija de la aplicación. Ningún dato del cliente pasa por aquí.
const VERSION = 'contigo-1', FIJOS = ['./', 'styles.css', 'config.js', 'acceso.js', 'contenido.js', 'app.js', 'manifest.webmanifest', 'assets/logo-gt.webp', 'assets/emblema.webp', 'assets/icono-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FIJOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(x => x !== VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok && (u.pathname.includes('/assets/') || FIJOS.some(f => u.pathname.endsWith('/' + f.replace('./', ''))))) { const c = r.clone(); caches.open(VERSION).then(k => k.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});

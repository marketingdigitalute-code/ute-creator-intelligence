// Avisos al celular. No guarda copias de ARTI: la app siempre abre la versión publicada.
const BASE = new URL('./', self.location.href).href;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { /* sin datos: se muestra un aviso genérico */ }
  e.waitUntil(self.registration.showNotification(d.title || 'ARTI', { body: d.body || '', icon: `${BASE}img/arti-192.png`, tag: d.id || 'arti', renotify: true, requireInteraction: true, data: { id: d.id || '' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const id = e.notification.data?.id; const hash = /^[\w-]{1,64}$/.test(id || '') ? `#listo/${id}` : '#planificacion';
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find((c) => c.url.startsWith(BASE));
    if (w) { w.postMessage({ hash }); return w.focus(); } // sin recargar: no se pierde lo que se esté escribiendo
    return self.clients.openWindow(BASE + hash);
  })());
});

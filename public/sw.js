// Service worker minimo: nessuna cache aggressiva (il gioco è in tempo reale),
// serve solo a soddisfare i requisiti di installabilità del browser.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request).catch(() => new Response('', { status: 503 })));
});

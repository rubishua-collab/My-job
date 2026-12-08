// Service worker: מקבל התראות Push גם כשהאתר סגור, ופותח את השינוי המדויק בלחיצה (אחרי התחברות).
// לא שומר נתונים עסקיים במטמון.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'חשבון שותפים', {
    body: d.body || 'שינוי חדש', tag: d.tag, data: { url: d.url || '/#/events' }, dir: 'rtl', lang: 'he',
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', renotify: false,
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/#/events';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); c.postMessage({ url: url.replace(/^\//, '') }); return; }
    }
    await self.clients.openWindow(url);
  })());
});

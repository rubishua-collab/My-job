// Service worker: שומר את מעטפת האפליקציה לפתיחה מהירה. נתונים תמיד מהשרת (לא נשמרים במכשיר).
const V = 'yoman-v118';
const SHELL = ['/', '/index.html', '/coll.html', '/js/coll-page.js', '/js/coll-between.js', '/js/coll-auth.js', '/js/cauth.js', '/js/between-view.js', '/css/app.css', '/js/app.js', '/js/api.js', '/js/ui.js', '/js/acc.js', '/js/wa-ui.js', '/js/calc.js', '/js/settle.js', '/js/day-calc.js', '/js/mnotes-lib.js', '/js/mnotes-ui.js', '/js/coll-add.js', '/js/coll-cfg-ui.js', '/js/phone.js', '/js/phone-check.js', '/manifest.webmanifest', '/icons/icon-192.png', '/sign.html', '/js/sign.js', '/fonts/heebo-hebrew-wght-normal.woff2', '/fonts/heebo-latin-wght-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/webhooks/')) return;
  // רשת קודם (כדי לקבל גרסה חדשה), ואם אין קליטה — מהמטמון
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request).then(r => r || caches.match('/index.html'))));
});

// ---- התראות דחיפה מהשרת (עדכוני גובים) — מוצגות גם כשהתוכנה סגורה / האייפון נעול ----
self.addEventListener('push', e => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch { m = { title: 'חשבון בוקר', body: e.data ? e.data.text() : '' }; }
  const title = m.title || 'עדכון גובה · חשבון בוקר';
  e.waitUntil(Promise.all([
    self.registration.showNotification(title, { body: m.body || '', tag: m.tag || undefined, renotify: true, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', lang: 'he', dir: 'rtl', data: { url: m.url || '/#/today', ev: m.ev || 0 } }),
    // אם התוכנה פתוחה — משלימים בה את העדכונים מיד
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => cs.forEach(c => c.postMessage({ type: 'cev-push', ev: m.ev || 0 }))),
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/#/today', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => new URL(x.url).origin === self.location.origin);
    if (c) { c.postMessage({ type: 'cev-open', url }); return c.focus().catch(() => self.clients.openWindow(url)); }
    return self.clients.openWindow(url);
  }));
});

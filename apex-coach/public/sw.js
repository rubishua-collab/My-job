// עובד ברקע: האפליקציה נפתחת גם בלי קליטה. בקשות API לא נשמרות במטמון.
const V = 'apex-v5';
const SHELL = ['/', '/index.html', '/css/app.css', '/manifest.webmanifest', '/icon.svg',
  '/js/app.js', '/js/db.js', '/js/store.js', '/js/ui/common.js', '/js/ui/onboarding.js', '/js/ui/today.js', '/js/ui/workout.js',
  '/js/ui/planview.js', '/js/ui/library.js', '/js/ui/progress.js', '/js/ui/settings.js', '/js/ui/anim.js',
  '/js/engine/util.js', '/js/engine/exercises.js', '/js/engine/plan.js', '/js/engine/progression.js', '/js/engine/sources.js', '/js/engine/coach.js', '/js/ui/coach.js', '/js/ui/days.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/index.html' : u.pathname;
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(key);
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('offline', { status: 503 });
  }));
});
// התראה כשהמנוחה נגמרת (כשהמסך כבוי — לפי יכולות הדפדפן)
let restTimer = null;
self.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'rest') {
    clearTimeout(restTimer);
    if (m.endAt) restTimer = setTimeout(() => self.registration.showNotification('המנוחה הסתיימה', { body: m.body || 'אפשר להתחיל את הסט הבא', tag: 'rest', renotify: true, vibrate: [300, 150, 300], lang: 'he', dir: 'rtl' }), Math.max(0, m.endAt - Date.now()));
  }
});
self.addEventListener('notificationclick', (e) => { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('/')))); });

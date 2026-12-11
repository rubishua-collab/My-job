// שמירת קבצי האפליקציה במכשיר כדי שתיפתח גם בלי קליטה. הנתונים עצמם נשמרים ב־localStorage.
const V = 'gta6-v1';
const SHELL = ['/', '/index.html', '/css/app.css', '/js/app.js', '/js/ui.js', '/js/store.js', '/js/shared/logic.js', '/js/shared/text.js', '/js/shared/regions.js',
  '/js/screens/today.js', '/js/screens/missions.js', '/js/screens/map.js', '/js/screens/money.js', '/js/screens/codes.js', '/js/screens/news.js', '/js/screens/settings.js',
  '/manifest.webmanifest', '/icons/icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  // רשת קודם (כדי לקבל גרסה חדשה), ואם אין קליטה — מהמטמון
  e.respondWith(fetch(e.request).then((r) => { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))));
});

// מעטפת האפליקציה: טעינת המשתמש, ניתוב לפי כתובת, כותרת וניווט תחתון.
import { api, get, h, $, S, toast, setUnseen } from './core.js';
import { loginView, setupView, joinView, resetView, activateView } from './auth.js';
import { requestsView, requestView, onlineView, usersView } from './requests.js';
import { receiptView } from './receipt.js';
import { homeView, customersView, customerView, stockView, partnersView, expensesView, drill, purchaseView, suppliersView, supplierView } from './views.js';
import { moreView, closingsView, closeView, closingView, eventView, settingsView, auditView, activityView } from './admin.js';
import { binView, eventsView } from './manage.js';
import { settleView, autoRefresh } from './capital.js';

const app = $('#app');
// קישור הפעלה מהדוא״ל מגיע כ-/join/<קישור> (בלי #, כדי שלא ייחתך באפליקציות דוא״ל), ו-/activate — לדף ״קיבלתי הזמנה״.
// הכתובת מומרת לניתוב הפנימי בלי לטעון את הדף מחדש ובלי שהקישור יישאר בהיסטוריה.
{
  const m = /^\/join\/([A-Za-z0-9_-]{1,80})\/?$/.exec(location.pathname);
  if (m) history.replaceState(null, '', '/#/join/' + m[1]);
  else if (/^\/activate\/?$/.test(location.pathname)) history.replaceState(null, '', '/#/activate');
}

async function loadMe() {
  const m = await api('GET', '/api/me', undefined, { public: true });
  S.me = m.me; S.setupNeeded = m.setupNeeded;
  if (m.me) { S.partners = m.partners || []; S.settings = m.settings || {}; }
  if (m.me && m.me.stage === 'full') { try { S.meta = await get('/api/meta'); } catch { /* */ } }
  return m;
}

const TABS = [['#/home', '🏠', 'בית'], ['#/customers', '👥', 'לקוחות'], ['#/stock', '📦', 'מלאי'], ['#/partners', '🤝', 'שותפים'], ['#/settle', '⚖️', 'התחשבנות'], ['#/more', '☰', 'עוד']];
function shell() {
  app.innerHTML = h`
    <header class="top"><h1>חשבון שותפים</h1><span class="who">${S.me.name}${S.me.isOwner ? ' · מנהל ראשי' : S.me.canWrite ? ' · אדמין משני בפיקוח' : ' · צפייה'}</span>
      <button class="bell" id="bell" aria-label="מרכז התראות">🔔<b id="unseen" class="hidden"></b></button></header>
    <main id="main"></main>
    <nav class="tabs">${TABS.map(([href, i, l]) => h`<a href="${href}" data-tab="${href}"><span>${i}</span>${l}</a>`)}</nav>`.s;
  $('#bell').onclick = () => { location.hash = '#/events'; };
}
async function refreshUnseen() {
  if (!S.me) return;
  try { const d = await get('/api/events?count=1'); setUnseen(d.unseen); } catch { /* */ }
}

async function route() {
  const hash = location.hash || '#/home';
  const [path, qstr] = hash.slice(1).split('?');
  const q = new URLSearchParams(qstr || '');
  const parts = path.split('/').filter(Boolean);
  // מסכים ציבוריים
  if (S.setupNeeded || (parts[0] === 'setup' && sessionStorage.getItem('setup-step'))) {
    if (!S.setupNeeded && !S.me) { sessionStorage.removeItem('setup-step'); } else { app.innerHTML = '<div id="main"></div>'; return setupView($('#main'), reload); }
  }
  if (parts[0] === 'reset') { app.innerHTML = '<div id="main"></div>'; return resetView($('#main'), parts[1]); }
  if (parts[0] === 'join') { app.innerHTML = '<div id="main"></div>'; return joinView($('#main'), parts[1], reload); }
  if (parts[0] === 'activate') { app.innerHTML = '<div id="main"></div>'; return activateView($('#main'), reload); }
  if (!S.me) { if (!/^#\/(login|activate)/.test(hash)) sessionStorage.setItem('after-login', hash); app.innerHTML = '<div id="main"></div>'; return loginView($('#main'), reload); }
  if (!$('nav.tabs')) shell();
  const main = $('#main');
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', hash.startsWith(a.dataset.tab) || (a.dataset.tab === '#/customers' && /^#\/(customer|sale)/.test(hash)) || (a.dataset.tab === '#/stock' && /^#\/(purchase|supplier)/.test(hash)) || (a.dataset.tab === '#/more' && /^#\/(expenses|closing|close|events|settings|audit|activity|requests|online|users|bin)/.test(hash)) || (a.dataset.tab === '#/customers' && hash.startsWith('#/receipt'))));
  if (!S.keepScroll) window.scrollTo(0, 0);
  try {
    switch (parts[0]) {
      case 'customers': return await customersView(main);
      case 'customer': return await customerView(main, parts[1]);
      case 'stock': return await stockView(main);
      case 'purchase': return await purchaseView(main, parts[1]);
      case 'suppliers': return await suppliersView(main);
      case 'supplier': return await supplierView(main, parts[1]);
      case 'partners': return await partnersView(main);
      case 'settle': return await settleView(main, parts[1]);
      case 'expenses': return await expensesView(main, q);
      case 'more': return moreView(main);
      case 'closings': return await closingsView(main);
      case 'close': return await closeView(main, q);
      case 'closing': return await closingView(main, parts[1]);
      case 'events': return parts[1] ? (await eventView(main, parts[1]), refreshUnseen()) : await eventsView(main);
      case 'settings': return await settingsView(main, reload);
      case 'audit': return await auditView(main);
      case 'activity': return await activityView(main, q);
      case 'requests': return parts[1] ? await requestView(main, parts[1]) : await requestsView(main, q);
      case 'online': return await onlineView(main);
      case 'users': return await usersView(main);
      case 'bin': return await binView(main, q);
      case 'receipt': return await receiptView(main, parts[1]);
      case 'routings': return await (await import('./routing.js')).routingsView(main, q);
      case 'routing': return await (await import('./routing.js')).routingView(main, parts[1]);
      case 'sale': return await (await import('./delivery.js')).saleCardView(main, parts[1]);
      case 'couriers': return await (await import('./delivery.js')).balancesView(main);
      case 'drill': await homeView(main); return drill(parts[1]);
      default: await homeView(main); refreshUnseen();
    }
  } catch (e) { main.innerHTML = h`<div class="err-box">${e.message}</div>`.s; }
}

async function reload(soft) {
  await loadMe();
  if (soft === true) return; // רענון נתוני המשתמש בלבד (באמצע אשף ההקמה)
  if (S.me && S.me.stage === 'full') { app.innerHTML = ''; }
  route();
}

S.route = route;
autoRefresh(true);
window.addEventListener('hashchange', route);
window.addEventListener('unhandledrejection', (e) => { if (e.reason?.message) toast(e.reason.message, true); });
// לחיצה על התראה כשהאפליקציה פתוחה
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.url) location.hash = e.data.url.replace(/^\/?/, '').replace(/^#?/, '#').replace(/^#\/?#/, '#'); refreshUnseen(); });
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshUnseen(); beat(); } });
// נוכחות: כל חצי דקה כשהמסך פתוח — "פעיל" אם היה מגע/הקלדה בדקה האחרונה
let lastInput = Date.now();
['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev => addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true }));
function beat() { if (S.me?.stage === 'full' && !document.hidden) api('POST', '/api/presence', { active: Date.now() - lastInput < 60e3 }).catch(() => {}); }
setInterval(beat, 30e3);
reload();

// נקודת הכניסה: טעינת הנתונים, ארבע הלשוניות, מצב סנכרון וחזרה לאימון פעיל.
import { S, load, activeSession } from './store.js';
import * as db from './db.js';
import { ACT, UI, h } from './ui/common.js';
import { renderOnboarding, startOnboarding, resumeDraft } from './ui/onboarding.js';
import { renderToday } from './ui/today.js';
import { renderPlan } from './ui/planview.js';
import { renderLibrary } from './ui/library.js';
import { renderProgress } from './ui/progress.js';
import { openSettings, applyDisplay } from './ui/settings.js';
import { mountDemos } from './ui/anim.js';

let sync = { pending: 0, online: navigator.onLine };
function syncBadge() {
  const cls = sync.noServer ? '' : !sync.online ? 'off' : sync.pending ? 'pending' : '';
  const txt = sync.noServer ? 'נשמר במכשיר בלבד' : !sync.online ? `נשמר במכשיר · בלי חיבור${sync.pending ? ` (${sync.pending} ממתינים)` : ''}` : sync.pending ? `מסנכרן… (${sync.pending})` : sync.lastSync ? 'מסונכרן' : 'נשמר במכשיר';
  return `<span class="syncDot ${cls}" id="syncDot" role="status"><i></i>${txt}</span>`;
}

function render() {
  const app = document.getElementById('app'); const tabs = document.getElementById('tabs');
  const y = window.scrollY;
  if (UI.mode === 'onboarding') { app.className = 'app'; document.body.classList.remove('working'); tabs.classList.add('hidden'); app.innerHTML = renderOnboarding(); return; }
  const working = UI.tab === 'today' && !!activeSession();
  app.className = 'app' + (working ? ' working' : ''); document.body.classList.toggle('working', working);
  tabs.classList.remove('hidden');
  tabs.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === UI.tab); b.setAttribute('aria-current', b.dataset.tab === UI.tab ? 'page' : 'false'); });
  const view = { today: renderToday, plan: renderPlan, library: renderLibrary, progress: renderProgress }[UI.tab] || renderToday;
  app.innerHTML = `<div class="top"><h1><b>APEX</b> Coach AI</h1>${syncBadge()}<button class="iconBtn" data-act="settings" aria-label="הגדרות">⚙️</button></div>${view()}`;
  mountDemos(app);
  const lg = document.querySelector('.logger'); if (lg) document.documentElement.style.setProperty('--loggerH', lg.offsetHeight + 'px');
  if (UI.keepScroll) window.scrollTo(0, y);
}
UI.rerender = () => { UI.keepScroll = true; render(); UI.keepScroll = false; };

document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  UI.tab = b.dataset.tab; render(); window.scrollTo(0, 0);
});
ACT.settings = () => openSettings();

async function boot() {
  try { await load(); } catch (e) {
    document.getElementById('app').innerHTML = `<div class="card"><h2>לא ניתן לפתוח את האחסון במכשיר</h2><p>${h(e.message)}</p><p class="small">ייתכן שהדפדפן במצב פרטי שחוסם אחסון. בלי אחסון לא נוכל לשמור אימונים.</p></div>`; return;
  }
  applyDisplay();
  if (!S.profile) {
    try { await db.pull(); await load(); } catch { /* בלי חיבור — ממשיכים מקומית */ }
  }
  if (!S.profile) { if (S.draft && S.draft.profile) resumeDraft(S.draft); else startOnboarding('new'); }
  else if (S.draft && S.draft.mode === 'edit') { S.draft = null; db.kvSet('draft', null); }
  UI.tab = 'today'; // פתיחה מחדש מחזירה לאימון הפעיל, אם יש
  render();
  db.onSync((st) => { sync = st; const el = document.getElementById('syncDot'); if (el) el.outerHTML = syncBadge(); });
  db.kick(500);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
boot();

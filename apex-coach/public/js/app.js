// נקודת הכניסה: טעינת הנתונים, ארבע הלשוניות, מצב סנכרון וחזרה לאימון פעיל.
import { S, boot as bootData, activeSession, hasHistory } from './store.js';
import * as db from './db.js';
import { ACT, UI, h } from './ui/common.js';
import { renderOnboarding, startOnboarding, resumeDraft } from './ui/onboarding.js';
import { renderToday } from './ui/today.js';
import { renderPlan } from './ui/planview.js';
import { renderLibrary } from './ui/library.js';
import { renderProgress } from './ui/progress.js';
import { openSettings, applyDisplay } from './ui/settings.js';
import { mountDemos } from './ui/anim.js';
import { coachFab } from './ui/coach.js';

let sync = { pending: 0, online: navigator.onLine };
function syncBadge() {
  const cls = sync.noServer ? '' : !sync.online ? 'off' : sync.pending ? 'pending' : '';
  if (sync.target === 'account') return `<span class="syncDot ${!sync.online ? 'off' : sync.pending ? 'pending' : ''}" id="syncDot" role="status"><i></i>${!sync.online ? `נשמר במכשיר · יסונכרן לחשבון${sync.pending ? ` (${sync.pending})` : ''}` : sync.pending ? `שומר בחשבון… (${sync.pending})` : 'נשמר בחשבון'}</span>`;
  const txt = sync.noServer ? 'נשמר במכשיר בלבד' : !sync.online ? `נשמר במכשיר · בלי חיבור${sync.pending ? ` (${sync.pending} ממתינים)` : ''}` : sync.pending ? `מסנכרן… (${sync.pending})` : sync.lastSync ? 'מסונכרן' : 'נשמר במכשיר';
  return `<span class="syncDot ${cls}" id="syncDot" role="status"><i></i>${txt}</span>`;
}

function render() {
  const app = document.getElementById('app'); const tabs = document.getElementById('tabs');
  const y = window.scrollY;
  if (UI.mode === 'onboarding') { app.className = 'app'; document.body.classList.remove('working'); tabs.classList.add('hidden'); app.innerHTML = renderOnboarding(); coachFab(false); return; }
  const working = UI.tab === 'today' && !!activeSession() && UI.inWorkout;
  app.className = 'app' + (working ? ' working' : ''); document.body.classList.toggle('working', working);
  tabs.classList.remove('hidden');
  tabs.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === UI.tab); b.setAttribute('aria-current', b.dataset.tab === UI.tab ? 'page' : 'false'); });
  const view = { today: renderToday, plan: renderPlan, library: renderLibrary, progress: renderProgress }[UI.tab] || renderToday;
  app.innerHTML = `<div class="top"><h1><b>APEX</b> Coach AI</h1>${syncBadge()}<button class="iconBtn" data-act="settings" aria-label="הגדרות">⚙️</button></div>${view()}`;
  mountDemos(app); coachFab(true);
  const lg = document.querySelector('.logger'); if (lg) document.documentElement.style.setProperty('--loggerH', lg.offsetHeight + 'px');
  if (UI.keepScroll) window.scrollTo(0, y);
}
UI.rerender = () => { UI.keepScroll = true; render(); UI.keepScroll = false; };

document.getElementById('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  UI.tab = b.dataset.tab; render(); window.scrollTo(0, 0);
});
ACT.settings = () => openSettings();

const STAGES = { local: 'פותח את הנתונים במכשיר…', user: 'מזהה את המשתמש…', account: 'טוען את התוכנית וההיסטוריה מהחשבון…' };
function loadingView(stage) {
  document.getElementById('app').innerHTML = `<div class="top"><h1><b>APEX</b> Coach AI</h1></div><div class="card" style="text-align:center;padding:32px 16px" role="status" aria-live="polite"><div class="spinner" aria-hidden="true"></div><p id="bootStage">${h(STAGES[stage] || 'טוען…')}</p></div>`;
}
function errorView(e) {
  const storage = e && e.name && /Security|Invalid|Unknown|blocked/i.test(e.name + e.message);
  document.getElementById('app').innerHTML = `<div class="top"><h1><b>APEX</b> Coach AI</h1></div><div class="card" role="alert"><h2>${storage ? 'לא ניתן לפתוח את האחסון במכשיר' : 'לא הצלחנו לטעון את הנתונים שלך'}</h2>
    <p>${storage ? 'ייתכן שהדפדפן במצב פרטי שחוסם אחסון.' : 'כנראה בעיית חיבור זמנית. שום נתון לא נמחק ולא שונה.'}</p>
    <button class="btn pri big" id="bootRetry">נסה שוב</button></div>`;
  document.getElementById('bootRetry').onclick = () => boot();
}
async function boot() {
  loadingView('local');
  try {
    await bootData((st) => { const el = document.getElementById('bootStage'); if (el) el.textContent = STAGES[st]; });
  } catch (e) { console.error('boot', e); errorView(e); return; }
  applyDisplay();
  // יש תוכנית או היסטוריה → מסך הבית. שאלון רק למי שעוד לא סיים אותו (וממשיך מהשאלה שבה עצר)
  if (S.profile) { if (S.draft && S.draft.mode === 'edit') { S.draft = null; db.kvSet('draft', null); } UI.mode = 'main'; }
  else if (S.draft && S.draft.profile) resumeDraft(S.draft);
  else { startOnboarding('new'); if (hasHistory()) UI.obNote = `נמצאו ${S.sessions.length} אימונים שמורים. הם נשארים בהיסטוריה — חסרות רק תשובות השאלון כדי לבנות את התוכנית.`; }
  UI.tab = 'today'; UI.inWorkout = false;
  render();
  if (!booted) { booted = true; db.onSync((st) => { sync = st; const el = document.getElementById('syncDot'); if (el) el.outerHTML = syncBadge(); }); }
  if ('serviceWorker' in navigator && !window.claude) navigator.serviceWorker.register('sw.js').catch(() => {});
}
let booted = false;
window.addEventListener('pageshow', (e) => { if (e.persisted) render(); });
boot();

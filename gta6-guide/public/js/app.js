// נקודת הכניסה: ניתוב בין המסכים, טעינת נתונים ותפריט תחתון
import { $, h, toast, closeSheet } from './ui.js';
import { S, load } from './store.js';
import { renderToday } from './screens/today.js';
import { renderMissions } from './screens/missions.js';
import { renderMap } from './screens/map.js';
import { renderMoney } from './screens/money.js';
import { renderCodes } from './screens/codes.js';
import { renderNews } from './screens/news.js';
import { renderSettings } from './screens/settings.js';

const ROUTES = { today: renderToday, missions: renderMissions, map: renderMap, money: renderMoney, codes: renderCodes, news: renderNews, settings: renderSettings };
const TAB_OF = { news: 'today', settings: 'today' };

// בגרסה שנפתחת בתוך Claude (בלי שרת) הניתוב נשמר בזיכרון ולא בכתובת
const MEM = !!window.GTA6_STANDALONE;
let memRoute = '#/today';
export function parseHash() {
  const raw = (MEM ? memRoute : location.hash).replace(/^#\/?/, '') || 'today';
  const [pathPart, qs] = raw.split('?');
  const [screen, ...rest] = pathPart.split('/');
  return { screen: ROUTES[screen] ? screen : 'today', arg: rest.map(decodeURIComponent).join('/') || null, q: new URLSearchParams(qs || '') };
}
export const go = (hash) => {
  if (MEM) { memRoute = hash; render(); window.scrollTo(0, 0); return; }
  if (location.hash === hash) render(); else location.hash = hash;
};
if (MEM) document.addEventListener('click', (e) => { const a = e.target.closest?.('a[href^="#/"]'); if (a) { e.preventDefault(); go(a.getAttribute('href')); } });

let cleanup = null;
export function render() {
  const view = $('#view');
  const r = parseHash();
  cleanup?.(); cleanup = null;
  closeSheet(true);
  for (const a of document.querySelectorAll('#tabs a')) a.classList.toggle('on', a.dataset.tab === (TAB_OF[r.screen] || r.screen));
  view.className = r.screen === 'map' ? 'full' : '';
  view.replaceChildren();
  if (!S.data) { view.append(h('div', { class: 'empty' }, 'טוען…')); return; }
  if (S.offline) view.append(h('div', { class: 'card warn small' }, 'אין חיבור לשרת — מוצג המידע האחרון שנשמר במכשיר.'));
  cleanup = ROUTES[r.screen](view, r) || null;
}

window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
S.listeners.add(() => { if (!render.busy) { render.busy = true; queueMicrotask(() => { render.busy = false; softRender(); }); } });
// רענון אחרי שינוי מצב בלי לאבד גלילה / מצב פתוח של המפה
function softRender() {
  const r = parseHash();
  if (r.screen === 'map' || document.querySelector('.sheet')) { window.dispatchEvent(new Event('gta6:refresh')); return; }
  const y = window.scrollY; render(); window.scrollTo(0, y);
}
window.addEventListener('gta6:sheetclosed', () => { if (parseHash().screen !== 'map') { const y = window.scrollY; render(); window.scrollTo(0, y); } });

render();
load().then(render).catch((e) => { $('#view').replaceChildren(h('div', { class: 'card bad' }, 'לא הצלחתי לטעון את הנתונים: ', e.message)); });
setInterval(() => { if (document.visibilityState === 'visible') load().catch(() => {}); }, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') load().catch(() => {}); });
if (!MEM && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
window.gta6toast = toast;

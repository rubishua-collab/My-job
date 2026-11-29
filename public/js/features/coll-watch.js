// בקרת מנהל בזמן אמת על דפי הגבייה של הגובים:
// • התראה קצרה בכל לשונית ברגע ששינוי של גובה נשמר (לחיצה — פותחת את השורה של הלקוח באיסוף יום);
// • ״עדכוני גובים״ בראש איסוף יום: האחרון למעלה, מונה של מה שטרם נבדק, ״בדקתי״, ו״אשר שינוי״ / ״דחה״ לבקשות שינוי סכום;
// • ״היסטוריית שינויים״ לכל שורה; • ניתוק: ״העדכונים בזמן אמת מושהים״, ובחיבור מחדש / בפתיחה — השלמת מה שפוספס (פעם אחת לכל פעולה).
import { get, save, uid } from '../api.js';
import { $, $$, esc, toast, openSheet } from '../ui.js';
import { App, onLive } from '../app.js';
import { accountPanel } from '../registry.js';

const LK = 'cev:last';
const lastGet = () => { try { return +localStorage.getItem(LK) || 0; } catch { return 0; } };
const lastSet = (v) => { try { localStorage.setItem(LK, String(v)); } catch { /* */ } };
const fin = () => !!(App.me && App.can && App.can.finance);
const KIND = { mark: 'נאסף', unmark: 'ביטול ״נאסף״', partial: 'נגבה חלקית', time: 'שינוי שעה', req: 'בקשה לשינוי סכום', approve: 'אושר שינוי סכום', reject: 'נדחתה בקשה' };
const F = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
const dmy = (d) => String(d || '').split('-').reverse().join('.');

const CSS = `#cev-toasts{position:fixed;top:calc(8px + env(safe-area-inset-top,0px));inset-inline:8px;z-index:60;display:flex;flex-direction:column;gap:6px;pointer-events:none;max-width:560px;margin:0 auto}
.cev-t{pointer-events:auto;background:#14305a;color:#fff;border-radius:12px;padding:10px 12px;box-shadow:0 8px 24px -8px rgba(0,0,0,.45);font-weight:600;font-size:14.5px;cursor:pointer;border-inline-start:5px solid #b8913f;animation:cevin .2s ease-out}
.cev-t.req{border-inline-start-color:#e08a00}.cev-t small{display:block;color:#c3cfe2;font-weight:500;margin-top:2px}
@keyframes cevin{from{transform:translateY(-8px);opacity:0}to{transform:none;opacity:1}}
#cev-off{position:fixed;bottom:calc(var(--tabbar-h,64px) + 8px + env(safe-area-inset-bottom,0px));inset-inline:8px;z-index:59;background:#9a5b00;color:#fff;text-align:center;border-radius:10px;padding:8px 12px;font-weight:700;max-width:560px;margin:0 auto}
.cev-card .cev-n{display:inline-block;min-width:26px;text-align:center;background:#c62828;color:#fff;border-radius:999px;padding:2px 9px;font-weight:800;font-size:15px}
.cev-card .cev-n.z{background:var(--ok-fg,#1e7a3c)}
.cev-list{display:flex;flex-direction:column;gap:6px;margin-top:8px;max-height:46vh;overflow:auto}
.cev-i{border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:var(--surface);display:flex;flex-direction:column;gap:3px}
.cev-i.new{border-color:#c62828;box-shadow:inset 4px 0 0 #c62828;background:#fff7f7}.cev-i.req.new{border-color:#e08a00;box-shadow:inset 4px 0 0 #e08a00;background:#fffaf0}
.cev-h{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;font-weight:700}.cev-h .num{color:var(--muted)}
.cev-x{font-size:14px}.cev-v{font-size:13px;color:var(--muted)}.cev-b{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}
.cev-hist .cev-i{background:var(--field)}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

// ---- התראות ----
function toastEv(x) {
  style();
  let box = document.getElementById('cev-toasts'); if (!box) { box = document.createElement('div'); box.id = 'cev-toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'cev-t' + (x.kind === 'req' ? ' req' : ''); t.setAttribute('role', 'status'); t.dataset.ev = x.id;
  t.innerHTML = `${esc(x.hh)} | ${esc(x.c)} | ${esc(x.n)} | ${esc(x.text)}<small>לחיצה פותחת את השורה של הלקוח</small>`;
  t.onclick = () => { t.remove(); location.hash = '#/acc/' + encodeURIComponent(x.work) + '?hl=' + encodeURIComponent(x.key); };
  box.prepend(t); while (box.children.length > 4) box.lastChild.remove();
  setTimeout(() => t.remove(), x.kind === 'req' ? 15000 : 9000);
}
const evOf = (x) => x.kind !== 'approve' && x.kind !== 'reject'; // פעולות של גובים (לא האישורים שלי)
let busy = false, primed = false;
async function pull(missed) {
  if (!fin() || busy) return; busy = true;
  try {
    const since = lastGet(), r = await get('/api/cev?since=' + since + '&limit=200');
    const items = (r.items || []).filter(evOf).reverse();
    if (!primed && !since) { lastSet(r.last || 0); primed = true; refreshPanels(); return; } // פעם ראשונה במכשיר: מתחילים מעכשיו (מה שטרם נבדק מופיע ברשימה)
    primed = true;
    if (missed && items.length > 1) { toast(`${items.length} עדכוני גובים חדשים מאז החיבור האחרון — ממתינים לבדיקה ב״עדכוני גובים״`); }
    else items.forEach(toastEv);
    if (r.last > since) lastSet(r.last);
    refreshPanels();
  } catch { /* */ } finally { busy = false; }
}
function offBar(show) { style(); let el = document.getElementById('cev-off'); if (!show) { if (el) el.remove(); return; } if (!el) { el = document.createElement('div'); el.id = 'cev-off'; el.setAttribute('role', 'status'); el.textContent = 'העדכונים בזמן אמת מושהים — מנסה להתחבר מחדש…'; document.body.appendChild(el); } }
// ״מושהים״ מוצג רק כשהחיבור באמת תקוע — מנותק יותר מ-8 שניות בזמן שהמסך פתוח. מזעור קצר (למשל מעבר לוואטסאפ) לא מציג הודעה;
// כשחוזרים — החיבור נפתח מחדש (app.js) ועדכונים שפוספסו מושלמים.
let wasOff = false, offT = null;
const goneOff = () => { wasOff = true; clearTimeout(offT); offT = setTimeout(() => { if (!document.hidden && fin() && (!App.liveOk || navigator.onLine === false)) offBar(true); }, 8000); };
const backOn = () => { clearTimeout(offT); offBar(false); if (wasOff) { wasOff = false; pull(true); } };
window.addEventListener('live-state', (e) => { if (!fin()) return; if (!e.detail.ok) goneOff(); else backOn(); });
window.addEventListener('offline', () => { if (fin()) goneOff(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(offT); offBar(false); } else if (fin()) { if (App.live && App.live.readyState === 1 && navigator.onLine !== false) backOn(); else goneOff(); pull(true); } });
// החיבור חזר: אם ערוץ העדכונים החיים עדיין פתוח (לא נותק בפועל) — אין אירוע ״התחבר״, אז מסירים את ההודעה ומשלימים כאן
window.addEventListener('online', () => { if (!fin()) return; setTimeout(() => { if (App.live && App.live.readyState === 1) { offBar(false); if (wasOff) { wasOff = false; pull(true); } } }, 1500); });
setTimeout(() => onLive((e) => { if (e.col === 'cev') pull(false); }), 0); // אחרי שהאפליקציה סיימה להיטען (app.js)
// בפתיחה: השלמת מה שקרה בזמן שהתוכנה הייתה סגורה
let started = false;
setInterval(() => { if (!started && fin()) { started = true; pull(true); } }, 700);

// ---- ״עדכוני גובים״ בראש איסוף יום ----
const panels = new Set();
function refreshPanels() { panels.forEach(f => { try { f(); } catch { /* */ } }); }
function itemHTML(x) {
  const pend = x.kind === 'req' && x.status === 'pending';
  const bv = x.before || {}, av = x.after || {};
  const vals = x.kind === 'time' ? `קודם: ${esc(bv.t || '—')} · חדש: ${esc(av.t || '—')}`
    : x.kind === 'req' ? `סכום קודם: ${F(bv.a)} · מבוקש: ${F(av.a)}${x.reason ? ' · סיבה: ' + esc(x.reason) : ''}`
      : (x.kind === 'approve' || x.kind === 'reject') ? `על ידי ${esc(x.by)}`
        : `קודם: ${bv.s === 'נאסף' ? 'נגבו ' + F(bv.got) : 'ממתין'} · חדש: ${av.s === 'נאסף' ? 'נגבו ' + F(av.got) + ' מתוך ' + F(av.a) : 'ממתין (' + F(av.a) + ')'}`;
  return `<div class="cev-i${x.seen ? '' : ' new'}${x.kind === 'req' ? ' req' : ''}" data-cev="${x.id}">
    <div class="cev-h"><span class="num">${esc(x.hh)}</span><span>${esc(x.c)}</span><span>· ${esc(x.n)}</span><span class="pill ${x.kind === 'req' ? 'warn' : x.kind === 'unmark' ? 'err' : 'acc'}">${esc(KIND[x.kind] || x.kind)}</span>${x.date ? `<span class="small muted">${esc(dmy(x.date))}</span>` : ''}</div>
    <div class="cev-x">${esc(x.text)}</div><div class="cev-v">${vals}</div>
    <div class="cev-b">${pend ? `<button class="btn sm" type="button" data-cok="${x.id}">אשר שינוי</button><button class="btn danger sm" type="button" data-cno="${x.id}">דחה</button>` : ''}
      ${x.kind === 'req' && !pend ? `<span class="small muted">${x.status === 'approved' ? 'אושר' : 'נדחה'}${x.seenBy ? ' · ' + esc(x.seenBy) : ''}</span>` : ''}
      ${!x.seen && !pend ? `<button class="btn ghost sm" type="button" data-cseen="${x.id}">בדקתי</button>` : (x.seen && x.kind !== 'req' ? `<span class="small muted">נבדק${x.seenBy ? ' · ' + esc(x.seenBy) : ''}</span>` : '')}
      <a class="btn plain sm" href="#/acc/${encodeURIComponent(x.work)}?hl=${encodeURIComponent(x.key)}">לשורה</a></div></div>`;
}
accountPanel('work', () => '', (ctx) => {
  if (!fin()) return;
  style();
  const id = ctx.a.id;
  let box = ctx.view.querySelector('#cev-card');
  if (!box) { box = document.createElement('div'); box.className = 'card cev-card no-print'; box.id = 'cev-card'; const k = ctx.view.querySelector('.kpis'); (k || ctx.view.firstElementChild).insertAdjacentElement(k ? 'beforebegin' : 'afterend', box); }
  const st = ctx.cev || (ctx.cev = { all: false });
  const load = async () => {
    if (!box.isConnected) { panels.delete(load); return; }
    let r; try { r = await get('/api/cev?work=' + encodeURIComponent(id) + '&limit=200'); } catch { return; }
    const L = r.items || [], shown = st.all ? L : L.filter((x, i) => !x.seen || i < 8);
    box.innerHTML = `<div class="row sp"><h2>עדכוני גובים <span class="cev-n${r.unseen ? '' : ' z'}" aria-label="${r.unseen} עדכונים שטרם נבדקו">${r.unseen}</span></h2><span class="small muted">${r.unseen ? 'טרם נבדקו' : 'הכול נבדק'}</span></div>
      ${L.length ? `<div class="cev-list">${shown.map(itemHTML).join('')}</div>${L.length > shown.length ? `<button class="btn plain sm" type="button" data-call>הצג את כל ${L.length} העדכונים</button>` : ''}` : '<div class="small muted">אין עדיין עדכונים מדפי הגבייה של הגובים ברשימה הזו.</div>'}`;
  };
  box.onclick = async (e) => {
    const s1 = e.target.closest('[data-cseen]'); if (s1) { s1.disabled = true; try { await save('POST', '/api/cev/' + s1.dataset.cseen + '/seen', {}, { queue: false, label: 'בדקתי' }); } catch (x) { toast(x.message); } return load(); }
    const ok = e.target.closest('[data-cok]'), no = e.target.closest('[data-cno]');
    if (ok || no) { const b = ok || no; b.disabled = true; try { await save('POST', '/api/cev/' + b.dataset[ok ? 'cok' : 'cno'] + '/decide', { approve: !!ok, opId: uid() }, { queue: false, label: ok ? 'אישור שינוי סכום' : 'דחיית שינוי סכום' }); toast(ok ? 'השינוי אושר — הסכום המתוכנן עודכן' : 'הבקשה נדחתה — הסכום לא השתנה'); await ctx.reload(); } catch (x) { toast(x.message); b.disabled = false; } return; }
    if (e.target.closest('[data-call]')) { st.all = true; load(); }
  };
  panels.add(load); load();
});

// ---- ״היסטוריית שינויים״ לשורה (מהמסך של איסוף יום) ----
export async function rowHistory(workId, key, name) {
  style();
  const s = openSheet(`<div class="hd"><h2>היסטוריית שינויים · ${esc(name)}</h2><button class="x" data-close>×</button></div><div id="cevh" class="cev-hist"><div class="small muted">טוען…</div></div>`);
  let ev = [], au = [];
  try { [ev, au] = await Promise.all([get('/api/cev/row?work=' + encodeURIComponent(workId) + '&key=' + encodeURIComponent(key)), get('/api/accounts/' + encodeURIComponent(workId) + '/history').catch(() => [])]); } catch { /* */ }
  const fromDesk = (au || []).filter(h => h.item === key && !/דף הגבייה/.test(h.user_name || '')).map(h => { const b = JSON.parse(h.before || '{}'), a = JSON.parse(h.after || '{}'); return { at: h.at, hh: new Date(h.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }), who: h.user_name, text: a._e ? Object.keys(a).filter(k => k !== '_e').map(k => `${k}: ${b[k] ?? '—'} ← ${a[k]}`).join(' · ') : `${b.s || 'ממתין'} ← ${a.s || 'ממתין'}` }; });
  const all = (ev || []).map(x => ({ at: x.at, hh: x.hh, who: x.c, text: x.text + (x.kind === 'req' ? (x.status === 'pending' ? ' (ממתין לאישור)' : x.status === 'approved' ? ' (אושר)' : ' (נדחה)') : '') })).concat(fromDesk).sort((x, y) => x.at - y.at);
  s.el.querySelector('#cevh').innerHTML = all.length ? all.map(x => `<div class="cev-i"><div class="cev-h"><span class="num">${esc(x.hh)}</span><span>${esc(x.who || '')}</span></div><div class="cev-x">${esc(x.text)}</div></div>`).join('') : '<div class="small muted">אין עדיין שינויים בשורה הזו</div>';
}

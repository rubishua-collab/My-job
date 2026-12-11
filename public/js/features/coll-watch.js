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
const KIND = { xreq: 'בקשת תיקון הוצאה', xdel: 'בקשת מחיקת הוצאה', xok: 'אושרה בקשת הוצאה', xno: 'נדחתה בקשת הוצאה', delreq: 'בקשת מחיקה', delok: 'נמחקה מהיום', delno: 'בקשת מחיקה נדחתה', over: 'נגבה יותר', exp: 'הוצאה', mark: 'נאסף', unmark: 'ביטול ״נאסף״', partial: 'נגבה חלקית', time: 'שינוי שעה', req: 'בקשה לשינוי סכום', approve: 'אושר שינוי סכום', reject: 'נדחתה בקשה' };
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
.cev-hist .cev-i{background:var(--field)}
.cev-rp{grid-column:1/-1;display:flex;flex-direction:column;gap:4px;margin-top:6px;min-width:0}.cev-rpi{display:flex;flex-wrap:wrap;gap:6px;align-items:center;background:#fff7e6;border:1px solid #f0c674;border-radius:8px;padding:5px 8px}
.mev-st{grid-column:1/-1;margin-top:4px;color:var(--muted)}
.cev-i.hl{outline:3px solid var(--gold,#b8913f);outline-offset:1px}
.cev-push{border-top:1px solid var(--line);margin-top:10px;padding-top:8px}.cev-pbody{display:flex;flex-direction:column;gap:6px;margin-top:6px}.cev-ph{align-items:center;gap:6px;flex-wrap:nowrap}.cev-ph b{flex:1}
.cev-push .cev-pb{display:flex;gap:6px;flex-wrap:wrap}.cev-push ul{margin:0;padding-inline-start:18px;font-size:14px}.cev-push ol{margin:4px 0;padding-inline-start:20px;font-size:14px}
.cev-ps{font-size:13.5px;display:grid;grid-template-columns:auto 1fr;gap:2px 10px}.cev-ps b{font-weight:700}.cev-ps .y{color:var(--ok-fg,#1e7a3c)}.cev-ps .n{color:#c62828}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

// ---- התראות ----
function toastEv(x) {
  style();
  let box = document.getElementById('cev-toasts'); if (!box) { box = document.createElement('div'); box.id = 'cev-toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'cev-t' + (x.kind === 'req' ? ' req' : ''); t.setAttribute('role', 'status'); t.dataset.ev = x.id;
  t.innerHTML = `${esc(x.hh)} | ${esc(x.n)} | ${esc(x.text)}<small>לחיצה פותחת את השורה של הלקוח</small>`;
  t.onclick = () => { t.remove(); location.hash = '#/acc/' + encodeURIComponent(x.work) + '?hl=' + encodeURIComponent(x.key) + '&ev=' + x.id; };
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
// ניסיונות החיבור החוזרים (כל כמה שניות) לא מאפסים את הספירה — אחרת ההודעה לא הייתה מופיעה בניתוק ארוך
const goneOff = () => { wasOff = true; if (offT) return; offT = setTimeout(() => { offT = null; if (!document.hidden && fin() && (!App.liveOk || navigator.onLine === false)) offBar(true); }, 8000); };
const stopT = () => { clearTimeout(offT); offT = null; };
const backOn = () => { stopT(); offBar(false); if (wasOff) { wasOff = false; pull(true); } };
window.addEventListener('live-state', (e) => { if (!fin()) return; if (!e.detail.ok) goneOff(); else backOn(); });
window.addEventListener('offline', () => { if (fin()) goneOff(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { stopT(); offBar(false); } else if (fin()) { if (App.live && App.live.readyState === 1 && navigator.onLine !== false) backOn(); else goneOff(); pull(true); } });
// החיבור חזר: אם ערוץ העדכונים החיים עדיין פתוח (לא נותק בפועל) — אין אירוע ״התחבר״, אז מסירים את ההודעה ומשלימים כאן
window.addEventListener('online', () => { if (!fin()) return; setTimeout(() => { if (App.live && App.live.readyState === 1) { offBar(false); if (wasOff) { wasOff = false; pull(true); } } }, 1500); });
setTimeout(() => onLive((e) => { if (e.col === 'cev') pull(false); if (e.col === 'mev') refreshPanels(); }), 0); // אחרי שהאפליקציה סיימה להיטען (app.js)
// התראת דחיפה הגיעה כשהתוכנה פתוחה — משלימים מיד; לחיצה על התראה — פותחים את העדכון המדויק
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'cev-push') pull(false);
  if (m.type === 'cev-open' && m.url) { try { const u = new URL(m.url); if (u.origin === location.origin && u.hash) location.hash = u.hash; } catch { /* */ } pull(false); }
});
// בפתיחה: השלמת מה שקרה בזמן שהתוכנה הייתה סגורה
let started = false;
setInterval(() => { if (!started && fin()) { started = true; pull(true); } }, 700);

// ---- ״עדכוני גובים״ בראש איסוף יום ----
const panels = new Set();
function refreshPanels() { panels.forEach(f => { try { f(); } catch { /* */ } }); }
function itemHTML(x) {
  const pend = (x.kind === 'req' || x.kind === 'delreq') && x.status === 'pending', isDel = x.kind === 'delreq';
  const bv = x.before || {}, av = x.after || {};
  const isX = x.kind === 'xreq' || x.kind === 'xdel';
  const vals = x.kind === 'xreq' ? `קודם: ${esc(bv.n)} ${F(bv.a)}${bv.t ? ' · ' + esc(bv.t) : ''} · מבוקש: ${esc(av.n)} ${F(av.a)}${av.t ? ' · ' + esc(av.t) : ''}${x.status && x.status !== 'pending' ? ' · ' + ({ approved: 'אושר', rejected: 'נדחה', replaced: 'נסגר — המנהל עדכן בעצמו' }[x.status] || '') : ''}` : x.kind === 'xdel' ? `למחיקה: ${esc(bv.n)} ${F(bv.a)}${x.status && x.status !== 'pending' ? ' · ' + ({ approved: 'נמחקה', rejected: 'נדחה', replaced: 'נסגר — המנהל עדכן בעצמו' }[x.status] || '') : ''}` : (x.kind === 'xok' || x.kind === 'xno') ? `על ידי ${esc(x.by)}` : isDel ? `מתוכנן ${F(av.a)} · ${x.status === 'pending' ? 'ממתין לאישור מחיקה' : x.status === 'approved' ? 'נמחקה' : 'נדחתה'}` : (x.kind === 'delok' || x.kind === 'delno') ? `על ידי ${esc(x.by)}` : x.kind === 'exp' ? `סכום: ${F(av.a)} · תיאור: ${esc(av.n || '')}` : x.kind === 'time' ? `קודם: ${esc(bv.t || '—')} · חדש: ${esc(av.t || '—')}`
    : x.kind === 'req' ? `סכום קודם: ${F(bv.a)} · מבוקש: ${F(av.a)}${x.reason ? ' · סיבה: ' + esc(x.reason) : ''}`
      : (x.kind === 'approve' || x.kind === 'reject') ? `על ידי ${esc(x.by)}`
        : `קודם: ${bv.s === 'נאסף' ? 'נגבו ' + F(bv.got) : 'ממתין'} · חדש: ${av.s === 'נאסף' ? 'נגבו ' + F(av.got) + ' מתוך ' + F(av.a) : 'ממתין (' + F(av.a) + ')'}`;
  return `<div class="cev-i${x.seen ? '' : ' new'}${x.kind === 'req' ? ' req' : ''}" data-cev="${x.id}">
    <div class="cev-h"><span class="num">${esc(x.hh)}</span><span>${esc(x.c)}</span><span>· ${esc(x.n)}</span><span class="pill ${x.kind === 'req' ? 'warn' : x.kind === 'unmark' ? 'err' : 'acc'}">${esc(KIND[x.kind] || x.kind)}</span>${x.date ? `<span class="small muted">${esc(dmy(x.date))}</span>` : ''}</div>
    <div class="cev-x">${esc(x.text)}</div><div class="cev-v">${vals}</div>
    <div class="cev-b">${pend ? `<button class="btn sm${isDel ? ' danger' : ''}" type="button" data-cok="${x.id}">${isDel ? 'אשר מחיקה' : 'אשר שינוי'}</button><button class="btn ${isDel ? 'ghost' : 'danger'} sm" type="button" data-cno="${x.id}">${isDel ? 'דחה בקשה' : 'דחה'}</button>` : ''}
      ${(x.kind === 'req' || isDel) && !pend ? `<span class="small muted">${x.status === 'approved' ? 'אושר' : 'נדחה'}${x.seenBy ? ' · ' + esc(x.seenBy) : ''}</span>` : ''}
      ${!x.seen && !pend ? `<span class="pill warn">ממתין לבדיקה</span><button class="btn ghost sm" type="button" data-cseen="${x.id}">בדקתי</button>${isX ? `<button class="btn danger sm" type="button" data-cno="${x.id}">דחה</button>` : ''}` : (x.seen && x.kind !== 'req' && !isDel ? `<span class="small muted">נבדק${x.seenBy ? ' · ' + esc(x.seenBy) : ''}</span>` : '')}
      <a class="btn plain sm" href="#/acc/${encodeURIComponent(x.work)}?hl=${encodeURIComponent(x.key)}">לשורה</a></div></div>`;
}
// ראש מסך ״איסוף יום״, מתחת לשורת הגובים: ״עדכוני גובים״ ← ״PDF או העתקה נפרדת לכל גובה״ ← כרטיסי הסיכום (צפוי, נגבה, נשאר, הוצאות)
export function topOrder(view) {
  const k = view.querySelector('.kpis'); if (!k) return;
  const els = ['#cev-card', '#wt-per-panel'].map(s => view.querySelector(s)).filter(Boolean);
  if (els.every((e, i) => e.nextElementSibling === (els[i + 1] || k))) return; // כבר בסדר — לא מזיזים
  els.forEach(e => k.insertAdjacentElement('beforebegin', e));
}
accountPanel('work', () => '', (ctx) => {
  if (!fin()) return;
  style();
  const id = ctx.a.id;
  let box = ctx.view.querySelector('#cev-card');
  if (!box) { box = document.createElement('div'); box.className = 'card cev-card no-print'; box.id = 'cev-card'; box.innerHTML = '<div class="cev-main"></div><div class="cev-push" id="cev-push"></div>'; const k = ctx.view.querySelector('.kpis'); (k || ctx.view.firstElementChild).insertAdjacentElement(k ? 'beforebegin' : 'afterend', box); /* למעלה, מתחת לשורת הגובים */ pushBox(box.querySelector('#cev-push')); }
  topOrder(ctx.view);
  const main = box.querySelector('.cev-main');
  const st0 = ctx.cev || (ctx.cev = { all: false }); if (!main.innerHTML && st0.html) main.innerHTML = st0.html; if (st0.L) rowMarks(ctx.view, st0.L); if (st0.M) mevMarks(ctx.view, st0.M); // אחרי ציור מחדש — אותו תוכן מיד (בלי שהלוח יתכווץ ויגדל ויזיז את הרשימה)
  const st = ctx.cev || (ctx.cev = { all: false });
  const load = async () => {
    if (!box.isConnected) { panels.delete(load); return; }
    let r; try { r = await get('/api/cev?work=' + encodeURIComponent(id) + '&limit=200'); } catch { return; }
    get('/api/mev?work=' + encodeURIComponent(id)).then(M => { st.M = M; mevMarks(ctx.view, M); }).catch(() => {});
    const L = r.items || [], shown = st.all ? L : L.filter((x, i) => !x.seen || i < 8);
    main.innerHTML = `<div class="row sp"><h2>עדכוני גובים <span class="cev-n${r.unseen ? '' : ' z'}" aria-label="${r.unseen} עדכונים שטרם נבדקו">${r.unseen}</span></h2><span class="small muted">${r.unseen ? 'טרם נבדקו' : 'הכול נבדק'}</span></div>
      ${L.length ? `<div class="cev-list">${shown.map(itemHTML).join('')}</div>${L.length > shown.length ? `<button class="btn plain sm" type="button" data-call>הצג את כל ${L.length} העדכונים</button>` : ''}` : '<div class="small muted">אין עדיין עדכונים מדפי הגבייה של הגובים ברשימה הזו.</div>'}`;
    st.html = main.innerHTML; st.L = L;
    rowMarks(ctx.view, L);
    // נפתח מהתראה: מדגישים את העדכון המדויק
    const ev = new URLSearchParams((location.hash.split('?')[1] || '')).get('ev');
    const it = ev && main.querySelector(`[data-cev="${window.CSS.escape(ev)}"]`);
    if (it && st.hlEv !== ev) { st.hlEv = ev; it.classList.add('hl'); it.scrollIntoView({ block: 'center' }); }
  };
  main.onclick = async (e) => {
    const s1 = e.target.closest('[data-cseen]'); if (s1) { s1.disabled = true; try { const r = await save('POST', '/api/cev/' + s1.dataset.cseen + '/seen', {}, { queue: false, label: 'בדקתי' }); if (r && r.applied) { toast('הבקשה אושרה — ההוצאה עודכנה'); await ctx.reload(); } } catch (x) { toast(x.message); } return load(); }
    const ok = e.target.closest('[data-cok]'), no = e.target.closest('[data-cno]');
    if (ok || no) { const b = ok || no; b.disabled = true; try { const r = await save('POST', '/api/cev/' + b.dataset[ok ? 'cok' : 'cno'] + '/decide', { approve: !!ok, opId: uid() }, { queue: false, label: ok ? 'אישור שינוי סכום' : 'דחיית שינוי סכום' }); toast(r.deleted ? 'המחיקה אושרה — השורה הוסרה מהגבייה של היום' : r.status === 'rejected' && b.closest('.cev-i')?.textContent.includes('הוצאת') ? 'הבקשה נדחתה — ההוצאה נשארת כמו שהייתה' : r.status === 'rejected' && b.textContent.includes('בקשה') ? 'בקשת המחיקה נדחתה — השורה נשארת פעילה' : ok ? 'השינוי אושר — הסכום המתוכנן עודכן' : 'הבקשה נדחתה — הסכום לא השתנה'); await ctx.reload(); } catch (x) { toast(x.message); b.disabled = false; load(); } return; }
    if (e.target.closest('[data-call]')) { st.all = true; load(); }
  };
  panels.add(load); load();
});

// עדכונים ששלחתי לגובה על השורה: ״טרם סומן כנראה״ / ״הגובה ראה בשעה …״ (נפרד מ״בדקתי״ שלי)
function mevMarks(view, M) {
  view.querySelectorAll('.mev-st').forEach(x => x.remove());
  // רק עדכון על השורה עצמה (שינוי פרטים / הוספה או הסרה בודדת) — לא פרסום של רשימה שלמה (״נוסף לך איסוף״ לכל השורות)
  const last = new Map(); (M || []).forEach(x => (x.items || []).forEach(it => { if (it.kind === 'added' && (x.items || []).length > 1) return; const key = it.key + '|' + x.c; if (!last.has(key)) last.set(key, x); })); // האחרון קודם
  last.forEach((x, kc) => {
    const k = kc.split('|')[0]; const row = view.querySelector(`.li[data-key="${window.CSS.escape(k)}"]`); if (!row) return;
    const el = document.createElement('div'); el.className = 'mev-st no-print small'; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="pill ${x.seen ? 'ok' : 'warn'}">עדכון ל${esc(x.c)} · ${esc(x.hh)}</span> ${x.seen ? `הגובה ראה בשעה ${esc(x.seenHH)}` : 'טרם סומן כנראה'}`;
    const ref = row.querySelector(':scope > .st, :scope > .delent'); if (ref) row.insertBefore(el, ref); else row.appendChild(el);
  });
}
// ״ממתין לבדיקה״ על השורה של הלקוח: כל שינוי גבייה / סכום של גובה שעוד לא סומן ״בדקתי״ — עם ״בדקתי״ לשינוי הזה בלבד.
// שינוי שעה לא דורש בדיקה; עריכה של המנהל עצמו לא נרשמת כאן בכלל.
function rowMarks(view, L) {
  view.querySelectorAll('.cev-rp').forEach(x => x.remove());
  const pend = new Map();
  L.filter(x => !x.seen && x.key && x.kind !== 'exp' && !((x.kind === 'req' || x.kind === 'delreq') && x.status !== 'pending')).forEach(x => { if (!pend.has(x.key)) pend.set(x.key, []); pend.get(x.key).push(x); }); // האחרון קודם
  pend.forEach((xs, key) => {
    const row = view.querySelector(`[data-key="${window.CSS.escape(key)}"]`); if (!row) return;
    const el = document.createElement('div'); el.className = 'cev-rp no-print'; el.setAttribute('role', 'status');
    el.innerHTML = xs.map(x => x.kind === 'delreq'
      ? `<div class="cev-rpi cev-del"><span class="pill err">ממתין לאישור מחיקה</span><span class="small"><span class="num">${esc(x.hh)}</span> · ${esc(x.text)}</span><button class="btn danger sm" type="button" data-rdel="${x.id}" data-ok="1">אשר מחיקה</button><button class="btn ghost sm" type="button" data-rdel="${x.id}" data-ok="">דחה בקשה</button></div>`
      : `<div class="cev-rpi"><span class="pill warn">ממתין לבדיקה</span><span class="small"><span class="num">${esc(x.hh)}</span> · ${esc(x.text)}</span>${x.kind === 'req' ? '<span class="small muted">אישור / דחייה ב״עדכוני גובים״</span>' : `<button class="btn ghost sm" type="button" data-rseen="${x.id}">בדקתי</button>`}</div>`).join('');
    el.addEventListener('click', async (ev) => { ev.stopPropagation();
      const d = ev.target.closest('[data-rdel]');
      if (d) { el.querySelectorAll('[data-rdel]').forEach(x => { x.disabled = true; }); const ok = !!d.dataset.ok;
        try { const r = await save('POST', '/api/cev/' + d.dataset.rdel + '/decide', { approve: ok, opId: uid() }, { queue: false, label: ok ? 'אישור מחיקה' : 'דחיית בקשת מחיקה' }); toast(r.deleted ? 'המחיקה אושרה — השורה הוסרה מהגבייה של היום' : 'בקשת המחיקה נדחתה — השורה נשארת פעילה'); }
        catch (x) { toast(x.message); const n = document.createElement('div'); n.className = 'note err'; n.setAttribute('role', 'alert'); n.textContent = x.message; el.appendChild(n); el.querySelectorAll('[data-rdel]').forEach(y => { y.disabled = false; }); return; }
        refreshPanels(); return; }
      const b = ev.target.closest('[data-rseen]'); if (!b) return; b.disabled = true; try { await save('POST', '/api/cev/' + b.dataset.rseen + '/seen', {}, { queue: false, label: 'בדקתי' }); } catch (x) { toast(x.message); b.disabled = false; return; } refreshPanels(); });
    const ref = row.querySelector(':scope > .st, :scope > .delent'); // מתחת לכותרת ולפרטים — לפני שורות הכפתורים
    if (ref) row.insertBefore(el, ref); else row.appendChild(el);
  });
}

// ---- ״היסטוריית שינויים״ לשורה (מהמסך של איסוף יום) ----
const HN = { n: 'שם', p: 'טלפון', a: 'סכום', g: 'נגבה בפועל', ga: 'נגבה בפועל', t: 'שעה', h: 'קושי', c: 'גובה', s: 'סטטוס', by: 'אסף בפועל' };
export async function rowHistory(workId, key, name) {
  style();
  const s = openSheet(`<div class="hd"><h2>היסטוריית שינויים · ${esc(name)}</h2><button class="x" data-close>×</button></div><div id="cevh" class="cev-hist"><div class="small muted">טוען…</div></div>`);
  let ev = [], au = [];
  try { [ev, au] = await Promise.all([get('/api/cev/row?work=' + encodeURIComponent(workId) + '&key=' + encodeURIComponent(key)), get('/api/accounts/' + encodeURIComponent(workId) + '/history').catch(() => [])]); } catch { /* */ }
  const fromDesk = (au || []).filter(h => h.item === key && !/דף הגבייה/.test(h.user_name || '')).map(h => { const b = JSON.parse(h.before || '{}'), a = JSON.parse(h.after || '{}'); return { at: h.at, hh: new Date(h.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }), who: h.user_name, text: Object.keys(a).filter(k => k !== '_e' && String(b[k] ?? '') !== String(a[k] ?? '')).map(k => `${HN[k] || k}: ${b[k] === '' || b[k] == null ? '—' : b[k]} ← ${a[k] === '' || a[k] == null ? '—' : a[k]}`).join(' · ') || `${b.s || 'ממתין'} ← ${a.s || 'ממתין'}` }; });
  const all = (ev || []).map(x => ({ at: x.at, hh: x.hh, who: x.c, text: x.text + (x.kind === 'req' ? (x.status === 'pending' ? ' (ממתין לאישור)' : x.status === 'approved' ? ' (אושר)' : ' (נדחה)') : '') })).concat(fromDesk).sort((x, y) => x.at - y.at);
  s.el.querySelector('#cevh').innerHTML = all.length ? all.map(x => `<div class="cev-i"><div class="cev-h"><span class="num">${esc(x.hh)}</span><span>${esc(x.who || '')}</span></div><div class="cev-x">${esc(x.text)}</div></div>`).join('') : '<div class="small muted">אין עדיין שינויים בשורה הזו</div>';
}

// ---- התראות לטלפון (Web Push) — גם כשהתוכנה סגורה או האייפון נעול ----
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => !!(window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (k) => { const b = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function curSub() { if (!supported()) return null; try { const reg = await navigator.serviceWorker.ready; return await reg.pushManager.getSubscription(); } catch { return null; } }
async function subscribe() {
  const reg = await navigator.serviceWorker.ready;
  const { key } = await get('/api/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (sub && sub.options && sub.options.applicationServerKey && b64u(sub.options.applicationServerKey) !== key) { await sub.unsubscribe().catch(() => {}); sub = null; } // מפתח השרת השתנה
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  await save('POST', '/api/push/sub', { sub: sub.toJSON(), ua: navigator.userAgent }, { queue: false, label: 'הפעלת התראות' });
  return sub;
}
// בכל פתיחה: אם ההתראות כבר מאושרות במכשיר — מוודאים שהשרת מכיר אותו (למשל אחרי שחזור גיבוי)
let synced = false;
setInterval(async () => { if (synced || !fin() || !supported() || Notification.permission !== 'granted') return; synced = true; try { if (await curSub()) await subscribe(); } catch { /* */ } }, 1500);

let PUSH_HEAD = '';
function pushBox(el) {
  let msg = '', busyP = false, open = false;
  // שורה מקופלת בגובה קבוע (לא מזיזה את הרשימה כשהמצב נטען); לחיצה — פותחת את מצב ההרשאה והכפתורים
  el.innerHTML = '<div class="row sp cev-ph"><b>התראות גובים בטלפון</b><span class="cev-pst small muted">…</span><button class="btn plain sm" type="button" data-pexp aria-expanded="false">הגדרות התראות</button></div><div class="cev-pbody" hidden></div>';
  const head = el.querySelector('.cev-pst'), body = el.querySelector('.cev-pbody');
  if (PUSH_HEAD) head.innerHTML = PUSH_HEAD; // אחרי ציור מחדש — אותו מצב מיד (בלי שינוי גובה עד שהמצב נטען)
  const yes = (v, a, b) => `<span class="${v ? 'y' : 'n'}">${v ? a : b}</span>`;
  const draw = async () => {
    if (!el.isConnected) return;
    const sup = supported(), ios = isIOS(), sa = standalone(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const sub = await curSub();
    let srv = null; try { srv = await get('/api/push/status' + (sub ? '?endpoint=' + encodeURIComponent(sub.endpoint) : '')); } catch { /* */ }
    const on = !!(sub && srv && srv.here && perm === 'granted');
    head.innerHTML = PUSH_HEAD = `<span class="pill ${on ? 'ok' : 'warn'}">${on ? 'פועלות במכשיר הזה' : 'כבויות במכשיר הזה'}</span>`;
    el.querySelector('[data-pexp]').setAttribute('aria-expanded', String(open)); body.hidden = !open;
    if (!open) return;
    const permT = perm === 'granted' ? yes(true, 'אושרה') : perm === 'denied' ? yes(false, '', 'נחסמה') : perm === 'default' ? '<span>טרם אושרה</span>' : yes(false, '', 'לא נתמכת במכשיר הזה');
    const steps = ios && !sa ? `<div class="note warn"><b>באייפון צריך לפתוח את התוכנה מהמסך הבית כדי לקבל התראות:</b><ol>
        <li>פתח את התוכנה בספארי.</li><li>לחץ על כפתור השיתוף (ריבוע עם חץ למעלה).</li><li>בחר ״הוסף למסך הבית״ ולחץ ״הוסף״.</li>
        <li>סגור את ספארי ופתח את ״חשבון בוקר״ מהאייקון במסך הבית.</li><li>היכנס לאיסוף יום ולחץ כאן ״הפעל התראות גובים בטלפון״, ואז ״אפשר״.</li></ol>נדרש iOS 16.4 ומעלה.</div>`
      : perm === 'denied' ? `<div class="note err"><b>ההתראות נחסמו במכשיר.</b> כדי לאפשר: ${ios ? 'הגדרות ← התראות ← ״חשבון בוקר״ ← הפעל ״אפשר התראות״' : 'בהגדרות האתר בדפדפן ← התראות ← אפשר'}, ואז חזור לכאן ולחץ שוב.</div>`
        : !sup ? `<div class="note warn">הדפדפן הזה לא תומך בהתראות דחיפה.${ios ? ' עדכן את האייפון ל-iOS 16.4 ומעלה ופתח את התוכנה מהמסך הבית.' : ''}</div>` : '';
    body.innerHTML = `<div class="cev-ps" aria-label="מצב ההרשאה בפועל">
        <span>תמיכה בדפדפן:</span>${yes(sup, 'כן', 'לא')}
        ${ios ? `<span>פתוח מהמסך הבית:</span>${yes(sa, 'כן', 'לא')}` : ''}
        <span>הרשאת התראות:</span>${permT}
        <span>המכשיר רשום בשרת:</span>${srv ? yes(srv.here, 'כן', 'לא') + (srv.devices ? ` <span class="muted">(${srv.devices} מכשירים שלך)</span>` : '') : '<span class="muted">לא ידוע (אין חיבור)</span>'}
        ${srv && srv.last ? `<span>התראה אחרונה:</span>${srv.last.ok ? `<span class="y">${esc(srv.last.hh)} — נמסרה לשירות ההתראות ✓</span>` : `<span class="n">${esc(srv.last.hh)} — נכשלה${srv.last.status ? ' (' + srv.last.status + ')' : ''}${srv.last.error ? ': ' + esc(srv.last.error) : ''}</span>`}` : ''}
      </div>${steps}
      <div class="cev-pb"><button class="btn sm" type="button" data-pon ${!sup || (ios && !sa) || perm === 'denied' ? 'disabled' : ''}>${on ? 'הפעל מחדש התראות גובים בטלפון' : 'הפעל התראות גובים בטלפון'}</button>
        <button class="btn ghost sm" type="button" data-ptest ${on ? '' : 'disabled'}>שלח התראת ניסיון</button>
        ${on ? '<button class="btn plain sm" type="button" data-poff>כבה במכשיר הזה</button>' : ''}</div>
      <div class="small muted">גם כשההתראות כבויות או מתעכבות — כל מה שטרם סימנת ״בדקתי״ מופיע למעלה ב״עדכוני גובים״.</div>
      ${msg ? `<div class="small" role="status" id="cev-pmsg">${esc(msg)}</div>` : ''}`;
  };
  el.onclick = async (e) => {
    if (e.target.closest('[data-pexp]')) { open = !open; return draw(); }
    if (busyP) return;
    if (e.target.closest('[data-pon]')) {
      busyP = true;
      // באייפון בקשת ההרשאה חייבת להיות הדבר הראשון אחרי הלחיצה
      const p = 'Notification' in window ? Notification.requestPermission() : Promise.resolve('denied');
      try { const perm = await p; if (perm !== 'granted') { msg = perm === 'denied' ? 'ההרשאה נחסמה — ראה את השלבים למעלה' : 'לא אושרה הרשאה להתראות'; } else { await subscribe(); msg = 'ההתראות הופעלו במכשיר הזה ✓ — לחץ ״שלח התראת ניסיון״ כדי לבדוק'; } }
      catch (x) { msg = 'ההפעלה נכשלה: ' + (x.message || x); } finally { busyP = false; draw(); }
    }
    if (e.target.closest('[data-ptest]')) {
      busyP = true; msg = 'שולח…'; draw();
      try { const sub = await curSub(); const r = await save('POST', '/api/push/test', { endpoint: sub ? sub.endpoint : '' }, { queue: false, label: 'התראת ניסיון' }); msg = r.sent ? 'התראת ניסיון נשלחה ✓ — היא אמורה להופיע בטלפון תוך כמה שניות (גם אם התוכנה סגורה)' : 'השליחה נכשלה: ' + ((r.results || [])[0]?.error || 'שגיאה'); }
      catch (x) { msg = x.message; } finally { busyP = false; draw(); }
    }
    if (e.target.closest('[data-poff]')) {
      busyP = true;
      try { const sub = await curSub(); if (sub) { await save('POST', '/api/push/unsub', { endpoint: sub.endpoint }, { queue: false, label: 'כיבוי התראות' }).catch(() => {}); await sub.unsubscribe(); } msg = 'ההתראות כובו במכשיר הזה'; }
      catch (x) { msg = x.message; } finally { busyP = false; draw(); }
    }
  };
  draw();
}

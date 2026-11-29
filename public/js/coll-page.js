// דף הגבייה של הגובה (נפתח מה-PDF או מהודעת הוואטסאפ): הרשימה שלו לתאריך, ממוינת לפי שעה.
// סימון ״נאסף״ / ביטול, תיקון סכום ושעה — כל פעולה נשמרת מיד לפי המזהה של הלקוח (לא לפי המקום ברשימה).
// בלי חיבור: הפעולה נשמרת בטלפון (״ממתינה לסנכרון״) ונשלחת שוב כשהחיבור חוזר, עם אותו מזהה פעולה — לא נרשמת פעמיים.
import { normTime, timeMin, r2, num } from './calc.js';

// קישור ליום מסוים (#token — מה-PDF / הוואטסאפ) או קישור קבוע ״הגבייה שלי״ (?k=token — הסמל במסך הבית, נפתח תמיד להיום)
const QS = new URLSearchParams(location.search);
const tok = QS.get('k') || decodeURIComponent((location.hash || '').slice(1));
const QK = 'clq:' + tok;
const S = { perm: false, home: QS.get('add') === '1', c: '', date: '', es: [], x: [], order: new Map(), q: [], busy: false, edit: null, hist: null, err: '', state: '', xf: false, xd: { a: '', n: '' }, xerr: '', xmsg: '' };
const hhNow = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const dmy = (d) => String(d || '').split('-').reverse().join('.');
const GOT = 'נאסף';
const loadQ = () => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const saveQ = () => { try { localStorage.setItem(QK, JSON.stringify(S.q)); } catch { /* */ } };

function status(cls, text) { const el = $('#cp-st'); if (!el) return; el.hidden = !text; el.className = 'cp-st ' + (cls || ''); el.textContent = text || ''; }
const ent = (k) => S.es.find(e => e._k === k);
function applyLocal(op) {
  // הוצאה שעוד לא אושרה בשרת — מוצגת מיד ברשימה (״ממתינה לסנכרון״), פעם אחת לכל פעולה
  if (op.op === 'expense') { if (!S.x.some(x => x._op === op.opId)) S.x.push({ _k: 'tmp:' + op.opId, _op: op.opId, n: op.n, a: r2(num(op.a)), t: op.t || hhNow(), pending: true }); return; }
  const e = ent(op.key); if (!e) return;
  if (op.op === 'mark') { e.s = GOT; delete e.ga; }
  else if (op.op === 'unmark') { e.s = ''; delete e.ga; }
  else if (op.op === 'partial') { const v = r2(num(op.v)); e.s = GOT; if (v >= r2(num(e.a))) delete e.ga; else e.ga = v; }
  else if (op.op === 'over') { e.s = GOT; e.ga = r2(num(op.v)); }
  else if (op.op === 'delReq') { e.dreq = 1; delete e.drej; }
  else if (op.op === 'amountReq') e.areq = { a: r2(num(op.v)), reason: op.reason };
  else if (op.op === 'time') e.t = normTime(op.v) || '';
}
// מיון: לפי שעת האיסוף מהמוקדמת למאוחרת; בלי שעה — בסוף; אותה שעה — לפי הסדר המקורי
function sorted() {
  return S.es.slice().sort((x, y) => { const a = x.t ? timeMin(x.t) : 1e9, b = y.t ? timeMin(y.t) : 1e9; return a - b || (S.order.get(x._k) - S.order.get(y._k)); });
}
function totals() {
  const exp = r2(S.es.reduce((s, e) => s + num(e.a), 0)), got = r2(S.es.reduce((s, e) => s + (e.s === GOT ? (e.ga != null ? num(e.ga) : num(e.a)) : 0), 0));
  const xp = r2(S.x.reduce((s, x) => s + num(x.a), 0));
  // נטו למסירה = מה שנאסף בפועל (כולל גביות חלקיות) פחות ההוצאות של הגובה באותו יום. ״נשאר״ = מה שהלקוחות עוד צריכים לשלם
  const left = r2(S.es.reduce((s, e) => s + Math.max(0, num(e.a) - gotOf(e)), 0)); // לפי כל לקוח — תשלום עודף לא מקטין את מה שנשאר אצל אחרים
  return { exp, got, left, xp, net: r2(got - xp), n: S.es.length, nGot: S.es.filter(e => e.s === GOT).length };
}
const gotOf = (e) => e.s === GOT ? (e.ga != null ? num(e.ga) : num(e.a)) : 0;
function rowHTML(e) {
  const got = e.s === GOT, part = got && e.ga != null && num(e.ga) < num(e.a), over = got && e.ga != null && num(e.ga) > num(e.a), ed = S.edit && S.edit.key === e._k ? S.edit : null, H = S.hist && S.hist.key === e._k ? S.hist : null;
  const form = !ed ? '' : ed.f === 'd'
    ? `<div class="cp-ed cp-col cp-del"><b>בקשה למחוק מהגבייה של היום</b><span>לקוח: <b>${esc(e.n)}</b> · תאריך: <span class="num">${esc(dmy(S.date))}</span> · מתוכנן: <b class="num">${fmt(e.a)} ₪</b></span><span class="small">השורה תימחק רק אחרי אישור המנהל. עד אז היא נשארת ברשימה ובסיכומי היום. כרטיס הלקוח והחוב לא משתנים.</span><div class="row"><button type="button" class="btn danger" data-eok>שלח בקשה למנהל</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 't'
    ? `<div class="cp-ed"><input class="in num" id="cp-in" inputmode="numeric" placeholder="HH:MM" maxlength="5" value="${esc(ed.v)}" aria-label="שעה חדשה (24 שעות)"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div>`
    : ed.f === 'o'
      ? `<div class="cp-ed cp-col"><b>נגבה יותר</b><span class="small">הסכום המתוכנן: ${fmt(e.a)} ₪</span><label class="small">כמה נגבה בפועל?<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="כמה נגבה בפועל"></label><div class="cp-calc" id="cp-calc">${esc(ed.calc || '')}</div><div class="row"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 'p'
      ? `<div class="cp-ed cp-col"><label class="small">כמה נגבה בפועל? (מתוך ${fmt(e.a)} ₪)<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="כמה נגבה בפועל"></label><div class="cp-calc" id="cp-calc">${esc(ed.calc || '')}</div><div class="row"><button type="button" class="btn" data-eok>שמור ״נגבה חלקית״</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
      : `<div class="cp-ed cp-col"><b>בקשה לשינוי סכום</b><span class="small">הסכום המתוכנן עכשיו: ${fmt(e.a)} ₪. הסכום ישתנה רק אחרי אישור המשרד.</span><label class="small">סכום מבוקש<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="סכום מבוקש"></label><label class="small">סיבה<input class="in" id="cp-rs" value="${esc(ed.r || '')}" aria-label="סיבה לבקשה" placeholder="למשל: הלקוח שילם חלק אתמול"></label><div class="row"><button type="button" class="btn" data-eok>שלח בקשה</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`;
  return `<div class="cp-row${got ? ' got' : ''}${part ? ' part' : ''}${over ? ' over' : ''}" data-k="${esc(e._k)}">
    <button type="button" class="cp-ck" role="checkbox" aria-checked="${got}" data-ck="${esc(e._k)}" aria-label="${got ? 'בטל סימון ״נאסף״ של' : 'סמן ״נאסף״ —'} ${esc(e.n)}"></button>
    <button type="button" class="cp-t${e.t ? '' : ' none'}" data-et="${esc(e._k)}" aria-label="שעה של ${esc(e.n)}">${e.t ? esc(e.t) : 'שעה'}</button>
    <div class="cp-n"><b>${esc(e.n)}${e.pp ? ` <span class="pill acc">חלק ${esc(e.pp)}</span>` : ''}</b>${e.p ? `<a href="tel:${esc(e.p)}">${esc(e.p)}</a>` : ''}${got ? ` <span class="small" style="color:#1e7a3c;font-weight:700">${part ? 'נגבה חלקית' : over ? 'נגבה יותר' : 'נאסף'}</span>` : ''}</div>
    <button type="button" class="cp-a" data-ea="${esc(e._k)}" aria-label="בקשה לשינוי הסכום של ${esc(e.n)}">${fmt(e.a)} ₪</button>
    ${part ? `<div class="cp-pl">מתוכנן ${fmt(e.a)} ₪ | נגבה בפועל ${fmt(e.ga)} ₪ | נותר לגבייה ${fmt(r2(num(e.a) - num(e.ga)))} ₪</div>` : ''}
    ${over ? `<div class="cp-pl cp-over">מתוכנן ${fmt(e.a)} ₪ | נגבה בפועל ${fmt(e.ga)} ₪ | שולם מעבר למתוכנן ${fmt(r2(num(e.ga) - num(e.a)))} ₪</div>` : ''}
    ${e.dreq ? `<div class="cp-pl cp-req" role="status">ממתין לאישור מחיקה — השורה נשארת ברשימה עד החלטת המנהל</div>` : ''}
    ${!e.dreq && e.drej ? `<div class="cp-pl cp-rej" role="status">בקשת המחיקה נדחתה — השורה נשארת פעילה</div>` : ''}
    ${e.areq ? `<div class="cp-pl cp-req">בקשה לשינוי סכום ל-${fmt(e.areq.a)} ₪ ממתינה לאישור המשרד</div>` : ''}
    <div class="cp-acts"><button type="button" class="btn ghost sm" data-ep="${esc(e._k)}">נגבה חלקית</button><button type="button" class="btn ghost sm" data-eo="${esc(e._k)}">נגבה יותר</button><button type="button" class="btn ghost sm" data-eh="${esc(e._k)}" aria-expanded="${!!H}">היסטוריה</button>${gotOf(e) > 0 ? `<button type="button" class="btn ghost sm" disabled aria-disabled="true" title="נגבו ${fmt(gotOf(e))} ₪ — אי אפשר לבקש מחיקה">בקש מחיקה מהיום</button>` : e.dreq ? '' : `<button type="button" class="btn ghost sm cp-delb" data-ed="${esc(e._k)}">בקש מחיקה מהיום</button>`}</div>
    ${form}${ed && ed.err ? `<div class="cp-err">${esc(ed.err)}</div>` : ''}
    ${H ? `<div class="cp-hist">${H.items ? (H.items.length ? H.items.map(h => `<div><span class="num">${esc(h.hh)}</span> · ${esc(h.text)}${h.status === 'pending' ? ' <b>(ממתין לאישור)</b>' : h.status === 'approved' ? ' (אושר)' : h.status === 'rejected' ? ' (נדחה)' : ''}</div>`).join('') : '<div class="small">אין עדיין שינויים בשורה הזו</div>') : '<div class="small">טוען…</div>'}</div>` : ''}
  </div>`;
}
function render() {
  const root = $('#cp'); if (!root) return;
  if (S.state === 'err') { root.innerHTML = `<div class="cp-hd"><h1>דף הגבייה</h1></div><div class="note err" style="margin-top:12px">${esc(S.err)}</div>`; return; }
  const T = totals(), list = sorted(), y = window.scrollY;
  const ae = document.activeElement, fid = ae && (ae.id === 'cp-xa' || ae.id === 'cp-xn') ? ae.id : '', sel = fid ? [ae.selectionStart, ae.selectionEnd] : null;
  root.innerHTML = `<div class="cp-hd">${S.perm ? '<div class="cp-my">הגבייה שלי</div>' : ''}<h1>${esc(S.c)}</h1><div class="d">${esc(wday(S.date))} ${esc(dmy(S.date))} · ${T.nGot} מתוך ${T.n} נאספו</div></div>
    ${homeHTML()}
    <div class="cp-sum"><div><span>סה״כ לגבייה</span><b id="cp-s-exp">${fmt(T.exp)} ₪</b></div><div class="g"><span>נאסף</span><b id="cp-s-got">${fmt(T.got)} ₪</b></div><div><span>נשאר</span><b id="cp-s-left">${fmt(T.left)} ₪</b></div></div>
    ${xpHTML(T)}
    <div class="cp-list">${list.map(rowHTML).join('') || '<div class="empty cp-empty">עדיין לא שובצו לך גביות להיום</div>'}</div>
    <p class="cp-sep">לחיצה על התיבה מסמנת ״נאסף״ במלואו (לחיצה נוספת מבטלת). ״נגבה חלקית״ — כשהתקבל פחות מהמתוכנן. לחיצה על השעה — תיקון השעה. לחיצה על הסכום — בקשה לשינוי הסכום (המשרד מאשר).</p>`;
  window.scrollTo(0, y);
  if (fid) { const i = document.getElementById(fid); if (i) { i.focus(); try { i.setSelectionRange(sel[0], sel[1]); } catch { /* */ } } }
  if (S.edit) { const i = $('#cp-in'); if (i) { i.focus(); try { i.setSelectionRange(0, i.value.length); } catch { /* */ } } }
}
// ״＋ הוסף הוצאה״ וטופס ההוצאה (באותו דף), ״ההוצאות שלי״, סה״כ הוצאות ונטו למסירה
function xpHTML(T) {
  const form = !S.xf ? `<button type="button" class="btn ghost cp-xadd" data-xopen>＋ הוסף הוצאה</button>`
    : `<form class="cp-xf" id="cp-xf" novalidate><b>הוצאה חדשה</b>
        <div class="cp-xr"><label class="small">סכום בש״ח<input class="in num" id="cp-xa" name="a" inputmode="decimal" autocomplete="off" required value="${esc(S.xd.a)}" placeholder="0"></label>
        <label class="small cp-xn">תיאור ההוצאה<input class="in" id="cp-xn" name="n" autocomplete="off" maxlength="80" required value="${esc(S.xd.n)}" placeholder="למשל דלק או חניה"></label></div>
        ${S.xerr ? `<div class="cp-err" role="alert">${esc(S.xerr)}</div>` : ''}${S.xmsg ? `<div class="cp-xok" role="status">${esc(S.xmsg)}</div>` : ''}
        <div class="row"><button type="submit" class="btn" data-xsave>שמור הוצאה</button><button type="button" class="btn ghost" data-xclose>סגור</button></div></form>`;
  const list = S.x.slice().sort((x, y) => String(x.t).localeCompare(String(y.t)));
  return `<section class="cp-x" aria-label="ההוצאות שלי">${form}
    <h2 class="cp-xh">ההוצאות שלי</h2>
    ${list.length ? `<div class="cp-xl">${list.map(x => `<div class="cp-xi${x.pending ? ' pend' : ''}"><span class="num">${esc(x.t)}</span><span class="cp-xd">${esc(x.n)}${x.pending ? ' <small>ממתינה לסנכרון</small>' : ''}</span><b class="num">${fmt(x.a)} ₪</b></div>`).join('')}</div>` : '<div class="small muted">עוד לא נרשמו הוצאות היום</div>'}
    <div class="cp-sum cp-sum2"><div><span>סה״כ הוצאות</span><b id="cp-s-xp">${fmt(T.xp)} ₪</b></div><div class="g"><span>נטו למסירה</span><b id="cp-s-net">${fmt(T.net)} ₪</b></div></div></section>`;
}
function saveExpense() {
  const a = r2(num(S.xd.a)), n = String(S.xd.n || '').trim();
  if (!S.xd.a && !n && S.xlast && Date.now() - S.xlast < 1500) return; // לחיצה כפולה על ״שמור הוצאה״ — ההוצאה כבר נשמרה פעם אחת
  S.xmsg = '';
  if (!(a > 0)) { S.xerr = 'כתוב את סכום ההוצאה בש״ח, למשל 60'; render(); return focusX('cp-xa'); }
  if (!n) { S.xerr = 'כתוב תיאור להוצאה, למשל דלק או חניה'; render(); return focusX('cp-xn'); }
  S.xerr = ''; S.xd = { a: '', n: '' }; // השדות מתנקים והטופס נשאר פתוח — אפשר להזין הוצאה נוספת ברצף
  S.xmsg = `שומר הוצאה: ${n} ${fmt(a)} ₪…`;
  S.xlast = Date.now(); push({ op: 'expense', a, n, t: hhNow() });
  focusX('cp-xa');
}
const focusX = (id) => { const i = document.getElementById(id); if (i) i.focus(); };
// ---- ״הוסף את הגבייה שלי למסך הבית״ ----
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/i.test(navigator.userAgent);
const standalone = () => !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
const wday = (iso) => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long' }); } catch { return ''; } };
let installEv = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (S.home) render(); });
function permHead() { // שם וסמל לקיצור במסך הבית (לפי הגובה), ומניפסט עם כתובת קבועה
  if (document.getElementById('cp-mf')) return;
  const l = document.createElement('link'); l.rel = 'manifest'; l.id = 'cp-mf'; l.href = '/api/public/coll/' + encodeURIComponent(tok) + '/manifest'; document.head.appendChild(l);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
function homeHTML() {
  if (standalone()) return '';
  const btn = `<button type="button" class="btn ghost cp-homeb" data-home aria-expanded="${S.home}">＋ הוסף את הגבייה שלי למסך הבית</button>`;
  if (!S.home || !S.perm) return btn;
  const steps = isIOS()
    ? `<ol><li>אם הדף נפתח מתוך וואטסאפ — לחץ על ⋯ ובחר ״פתח ב-Safari״.</li><li>ב-Safari לחץ על כפתור <b>השיתוף</b> (ריבוע עם חץ למעלה).</li><li>בחר <b>״הוסף למסך הבית״</b> — השם ״הגבייה שלי״ והסמל של התוכנה כבר מופיעים — ולחץ <b>״הוסף״</b>.</li></ol>`
    : isAndroid()
      ? (installEv ? `<button type="button" class="btn" data-install>התקן את ״הגבייה שלי״</button>` : `<ol><li>ב-Chrome לחץ על התפריט <b>⋮</b> (למעלה).</li><li>בחר <b>״הוספה למסך הבית״</b> או <b>״התקנת אפליקציה״</b>.</li><li>אשר — הסמל ״הגבייה שלי״ יופיע במסך הבית.</li></ol>`)
      : `<p>בטלפון: פתח את הקישור הזה וב-Safari בחר ״שיתוף״ ← ״הוסף למסך הבית״ (אייפון), או בתפריט ⋮ ״הוספה למסך הבית״ (אנדרואיד).</p>`;
  return `<section class="cp-home" aria-label="הוספה למסך הבית"><b>הוסף פעם אחת — ובכל יום לחיצה על הסמל תפתח את הגבייה שלך להיום</b>${steps}<button type="button" class="btn plain sm" data-homex>סגור</button></section>`;
}
async function goHome() {
  if (S.perm) { S.home = !S.home; return render(); }
  try { const r = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/home', { method: 'POST' }); const j = await r.json(); if (r.ok && j.url) { location.href = j.url + '&add=1'; return; } status('err', (j && j.error) || 'לא הצלחנו להכין את הקישור'); }
  catch { status('wait', 'אין חיבור — נסה שוב כשיש קליטה'); }
}
function push(op) { if (S.perm) op.date = S.date; op.opId = uid(); S.q.push(op); saveQ(); applyLocal(op); render(); flush(); }

let retryT = null;
async function flush() {
  if (S.busy) return; S.busy = true;
  try {
    while (S.q.length) {
      const op = S.q[0]; status('', 'שומר…');
      let r, j = null;
      try { r = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/op', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) }); try { j = await r.json(); } catch { /* */ } }
      catch { status('wait', 'ממתינה לסנכרון — אין חיבור. הפעולה נשמרה בטלפון ותישלח פעם אחת כשהחיבור יחזור'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      if (r.status >= 500) { status('wait', 'ממתינה לסנכרון — השרת לא זמין. ננסה שוב'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      S.q.shift(); saveQ();
      if (!r.ok) { status('err', 'לא נשמר: ' + ((j && j.error) || 'שגיאה')); await load(true); return; }
      if (op.op === 'expense' && j && j.expense) { S.x = S.x.filter(x => x._op !== op.opId && x._k !== j.expense._k).concat([j.expense]); S.xmsg = `ההוצאה נשמרה ✓ — ${j.expense.n} ${fmt(j.expense.a)} ₪`; }
      if (j && j.entry) { const e = ent(j.entry._k); if (e && !S.q.some(x => x.key === e._k)) Object.keys(e).forEach(k => { if (!(k in j.entry)) delete e[k]; }), Object.assign(e, j.entry); }
    }
    status('ok', 'נשמר ✓'); render();
  } finally { S.busy = false; }
}
async function load(silent) {
  if (!tok) { S.state = 'err'; S.err = 'הקישור לא שלם. פתח אותו שוב מהקובץ או מההודעה.'; return render(); }
  let r, j;
  try { r = await fetch('/api/public/coll/' + encodeURIComponent(tok), { cache: 'no-store' }); j = await r.json(); }
  catch { if (!S.es.length) { S.state = 'err'; S.err = 'אין חיבור לאינטרנט. נסה שוב כשיש קליטה.'; render(); } return; }
  if (!r.ok) { S.state = 'err'; S.err = (j && j.error) || 'הקישור לא תקף'; return render(); }
  const dayChanged = S.date && S.date !== j.date; if (dayChanged) { S.edit = null; S.hist = null; S.xf = false; }
  S.state = 'on'; S.perm = !!j.perm; S.c = j.c; S.date = j.date; if (S.perm) permHead(); S.es = j.entries; S.x = j.exp || []; S.order = new Map(j.entries.map((e, i) => [e._k, i]));
  document.title = (S.perm ? 'הגבייה שלי · ' : 'דף הגבייה · ') + j.c;
  S.q = loadQ(); S.q.forEach(applyLocal); // פעולות שעוד לא נשמרו — מוצגות מיד
  render(); if (S.q.length) flush(); else if (!silent) status('', '');
}
function startEdit(key, f) { const e = ent(key); if (!e) return; S.hist = null; S.edit = { key, f, v: f === 'a' ? '' : f === 'p' ? (e.s === GOT ? String(gotOf(e)) : '') : f === 'o' ? (e.s === GOT && gotOf(e) > num(e.a) ? String(gotOf(e)) : '') : (e.t || ''), r: '', err: '' }; if (f === 'p') S.edit.calc = calcTxt(e, S.edit.v); if (f === 'o') S.edit.calc = overTxt(e, S.edit.v); render(); }
const overTxt = (e, v) => { const g = r2(num(v)), a = r2(num(e.a)); if (!String(v).trim()) return `כתוב את מלוא הסכום שהתקבל בתשלום הזה (מתוכנן ${fmt(a)} ₪)`; if (!(g > 0)) return 'הסכום לא מובן'; if (g === a) return 'זה בדיוק הסכום המתוכנן — סמן ✓ ״נאסף״'; if (g < a) return 'נמוך מהמתוכנן — השתמש ב״נגבה חלקית״'; return `נגבה בפועל ${fmt(g)} ₪ · שולם מעבר למתוכנן ${fmt(r2(g - a))} ₪`; };
const calcTxt = (e, v) => { const g = r2(num(v)), a = r2(num(e.a)); if (!String(v).trim()) return 'כתוב כמה התקבל מהלקוח'; if (!(g > 0)) return 'הסכום לא מובן'; if (g > a) return 'גבוה מהמתוכנן — אם הלקוח שילם יותר, שלח ״בקשה לשינוי סכום״'; return g === a ? 'נגבה במלואו' : `נגבה בפועל ${fmt(g)} ₪ · נותר לגבייה ${fmt(r2(a - g))} ₪`; };
function commitEdit() {
  const E = S.edit; if (!E) return; const i = $('#cp-in'); const v = i ? i.value.trim() : E.v; const e = ent(E.key);
  if (E.f === 'a') { const a = r2(num(v)), rs = ($('#cp-rs') || {}).value || ''; E.v = v; E.r = rs; if (!(a > 0)) { E.err = 'כתוב את הסכום המבוקש, למשל 400'; return render(); } if (a === r2(num(e.a))) { E.err = 'זה כבר הסכום המתוכנן'; return render(); } if (!rs.trim()) { E.err = 'כתוב סיבה לבקשה'; return render(); } S.edit = null; push({ key: E.key, op: 'amountReq', v: a, reason: rs.trim() }); }
  else if (E.f === 'd') { S.edit = null; if (gotOf(e) > 0) { status('err', 'כבר נגבה כסף בשורה הזו — אי אפשר לבקש מחיקה'); return render(); } push({ key: E.key, op: 'delReq' }); }
  else if (E.f === 'o') { const g = r2(num(v)), a = r2(num(e.a)); E.v = v; if (!(g > a)) { E.err = !(g > 0) ? 'כתוב כמה נגבה בפועל, למשל ' + fmt(a + 200) : g === a ? 'זה בדיוק הסכום המתוכנן — סמן ✓ ״נאסף״' : 'הסכום נמוך מהמתוכנן — השתמש ב״נגבה חלקית״'; return render(); } S.edit = null; if (e.s === GOT && gotOf(e) === g) return render(); push({ key: E.key, op: 'over', v: g }); }
  else if (E.f === 'p') { const g = r2(num(v)), a = r2(num(e.a)); E.v = v; if (!(g > 0) || g > a) { E.err = g > a ? 'הסכום גבוה מהמתוכנן. אם הלקוח שילם יותר — שלח ״בקשה לשינוי סכום״ (לחיצה על הסכום)' : 'כתוב כמה נגבה בפועל'; return render(); } S.edit = null; if (e.s === GOT && gotOf(e) === g) return render(); push({ key: E.key, op: 'partial', v: g }); }
  else { const t = v ? normTime(v) : ''; if (v && !t) { E.v = v; E.err = 'כתוב שעה בפורמט 24 שעות, למשל 09:30'; return render(); } S.edit = null; if (t !== (e.t || '')) push({ key: E.key, op: 'time', v: t }); else render(); }
}
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-home]')) { goHome(); return; }
  if (ev.target.closest('[data-homex]')) { S.home = false; render(); return; }
  if (ev.target.closest('[data-install]') && installEv) { installEv.prompt(); installEv.userChoice.finally(() => { installEv = null; S.home = false; render(); }); }
});
document.addEventListener('submit', (ev) => { if (ev.target.id === 'cp-xf') { ev.preventDefault(); saveExpense(); } });
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-xopen]')) { S.xf = true; S.xerr = ''; S.xmsg = ''; render(); return focusX('cp-xa'); }
  if (ev.target.closest('[data-xclose]')) { S.xf = false; S.xerr = ''; S.xmsg = ''; render(); return; }
  const ck = ev.target.closest('[data-ck]'); if (ck) { const e = ent(ck.dataset.ck); if (e) push({ key: e._k, op: e.s === GOT ? 'unmark' : 'mark' }); return; }
  const et = ev.target.closest('[data-et]'); if (et) return startEdit(et.dataset.et, 't');
  const ea = ev.target.closest('[data-ea]'); if (ea) return startEdit(ea.dataset.ea, 'a');
  if (ev.target.closest('[data-eok]')) return commitEdit();
  if (ev.target.closest('[data-eno]')) { S.edit = null; render(); return; }
  const ep = ev.target.closest('[data-ep]'); if (ep) return startEdit(ep.dataset.ep, 'p');
  const eo = ev.target.closest('[data-eo]'); if (eo) return startEdit(eo.dataset.eo, 'o');
  const ed0 = ev.target.closest('[data-ed]'); if (ed0) { const e = ent(ed0.dataset.ed); if (!e || gotOf(e) > 0 || e.dreq) return; S.hist = null; S.edit = { key: e._k, f: 'd', v: '', err: '' }; return render(); }
  const eh = ev.target.closest('[data-eh]'); if (eh) { const k = eh.dataset.eh; if (S.hist && S.hist.key === k) { S.hist = null; return render(); } S.edit = null; S.hist = { key: k, items: null }; render();
    fetch('/api/public/coll/' + encodeURIComponent(tok) + '/hist?key=' + encodeURIComponent(k), { cache: 'no-store' }).then(r => r.json()).then(items => { if (S.hist && S.hist.key === k) { S.hist.items = Array.isArray(items) ? items : []; render(); } }).catch(() => { if (S.hist) { S.hist.items = []; render(); } }); }
});
document.addEventListener('keydown', (ev) => { if (ev.target.id !== 'cp-in') return; if (ev.key === 'Enter') { ev.preventDefault(); commitEdit(); } else if (ev.key === 'Escape') { S.edit = null; render(); } });
// שעה בפורמט 24 שעות: ״0930״ → ״09:30״ בזמן ההקלדה
document.addEventListener('input', (ev) => { if (ev.target.id === 'cp-xa') { S.xd.a = ev.target.value; return; } if (ev.target.id === 'cp-xn') { S.xd.n = ev.target.value; return; } });
document.addEventListener('input', (ev) => { if (ev.target.id === 'cp-in' && S.edit && S.edit.f === 'o') { const c = $('#cp-calc'); if (c) c.textContent = overTxt(ent(S.edit.key) || {}, ev.target.value); return; } if (ev.target.id === 'cp-in' && S.edit && S.edit.f === 'p') { const c = $('#cp-calc'); if (c) c.textContent = calcTxt(ent(S.edit.key) || {}, ev.target.value); return; } if (ev.target.id !== 'cp-in' || !S.edit || S.edit.f !== 't') return; const d = ev.target.value.replace(/\D/g, '').slice(0, 4); ev.target.value = d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; });
window.addEventListener('online', flush);
setInterval(() => { if (S.q.length) flush(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !S.edit && !S.q.length) load(true); });
setInterval(() => { if (!document.hidden && !S.edit && !S.hist && !S.q.length && !S.busy && !(S.xf && (S.xd.a || S.xd.n))) load(true); }, 30000); // אישור / דחייה של בקשה במשרד מתעדכנים גם בדף הגובה
// עריכה של המשרד (או אישור / דחייה) מופיעה מיד בדף שכבר פתוח: ערוץ עדכונים לרשימה של הגובה הזה בלבד
let es = null, liveT = null;
function live() {
  if (es || !tok || document.hidden) return;
  try {
    es = new EventSource('/api/public/coll/' + encodeURIComponent(tok) + '/events');
    es.onmessage = () => { clearTimeout(liveT); liveT = setTimeout(() => { if (!S.edit && !S.q.length && !S.busy) load(true); else S.pendingLoad = true; }, 150); };
    es.onerror = () => { if (es && es.readyState === 2) { es = null; setTimeout(live, 3000); } };
  } catch { es = null; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { try { es && es.close(); } catch { /* */ } es = null; } else live(); });
setInterval(() => { if (S.pendingLoad && !S.edit && !S.q.length && !S.busy) { S.pendingLoad = false; load(true); } }, 1000);
// מעבר יום בחצות (שעון ישראל): הדף הפתוח טוען את היום החדש לבד (גם השרת מודיע על כך בערוץ העדכונים)
function msToMidnightIL() { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); const sec = (+p.hour % 24) * 3600 + (+p.minute) * 60 + (+p.second); return (86400 - sec) * 1000 + 1500; }
function atMidnight() { setTimeout(() => { if (S.perm) load(true); atMidnight(); }, Math.min(msToMidnightIL(), 6 * 3600e3)); }
atMidnight();
load().then(live);

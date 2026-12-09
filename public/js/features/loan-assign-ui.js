// בקשות להלוואה — העברה לחשבון ולעובד/גובה (חלונות קטנים מעל המסך, בלי לעבור דף ובלי לאבד את מקום הגלילה).
// ״שנה לשונית״ ← חלון ״בחירת חשבון להעברת הבקשה״: החשבונות האמיתיים מהשרת, סינון לפי סוג, חיפוש לפי שם ותאריך, לחיצה אחת מעבירה.
// ״העבר לעובד/גובה״ ← רשימת העובדים והגובים הקיימת (אותה רשימה של ״גובים״), חיפוש, תאריך עבודה, והוספת עובד חדש.
// הצלחה מוצגת רק אחרי תשובת השרת (השמירה במסד). השרת בודק הרשאות, מונע כפילות (opId) ורושם היסטוריה.
import { get, save, uid } from '../api.js';
import { $, $$, esc, fmt, money, dmy, todayISO, toast, openSheet } from '../ui.js';

export const DST = { wait: 'ממתינה למסירה', asg: 'הועברה לעובד', done: 'נמסרה ללקוח', part: 'מסירה חלקית', cancel: 'בוטלה', ret: 'הוחזרה למנהל' };
export function dstOf(q) {
  if (!q) return 'wait';
  if (q.given) return (+q.given.left || 0) > 0.005 ? 'part' : 'done';
  if (q.dst === 'cancel' || q.dst === 'ret') return q.dst;
  return q.asg && q.asg.c ? 'asg' : 'wait';
}
export const stPill = (q) => { const s = dstOf(q); return `<span class="pill lra-st lra-${s}">${DST[s]}</span>`; };
const ROLE = { worker: 'עובד', coll: 'גובה', both: 'עובד וגובה' };
const KINDS0 = { morning: 'חשבון בוקר', split: 'פיצול', collectors: 'חשבון גובים', work: 'איסוף יום', pmonth: 'חשבון חודשי עם שותף' };
const NEW_OK = ['split', 'work', 'collectors']; // אפשר לפתוח מהחלון (חשבון בוקר / חודשי — רק מהמסך שלהם)
export const wday = (iso) => { try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' }); } catch { return ''; } };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = (t) => t ? new Date(t).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
export const dtIL = (t) => t ? new Date(t).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + hhmm(t) : '';
const norm = (s) => String(s || '').replace(/[֑-ׇ"'׳״\-_.]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const errTxt = (e) => e && e.network ? 'אין תשובה מהשרת (בעיית קליטה). לחץ שוב — הפעולה לא תירשם פעמיים.' : (e && e.status === 409 && !e.dup ? (e.message || 'הנתונים השתנו') + ' ' : (e && e.message) || 'שגיאה');

const CSS = `
.lra-st{font-weight:700}.lra-wait{background:#fff3d6;color:#7a5200}.lra-asg{background:#dfeafe;color:#1d4ea8}.lra-done{background:var(--ok-bg);color:var(--ok-fg)}
.lra-part{background:#ffe7cc;color:#8a4300}.lra-cancel{background:var(--err-bg);color:var(--err-fg)}.lra-ret{background:#ebedf0;color:#4a5160}
.lra-box{grid-column:1/-1;display:flex;flex-direction:column;gap:6px;background:var(--field);border:1px solid var(--line);border-radius:10px;padding:8px 10px;font-size:13.5px}
.lra-box .ln{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center}
.lra-box .acts{display:flex;flex-wrap:wrap;gap:6px}
.lra-box details>summary{cursor:pointer;font-weight:600;color:var(--accent-ink);padding:4px 0;min-height:32px;display:flex;align-items:center}
.lra-parts{display:flex;flex-direction:column;gap:4px}.lra-parts>div{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;border-top:1px dashed var(--line);padding-top:4px}
.lra-top{display:flex;flex-direction:column;gap:8px;position:sticky;top:30px;background:var(--surface);z-index:1;padding-bottom:6px}
.lra-sub{font-size:13.5px;color:var(--muted)}
.lra-chips{display:flex;gap:6px;overflow-x:auto;-webkit-overflow-scrolling:touch;padding-bottom:2px}
.lra-chips button{flex:0 0 auto;border:1px solid var(--line);background:var(--surface);border-radius:999px;padding:6px 12px;font:inherit;font-size:13.5px;min-height:34px;color:inherit}
.lra-chips button.on{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700}
.lra-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.lra-row .in{flex:1 1 140px;min-width:0}
.lra-list{display:flex;flex-direction:column;gap:6px;margin-top:6px}
.lra-it{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;text-align:start;width:100%;border:1px solid var(--line);background:var(--surface);border-radius:10px;padding:10px 12px;font:inherit;color:inherit;cursor:pointer;min-height:48px}
.lra-it:hover:not(:disabled){border-color:var(--accent)}.lra-it:disabled{opacity:.6;cursor:default}
.lra-it.cur{border-color:var(--ok-fg);box-shadow:inset -4px 0 0 var(--ok-fg)}.lra-it.off{background:var(--field)}
.lra-it .t{font-weight:700;overflow-wrap:anywhere}.lra-it .v{font-weight:700;white-space:nowrap}.lra-it .m{grid-column:1/-1;font-size:12.5px;color:var(--muted);display:flex;flex-wrap:wrap;gap:2px 10px}
.lra-new{border:1px dashed var(--line);border-radius:10px;padding:10px;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}.lra-new label{flex:1 1 140px;display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--muted)}
.lra-form{display:grid;grid-template-columns:1fr 1fr;gap:8px}.lra-form label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--muted)}.lra-form .full{grid-column:1/-1}
@media (max-width:520px){.lra-form{grid-template-columns:1fr}}
.lra-hist{display:flex;flex-direction:column;gap:6px}.lra-hist>div{border:1px solid var(--line);border-radius:8px;padding:8px 10px;font-size:13.5px}
#lra-toast{position:fixed;inset-inline:12px;bottom:calc(var(--tabbar-h,0px) + 14px + env(safe-area-inset-bottom,0px));z-index:60;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;background:#163a2c;color:#fff;border-radius:12px;padding:12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.3);max-width:720px;margin-inline:auto}
#lra-toast .btn{background:#fff;color:#163a2c;border-color:#fff}#lra-toast .btn.ghost{background:transparent;color:#fff}
`;
let cssDone = false;
export function lraCss() { if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); }

// הודעת הצלחה עם פעולות (״עבור לחשבון״ / ״בטל העברה אחרונה״) — נעלמת אחרי כמה שניות
export function actToast(msg, acts = [], ms = 9000) {
  lraCss();
  let el = document.getElementById('lra-toast'); if (el) el.remove();
  el = document.createElement('div'); el.id = 'lra-toast'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${esc(msg)}</span><span class="lra-row">${acts.map((a, i) => a.href ? `<a class="btn sm" href="${esc(a.href)}">${esc(a.label)}</a>` : `<button class="btn sm ghost" type="button" data-i="${i}">${esc(a.label)}</button>`).join('')}<button class="btn sm ghost" type="button" data-x aria-label="סגירה">✕</button></span>`;
  document.body.appendChild(el);
  const kill = () => { el.remove(); clearTimeout(tm); };
  const tm = setTimeout(kill, ms);
  el.onclick = (e) => { if (e.target.closest('[data-x]') || e.target.closest('a')) return kill(); const b = e.target.closest('[data-i]'); if (b) { kill(); acts[+b.dataset.i].fn(); } };
}

// ---- פרטי ההעברה בכרטיס הבקשה ----
export function asgHTML(r, { tabName, can, mgr }) {
  const X = r.xfer, A = r.asg, G = r.given, st = dstOf(r);
  if (!X && !A && !G && st === 'wait') return '';
  const lines = [];
  lines.push(`<div class="ln">${X ? `<span class="pill acc">הועברה ל${esc(tabName(X.kind || 'split'))}</span>` : ''}${stPill(r)}${X ? `<span>תאריך עבודה: <b class="num">${esc(dmy(X.date))}</b> <span class="small muted">(${esc(wday(X.date))})</span></span>` : '<span class="small muted">לא הועברה לחשבון</span>'}</div>`);
  lines.push(`<div class="ln"><span>עובד/גובה שמוסר: ${A ? `<b>${esc(A.c)}</b>` : '<span class="muted">עוד לא נבחר</span>'}</span>${X ? `<span class="small muted">הועבר ע״י ${esc(X.by || '')}${X.at ? ' · ' + esc(dtIL(X.at)) : ''}</span>` : ''}${A && A.at && (!X || dtIL(A.at) !== dtIL(X.at) || A.by !== X.by) ? `<span class="small muted">שויך לעובד ע״י ${esc(A.by || '')} · ${esc(dtIL(A.at))}</span>` : ''}</div>`);
  if (G) {
    const P = G.parts || [{ a: G.a, c: G.c, at: G.at, by: G.by, src: 'worker' }];
    lines.push(`<div class="lra-parts">${P.map((p, i) => `<div><span>${P.length > 1 ? `מסירה ${i + 1}: ` : 'נמסר: '}<b>${money(p.a)}</b> ע״י <b>${esc(p.c)}</b>${p.src === 'mgr' ? ' <span class="pill">מכספי המנהל — לא מנוכה מהעובד</span>' : ''}</span><span class="small muted">אישר ${esc(p.by || '')} · ${esc(dtIL(p.at))}${p.note ? ' · ' + esc(p.note) : ''}${p.fix && p.fix.length ? ' · תוקן ע״י ' + esc(p.fix[p.fix.length - 1].by) + ' (' + esc(p.fix[p.fix.length - 1].reason) + ')' : ''}</span>${mgr ? `<button class="btn sm ghost" type="button" data-rq-fix="${esc(r.id)}" data-i="${i}">תיקון מסירה</button>` : ''}</div>`).join('')}
      ${(+G.left || 0) > 0.005 ? `<div><span>נשאר למסור: <b>${money(G.left)}</b></span></div>` : ''}</div>`);
  }
  if (can) {
    const more = [];
    if (mgr) more.push(`<button class="btn sm ghost" type="button" data-rq-hist="${esc(r.id)}">היסטוריית העברות</button>`);
    if (mgr && A && !G) more.push(`<button class="btn sm ghost" type="button" data-rq-unasg="${esc(r.id)}">בטל שיוך לעובד</button>`);
    if (mgr && X && !G) more.push(`<button class="btn sm ghost" type="button" data-rq-unx="${esc(r.id)}">בטל העברה</button>`);
    if (mgr && !G && st !== 'cancel') more.push(`<button class="btn sm ghost" type="button" data-rq-st="cancel" data-id="${esc(r.id)}">סמן: בוטלה</button>`);
    if (mgr && !G && st !== 'ret') more.push(`<button class="btn sm ghost" type="button" data-rq-st="ret" data-id="${esc(r.id)}">סמן: הוחזרה למנהל</button>`);
    if (mgr && !G && (st === 'cancel' || st === 'ret')) more.push(`<button class="btn sm ghost" type="button" data-rq-st="wait" data-id="${esc(r.id)}">החזר ל״ממתינה למסירה״</button>`);
    const acc = X && (X.accId || X.splitId);
    lines.push(`<div class="acts">${acc ? `<a class="btn sm ghost" href="#/acc/${esc(acc)}">עבור לחשבון</a>` : ''}${A && st !== 'done' ? `<button class="btn sm ghost" type="button" data-rq-asg="${esc(r.id)}">החלף עובד</button>` : ''}</div>`);
    if (more.length) lines.push(`<details><summary>פעולות נוספות</summary><div class="acts">${more.join('')}</div></details>`);
  }
  return `<div class="lra-box rq-dest" data-lra="${esc(r.id)}">${lines.join('')}</div>`;
}

// ---- חלון ״בחירת חשבון להעברת הבקשה״ ----
export async function openAccPicker(r, { tabName, onDone }) {
  lraCss();
  const curAcc = r.xfer ? (r.xfer.accId || r.xfer.splitId) : '';
  const P = { kind: 'all', q: '', date: '', accs: null, kinds: null, busy: '', err: '', lim: 60, nk: 'work', nd: (r.xfer && r.xfer.date) || todayISO(), sig: '', op: uid(), loadErr: '' };
  const sh = openSheet(`<div class="hd"><h2 style="margin:0;font-size:18px">בחירת חשבון להעברת הבקשה</h2><button class="btn plain" type="button" data-close aria-label="סגירה">✕ סגירה</button></div>
    <div class="lra-top"><div class="lra-sub">בקשה: <b>${esc(r.name)}</b> · ${money(+r.amount || 0)}${r.xfer ? ` · עכשיו ב<b>${esc(tabName(r.xfer.kind || 'split'))}</b> ${esc(dmy(r.xfer.date))}` : ''}${r.asg ? ` · עובד: <b>${esc(r.asg.c)}</b> (נשמר)` : ''}</div>
      <div class="lra-chips" id="lra-k" role="tablist" aria-label="סוג חשבון"></div>
      <div class="lra-row"><input class="in" id="lra-q" type="search" placeholder="חיפוש לפי שם חשבון או תאריך (למשל 09.12)…" autocomplete="off" aria-label="חיפוש חשבון"><input class="in" id="lra-d" type="date" aria-label="תאריך" style="flex:0 1 160px"></div>
      <div class="lra-row"><button class="btn sm ghost" type="button" data-d="0">היום</button><button class="btn sm ghost" type="button" data-d="-1">אתמול</button><button class="btn sm ghost" type="button" data-d="">כל התאריכים</button><button class="btn sm" type="button" id="lra-newb" style="margin-inline-start:auto">＋ חשבון חדש</button></div>
      <div id="lra-newf" hidden></div><div id="lra-err"></div></div>
    <div class="lra-list" id="lra-l"><div class="empty small">טוען חשבונות…</div></div>`);
  const el = sh.el, L = $('#lra-l', el);
  const kindName = (k) => (P.kinds && P.kinds[k]) || tabName(k) || KINDS0[k] || k;
  const chips = () => { const ks = Object.keys(P.kinds || KINDS0); $('#lra-k', el).innerHTML = ['all', ...ks].map(k => `<button type="button" role="tab" aria-selected="${P.kind === k}" class="${P.kind === k ? 'on' : ''}" data-k="${esc(k)}">${k === 'all' ? 'הכל' : esc(kindName(k))}</button>`).join(''); };
  const errBox = () => { $('#lra-err', el).innerHTML = P.err ? `<div class="note err" role="alert">${esc(P.err)}</div>` : ''; };
  const list = () => {
    if (P.loadErr) { L.innerHTML = `<div class="note err">${esc(P.loadErr)}</div>`; return; }
    if (!P.accs) return;
    const nq = norm(P.q), rows = P.accs.filter(a => (P.kind === 'all' || a.kind === P.kind) && (!P.date || a.date === P.date) &&
      (!nq || norm(a.title).includes(nq) || norm(kindName(a.kind)).includes(nq) || norm(dmy(a.date)).includes(nq) || norm(wday(a.date)).includes(nq)))
      .sort((x, y) => String(y.date).localeCompare(String(x.date)) || ((y.updatedAt || y.createdAt || 0) - (x.updatedAt || x.createdAt || 0)));
    if (!rows.length) { L.innerHTML = `<div class="empty"><b>לא נמצאו חשבונות</b><br>${P.date ? 'אין חשבון ' + (P.kind === 'all' ? '' : esc(kindName(P.kind)) + ' ') + 'לתאריך ' + esc(dmy(P.date)) + '. אפשר לפתוח חשבון חדש (״＋ חשבון חדש״).' : 'נסה חיפוש אחר.'}</div>`; return; }
    L.innerHTML = rows.slice(0, P.lim).map(a => { const cur = a.id === curAcc, h = a.headline, busy = P.busy === a.id, T = a.times || {};
      return `<button type="button" class="lra-it${cur ? ' cur' : ''}" data-acc="${esc(a.id)}"${P.busy ? ' disabled' : ''}><span class="t">${esc(a.title || kindName(a.kind))} <span class="pill ${a.kind === 'morning' ? 'acc' : a.kind === 'work' ? 'ok' : a.kind === 'collectors' ? 'warn' : ''}">${esc(kindName(a.kind))}</span>${cur ? ' <span class="pill ok">החשבון הנוכחי</span>' : ''}</span><span class="v">${busy ? 'מעביר…' : h && h.value != null ? fmt(h.value) + ' ₪' : ''}</span>
        <span class="m"><span>${esc(wday(a.date))} ${esc(dmy(a.date))}</span><span>${(+a.rows || 0)} שורות</span>${h && h.label ? `<span>${esc(h.label)}</span>` : ''}<span>עדכון אחרון: ${T.changedAt || a.updatedAt ? esc(dtIL(T.changedAt || a.updatedAt)) : 'לא תועד'}${T.changedBy || a.updatedBy ? ' · ' + esc(T.changedBy || a.updatedBy) : ''}</span><span>${cur ? 'הבקשה כאן עכשיו' : 'פעיל'}</span></span></button>`; }).join('') +
      (rows.length > P.lim ? `<button class="btn ghost" type="button" id="lra-more">הצג עוד (${rows.length - P.lim})</button>` : '');
  };
  const newForm = () => { const f = $('#lra-newf', el); f.innerHTML = `<div class="lra-new"><label>סוג החשבון<select class="in" id="lra-nk">${NEW_OK.map(k => `<option value="${k}"${P.nk === k ? ' selected' : ''}>${esc(kindName(k))}</option>`).join('')}</select></label><label>תאריך<input class="in" type="date" id="lra-nd" value="${esc(P.nd)}"></label><button class="btn" type="button" id="lra-ngo"${P.busy ? ' disabled' : ''}>${P.busy === 'new' ? 'פותח ומעביר…' : 'פתח חשבון והעבר אליו'}</button><span class="small muted" style="flex-basis:100%">חשבון בוקר וחשבון חודשי נפתחים מהמסך שלהם.</span></div>`; };
  const go = async (body, label) => {
    if (P.busy) return; // מניעת לחיצה כפולה
    const sig = JSON.stringify(body); if (P.sig !== sig) { P.sig = sig; P.op = uid(); }
    P.busy = body.accId || 'new'; P.err = ''; errBox(); list(); if (!$('#lra-newf', el).hidden) newForm();
    try {
      const out = await save('POST', '/api/loan-req/xfer', { id: r.id, ...body, opId: P.op }, { label: 'העברת בקשה', queue: false });
      sh.close(); onDone(out, label);
    } catch (e) { P.busy = ''; P.err = 'ההעברה לא נשמרה: ' + errTxt(e); errBox(); list(); if (!$('#lra-newf', el).hidden) newForm(); }
  };
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]'); if (k) { P.kind = k.dataset.k; P.lim = 60; chips(); list(); return; }
    const d = e.target.closest('[data-d]'); if (d) { P.date = d.dataset.d === '' ? '' : addDays(todayISO(), +d.dataset.d); $('#lra-d', el).value = P.date; list(); return; }
    if (e.target.closest('#lra-more')) { P.lim += 60; list(); return; }
    if (e.target.closest('#lra-newb')) { const f = $('#lra-newf', el); f.hidden = !f.hidden; if (!f.hidden) { if (P.kind !== 'all' && NEW_OK.includes(P.kind)) P.nk = P.kind; if (P.date) P.nd = P.date; newForm(); } return; }
    if (e.target.closest('#lra-ngo')) {
      P.nk = $('#lra-nk', el).value; P.nd = $('#lra-nd', el).value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(P.nd)) { P.err = 'בחר תאריך לחשבון החדש.'; return errBox(); }
      const ex = (P.accs || []).filter(a => a.kind === P.nk && a.date === P.nd);
      if (ex.length && !confirm('כבר יש ' + kindName(P.nk) + ' לתאריך ' + dmy(P.nd) + '. לפתוח עוד חשבון ולהעביר אליו?\n(כדי להעביר לחשבון הקיים — לחץ עליו ברשימה)')) return;
      return go({ kind: P.nk, date: P.nd, newAcc: 1 }, kindName(P.nk) + ' (חדש)');
    }
    const a = e.target.closest('[data-acc]'); if (a) { const A = (P.accs || []).find(x => x.id === a.dataset.acc); if (!A) return; if (A.id === curAcc) { P.err = 'הבקשה כבר נמצאת בחשבון הזה.'; return errBox(); } go({ kind: A.kind, date: A.date, accId: A.id }, A.title || kindName(A.kind)); }
  });
  $('#lra-q', el).addEventListener('input', (e) => { P.q = e.target.value; P.lim = 60; list(); });
  $('#lra-d', el).addEventListener('change', (e) => { P.date = e.target.value; list(); });
  chips();
  try { const [t, a] = await Promise.all([get('/api/loan-req/targets'), get('/api/accounts')]); P.kinds = Object.fromEntries(t.map(x => [x.kind, x.name])); P.accs = a; }
  catch (e) { P.loadErr = 'לא הצלחתי לטעון את החשבונות: ' + errTxt(e); }
  if (!el.isConnected) return;
  chips(); list(); $('#lra-q', el).focus({ preventScroll: true });
}

// ---- חלון ״העברה לעובד/גובה״ ----
export async function openWorkerPicker(r, { tabName, onDone }) {
  lraCss();
  const W = { date: (r.xfer && r.xfer.date) || todayISO(), q: '', data: null, busy: '', err: '', add: false, f: { name: '', phone: '', role: 'coll', nick: '', email: '', note: '', active: true }, dup: null, sig: '', op: uid(), fop: uid() };
  const sh = openSheet(`<div class="hd"><h2 style="margin:0;font-size:18px">העברה לעובד/גובה</h2><button class="btn plain" type="button" data-close aria-label="סגירה">✕ סגירה</button></div>
    <div class="lra-top"><div class="lra-sub">בקשה: <b>${esc(r.name)}</b> · ${money(+r.amount || 0)}${r.asg ? ` · עובד נוכחי: <b>${esc(r.asg.c)}</b>` : ''}</div>
      <div class="lra-row"><label class="small" style="display:flex;gap:6px;align-items:center;flex:1 1 200px">תאריך העבודה<input class="in" type="date" id="lrw-d" value="${esc(W.date)}"></label><button class="btn sm ghost" type="button" data-d="0">היום</button><button class="btn sm ghost" type="button" data-d="-1">אתמול</button></div>
      <div id="lrw-dest" class="small"></div>
      <div class="lra-row"><input class="in" id="lrw-q" type="search" placeholder="חיפוש עובד או גובה (שם, כינוי, טלפון)…" autocomplete="off" aria-label="חיפוש עובד"><button class="btn sm" type="button" id="lrw-addb">＋ הוספת עובד/גובה חדש</button></div>
      <div id="lrw-err"></div></div>
    <div id="lrw-f"></div><div class="lra-list" id="lrw-l"><div class="empty small">טוען עובדים…</div></div>`);
  const el = sh.el, L = $('#lrw-l', el);
  const dest = () => { const X = r.xfer; $('#lrw-dest', el).innerHTML = X && X.date === W.date ? `העובד ישויך בתוך החשבון שכבר נבחר: <b>${esc(tabName(X.kind || 'split'))}</b> ${esc(dmy(X.date))}` : `הבקשה תועבר ל<b>איסוף יום</b> של ${esc(wday(W.date))} ${esc(dmy(W.date))}${X ? ` (עכשיו ב${esc(tabName(X.kind || 'split'))} ${esc(dmy(X.date))})` : ''}`; };
  const errBox = () => { $('#lrw-err', el).innerHTML = W.err ? `<div class="note err" role="alert">${esc(W.err)}${W.dup && W.dup.name ? ` <button class="btn sm" type="button" data-pick="${esc(W.dup.name)}">העבר ל${esc(W.dup.name)}</button>` : ''}</div>` : ''; };
  const list = () => {
    if (!W.data) return;
    const nq = norm(W.q), cur = r.asg ? norm(r.asg.c) : '';
    const rows = W.data.list.filter(w => !nq || norm(w.name).includes(nq) || norm(w.nick).includes(nq) || String(w.phone || '').replace(/\D/g, '').includes(W.q.replace(/\D/g, '') || '~'))
      .sort((a, b) => (b.active - a.active) || (b.rows - a.rows) || a.name.localeCompare(b.name, 'he'));
    if (!rows.length) { L.innerHTML = `<div class="empty"><b>לא נמצא עובד בשם הזה</b><br>אפשר להוסיף אותו (״＋ הוספת עובד/גובה חדש״).</div>`; return; }
    L.innerHTML = rows.map(w => { const isCur = norm(w.name) === cur && r.xfer && r.xfer.date === W.date;
      return `<button type="button" class="lra-it${isCur ? ' cur' : ''}${w.active ? '' : ' off'}" data-w="${esc(w.name)}"${W.busy || !w.active ? ' disabled' : ''}><span class="t">${esc(w.name)}${w.nick ? ` <span class="small muted">(${esc(w.nick)})</span>` : ''} ${w.role ? `<span class="pill">${esc(ROLE[w.role] || w.role)}</span>` : ''}${isCur ? ' <span class="pill ok">העובד הנוכחי</span>' : ''}</span><span class="v">${W.busy === w.name ? 'מעביר…' : w.active ? '<span class="pill ok">פעיל</span>' : '<span class="pill">לא פעיל</span>'}</span>
        <span class="m">${w.phone ? `<span class="num">${esc(w.phone)}</span>` : '<span>אין טלפון</span>'}<span>${w.rows ? `${w.rows} שורות באיסוף של ${esc(dmy(W.data.date))}` : `אין שורות ב-${esc(dmy(W.data.date))}`}</span>${w.open ? `<span>${w.open} הלוואות למסירה</span>` : ''}${w.closed ? '<span class="neg">היום נסגר ב״החשבון בינינו״</span>' : ''}${w.active ? '' : '<span>להחזרה לפעילות — ״גובים״</span>'}</span></button>`; }).join('');
  };
  const form = () => {
    const F = W.f, b = W.busy === 'form';
    $('#lrw-f', el).innerHTML = W.add ? `<div class="card" style="margin:8px 0"><h3 style="margin:0 0 8px">עובד/גובה חדש</h3><div class="lra-form">
      <label class="full"><span>שם מלא <span class="neg">*</span></span><input class="in" id="lrf-name" value="${esc(F.name)}" autocomplete="off" maxlength="40"></label>
      <label>טלפון<input class="in num" id="lrf-phone" value="${esc(F.phone)}" inputmode="tel" autocomplete="off" placeholder="050-1234567"></label>
      <label>תפקיד<select class="in" id="lrf-role">${Object.entries(ROLE).map(([k, v]) => `<option value="${k}"${F.role === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>כינוי לתצוגה<input class="in" id="lrf-nick" value="${esc(F.nick)}" maxlength="40"></label>
      <label>מייל (לא חובה)<input class="in" id="lrf-email" value="${esc(F.email)}" type="email" inputmode="email" autocomplete="off"></label>
      <label class="full">הערות<input class="in" id="lrf-note" value="${esc(F.note)}" maxlength="300"></label>
      <label class="full" style="flex-direction:row;align-items:center;gap:8px;color:inherit"><input type="checkbox" id="lrf-act"${F.active ? ' checked' : ''}> פעיל</label>
      <div class="full small muted">נשמר ברשימת העובדים והגובים הקיימת. לא נוצרת הרשאת כניסה לתוכנה.</div>
      <div class="full lra-row"><button class="btn" type="button" id="lrf-go"${b ? ' disabled' : ''}>${b && W.fgo ? 'שומר ומעביר…' : 'שמור והעבר אליו את הבקשה'}</button><button class="btn ghost" type="button" id="lrf-save"${b ? ' disabled' : ''}>${b && !W.fgo ? 'שומר…' : 'שמור עובד'}</button><button class="btn plain" type="button" id="lrf-no"${b ? ' disabled' : ''}>ביטול</button></div></div></div>` : '';
  };
  const readF = () => { const v = (id) => ($('#' + id, el) || {}).value || ''; W.f = { name: v('lrf-name').trim(), phone: v('lrf-phone').trim(), role: v('lrf-role') || 'coll', nick: v('lrf-nick').trim(), email: v('lrf-email').trim(), note: v('lrf-note').trim(), active: !!($('#lrf-act', el) || {}).checked }; };
  const load = async () => { try { W.data = await get('/api/loan-req/workers?date=' + encodeURIComponent(W.date)); } catch (e) { L.innerHTML = `<div class="note err">לא הצלחתי לטעון את העובדים: ${esc(errTxt(e))}</div>`; return; } if (el.isConnected) list(); };
  const assign = async (c) => {
    if (W.busy) return;
    const sig = c + '|' + W.date; if (W.sig !== sig) { W.sig = sig; W.op = uid(); }
    W.busy = c; W.err = ''; W.dup = null; errBox(); list();
    const prev = { xfer: r.xfer || null, asg: r.asg || null };
    try {
      const out = await save('POST', '/api/loan-req/assign', { id: r.id, c, date: W.date, opId: W.op }, { label: 'העברה לעובד', queue: false });
      sh.close(); onDone(out, prev);
    } catch (e) { W.busy = ''; W.err = 'ההעברה לא נשמרה: ' + errTxt(e); errBox(); list(); }
  };
  const addW = async (andGo) => {
    if (W.busy) return; readF();
    if (!W.f.name) { W.err = 'כתוב שם מלא.'; errBox(); const i = $('#lrf-name', el); if (i) i.focus(); return; }
    const sig = JSON.stringify(W.f); if (W.fsig !== sig) { W.fsig = sig; W.fop = uid(); }
    W.busy = 'form'; W.fgo = andGo; W.err = ''; W.dup = null; errBox(); form();
    try {
      const out = await save('POST', '/api/collectors/worker', { ...W.f, opId: W.fop }, { label: 'הוספת עובד', queue: false });
      W.busy = ''; W.add = false; form(); toast('העובד ״' + out.name + '״ נשמר ברשימה');
      if (andGo) { if (!out.active) { W.err = out.name + ' נשמר כלא פעיל — אי אפשר להעביר אליו בקשה.'; errBox(); await load(); return; } return assign(out.name); }
      await load();
    } catch (e) { W.busy = ''; W.dup = e.dup || null; W.err = errTxt(e); errBox(); form(); }
  };
  el.addEventListener('click', (e) => {
    const d = e.target.closest('[data-d]'); if (d) { W.date = addDays(todayISO(), +d.dataset.d); $('#lrw-d', el).value = W.date; dest(); load(); return; }
    if (e.target.closest('#lrw-addb')) { W.add = !W.add; if (W.add && W.q && !/\d{3}/.test(W.q)) W.f.name = W.q.trim(); form(); const i = $('#lrf-name', el); if (i) i.focus(); return; }
    if (e.target.closest('#lrf-no')) { W.add = false; W.err = ''; errBox(); form(); return; }
    if (e.target.closest('#lrf-save')) return addW(false);
    if (e.target.closest('#lrf-go')) return addW(true);
    const p = e.target.closest('[data-pick]'); if (p) { W.add = false; form(); return assign(p.dataset.pick); }
    const w = e.target.closest('[data-w]'); if (w) assign(w.dataset.w);
  });
  $('#lrw-d', el).addEventListener('change', (e) => { if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) { W.date = e.target.value; dest(); load(); } });
  $('#lrw-q', el).addEventListener('input', (e) => { W.q = e.target.value; list(); });
  dest(); await load();
}

// ---- היסטוריית ההעברות (מנהל) ----
const ACT = { xfer: 'העברה לחשבון', move: 'שינוי לשונית / חשבון', undo: 'ביטול העברה אחרונה', unxfer: 'ביטול העברה', asg: 'העברה לעובד', reasg: 'החלפת עובד', unasg: 'ביטול שיוך לעובד', give: 'אישור מסירה', part: 'מסירה חלקית', fix: 'תיקון מסירה', st: 'שינוי סטטוס' };
export async function openHist(r, { tabName }) {
  lraCss();
  const sh = openSheet(`<div class="hd"><h2 style="margin:0;font-size:18px">היסטוריית העברות — ${esc(r.name)}</h2><button class="btn plain" type="button" data-close aria-label="סגירה">✕ סגירה</button></div><div class="lra-hist" id="lrh"><div class="empty small">טוען…</div></div>`);
  const pos = (p) => p ? [p.kind ? esc(tabName(p.kind)) : '', p.date ? esc(dmy(p.date)) : '', p.c ? 'עובד: ' + esc(p.c) : ''].filter(Boolean).join(' · ') || '—' : '—';
  try {
    const H = await get('/api/loan-req/hist?id=' + encodeURIComponent(r.id));
    $('#lrh', sh.el).innerHTML = H.list.length ? H.list.map(h => `<div><b>${esc(ACT[h.act] || h.act)}</b>${h.act === 'st' ? ': ' + esc(DST[h.st === 'wait' ? 'wait' : h.st] || h.st) : ''} <span class="small muted">· ${esc(dtIL(h.at))} · ${esc(h.by || '')}</span>
      <div class="small">מ: ${pos(h.from)} ← ל: ${pos(h.to)}</div><div class="small muted">סכום ההלוואה: ${fmt(h.loanA || 0)} ₪${h.a != null ? ' · סכום המסירה: ' + fmt(h.a) + ' ₪' : ''}${h.was != null ? ' (היה ' + fmt(h.was) + ' ₪)' : ''}${h.src === 'mgr' ? ' · מכספי המנהל' : ''}${h.left ? ' · נשאר ' + fmt(h.left) + ' ₪' : ''}${h.note ? ' · ' + esc(h.note) : ''}</div></div>`).join('')
      : '<div class="empty">אין עדיין פעולות מתועדות לבקשה הזו (פעולות מלפני העדכון מופיעות ביומן הפעולות).</div>';
  } catch (e) { $('#lrh', sh.el).innerHTML = `<div class="note err">${esc(errTxt(e))}</div>`; }
}

// ---- תיקון מסירה שאושרה (מנהל, עם סיבה) ----
export async function openFix(r, i, { onDone }) {
  lraCss();
  const G = r.given, P = (G.parts || [{ a: G.a, c: G.c }])[i]; if (!P) return;
  const S = { busy: false, op: uid(), sig: '' };
  const sh = openSheet(`<div class="hd"><h2 style="margin:0;font-size:18px">תיקון מסירה — ${esc(r.name)}</h2><button class="btn plain" type="button" data-close aria-label="סגירה">✕ סגירה</button></div>
    <div class="note warn">תיקון של מסירה שכבר אושרה. ההוצאה ״מתן הלוואה״ מתעדכנת במקום (לא נמחקת ולא נוספת שנייה). ההלוואה עצמה — הקרן, הלוח והתנאים — לא משתנה. הפעולה נרשמת בהיסטוריה.</div>
    <div class="lra-form"><label>סכום שנמסר בפועל<input class="in num" id="lfx-a" inputmode="decimal" value="${esc(String(P.a))}"></label><label>מי מסר<select class="in" id="lfx-c"><option>${esc(P.c)}</option></select></label>
    <label class="full"><span>סיבת התיקון <span class="neg">*</span></span><input class="in" id="lfx-r" maxlength="300"></label><div class="full" id="lfx-err"></div>
    <div class="full lra-row"><button class="btn" type="button" id="lfx-go">שמור תיקון</button><button class="btn plain" type="button" data-close>ביטול</button></div></div>`);
  const el = sh.el;
  get('/api/loan-req/workers?date=' + encodeURIComponent((r.xfer && r.xfer.date) || todayISO())).then(d => { const s = $('#lfx-c', el); if (s) s.innerHTML = d.list.filter(w => w.active || w.name === P.c).map(w => `<option${w.name === P.c ? ' selected' : ''}>${esc(w.name)}</option>`).join(''); }).catch(() => {});
  $('#lfx-go', el).onclick = async () => {
    if (S.busy) return;
    const a = String($('#lfx-a', el).value).replace(/[^\d.]/g, ''), c = $('#lfx-c', el).value, reason = $('#lfx-r', el).value.trim();
    if (!reason) { $('#lfx-err', el).innerHTML = '<div class="note err">כתוב את סיבת התיקון.</div>'; return; }
    const sig = a + '|' + c + '|' + reason; if (S.sig !== sig) { S.sig = sig; S.op = uid(); }
    S.busy = true; $('#lfx-go', el).disabled = true; $('#lfx-go', el).textContent = 'שומר…';
    try { const out = await save('POST', '/api/loan-req/give-fix', { id: r.id, i, a, c, reason, opId: S.op }, { label: 'תיקון מסירה', queue: false }); sh.close(); onDone(out); }
    catch (e) { S.busy = false; $('#lfx-go', el).disabled = false; $('#lfx-go', el).textContent = 'שמור תיקון'; $('#lfx-err', el).innerHTML = `<div class="note err">${esc(errTxt(e))}</div>`; }
  };
}

// דף הגבייה של הגובה (נפתח מה-PDF או מהודעת הוואטסאפ): הרשימה שלו לתאריך, ממוינת לפי שעה.
// סימון ״נאסף״ / ביטול, תיקון סכום ושעה — כל פעולה נשמרת מיד לפי המזהה של הלקוח (לא לפי המקום ברשימה).
// בלי חיבור: הפעולה נשמרת בטלפון (״ממתין לשמירה״) ונשלחת שוב כשהחיבור חוזר, עם אותו מזהה פעולה — לא נרשמת פעמיים.
import { normTime, timeMin, r2, num } from './calc.js';

const tok = decodeURIComponent((location.hash || '').slice(1));
const QK = 'clq:' + tok;
const S = { c: '', date: '', es: [], order: new Map(), q: [], busy: false, edit: null, err: '', state: '' };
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
  const e = ent(op.key); if (!e) return;
  if (op.op === 'mark') { e.s = GOT; delete e.ga; }
  else if (op.op === 'unmark') { e.s = ''; delete e.ga; }
  else if (op.op === 'amount') { e.a = r2(num(op.v)); delete e.ga; }
  else if (op.op === 'time') e.t = normTime(op.v) || '';
}
// מיון: לפי שעת האיסוף מהמוקדמת למאוחרת; בלי שעה — בסוף; אותה שעה — לפי הסדר המקורי
function sorted() {
  return S.es.slice().sort((x, y) => { const a = x.t ? timeMin(x.t) : 1e9, b = y.t ? timeMin(y.t) : 1e9; return a - b || (S.order.get(x._k) - S.order.get(y._k)); });
}
function totals() {
  const exp = r2(S.es.reduce((s, e) => s + num(e.a), 0)), got = r2(S.es.reduce((s, e) => s + (e.s === GOT ? (e.ga != null ? num(e.ga) : num(e.a)) : 0), 0));
  return { exp, got, left: r2(exp - got), n: S.es.length, nGot: S.es.filter(e => e.s === GOT).length };
}
function rowHTML(e) {
  const got = e.s === GOT, ed = S.edit && S.edit.key === e._k ? S.edit : null;
  return `<div class="cp-row${got ? ' got' : ''}" data-k="${esc(e._k)}">
    <button type="button" class="cp-ck" role="checkbox" aria-checked="${got}" data-ck="${esc(e._k)}" aria-label="${got ? 'בטל סימון ״נאסף״ של' : 'סמן ״נאסף״ —'} ${esc(e.n)}"></button>
    <button type="button" class="cp-t${e.t ? '' : ' none'}" data-et="${esc(e._k)}" aria-label="שעה של ${esc(e.n)}">${e.t ? esc(e.t) : 'שעה'}</button>
    <div class="cp-n"><b>${esc(e.n)}${e.pp ? ` <span class="pill acc">חלק ${esc(e.pp)}</span>` : ''}</b>${e.p ? `<a href="tel:${esc(e.p)}">${esc(e.p)}</a>` : ''}${got ? ' <span class="small" style="color:#1e7a3c;font-weight:700">נאסף</span>' : ''}</div>
    <button type="button" class="cp-a" data-ea="${esc(e._k)}" aria-label="סכום של ${esc(e.n)}">${fmt(e.a)} ₪</button>
    ${ed ? `<div class="cp-ed">${ed.f === 'a' ? `<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="סכום חדש">` : `<input class="in num" id="cp-in" inputmode="numeric" placeholder="HH:MM" maxlength="5" value="${esc(ed.v)}" aria-label="שעה חדשה (24 שעות)">`}<button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div>${ed.err ? `<div class="cp-err">${esc(ed.err)}</div>` : ''}` : ''}
  </div>`;
}
function render() {
  const root = $('#cp'); if (!root) return;
  if (S.state === 'err') { root.innerHTML = `<div class="cp-hd"><h1>דף הגבייה</h1></div><div class="note err" style="margin-top:12px">${esc(S.err)}</div>`; return; }
  const T = totals(), list = sorted(), y = window.scrollY;
  root.innerHTML = `<div class="cp-hd"><h1>${esc(S.c)}</h1><div class="d">דף הגבייה · ${esc(dmy(S.date))} · ${T.nGot} מתוך ${T.n} נאספו</div></div>
    <div class="cp-sum"><div><span>סה״כ לגבייה</span><b>${fmt(T.exp)} ₪</b></div><div class="g"><span>נאסף</span><b>${fmt(T.got)} ₪</b></div><div><span>נשאר</span><b>${fmt(T.left)} ₪</b></div></div>
    <div class="cp-list">${list.map(rowHTML).join('') || '<div class="empty">אין לקוחות ברשימה</div>'}</div>
    <p class="cp-sep">לחיצה על התיבה מסמנת ״נאסף״ (לחיצה נוספת מבטלת). לחיצה על השעה או על הסכום — תיקון.</p>`;
  window.scrollTo(0, y);
  if (S.edit) { const i = $('#cp-in'); if (i) { i.focus(); try { i.setSelectionRange(0, i.value.length); } catch { /* */ } } }
}
function push(op) { op.opId = uid(); S.q.push(op); saveQ(); applyLocal(op); render(); flush(); }

let retryT = null;
async function flush() {
  if (S.busy) return; S.busy = true;
  try {
    while (S.q.length) {
      const op = S.q[0]; status('', 'שומר…');
      let r, j = null;
      try { r = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/op', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(op) }); try { j = await r.json(); } catch { /* */ } }
      catch { status('wait', 'ממתין לשמירה — אין חיבור. הפעולה תישמר כשהחיבור יחזור'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      if (r.status >= 500) { status('wait', 'ממתין לשמירה — השרת לא זמין. ננסה שוב'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      S.q.shift(); saveQ();
      if (!r.ok) { status('err', 'לא נשמר: ' + ((j && j.error) || 'שגיאה')); await load(true); return; }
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
  S.state = 'on'; S.c = j.c; S.date = j.date; S.es = j.entries; S.order = new Map(j.entries.map((e, i) => [e._k, i]));
  document.title = 'דף הגבייה · ' + j.c;
  S.q = loadQ(); S.q.forEach(applyLocal); // פעולות שעוד לא נשמרו — מוצגות מיד
  render(); if (S.q.length) flush(); else if (!silent) status('', '');
}
function startEdit(key, f) { const e = ent(key); if (!e) return; S.edit = { key, f, v: f === 'a' ? String(num(e.a)) : (e.t || ''), err: '' }; render(); }
function commitEdit() {
  const E = S.edit; if (!E) return; const i = $('#cp-in'); const v = i ? i.value.trim() : E.v; const e = ent(E.key);
  if (E.f === 'a') { const a = r2(num(v)); if (!(a > 0)) { E.v = v; E.err = 'כתוב סכום, למשל 450'; return render(); } S.edit = null; if (a !== r2(num(e.a))) push({ key: E.key, op: 'amount', v: a }); else render(); }
  else { const t = v ? normTime(v) : ''; if (v && !t) { E.v = v; E.err = 'כתוב שעה בפורמט 24 שעות, למשל 09:30'; return render(); } S.edit = null; if (t !== (e.t || '')) push({ key: E.key, op: 'time', v: t }); else render(); }
}
document.addEventListener('click', (ev) => {
  const ck = ev.target.closest('[data-ck]'); if (ck) { const e = ent(ck.dataset.ck); if (e) push({ key: e._k, op: e.s === GOT ? 'unmark' : 'mark' }); return; }
  const et = ev.target.closest('[data-et]'); if (et) return startEdit(et.dataset.et, 't');
  const ea = ev.target.closest('[data-ea]'); if (ea) return startEdit(ea.dataset.ea, 'a');
  if (ev.target.closest('[data-eok]')) return commitEdit();
  if (ev.target.closest('[data-eno]')) { S.edit = null; render(); }
});
document.addEventListener('keydown', (ev) => { if (ev.target.id !== 'cp-in') return; if (ev.key === 'Enter') { ev.preventDefault(); commitEdit(); } else if (ev.key === 'Escape') { S.edit = null; render(); } });
// שעה בפורמט 24 שעות: ״0930״ → ״09:30״ בזמן ההקלדה
document.addEventListener('input', (ev) => { if (ev.target.id !== 'cp-in' || !S.edit || S.edit.f !== 't') return; const d = ev.target.value.replace(/\D/g, '').slice(0, 4); ev.target.value = d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; });
window.addEventListener('online', flush);
setInterval(() => { if (S.q.length) flush(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !S.edit && !S.q.length) load(true); });
load();

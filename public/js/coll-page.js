// דף הגבייה של הגובה (נפתח מה-PDF או מהודעת הוואטסאפ): הרשימה שלו לתאריך, ממוינת לפי שעה.
// סימון ״נאסף״ / ביטול, תיקון סכום ושעה — כל פעולה נשמרת מיד לפי המזהה של הלקוח (לא לפי המקום ברשימה).
// בלי חיבור: הפעולה נשמרת בטלפון (״ממתינה לסנכרון״) ונשלחת שוב כשהחיבור חוזר, עם אותו מזהה פעולה — לא נרשמת פעמיים.
import { normTime, timeMin, r2, num, normStatus, cleanColl, collKey, CHANGE, NOC_SP } from './calc.js';
import { settleHTML, settleSumHTML, settleCss } from './settle.js';
import { dayCalc, dayOf } from './day-calc.js';
import { mnFor } from './mnotes-lib.js';
import { addOpen } from './coll-add.js';
import { cfgLoad, cfgPost, cfgCss, manageOpen, removeOpen, moveAllOpen } from './coll-cfg-ui.js';
import { mnBlockHTML, mnAddBtnHTML, mnOpen, mnLoad, mnAck, mnConfirmDelete, mnActOpen } from './mnotes-ui.js';

// קישור ליום מסוים (#token — מה-PDF / הוואטסאפ) או קישור קבוע ״הגבייה שלי״ (?k=token — הסמל במסך הבית, נפתח תמיד להיום)
const QS = new URLSearchParams(location.search);
// ״איסוף כללי״ (?all=<רשימה>): אותו דף, לכל הגובים יחד, לעריכה של המנהל (כניסה עם הרשאת מנהל) — מול אותה רשומת גבייה
const ALL = QS.get('all') || '';
// נפתח מאייקון במסך הבית? — אז זו תמיד ״כניסה קבועה״ להיום (גם אם האייקון נשמר מדף של יום מסוים / רשימה מסוימת)
const STANDALONE = (() => { try { return !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)); } catch { return false; } })();
// ״חזרה״ (איסוף כללי בלבד): למסך בתוכנה שממנו נפתח הדף. cp-ret — המסך (נשמר בתוכנה לפני המעבר); cp-live — הדף נפתח מהתוכנה
// בחלון הזה (נשאר גם במעבר פנימי בדף); cp-back — הרשומה בהיסטוריה שמיד אחרי התוכנה (אז ״חזרה״ = צעד אחד אחורה בדפדפן).
// נפתח ישירות מקישור / מסמל במסך הבית — אין לאן לחזור: ״למסך הראשי״.
const BACK = (() => {
  if (!ALL) return null;
  const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* */ } return null; };
  let ret = null; try { ret = JSON.parse(ss('cp-ret') || 'null'); } catch { /* */ }
  let rp = ''; try { const u = new URL(document.referrer); if (u.origin === location.origin) rp = u.pathname; } catch { /* */ }
  if (rp && !rp.startsWith('/coll.html')) { // הגענו מהתוכנה
    if (!ret) ret = { u: '/' };
    ss('cp-live', '1'); ss('cp-back', STANDALONE && ALL !== 'today' ? '/coll.html?all=today' : location.pathname + location.search);
    return ret;
  }
  if (ret && ss('cp-live')) return ret; // מעבר פנימי בדף (למשל ״הוסף לקוח להיום״)
  ss('cp-ret', null); ss('cp-back', null); ss('cp-live', null);
  return null;
})();
function goBack() {
  let b = null; try { b = sessionStorage.getItem('cp-back'); } catch { /* */ }
  if (b && b === location.pathname + location.search && history.length > 1) history.back();
  else location.href = BACK.u || '/';
}
const backHTML = () => !ALL ? '' : BACK
  ? '<a class="cp-back" href="' + esc(BACK.u || '/') + '" data-cp-back><span aria-hidden="true">→</span> חזרה</a>'
  : '<a class="cp-back" href="/"><span aria-hidden="true">⌂</span> למסך הראשי</a>'; // התוכנה מציגה לכל משתמש את המסך שמותר לו (גובה — רק את שלו)
document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('[data-cp-back]'); if (!a) return; e.preventDefault(); goBack(); });
if (STANDALONE && ALL && ALL !== 'today') location.replace('/coll.html?all=today');
let WID = ALL === 'today' ? '' : ALL; // ״איסוף כללי״ של היום: הרשומה נקבעת מול השרת בכל טעינה
const todayClient = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
if (ALL) { const m = document.querySelector('meta[name="apple-mobile-web-app-title"]'); if (m) m.content = 'איסוף כללי'; }
const tok = ALL ? '' : (QS.get('k') || decodeURIComponent((location.hash || '').slice(1)));
const QK = 'clq:' + (ALL ? 'all:' + ALL : tok);
const NOC = 'ללא גובה';
const S = { mn: [], add: null, colls: [], sq: '', ssel: null, listening: false, rec: null, smsg: '', perm: false, home: QS.get('add') === '1', c: '', date: '', es: [], x: [], order: new Map(), q: [], busy: false, edit: null, hist: null, err: '', state: '', xf: false, xd: { a: '', n: '' }, xerr: '', xmsg: '', pend: new Map(), xpend: new Map(), xe: null, xr: null, mev: [], bell: false, np: { msg: '' } };
const hhNow = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => { const v = Math.round((+n || 0) * 100) / 100; return v.toLocaleString('he-IL', Number.isInteger(v) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }; // 1,250.50 — שתי ספרות כשיש אגורות
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const dmy = (d) => String(d || '').split('-').reverse().join('.');
const GOT = 'נאסף';
const loadQ = () => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const saveQ = () => { try { localStorage.setItem(QK, JSON.stringify(S.q)); } catch { /* */ } };

function status(cls, text) { const el = $('#cp-st'); if (!el) return; el.hidden = !text; el.className = 'cp-st ' + (cls || ''); el.textContent = text || ''; }
const ent = (k) => S.es.find(e => e._k === k);
function applyLocal(op) {
  // הוצאה שעוד לא אושרה בשרת — מוצגת מיד ברשימה (״ממתינה לסנכרון״), פעם אחת לכל פעולה
  if (op.op === 'expense') { if (!S.x.some(x => x._op === op.opId)) S.x.push({ _k: 'tmp:' + op.opId, _op: op.opId, n: op.n, a: r2(num(op.a)), t: op.t || hhNow(), c: op.c || '', pending: true }); return; }
  if (op.op === 'expReq' || op.op === 'expDelReq') { const x = S.x.find(y => y._k === op.xk); if (x) { x.req = op.op === 'expReq' ? 'edit' : 'del'; x.reqA = op.a; x.reqN = op.n; delete x.rej; } return; }
  if (op.op === 'expDel') { S.x = S.x.filter(x => x._k !== op.key); return; }
  if (op.op === 'expEdit') { const x = S.x.find(y => y._k === op.key); if (x) { x.a = r2(num(op.a)); x.n = op.n; } return; }
  if (op.op === 'del') { S.es = S.es.filter(x => x._k !== op.key); return; }
  if (op.op === 'add') { const k = 'tmp:' + op.opId; if (!S.es.some(x => x._k === k)) { S.es.push({ _k: k, n: op.n, a: r2(num(op.a)), c: cleanColl(op.c), t: normTime(op.t) || '', p: op.p || '', s: '', pending: true }); S.order.set(k, 1e6 + S.es.length); } return; }
  if (op.op === 'set') { const e = ent(op.key); if (!e) return; for (const [k, v] of Object.entries(op.set)) { if (k === 'g') { const g = r2(num(v)); if (g > 0) { e.s = GOT; if (g === r2(num(op.set.a ?? e.a))) delete e.ga; else e.ga = g; } else { e.s = ''; delete e.ga; } } else if (k === 'a') e.a = r2(num(v)); else if (k === 't') e.t = normTime(v) || ''; else e[k] = v; } return; }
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
  // ״גבייה מיוחדת״ (sp): לא נכנסת ל״סה״כ לגבייה״ / ״נשאר״ / מספר הלקוחות — רק מה שנאסף בפועל נוסף ל״נאסף״ ולנטו
  const R = S.es.filter(e => !e.sp);
  const exp = r2(R.reduce((s, e) => s + num(e.a), 0)), got = r2(S.es.reduce((s, e) => s + (e.s === GOT ? (e.ga != null ? num(e.ga) : num(e.a)) : 0), 0));
  const xp = r2(S.x.reduce((s, x) => s + num(x.a), 0));
  // נטו למסירה = מה שנאסף בפועל (כולל גביות חלקיות) פחות ההוצאות של הגובה באותו יום. ״נשאר״ = מה שהלקוחות עוד צריכים לשלם
  const left = r2(R.reduce((s, e) => s + Math.max(0, num(e.a) - gotOf(e)), 0)); // לפי כל לקוח — תשלום עודף לא מקטין את מה שנשאר אצל אחרים
  return { exp, got, left, xp, net: r2(got - xp), n: R.length, nGot: R.filter(e => e.s === GOT).length };
}
// ״גבייה מיוחדת״: שורה לכל לקוח (השורה מהרשימה + תשלומים חלקיים שנרשמו עליה — spk), עם לגבייה / נאסף / יתרה ופירוט החובות
function spGroups(list) {
  const G = new Map();
  for (const e of list) { if (!e.sp) continue; const id = e.spk || e._k; if (!G.has(id)) G.set(id, { id, all: [] }); const g = G.get(id); if (!e.spk || e._k === id) g.all.unshift(e); else g.all.push(e); }
  return [...G.values()].map(g => { const m = g.all[0]; return { ...g, m, c: cleanColl(m.c), n: m.n || '', spd: m.spd || [], due: r2(g.all.reduce((t, o) => t + (o.pay ? gotOf(o) : num(o.a)), 0)), got: r2(g.all.reduce((t, o) => t + gotOf(o), 0)), left: r2(g.all.filter(o => !o.pay).reduce((t, o) => t + Math.max(0, num(o.a) - gotOf(o)), 0)) }; })
    .sort((p, q) => p.n.localeCompare(q.n, 'he'));
}
function spCustHTML(g) {
  const det = g.spd.length ? `<details class="cp-spdet"><summary>פירוט החובות (${g.spd.length})</summary>${g.spd.map(x => `<div>${esc(x.n)} · ${x.a == null ? 'לא צוין' : fmt(x.a) + ' ₪'}${x.note ? ` · <span class="small">${esc(x.note)}</span>` : ''}</div>`).join('')}</details>` : '';
  const pays = g.all.filter(o => o.pay);
  return `<div class="cp-spc" data-spg="${esc(g.id)}"><div class="cp-sph"><b>${esc(g.n)}</b>${g.spd.length > 1 ? ` <span class="pill acc">${g.spd.length} חובות</span>` : ''}<span class="cp-spa">לגבייה <b class="num" data-sp-due>${fmt(g.due)} ₪</b> · נאסף <b class="num" data-sp-got>${fmt(g.got)} ₪</b> · יתרה <b class="num" data-sp-left>${fmt(g.left)} ₪</b></span></div>${det}
    ${pays.map(o => `<div class="small">שולם ${fmt(gotOf(o))} ₪</div>`).join('')}<div class="cp-list">${g.all.filter(o => !o.pay).map(rowHTML).join('')}</div></div>`;
}
// ״הלוואות למסירה״ — בקשות הלוואה שהמנהל שייך לגובה הזה ועוד לא נמסרו במלואן (לקריאה בלבד; את המסירה מאשר המשרד)
function lnSecHTML(L) {
  if (!L || !L.length) return '';
  return `<section class="cp-ln" id="cp-ln"><div class="cp-lnbh"><h2>הלוואות למסירה</h2><span>${L.length === 1 ? 'בקשה אחת' : L.length + ' בקשות'}</span></div>${L.map(q => `<div class="cp-lni" data-lnid="${esc(q.id)}"><b>${esc(q.name)}</b><span class="a">${fmt(q.left != null ? q.left : q.amount)} ₪</span>
    <div class="small">${esc(q.stName)}${q.left != null ? ` · נמסר ${fmt(q.given)} ₪, נשאר למסור ${fmt(q.left)} ₪` : ''} · תאריך עבודה ${esc(dmy(q.date))}${q.phone ? ` · <a href="tel:${esc(String(q.phone).replace(/[^\d+]/g, ''))}">${esc(q.phone)}</a>` : ''}</div>${q.note ? `<div class="small muted">${esc(q.note)}</div>` : ''}</div>`).join('')}
    <div class="small muted" style="margin-top:6px">אחרי שמסרת את הכסף — המשרד מאשר את המסירה, והיא נרשמת אצלך כהוצאה ״מתן הלוואה״.</div></section>`;
}
function spSecHTML(list, byColl) {
  const G = spGroups(list), T = { due: r2(G.reduce((t, g) => t + g.due, 0)), got: r2(G.reduce((t, g) => t + g.got, 0)), left: r2(G.reduce((t, g) => t + g.left, 0)) };
  let body;
  if (!G.length) body = '<div class="empty cp-empty" id="cp-sp-empty">אין גבייה מיוחדת לתאריך ולסינון שנבחרו</div>';
  else if (!byColl) body = G.map(spCustHTML).join('');
  else { const C = new Map(); G.forEach(g => { const k = collKey(g.c) || '~'; if (!C.has(k)) C.set(k, { c: g.c || NOC, gs: [] }); C.get(k).gs.push(g); });
    body = [...C.values()].sort((p, q) => (p.c === NOC) - (q.c === NOC) || p.c.localeCompare(q.c, 'he')).map(B => `<div class="cp-spb" data-spc="${esc(B.c)}"><div class="cp-spbh"><h3>${esc(B.c)}</h3><span>גבייה מיוחדת ${fmt(r2(B.gs.reduce((t, g) => t + g.due, 0)))} ₪ · נאסף ${fmt(r2(B.gs.reduce((t, g) => t + g.got, 0)))} ₪ · יתרה ${fmt(r2(B.gs.reduce((t, g) => t + g.left, 0)))} ₪</span></div>${B.gs.map(spCustHTML).join('')}</div>`).join(''); }
  return `<section class="cp-sp" id="cp-sp"><div class="cp-spbh"><h2>גבייה מיוחדת</h2>${G.length ? `<span>לגבייה ${fmt(T.due)} ₪ · נאסף ${fmt(T.got)} ₪ · יתרה ${fmt(T.left)} ₪</span>` : ''}</div>${body}</section>`;
}
const gotOf = (e) => e.s === GOT ? (e.ga != null ? num(e.ga) : num(e.a)) : 0;
const LOCK = 'המשרד כבר בדק את הגבייה הזו — אי אפשר לבטל אותה או להקטין את הסכום מכאן. לשינוי: ״החשבון בינינו״ ← ״בקש תיקון״, או פנה למשרד.';
const locked = (e) => !ALL && e && e.chk && e.s === GOT; // ״בדקתי״ של המשרד על הגבייה — ביטול / הקטנה רק בבקשת תיקון (הגדלה מותרת)
// ״הערות מנהל״: במנהל — מהרשימה שנטענה לתאריך (עריכה / מחיקה / מצב קריאה); אצל הגובה — מה שהשרת צירף לשורות שלו בלבד
const mnRow = (e) => ALL ? mnBlockHTML(mnFor(S.mn, e, S.date), { mode: S.mgr ? 'mgr' : 'view', c: e.c, rk: e._k }) : mnBlockHTML(e.mn || [], { mode: S.ro ? 'view' : 'coll' });
async function mnReload() { if (!ALL || !S.date) return; try { S.mn = await mnLoad(S.date); } catch { /* בלי הרשאה / בלי קליטה — נשארים עם מה שמוצג */ } render(); }
function rowHTML(e) {
  const lk = locked(e);
  const got = e.s === GOT, part = got && e.ga != null && num(e.ga) < num(e.a), over = got && e.ga != null && num(e.ga) > num(e.a), ed = S.edit && S.edit.key === e._k ? S.edit : null, H = S.hist && S.hist.key === e._k ? S.hist : null;
  const form = !ed ? '' : ed.f === 'm'
    ? `<div class="cp-ed cp-col"><b>תיקון סכום · ${esc(e.n)}</b><div class="cp-xr"><label class="small">הסכום הצפוי (מתוכנן)<input class="in num" id="cp-in-a" inputmode="decimal" value="${esc(ed.va ?? String(r2(num(e.a))))}"></label><label class="small">הסכום שנגבה בפועל<input class="in num" id="cp-in-g" inputmode="decimal" value="${esc(ed.vg ?? String(gotOf(e)))}"></label></div><span class="small">0 בסכום שנגבה = לא נאסף. כל שדה נשמר לחוד — שינוי של הגובה בשדה אחר לא יידרס.</span><div class="row"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 'full'
    ? `<div class="cp-ed cp-col"><b>עריכת גבייה · ${esc(e.n)}</b><div class="cp-xr"><label class="small">שם הלקוח<input class="in" id="cp-in-n" value="${esc(e.n || '')}"></label><label class="small">טלפון<input class="in num" id="cp-in-p" type="tel" value="${esc(e.p || '')}"></label><label class="small">שעה<input class="in num" id="cp-in-t" inputmode="numeric" maxlength="5" value="${esc(e.t || '')}"></label><label class="small">סכום צפוי<input class="in num" id="cp-in-a" inputmode="decimal" value="${esc(String(r2(num(e.a))))}"></label><label class="small">נגבה בפועל<input class="in num" id="cp-in-g" inputmode="decimal" value="${esc(String(gotOf(e)))}"></label><label class="small">גובה (העברה לגובה אחר)<select class="in" id="cp-in-c">${collOpts(cleanColl(e.c))}</select></label></div><div class="row"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 'dd'
    ? `<div class="cp-ed cp-col cp-del"><b>למחוק מהגבייה של ${esc(dmy(S.date))}?</b><span>לקוח: <b>${esc(e.n)}</b> · גובה: ${esc(cleanColl(e.c) || NOC)} · מתוכנן: <b class="num">${fmt(e.a)} ₪</b></span><span class="small">רק השורה הזו יוצאת מרשימת היום. כרטיס הלקוח, החוב וההיסטוריה נשמרים.</span><div class="row"><button type="button" class="btn danger" data-eok>מחק מהגבייה של היום</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 'd'
    ? `<div class="cp-ed cp-col cp-del"><b>בקשה למחוק מהגבייה של היום</b><span>לקוח: <b>${esc(e.n)}</b> · תאריך: <span class="num">${esc(dmy(S.date))}</span> · מתוכנן: <b class="num">${fmt(e.a)} ₪</b></span><span class="small">השורה תימחק רק אחרי אישור המנהל. עד אז היא נשארת ברשימה ובסיכומי היום. כרטיס הלקוח והחוב לא משתנים.</span><div class="row"><button type="button" class="btn danger" data-eok>שלח בקשה למנהל</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 't'
    ? `<div class="cp-ed"><input class="in num" id="cp-in" inputmode="numeric" placeholder="HH:MM" maxlength="5" value="${esc(ed.v)}" aria-label="שעה חדשה (24 שעות)"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div>`
    : ed.f === 'o'
      ? `<div class="cp-ed cp-col"><b>נגבה יותר</b><span class="small">הסכום המתוכנן: ${fmt(e.a)} ₪</span><label class="small">כמה נגבה בפועל?<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="כמה נגבה בפועל"></label><div class="cp-calc" id="cp-calc">${esc(ed.calc || '')}</div><div class="row"><button type="button" class="btn" data-eok>שמור</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
    : ed.f === 'p'
      ? `<div class="cp-ed cp-col"><label class="small">כמה נגבה בפועל? (מתוך ${fmt(e.a)} ₪)<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="כמה נגבה בפועל"></label><div class="cp-calc" id="cp-calc">${esc(ed.calc || '')}</div><div class="row"><button type="button" class="btn" data-eok>שמור ״נגבה חלקית״</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`
      : `<div class="cp-ed cp-col"><b>בקשה לשינוי סכום</b><span class="small">הסכום המתוכנן עכשיו: ${fmt(e.a)} ₪. הסכום ישתנה רק אחרי אישור המשרד.</span><label class="small">סכום מבוקש<input class="in num" id="cp-in" inputmode="decimal" value="${esc(ed.v)}" aria-label="סכום מבוקש"></label><label class="small">סיבה<input class="in" id="cp-rs" value="${esc(ed.r || '')}" aria-label="סיבה לבקשה" placeholder="למשל: הלקוח שילם חלק אתמול"></label><div class="row"><button type="button" class="btn" data-eok>שלח בקשה</button><button type="button" class="btn ghost" data-eno>ביטול</button></div></div>`;
  return `<div class="cp-row${got ? ' got' : ''}${part ? ' part' : ''}${over ? ' over' : ''}" data-k="${esc(e._k)}">
    <button type="button" class="cp-ck${lk ? ' lock' : ''}" role="checkbox" aria-checked="${got}" ${lk ? 'aria-disabled="true" ' : ''}data-ck="${esc(e._k)}" aria-label="${lk ? 'נבדק במשרד —' : got ? 'בטל סימון ״נאסף״ של' : 'סמן ״נאסף״ —'} ${esc(e.n)}"></button>
    <button type="button" class="cp-t${e.t ? '' : ' none'}" data-et="${esc(e._k)}" aria-label="שעה של ${esc(e.n)}">${e.t ? esc(e.t) : 'שעה'}</button>
    <div class="cp-n"><b>${esc(e.n)}${e.pp ? ` <span class="pill acc">חלק ${esc(e.pp)}</span>` : ''}</b>${mnRow(e)}${e.p ? `<a href="tel:${esc(e.p)}">${esc(e.p)}</a>` : ''}${e.addr ? `<span class="cp-addr">📍 ${esc(e.addr)}</span>` : ''}<span class="stl-tag ${got ? (part ? 'part' : over ? 'over' : 'got') : 'wait'}">${got ? (part ? 'שולם חלקית' : over ? 'נגבה יותר' : 'נאסף') : 'ממתין'}</span></div>
    <button type="button" class="cp-a" data-ea="${esc(e._k)}" aria-label="${ALL ? 'תיקון הסכום הצפוי או הנגבה של' : 'בקשה לשינוי הסכום של'} ${esc(e.n)}">${fmt(e.a)} ₪</button>
    ${part ? `<div class="cp-pl">מתוכנן ${fmt(e.a)} ₪ | נגבה בפועל ${fmt(e.ga)} ₪ | נותר לגבייה ${fmt(r2(num(e.a) - num(e.ga)))} ₪</div>` : ''}
    ${over ? `<div class="cp-pl cp-over">מתוכנן ${fmt(e.a)} ₪ | נגבה בפועל ${fmt(e.ga)} ₪ | שולם מעבר למתוכנן ${fmt(r2(num(e.ga) - num(e.a)))} ₪</div>` : ''}
    ${lk ? `<div class="cp-pl cp-chk" role="status">✓ נבדק במשרד — לביטול או להקטנת הסכום: ״החשבון בינינו״ ← ״בקש תיקון״</div>` : ''}
    ${e.cn ? `<div class="cp-cn" data-cn="${esc(e._k)}">📝 הערה מהמנהל: ${esc(e.cn)}</div>` : ''}
    ${e.dreq ? `<div class="cp-pl cp-req" role="status">ממתין לאישור מחיקה — השורה נשארת ברשימה עד החלטת המנהל</div>` : ''}
    ${!e.dreq && e.drej ? `<div class="cp-pl cp-rej" role="status">בקשת המחיקה נדחתה — השורה נשארת פעילה</div>` : ''}
    ${e.areq && !ALL ? `<div class="cp-pl cp-req">בקשה לשינוי סכום ל-${fmt(e.areq.a)} ₪ ממתינה לאישור המשרד</div>` : ''}
    ${ALL ? pendHTML(e) : ''}
    <div class="cp-acts"><button type="button" class="btn ghost sm" data-ep="${esc(e._k)}">נגבה חלקית</button><button type="button" class="btn ghost sm" data-eo="${esc(e._k)}">נגבה יותר</button><button type="button" class="btn ghost sm" data-eh="${esc(e._k)}" aria-expanded="${!!H}">היסטוריה</button>${ALL && S.mgr ? mnAddBtnHTML(e._k) : ''}${ALL ? `<button type="button" class="btn ghost sm" data-efull="${esc(e._k)}">ערוך גבייה</button>${S.mgr && openOf(e) > 0 ? `<button type="button" class="btn ghost sm" data-emv="${esc(e._k)}">העבר לגובה אחר</button>` : ''}${gotOf(e) > 0 ? `<button type="button" class="btn ghost sm" disabled aria-disabled="true" title="נגבו ${fmt(gotOf(e))} ₪ — אי אפשר למחוק מהיום">מחק מהגבייה של היום</button>` : `<button type="button" class="btn ghost sm cp-delb" data-edd="${esc(e._k)}">מחק מהגבייה של היום</button>`}` : gotOf(e) > 0 ? `<button type="button" class="btn ghost sm" disabled aria-disabled="true" title="נגבו ${fmt(gotOf(e))} ₪ — אי אפשר לבקש מחיקה">בקש מחיקה מהיום</button>` : e.dreq ? '' : `<button type="button" class="btn ghost sm cp-delb" data-ed="${esc(e._k)}">בקש מחיקה מהיום</button>`}</div>
    ${form}${ed && ed.err ? `<div class="cp-err">${esc(ed.err)}</div>` : ''}
    ${H ? `<div class="cp-hist">${H.items ? (H.items.length ? H.items.map(h => `<div><span class="num">${esc(h.hh)}</span> · ${esc(h.text)}${h.status === 'pending' ? ' <b>(ממתין לאישור)</b>' : h.status === 'approved' ? ' (אושר)' : h.status === 'rejected' ? ' (נדחה)' : ''}</div>`).join('') : '<div class="small">אין עדיין שינויים בשורה הזו</div>') : '<div class="small">טוען…</div>'}</div>` : ''}
  </div>`;
}
function render() {
  const root = $('#cp'); if (!root) return;
  if (S.state === 'err') { root.innerHTML = backHTML() + (S.err === 'login' ? `<div class="cp-hd"><div class="cp-my">איסוף כללי</div><h1>צריך להתחבר</h1></div><div class="note warn" style="margin-top:12px">הדף הכללי פתוח רק למנהל. התחבר לתוכנה ואז פתח שוב את הקישור.</div><a class="btn" style="margin-top:10px;display:inline-flex" href="/#/login">כניסה לתוכנה</a>` : `<div class="cp-hd"><h1>${ALL ? 'איסוף כללי' : 'דף הגבייה'}</h1></div><div class="note err" style="margin-top:12px">${esc(S.err)}</div>`); return; }
  if (ALL) return renderAll();
  const T = totals(), list = sorted().filter(e => !e.sp), y = window.scrollY;
  const ae = document.activeElement, fid = ae && (ae.id === 'cp-xa' || ae.id === 'cp-xn') ? ae.id : '', sel = fid ? [ae.selectionStart, ae.selectionEnd] : null;
  const ank = anchorGet(); // שמירת מקום הגלילה (העדכון מופיע מעל הרשימה — השורות לא זזות)
  root.innerHTML = `<div class="cp-hd">${bellHTML()}${S.perm ? '<div class="cp-my">הגבייה שלי</div>' : ''}<h1>${esc(S.c)}</h1><div class="d">${esc(wday(S.date))} ${esc(dmy(S.date))} · ${T.nGot} מתוך ${T.n} נאספו</div></div>
    ${S.ro ? `<div class="note warn cp-ro" role="status">זה קישור של יום שעבר (${esc(dmy(S.date))}) — לצפייה בלבד. לתיקון ביום הזה פנה למשרד.</div>` : ''}
    ${mevHTML()}
    ${homeHTML()}${notifyHTML()}
    <div class="cp-sum"><div><span>סה״כ לגבייה</span><b id="cp-s-exp">${fmt(T.exp)} ₪</b></div><div class="g"><span>נאסף</span><b id="cp-s-got">${fmt(T.got)} ₪</b></div><div><span>נשאר</span><b id="cp-s-left">${fmt(T.left)} ₪</b></div></div>
    ${xpHTML(T)}
    ${S.stale ? `<div class="note err cp-stale" role="alert">אין חיבור לעדכון דף הגבייה. הדף המוצג הוא של ${esc(dmy(S.date))} — אי אפשר לרשום עליו גבייה. נסה שוב כשיש קליטה.</div>` : ''}
    <div class="cp-list">${list.map(rowHTML).join('') || (S.perm && !S.published ? `<div class="empty cp-empty cp-unpub">טרם פורסם דף גבייה להיום<br><span class="small">${esc(wday(S.date))} ${esc(dmy(S.date))}</span></div>` : '<div class="empty cp-empty">עדיין לא שובצו לך גביות להיום</div>')}</div>
    ${lnSecHTML(S.loans)}
    ${spSecHTML(S.es, false)}
    ${stlBox(S.c)}
    <p class="cp-sep">לחיצה על התיבה מסמנת ״נאסף״ במלואו (לחיצה נוספת מבטלת). ״נגבה חלקית״ — כשהתקבל פחות מהמתוכנן. לחיצה על השעה — תיקון השעה. לחיצה על הסכום — בקשה לשינוי הסכום (המשרד מאשר).</p>`;
  if (!anchorSet(ank)) window.scrollTo(0, y);
  if (fid) { const i = document.getElementById(fid); if (i) { i.focus(); try { i.setSelectionRange(sel[0], sel[1]); } catch { /* */ } } }
  if (S.edit) { const i = $('#cp-in'); if (i) { i.focus(); try { i.setSelectionRange(0, i.value.length); } catch { /* */ } } }
}
// מקום הגלילה: השורה הראשונה שגלויה וגובהה במסך — אחרי הציור היא חוזרת בדיוק לשם
function anchorGet() { if (window.scrollY < 4) return null; const r = [...document.querySelectorAll('.cp-row[data-k]')].find(x => x.getBoundingClientRect().bottom > 4); return r ? { k: r.dataset.k, top: r.getBoundingClientRect().top } : null; }
function anchorSet(A) { if (!A) return false; const r = document.querySelector(`.cp-row[data-k="${window.CSS.escape(A.k)}"]`); if (!r) return false; const d = r.getBoundingClientRect().top - A.top; if (Math.abs(d) > 0.5) window.scrollBy(0, d); return true; }
// ---- עדכונים מהמנהל: פעמון עם מונה, פס בולט לכל עדכון שלא סומן ״ראיתי״, ״הצג שינוי״ ----
const unseenMev = () => (S.mev || []).filter(x => !x.seen);
function bellHTML() { if (ALL) return ''; const n = unseenMev().length; return `<button type="button" class="cp-bell${n ? ' on' : ''}" data-bell aria-expanded="${S.bell}" aria-label="עדכונים מהמנהל${n ? ' — ' + n + ' חדשים' : ''}">🔔${n ? `<span class="cp-bn">${n}</span>` : ''}</button>`; }
function mevHTML() {
  if (ALL) return '';
  const U = unseenMev(), all = S.mev || [];
  const ban = U.map(x => `<div class="cp-mev${String(x.id) === String(QS.get('mev') || '') ? ' cp-hl' : ''}" role="alert" data-mev="${x.id}"><div class="cp-mt"><span class="num">${esc(dmy(x.date))} · ${esc(x.hh)}</span> · עדכון מהמנהל</div><div class="cp-mx">${esc(x.text)}</div><div class="row"><button type="button" class="btn sm" data-mshow="${x.id}">הצג שינוי</button><button type="button" class="btn ghost sm" data-mseen="${x.id}">ראיתי</button></div></div>`).join('');
  const list = S.bell ? `<section class="cp-bellp" aria-label="כל העדכונים"><b>כל העדכונים מהמנהל</b>${all.length ? all.map(x => `<div class="cp-bi${x.seen ? '' : ' new'}"><span class="num">${esc(dmy(x.date))} · ${esc(x.hh)}</span><span>${esc(x.text)}</span><span class="small">${x.seen ? 'ראיתי · ' + esc(x.seenHH) : 'חדש'}</span></div>`).join('') : '<div class="small">אין עדכונים</div>'}</section>` : '';
  return ban + list;
}
// ״הפעל התראות בטלפון״: התראה לטלפון על כל שינוי של המנהל בדף — גם כשהדף סגור
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function notifyHTML() {
  if (ALL) return '';
  const ios = isIOS(), sa = standalone(), perm = 'Notification' in window ? Notification.permission : 'unsupported', on = S.np.on;
  const st = on ? '<span class="cp-ok">התראות פעילות ✓</span>' : perm === 'denied' ? '<span class="cp-no">ההתראות חסומות במכשיר — אפשר בהגדרות ← התראות</span>' : ios && !sa ? '<span>באייפון: קודם ״הוסף את הגבייה שלי למסך הבית״ ופתח מהסמל</span>' : !pushOk() ? '<span class="cp-no">המכשיר לא תומך בהתראות</span>' : '<span>נדרשת הרשאה</span>';
  return `<div class="cp-np"><button type="button" class="btn ghost cp-homeb" data-npush ${on ? 'disabled' : ''}>🔔 ${on ? 'התראות בטלפון פעילות' : 'הפעל התראות בטלפון'}</button><div class="small cp-nps" role="status">${st}${S.np.msg ? ' · ' + esc(S.np.msg) : ''}</div></div>`;
}
const keyBytes = (k) => { const b = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((k.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function enablePush() {
  const p = 'Notification' in window ? Notification.requestPermission() : Promise.resolve('denied'); // באייפון — מיד בלחיצה
  if (isIOS() && !standalone()) { S.home = true; S.np.msg = 'באייפון ההתראות עובדות רק מהסמל במסך הבית — הוסף אותו לפי השלבים ופתח ממנו'; return goHome(); }
  if (!pushOk()) { S.np.msg = 'המכשיר לא תומך בהתראות'; return render(); }
  try {
    const perm = await p; if (perm !== 'granted') { S.np.msg = perm === 'denied' ? 'ההרשאה נחסמה' : 'לא אושרה הרשאה'; return render(); }
    const reg = await navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready);
    const { key } = await (await fetch('/api/public/push/key')).json();
    let sub = await reg.pushManager.getSubscription(); if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
    const r = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/push/sub', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sub: sub.toJSON(), ua: navigator.userAgent }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'שגיאה');
    S.np.on = true; S.np.msg = 'כל עדכון של המנהל בדף שלך יגיע לטלפון';
  } catch (e) { S.np.msg = 'ההפעלה נכשלה: ' + (e.message || e); }
  render();
}
async function pushState() { if (ALL || !pushOk() || Notification.permission !== 'granted') return; try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (!sub) return; const r = await (await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/push/status?endpoint=' + encodeURIComponent(sub.endpoint))).json(); if (r.here && !S.np.on) { S.np.on = true; render(); } } catch { /* */ } }
function mevShow(id) {
  const x = (S.mev || []).find(m => String(m.id) === String(id)); if (!x) return;
  const k = (x.keys || []).find(k => ent(k)); const row = k && document.querySelector(`.cp-row[data-k="${window.CSS.escape(k)}"]`);
  if (!row) { S.bell = true; render(); return; } // הלקוח הוסר — הפירוט בפס ובהיסטוריה
  row.scrollIntoView({ block: 'center' }); row.classList.add('cp-hl'); setTimeout(() => row.classList.remove('cp-hl'), 4000);
}
async function mevSeen(id) {
  const x = (S.mev || []).find(m => String(m.id) === String(id)); if (!x) return;
  x.seen = true; x.seenHH = hhNow(); render();
  try { await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/mev/' + id + '/seen', { method: 'POST' }); } catch { x.seen = false; status('wait', 'אין חיבור — ״ראיתי״ לא נשמר, נסה שוב'); render(); }
}
// ---- ״איסוף כללי״: סיכום היום, ובלוק לכל גובה (הלקוחות לפי שעה, ההוצאות שלו ונטו למסירה) ----
// תפריט ⋮ של כרטיסיית גובה (בעל התוכנה): הסרה, הסתרה להיום, העברת כל הלקוחות, שינוי מיקום
function cmenuHTML(B) {
  const inL = S.cfg && S.cfg.list.some(c => collKey(c) === collKey(B.c));
  return `<div class="cp-cm" role="menu" aria-label="אפשרויות ל${esc(B.c)}">
    ${inL ? `<button type="button" role="menuitem" data-cm="remove">🗑 הסרה מדף הגבייה היומי</button>` : ''}
    ${B.hid ? `<button type="button" role="menuitem" data-cm="unhide">↩ החזר להיום</button>` : `<button type="button" role="menuitem" data-cm="hide">🙈 הסתרה להיום בלבד</button>`}
    <button type="button" role="menuitem" data-cm="moveall">⇄ העברת כל הלקוחות לגובה אחר</button>
    ${inL ? `<div class="cp-cmr"><button type="button" role="menuitem" data-cm="up">▲ הזז למעלה</button><button type="button" role="menuitem" data-cm="down">▼ הזז למטה</button></div><button type="button" role="menuitem" data-cm="manage">⚙ סדר בגרירה — ניהול גובים</button>` : `<button type="button" role="menuitem" data-cm="add">➕ הוסף לרשימה הקבועה של הדף</button>`}
  </div>`;
}
const groupOf = (c) => groups().find(B => collKey(B.c) === collKey(c)) || null;
const cfgSet = (C2) => { if (C2 && S.cfg) { S.cfg = { ...S.cfg, ...C2 }; } render(); };
function cfgAsk(c, mode, after) {
  removeOpen({ c, mode, B: groupOf(c), cfg: S.cfg, date: S.date, work: WID, onDone: async (C2, moved) => { cfgSet(C2); after && after(C2); if (moved) await loadAll(true);
    status('ok', (moved ? moved.note + ' · ' : '') + (mode === 'hide' || (C2.hidden || []).includes(collKey(c)) ? `${c} הוסתר מהדף להיום` : `${c} הוסר מדף הגבייה היומי`)); setTimeout(() => status('', ''), 4000); } });
}
async function cmenuAct(c, a) {
  S.cmenu = null;
  if (a === 'remove' || a === 'hide') return cfgAsk(c, a);
  if (a === 'moveall') return moveAllOpen({ c, B: groupOf(c), cfg: S.cfg, work: WID, onDone: async (j) => { await loadAll(true); status('ok', j.note); setTimeout(() => status('', ''), 4000); } });
  if (a === 'manage') return manageOpen({ cfg: S.cfg, date: S.date, dmy, groupOf, onChange: cfgSet, onAskRemove: cfgAsk });
  try { const j = await cfgPost({ op: a === 'up' || a === 'down' ? 'move' : a, c, dir: a, date: S.date }); cfgSet({ list: j.list, hidden: j.hidden }); }
  catch (e) { status('err', e.message); render(); }
}
function groups() {
  const G = new Map(); const g = (c) => { const k = collKey(c) || '~'; if (!G.has(k)) G.set(k, { c: c || NOC, es: [], x: [] }); return G.get(k); };
  sorted().filter(e => !e.sp).forEach(e => g(cleanColl(e.c)).es.push(e)); S.x.forEach(x => g(cleanColl(x.c)).x.push(x));
  // ״ניהול גובים בדף היומי״: הגובים שבדף (לפי הסדר שנקבע) מקבלים כרטיסייה גם בלי לקוחות היום — חוץ ממי שהוסתר להיום.
  // גובה שיש לו היום לקוחות או הוצאות — מוצג תמיד (גם אם הוסר מהדף), כדי שאף סכום לא ייעלם מהדף.
  const C = S.cfg, H = new Set(C ? C.hidden || [] : []), pos = new Map((C ? C.list : []).map((c, i) => [collKey(c), i]));
  if (S.owner && C) C.list.filter(c => c !== CHANGE && c !== NOC_SP && c !== NOC && !H.has(collKey(c))).forEach(c => g(c));
  const P = (B) => B.c === NOC ? 1e9 : pos.has(collKey(B.c)) ? pos.get(collKey(B.c)) : 1e6;
  return [...G.values()].map(B => { const exp = r2(B.es.reduce((s, e) => s + num(e.a), 0)), got = r2(B.es.reduce((s, e) => s + gotOf(e), 0)), xp = r2(B.x.reduce((s, x) => s + num(x.a), 0));
    const k = collKey(B.c), off = !!C && B.c !== NOC && (H.has(k) || !pos.has(k));
    return { ...B, exp, got, xp, net: r2(got - xp), left: r2(B.es.reduce((s, e) => s + Math.max(0, num(e.a) - gotOf(e)), 0)), nGot: B.es.filter(e => e.s === GOT).length, off, hid: H.has(k), gotOf, leftOf: openOf };
  }).sort((p, q) => P(p) - P(q) || p.c.localeCompare(q.c, 'he'));
}
// ---- חיפוש לקוח בדף הכללי (בקול או בהקלדה): כל שורות הגבייה של התאריך הפתוח, אצל כל הגובים ----
// שם פרטי, שם משפחה או חלק מהשם, בכל סדר; אותיות סופיות וסימנים לא משנים. כל גבייה מוצגת בנפרד (גם לאותו שם)
const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const nq = (s) => String(s || '').toLowerCase().replace(/[ךםןףץ]/g, c => FIN[c]).replace(/[\u0591-\u05C7]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function sMatches() { const q = nq(S.sq); if (!q) return []; const T = q.split(' '); return sorted().filter(e => { const n = nq(e.n); return T.every(t => n.includes(t)); }); }
const stOf = (e) => { if (e.s !== GOT) return 'טרם נאסף'; const g = gotOf(e), a = num(e.a); return e.ga != null && g < a ? 'נגבה חלקית' : e.ga != null && g > a ? 'נגבה יותר' : 'נאסף'; };
function sResHTML() {
  if (!nq(S.sq)) return '';
  const L = sMatches();
  if (!L.length) return `<div class="cp-snone" role="status">לא נמצא לקוח בשם ״${esc(S.sq.trim())}״ ב־${esc(dmy(S.date))}</div>`;
  return `<div class="small cp-scount" role="status">${L.length === 1 ? 'נמצאה גבייה אחת' : `נמצאו ${L.length} גביות`} · לחץ על התוצאה כדי לערוך</div><div class="cp-slist">${L.map(e => S.ssel === e._k ? `<div class="cp-ssel">${rowHTML(e)}</div>`
    : `<button type="button" class="cp-sres${e.s === GOT ? ' got' : ''}" data-sres="${esc(e._k)}"><b class="cp-rn">${esc(e.n)}</b><span class="cp-rc">${esc(cleanColl(e.c) || NOC)}</span><span class="cp-ra num">${fmt(e.a)} ₪</span><span class="cp-rt num">${e.t ? esc(e.t) : 'ללא שעה'}</span><span class="cp-rs">${esc(stOf(e))}</span></button>`).join('')}</div>`;
}
function searchHTML() {
  return `<div class="cp-search" role="search"><div class="cp-sbox"><input class="in" id="cp-sq" type="search" dir="rtl" placeholder="חפש לקוח לפי שם" aria-label="חפש לקוח לפי שם" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(S.sq || '')}">
    <button type="button" class="cp-sx" data-sclr aria-label="ניקוי החיפוש" ${S.sq ? '' : 'hidden'}>×</button>
    <button type="button" class="cp-mic${S.listening ? ' on' : ''}" data-smic aria-pressed="${!!S.listening}" aria-label="${S.listening ? 'עצור הקשבה' : 'חיפוש בקול'}">🎤</button></div>
    <div class="small cp-smsg" id="cp-smsg" role="status">${S.listening ? 'מקשיב…' : esc(S.smsg || '')}</div>
    <div id="cp-sresults">${sResHTML()}</div></div>`;
}
// עדכון החיפוש בלבד (בלי לצייר את כל הדף — המקלדת והמיקום נשארים)
function paintSearch() {
  const box = document.getElementById('cp-sresults'); if (!box) return render();
  box.innerHTML = sResHTML();
  const x = document.querySelector('[data-sclr]'); if (x) x.hidden = !S.sq;
  const m = document.querySelector('[data-smic]'); if (m) { m.classList.toggle('on', !!S.listening); m.setAttribute('aria-pressed', String(!!S.listening)); m.setAttribute('aria-label', S.listening ? 'עצור הקשבה' : 'חיפוש בקול'); }
  const st = document.getElementById('cp-smsg'); if (st) st.textContent = S.listening ? 'מקשיב…' : (S.smsg || '');
  const g = document.getElementById('cp-groups'); if (g) g.hidden = !!nq(S.sq);
}
function micStart() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, inp = document.getElementById('cp-sq');
  if (S.rec) { try { S.rec.stop(); } catch { /* */ } return; }
  if (!SR) { S.smsg = 'החיפוש בקול לא זמין במכשיר הזה — הקלד את השם בשדה'; paintSearch(); if (inp) inp.focus(); return; }
  let r; try { r = new SR(); } catch { S.smsg = 'החיפוש בקול לא זמין — הקלד את השם בשדה'; paintSearch(); if (inp) inp.focus(); return; }
  r.lang = 'he-IL'; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  S.rec = r; S.listening = true; S.smsg = ''; paintSearch();
  r.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; t = t.replace(/[.,!?]+$/g, '').trim(); if (!t) return;
    S.sq = t; S.ssel = null; const i = document.getElementById('cp-sq'); if (i) i.value = t; paintSearch(); };
  r.onerror = (e) => { S.smsg = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'אין הרשאה למיקרופון — אפשר להקליד את השם בשדה' : e.error === 'no-speech' ? 'לא נשמע שם — לחץ שוב על המיקרופון או הקלד' : e.error === 'aborted' ? '' : 'הזיהוי הקולי לא הצליח — אפשר להקליד את השם'; };
  r.onend = () => { S.rec = null; S.listening = false; paintSearch(); };
  try { r.start(); } catch { S.rec = null; S.listening = false; S.smsg = 'לא ניתן להפעיל את המיקרופון — הקלד את השם בשדה'; paintSearch(); }
}
document.addEventListener('input', (ev) => { if (ev.target.id !== 'cp-sq') return; S.sq = ev.target.value; S.ssel = null; if (S.edit && !S.es.some(e => e._k === S.edit.key)) S.edit = null; paintSearch(); });
document.addEventListener('keydown', (ev) => { if (ev.target.id === 'cp-sq' && ev.key === 'Enter') { ev.preventDefault(); ev.target.blur(); } });
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-smic]')) { micStart(); return; }
  if (ev.target.closest('[data-sclr]')) { if (S.rec) { try { S.rec.abort(); } catch { /* */ } } S.sq = ''; S.ssel = null; S.smsg = ''; S.edit = null; render(); return; }
  const sr = ev.target.closest('[data-sres]'); if (sr) { const e = ent(sr.dataset.sres); if (!e) return; S.hist = null; S.ssel = e._k; S.edit = { key: e._k, f: 'full', err: '' }; render();
    const row = document.querySelector('.cp-ssel'); if (row) row.scrollIntoView({ block: 'nearest' }); }
});
// ---- ״העבר לגובה אחר״ (מנהל, בדף הכללי): חלון קטן באותו דף. נשמר בפעולה אחת בשרת (/assign — אותה פעולה של ״שייך לגובה״ בתוכנה):
// לקוח פתוח עובר כולו; לקוח שנגבה חלקית — מה שנגבה נשאר ״נאסף״ אצל הגובה הקודם, ורק היתרה עוברת. מזהה פעולה אחד לכל חלון = בלי כפילות.
const openOf = (e) => Math.max(0, r2(num(e.a) - gotOf(e)));
function mvHTML() {
  const M = S.mv, e = M && ent(M.key); if (!e) return '';
  const cur = cleanColl(e.c) || NOC, got = gotOf(e), left = openOf(e);
  const L = (S.act || []).filter(c => collKey(c) !== collKey(cleanColl(e.c)));
  return `<div class="cp-ov" id="cp-mv" role="dialog" aria-modal="true" aria-labelledby="cp-mv-h"><div class="cp-dlg">
    <h2 id="cp-mv-h">העברה לגובה אחר</h2>
    <dl class="cp-mvd"><dt>לקוח</dt><dd><b>${esc(e.n)}</b></dd><dt>יתרה לאיסוף</dt><dd><b class="num">${fmt(left)} ₪</b></dd><dt>גובה נוכחי</dt><dd>${esc(cur)}</dd></dl>
    ${got > 0 ? `<div class="cp-pl">נגבו כבר <b class="num">${fmt(got)} ₪</b> אצל ${esc(cur)} — הם נשארים אצלו. רק היתרה <b class="num">${fmt(left)} ₪</b> עוברת.</div>` : ''}
    <label class="small">גובה חדש<select class="in" id="cp-mv-c" ${M.busy ? 'disabled' : ''}><option value="">${S.act ? (L.length ? 'בחר גובה' : 'אין גובה פעיל אחר') : 'טוען את רשימת הגובים…'}</option>${L.map(c => `<option${collKey(c) === collKey(M.c) ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
    ${M.err ? `<div class="cp-err" role="alert">${esc(M.err)}</div>` : ''}
    <div class="row"><button type="button" class="btn" data-mvok ${!M.c || M.busy ? 'disabled' : ''}>${M.busy ? 'מעביר…' : 'אשר העברה'}</button><button type="button" class="btn ghost" data-mvno ${M.busy ? 'disabled' : ''}>ביטול</button></div>
  </div></div>`;
}
function mvOpen(key) {
  const e = ent(key); if (!e) return;
  S.edit = null; S.hist = null; S.mv = { key, from: cleanColl(e.c), c: '', op: uid(), busy: false, err: '' }; render();
  if (!S.act) fetch('/api/collectors/all', { cache: 'no-store', credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).then(L => { S.act = (Array.isArray(L) ? L : []).filter(x => x && x.active).map(x => cleanColl(x.name)).filter(Boolean); if (S.mv) render(); }).catch(() => { if (S.mv) { S.mv.err = 'אין חיבור — לא נטענה רשימת הגובים'; render(); } });
}
async function mvOk() {
  const M = S.mv; if (!M || M.busy || !M.c) return;
  if (S.q.some(o => o.key === M.key)) { M.err = 'יש פעולה על הלקוח הזה שממתינה לסנכרון — נסה שוב בעוד רגע'; return render(); }
  M.busy = true; M.err = ''; render();
  let r, j = {};
  try { r = await fetch('/api/accounts/' + encodeURIComponent(WID) + '/assign', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: M.key, c: M.c, from: M.from, opId: M.op }) }); j = await r.json().catch(() => ({})); }
  catch { M.busy = false; M.err = 'אין חיבור — ההעברה לא נשמרה. נסה שוב כשיש קליטה.'; return render(); }
  if (!r.ok) { M.busy = false; M.err = j.error || 'ההעברה לא נשמרה'; if (r.status === 409) M.op = uid(); return render(); }
  const n = (ent(M.key) || {}).n || '', from = M.from || NOC, to = M.c;
  S.mv = null; await loadAll(true);
  status('ok', `${n ? n + ' — ' : ''}הלקוח הועבר מ${from} ל${to}`); clearTimeout(mvOpen.t); mvOpen.t = setTimeout(() => status('', ''), 4000);
}
document.addEventListener('change', (ev) => { if (ev.target.id === 'cp-mv-c' && S.mv) { S.mv.c = ev.target.value; S.mv.err = ''; render(); } });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && S.mv && !S.mv.busy) { S.mv = null; render(); } });
document.addEventListener('click', (ev) => {
  const t = ev.target.closest && ev.target.closest('[data-mnadd],[data-mnline]'); if (!t) return;
  if (t.dataset.mnadd) { const e = ent(t.dataset.mnadd); if (e) mnOpen({ row: e, date: S.date, work: WID, onDone: mnReload }); return; }
  const id = t.dataset.mnline, mode = t.dataset.mnmode;
  const n = ALL ? S.mn.find(x => x.id === id) : ((S.es.find(x => (x.mn || []).some(m => m.id === id)) || {}).mn || []).find(m => m.id === id);
  if (!n) return;
  mnActOpen(n, { mode, c: t.dataset.mnc, on: {
    edit: (nn) => mnOpen({ note: nn, row: ent(t.dataset.mnrk), date: S.date, onDone: mnReload }),
    del: (nn) => mnConfirmDelete(nn, mnReload),
    ack: (nn, ver) => { // ״קראתי והבנתי״ של הגובה — מוצג מיד, נשמר בשרת; בלי חיבור — חוזר למצב הקודם עם הודעה
      const rows = S.es.filter(x => (x.mn || []).some(m => m.id === id));
      rows.forEach(x => x.mn.forEach(m => { if (m.id === id) m.ack = { at: Date.now() }; })); render();
      mnAck(tok, id, ver).then(() => load(true)).catch(err => { rows.forEach(x => x.mn.forEach(m => { if (m.id === id) m.ack = null; })); render(); status('err', err.message || 'האישור לא נשמר — נסה שוב'); });
    } } });
});
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('[data-emv]'); if (b) { mvOpen(b.dataset.emv); return; }
  if (!S.mv) return;
  if (ev.target.closest('[data-mvok]')) { mvOk(); return; }
  if (ev.target.closest('[data-mvno]') || (ev.target.id === 'cp-mv' && !S.mv.busy)) { S.mv = null; render(); }
});

// ״סיכום סוף יום״ של גובה — אותו חישוב של הדוחות וה-PDF (day-calc.js), מהשורות שבדף
const dayNow = () => ALL ? dayCalc({ date: S.date, entries: S.es || [], expenses: S.x || [] })
  : dayCalc({ date: S.date, entries: (S.es || []).map(e => ({ ...e, c: S.c })), expenses: (S.x || []).map(x => ({ ...x, c: S.c })) }); // דף הגובה: כל השורות וההוצאות שלו // מאותן שורות שמוצגות בדף — מתעדכן בכל שינוי
function stlBox(name) { if (!name || name === NOC || name === 'לשנות' || !S.date) return ''; settleCss(); return settleHTML({ g: dayOf(dayNow(), name), date: S.date }); }
function stlSum() { settleCss(); return settleSumHTML(dayNow()); }
function renderAll() {
  const root = $('#cp'), T = totals(), y = window.scrollY;
  if (S.unpub) { root.innerHTML = `${backHTML()}<div class="cp-hd"><div class="cp-my">כל הגובים</div><h1>איסוף כללי</h1><div class="d">${esc(wday(S.date))} ${esc(dmy(S.date))}</div></div>${homeHTML()}<div class="empty cp-empty cp-unpub">טרם פורסם דף גבייה להיום<br><span class="small">${esc(wday(S.date))} ${esc(dmy(S.date))}</span></div>`; return; }
  const ae = document.activeElement, fid = ae && (ae.id === 'cp-xa' || ae.id === 'cp-xn' || ae.id === 'cp-sq') ? ae.id : '', sel = fid ? [ae.selectionStart, ae.selectionEnd] : null;
  if (S.ssel && !ent(S.ssel)) S.ssel = null;
  const srch = !!nq(S.sq);
  const wa = 'https://wa.me/?text=' + encodeURIComponent(`איסוף כללי · ${dmy(S.date)}\nדף חי לעדכון (כניסת מנהל): ${location.origin}/coll.html?all=${encodeURIComponent(WID)}`);
  root.innerHTML = `${backHTML()}<div class="cp-hd"><div class="cp-my">כל הגובים</div><h1>איסוף כללי</h1><div class="d">${esc(wday(S.date))} ${esc(dmy(S.date))} · ${T.nGot} מתוך ${T.n} נאספו</div></div>
    ${searchHTML()}
    ${homeHTML()}
    ${S.stale ? `<div class="note err cp-stale" role="alert">אין חיבור לעדכון דף הגבייה. הדף המוצג הוא של ${esc(dmy(S.date))} — אי אפשר לרשום עליו. נסה שוב כשיש קליטה.</div>` : ''}
    <div class="cp-share"><a class="btn wa" href="${esc(wa)}" target="_blank" rel="noopener" data-allwa>שתף קישור בוואטסאפ</a><button type="button" class="btn ghost" data-allpdf>PDF מעודכן</button>${S.owner ? '<button type="button" class="btn ghost" data-addopen>＋ הוסף לקוח להיום</button>' : ''}${S.owner && S.cfg ? '<button type="button" class="btn ghost cp-mng" data-cfgopen>⚙ ניהול גובים בדף היומי</button>' : ''}</div><div id="cp-pdfbox"></div>${addHTML()}
    <div class="cp-sum"><div><span>סה״כ לגבייה</span><b id="cp-s-exp">${fmt(T.exp)} ₪</b></div><div class="g"><span>נאסף</span><b id="cp-s-got">${fmt(T.got)} ₪</b></div><div><span>נשאר</span><b id="cp-s-left">${fmt(T.left)} ₪</b></div></div>
    <div class="cp-sum cp-sum2"><div><span>סה״כ הוצאות</span><b id="cp-s-xp">${fmt(T.xp)} ₪</b></div><div class="g"><span>נטו למסירה</span><b id="cp-s-net">${fmt(T.net)} ₪</b></div></div>
    <div id="cp-groups" ${srch ? 'hidden' : ''}>${groups().map(B => `<section class="cp-blk" data-c="${esc(B.c)}"><div class="cp-bh">${S.owner && S.cfg && B.c !== NOC ? `<div class="cp-bt"><h2>${esc(B.c)}</h2><button type="button" class="cp-kb" data-cmenu="${esc(B.c)}" aria-label="אפשרויות ל${esc(B.c)}" aria-expanded="${S.cmenu === B.c}">⋮</button></div>` : `<h2>${esc(B.c)}</h2>`}<span>${B.es.length} לקוחות · נאסף ${fmt(B.got)} ₪ מתוך ${fmt(B.exp)} ₪ · נשאר ${fmt(B.left)} ₪</span>${S.owner && B.off ? `<span class="cp-cfgtag">${B.hid ? 'מוסתר היום' : 'לא ברשימת הדף'} — מוצג כי יש לו היום לקוחות או הוצאות</span>` : ''}</div>${S.owner && S.cmenu === B.c ? cmenuHTML(B) : ''}${S.owner && B.c !== NOC ? `<button type="button" class="btn cp-addc" data-addc="${esc(B.c)}">➕ הוסף לקוח ל${esc(B.c)}</button>` : ''}
      <div class="cp-list">${B.es.map(rowHTML).join('') || '<div class="small muted">אין גביות</div>'}</div>${xpHTML(null, B)}${stlBox(B.c)}</section>`).join('') || '<div class="empty cp-empty">אין עדיין גביות ברשימה של היום</div>'}${spSecHTML(S.es, true)}${stlSum()}</div>
    <p class="cp-sep">לחיצה על התיבה מסמנת ״נאסף״ (לחיצה נוספת מבטלת). לחיצה על השעה — תיקון השעה. לחיצה על הסכום — תיקון הסכום הצפוי או הסכום שנגבה בפועל. כל עריכה נשמרת מיד ומופיעה אצל הגובה.</p>${mvHTML()}`;
  window.scrollTo(0, y);
  if (fid) { const i = document.getElementById(fid); if (i) { i.focus(); try { i.setSelectionRange(sel[0], sel[1]); } catch { /* */ } } }
  if (S.edit && !fid) { const i = $('#cp-in') || $('#cp-in-a') || $('#cp-in-n'); if (i) { i.focus({ preventScroll: true }); try { i.setSelectionRange(0, i.value.length); } catch { /* */ } } }
}
// שינויים של הגובה שממתינים לבדיקה (גבייה / סכום), עם מה השתנה, מי ומתי; בקשות — אישור / דחייה
const Fm = (n) => fmt(n) + ' ₪';
function pendHTML(e) {
  const L = S.pend.get(e._k) || []; if (!L.length) return '';
  return `<div class="cp-pends">${L.map(x => { const b = x.before || {}, a = x.after || {};
    const was = x.kind === 'req' ? `סכום מתוכנן: ${Fm(b.a)} ← מבוקש: ${Fm(a.a)}` : x.kind === 'delreq' ? `מתוכנן ${Fm(a.a)}` : `קודם: ${b.s === GOT ? 'נגבו ' + Fm(b.got) : 'לא נגבה'} · עכשיו: ${a.s === GOT ? 'נגבו ' + Fm(a.got) : 'לא נגבה'}`;
    const btns = x.kind === 'req' ? `<button type="button" class="btn sm" data-dec="${x.id}" data-ok="1">אשר שינוי</button><button type="button" class="btn ghost sm" data-dec="${x.id}" data-ok="">דחה</button>`
      : x.kind === 'delreq' ? `<button type="button" class="btn danger sm" data-dec="${x.id}" data-ok="1">אשר מחיקה</button><button type="button" class="btn ghost sm" data-dec="${x.id}" data-ok="">דחה בקשה</button>`
        : `<button type="button" class="btn ghost sm" data-seen="${x.id}">בדקתי</button>`;
    return `<div class="cp-pend" data-cev="${x.id}"><span class="pill warn">${x.kind === 'delreq' ? 'ממתין לאישור מחיקה' : x.kind === 'req' ? 'ממתין לאישור' : 'ממתין לבדיקה'}</span><span class="small"><span class="num">${esc(x.hh)}</span> · ${esc(x.text)}</span><span class="small cp-was">${was}</span><span class="cp-pb">${btns}</span></div>`; }).join('')}</div>`;
}

// ״＋ הוסף הוצאה״ וטופס ההוצאה (באותו דף), ״ההוצאות שלי״, סה״כ הוצאות ונטו למסירה
function xpHTML(T, B) {
  const me = B ? B.c : true, open = B ? S.xf === B.c : S.xf === true;
  const form = !open ? `<button type="button" class="btn ghost cp-xadd" data-xopen="${B ? esc(B.c) : ''}">＋ הוסף הוצאה${B ? ' ל' + esc(B.c) : ''}</button>`
    : `<form class="cp-xf" id="cp-xf" novalidate><b>${S.xe ? 'תיקון הוצאה' : 'הוצאה חדשה'}${B ? ' · ' + esc(B.c) : ''}</b>
        <div class="cp-xr"><label class="small">סכום בש״ח<input class="in num" id="cp-xa" name="a" inputmode="decimal" autocomplete="off" required value="${esc(S.xd.a)}" placeholder="0"></label>${S.xe ? `<label class="small">שעה<input class="in num" id="cp-xt" inputmode="numeric" maxlength="5" value="${esc(S.xd.t || '')}"></label>` : ''}
        <label class="small cp-xn">תיאור ההוצאה<input class="in" id="cp-xn" name="n" autocomplete="off" maxlength="80" required value="${esc(S.xd.n)}" placeholder="למשל דלק או חניה"></label></div>
        ${S.xerr ? `<div class="cp-err" role="alert">${esc(S.xerr)}</div>` : ''}${S.xmsg ? `<div class="cp-xok" role="status">${esc(S.xmsg)}</div>` : ''}
        <div class="row"><button type="submit" class="btn" data-xsave>${S.xe ? 'שמור תיקון' : 'שמור הוצאה'}</button><button type="button" class="btn ghost" data-xclose>סגור</button></div></form>`;
  const list = (B ? B.x : S.x).slice().sort((x, y) => String(x.t).localeCompare(String(y.t)));
  const xp = B ? B.xp : T.xp, net = B ? B.net : T.net;
  return `<section class="cp-x" aria-label="${B ? 'ההוצאות של ' + esc(B.c) : 'ההוצאות שלי'}">${form}
    <h2 class="cp-xh">${B ? 'ההוצאות של ' + esc(B.c) : 'ההוצאות שלי'}</h2>
    ${list.length ? `<div class="cp-xl">${list.map(xItemHTML).join('')}</div>` : `<div class="small muted">עוד לא נרשמו הוצאות היום</div>`}
    <div class="cp-sum cp-sum2"><div><span>סה״כ הוצאות</span><b${B ? '' : ' id="cp-s-xp"'}>${fmt(xp)} ₪</b></div><div class="g"><span>נטו למסירה</span><b${B ? '' : ' id="cp-s-net"'}>${fmt(net)} ₪</b></div></div></section>`;
}
// הוצאה ברשימה: הגובה — ״עריכת הוצאה״ / ״מחיקת הוצאה״ (בקשה לאישור המנהל; המקור נשאר בחישוב עד ״בדקתי״);
// המנהל (בדף הכללי) — ״עריכה״ / ״מחיקה״ ישירות, ובקשות של גובים עם ״בדקתי״ (אישור סופי) ו״דחה״
function xItemHTML(x) {
  const R = S.xr && S.xr.key === x._k ? S.xr : null, busy = x.pending || x.req;
  const acts = x.pending ? '' : ALL
    ? `<span class="cp-xacts"><button type="button" class="btn plain sm" data-xedit="${esc(x._k)}">עריכה</button><button type="button" class="btn plain sm cp-delb" data-xdel="${esc(x._k)}">מחיקה</button></span>`
    : busy ? '' : `<span class="cp-xacts"><button type="button" class="btn plain sm" data-xre="${esc(x._k)}">עריכת הוצאה</button><button type="button" class="btn plain sm cp-delb" data-xrd="${esc(x._k)}">מחיקת הוצאה</button></span>`;
  const st = !ALL && x.req ? `<span class="cp-xw" role="status">ממתין לאישור המנהל — ${x.req === 'del' ? 'בקשת מחיקה' : `תיקון ל${esc(x.reqN || '')} ${fmt(x.reqA)} ₪`}</span>`
    : !ALL && x.rej ? `<span class="cp-xw cp-rej" role="status">הבקשה נדחתה — ההוצאה נשארת כמו שהייתה</span>` : '';
  const pend = ALL ? (S.xpend.get(x._k) || []).map(p => { const b = p.before || {}, a = p.after || {};
    const side = p.kind === 'xreq' ? `<span class="cp-xside"><span>קודם: <b>${esc(b.n)} ${fmt(b.a)} ₪</b>${b.t ? ' · ' + esc(b.t) : ''}</span><span>מבוקש: <b>${esc(a.n)} ${fmt(a.a)} ₪</b>${a.t ? ' · ' + esc(a.t) : ''}</span></span>` : p.kind === 'xdel' ? `<span class="cp-xside"><span>למחיקה: <b>${esc(b.n)} ${fmt(b.a)} ₪</b></span></span>` : '';
    return `<div class="cp-pend cp-xpend" data-cev="${p.id}"><span class="pill warn">ממתין לבדיקה</span><span class="small"><span class="num">${esc(p.hh)}</span> · ${esc(p.text)}</span>${side}<span class="cp-pb"><button type="button" class="btn sm" data-seen="${p.id}">בדקתי</button>${p.kind === 'xreq' || p.kind === 'xdel' ? `<button type="button" class="btn ghost sm" data-dec="${p.id}" data-ok="">דחה</button>` : ''}</span></div>`; }).join('') : '';
  const form = !R ? '' : R.mode === 'del'
    ? `<div class="cp-xrf cp-del"><span>${ALL ? 'למחוק' : 'לבקש מהמנהל למחוק'} את הוצאת <b>${esc(x.n)}</b> בסך <b class="num">${fmt(x.a)} ₪</b>?</span><div class="row"><button type="button" class="btn danger sm" data-xrsend>${ALL ? 'מחק הוצאה' : 'שלח בקשת מחיקה'}</button><button type="button" class="btn ghost sm" data-xrno>ביטול</button></div></div>`
    : `<div class="cp-xrf"><div class="cp-xr3"><label class="small">סכום בש״ח<input class="in num" id="cp-xr-a" inputmode="decimal" value="${esc(R.a)}"></label><label class="small">תיאור<input class="in" id="cp-xr-n" maxlength="80" value="${esc(R.n)}"></label><label class="small">שעה<input class="in num" id="cp-xr-t" inputmode="numeric" maxlength="5" value="${esc(R.t)}"></label></div>${R.err ? `<div class="cp-err" role="alert">${esc(R.err)}</div>` : ''}<div class="row"><button type="button" class="btn sm" data-xrsend>שלח לאישור המנהל</button><button type="button" class="btn ghost sm" data-xrno>ביטול</button></div></div>`;
  return `<div class="cp-xi${x.pending ? ' pend' : ''}${x.req ? ' req' : ''}" data-xk="${esc(x._k)}"><span class="num">${esc(x.t)}</span><span class="cp-xd">${esc(x.n)}${x.pending ? ' <small>ממתינה לסנכרון</small>' : ''}</span><b class="num">${fmt(x.a)} ₪</b>${acts}${st}${pend}${form}</div>`;
}
function xrSend() {
  const R = S.xr; if (!R) return; const x = S.x.find(y => y._k === R.key); if (!x) { S.xr = null; return render(); }
  if (R.mode === 'del') { S.xr = null; return push(ALL ? { op: 'expDel', key: x._k } : { op: 'expDelReq', xk: x._k }); }
  const a = r2(num($('#cp-xr-a').value)), n = $('#cp-xr-n').value.trim(), tr = $('#cp-xr-t').value.trim(), t = tr ? normTime(tr) : '';
  R.a = $('#cp-xr-a').value; R.n = n; R.t = tr;
  if (!(a > 0)) { R.err = 'כתוב את סכום ההוצאה בש״ח'; return render(); } if (!n) { R.err = 'כתוב תיאור להוצאה'; return render(); } if (tr && !t) { R.err = 'כתוב שעה בפורמט 24 שעות, למשל 13:30'; return render(); }
  if (a === r2(num(x.a)) && n === x.n && t === (x.t || '')) { R.err = 'לא שונה דבר'; return render(); }
  S.xr = null; push({ op: 'expReq', xk: x._k, a, n, t });
}
function saveExpense() {
  const a = r2(num(S.xd.a)), n = String(S.xd.n || '').trim();
  if (!S.xd.a && !n && S.xlast && Date.now() - S.xlast < 1500) return; // לחיצה כפולה על ״שמור הוצאה״ — ההוצאה כבר נשמרה פעם אחת
  S.xmsg = '';
  if (!(a > 0)) { S.xerr = 'כתוב את סכום ההוצאה בש״ח, למשל 60'; render(); return focusX('cp-xa'); }
  if (!n) { S.xerr = 'כתוב תיאור להוצאה, למשל דלק או חניה'; render(); return focusX('cp-xn'); }
  S.xerr = ''; S.xd = { a: '', n: '' }; // השדות מתנקים והטופס נשאר פתוח — אפשר להזין הוצאה נוספת ברצף
  S.xmsg = `שומר הוצאה: ${n} ${fmt(a)} ₪…`;
  S.xlast = Date.now();
  if (S.xe) { const k = S.xe; S.xe = null; S.xf = false; S.xmsg = ''; push({ op: 'expEdit', key: k, a, n, t: S.xd.t }); return; }
  push({ op: 'expense', a, n, t: hhNow(), ...(ALL ? { c: S.xf } : {}) });
  focusX('cp-xa');
}
const focusX = (id) => { const i = document.getElementById(id); if (i) i.focus(); };
const HN = { n: 'שם', p: 'טלפון', a: 'סכום צפוי', g: 'נגבה בפועל', ga: 'נגבה בפועל', t: 'שעה', c: 'גובה', s: 'סטטוס', by: 'אסף בפועל', h: 'קושי' };
async function histAll(k) {
  const W = encodeURIComponent(WID);
  const [ev, au] = await Promise.all([fetch(`/api/cev/row?work=${W}&key=${encodeURIComponent(k)}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : []), fetch(`/api/accounts/${W}/history`, { cache: 'no-store' }).then(r => r.ok ? r.json() : [])]);
  const hh = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
  const desk = (au || []).filter(h => h.item === k && !/דף הגבייה/.test(h.user_name || '')).map(h => { const b = JSON.parse(h.before || '{}'), a = JSON.parse(h.after || '{}');
    const t = a._t || Object.keys(a).filter(x => x !== '_e' && String(b[x] ?? '') !== String(a[x] ?? '')).map(x => `${HN[x] || x}: ${b[x] === '' || b[x] == null ? '—' : b[x]} ← ${a[x] === '' || a[x] == null ? '—' : a[x]}`).join(' · ');
    return { at: h.at, hh: hh(h.at), text: (h.user_name || '') + ': ' + t, status: '' }; });
  return (ev || []).map(x => ({ at: x.at, hh: x.hh, text: x.text, status: x.kind === 'req' || x.kind === 'delreq' ? x.status : '' })).concat(desk).sort((p, q) => p.at - q.at);
}
// ״PDF מעודכן״ מהדף הכללי: תמיד מהנתונים האחרונים שנשמרו בשרת — אותו דוח יומי כמו באיסוף יום (תאריך הדוח ושעת ההפקה)
async function allPdf(btn) {
  btn.disabled = true; status('', 'מכין PDF מעודכן…');
  try {
    const [D, P, LB] = await Promise.all([import('/js/features/work-day-pdf.js'), import('/js/features/work-tools-pdf.js'), import('/js/features/loans-box.js')]);
    const r = await fetch('/api/accounts/' + encodeURIComponent(WID), { cache: 'no-store' }); const src = await r.json(); if (!r.ok) throw new Error(src.error || 'שגיאה');
    if (!document.getElementById('dr-css')) { const st = document.createElement('style'); st.id = 'dr-css'; st.textContent = D.DR_CSS; document.head.appendChild(st); }
    const a = { kind: 'work', date: src.date, entries: (src.entries || []).filter(e => e && (e.n || e.a)), expenses: (src.expenses || []).filter(x => x && (x.n || x.a)), loans: LB.givenOf ? LB.givenOf(src) : [] }, at = Date.now();
    await P.sharePdf(D.dayReportHTML(a, { at }), a, D.dayReportText(a, at), $('#cp-pdfbox'), btn);
    status('ok', 'ה-PDF מוכן ✓');
  } catch (e) { status('err', 'לא הצלחנו להכין PDF: ' + (e.message || e)); } finally { btn.disabled = false; }
}
// ---- ״הוסף את הגבייה שלי למסך הבית״ ----
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/i.test(navigator.userAgent);
const standalone = () => !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
const wday = (iso) => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long' }); } catch { return ''; } };
let installEv = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEv = e; if (S.home) render(); });
// בלי חיבור: אם הדף המוצג הוא של יום קודם — לא רושמים עליו; אם עוד אין נתונים — הודעה ברורה
function offlineMark() {
  S.offline = true;
  if (!S.es.length && !S.date) { S.state = 'err'; S.err = 'אין חיבור לעדכון דף הגבייה. נסה שוב כשיש קליטה.'; return render(); }
  if ((S.perm || ALL === 'today') && S.date && S.date !== todayClient()) { S.stale = true; S.edit = null; S.xf = false; S.xr = null; }
  render(); status('wait', 'אין חיבור לעדכון דף הגבייה');
}
function permHead() { // שם וסמל לקיצור במסך הבית (לפי הגובה), ומניפסט עם כתובת קבועה
  if (document.getElementById('cp-mf')) return;
  const l = document.createElement('link'); l.rel = 'manifest'; l.id = 'cp-mf'; l.href = '/api/public/coll/' + encodeURIComponent(tok) + '/manifest'; document.head.appendChild(l);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
function homeHTML() {
  if (standalone()) return '';
  const NM = ALL ? 'האיסוף הכללי' : 'הגבייה שלי';
  const btn = `<button type="button" class="btn ghost cp-homeb" data-home aria-expanded="${S.home}">＋ הוסף את ${NM} למסך הבית</button>`;
  if (!S.home || !(S.perm || ALL)) return btn;
  const steps = isIOS()
    ? `<ol><li>אם הדף נפתח מתוך וואטסאפ — לחץ על ⋯ ובחר ״פתח ב-Safari״.</li><li>ב-Safari לחץ על כפתור <b>השיתוף</b> (ריבוע עם חץ למעלה).</li><li>בחר <b>״הוסף למסך הבית״</b> — השם ״הגבייה שלי״ והסמל של התוכנה כבר מופיעים — ולחץ <b>״הוסף״</b>.</li></ol>`
    : isAndroid()
      ? (installEv ? `<button type="button" class="btn" data-install>התקן את ״הגבייה שלי״</button>` : `<ol><li>ב-Chrome לחץ על התפריט <b>⋮</b> (למעלה).</li><li>בחר <b>״הוספה למסך הבית״</b> או <b>״התקנת אפליקציה״</b>.</li><li>אשר — הסמל ״הגבייה שלי״ יופיע במסך הבית.</li></ol>`)
      : `<p>בטלפון: פתח את הקישור הזה וב-Safari בחר ״שיתוף״ ← ״הוסף למסך הבית״ (אייפון), או בתפריט ⋮ ״הוספה למסך הבית״ (אנדרואיד).</p>`;
  return `<section class="cp-home" aria-label="הוספה למסך הבית"><b>הוסף פעם אחת — ובכל יום לחיצה על הסמל תפתח את הגבייה שלך להיום</b>${steps}<button type="button" class="btn plain sm" data-homex>סגור</button></section>`;
}
async function goHome() {
  if (ALL && ALL !== 'today') { location.href = '/coll.html?all=today&add=1'; return; }
  if (S.perm || ALL) { S.home = !S.home; return render(); }
  try { const r = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/home', { method: 'POST' }); const j = await r.json(); if (r.ok && j.url) { location.href = j.url + '&add=1'; return; } status('err', (j && j.error) || 'לא הצלחנו להכין את הקישור'); }
  catch { status('wait', 'אין חיבור — נסה שוב כשיש קליטה'); }
}
// ״＋ הוסף לקוח להיום״ (מנהל): שורה חדשה אצל הגובה שנבחר — נשמרת מיד ומופיעה בדף של הגובה
function addHTML() {
  const A = S.add; if (!ALL || !A) return '';
  return `<form class="cp-ed cp-col cp-addf" id="cp-addf" novalidate><b>הוספת לקוח לאיסוף של ${esc(dmy(S.date))}</b><div class="cp-xr">
    <label class="small">שם הלקוח<input class="in" id="cp-ad-n" value="${esc(A.n)}" autocomplete="off"></label><label class="small">סכום לאיסוף<input class="in num" id="cp-ad-a" inputmode="decimal" value="${esc(A.a)}"></label>
    <label class="small">שעה<input class="in num" id="cp-ad-t" inputmode="numeric" maxlength="5" placeholder="למשל 16:00" value="${esc(A.t)}"></label><label class="small">טלפון<input class="in num" id="cp-ad-p" type="tel" value="${esc(A.p)}"></label>
    <label class="small">גובה<select class="in" id="cp-ad-c"><option value="">— בחר גובה —</option>${collList().map(c => `<option value="${esc(c)}"${collKey(c) === collKey(A.c) ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label></div>
    ${A.err ? `<div class="note err small" role="alert">${esc(A.err)}</div>` : ''}<div class="row"><button type="submit" class="btn" data-addok>הוסף</button><button type="button" class="btn ghost" data-addno>ביטול</button></div></form>`;
}
function addCommit() {
  const A = S.add; if (!A) return; const v = (id) => ($('#' + id) || {}).value || '';
  A.n = v('cp-ad-n').replace(/\s+/g, ' ').trim(); A.a = v('cp-ad-a').trim(); A.t = v('cp-ad-t').trim(); A.p = v('cp-ad-p').trim(); A.c = v('cp-ad-c');
  const a = r2(num(A.a)), t = A.t ? normTime(A.t) : '';
  A.err = !A.n ? 'כתוב את שם הלקוח' : !(a > 0) ? 'כתוב סכום לאיסוף, למשל 500' : A.t && !t ? 'כתוב שעה בפורמט 24 שעות, למשל 16:00' : !A.c ? 'בחר גובה' : '';
  if (A.err) return render();
  S.add = null; push({ op: 'add', n: A.n, a, t, p: A.p, c: A.c }); // הטופס נסגר מיד — לחיצה כפולה לא מוסיפה פעמיים
}
const baseOf = (e) => e ? { a: String(r2(num(e.a))), g: String(gotOf(e)), t: e.t || '', n: e.n || '', p: e.p || '', c: cleanColl(e.c) || '' } : {};
// רשימת הגובים לבחירה (העברה / הוספת לקוח): הגובים הפעילים + מי שכבר מופיע ברשימה של היום
const collList = () => { const m = new Map(); for (const c of [...S.colls, ...S.es.map(e => cleanColl(e.c))]) { const k = collKey(c); if (c && k && !m.has(k)) m.set(k, c); } return [...m.values()].sort((a, b) => a.localeCompare(b, 'he')); };
const collOpts = (cur) => `${cur ? '' : '<option value="" selected>— ללא גובה —</option>'}${collList().map(c => `<option value="${esc(c)}"${collKey(c) === collKey(cur) ? ' selected' : ''}>${esc(c)}</option>`).join('')}`;
function push(op) {
  if (S.ro && !ALL) { status('err', 'זה קישור של יום שעבר — לצפייה בלבד. לתיקון פנה למשרד.'); return; }
  if (S.stale) { status('err', `אין חיבור לעדכון דף הגבייה — הדף המוצג הוא של ${dmy(S.date)}, אי אפשר לרשום עליו. נסה שוב כשיש קליטה.`); return; }
  if (S.perm) op.date = S.date; if (op.key && !op.base && (ALL || op.op === 'mark' || op.op === 'unmark')) op.base = ALL ? baseOf(ent(op.key)) : { g: String(gotOf(ent(op.key) || {})) }; op.opId = uid(); S.q.push(op); saveQ(); applyLocal(op); render(); flush(); }

let retryT = null;
// פעולה שהשרת דחה (למשל היום התחלף בזמן שלא היה חיבור, או שהשורה הועברה) — לא נעלמת בשקט: הודעה קבועה עד שנסגרת
const OPN = { mark: 'סימון ״נאסף״', unmark: 'ביטול ״נאסף״', partial: 'גבייה חלקית', over: 'נגבה יותר', time: 'שינוי שעה', set: 'עריכה', expense: 'הוצאה', amountReq: 'בקשה לשינוי סכום', delReq: 'בקשת מחיקה', add: 'הוספת לקוח', del: 'מחיקה' };
function lost(op, msg) {
  let box = document.getElementById('cp-lost'); if (!box) { box = document.createElement('div'); box.id = 'cp-lost'; box.setAttribute('role', 'alert'); box.className = 'note err'; box.style.cssText = 'position:sticky;top:0;z-index:30;margin:8px 0'; const r = document.getElementById('cp'); r.parentNode.insertBefore(box, r); }
  const e = op.key ? ent(op.key) : null, who = (e && e.n) || op.n || '';
  const d = document.createElement('div'); d.className = 'cp-lost-i'; d.innerHTML = `<b>לא נשמר:</b> ${esc(OPN[op.op] || 'פעולה')}${who ? ' · ' + esc(who) : ''}${op.v != null ? ' · ' + esc(fmt(op.v)) + ' ₪' : op.a != null ? ' · ' + esc(fmt(op.a)) + ' ₪' : ''} — ${esc(msg)} <button type="button" class="btn ghost sm" data-lostx>הבנתי</button>`;
  d.querySelector('[data-lostx]').onclick = () => { d.remove(); if (!box.children.length) box.remove(); };
  box.appendChild(d);
}
let tapT = new Map(); // לחיצה כפולה מהירה על אותה תיבה לא מבטלת את הסימון
async function flush() {
  if (S.busy) return; S.busy = true;
  try {
    while (S.q.length) {
      const op = S.q[0]; status('', 'שומר…');
      let r, j = null;
      const [url, body] = opReq(op);
      try { r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); try { j = await r.json(); } catch { /* */ } }
      catch { status('wait', 'ממתינה לסנכרון — אין חיבור. הפעולה נשמרה בטלפון ותישלח פעם אחת כשהחיבור יחזור'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      if (r.status >= 500) { status('wait', 'ממתינה לסנכרון — השרת לא זמין. ננסה שוב'); clearTimeout(retryT); retryT = setTimeout(flush, 8000); return; }
      S.q.shift(); saveQ();
      if (r.status === 401 && ALL) { status('err', 'צריך להתחבר כמנהל — הפעולה לא נשמרה'); S.state = 'err'; S.err = 'login'; render(); return; }
      if (!r.ok) { lost(op, (j && j.error) || 'שגיאה'); status('err', (r.status === 409 ? '' : 'לא נשמר: ') + ((j && j.error) || 'שגיאה')); await load(true); return; }
      if (op.op === 'expense' && j && j.expense) { S.x = S.x.filter(x => x._op !== op.opId && x._k !== j.expense._k).concat([j.expense]); S.xmsg = `ההוצאה נשמרה ✓ — ${j.expense.n} ${fmt(j.expense.a)} ₪`; }
      if (j && j.entry) { const e = ent(j.entry._k); if (e && !S.q.some(x => x.key === e._k)) Object.keys(e).forEach(k => { if (!(k in j.entry)) delete e[k]; }), Object.assign(e, j.entry); }
    }
    status('ok', 'נשמר ✓'); if (ALL) await load(true); else { render(); load(true); }
  } finally { S.busy = false; }
}
// הדף הכללי (מנהל) עובד מול אותה רשומת גבייה דרך הפעולות הקיימות של המנהל; דף הגובה — דרך הקישור שלו
function opReq(op) {
  if (!ALL) return ['/api/public/coll/' + encodeURIComponent(tok) + '/op', op];
  const W = encodeURIComponent(WID), b = { opId: op.opId }, E = `/api/accounts/${W}/entry`, B = op.base || {};
  switch (op.op) {
    case 'mark': return [`/api/accounts/${W}/mark`, { ...b, key: op.key, s: GOT, ga: '', base: { g: B.g } }];
    case 'unmark': return [`/api/accounts/${W}/mark`, { ...b, key: op.key, s: '', ga: '', base: { g: B.g } }];
    case 'partial': case 'over': return [E, { ...b, key: op.key, set: { g: op.v }, base: { g: B.g } }];
    case 'time': return [E, { ...b, key: op.key, set: { t: op.v }, base: { t: B.t } }];
    case 'set': return [E, { ...b, key: op.key, set: op.set, base: Object.fromEntries(Object.keys(op.set).map(k => [k, B[k]])) }];
    case 'del': return [`/api/accounts/${W}/del-entry`, { ...b, key: op.key }];
    case 'add': return [`/api/accounts/${W}/add-entry`, { ...b, n: op.n, a: op.a, c: op.c, t: op.t || '', p: op.p || '' }];
    case 'expense': return ['/api/day-expense', { ...b, date: S.date, c: op.c, a: op.a, n: op.n, workId: WID }];
    case 'expEdit': return ['/api/day-expense/edit', { ...b, date: S.date, key: op.key, a: op.a, n: op.n, ...(op.t !== undefined ? { t: normTime(op.t) || '' } : {}) }];
    case 'expDel': return ['/api/day-expense/remove', { ...b, date: S.date, key: op.key }];
    default: return [E, { ...b, key: op.key, set: {} }];
  }
}
async function loadAll(silent) {
  let r, a, cv = { items: [] };
  try {
    if (ALL === 'today') { // הקיצור הקבוע ״איסוף כללי״: מה שפורסם להיום לפי שעון ישראל
      const t = await fetch('/api/work-today', { cache: 'no-store', credentials: 'same-origin' }); const tj = await t.json().catch(() => ({}));
      if (t.status === 401 || t.status === 403) { S.state = 'err'; S.err = 'login'; return render(); }
      if (!tj.id) { S.state = 'on'; S.unpub = true; S.date = tj.date || todayClient(); S.es = []; S.x = []; S.offline = S.stale = false; WID = ''; document.title = 'איסוף כללי · ' + dmy(S.date); return render(); }
      if (WID !== tj.id) { S.edit = null; S.hist = null; S.xf = false; S.xr = null; } WID = tj.id;
    }
    S.unpub = false;
    r = await fetch('/api/accounts/' + encodeURIComponent(WID), { cache: 'no-store', credentials: 'same-origin' }); a = await r.json().catch(() => null);
    if (r.ok) { const r2_ = await fetch('/api/cev?work=' + encodeURIComponent(WID) + '&limit=300', { cache: 'no-store', credentials: 'same-origin' }); if (r2_.ok) cv = await r2_.json(); }
  } catch { offlineMark(); return; }
  S.offline = S.stale = false;
  if (r.status === 401 || r.status === 403) { S.state = 'err'; S.err = 'login'; return render(); }
  if (!r.ok || !a || a.kind !== 'work') { S.state = 'err'; S.err = (a && a.error) || 'רשימת האיסוף לא נמצאה'; return render(); }
  S.state = 'on'; S.c = 'איסוף כללי'; S.date = a.date;
  try { S.mn = await mnLoad(S.date); } catch { S.mn = S.mn || []; }
  // כפתורי מנהל (״העבר לגובה אחר״) — רק למנהל מחובר; השרת בודק שוב בכל פעולה
  if (S.mgr === undefined) { S.mgr = false; fetch('/api/me', { cache: 'no-store', credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).then(j => { S.mgr = !!(j && j.can && j.can.finance); S.owner = !!(j && j.can && j.can.addEntry); if (S.mgr) render(); }).catch(() => { S.mgr = undefined; }); }
  if (!S.colls.length) fetch('/api/collectors', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).then(L => { if (Array.isArray(L) && L.length) { S.colls = L.map(cleanColl).filter(Boolean); if (S.add || S.edit || S.owner) render(); } }).catch(() => {});
  S.es = (a.entries || []).filter(e => e && (e.n || num(e.a))).map(e => ({ ...e, c: cleanColl(e.c), t: normTime(e.t) || '', s: normStatus(e.s) || '' }));
  S.x = (a.expenses || []).filter(x => x && (x.n || num(x.a))).map(x => ({ _k: x._k, n: x.n || '', a: r2(num(x.a)), t: x.t || '', c: cleanColl(x.c) }));
  S.order = new Map(S.es.map((e, i) => [e._k, i]));
  S.pend = new Map(); S.xpend = new Map();
  (cv.items || []).slice().reverse().forEach(x => { if (x.seen || !x.key || ['approve', 'reject', 'delok', 'delno', 'time', 'xok', 'xno'].includes(x.kind)) return; if (['req', 'delreq', 'xreq', 'xdel'].includes(x.kind) && x.status !== 'pending') return; const m = ['exp', 'xreq', 'xdel'].includes(x.kind) ? S.xpend : S.pend; if (!m.has(x.key)) m.set(x.key, []); m.get(x.key).push(x); });
  document.title = 'איסוף כללי · ' + dmy(a.date);
  S.q = loadQ(); S.q.forEach(applyLocal);
  try { const j = await cfgLoad(S.date); if (j) cfgCss(); if (j) S.cfg = { list: j.list || [], hidden: j.hidden || [], all: j.all || [] }; } catch { /* בלי חיבור — נשארת ההגדרה האחרונה */ }
  render(); if (S.q.length) flush(); else if (!silent) status('', '');
}
async function load(silent) {
  if (ALL) return loadAll(silent);
  if (!tok) { S.state = 'err'; S.err = 'הקישור לא שלם. פתח אותו שוב מהקובץ או מההודעה.'; return render(); }
  if (STANDALONE && !QS.get('k')) { // אייקון ישן שנשמר מקישור של יום מסוים — עוברים לכניסה הקבועה של הגובה (נפתחת תמיד להיום)
    try { const h = await fetch('/api/public/coll/' + encodeURIComponent(tok) + '/home', { method: 'POST' }); const hj = await h.json(); if (h.ok && hj.url) { location.replace(hj.url); return; } }
    catch { S.state = 'err'; S.err = 'אין חיבור לעדכון דף הגבייה. נסה שוב כשיש קליטה.'; return render(); }
  }
  let r, j;
  try { r = await fetch('/api/public/coll/' + encodeURIComponent(tok), { cache: 'no-store' }); j = await r.json(); }
  catch { offlineMark(); return; }
  if (!r.ok) { S.state = 'err'; S.err = (j && j.error) || 'הקישור לא תקף'; return render(); }
  const dayChanged = S.date && S.date !== j.date; if (dayChanged) { S.edit = null; S.hist = null; S.xf = false; }
  S.mev = j.mev || [];
  S.ro = !!j.ro; S.state = 'on'; S.perm = !!j.perm; S.published = j.published !== false; S.offline = S.stale = false; S.c = j.c; S.date = j.date; permHead(); S.es = j.entries; S.x = j.exp || []; S.loans = j.loans || []; S.order = new Map(j.entries.map((e, i) => [e._k, i]));
  document.title = (S.perm ? 'הגבייה שלי · ' : 'דף הגבייה · ') + j.c;
  S.q = loadQ(); S.q.forEach(applyLocal); // פעולות שעוד לא נשמרו — מוצגות מיד
  render(); if (S.q.length) flush(); else if (!silent) status('', '');
}
function startEdit(key, f) { const e = ent(key); if (!e) return; S.hist = null; if (ALL && f === 'a') f = 'm'; S.edit = { key, f, v: f === 'a' ? '' : f === 'p' ? (e.s === GOT ? String(gotOf(e)) : '') : f === 'o' ? (e.s === GOT && gotOf(e) > num(e.a) ? String(gotOf(e)) : '') : (e.t || ''), r: '', err: '' }; if (f === 'p') S.edit.calc = calcTxt(e, S.edit.v); if (f === 'o') S.edit.calc = overTxt(e, S.edit.v); render(); }
const overTxt = (e, v) => { const g = r2(num(v)), a = r2(num(e.a)); if (!String(v).trim()) return `כתוב את מלוא הסכום שהתקבל בתשלום הזה (מתוכנן ${fmt(a)} ₪)`; if (!(g > 0)) return 'הסכום לא מובן'; if (g === a) return 'זה בדיוק הסכום המתוכנן — סמן ✓ ״נאסף״'; if (g < a) return 'נמוך מהמתוכנן — השתמש ב״נגבה חלקית״'; return `נגבה בפועל ${fmt(g)} ₪ · שולם מעבר למתוכנן ${fmt(r2(g - a))} ₪`; };
const calcTxt = (e, v) => { const g = r2(num(v)), a = r2(num(e.a)); if (!String(v).trim()) return 'כתוב כמה התקבל מהלקוח'; if (!(g > 0)) return 'הסכום לא מובן'; if (g > a) return 'גבוה מהמתוכנן — אם הלקוח שילם יותר, שלח ״בקשה לשינוי סכום״'; return g === a ? 'נגבה במלואו' : `נגבה בפועל ${fmt(g)} ₪ · נותר לגבייה ${fmt(r2(a - g))} ₪`; };
function commitEdit() {
  const E = S.edit; if (!E) return; const i = $('#cp-in'); const v = i ? i.value.trim() : E.v; const e = ent(E.key);
  if (E.f === 'a') { const a = r2(num(v)), rs = ($('#cp-rs') || {}).value || ''; E.v = v; E.r = rs; if (!(a > 0)) { E.err = 'כתוב את הסכום המבוקש, למשל 400'; return render(); } if (a === r2(num(e.a))) { E.err = 'זה כבר הסכום המתוכנן'; return render(); } if (!rs.trim()) { E.err = 'כתוב סיבה לבקשה'; return render(); } S.edit = null; push({ key: E.key, op: 'amountReq', v: a, reason: rs.trim() }); }
  else if (E.f === 'm' || E.f === 'full') {
    const val = (id) => { const i = $('#' + id); return i ? i.value.trim() : null; };
    const cur = { a: val('cp-in-a'), g: val('cp-in-g'), t: val('cp-in-t'), n: val('cp-in-n'), p: val('cp-in-p'), c: val('cp-in-c') }, B = baseOf(e), set = {};
    if (cur.a != null) { const v = r2(num(cur.a)); if (cur.a === '' || !(v >= 0) || !/\d/.test(cur.a)) { E.err = 'הסכום הצפוי לא מובן'; E.va = cur.a; E.vg = cur.g; return render(); } if (String(v) !== B.a) set.a = v; }
    if (cur.g != null) { const v = cur.g === '' ? 0 : r2(num(cur.g)); if (!(v >= 0) || (cur.g !== '' && !/\d/.test(cur.g))) { E.err = 'הסכום שנגבה לא מובן'; E.va = cur.a; E.vg = cur.g; return render(); } if (String(v) !== B.g) set.g = v; }
    if (cur.t != null) { const t = cur.t ? normTime(cur.t) : ''; if (cur.t && !t) { E.err = 'כתוב שעה בפורמט 24 שעות, למשל 09:30'; return render(); } if (t !== B.t) set.t = t; }
    if (cur.n != null) { if (!cur.n) { E.err = 'שם הלקוח לא יכול להיות ריק'; return render(); } if (cur.n !== B.n) set.n = cur.n; }
    if (cur.p != null && cur.p !== B.p) set.p = cur.p;
    if (cur.c != null && collKey(cur.c) !== collKey(B.c)) set.c = cur.c;
    S.edit = null; if (!Object.keys(set).length) return render(); push({ key: E.key, op: 'set', set, base: B });
  }
  else if (E.f === 'dd') { S.edit = null; if (gotOf(e) > 0) { status('err', `בשורה הזו כבר נגבו ${fmt(gotOf(e))} ₪ — אי אפשר למחוק מהגבייה של היום`); return render(); } push({ key: E.key, op: 'del' }); }
  else if (E.f === 'd') { S.edit = null; if (gotOf(e) > 0) { status('err', 'כבר נגבה כסף בשורה הזו — אי אפשר לבקש מחיקה'); return render(); } push({ key: E.key, op: 'delReq' }); }
  else if (E.f === 'o') { const g = r2(num(v)), a = r2(num(e.a)); E.v = v; if (!(g > a)) { E.err = !(g > 0) ? 'כתוב כמה נגבה בפועל, למשל ' + fmt(a + 200) : g === a ? 'זה בדיוק הסכום המתוכנן — סמן ✓ ״נאסף״' : 'הסכום נמוך מהמתוכנן — השתמש ב״נגבה חלקית״'; return render(); } S.edit = null; if (e.s === GOT && gotOf(e) === g) return render(); push({ key: E.key, op: 'over', v: g }); }
  else if (E.f === 'p') { const g = r2(num(v)), a = r2(num(e.a)); E.v = v; if (!(g > 0) || g > a) { E.err = g > a ? 'הסכום גבוה מהמתוכנן. אם הלקוח שילם יותר — שלח ״בקשה לשינוי סכום״ (לחיצה על הסכום)' : 'כתוב כמה נגבה בפועל'; return render(); } S.edit = null; if (e.s === GOT && gotOf(e) === g) return render(); push({ key: E.key, op: 'partial', v: g }); }
  else { const t = v ? normTime(v) : ''; if (v && !t) { E.v = v; E.err = 'כתוב שעה בפורמט 24 שעות, למשל 09:30'; return render(); } S.edit = null; if (t !== (e.t || '')) push({ key: E.key, op: 'time', v: t }); else render(); }
}
document.addEventListener('click', (ev) => {
  if (ev.target.closest('[data-bell]')) { S.bell = !S.bell; render(); return; }
  const ms = ev.target.closest('[data-mshow]'); if (ms) { mevShow(ms.dataset.mshow); return; }
  const mn = ev.target.closest('[data-mseen]'); if (mn) { mevSeen(mn.dataset.mseen); return; }
  if (ev.target.closest('[data-npush]')) { enablePush(); return; }
  if (ev.target.closest('[data-home]')) { goHome(); return; }
  if (ev.target.closest('[data-homex]')) { S.home = false; render(); return; }
  if (ev.target.closest('[data-install]') && installEv) { installEv.prompt(); installEv.userChoice.finally(() => { installEv = null; S.home = false; render(); }); }
});
document.addEventListener('submit', (ev) => { if (ev.target.id === 'cp-xf') { ev.preventDefault(); saveExpense(); } if (ev.target.id === 'cp-addf') { ev.preventDefault(); addCommit(); } });
document.addEventListener('click', (ev) => {
  const xo = ev.target.closest('[data-xopen]'); if (xo) { S.xf = ALL ? xo.dataset.xopen : true; S.xe = null; S.xd = { a: '', n: '' }; S.xerr = ''; S.xmsg = ''; render(); return focusX('cp-xa'); }
  if (ev.target.closest('[data-xclose]')) { S.xf = false; S.xe = null; S.xerr = ''; S.xmsg = ''; render(); return; }
  const xre = ev.target.closest('[data-xre]'); if (xre) { const x = S.x.find(y => y._k === xre.dataset.xre); if (!x) return; S.xr = { key: x._k, mode: 'edit', a: String(x.a), n: x.n, t: x.t || '', err: '' }; render(); return focusX('cp-xr-a'); }
  const xrd = ev.target.closest('[data-xrd]') || ev.target.closest('[data-xdel]'); if (xrd) { S.xr = { key: xrd.dataset.xrd || xrd.dataset.xdel, mode: 'del' }; return render(); }
  if (ev.target.closest('[data-xrsend]')) return xrSend();
  if (ev.target.closest('[data-xrno]')) { S.xr = null; return render(); }
  const xe = ev.target.closest('[data-xedit]'); if (xe) { const x = S.x.find(y => y._k === xe.dataset.xedit); if (!x) return; S.xf = x.c || NOC; S.xe = x._k; S.xd = { a: String(x.a), n: x.n, t: x.t || '' }; S.xerr = ''; S.xmsg = ''; render(); return focusX('cp-xa'); }
  const sn = ev.target.closest('[data-seen]'); if (sn) { sn.disabled = true; fetch('/api/cev/' + sn.dataset.seen + '/seen', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' }).then(() => load(true)).catch(() => { sn.disabled = false; status('wait', 'אין חיבור — נסה שוב'); }); return; }
  const dc = ev.target.closest('[data-dec]'); if (dc) { const ok = !!dc.dataset.ok; dc.disabled = true; fetch('/api/cev/' + dc.dataset.dec + '/decide', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approve: ok, opId: uid() }) }).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) status('err', j.error || 'לא בוצע'); else status('ok', j.deleted ? 'המחיקה אושרה ✓' : j.status === 'rejected' ? 'הבקשה נדחתה' : 'אושר ✓'); load(true); }).catch(() => { dc.disabled = false; status('wait', 'אין חיבור — נסה שוב'); }); return; }
  const ef = ev.target.closest('[data-efull]'); if (ef) { S.hist = null; S.edit = { key: ef.dataset.efull, f: 'full', err: '' }; return render(); }
  const edd = ev.target.closest('[data-edd]'); if (edd) { const e = ent(edd.dataset.edd); if (!e || gotOf(e) > 0) return; S.hist = null; S.edit = { key: e._k, f: 'dd', err: '' }; return render(); }
  const km = ev.target.closest('[data-cmenu]'); if (km) { if (!S.owner) return; S.cmenu = S.cmenu === km.dataset.cmenu ? null : km.dataset.cmenu; render(); return; }
  const cm = ev.target.closest('[data-cm]'); if (cm) { if (!S.owner) return; const c = cm.closest('.cp-blk').dataset.c; cmenuAct(c, cm.dataset.cm); return; }
  if (ev.target.closest('[data-cfgopen]')) { if (!S.owner || !S.cfg) return; manageOpen({ cfg: S.cfg, date: S.date, dmy, groupOf, onChange: cfgSet, onAskRemove: cfgAsk }); return; }
  const ac = ev.target.closest('[data-addopen],[data-addc]');
  if (ac) { if (!S.owner) return; addOpen({ work: WID, date: S.date, c: ac.dataset.addc || '', colls: collList(), dmy, onAdded: () => load(true) }); return; }
  if (ev.target.closest('[data-addno]')) { S.add = null; return render(); }
  if (ev.target.closest('[data-addok]')) { ev.preventDefault(); return addCommit(); }
  if (ev.target.closest('[data-allpdf]')) { allPdf(ev.target.closest('[data-allpdf]')); return; }
  const ck = ev.target.closest('[data-ck]'); if (ck) { const e = ent(ck.dataset.ck), t0 = tapT.get(ck.dataset.ck) || 0; if (Date.now() - t0 < 700 && S.q.some(q => q.key === ck.dataset.ck)) return; /* הלחיצה הקודמת עוד נשמרת */ tapT.set(ck.dataset.ck, Date.now()); if (locked(e)) { status('err', LOCK); return; } if (e) push({ key: e._k, op: e.s === GOT ? 'unmark' : 'mark' }); return; }
  const et = ev.target.closest('[data-et]'); if (et) return startEdit(et.dataset.et, 't');
  const ea = ev.target.closest('[data-ea]'); if (ea) return startEdit(ea.dataset.ea, 'a');
  if (ev.target.closest('[data-eok]')) return commitEdit();
  if (ev.target.closest('[data-eno]')) { S.edit = null; render(); return; }
  const ep = ev.target.closest('[data-ep]'); if (ep) return startEdit(ep.dataset.ep, 'p');
  const eo = ev.target.closest('[data-eo]'); if (eo) return startEdit(eo.dataset.eo, 'o');
  const ed0 = ev.target.closest('[data-ed]'); if (ed0) { const e = ent(ed0.dataset.ed); if (!e || gotOf(e) > 0 || e.dreq) return; S.hist = null; S.edit = { key: e._k, f: 'd', v: '', err: '' }; return render(); }
  const eh = ev.target.closest('[data-eh]'); if (eh) { const k = eh.dataset.eh; if (S.hist && S.hist.key === k) { S.hist = null; return render(); } S.edit = null; S.hist = { key: k, items: null }; render();
    (ALL ? histAll(k) : fetch('/api/public/coll/' + encodeURIComponent(tok) + '/hist?key=' + encodeURIComponent(k), { cache: 'no-store' }).then(r => r.json())).then(items => { if (S.hist && S.hist.key === k) { S.hist.items = Array.isArray(items) ? items : []; render(); } }).catch(() => { if (S.hist) { S.hist.items = []; render(); } }); }
});
document.addEventListener('keydown', (ev) => { if (ev.target.id !== 'cp-in') return; if (ev.key === 'Enter') { ev.preventDefault(); commitEdit(); } else if (ev.key === 'Escape') { S.edit = null; render(); } });
// שעה בפורמט 24 שעות: ״0930״ → ״09:30״ בזמן ההקלדה
document.addEventListener('input', (ev) => { if (S.add && /^cp-ad-/.test(ev.target.id)) { S.add[ev.target.id.slice(6)] = ev.target.value; if (ev.target.id === 'cp-ad-t') { const d = ev.target.value.replace(/\D/g, '').slice(0, 4); ev.target.value = S.add.t = d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; } return; } if (ev.target.id === 'cp-xt') { S.xd.t = ev.target.value; return; } if (ev.target.id === 'cp-xa') { S.xd.a = ev.target.value; return; } if (ev.target.id === 'cp-xn') { S.xd.n = ev.target.value; return; } });
document.addEventListener('input', (ev) => { if (ev.target.id === 'cp-in' && S.edit && S.edit.f === 'o') { const c = $('#cp-calc'); if (c) c.textContent = overTxt(ent(S.edit.key) || {}, ev.target.value); return; } if (ev.target.id === 'cp-in' && S.edit && S.edit.f === 'p') { const c = $('#cp-calc'); if (c) c.textContent = calcTxt(ent(S.edit.key) || {}, ev.target.value); return; } if (ev.target.id !== 'cp-in' || !S.edit || S.edit.f !== 't') return; const d = ev.target.value.replace(/\D/g, '').slice(0, 4); ev.target.value = d.length > 2 ? d.slice(0, 2) + ':' + d.slice(2) : d; });
window.addEventListener('online', flush);
setInterval(() => { if (S.q.length) flush(); }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !S.edit && !S.add && !S.q.length) load(true); });
setInterval(() => { if (!document.hidden && !S.edit && !S.add && !S.hist && !S.q.length && !S.busy && !(S.xf && (S.xd.a || S.xd.n))) load(true); }, 30000); // אישור / דחייה של בקשה במשרד מתעדכנים גם בדף הגובה
// עריכה של המשרד (או אישור / דחייה) מופיעה מיד בדף שכבר פתוח: ערוץ עדכונים לרשימה של הגובה הזה בלבד
let es = null, liveT = null;
function live() {
  if (es || (!tok && !ALL) || document.hidden) return;
  try {
    es = new EventSource(ALL ? '/api/events' : '/api/public/coll/' + encodeURIComponent(tok) + '/events');
    es.onmessage = (m) => { if (ALL) { let e = {}; try { e = JSON.parse(m.data); } catch { /* */ } if (e.col === 'mnotes') { mnReload(); return; } if (e.col === 'settings' && e.id === 'coll_page') { cfgLoad(S.date).then(j => { if (j) { S.cfg = { list: j.list || [], hidden: j.hidden || [], all: j.all || [] }; render(); } }).catch(() => {}); return; } if (!(e.col === 'day' || (e.col === 'accounts' && (e.id === WID || (ALL === 'today' && !WID))) || (e.col === 'cev' && (!e.work || e.work === WID)))) return; } clearTimeout(liveT); liveT = setTimeout(() => { if (!S.edit && !S.q.length && !S.busy) load(true); else S.pendingLoad = true; }, 150); };
    es.onerror = () => { if (es && es.readyState === 2) { es = null; setTimeout(live, 3000); } };
  } catch { es = null; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { try { es && es.close(); } catch { /* */ } es = null; } else live(); });
setInterval(() => { if (S.pendingLoad && !S.edit && !S.q.length && !S.busy) { S.pendingLoad = false; load(true); } }, 1000);
// מעבר יום בחצות (שעון ישראל): הדף הפתוח טוען את היום החדש לבד (גם השרת מודיע על כך בערוץ העדכונים)
function msToMidnightIL() { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); const sec = (+p.hour % 24) * 3600 + (+p.minute) * 60 + (+p.second); return (86400 - sec) * 1000 + 1500; }
function atMidnight() { setTimeout(() => { if (S.perm || ALL === 'today') load(true); atMidnight(); }, Math.min(msToMidnightIL(), 6 * 3600e3)); }
atMidnight();
// חזרה לאפליקציה מהרקע / מסך ששוחזר מהמטמון של הדפדפן: בודקים מול השרת מה פורסם להיום
window.addEventListener('pageshow', (e) => { if (e.persisted) load(true); });
window.addEventListener('focus', () => { if ((S.perm || ALL === 'today') && S.date && S.date !== todayClient()) load(true); });
window.addEventListener('online', () => { if (S.stale || S.offline) load(true); });
// לחיצה על התראה כשהדף כבר פתוח — טוענים ומציגים את העדכון
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { const m = e.data || {}; if ((m.type === 'cev-open' || m.type === 'cev-push') && !ALL) { if (m.url && /coll\.html/.test(m.url) && m.url !== location.href) { location.href = m.url; return; } load(true); } });
load().then(() => { live(); pushState(); if (QS.get('mev')) { window.scrollTo(0, 0); const b = document.querySelector(`[data-mev="${window.CSS.escape(QS.get('mev'))}"]`); if (b) b.classList.add('cp-hl'); } });

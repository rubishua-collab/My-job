// חשבונות: חשבון בוקר, פיצול, חשבון גובים, איסוף יום
import { groupSettle, allSettle, settleCss } from './settle.js';
import { get, save, uid } from './api.js';
import { $, $$, esc, fmt, money, dmy, weekday, todayISO, when, toast, openSheet, viewState } from './ui.js';
import { App, onLive } from './app.js';
import { mnFor } from './mnotes-lib.js';
import { mnBlockHTML, mnAddBtnHTML, mnOpen, mnLoad, mnConfirmDelete, mnActOpen } from './mnotes-ui.js';
import { calcPLine, ssOk } from './calc.js';
import { calcMorning, calcCollectors, calcSplit, workGroups, calcWork, wExpList, normName, num, r2, sum, collKey, cleanColl, normStatus, normTime, CHANGE, NOC_SP } from './calc.js';
import { normPhone, phoneProblem, fmtPhone } from './phone.js';
import { checkPhone } from './phone-check.js';
import { openSendSheet } from './wa-ui.js';
import { openPrivate } from './features/wa-private.js';
import { R } from './registry.js';
import { openDaySheet, clearPageSheet, stepDay } from './day-tools.js';
import { openRemoveSheet } from './acc-remove.js';
import { openPdfSheet } from './acc-pdf.js';
import { mgGroups, mgTotal, customerCount, unmerge, partStatus, collNotes, collShare } from './split-merge.js';
import { SaveCtl, watchHeader, paintSave } from './savectl.js';
import { consBtn, openConsDetail } from './split-cons-ui.js';
import { activeColls, enhanceCollSelect, collsChanged } from './colls.js';
import { timesHTML } from './acc-times.js';
import { openExpenseForm } from './expense-form.js';
import { pmBarHTML, bindPmBar } from './rp-bar.js';

const KINDS = { morning: 'חשבון בוקר', split: 'פיצול', collectors: 'חשבון גובים', work: 'איסוף יום' };
// ״חשבון חודשי עם שותף״ (pmonth) — הקו המשותף: אותו מסך ״חשבון בוקר״, בלשונית נפרדת ובהיסטוריה חודשית משלו (features/partner.js)
const PM = 'חשבון חודשי עם שותף';
const isM = (k) => k === 'morning' || k === 'pmonth';

export async function renderAccounts(view) {
  const vs = viewState.get('accounts');
  const my = App.nav;
  const L = await get('/api/accounts');
  if (App.nav !== my) return;
  const kind = vs.kind || '';
  view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow" id="acount">${L.length} חשבונות שמורים</div><h1>חשבונות</h1></div>
    ${App.can.finance ? `<button class="btn sm" id="newday">פתיחת יום חדש</button> <button class="btn sm" id="newacc">+ חשבון חדש</button>` : ''}</div>
    <div class="search"><input class="in" id="aq" type="search" placeholder="חיפוש לפי תאריך או כותרת…" value="${esc(vs.q || '')}"></div>
    <div class="chips" style="margin-bottom:10px">${[['', 'הכול'], ...Object.entries(KINDS), ['pmonth', PM]].map(([k, t]) => `<button class="chip" data-k="${k}" aria-pressed="${kind === k}">${t}</button>`).join('')}</div>
    <div id="alist"></div>`;
  const draw = () => {
    const q = $('#aq').value.trim(); const k = viewState.get('accounts').kind || '';
    $('#aq').parentElement.hidden = k === 'pmonth';
    if (k === 'pmonth') { $('#acount').textContent = L.length + ' חשבונות שמורים'; if (R.partnerTab) R.partnerTab($('#alist')); return; } // הקו המשותף — מסך ההיסטוריה של השותף
    const rows = L.filter(a => (!k || a.kind === k) && (!q || (a.title + ' ' + dmy(a.date) + ' ' + a.date).includes(q)));
    const canDel = App.me && App.me.role === 'owner';
    $('#acount').textContent = L.length + ' חשבונות שמורים';
    $('#alist').innerHTML = rows.length ? `<div class="list">${rows.map(a => `<div class="accrow" data-id="${a.id}"><a class="li noc link" href="#/acc/${a.id}" style="text-decoration:none;color:inherit"><div class="t">${esc(a.title || KINDS[a.kind])} <span class="pill ${a.kind === 'morning' ? 'acc' : a.kind === 'work' ? 'ok' : a.kind === 'collectors' ? 'warn' : ''}">${KINDS[a.kind]}</span></div>
      <div class="a">${a.headline ? money(a.headline.value) + `<div class="small muted">${esc(a.headline.label)}</div>` : ''}</div>
      <div class="m"><span>${esc(weekday(a.date))} ${dmy(a.date)}</span><span>${a.rows} שורות</span><div class="acctimes" data-times="${a.id}">${timesHTML(a.times)}</div></div></a><div class="accbtns"><button class="accpdf" data-pdf="${a.id}" aria-label="שליחת PDF ${esc(a.title || '')}">שליחת<br>PDF</button>${canDel ? `<button class="accdel" data-rm="${a.id}" aria-label="מחיקת רישום ${esc(a.title || '')}">מחיקת<br>רישום</button>` : ''}</div></div>`).join('')}</div>` : '<div class="empty">לא נמצאו חשבונות</div>';
  };
  $('#alist').onclick = (e) => {
    const pb = e.target.closest('[data-pdf]'); if (pb) { e.preventDefault(); openPdfSheet(pb.dataset.pdf); return; }
    const b = e.target.closest('[data-rm]'); if (!b) return;
    e.preventDefault();
    openRemoveSheet(b.dataset.rm, () => { const i = L.findIndex(x => x.id === b.dataset.rm); if (i >= 0) L.splice(i, 1); draw(); });
  };
  $('#aq').oninput = () => { viewState.set('accounts', { q: $('#aq').value }); draw(); };
  $$('.chip', view).forEach(b => b.onclick = () => { viewState.set('accounts', { kind: b.dataset.k }); $$('.chip', view).forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
  const ndb = $('#newday'); if (ndb) ndb.onclick = () => {
    const k = viewState.get('accounts').kind;
    if (k && k !== 'pmonth') return openDaySheet(k);
    const s = openSheet(`<div class="hd"><h2>פתיחת יום חדש</h2><button class="x" data-close>×</button></div><p>באיזה טאב?</p><div class="grid" style="grid-template-columns:1fr">${Object.entries(KINDS).map(([k, t]) => `<button class="btn ghost xl" data-dk="${k}">${t}</button>`).join('')}</div>`);
    $$('[data-dk]', s.el).forEach(b => b.onclick = () => { s.close(); openDaySheet(b.dataset.dk); });
  };
  const nb = $('#newacc'); if (nb) nb.onclick = () => {
    const s = openSheet(`<div class="hd"><h2>חשבון חדש</h2><button class="x" data-close>×</button></div><div class="grid" style="grid-template-columns:1fr">
      <label class="f">תאריך<input class="in" type="date" id="nd" value="${todayISO()}"></label>
      ${Object.entries(KINDS).map(([k, t]) => `<button class="btn ghost xl" data-nk="${k}">${t}</button>`).join('')}
      <button class="btn ghost xl" id="nk-pm" type="button">${PM}</button></div>`);
    $$('[data-nk]', s.el).forEach(b => b.onclick = () => { const d = $('#nd', s.el).value; s.close(); location.hash = `#/new/${b.dataset.nk}?date=${d}`; });
    $('#nk-pm', s.el).onclick = () => { s.close(); if (R.partnerNew) R.partnerNew(); };
  };
  draw();
}

export async function renderNew(view, [kind], q) {
  view.innerHTML = '<div class="boot">פותח חשבון…</div>';
  // מזהה הפעולה נשמר לפי הכתובת, כך שרענון או לחיצה כפולה לא יוצרים חשבון נוסף
  const k = 'newop:' + kind + ':' + (q.get('date') || '');
  let op = sessionStorage.getItem(k); if (!op) { op = uid(); sessionStorage.setItem(k, op); }
  const r = await save('POST', '/api/accounts', { kind, date: q.get('date') || todayISO(), opId: op }, { label: 'פתיחת חשבון' });
  sessionStorage.removeItem(k);
  location.replace(q.get('view') === '1' ? `#/acc/${r.id}` : `#/acc/${r.id}?edit=1`);
}

// ---------- מסך חשבון ----------
let LAST_ACC = null;
export async function renderAccount(view, [id], q) {
  const my = App.nav;
  if (LAST_ACC !== id) { const v = viewState.get('acc:' + id); if (v.sel && v.sel.length) viewState.set('acc:' + id, { sel: [] }); } LAST_ACC = id;
  const a = await get('/api/accounts/' + id);
  if (App.nav !== my) return; // בינתיים עברו למסך אחר (למשל לעריכה) — לא מציירים מעליו
  const st = viewState.get('acc:' + id);
  const ctx = { a, id, view, q, sel: new Set(st.sel || []), filter: st.filter || '', coll: q.get('c') || st.coll || '', /* ?c= — נפתח מסונן לגובה (מ״ניהול גבייה יומית״) */ nav: my, today: q.get('today') === '1', xcolls: st.xcolls || [] };
  if (q.get('edit') === '1' && App.can.finance) return renderEditor(ctx);
  // ״הערות מנהל״ של התאריך (מנהל בלבד — השרת בודק): מוצגות בשורות ומתעדכנות מיד כשנשמרת / נמחקת / נקראת הערה
  ctx.mn = []; MN_CTX = ctx;
  if (a.kind === 'work' && App.can.finance) { try { ctx.mn = await mnLoad(a.date); } catch { ctx.mn = []; } if (App.nav !== my) return; }
  draw(ctx);
  const hl = q.get('hl'); if (hl) { const el = view.querySelector(`[data-key="${CSS.escape(hl)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.style.outline = '3px solid var(--gold)'; holdAnchor(ctx, { key: hl, top: el.getBoundingClientRect().top, next: [], prev: [] }); } } // ״לשורה״: השורה נשארת במרכז גם אחרי שהכרטיסים שמעליה נטענים
  // חזרה למסך (פתיחה מחדש / אחרי מזעור / אחרי ניתוק): טוענים מהשרת את הנתונים העדכניים — הכרטיסים ״צפוי״, ״נגבה״ ו״נשאר״ מתעדכנים
  const catchUp = () => {
    if (ctx.nav !== App.nav) { document.removeEventListener('visibilitychange', catchUp); window.removeEventListener('live-state', catchUp); window.removeEventListener('online', catchUp); return; }
    if (document.hidden || markBusy(ctx) || document.querySelector('#sheet:not([hidden])')) return;
    // ״איסוף יום — היום״ שנשאר פתוח מאתמול (או נפתח מחדש בבוקר): עוברים מיד ליום הנוכחי
    if (ctx.today) get('/api/today-date').then(r => { if (r.date && r.date !== ctx.a.date && ctx.nav === App.nav) location.hash = '#/work-today'; }).catch(() => {});
    const ae = document.activeElement; if (ae && view.contains(ae) && ae.matches('input,textarea,select')) return;
    freshLoad(ctx).catch(() => {});
  };
  document.addEventListener('visibilitychange', catchUp); window.addEventListener('live-state', catchUp); window.addEventListener('online', catchUp);
  return onLive(async (e) => {
    if (e.col === 'mnotes') { if (ctx.a.kind === 'work' && App.can.finance && ctx.nav === App.nav) mnRefresh(ctx); return; }
    if (e.col === 'day' && ctx.today && e.date !== ctx.a.date) { location.hash = '#/work-today'; return; } // חצות — היום החדש
    if (e.col !== 'accounts' || e.id !== id || !(e.version > ctx.a._version)) return; // גרסה שכבר מוצגת (או ישנה ממנה) — אין מה לרענן
    if (markBusy(ctx)) { ctx.liveLater = true; return; } // סימון ״נאסף״ באמצע שמירה — מרעננים אחרי שהוא מסתיים, לא באמצע
    if (document.querySelector('#sheet:not([hidden])')) return;
    const ae = document.activeElement; if (ae && view.contains(ae) && ae.matches('input,textarea,select')) return; // באמצע הקלדה — לא מציירים מחדש
    if (await freshLoad(ctx) && !ctx.mkOwn?.has(e.version)) toast('עודכן ממכשיר אחר' + (e.by ? ' (' + e.by + ')' : ''));
  });
}

function header(ctx, extra = '') {
  const a = ctx.a;
  if (a.kind === 'pmonth') return pmHeader(ctx);
  return `<div class="band"><div class="grow"><div class="eyebrow">${KINDS[a.kind]} · ${esc(weekday(a.date))}</div><h1>${esc(a.title || KINDS[a.kind])}</h1><div class="acctimes band-t" data-acctimes>${timesHTML(a._times)}</div></div>
  <div class="row no-print">${App.can.finance ? `<a class="btn sm" href="#/acc/${a.id}?edit=1">עריכה</a>` : ''}${SaveCtl.button('id="hsave"')}${a.kind === 'work' && App.can.finance ? '<span class="pr-add"><button class="btn sm" data-act="print">הדפסה</button>' + (App.can.addEntry ? '<button class="btn sm" type="button" id="addcl" aria-label="הוספה של לקוח לאיסוף של היום">＋ הוספה של לקוח</button>' : '') + '</span>' : '<button class="btn sm" data-act="print">הדפסה</button>'}${(R.accountActions[a.kind] || []).concat(R.accountActions['*'] || []).map((x, i) => (!x.can || x.can(App, a)) ? `<button class="btn sm" data-xact="${i}">${esc(x.label)}</button>` : '').join('')}${extra}</div></div>
  <div class="daybar no-print"><button class="btn ghost sm" id="dprev">‹ יום קודם</button><button class="btn ghost sm" id="dnext">יום הבא ›</button>${App.can.finance ? `<span class="grow"></span><button class="btn sm" id="dnew">פתיחת יום חדש</button><button class="btn danger sm" id="dclear">ניקוי הדף הנוכחי</button>` : ''}</div>`;
}

// הקו המשותף: בראש המסך תמיד שם השותף וחודש החשבון; בלי ״יום קודם / יום הבא / פתיחת יום חדש״ של הקו הפרטי
const HE_M = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const pmMonth = (ym) => { const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); return m ? HE_M[+m[2] - 1] + ' ' + m[1] : ''; };
const pmTitle = (a) => `חשבון עם ${a.partner || 'השותף'} · ${pmMonth(a.month)}`;
// ״שליחת PDF״ ליד ״שמור שינויים״. יש שינויים שטרם נשמרו — פעולה אחת ״שמור ושתף PDF״: השיתוף נפתח רק אחרי שהשמירה הצליחה,
// וה־PDF נבנה מהנתונים השמורים (לא ממה שמוצג במסך)
const pmPdfBtn = () => { const d = SaveCtl.isDirty(); return `<button class="btn sm wa" type="button" data-pmpdf-here data-dirtylabel="שמור ושתף PDF" data-cleanlabel="שליחת PDF">${d ? 'שמור ושתף PDF' : 'שליחת PDF'}</button>`; };
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-pmpdf-here]'); if (!b) return; e.preventDefault();
  const m = /^#\/acc\/([^?]+)/.exec(location.hash); if (!m || b.disabled) return;
  if (SaveCtl.isDirty()) {
    b.disabled = true; const t0 = b.textContent; b.textContent = 'שומר…';
    const ok = await SaveCtl.saveAll(); b.disabled = false; b.textContent = t0;
    if (!ok) { toast('השמירה נכשלה — ה־PDF לא נשלח. נסה שוב.', 6000); return; }
    b.textContent = 'שליחת PDF';
  }
  openPdfSheet(decodeURIComponent(m[1]));
});
function pmHeader(ctx) {
  const a = ctx.a;
  return `<div class="band pm-band"><div class="grow"><div class="eyebrow">${PM} · קו משותף</div><h1 id="pm-title">${esc(pmTitle(a))}</h1>${a._line ? payCards(plc(a), a) + `<div class="pm-close">קרן הקו בסוף החודש: <b class="num" data-m="close">${money(plc(a).close)}</b></div>` : ''}<div class="acctimes band-t" data-acctimes>${timesHTML(a._times)}</div></div>
  <div class="row no-print">${App.can.finance ? `<a class="btn sm" href="#/acc/${a.id}?edit=1">עריכה</a>` : ''}${SaveCtl.button('id="hsave"')}${pmPdfBtn()}${App.can.finance ? '<button class="btn danger sm" type="button" id="pm-del">מחק חשבון</button>' : ''}</div></div>
  <div class="daybar no-print"><a class="btn ghost sm" href="#/accounts" id="pm-back">‹ כל החודשים של ${esc(a.partner || 'השותף')}</a></div>`;
}
// סרגל ״חלוקת הריבית״ במסך החשבון החודשי: כל הזזה מעדכנת מיד את הסכומים במסך (מחושבים מחדש מהשורות);
// היחס נשמר עם החשבון של החודש הזה בלבד בלחיצה על ״שמור שינויים״
function bindPmView(ctx) {
  const { view } = ctx; const box = $('[data-pmbar]', view); if (!box) return;
  if (ctx.pmRp === undefined || ctx.pmRpV !== ctx.a._version) { ctx.pmRp = ctx.a.rp ?? null; ctx.pmRpV = ctx.a._version; }
  const live = (rp) => { const put = (k, v) => $$(`[data-m="${k}"]`, view).forEach(el => { el.innerHTML = v; });
    if (ctx.a._line) { const c = plc({ ...ctx.a, rp, ss: ctx.pmSs ?? ctx.a.ss }); put('rp', fmt(c.rp)); put('lp', fmt(c.lp)); ['robi', 'line', 'expNeg', 'growth', 'close', 'accAfter'].forEach(k => put(k, money(k === 'expNeg' ? -c.expenses : c[k])));
      put('ssR', c.pay ? fmt(c.pay.ss) + '%' : '—'); put('ssP', c.pay ? fmt(c.pay.ps) + '%' : '—'); put('robiPay', money(c.pay.robiPay)); put('partnerPay', money(c.pay.partnerPay)); return; }
    const c = calcMorning({ ...ctx.a, rp }); put('rp', fmt(c.rp)); put('lp', fmt(c.lp)); ['robi', 'line', 'lineRem', 'kerenTotal', 'final'].forEach(k => put(k, money(c[k]))); };
  bindPmBar(box, { rp: ctx.pmRp, data: () => ctx.a, finalOf: ctx.a._line ? (rp) => plc({ ...ctx.a, rp }).close : null, onChange: (rp) => { ctx.pmRp = rp; live(rp); SaveCtl.dirty(); } });
  pmOpenBind(ctx);
  if (ctx.pmSsV !== ctx.a._version) { ctx.pmSs = null; ctx.pmSsV = ctx.a._version; }
  const ssDirty = () => ctx.pmSs != null && ctx.pmSs !== (ctx.a.ss ?? null);
  if (ctx.a._line) { bindSs($('[data-ssbox]', view), (n) => { ctx.pmSs = n; live(ctx.pmRp ?? ctx.a.rp); SaveCtl.dirty(); }); if (ssDirty()) { $('[data-ss="r"]', view).value = ctx.pmSs; $('[data-ss="p"]', view).value = r2(100 - ctx.pmSs); } }
  if ((ctx.pmRp != null && ctx.pmRp !== ctx.a.rp) || ssDirty()) live(ctx.pmRp ?? ctx.a.rp);
  let op = null;
  SaveCtl.register('pm-rp', {
    isDirty: () => (ctx.pmRp != null && ctx.pmRp !== ctx.a.rp) || ssDirty(),
    save: async () => {
      const ss = ctx.pmSs ?? ctx.a.ss ?? (ctx.a._line ? ctx.a._line.ssDef ?? 50 : null);
      if ((ctx.pmRp ?? ctx.a.rp) == null) { toast('בחר יחס בסרגל ״חלוקת הריבית״ לפני השמירה', 6000); return false; }
      const data = { ...ctx.a, rp: ctx.pmRp ?? ctx.a.rp, ...(ctx.a._line ? { ss } : {}) }; delete data._line; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', 'id', '_lreq', '_stl'].forEach(k => delete data[k]);
      op = op || uid();
      try { const r = await save('PUT', '/api/accounts/' + ctx.a.id, { data, baseVersion: ctx.a._version, opId: op }, { label: 'חלוקת הריבית ' + (ctx.a.title || ''), queue: false });
        op = null; ctx.a.rp = data.rp; if (ctx.a._line) { ctx.a.ss = ss; ctx.pmSs = null; ctx.pmSsV = r.version; } ctx.a._version = r.version; ctx.pmRpV = r.version; if (r.times) { ctx.a._times = r.times; paintTimes(r.times); } return true; }
      catch (e) { if (!e.network) op = null; toast('החלוקה לא נשמרה: ' + (e.network ? 'אין קליטה' : e.message), 6000); return false; }
    },
    discard: () => { ctx.pmRp = ctx.a.rp ?? null; ctx.pmSs = null; },
  });
}
// items לשליחה: {ref,name,phone,amount,time,collector,date}
function itemsOf(ctx) {
  const a = ctx.a;
  if (a.kind === 'split') {
    const one = r => ({ ref: r._k, name: r.n, first: r.fn, phone: r.ph, amount: num(r.a), time: r.t || '', collector: r.c || '', date: dmy(a.date), side: !!r.side, h: r.h, note: r.note });
    const recs = (a.records || []).filter(r => r.n || r.a);
    if (ctx.coll) return recs.map(one);
    const G = mgGroups(recs), seen = new Set(), out = [];
    for (const r of recs) {
      const g = r.mg && G.get(r.mg);
      if (!g) { out.push(one(r)); continue; }
      if (seen.has(r.mg)) continue; seen.add(r.mg);
      const ph = (g.find(x => normPhone(x.ph)) || {}).ph || '';
      const times = g.map(x => x.t).filter(Boolean).sort();
      out.push({ ref: 'mg:' + r.mg, mg: r.mg, parts: g, name: String(r.n || '').trim(), first: r.fn, phone: ph, amount: mgTotal(g), time: times[0] || '', collector: '', date: dmy(a.date), side: g.every(x => x.side), note: '' });
    }
    return out;
  }
  if (a.kind === 'work') return (a.entries || []).filter(e => e.n || e.a).map(e => ({ ref: e._k, ...(e.sp ? { sp: 1 } : {}), name: e.n, phone: e.p, amount: num(e.a), time: normStatus(e.s) ? '' : (e.t || ''), collector: cleanColl(e.c), date: dmy(a.date), s: normStatus(e.s), by: e.by }));
  if (a.kind === 'collectors') return (a.entries || []).filter(e => e.k !== 'e').map(e => ({ ref: e._k, name: e.n, phone: '', amount: num(e.a), time: e.t || '', collector: (e.c || '').trim(), date: dmy(a.date), by: e.by }));
  if (isM(a.kind)) return (a.rows || []).map(r => ({ ref: r._k, name: r.n, phone: '', amount: r2((+r.i || 0) + (+r.p || 0)), time: '', collector: '', date: dmy(a.date), i: r.i, p: r.p }));
  return [];
}
const matches = (it, f) => {
  if (!f) return true; const q = normName(f); const d = f.replace(/\D/g, '');
  return normName(it.name).includes(q) || normName(it.collector).includes(q) || normName(it.by || '').includes(q) || (d.length >= 3 && String(it.phone || '').replace(/\D/g, '').includes(d)) || (it.time && it.time.includes(f));
};

function draw(ctx) {
  if (ctx.nav !== undefined && ctx.nav !== App.nav) return; // רענון מאוחר של מסך שכבר עזבנו (למשל אחרי מעבר לעריכה) — לא מציירים מעל המסך הנוכחי
  const { a, view } = ctx;
  const all = itemsOf(ctx); ctx.items = all;
  // ״גבייה מיוחדת״ (sp) מוצגת במקטע משלה (features/work-special.js) — לא ברשימה הרגילה ולא ב״בחר הכול״ של הוואטסאפ
  const vis = all.filter(it => !it.sp && matches(it, ctx.filter) && (!ctx.coll || collKey(it.collector) === collKey(ctx.coll)));
  ctx.visible = new Set(vis.map(v => v.ref));
  const xc = a.kind === 'work' ? (a.expenses || []).map(x => cleanColl(x.c)) : a.kind === 'split' && a._day ? a._day.exp.map(x => cleanColl(x.c)) : [];
  const colls = [...new Set((a.kind === 'split' ? (a.records || []).map(r => String(r.c || '').trim()).concat(ctx.xcolls || []) : all.map(i => i.collector)).concat(xc).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'he'));
  const spAdd = a.kind === 'split' && App.can.finance; // ״＋ הוספת גובה״ בפיצול — גם בלי עריכה
  let body = '';
  if (isM(a.kind)) body = morningView(ctx, vis);
  else if (a.kind === 'collectors') body = collectorsView(ctx, vis);
  else if (a.kind === 'split') body = splitView(ctx, vis);
  else if (a.kind === 'work') body = workView(ctx, vis);
  view.innerHTML = header(ctx) + `
  <div class="search no-print"><div class="saverow"><input class="in" id="fq" type="search" placeholder="סינון: שם, טלפון, גובה, שליח או שעה…" value="${esc(ctx.filter)}" autocomplete="off">${SaveCtl.button('id="ssave"')}${a.kind === 'split' && App.can.finance ? '<button class="btn sm mgbtn" id="mgbtn">איחוד חובות לפי לווה</button>' : ''}</div>
  ${colls.length > 1 || spAdd ? `<div class="chips" style="margin-top:8px">${['', ...colls].map(c => `<button class="chip" data-c="${esc(c)}" aria-pressed="${ctx.coll === c}">${c ? esc(c) : 'כל הגובים'}</button>${!c && spAdd ? '<button class="chip chip-add no-print" type="button" id="spaddc">＋ הוספת גובה</button>' : ''}`).join('')}</div>` : ''}</div>
  ${body}${(R.accountPanels[a.kind] || []).concat(R.accountPanels['*'] || []).map(f => { try { return f(ctx) || ''; } catch (e) { console.error(e); return ''; } }).join('')}${App.can.send ? actionBar(ctx, vis) : ''}`;
  bind(ctx); if (App.can.send && ctx.sel.size) exactCount(ctx);
  paintSave(); // ״שמור שינויים״ גם בפס החיפוש הדביק — נשאר בראש המסך בזמן גלילה
  timesHooks(ctx);
}
// ״שמור״ בלי שינוי מעדכן רק את מועד השמירה; אחרי כל שמירה מוצלחת המועדים במסך מתרעננים מהמאגר
function timesHooks(ctx) {
  let op = uid();
  SaveCtl.register('acc-touch', { isDirty: () => false, save: async () => true, touch: async () => { try { const r = await save('POST', `/api/accounts/${ctx.id}/saved`, { opId: op }, { queue: false, label: 'שמירה' }); op = uid(); ctx.a._times = r.times; paintTimes(ctx.a._times); return true; } catch { return false; } } });
  SaveCtl.after(async () => { try { const a = await get('/api/accounts/' + ctx.id); ctx.a._times = a._times; paintTimes(a._times); } catch { /* */ } });
}
const paintTimes = (t) => $$('[data-acctimes]').forEach(el => { el.innerHTML = timesHTML(t); });
function persist(ctx) { viewState.set('acc:' + ctx.id, { sel: [...ctx.sel], filter: ctx.filter, coll: ctx.coll }); }
const ck = (ctx, ref) => App.can.send ? `<input type="checkbox" class="ck" data-ref="${esc(ref)}" ${ctx.sel.has(ref) ? 'checked' : ''} aria-label="בחר">` : '';

// מספר הנמענים המדויק מחושב בשרת: אחרי איחוד שורות, השלמת מספרים מההיסטוריה, דילוג על מספרים חסרים/שגויים, עצירת מספרים משותפים ובקשות הסרה
let countSeq = 0;
async function exactCount(ctx) {
  const chosen = ctx.items.filter(i => ctx.sel.has(i.ref)); const my = ++countSeq;
  const btn = $('#sendwa', ctx.view); const info = $('#sendinfo', ctx.view);
  if (!chosen.length) { if (btn) { btn.textContent = 'שלח בוואטסאפ ל־0 לקוחות'; btn.disabled = true; } if (info) info.textContent = ''; return; }
  if (btn) { btn.disabled = true; btn.textContent = 'סופר נמענים…'; }
  try {
    const r = await save('POST', '/api/wa/prepare', { items: chosen.map(i => ({ ref: i.ref, name: i.name, phone: i.phone, amount: i.amount, time: i.time, collector: i.collector, date: i.date })), merge: true, sender: true }, { queue: false });
    if (my !== countSeq) return;
    const n = r.recipients.filter(x => !x.optOut).length;
    if (btn) { btn.textContent = `שלח ל־${n} לקוחות`; btn.disabled = !n && !r.skipped.length; } // גם בלי נמענים תקינים — אפשר לפתוח ולתקן מספרים במקום
    const extra = [r.skipped.length && `${r.skipped.length} בלי מספר תקין`, r.blocked.length && `${r.blocked.length} מספרים משותפים לבדיקה`, r.recipients.filter(x => x.optOut).length && `${r.recipients.filter(x => x.optOut).length} ביקשו הסרה`].filter(Boolean);
    const sd = r.sender; const from = !sd ? '' : sd.ok ? `שולח מ־${sd.display}${sd.name ? ' · ' + sd.name : ''}` : '⚠️ ' + ((sd.problems[0] || {}).text || 'המספר השולח לא מוכן');
    if (info) { info.textContent = [from, extra.length && 'לא כולל: ' + extra.join(' · ')].filter(Boolean).join(' — '); info.classList.toggle('neg', !!sd && !sd.ok); }
  } catch (e) { if (btn) { btn.textContent = 'שלח בוואטסאפ'; btn.disabled = false; } }
}
function actionBar(ctx, vis) {
  const allVisSel = vis.length && vis.every(v => ctx.sel.has(v.ref));
  const min = waMin();
  return `<div class="actionbar sendbar no-print${min ? ' is-min' : ''}" id="sendbar">
    <button type="button" class="wa-tab" id="watab" aria-expanded="false" aria-controls="wabody">וואטסאפ פרטי <span aria-hidden="true">⌃</span>${ctx.sel.size ? ` <span class="pill">${ctx.sel.size} נבחרו</span>` : ''}</button>
    <div class="wa-body" id="wabody"><div class="wa-top"><b>וואטסאפ פרטי</b><button type="button" class="btn plain sm wa-minbtn" id="wamin" aria-expanded="true" aria-controls="wabody">מזער <span aria-hidden="true">⌄</span></button></div><div class="row sp"><label class="row" style="font-weight:700;cursor:pointer"><input type="checkbox" id="selall" class="ck" style="width:24px;height:24px" ${allVisSel ? 'checked' : ''}> בחר את כל תוצאות הסינון (${vis.length})</label>
    ${ctx.sel.size ? `<button class="btn plain sm" id="selnone">נקה בחירה (${ctx.sel.size} שורות)</button>` : ''}</div>
    <button class="btn wa ${ctx.sel.size ? 'xl' : ''}" id="sendpriv" ${ctx.sel.size ? '' : 'disabled'}>וואטסאפ פרטי · הכן הודעה אישית ל־${ctx.sel.size} שורות</button>
    <button class="btn ghost" id="sendwa" disabled>שלח בוואטסאפ ל־0 לקוחות</button><div id="sendinfo" class="small muted">הכפתור התחתון שולח דרך החשבון העסקי (יעבוד אחרי אישור Meta)</div></div></div>`;
}

function bind(ctx) {
  const { view } = ctx;
  ctx.reload = async () => { await freshLoad(ctx, true); };
  const acts = (R.accountActions[ctx.a.kind] || []).concat(R.accountActions['*'] || []);
  $$('[data-xact]', view).forEach(b => b.onclick = () => acts[+b.dataset.xact].run(ctx));
  const dp = $('#dprev', view); if (dp) dp.onclick = () => stepDay(ctx.a.kind, ctx.a.date, -1);
  const dx = $('#dnext', view); if (dx) dx.onclick = () => stepDay(ctx.a.kind, ctx.a.date, 1);
  const pb = $('#pm-back', view); if (pb) pb.onclick = () => { viewState.set('accounts', { kind: 'pmonth', pid: ctx.a.pid }); }; // חזרה להיסטוריה של אותו שותף
  const pd = $('#pm-del', view); if (pd) pd.onclick = async () => { pd.disabled = true; const ok = await pmDelete(ctx.a.id, ctx.a.partner, ctx.a.month, ctx.a._line ? ctx.a._line.later : 0); pd.disabled = false;
    if (ok) { SaveCtl.reset(); viewState.set('accounts', { kind: 'pmonth', pid: ctx.a.pid }); location.hash = '#/accounts'; } };
  if (ctx.a.kind === 'pmonth') bindPmView(ctx);
  const dn = $('#dnew', view); if (dn) dn.onclick = () => openDaySheet(ctx.a.kind, ctx.a.date);
  const dc = $('#dclear', view); if (dc) dc.onclick = () => clearPageSheet(ctx);
  (R.panelBinders[ctx.a.kind] || []).concat(R.panelBinders['*'] || []).forEach(f => { try { f(ctx); } catch (e) { console.error(e); } });
  const fq = $('#fq', view); let t;
  fq.oninput = () => { clearTimeout(t); t = setTimeout(() => { ctx.filter = fq.value; persist(ctx); const pos = fq.selectionStart; draw(ctx); const n = $('#fq', ctx.view); n.focus(); n.setSelectionRange(pos, pos); }, 180); };
  $$('[data-c]', view).forEach(b => b.onclick = () => { ctx.coll = b.dataset.c; persist(ctx); draw(ctx); });
  $$('input.ck[data-ref]', view).forEach(c => c.onchange = () => { c.checked ? ctx.sel.add(c.dataset.ref) : ctx.sel.delete(c.dataset.ref); persist(ctx); refreshBar(ctx); });
  bindBar(ctx);
  $$('[data-row]', view).forEach(el => el.onclick = (e) => { if (e.target.closest('input,button,a,select,label,textarea,.ied')) return; rowSheet(ctx, el.dataset.row); });
  bindInline(ctx); bindPart(ctx); bindPhAdd(ctx);
  $$('[data-mark]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); quickMark(ctx, b); });
  $$('[data-mkretry]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); const m = ctx.mk?.get(b.dataset.mkretry); if (m) runMark(ctx, b.dataset.mkretry, m.s, m.reason, m.opId); });
  $$('[data-mkx]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); ctx.mk?.delete(b.dataset.mkx); redraw(ctx); });
  const acb = $('#addcl', view); if (acb) acb.onclick = () => addClientSheet(ctx);
  const spa = $('#spaddc', view); if (spa) spa.onclick = () => addCollSheet(ctx);
  $$('[data-spassign]', view).forEach(b => b.onclick = () => assignToSheet(ctx, b.dataset.spassign));
  $$('[data-delent]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); delEntrySheet(ctx, b.dataset.delent); });
  $$('[data-rhist]', view).forEach(b => b.onclick = async (ev) => { ev.stopPropagation(); const e = (ctx.a.entries || []).find(x => x._k === b.dataset.rhist); const m = await import('./features/coll-watch.js'); m.rowHistory(ctx.a.id, b.dataset.rhist, e ? e.n : ''); });
  $$('[data-consd]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); openConsDetail((ctx.a.records || []).find(r => r._k === b.dataset.consd)); });
  $$('[data-assign]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); assignSheet(ctx, b.dataset.assign); });
}
function refreshBar(ctx) {
  const vis = ctx.items.filter(i => ctx.visible.has(i.ref));
  const bar = $('.actionbar', ctx.view); if (!bar) return;
  bar.outerHTML = actionBar(ctx, vis); bindBar(ctx); clearTimeout(ctx.ct); ctx.ct = setTimeout(() => exactCount(ctx), 250);
  $$('[data-ref]', ctx.view).forEach(c => { c.checked = ctx.sel.has(c.dataset.ref); c.closest('.li')?.classList.toggle('sel', c.checked); });
}
// מזעור סרגל הפעולות בעריכה (״שמור שינויים״ / ״שמור וסיים״ / ״ביטול״) — תצוגה בלבד: הערכים, הגלילה והשמירה לא משתנים
const EDMIN = 'yh:edmin';
function edMin() { try { return localStorage.getItem(EDMIN) === '1'; } catch { return false; } }
function setEdMin(on) {
  try { localStorage.setItem(EDMIN, on ? '1' : '0'); } catch { /* */ }
  const bar = document.getElementById('edbar'); if (!bar) return; const y = window.scrollY;
  bar.classList.toggle('is-min', on); bar.classList.add(on ? 'wa-closing' : 'wa-opening'); setTimeout(() => bar.classList.remove('wa-closing', 'wa-opening'), 220);
  window.scrollTo(0, y); const f = document.getElementById(on ? 'edtab' : 'edmin'); if (f) f.focus({ preventScroll: true });
}
// מזעור חלון ״וואטסאפ פרטי״: נשמר במכשיר (גם בין מסכים). רק מחליף מחלקה — הבחירה, הסינון והגלילה לא משתנים
const WAMIN = 'yh:wamin';
function waMin() { try { return localStorage.getItem(WAMIN) === '1'; } catch { return false; } }
function setWaMin(on) {
  try { localStorage.setItem(WAMIN, on ? '1' : '0'); } catch { /* */ }
  const bar = document.getElementById('sendbar'); if (!bar) return;
  const y = window.scrollY;
  bar.classList.toggle('is-min', on); bar.classList.add(on ? 'wa-closing' : 'wa-opening');
  setTimeout(() => bar.classList.remove('wa-closing', 'wa-opening'), 220);
  window.scrollTo(0, y);
  const f = document.getElementById(on ? 'watab' : 'wamin'); if (f) f.focus({ preventScroll: true });
}
function bindBar(ctx) {
  const v = ctx.view;
  const mn = $('#wamin', v); if (mn) mn.onclick = (e) => { e.stopPropagation(); setWaMin(true); };
  const tb = $('#watab', v); if (tb) tb.onclick = (e) => { e.stopPropagation(); setWaMin(false); };
  const sa = $('#selall', v); if (sa) sa.onchange = () => { for (const r of ctx.visible) sa.checked ? ctx.sel.add(r) : ctx.sel.delete(r); persist(ctx); refreshBar(ctx); };
  const sn = $('#selnone', v); if (sn) sn.onclick = () => { ctx.sel.clear(); persist(ctx); refreshBar(ctx); };
  const sp = $('#sendpriv', v); if (sp) sp.onclick = () => openPrivate(ctx.items.filter(i => ctx.sel.has(i.ref)), { col: 'accounts', id: ctx.a.id, title: ctx.a.title, kind: ctx.a.kind });
  const sw = $('#sendwa', v); if (sw) sw.onclick = () => {
    const chosen = ctx.items.filter(i => ctx.sel.has(i.ref));
    openSendSheet(chosen, { col: 'accounts', id: ctx.a.id, title: ctx.a.title, kind: ctx.a.kind }, { split: ctx.a.kind === 'split' });
  };
}

// ---------- חשבון בוקר ----------
// ---- ״קרן הקו״ לפי השקעה מקורית (הקו עם צחי): פתיחה → הפרשה מהריבית → משלוחים → סגירה. החזרי קרן — לפירוט בלבד ----
const plc = (a) => calcPLine(a, a._line.open, a._line.inv, a._line.ssDef);
const plBreak = (c, a) => `<div class="tbl-wrap"><table class="pl-break"><tbody>
    <tr><td>השקעה מקורית</td><td class="a">${money(c.invest)}</td></tr>
    <tr><td>גידול מצטבר עד תחילת החודש</td><td class="a">${money(c.accBefore)}</td></tr>
    <tr class="tot"><td>קרן הפתיחה של החודש${a._line.first ? '' : ' (קרן הסגירה של החודש הקודם)'}</td><td class="a">${money(c.open)}</td></tr>
    <tr><td>ריבית שנגבתה החודש</td><td class="a">${money(c.interest)}</td></tr>
    <tr><td>חלק הריבית שהופרש לקו (<span data-m="lp">${fmt(c.lp)}</span>%)</td><td class="a" data-m="line">${money(c.line)}</td></tr>
    <tr><td>יתרת הריבית למשכורות (<span data-m="rp">${fmt(c.rp)}</span>%)</td><td class="a" data-m="robi">${money(c.robi)}</td></tr>
    <tr class="pl-pay"><td>↳ משכורת רובי (<span data-m="ssR">${c.pay ? fmt(c.pay.ss) + '%' : '—'}</span> מהיתרה)</td><td class="a" data-m="robiPay">${money(c.pay.robiPay)}</td></tr>
    <tr class="pl-pay"><td>↳ משכורת ${esc(a.partner || 'השותף')} (<span data-m="ssP">${c.pay ? fmt(c.pay.ps) + '%' : '—'}</span> מהיתרה)</td><td class="a" data-m="partnerPay">${money(c.pay.partnerPay)}</td></tr>
    <tr><td>הוצאות הקו — עובד ומשלוחים, נוכו מחלק הקו בלבד</td><td class="a" data-m="expNeg">${money(-c.expenses)}</td></tr>
    <tr class="tot"><td>גידול נטו החודש</td><td class="a" data-m="growth">${money(c.growth)}</td></tr>
    <tr class="final"><td>קרן הקו בסוף החודש</td><td class="a" data-m="close">${money(c.close)}</td></tr>
    <tr><td>גידול מצטבר מאז ההשקעה המקורית</td><td class="a" data-m="accAfter">${money(c.accAfter)}</td></tr></tbody></table></div>
  <p class="small muted pl-ded">הריבית מתחלקת קודם לפי הסרגל. הוצאות העובד והמשלוחים מנוכים מחלק הקו בלבד, פעם אחת — הן לא מקטינות את המשכורות. יתרת הריבית לחלוקה מתחלקת במלואה בין רובי ל${esc(a.partner || 'שותף')}.</p>`;
// יחס המשכורות בין רובי לשותף (מתוך יתרת הריבית לחלוקה) — נשמר לחודש החשבון
const ssBox = (ss, a) => `<div class="pl-ss no-print" data-ssbox><b>חלוקת היתרה בין רובי ל${esc(a.partner || 'שותף')}</b><div class="small muted">ברירת מחדל: חצי־חצי. אפשר לשנות ולשמור לחודש הזה.</div>
  <div class="grid2"><label class="f">רובי (%)<input class="in num" data-ss="r" inputmode="decimal" autocomplete="off" value="${ss == null ? '' : ss}"></label><label class="f">${esc(a.partner || 'השותף')} (%)<input class="in num" data-ss="p" inputmode="decimal" autocomplete="off" value="${ss == null ? '' : r2(100 - ss)}"></label></div></div>`;
function bindSs(box, onChange) {
  if (!box) return; const r = $('[data-ss="r"]', box), p = $('[data-ss="p"]', box);
  const set = (v, other, val) => { const n = ssOk(val); if (n == null) return; other.value = String(r2(100 - n)); const u = $('[data-ssunk]', box); if (u) u.remove(); onChange(other === p ? n : r2(100 - n)); };
  r.oninput = () => set(r.value, p, r.value); p.oninput = () => set(p.value, r, p.value);
}
// קרן פתיחה של החודש הראשון שלא אושרה (בחשבון הישן רשומה ״קרן קיימת״ אחרת) — בוחרים לפני עדכון החשבון השמור
const plOpenCard = (a) => { const n = a._line && a._line.needOpen; if (!n) return ''; const c1 = calcPLine(a, n.invest, a._line.inv), c2 = calcPLine(a, n.legacy, a._line.inv);
  return `<div class="note warn pl-open" id="pl-open" role="alert"><b>אשר את קרן הפתיחה של ${esc(pmMonth(n.month))}</b><br>בחשבון השמור רשומה ״קרן קיימת״ של ${money(n.legacy)}, ומקורה לא מתועד. בחר מה הייתה קרן הפתיחה:
    <div class="grid" style="grid-template-columns:1fr;gap:6px;margin-top:8px"><button class="btn" type="button" data-plopen="${n.invest}">${money(n.invest)} — ההשקעה המקורית (קרן סגירה ${money(c1.close)})</button>
    <button class="btn ghost" type="button" data-plopen="${n.legacy}">${money(n.legacy)} — כוללת השקעה וצבירה קודמת (קרן סגירה ${money(c2.close)})</button></div></div>`; };
function pmOpenBind(ctx) {
  $$('[data-plopen]', ctx.view).forEach(b => b.onclick = async () => {
    const n = ctx.a._line.needOpen; b.disabled = true;
    try { await save('POST', '/api/partners/open', { id: ctx.a.pid, month: n.month, amount: +b.dataset.plopen, opId: uid() }, { queue: false, label: 'קרן פתיחה' }); toast(`קרן הפתיחה של ${pmMonth(n.month)} אושרה: ${fmt(+b.dataset.plopen)} ₪`); await freshLoad(ctx, true); }
    catch (e) { b.disabled = false; toast(e.message, 6000); }
  });
}
// נתונים חסרים להשלמה (השקעה מקורית, קרן פתיחה, אחוזים) — מה צריך להזין ואיפה
const plNeed = (a) => { const L = a._line || {}; const N = (L.need || []).filter(t => !/קרן הפתיחה/.test(t)); let h = '';
  if (L.src && L.src.month) h += `<div class="note info small pl-src">ההשקעה המקורית (${money(L.inv)}) נלקחה מ״קרן קיימת״ של ${esc(pmMonth(L.src.month))}. אם חלק ממנה הוא גידול שכבר הצטבר — עדכן ב״הגדרות השותף״ בלשונית החשבון החודשי.</div>`;
  if (N.length) h += `<div class="note warn pl-need" role="alert"><b>חסרים נתונים להשלמת החישוב:</b><ul>${N.map(t => `<li>${esc(t)}</li>`).join('')}</ul>השלם ב״הגדרות השותף״ בלשונית ״חשבון חודשי עם שותף״.</div>`;
  return h; };
// שני כרטיסי המשכורות בראש החשבון: כמה מקבל רובי וכמה מקבל השותף החודש (מתוך יתרת הריבית לחלוקה)
const payCards = (c, a) => `<div class="pl-pays" data-paycards><div class="pl-paycard"><span>משכורת רובי</span><b class="num" data-m="robiPay">${money(c.pay.robiPay)}</b></div>
  <div class="pl-paycard"><span>משכורת ${esc(a.partner || 'השותף')}</span><b class="num" data-m="partnerPay">${money(c.pay.partnerPay)}</b></div></div>
  <div class="small pl-paynote">סה״כ משכורות לשניהם — <b class="num" data-m="robi">${money(c.robi)}</b>, שהם <span data-m="rp">${fmt(c.rp)}</span>% מהריבית שנגבתה החודש.</div>`;
// ״מחק חשבון״ — מנהל בלבד. אישור מפורש עם שם השותף והחודש; מוחק רק את החשבון החודשי (השותף, הלקוחות וההלוואות נשארים)
export async function pmDelete(id, partner, month, later) {
  const q = `למחוק את החשבון של ${partner || 'השותף'} ל${pmMonth(month)}?` + (later > 0 ? `\n\nיש ${later === 1 ? 'חודש אחד מאוחר יותר' : later + ' חודשים מאוחרים יותר'} — יתרות הפתיחה ${later === 1 ? 'שלו תחושב' : 'שלהם יחושבו'} מחדש.` : '') + '\n\nיימחק רק החשבון החודשי הזה. השותף, הלקוחות, ההלוואות ורישומי הגבייה המקוריים נשארים.';
  if (!confirm(q)) return false;
  try { await save('DELETE', '/api/pmonths/' + encodeURIComponent(id), {}, { queue: false, label: 'מחיקת חשבון חודשי' }); toast(`החשבון של ${partner || 'השותף'} ל${pmMonth(month)} נמחק`); return true; }
  catch (e) { toast('החשבון לא נמחק: ' + (e.network ? 'אין קליטה' : e.message), 6000); return false; }
}
function plineView(ctx, vis) {
  const a = ctx.a, c = plc(a), visSet = new Set(vis.map(v => v.ref));
  const rows = (a.rows || []).filter(r => visSet.has(r._k));
  return `<div class="rep">${plNeed(a)}${plOpenCard(a)}
  ${pmBarHTML(a.rp ?? null, { unknown: a.rp == null })}
  ${ctx.filter ? '<div class="note warn">מוצגות רק השורות שתואמות לסינון. הסיכומים מחושבים על כל החשבון.</div>' : ''}
  <h3><span class="n">1</span>קרן הקו</h3>${plBreak(c, a)}${ssBox(c.pay.ss, a)}
  <h3><span class="n">2</span>שורות הגבייה</h3><div class="tbl-wrap"><table><thead><tr><th></th><th>#</th><th>לקוח</th><th class="a">ריבית</th><th class="a">החזר קרן</th></tr></thead><tbody>${rows.map((r, i) => `<tr data-key="${esc(r._k)}"><td>${ck(ctx, r._k)}</td><td>${i + 1}</td><td>${esc(r.n)}</td><td class="a">${money(+r.i || 0)}</td><td class="a">${money(+r.p || 0)}</td></tr>`).join('')}
    <tr class="tot"><td></td><td></td><td>סה״כ</td><td class="a">${money(c.interest)}</td><td class="a">${money(c.principal)}</td></tr></tbody></table></div>
  <div class="note info pl-princ">החזרי קרן שנגבו מלקוחות: <b class="num">${money(c.principal)}</b> — למעקב גבייה בלבד. לא נוספים להשקעה, לגידול החודשי, למשכורות או ליתרת הפתיחה של החודש הבא.</div>
  ${(a.loans || []).length ? `<h3><span class="n">3</span>הלוואות</h3><div class="tbl-wrap"><table><tbody>${a.loans.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.n)}</td><td class="a">${money(l.a)}</td></tr>`).join('')}<tr class="tot"><td></td><td>סה״כ הלוואות</td><td class="a">${money(c.loansTotal)}</td></tr></tbody></table></div><p class="small muted">ההלוואות מוצגות לפירוט ואינן חלק מחישוב קרן הקו.</p>` : ''}</div>`;
}
function morningView(ctx, vis) {
  if (ctx.a.kind === 'pmonth' && ctx.a._line) return plineView(ctx, vis);
  const a = ctx.a; const c = calcMorning(a); const pm = a.kind === 'pmonth';
  const visSet = new Set(vis.map(v => v.ref));
  const rowsI = (a.rows || []).filter(r => r.i && visSet.has(r._k)), rowsP = (a.rows || []).filter(r => r.p && visSet.has(r._k));
  const tbl = (rows, f) => `<div class="tbl-wrap"><table><thead><tr><th></th><th>#</th><th>לקוח</th><th class="a">סכום</th></tr></thead><tbody>${rows.map((r, i) => `<tr data-key="${esc(r._k)}"><td>${ck(ctx, r._k)}</td><td>${i + 1}</td><td>${esc(r.n)}</td><td class="a">${money(r[f])}</td></tr>`).join('')}<tr class="tot"><td></td><td></td><td>סה״כ ${f === 'i' ? 'ריבית' : 'קרן'}</td><td class="a">${money(f === 'i' ? c.interest : c.principal)}</td></tr></tbody></table></div>`;
  const prev = a.prev; const chain = prev ? r2(c.keren - prev.final) : null;
  return `<div class="rep">
  ${prev ? `<div class="note ${chain ? 'warn' : 'ok'}">${chain ? `הקרן הקיימת (${fmt(c.keren)}) שונה מהקרן הסופית של החשבון הקודם מ-${prev.month ? pmMonth(prev.month) : dmy(prev.date)} (${fmt(prev.final)}) בהפרש של ${fmt(chain)} ₪.` : `✓ הקרן הקיימת שווה לקרן הסופית של החשבון הקודם (${prev.month ? pmMonth(prev.month) : dmy(prev.date)}) — הקרן נספרת פעם אחת בלבד.`}</div>` : '<div class="note info">זה חשבון הבוקר הראשון — הקרן הקיימת היא הקרן הפותחת.</div>'}
  ${ctx.filter || ctx.coll ? '<div class="note warn">מוצגות רק השורות שתואמות לסינון. הסיכומים מחושבים על כל החשבון.</div>' : ''}
  ${pm ? pmBarHTML(a.rp ?? null, { unknown: a.rp == null, note: a.rp == null && a.finalKeren != null ? `הסיכום השמור: קרן סופית <b class="num">${money(a.finalKeren)}</b>` : '' }) : ''}
  <h3><span class="n">1</span>ריבית שנגבתה</h3>${tbl(rowsI, 'i')}
  <h3><span class="n">2</span>קרן שנגבתה</h3>${tbl(rowsP, 'p')}
  <h3><span class="n">3</span>חלוקת הריבית</h3><div class="tbl-wrap"><table><tbody>
    <tr><td>ריבית (100%)</td><td class="a">${money(c.interest)}</td></tr><tr><td>${pm ? 'יתרת הריבית לחלוקה' : 'רובי'} (<span data-m="rp">${fmt(c.rp)}</span>%)</td><td class="a" data-m="robi">${money(c.robi)}</td></tr>
    <tr><td>${pm ? 'לקרן הקו' : 'הקו'} (<span data-m="lp">${fmt(c.lp)}</span>%)</td><td class="a" data-m="line">${money(c.line)}</td></tr><tr><td>פחות משלוחים</td><td class="a">${money(-c.courier)}</td></tr>
    <tr class="tot"><td>הקו אחרי משלוחים</td><td class="a" data-m="lineRem">${money(c.lineRem)}</td></tr></tbody></table></div>
  <h3><span class="n">4</span>בניית הקרן</h3><div class="tbl-wrap"><table><tbody>
    <tr><td>קרן שנגבתה</td><td class="a">${money(c.principal)}</td></tr><tr><td>הקו אחרי משלוחים</td><td class="a" data-m="lineRem">${money(c.lineRem)}</td></tr>
    <tr><td>קרן קיימת</td><td class="a">${money(c.keren)}</td></tr><tr class="tot"><td>סה״כ כל הקרנות</td><td class="a" data-m="kerenTotal">${money(c.kerenTotal)}</td></tr></tbody></table></div>
  <h3><span class="n">5</span>הלוואות</h3><div class="tbl-wrap"><table><thead><tr><th>#</th><th>הלוואה</th><th class="a">סכום</th></tr></thead><tbody>${(a.loans || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.n)}</td><td class="a">${money(l.a)}</td></tr>`).join('')}<tr class="tot"><td></td><td>סה״כ הלוואות</td><td class="a">${money(c.loansTotal)}</td></tr></tbody></table></div>
  <h3><span class="n">6</span>סיכום סופי</h3><div class="tbl-wrap"><table><tbody>
    <tr><td>הקו אחרי משלוחים</td><td class="a" data-m="lineRem">${money(c.lineRem)}</td></tr><tr><td>קרן שנגבתה</td><td class="a">${money(c.principal)}</td></tr><tr><td>קרן קיימת</td><td class="a">${money(c.keren)}</td></tr>
    <tr><td>סה״כ כל הקרנות</td><td class="a" data-m="kerenTotal">${money(c.kerenTotal)}</td></tr><tr><td>פחות הלוואות</td><td class="a">${money(-c.loansTotal)}</td></tr>
    <tr class="final ${c.final < 0 ? 'negbg' : ''}"><td>סה״כ סופי</td><td class="a" data-m="final">${money(c.final)}</td></tr></tbody></table></div>
  ${a.kerenFix ? `<p class="small muted">תיקון שרשרת קרן מתועד: ${esc(a.kerenFix.note || '')}</p>` : ''}
  <p class="small muted">לשליחת וואטסאפ מחשבון בוקר, המספר נלקח מהיסטוריית הלקוח (פיצול/איסוף) כשיש לו מספר אחד בלבד.</p></div>`;
}

// ״＋ הוסף טלפון״ בשורת לקוח בלי מספר (פיצול): שדה במקום, שמירה מיידית בשרת לפי מזהה הלקוח (rec-phone.js).
// מעדכן רק את המקום של הטלפון בשורה (בלי לצייר את המסך מחדש) — הגלילה והסימונים נשארים בדיוק כמו שהם
function phAddHTML(ctx, r) {
  if (!App.can.finance) return '<span class="neg">אין טלפון</span>';
  return `<span class="phslot" data-phslot="${esc(r._k)}">${phSlot(ctx, r)}</span>`;
}
function phSlot(ctx, r) {
  if (r.ph) return `<a class="num" href="tel:${esc(r.ph)}">${esc(fmtPhone(r.ph))}</a>`;
  const E = ctx.phEd && ctx.phEd.key === r._k ? ctx.phEd : null;
  if (!E) return `<button type="button" class="btn ghost sm phadd" data-phadd="${esc(r._k)}" aria-label="הוסף טלפון ל${esc(r.n)}">＋ הוסף טלפון</button>`;
  return `<span class="phed"><input class="in num" id="phed-in" type="tel" inputmode="tel" dir="ltr" maxlength="20" placeholder="05X-XXXXXXX" value="${esc(E.v || '')}" aria-label="מספר טלפון של ${esc(r.n)}"${E.busy ? ' disabled' : ''}><button type="button" class="btn sm" data-phok${E.busy ? ' disabled' : ''}>${E.busy ? 'שומר…' : 'שמור'}</button><button type="button" class="btn ghost sm" data-phno${E.busy ? ' disabled' : ''}>ביטול</button>${E.err ? `<span class="phed-err" role="alert">${esc(E.err)}</span>` : ''}</span>`;
}
const phRec = (ctx, k) => (ctx.a.records || []).concat(ctx.a.xstash || []).find(x => x && x._k === k);
function phPaint(ctx, k, focus) {
  HOLD = null; // המשתמש עובד בשורה — לא מחזירים את הגלילה לעוגן של הציור הקודם (פתיחת המקלדת משנה את גובה המסך)
  const slot = ctx.view.querySelector(`[data-phslot="${window.CSS.escape(k)}"]`), r = phRec(ctx, k); if (!slot || !r) return;
  slot.innerHTML = phSlot(ctx, r); phBind(ctx, slot, k);
  const i = $('#phed-in', slot); if (i && focus) { i.focus({ preventScroll: true }); try { i.setSelectionRange(i.value.length, i.value.length); } catch { /* */ } }
}
function phClose(ctx) { const k = ctx.phEd && ctx.phEd.key; ctx.phEd = null; if (k) phPaint(ctx, k); }
function phBind(ctx, slot, k) {
  slot.onclick = (ev) => ev.stopPropagation();
  const b = $('[data-phadd]', slot);
  if (b) b.onclick = () => { if (ctx.phEd && ctx.phEd.busy) return; const old = ctx.phEd && ctx.phEd.key; ctx.phEd = { key: k, v: '', err: '', busy: false, op: uid() }; if (old && old !== k) phPaint(ctx, old); phPaint(ctx, k, true); };
  const inp = $('#phed-in', slot), E = ctx.phEd; if (!inp || !E) return;
  inp.oninput = () => { E.v = inp.value; const x = $('.phed-err', slot); if (x) { E.err = ''; x.hidden = true; } };
  inp.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); phSave(ctx); } else if (ev.key === 'Escape' && !E.busy) phClose(ctx); };
  $('[data-phok]', slot).onclick = () => phSave(ctx);
  $('[data-phno]', slot).onclick = () => { if (!E.busy) phClose(ctx); };
}
function bindPhAdd(ctx) { $$('[data-phslot]', ctx.view).forEach(s => phBind(ctx, s, s.dataset.phslot)); }
async function phSave(ctx) {
  const E = ctx.phEd; if (!E || E.busy) return;
  const v = String(E.v || '').trim();
  const chk = checkPhone(v), bad = !v ? 'כתוב מספר טלפון' : chk.ok ? '' : 'המספר לא תקין: ' + chk.why;
  if (bad) { E.err = bad; return phPaint(ctx, E.key, true); }
  if (E.sig !== v) { E.sig = v; E.op = uid(); } // אותו מספר בניסיון חוזר — אותו מזהה פעולה (לא נרשם פעמיים)
  E.busy = true; E.err = ''; phPaint(ctx, E.key); SaveCtl.saving();
  try {
    const r = await save('POST', `/api/accounts/${ctx.a.id}/rec-phone`, { key: E.key, phone: v, opId: E.op }, { queue: false, label: 'הוספת טלפון' });
    const ks = new Set(r.keys && r.keys.length ? r.keys : [E.key]);
    (ctx.a.records || []).concat(ctx.a.xstash || []).forEach(x => { if (x && ks.has(x._k) && !x.ph) x.ph = r.ph; });
    (ctx.items || []).forEach(it => { if (!it.phone && (ks.has(it.ref) || (it.parts || []).some(p => ks.has(p._k)))) it.phone = r.ph; }); // וואטסאפ פרטי — המספר החדש
    let later = false; if (r.version > ctx.a._version) { later = r.version > ctx.a._version + 1; ctx.a._version = r.version; }
    ctx.phEd = null; SaveCtl.saved();
    ks.forEach(k => phPaint(ctx, k));
    toast(`הטלפון נשמר${r.works ? ' · עודכן גם בדף הגבייה' : ''}${r.client ? ' · ובכרטיס הלקוח' : ''}`);
    if (later) freshLoad(ctx).catch(() => {});
  } catch (err) {
    SaveCtl.failed(); E.busy = false; E.err = 'לא נשמר — ' + (err.network ? 'אין תשובה מהשרת. לחץ ״שמור״ שוב — לא יירשם פעמיים.' : err.message);
    if (!err.network) E.op = uid();
    phPaint(ctx, E.key, true);
  }
}
// ---------- חשבון גובים ----------
function collectorsView(ctx, vis) {
  const a = ctx.a; const c = calcCollectors(a.entries || []);
  const visSet = new Set(vis.map(v => v.ref));
  const byKey = new Map((a.entries || []).map(e => [e, e._k]));
  // calcCollectors מחזיר שורות בלי מפתח; משייכים לפי סדר (שם+סכום) בתוך הגובה
  const rowsOf = (g, k) => { const src = (a.entries || []).filter(e => ((e.c || '').trim() || 'ללא גובה') === g.c && (k === 'e' ? e.k === 'e' : e.k !== 'e')); return src.slice().sort((x, y) => String(x.n || '(ללא שם)').localeCompare(String(y.n || '(ללא שם)'), 'he')); };
  return `${c.groups.map(g => { const debts = rowsOf(g, 'd').filter(e => visSet.has(e._k)); if (!debts.length && (ctx.filter || ctx.coll)) return ''; const exps = rowsOf(g, 'e'); return `<div class="card"><div class="row sp"><h2>${esc(g.c)}</h2><span class="muted small">${g.debts.length} חובות · ${g.exps.length} הוצאות</span></div>
    <div class="grid" style="margin-bottom:8px"><div><div class="muted small">גבייה ברוטו</div><b>${money(g.debtTotal)}</b></div><div><div class="muted small">הוצאות</div><b>${money(g.expTotal)}</b></div><div><div class="muted small">נטו אחרי הוצאות</div><b>${money(g.net)}</b></div></div>
    <div class="list">${debts.map(e => `<div class="li ${ctx.sel.has(e._k) ? 'sel' : ''}" data-key="${esc(e._k)}">${ck(ctx, e._k)}<div class="t">${esc(e.n || '(ללא שם)')}</div><div class="a">${money(num(e.a))}</div><div class="m">${e.t ? `<span class="num">${esc(e.t)}</span>` : ''}${e.by && e.by !== '@' ? `<span>גובה אחראי: ${esc(g.c)} · אסף בפועל: ${esc(e.by)}</span>` : ''}</div></div>`).join('')}</div>
    ${exps.length ? `<details style="margin-top:8px"><summary>הוצאות (${exps.length}) · ${money(g.expTotal)}</summary><div class="list">${exps.map(e => `<div class="li noc"><div class="t">${esc(e.n)}</div><div class="a">${money(num(e.a))}</div></div>`).join('')}</div></details>` : ''}</div>`; }).join('')}
  <div class="card"><h2>סיכום כללי</h2><div class="tbl-wrap"><table><thead><tr><th>גובה</th><th class="a">גבייה ברוטו</th><th class="a">הוצאות</th><th class="a">נטו</th></tr></thead><tbody>${c.groups.map(g => `<tr><td>${esc(g.c)}</td><td class="a">${money(g.debtTotal)}</td><td class="a">${money(g.expTotal)}</td><td class="a">${money(g.net)}</td></tr>`).join('')}
  <tr class="tot"><td>סה״כ</td><td class="a">${money(c.totalDebts)}</td><td class="a">${money(c.totalExp)}</td><td class="a">${money(c.totalNet)}</td></tr></tbody></table></div>
  ${c.dups.length ? `<div class="note warn">שמות שמופיעים אצל יותר מגובה אחד: ${c.dups.map(d => esc(d.n) + ' (' + d.cs.map(esc).join(', ') + ')').join(' · ')}</div>` : ''}
  ${c.noCollector ? '<div class="note warn">יש שורות בלי גובה.</div>' : ''}</div>`;
}

// ---------- פיצול ----------
function splitView(ctx, vis) {
  const a = ctx.a; const visSet = new Set(vis.map(v => v.ref));
  const c = calcSplit(a.records || []); const MG = mgGroups(a.records || []);
  const merged = ctx.coll ? [] : vis.filter(v => v.mg);
  const hiddenIn = (b) => ctx.coll ? 0 : r2(sum(b.sections.flatMap(s => s.rows).filter(r => r.mg && MG.get(r.mg)).map(r => num(r.a))));
  const mrow = (it) => `<div class="li mgrow ${ctx.sel.has(it.ref) ? 'sel' : ''}" data-key="${esc(it.ref)}">${ck(ctx, it.ref)}<div class="t">${esc(it.name)} — ${money(it.amount)} <span class="pill acc">${it.parts.length} חובות</span></div><div class="a">${money(it.amount)}</div>
    <div class="m" style="flex-basis:100%"><div class="mgp-notes">הערות: ${esc(collNotes(it.parts))}</div></div>
    <div class="m" style="flex-basis:100%"><details class="mgdet2"><summary>פירוט</summary><div class="tbl-wrap"><table><thead><tr><th>גובה</th><th class="a">סכום</th><th>שעה</th><th>סטטוס</th></tr></thead><tbody>${it.parts.map(x => `<tr><td>${esc(String(x.c || '').trim() || 'ללא גובה')}</td><td class="a">${money(num(x.a))}</td><td>${esc(x.t || '')}</td><td>${esc(partStatus(x))}</td></tr>`).join('')}</tbody><tfoot><tr><td><b>סה״כ</b></td><td class="a"><b>${money(it.amount)}</b></td><td></td><td></td></tr></tfoot></table></div>${App.can.finance ? `<button class="btn plain sm" data-mgun="${esc(it.mg)}">בטל איחוד</button>` : ''}</details></div></div>`;
  const rec = (r) => `<div class="li ${ctx.sel.has(r._k) ? 'sel' : ''}" data-key="${esc(r._k)}">${ck(ctx, r._k)}<div class="t">${esc(r.n)} ${r.pp ? `<span class="pill acc">חלק ${esc(r.pp)}</span>` : ''}${r.mg && MG.get(r.mg) ? ` <span class="pill acc">חוב מאוחד · סה״כ ${money(mgTotal(MG.get(r.mg)))}</span>${ctx.coll ? ` <span class="pill acc">חלקו של ${esc(String(r.c || '').trim())} ${money(collShare(MG.get(r.mg), r.c))}</span>` : ''}` : ''}${r.h === 'קשה' ? ' <span class="pill err">קשה</span>' : ''}${r.na ? ' <span class="pill acc">לא ענו</span>' : ''}${r.cons ? ' <span class="pill acc">מאוחד</span>' : ''}</div><div class="a">${money(num(r.a))}</div>
    <div class="m">${consBtn(r)}${r.t ? `<span class="num">${esc(r.t)}</span>` : ''}${r.ph ? `<a class="num" href="tel:${esc(r.ph)}">${esc(fmtPhone(r.ph))}</a>` : phAddHTML(ctx, r)}${r.gnote ? `<span class="wnote">✎ ${esc(r.gnote)}</span>` : ''}${r.note ? `<span>${esc(r.note)}</span>` : ''}</div></div>`;
  const D = a._day; const dxOf = (cn) => D ? D.exp.filter(x => collKey(cleanColl(x.c)) === collKey(cn)) : [];
  const dayBox = (cn) => { if (!D) return ''; const xs = dxOf(cn), et = r2(sum(xs.map(x => num(x.a)))), got = D.got[collKey(cn)] || 0; if (!xs.length && !got) return '';
    return `<div class="dayx">${xs.length ? `<h3 style="margin:10px 0 4px">הוצאות</h3><div class="list">${xs.map(x => `<div class="li noc"><div class="t">${x.t ? `<span class="num">${esc(x.t)}</span> · ` : ''}${esc(String(x.n || '').trim() || 'הוצאה')}</div><div class="a">${money(num(x.a))}</div></div>`).join('')}</div>` : ''}
      <dl class="kv" style="margin-top:6px"><dt>נגבה בפועל (איסוף יום)</dt><dd>${money(got)}</dd><dt>סה״כ הוצאות</dt><dd>${money(et)}</dd><dt>נטו למסירה</dt><dd><b>${money(r2(got - et))}</b></dd></dl></div>`; };
  const blockNames = new Set(c.blocks.map(b => collKey(b.c)));
  const xEmpty = (ctx.xcolls || []).filter(cn => !blockNames.has(collKey(cn)) && !ctx.filter && (!ctx.coll || collKey(ctx.coll) === collKey(cn)))
    .map(cn => `<div class="card spx" data-xc="${esc(cn)}"><div class="row sp"><h2>${esc(cn)}</h2><b>${money(0)}</b></div><div class="muted small">0 לקוחות</div>${App.can.finance ? `<button class="btn sm" type="button" data-spassign="${esc(cn)}" style="margin-top:8px">שייך לקוח לגובה</button>` : ''}</div>`).join('');
  const xOnlyCards = D ? [...new Map(D.exp.filter(x => collKey(cleanColl(x.c)) && !blockNames.has(collKey(cleanColl(x.c)))).map(x => [collKey(cleanColl(x.c)), cleanColl(x.c)])).values()]
    .filter(cn => !ctx.filter && (!ctx.coll || collKey(ctx.coll) === collKey(cn))).map(cn => `<div class="card"><div class="row sp"><h2>${esc(cn)}</h2><b>${money(0)}</b></div><div class="muted small">אין גביות בפיצול היום</div>${dayBox(cn)}</div>`).join('') : '';
  const blocks = c.blocks.map(b => { const rows = b.sections.flatMap(s => s.rows.map(r => ({ r, s: s.t }))).filter(x => visSet.has(x.r._k)); if (!rows.length && (ctx.filter || ctx.coll) && !(dxOf(b.c).length && !ctx.filter && collKey(ctx.coll) === collKey(b.c))) return '';
    const hid = hiddenIn(b);
    return `<div class="card"><div class="row sp"><h2>${esc(b.c === CHANGE ? 'לשנות במערכת' : b.c === NOC_SP ? 'ללא גובה (להשלים)' : b.c)}</h2><b>${money(b.total)}</b></div><div class="muted small">${b.count} לקוחות${hid ? ` · כולל ${money(hid)} של לווים מאוחדים (מוצגים למעלה ב״לווים מאוחדים״)` : ''}</div>
    <div class="list" style="margin-top:8px">${b.sections.map(s => { const rs = s.rows.filter(r => visSet.has(r._k)); return (s.t ? `<div class="grp"><span>${esc(s.t)}</span><span class="s">${money(s.total)}</span></div>` : '') + rs.map(rec).join(''); }).join('')}</div>${dayBox(b.c)}</div>`; }).join('') + xOnlyCards;
  const sides = c.sides.filter(r => visSet.has(r._k));
  const mcard = merged.length ? `<div class="card mgcard"><div class="row sp"><h2>לווים מאוחדים</h2><b>${money(r2(sum(merged.map(m => m.amount))))}</b></div><div class="muted small">שורה אחת לכל לווה, עם הסכום הכולל לתשלום היום. החשבון של כל גובה נשאר בכרטיס שלו (בחר את הגובה למעלה).</div><div class="list" style="margin-top:8px">${merged.map(mrow).join('')}</div></div>` : '';
  const fx = (a._foreign || []);
  const fwarn = fx.length && App.can.finance ? `<div class="note warn no-print" id="fornote"><b>נמצאו ${fx.length} שורות שהגיעו מחשבון של יום אחר</b> (העתק זהה של שורות מ־${[...new Set(fx.map(x => dmy(x.from)))].join(', ')}): ${fx.slice(0, 6).map(x => esc(x.n) + ' ' + money(num(x.a))).join(' · ')}${fx.length > 6 ? ' …' : ''}<br><button class="btn danger sm" id="forrm" style="margin-top:6px">הסר אותן מהחשבון הזה בלבד</button> <span class="small">החשבון של היום הקודם לא משתנה. אפשר גם לייבא שוב את האקסל של היום.</span></div>` : '';
  return `${fwarn}${mcard}${xEmpty}${blocks}${sides.length ? `<div class="card"><div class="row sp"><h2>לא נגבה היום</h2><b>${money(c.sideTotal)}</b></div><div class="list">${sides.map(rec).join('')}</div></div>` : ''}
  <div class="card"><h2>סיכום</h2><dl class="kv"><dt>לקוחות</dt><dd>${customerCount(a.records)}</dd><dt>סה״כ גובים</dt><dd>${money(c.grand)}</dd>${c.specialTotal ? `<dt>לשנות / ללא גובה</dt><dd>${money(c.specialTotal)}</dd>` : ''}${c.sideTotal ? `<dt>לא נגבה היום</dt><dd>${money(c.sideTotal)}</dd>` : ''}<dt>סה״כ הכול</dt><dd>${money(c.all)}</dd></dl>
  ${MG.size && ctx.coll ? `<details class="mgview" style="margin-top:8px"><summary>לקוחות עם כמה חובות (${MG.size})</summary><div class="list">${[...MG.values()].map(g => `<div class="li noc"><div class="t">${esc(String(g[0].n || '').trim())}</div><div class="a">${money(mgTotal(g))}</div><div class="m">${g.map(x => `<span>${esc(String(x.c || '').trim() || 'ללא גובה')} — ${money(num(x.a))}</span>`).join('')}</div></div>`).join('')}</div></details>` : ''}
  ${c.dups.filter(d => !MG.size || !(a.records || []).some(r => r.mg && normName(r.n) === normName(d.n))).length ? `<div class="note warn">אותו שם אצל כמה גובים: ${c.dups.filter(d => !(a.records || []).some(r => r.mg && normName(r.n) === normName(d.n))).map(d => esc(d.n) + ' (' + d.cs.map(esc).join(', ') + ')').join(' · ')}</div>` : ''}</div>`;
}

// ---------- איסוף יום ----------
function workView(ctx, vis) {
  const a = ctx.a; const visSet = new Set(vis.map(v => v.ref));
  const es = (a.entries || []).filter(e => e && (e.n || e.a));
  const rawExp = (a.expenses || []).filter(x => x && (x.n || x.a));
  const expOf = (name) => rawExp.filter(x => !name ? true : name === NOC_SP ? !collKey(cleanColl(x.c)) : collKey(cleanColl(x.c)) === collKey(name));
  // גובה שיש לו רק הוצאה (עוד בלי גביות היום) מקבל כרטיס משלו
  const xOnly = () => { const names = [...new Map(rawExp.filter(x => collKey(cleanColl(x.c))).map(x => [collKey(cleanColl(x.c)), cleanColl(x.c)])).values()]; return names.map(n => { const xl = wExpList({ expenses: expOf(n) }); const et = sum(xl.map(x => x.a)); return { name: n, calc: calcWork([]), exp: xl, expTotal: et, net: r2(0 - et) }; }); };
  const groups = workGroups(es, wExpList(a)) || (!es.length && rawExp.some(x => collKey(cleanColl(x.c))) ? xOnly() : [{ name: '', calc: calcWork(es), exp: wExpList(a), expTotal: sum(wExpList(a).map(x => x.a)), net: r2(calcWork(es).total - sum(wExpList(a).map(x => x.a))) }]);
  const byIdx = es; // calcWork מחזיר i = אינדקס בתוך הרשימה של הקבוצה
  const html = groups.map(g => {
    const list = g.name ? es.filter(e => (g.name === NOC_SP ? !collKey(cleanColl(e.c)) : collKey(cleanColl(e.c)) === collKey(g.name))) : es;
    const rows = g.calc.rows.map(r => list[r.i]).filter(e => e && visSet.has(e._k));
    const gx = expOf(g.name);
    const keepForExp = gx.length && !ctx.filter && (!ctx.coll || collKey(ctx.coll) === collKey(g.name));
    if (!rows.length && (ctx.filter || ctx.coll) && !keepForExp) return '';
    if (g.name && !g.calc.count && !gx.length && !g.calc.spGot) return ''; // גובה שיש לו רק גבייה מיוחדת (עוד בלי גבייה) — מוצג רק במקטע ״גבייה מיוחדת״
    // נטו למסירה = נגבה בפועל פחות ההוצאות של הגובה באותו יום. הצפוי והנשאר — חובות הלקוחות בלבד
    const netGot = r2(g.calc.gotTotal - g.expTotal);
    return `<div class="card wgcard" data-wg="${esc(g.name)}"><div class="row sp"><h2>${esc(g.name || 'איסוף')}</h2><span class="muted small">${g.calc.count} לקוחות</span></div>
    <div class="grid" style="margin-bottom:8px"><div><div class="muted small">גבייה ברוטו (צפוי)</div><b>${money(g.calc.total)}</b></div><div><div class="muted small">נגבה בפועל</div><b class="wg-got">${money(g.calc.gotTotal)}</b>${g.calc.spGot ? `<div class="small muted wg-spgot">כולל גבייה מיוחדת ${money(g.calc.spGot)}</div>` : ''}</div><div><div class="muted small">נשאר</div><b>${money(g.calc.left)}</b></div>
    ${App.can.finance ? `<div><div class="muted small">סה״כ הוצאות</div><b class="wg-exp">${money(g.expTotal)}</b></div><div class="wg-netbox"><div class="muted small">נטו למסירה</div><b class="wg-net">${money(netGot)}</b></div>` : ''}</div>
    <div class="list">${rows.map(e => workRow(ctx, e, g.name)).join('')}</div>
    ${gx.length && App.can.finance ? `<div class="wg-x"><h3 style="margin:10px 0 4px">הוצאות</h3><div class="list">${gx.map(x => `<div class="li noc"><div class="t">${x.t ? `<span class="num">${esc(x.t)}</span> · ` : ''}${esc(String(x.n || '').trim() || 'הוצאה')}</div><div class="a">${money(num(x.a))}</div></div>`).join('')}</div></div>` : ''}
    ${App.can.finance && g.name ? `<div class="small muted" style="margin-top:6px">צפוי פחות הוצאות (החישוב של התוכנה הקודמת): ${money(g.net)}</div>` : ''}
    ${g.name && !ctx.filter ? (settleCss(), groupSettle(a, g)) : ''}</div>`;
  }).join('');
  const all = calcWork(es); const ex = sum(wExpList(a).map(x => x.a));
  return `<div class="kpis"><div class="kpi"><div class="l">צפוי</div><div class="v">${money(all.total)}</div></div><div class="kpi good"><div class="l">נגבה</div><div class="v">${money(all.gotTotal)}</div></div><div class="kpi bad"><div class="l">נשאר</div><div class="v">${money(all.left)}</div></div>${App.can.finance ? `<div class="kpi"><div class="l">הוצאות</div><div class="v">${money(ex)}</div></div>` : ''}</div>
  ${html}${!ctx.filter && !ctx.coll ? allSettle(a) : ''}${App.can.finance ? '<p class="small muted">״נטו למסירה״ = נגבה בפועל פחות ההוצאות של הגובה באותו יום. ״גבייה ברוטו (צפוי)״ ו״נשאר״ — חובות הלקוחות בלבד.</p>' : ''}
  <button class="btn ghost no-print" id="hist">היסטוריית סימונים ותיקונים</button>`;
}
// ״הערת מנהל״ — שורה אדומה קומפקטית מתחת לשם / להערה הרגילה (לחיצה = פעולות)
const mnWrap = (ctx, e) => { const h = mnBlockHTML(mnFor(ctx.mn, e, ctx.a.date), { mode: App.can.finance ? 'mgr' : 'view', c: e.c, rk: e._k }); return h ? `<div class="wnotes mnwrap">${h}</div>` : ''; };
export function workRow(ctx, e, gname) {
  const s = normStatus(e.s); const mk = ctx.mk && ctx.mk.get(e._k); const busy = mk && mk.st === 'saving';
  const courier = e.by && e.by !== '@' ? `<span>גובה אחראי: <b>${esc(cleanColl(e.c) || gname)}</b> · אסף בפועל: <b>${esc(e.by)}</b></span>` : (e.by === '@' ? `<span>נאסף ע״י הגובה</span>` : '');
  return `<div class="li ${s === 'נאסף' ? 'got' : ''} ${ctx.sel.has(e._k) ? 'sel' : ''} link" data-row="${esc(e._k)}" data-key="${esc(e._k)}">${e.sp ? '' : ck(ctx, e._k)}
    <div class="t">${e.t ? (App.can.finance ? `<button type="button" class="ef num" data-ef="t" data-efk="${esc(e._k)}" aria-label="עריכת השעה ${esc(e.t)} של ${esc(e.n)}">${esc(e.t)}</button> · ` : `<span class="num">${esc(e.t)}</span> · `) : ''}${esc(e.n)} ${s ? `<span class="pill ${s === 'נאסף' ? 'ok' : s === 'לא נאסף' ? 'err' : s === 'לא ענו' ? 'acc' : 'warn'}">${esc(s)}</span>` : ''}${e.h === 'קשה' ? ' <span class="pill err">קשה</span>' : ''}${e.pp ? ` <span class="pill acc">חלק ${esc(e.pp)}</span>` : ''}</div>
    ${e.cn ? `<div class="wnote cnote" data-cn="${esc(e._k)}">הערה לגובה: ${esc(e.cn)}</div>` : ''}
    ${(e._notes || []).length ? `<div class="wnotes">${e._notes.map(t => `<div class="wnote">✎ ${esc(t)}</div>`).join('')}</div>` : ''}
    ${mnWrap(ctx, e)}
    <div class="a">${App.can.finance ? `<button type="button" class="ef" data-ef="a" data-efk="${esc(e._k)}" aria-label="עריכת הסכום של ${esc(e.n)}">${money(num(e.a))}</button>` : money(num(e.a))}${s === 'נאסף' && e.ga != null && e.ga !== '' && !e.pay ? `<div class="small muted">נגבה ${money(e.ga)}</div>` : ''}</div>
    ${s === 'נאסף' && e.ga != null && e.ga !== '' && !e.pay && num(e.ga) < num(e.a) ? `<div class="dgline galine"><span>מתוכנן ${money(num(e.a))}</span><span>| נגבה בפועל ${money(num(e.ga))}</span><span>| נותר לגבייה ${money(r2(num(e.a) - num(e.ga)))}</span><span class="pill warn">נגבה חלקית</span></div>` : ''}
    ${s === 'נאסף' && e.ga != null && e.ga !== '' && !e.pay && num(e.ga) > num(e.a) ? `<div class="dgline galine ovline"><span>מתוכנן ${money(num(e.a))}</span><span>| נגבה בפועל ${money(num(e.ga))}</span><span>| שולם מעבר למתוכנן ${money(r2(num(e.ga) - num(e.a)))}</span><span class="pill ok">נגבה יותר</span></div>` : ''}
    ${e.areq ? `<div class="dgline areqline"><span class="pill warn">בקשה לשינוי סכום</span><span>${money(num(e.a))} ← ${money(num(e.areq.a))}</span>${e.areq.reason ? `<span class="small muted">סיבה: ${esc(e.areq.reason)}</span>` : ''}<span class="small muted">— לאישור ב״עדכוני גובים״</span></div>` : ''}
    ${dgLine(ctx, e)}
    ${ctx.part && ctx.part.key === e._k ? partPanel(ctx, e) : ''}
    <div class="m">${courier}${e.p ? `<a href="tel:${esc(e.p)}">${esc(fmtPhone(e.p))}</a>` : '<span class="neg">אין טלפון</span>'}${e.pmt ? `<span>${esc(e.pmt)}</span>` : ''}${e.addr ? `<span>📍 ${esc(e.addr)}</span>` : ''}${e.mk ? `<span>סומן ע״י ${esc(e.mk.u)} ${when(e.mk.at)}</span>` : ''}</div>
    <div class="st no-print"${busy ? ' aria-busy="true"' : ''}>${['נאסף', 'לא נאסף', 'לעבור', 'לא ענו'].map(x => `<button data-s="${x}" aria-pressed="${s === x}" data-mark="${esc(e._k)}|${s === x ? '' : x}"${busy ? ' disabled' : ''}>${x}</button>`).join('')}</div>
    ${busy ? `<div class="mkst no-print" role="status">⏳ שומר ${mk.s ? '״' + esc(mk.s) + '״' : 'ביטול סימון'}…</div>` : ''}
    ${mk && mk.st === 'err' ? `<div class="mkerr note err no-print" role="alert"><b>${mk.s ? '״' + esc(mk.s) + '״' : 'ביטול הסימון'} לא נשמר.</b> ${esc(mk.msg)}<div class="row" style="margin-top:6px"><button class="btn sm" data-mkretry="${esc(e._k)}">נסה שוב</button><button class="btn ghost sm" data-mkx="${esc(e._k)}">סגור</button></div></div>` : ''}
    ${ctx.edit && ctx.edit.key === e._k ? inlineEditor(ctx, e) : ''}
    ${!App.can.finance && s !== 'נאסף' ? `<div class="delent no-print">${s !== 'נאסף' ? `<button type="button" class="btn ghost sm partbtn" data-part="${esc(e._k)}" aria-expanded="${!!(ctx.part && ctx.part.key === e._k)}" aria-label="פיצול / תשלום חלקי — ${esc(e.n)}">פיצול / תשלום חלקי</button>` : ''}</div>` : ''}
    ${App.can.finance ? `<div class="delent no-print">${mnAddBtnHTML(e._k, 'btn sm ghost')}${s !== 'נאסף' ? `<button type="button" class="btn ghost sm partbtn" data-part="${esc(e._k)}" aria-expanded="${!!(ctx.part && ctx.part.key === e._k)}" aria-label="פיצול / תשלום חלקי — ${esc(e.n)}">פיצול / תשלום חלקי</button>` : ''}<button class="btn sm ghost" data-rhist="${esc(e._k)}" aria-label="היסטוריית שינויים של ${esc(e.n)}">היסטוריית שינויים</button><button class="btn sm ghost" data-edrow="${esc(e._k)}" aria-label="ערוך גבייה של ${esc(e.n)}"${ctx.edit && ctx.edit.key === e._k && ctx.edit.fields.length > 1 ? ' aria-expanded="true"' : ''}>✎ ערוך גבייה</button><button class="btn sm${collKey(cleanColl(e.c)) ? ' ghost' : ''}" data-assign="${esc(e._k)}" aria-label="${collKey(cleanColl(e.c)) ? 'העבר לגובה אחר' : 'שייך לגובה'}: ${esc(e.n)}">${collKey(cleanColl(e.c)) ? '⇄ העבר לגובה אחר' : '👤 שייך לגובה'}</button>${efGot(e) > 0 ? `<button class="btn danger sm" type="button" disabled aria-disabled="true" title="נגבו ${fmt(efGot(e))} ₪ — אי אפשר למחוק מהגבייה של היום" aria-label="מחיקה מהגבייה של היום חסומה — נגבו ${fmt(efGot(e))} ₪">🗑 מחק מהגבייה של היום</button>` : `<button class="btn danger sm" data-delent="${esc(e._k)}" aria-label="מחק מהגבייה של היום — ${esc(e.n)}">🗑 מחק מהגבייה של היום</button>`}</div>` : ''}</div>`;
}
// ״מחק גבייה״: מוחק רק את השורה שנבחרה (לפי המזהה שלה), בשרת. השורה יורדת מהמסך רק אחרי שהמחיקה נשמרה.
function delEntrySheet(ctx, key) {
  const e = (ctx.a.entries || []).find(x => x._k === key); if (!e) return;
  const g = cleanColl(e.c) || 'ללא גובה', t = normStatus(e.s) ? '' : (e.t || '');
  const s = openSheet(`<div class="hd"><h2>מחיקה מהגבייה של היום</h2><button class="x" data-close>×</button></div>
    <p style="font-size:17px;font-weight:700">למחוק מהגבייה של ${dmy(ctx.a.date)} את ${esc(e.n)} — ${fmt(num(e.a))} ₪ (${esc(g)})?</p>
    <dl class="kv"><dt>לקוח</dt><dd>${esc(e.n)}</dd><dt>סכום</dt><dd>${money(num(e.a))}</dd><dt>גובה</dt><dd>${esc(g)}</dd><dt>תאריך</dt><dd>${esc(weekday(ctx.a.date))} ${dmy(ctx.a.date)}</dd><dt>שעה</dt><dd>${t ? esc(t) : 'ללא שעה'}</dd>${normStatus(e.s) ? `<dt>סטטוס</dt><dd>${esc(normStatus(e.s))}</dd>` : ''}</dl>
    <p class="small muted">תימחק רק הגבייה הזו מרשימת האיסוף של היום. כרטיס הלקוח, החוב המקורי, תשלומים שנרשמו וגביות אחרות של ${esc(e.n)} לא משתנים.</p>
    <div id="delerr"></div>
    <div class="row"><button class="btn ghost xl" id="delno" style="flex:1">ביטול</button><button class="btn danger xl" id="delok" style="flex:1">מחק מהגבייה של היום</button></div>`);
  $('#delno', s.el).onclick = () => s.close();
  const opId = uid();
  $('#delok', s.el).onclick = async (ev) => {
    const b = ev.target; b.disabled = true; b.textContent = 'מוחק…'; SaveCtl.saving();
    try {
      const r = await save('POST', `/api/accounts/${ctx.a.id}/del-entry`, { key, opId }, { queue: false, label: 'מחיקת גבייה' });
      ctx.a.entries = (ctx.a.entries || []).filter(x => x._k !== key); if (r.version) ctx.a._version = r.version;
      ctx.sel.delete(key); persist(ctx); s.close(); redraw(ctx); SaveCtl.saved();
      toast(`${e.n} (${fmt(num(e.a))} ₪) נמחק מהגבייה של ${dmy(ctx.a.date)}`);
    } catch (err) {
      SaveCtl.failed(); b.disabled = err.status === 409; b.textContent = 'מחק מהגבייה של היום';
      $('#delerr', s.el).innerHTML = err.status === 409 ? `<div class="note err" role="alert">${esc(err.message)}</div>` : `<div class="note err">המחיקה לא נשמרה — השורה נשארה ברשימה. ${esc(err.network ? 'אין קליטה.' : err.message)} לחץ שוב כדי לנסות שוב (המחיקה לא תתבצע פעמיים).</div>`;
      if (err.status === 409) freshLoad(ctx, true).catch(() => {});
    }
  };
}
// סימון מהיר בשורה (״נאסף״ וכו׳). לכל שורה שמירה אחת בכל רגע; לכל ניסיון מזהה פעולה קבוע (opId) — לחיצה כפולה
// או ״נסה שוב״ אחרי תשובה שאבדה לא נרשמים פעמיים. בזמן השמירה השורה מציגה ״שומר…״ ורענון חי מחכה לסיומה,
// כך שתשובה ישנה מהשרת לא מציירת מצב קודם מעל סימון חדש.
const markBusy = (ctx) => !!ctx.mk && [...ctx.mk.values()].some(m => m.st === 'saving');
// ---- שמירת המקום ברשימה אחרי פעולה (באייפון Safari אין ״עיגון גלילה״ אוטומטי) ----
// לפני הציור מחדש נשמרים מזהה השורה (זו שלחצו עליה, או הראשונה שגלויה מתחת לשורת החיפוש) והגובה שלה במסך;
// אחרי הציור — ועם כל שינוי גובה של התוכן עד שהלוחות שמעל הרשימה סיימו להיטען — השורה מוחזרת בדיוק לאותו גובה,
// לפני שהמסך מצויר (ResizeObserver), כך שאין קפיצה אפילו לרגע. שורה שנמחקה / יצאה מהסינון — הבאה אחריה תופסת את מקומה;
// אם הייתה האחרונה — הקודמת נשארת גלויה. גלילה של המשתמש (מגע / גלגלת / מקלדת) משחררת את העיגון מיד.
let AKEY = null, HOLD = null, SKIP = null;
// גלילה של המשתמש: משחררים את העיגון; השורה שבשמירה עלולה לזוז ברשימה (למשל ״לעבור״) — לא עוגנים אליה אלא למה שהמשתמש רואה
const releaseAnchor = () => { if (AKEY) SKIP = AKEY.key; AKEY = null; HOLD = null; };
['touchmove', 'wheel'].forEach(ev => window.addEventListener(ev, releaseAnchor, { passive: true }));
window.addEventListener('keydown', (e) => { if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key) && !e.target.closest?.('input,textarea,select')) releaseAnchor(); });
document.addEventListener('pointerdown', (e) => { const r = e.target.closest?.('.li[data-key]'); if (r) { AKEY = { key: r.dataset.key, at: Date.now() }; SKIP = null; } else if (!e.target.closest?.('#sheet')) AKEY = null; }, true);
function anchorCapture(ctx) {
  const rows = [...ctx.view.querySelectorAll('.li[data-key]')]; if (!rows.length) return null;
  let el = AKEY && Date.now() - AKEY.at < 120000 ? rows.find(r => r.dataset.key === AKEY.key) : null;
  if (el) { const rc = el.getBoundingClientRect(); if (rc.bottom < 0 || rc.top > innerHeight) el = null; } // השורה שנלחצה כבר לא במסך — עוגנים לגלוי
  if (!el) { const sb = ctx.view.querySelector('.search'); const top = sb ? Math.max(0, sb.getBoundingClientRect().bottom) : 0; el = rows.find(r => r.dataset.key !== SKIP && r.getBoundingClientRect().bottom > top + 4); }
  if (!el) return null;
  const i = rows.indexOf(el);
  return { key: el.dataset.key, top: el.getBoundingClientRect().top, next: rows.slice(i + 1).map(r => r.dataset.key), prev: rows.slice(0, i).reverse().map(r => r.dataset.key) };
}
function anchorApply(ctx, A) {
  if (!A || !ctx.view.isConnected) return;
  const q = (k) => ctx.view.querySelector(`.li[data-key="${window.CSS.escape(k)}"]`);
  let el = q(A.key);
  if (!el) for (const k of A.next) { el = q(k); if (el) break; }
  if (!el) { for (const k of A.prev) { const p = q(k); if (p) { const d = p.getBoundingClientRect().bottom - A.top; if (Math.abs(d) > 0.5) window.scrollBy(0, d); return; } } return; }
  const d = el.getBoundingClientRect().top - A.top; if (Math.abs(d) > 0.5) window.scrollBy(0, d);
}
// ---- ״＋ הוספת גובה״ בפיצול: גובה קיים מהמאגר או חדש (נשמר ב״ניהול גובים״), נבחר מיד — גם בלי לקוחות ----
function addCollSheet(ctx) {
  const opId = uid(); let busy = false, all = [];
  const s = openSheet(`<div class="hd"><h2>הוספת גובה</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    <form id="spcf" novalidate><label class="f">שם הגובה<input class="in" id="spc-n" autocomplete="off" maxlength="40" required></label>
    <div class="list" id="spc-ex" hidden></div><div id="spc-err"></div>
    <div class="row"><button class="btn xl" type="submit" id="spc-ok" style="flex:2">הוסף גובה</button><button class="btn ghost xl" type="button" data-close style="flex:1">ביטול</button></div></form>`);
  get('/api/collectors/all').then(L => { all = L || []; }).catch(() => {});
  const inp = $('#spc-n', s.el);
  inp.oninput = () => { const q = normName(inp.value); const box = $('#spc-ex', s.el); const hits = q ? all.filter(x => normName(x.name).includes(q)).slice(0, 6) : [];
    box.hidden = !hits.length; box.innerHTML = hits.map(x => `<button type="button" class="li noc link" data-spex="${esc(x.name)}" style="text-align:start;width:100%"><div class="t">${esc(x.name)}</div><div class="m"><span>קיים במאגר${x.active ? '' : ' (לא פעיל — יחזור לפעילות)'}</span></div></button>`).join(''); };
  $('#spc-ex', s.el).onclick = (e) => { const b = e.target.closest('[data-spex]'); if (b) { inp.value = b.dataset.spex; $('#spc-ex', s.el).hidden = true; } };
  $('#spcf', s.el).onsubmit = async (ev) => {
    ev.preventDefault(); if (busy) return; // לחיצה כפולה — רשומה אחת
    const name = inp.value.trim(); if (!name) { $('#spc-err', s.el).innerHTML = '<div class="note err" role="alert">כתוב את שם הגובה</div>'; return; }
    busy = true; const b = $('#spc-ok', s.el); b.disabled = true; b.textContent = 'שומר…';
    try {
      const r = await save('POST', '/api/collectors/add', { name, opId }, { queue: false, label: 'הוספת גובה' });
      collsChanged();
      if (!(ctx.xcolls || []).some(x => collKey(x) === collKey(r.name))) ctx.xcolls = (ctx.xcolls || []).concat([r.name]);
      ctx.coll = r.name; persist(ctx); viewState.set('acc:' + ctx.id, { xcolls: ctx.xcolls });
      s.close(); redraw(ctx); toast(r.existed ? `${r.name} (קיים במאגר) נוסף לפיצול של היום` : `${r.name} נוסף למאגר ולפיצול של היום`);
    } catch (x) { busy = false; b.disabled = false; b.textContent = 'הוסף גובה'; $('#spc-err', s.el).innerHTML = `<div class="note err" role="alert">${esc(x.network ? 'אין קליטה — לחץ שוב, לא יירשם פעמיים.' : x.message)}</div>`; }
  };
  setTimeout(() => inp.focus(), 50);
}
// ״שייך לקוח לגובה״: בוחרים לקוח מהפיצול הנוכחי — השיוך נשמר דרך השמירה של הפיצול (יחד עם עריכות שעוד לא נשמרו)
function assignToSheet(ctx, cn) {
  const recs = (ctx.a.records || []).filter(r => r && (r.n || num(r.a)) && collKey(cleanColl(r.c)) !== collKey(cn));
  const s = openSheet(`<div class="hd"><h2>שייך לקוח ל${esc(cn)}</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    <input class="in" id="spa-q" type="search" placeholder="חיפוש לקוח בפיצול…" autocomplete="off">
    <div class="list" id="spa-l" style="margin-top:8px;max-height:55vh;overflow:auto"></div><div id="spa-err"></div>`);
  const paint = () => { const q = normName($('#spa-q', s.el).value); $('#spa-l', s.el).innerHTML = recs.filter(r => !q || normName(r.n).includes(q)).map(r => `<button type="button" class="li noc link" data-spk="${esc(r._k)}" style="text-align:start;width:100%"><div class="t">${esc(r.n)}</div><div class="a">${money(num(r.a))}</div><div class="m"><span>גובה: ${esc(cleanColl(r.c) || 'ללא גובה')}</span>${r.t ? `<span class="num">${esc(r.t)}</span>` : ''}</div></button>`).join('') || '<div class="empty">אין לקוחות לשיוך</div>'; };
  $('#spa-q', s.el).oninput = paint; paint();
  let busy = false;
  $('#spa-l', s.el).onclick = async (e) => {
    const b = e.target.closest('[data-spk]'); if (!b || busy) return; busy = true; b.disabled = true;
    const k = b.dataset.spk, r0 = recs.find(r => r._k === k), from = cleanColl(r0.c) || 'ללא גובה';
    try {
      const ok = R.splitAssign ? await R.splitAssign(ctx, k, cn) : false; if (!ok) throw new Error('השיוך לא נשמר — נסה שוב');
      s.close(); redraw(ctx); toast(`${r0.n} שויך ל${cn} (קודם: ${from})`);
    } catch (x) { busy = false; b.disabled = false; $('#spa-err', s.el).innerHTML = `<div class="note err" role="alert">${esc(x.message)}</div>`; }
  };
  setTimeout(() => $('#spa-q', s.el).focus(), 50);
}
// ---- ״הוספה של לקוח״: טופס קצר באותו מסך — נשמר מיד כשורה ״ממתין״ אצל הגובה שנבחר, בתאריך של הרשימה ----
function addClientSheet(ctx) {
  const a = ctx.a, opId = uid(); let busy = false, found = [];
  const s = openSheet(`<div class="hd"><div><h2>הוספה של לקוח</h2><div class="small muted">לאיסוף של ${esc(weekday(a.date))} ${dmy(a.date)}</div></div><button class="x" data-close aria-label="סגירה">×</button></div>
    <form id="acf" novalidate>
      <label class="f">גובה <span class="neg">*</span><select class="in" id="ac-c" required><option value="">בחר גובה…</option></select></label>
      <label class="f">חיפוש לקוח קיים (שם או טלפון)<input class="in" id="ac-q" type="search" autocomplete="off" placeholder="למשל: אבי או 050"></label>
      <div class="list" id="ac-found" hidden></div>
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
        <label class="f">שם הלקוח <span class="neg">*</span><input class="in" id="ac-n" required autocomplete="off"></label>
        <label class="f">סכום מתוכנן לאיסוף (₪) <span class="neg">*</span><input class="in num" id="ac-a" inputmode="decimal" required autocomplete="off"></label>
        <label class="f">טלפון<input class="in num" id="ac-p" type="tel" inputmode="tel" autocomplete="off"></label>
        <label class="f">שעת איסוף<input class="in num" id="ac-t" type="time"></label>
      </div>
      <label class="f">הערה<input class="in" id="ac-nt" autocomplete="off"></label>
      <div id="ac-err"></div>
      <button class="btn xl" type="submit" id="ac-ok" style="width:100%">הוסף לאיסוף היומי</button>
    </form>`);
  const sel = $('#ac-c', s.el);
  activeColls().then(L => { const all = [...new Set(L.concat(ctx.coll ? [ctx.coll] : []))]; sel.innerHTML = '<option value="">בחר גובה…</option>' + all.map(c => `<option ${ctx.coll && collKey(c) === collKey(ctx.coll) ? 'selected' : ''}>${esc(c)}</option>`).join(''); }).catch(() => {});
  // חיפוש לקוח קיים — ממלא שם וטלפון
  let qt; $('#ac-q', s.el).oninput = (e) => { clearTimeout(qt); const q = e.target.value.trim(); const box = $('#ac-found', s.el); if (q.length < 2) { box.hidden = true; return; }
    qt = setTimeout(async () => { try { found = (await get('/api/search?q=' + encodeURIComponent(q))).slice(0, 6); } catch { found = []; }
      box.hidden = !found.length; box.innerHTML = found.map((c, i) => `<button type="button" class="li noc link" data-acpick="${i}" style="text-align:start;width:100%"><div class="t">${esc(c.name)}</div><div class="m"><span>${esc((c.phones || []).map(fmtPhone).join(' · ') || 'אין טלפון')}</span>${(c.collectors || []).length ? `<span>${esc(c.collectors.join(', '))}</span>` : ''}</div></button>`).join(''); }, 250); };
  $('#ac-found', s.el).onclick = (e) => { const b = e.target.closest('[data-acpick]'); if (!b) return; const c = found[+b.dataset.acpick]; $('#ac-n', s.el).value = c.name; $('#ac-p', s.el).value = (c.phones || [])[0] ? fmtPhone(c.phones[0]) : ''; $('#ac-found', s.el).hidden = true; $('#ac-a', s.el).focus(); };
  $('#acf', s.el).onsubmit = (ev) => { ev.preventDefault(); send(); };
  // לקוח שכבר בגבייה של היום: איחוד / גבייה נפרדת / העברה לגובה הזה / ביטול (השרת לא מוסיף בלי בחירה)
  $('#ac-err', s.el).onclick = (ev) => { const t = ev.target.closest('[data-acdup]'); if (!t || t.disabled) return; const [m, k] = t.dataset.acdup.split('|'); if (m === 'x') { $('#ac-err', s.el).innerHTML = ''; return; } send({ dup: m, ...(k ? { key: k } : {}) }); };
  const send = async (extra = {}) => {
    if (busy) return; // לחיצה כפולה — שורה אחת
    const v = (id) => $('#' + id, s.el).value.trim(), body = { c: sel.value, n: v('ac-n'), a: v('ac-a'), p: v('ac-p'), t: v('ac-t'), nt: v('ac-nt'), opId, ...extra };
    const err = !body.c ? 'בחר גובה' : !body.n ? 'כתוב את שם הלקוח' : !(num(body.a) > 0) ? 'כתוב סכום מתוכנן לאיסוף' : '';
    if (err) { $('#ac-err', s.el).innerHTML = `<div class="note err" role="alert">${esc(err)}</div>`; return; }
    busy = true; const b = $('#ac-ok', s.el); b.disabled = true; b.textContent = 'שומר…'; SaveCtl.saving();
    try {
      const r = await save('POST', `/api/accounts/${a.id}/add-entry`, body, { queue: false, label: 'הוספת לקוח לאיסוף' });
      if (!(ctx.a.entries || []).some(x => x._k === r.entry._k)) ctx.a.entries = (ctx.a.entries || []).concat([r.entry]);
      if (r.version > ctx.a._version) ctx.a._version = r.version;
      s.close(); redraw(ctx); SaveCtl.saved(); toast(`${r.entry.n} נוסף לאיסוף של ${r.entry.c} ✓`);
    } catch (x) { busy = false; b.disabled = false; b.textContent = 'הוסף לאיסוף היומי';
      if (x.status === 409 && Array.isArray(x.dup)) { SaveCtl.saved(); const A = num(body.a);
        $('#ac-err', s.el).innerHTML = `<div class="note warn" role="alert"><b>${esc(body.n)} כבר בגבייה של היום</b>${x.dup.map(e => `<div style="margin-top:6px">אצל <b>${esc(e.c || 'ללא גובה')}</b> · ${money(e.a)}${e.got > 0 ? ' · נאסף ' + money(e.got) : ' · טרם נאסף'}<div class="row" style="margin-top:4px"><button type="button" class="btn sm" data-acdup="merge|${esc(e._k)}">איחוד (${esc(fmt(r2(e.a + A)))} ₪)</button><button type="button" class="btn ghost sm" data-acdup="move|${esc(e._k)}"${e.got > 0 || collKey(e.c) === collKey(body.c) ? ' disabled' : ''}>העברה ל${esc(body.c)}</button></div></div>`).join('')}<div class="row" style="margin-top:8px"><button type="button" class="btn ghost sm" data-acdup="separate">גבייה נפרדת</button><button type="button" class="btn ghost sm" data-acdup="x">ביטול</button></div></div>`; return; }
      SaveCtl.failed(); $('#ac-err', s.el).innerHTML = `<div class="note err" role="alert">לא נשמר — ${esc(x.network ? 'אין קליטה. לחץ שוב — לא יירשם פעמיים.' : x.message)}</div>`; }
  };
  setTimeout(() => { const i = $(ctx.coll ? '#ac-q' : '#ac-c', s.el); if (i) i.focus(); }, 50);
}
// ״הערות מנהל״ (מסך איסוף יום של המנהל): הוספה / עריכה / מחיקה מהשורה. אחרי שמירה — אותו מקום במסך (בלי קפיצה לראש הדף)
let MN_CTX = null;
async function mnRefresh(ctx) { try { const L = await mnLoad(ctx.a.date); if (ctx.nav !== App.nav) return; ctx.mn = L; } catch { return; } if (document.querySelector('#sheet:not([hidden])') || document.querySelector('.mn-bg')) return; redraw(ctx); }
document.addEventListener('click', (ev) => {
  const t = ev.target.closest && ev.target.closest('[data-mnadd],[data-mnline]'); const ctx = MN_CTX; if (!t || !ctx || !ctx.view.contains(t)) return;
  ev.preventDefault(); ev.stopPropagation();
  const row = (k) => (ctx.a.entries || []).find(x => x && x._k === k);
  if (t.dataset.mnadd) { const e = row(t.dataset.mnadd); if (e) mnOpen({ row: e, date: ctx.a.date, work: ctx.id, onDone: () => mnRefresh(ctx) }); return; }
  const n = (ctx.mn || []).find(x => x.id === t.dataset.mnline); if (!n) return;
  mnActOpen(n, { mode: t.dataset.mnmode, c: t.dataset.mnc, on: {
    edit: (nn) => mnOpen({ note: nn, row: row(t.dataset.mnrk), date: ctx.a.date, onDone: () => mnRefresh(ctx) }),
    del: (nn) => mnConfirmDelete(nn, () => mnRefresh(ctx)) } });
}, true);
function redraw(ctx) {
  const A = anchorCapture(ctx); draw(ctx); anchorApply(ctx, A);
  holdAnchor(ctx, A);
}
// שומר שורה באותו מקום במסך ~4 שניות, גם כשכרטיסים מעליה (״עדכוני גובים״ וכו׳) נטענים ומשנים גובה
function holdAnchor(ctx, A) {
  HOLD = A ? { ctx, A, until: Date.now() + 4000, n: 0 } : null;
  if (!ctx.ro && window.ResizeObserver) ctx.ro = new ResizeObserver(() => {
    const H = HOLD; if (!H || H.ctx !== ctx || Date.now() > H.until) return;
    if (document.querySelector('#sheet:not([hidden])')) return; // חלון פתוח — הרשימה מתחתיו לא משתנה; לא נוגעים בגלילה
    if (++H.n > 12) { HOLD = null; return; } // הגנה מלולאה (תוכן שמשנה גובה בעקבות הגלילה) — משחררים
    anchorApply(ctx, H.A);
  });
  if (ctx.ro && !ctx.roOn) { ctx.ro.observe(ctx.view); ctx.roOn = true; }
}
// טעינה מחדש מהשרת: רק התשובה האחרונה, ורק אם היא לא ישנה ממה שכבר מוצג
async function freshLoad(ctx, force = false) {
  const my = ctx.loadSeq = (ctx.loadSeq || 0) + 1;
  let a; try { a = await get('/api/accounts/' + ctx.id); } catch { return false; } // בלי קליטה — נשארים עם מה שמוצג
  if (my !== ctx.loadSeq || (ctx.nav !== undefined && ctx.nav !== App.nav)) return false;
  if (markBusy(ctx)) { ctx.liveLater = true; return false; }
  if (!force && !(a._version > ctx.a._version)) return false;
  if (a._version < ctx.a._version) return false;
  ctx.a = a; redraw(ctx); return true;
}
async function quickMark(ctx, b) {
  const [key, s] = b.dataset.mark.split('|');
  const m0 = ctx.mk && ctx.mk.get(key);
  if (m0 && (m0.st === 'saving' || (m0.st === 'done' && Date.now() < m0.until))) return; // לחיצה כפולה / לחיצה מיד אחרי השמירה
  const e = (ctx.a.entries || []).find(x => x._k === key); if (!e) return;
  const prev = normStatus(e.s);
  // תיקון סימון קיים (למשל ״נאסף״ שסומן בטעות) — מבקשים סיבה ומתעדים
  let reason = '';
  if (prev === 'נאסף' && s !== 'נאסף') { reason = prompt(`לבטל את הסימון ״נאסף״ של ${e.n}? כתוב סיבה לתיעוד (לא חובה):`, ''); if (reason === null) return; }
  runMark(ctx, key, s, reason, m0 && m0.st === 'err' && m0.s === s ? m0.opId : uid());
}
async function runMark(ctx, key, s, reason, opId) {
  ctx.mk = ctx.mk || new Map(); ctx.mkOwn = ctx.mkOwn || new Set();
  if (ctx.mk.get(key)?.st === 'saving') return;
  const name = ((ctx.a.entries || []).find(x => x._k === key) || {}).n || '';
  ctx.mk.set(key, { st: 'saving', s, reason, opId }); redraw(ctx); SaveCtl.saving();
  try {
    const r = await save('POST', `/api/accounts/${ctx.a.id}/mark`, { key, s, reason, opId, ga: '' }, { queue: false, label: 'סימון איסוף של ' + name }); // סימון / ביטול מלא — מנקה סכום חלקי ישן (אחרת ״נאסף״ אחרי ביטול נשאר חלקי)
    ctx.mkOwn.add(r.version);
    const cur = (ctx.a.entries || []).find(x => x._k === key); // השורה ברשימה המוצגת עכשיו (לא עותק ישן)
    if (cur && r.entry) { Object.assign(cur, r.entry); if (r.entry.ga === undefined) delete cur.ga; }
    if (r.version > ctx.a._version) { if (r.version > ctx.a._version + 1) ctx.liveLater = true; ctx.a._version = r.version; } // שינויים אחרים שעוד לא הוצגו — נטען אחרי הסיום
    if (r.replay) ctx.liveLater = true;
    ctx.mk.set(key, { st: 'done', until: Date.now() + 700 });
    SaveCtl.saved(); toast(s ? `${name}: ${s}` : 'הסימון בוטל');
  } catch (err) {
    SaveCtl.failed();
    ctx.mk.set(key, { st: 'err', s, reason, opId, msg: err.network ? 'לא התקבל אישור מהשרת (בעיית קליטה). לחץ ״נסה שוב״ — הסימון לא יירשם פעמיים.' : err.message });
    // כשהקליטה חוזרת — ניסיון חוזר אוטומטי מהשורה, עם אותו מזהה פעולה
    if (err.network) window.addEventListener('online', () => { const m = ctx.mk.get(key); if (m && m.st === 'err' && m.opId === opId && ctx.nav === App.nav) runMark(ctx, key, s, reason, opId); }, { once: true });
  }
  if (ctx.nav !== undefined && ctx.nav !== App.nav) return;
  redraw(ctx);
  if (ctx.liveLater && !markBusy(ctx)) { ctx.liveLater = false; freshLoad(ctx).catch(() => {}); }
}
const EF_NAMES = { n: 'שם', p: 'טלפון', a: 'סכום', g: 'נגבה בפועל', t: 'שעה', h: 'קושי', c: 'גובה', cn: 'הערה לגובה' };
// טקסט שינוי להיסטוריה: כל שדה ששונה — שם השדה, הערך הקודם והערך החדש (סימון, סכום, נגבה בפועל, שעה, גובה...)
const H_NAMES = { ...EF_NAMES, c: 'גובה אחראי', s: 'סטטוס', ga: 'נגבה בפועל', by: 'אסף בפועל', pmt: 'אמצעי תשלום', nt: 'הערה', got: 'נגבה בפועל' };
const hVal = (k, v) => { if (k === 's') return v || 'ממתין'; if (k === 'by') return v === '@' ? 'הגובה' : (v || '—'); if (k === 'c') return v || 'ללא גובה'; return (v === '' || v == null) ? '—' : String(v); };
const hTxt = (b, af) => { if (af && af._t) return esc(af._t); const ks = [...new Set(Object.keys(af).concat(Object.keys(b)))].filter(k => k !== '_e' && String(b[k] ?? '') !== String(af[k] ?? '')); return ks.length ? ks.map(k => `${H_NAMES[k] || k}: ${esc(hVal(k, b[k]))} ← ${esc(hVal(k, af[k]))}`).join(' · ') : `${esc(hVal('s', b.s))} ← ${esc(hVal('s', af.s))}`; };
// ---------- ״פיצול / תשלום חלקי״ ----------
// כל חוב שנחלק = כמה שורות עם אותו מזהה חוב (dg). חוב מקורי = סכום כל החלקים; נגבה = החלקים שסומנו ״נאסף״; נשאר = החלקים הפתוחים.
const dgParts = (ctx, e) => e && e.dg ? (ctx.a.entries || []).filter(x => x && x.dg === e.dg) : [];
const gotOf = (x) => normStatus(x.s) === 'נאסף' ? (x.ga != null && x.ga !== '' ? num(x.ga) : num(x.a)) : 0;
function dgSum(ctx, e) {
  const P = dgParts(ctx, e); if (P.length < 1 || !e.dg) return null;
  const orig = r2(sum(P.map(x => num(x.a)))), got = r2(sum(P.map(gotOf))), left = r2(sum(P.filter(x => normStatus(x.s) !== 'נאסף').map(x => num(x.a))));
  return { P, orig, got, left, st: left <= 0 ? 'נאסף במלואו' : got > 0 ? 'שולם חלקית' : 'פוצל בין גובים' };
}
function dgLine(ctx, e) {
  const D = dgSum(ctx, e); if (!D) return '';
  const who = D.P.filter(x => x !== e).map(x => `${esc(cleanColl(x.c) || 'ללא גובה')} ${normStatus(x.s) === 'נאסף' ? 'גבה' : 'אחראי על'} ${money(normStatus(x.s) === 'נאסף' ? gotOf(x) : num(x.a))}`).join(' · ');
  const mineGot = e.pay || normStatus(e.s) === 'נאסף';
  return `<div class="dgline"><span><b>${esc(e.n)}</b></span><span>חוב מקורי ${money(D.orig)}</span><span>נגבה ${money(D.got)}</span><span>נשאר ${money(D.left)}</span><span class="pill ${D.left <= 0 ? 'ok' : D.got > 0 ? 'warn' : 'acc'}">${D.st}</span>${mineGot ? `<span class="small muted">החלק הזה: ${e.pay ? 'תשלום' : 'נגבה'} ${money(gotOf(e))} ע״י ${esc(cleanColl(e.c))}</span>` : ''}${who ? `<span class="small muted">${who}</span>` : ''}</div>`;
}
function partPanel(ctx, e) {
  const P = ctx.part, open = r2(num(e.a)), dis = P.busy ? ' disabled' : '', L = ctx.collList || [], me = cleanColl(e.c);
  const opts = (sel, none) => (none ? `<option value="">${none}</option>` : '') + [...new Set(L.concat(me ? [me] : []))].map(c => `<option ${collKey(c) === collKey(sel) ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const v = P.vals, amt = r2(num(v.amount)), typed = String(v.amount || '').trim() !== '';
  const over = typed && amt > open, bad = typed && !(amt > 0);
  const leftAfter = r2(open - (amt > 0 ? amt : 0));
  const pay = `<div class="pp-sec"><h3>רישום תשלום חלקי</h3>
    <div class="ied-f"><label class="f">כמה שולם עכשיו (₪)<input class="in num" data-pv="amount" inputmode="decimal" value="${esc(v.amount || '')}" placeholder="למשל 5,500" autocomplete="off"${dis}></label>
    <label class="f">מי גבה את הכסף<select class="in" data-pv="by"${dis}>${opts(v.by ?? me, 'בחר גובה…')}</select></label>
    ${typed && !over && !bad && leftAfter > 0 ? `<label class="f">היתרה (${money(leftAfter)}) אצל<select class="in" data-pv="rest"${dis}>${opts(v.rest ?? me)}</select></label>` : ''}</div>
    <div class="pp-calc" data-ppcalc>${over ? `<span class="neg">הסכום גבוה מהיתרה הפתוחה (${money(open)})</span>` : bad ? '<span class="neg">הזן סכום גדול מ-0</span>' : typed ? (leftAfter > 0 ? `יישאר לגבייה: <b>${money(leftAfter)}</b>` : '<b>הסכום סוגר את החוב — ״נאסף במלואו״</b>') : `יתרה פתוחה: <b>${money(open)}</b>`}</div>
    <button type="button" class="btn" data-psave="pay"${dis || over || bad || !typed ? ' disabled' : ''}>${P.busy === 'pay' ? 'שומר…' : 'שמור תשלום'}</button></div>`;
  const a1 = r2(num(v.a1)), t1 = String(v.a1 || '').trim() !== '', sbad = t1 && !(a1 > 0 && a1 < open);
  const split = App.can.finance ? `<div class="pp-sec"><h3>פיצול החוב בין שני גובים</h3>
    <div class="ied-f"><label class="f">גובה ראשון<select class="in" data-pv="c1"${dis}>${opts(v.c1 ?? me, 'בחר גובה…')}</select></label>
    <label class="f">סכום לגובה הראשון (₪)<input class="in num" data-pv="a1" inputmode="decimal" value="${esc(v.a1 || '')}" placeholder="מתוך ${esc(fmt(open))}" autocomplete="off"${dis}></label>
    <label class="f">גובה שני<select class="in" data-pv="c2"${dis}>${opts(v.c2 ?? '', 'בחר גובה…')}</select></label>
    <label class="f">לגובה השני (אוטומטי)<input class="in num" data-pp2 value="${t1 && !sbad ? esc(fmt(r2(open - a1))) : ''}" readonly tabindex="-1"></label></div>
    <div class="pp-calc">${sbad ? `<span class="neg">הסכום לגובה הראשון צריך להיות בין 0 ל-${money(open)}</span>` : `סה״כ לפיצול: <b>${money(open)}</b> · נגבה בפועל אחרי הפיצול: 0 ₪`}</div>
    <button type="button" class="btn" data-psave="split"${dis || sbad || !t1 || !(v.c1 ?? me) || !v.c2 || collKey(v.c1 ?? me) === collKey(v.c2) ? ' disabled' : ''}>${P.busy === 'split' ? 'שומר…' : 'שמור פיצול'}</button></div>` : '';
  return `<div class="ied pp no-print" data-pp="${esc(e._k)}"><div class="row sp"><b>פיצול / תשלום חלקי · ${esc(e.n)} · יתרה פתוחה ${money(open)}</b><button type="button" class="btn ghost sm" data-pclose${dis}>סגור</button></div>
    ${pay}${split}${P.err ? `<div class="note err" role="alert">${esc(P.err)}</div>` : ''}</div>`;
}
function repaintPart(ctx) { const k = ctx.part && ctx.part.key; const old = k && ctx.view.querySelector(`[data-pp="${CSS.escape(k)}"]`); const e = k && (ctx.a.entries || []).find(x => x._k === k); if (old && e) { old.outerHTML = partPanel(ctx, e); bindPartBox(ctx); } else redraw(ctx); const f = ctx.part && ctx.part.focus; if (k && f) { const el = ctx.view.querySelector(`[data-pp="${CSS.escape(k)}"] [data-pv="${f}"]`); if (el) { try { el.focus({ preventScroll: true }); if (el.setSelectionRange && ctx.part.caret != null) el.setSelectionRange(ctx.part.caret, ctx.part.caret); } catch { /* */ } } } }
function bindPart(ctx) {
  const { view } = ctx;
  $$('[data-part]', view).forEach(b => b.onclick = async (ev) => {
    ev.stopPropagation(); const k = b.dataset.part;
    if (ctx.part && ctx.part.busy) return;
    if (ctx.part && ctx.part.key === k) { ctx.part = null; return redraw(ctx); }
    ctx.edit = null; ctx.part = { key: k, vals: {}, busy: false, err: '', op: {} };
    ctx.collList = await activeColls();
    redraw(ctx); const box = view.querySelector(`[data-pp="${CSS.escape(k)}"]`); if (box) { const rc = box.getBoundingClientRect(); if (rc.bottom > innerHeight - 90) window.scrollBy(0, Math.min(rc.bottom - innerHeight + 110, rc.top - 140)); const i = box.querySelector('[data-pv="amount"]'); if (i) i.focus({ preventScroll: true }); }
  });
  bindPartBox(ctx);
}
function bindPartBox(ctx) {
  const box = ctx.part && ctx.view.querySelector(`[data-pp="${CSS.escape(ctx.part.key)}"]`); if (!box) return;
  box.onclick = (ev) => ev.stopPropagation();
  $$('[data-pv]', box).forEach(i => {
    const ev = i.tagName === 'SELECT' ? 'onchange' : 'oninput';
    i[ev] = () => { const P = ctx.part; if (!P) return; P.vals[i.dataset.pv] = i.value; P.err = ''; P.focus = i.dataset.pv; P.caret = i.selectionStart ?? null; repaintPart(ctx); };
  });
  $('[data-pclose]', box).onclick = () => { if (ctx.part && !ctx.part.busy) { ctx.part = null; redraw(ctx); } };
  $$('[data-psave]', box).forEach(b => b.onclick = () => savePart(ctx, b.dataset.psave));
}
async function savePart(ctx, op) {
  const P = ctx.part; if (!P || P.busy) return; // לחיצה חוזרת בזמן שמירה — לא נשלחת שוב
  const e = (ctx.a.entries || []).find(x => x._k === P.key); if (!e) { ctx.part = null; return redraw(ctx); }
  const v = P.vals, me = cleanColl(e.c);
  const body = op === 'pay' ? { op, key: P.key, amount: r2(num(v.amount)), by: v.by ?? me, rest: v.rest ?? me } : { op, key: P.key, amount: r2(num(v.a1)), c1: v.c1 ?? me, c2: v.c2 };
  const sig = JSON.stringify(body); if (P.op.sig !== sig) P.op = { sig, id: uid() }; // אותם ערכים בניסיון חוזר — אותו מזהה פעולה
  P.busy = op; P.err = ''; redraw(ctx); SaveCtl.saving();
  try {
    const r = await save('POST', `/api/accounts/${ctx.a.id}/part`, { ...body, opId: P.op.id }, { queue: false, label: op === 'pay' ? 'תשלום חלקי' : 'פיצול חוב' });
    const list = ctx.a.entries || []; const i = list.findIndex(x => x._k === P.key);
    if (i >= 0 && r.entry) { Object.keys(list[i]).forEach(k => { if (!(k in r.entry) && !k.startsWith('_')) delete list[i][k]; }); Object.assign(list[i], r.entry); }
    if (r.added && !list.some(x => x._k === r.added._k)) list.splice(i + 1, 0, r.added);
    if (r.version > ctx.a._version) ctx.a._version = r.version;
    ctx.part = null; SaveCtl.saved();
    toast(op === 'pay' ? (r.added ? `נרשם תשלום ${fmt(body.amount)} ₪ ע״י ${body.by} · נשאר ${fmt(num(r.entry.a))} ₪` : `נרשם תשלום ${fmt(body.amount)} ₪ — נאסף במלואו`) : `החוב פוצל: ${body.c1} ${fmt(body.amount)} ₪ · ${body.c2} ${fmt(num(r.added.a))} ₪`);
  } catch (err) {
    P.busy = false; SaveCtl.failed(); P.err = 'לא נשמר — ' + (err.network ? 'אין תשובה מהשרת (בעיית קליטה). לחץ שוב — לא יירשם פעמיים.' : err.message);
  }
  if (ctx.nav !== undefined && ctx.nav !== App.nav) return;
  redraw(ctx);
}
// ---------- עריכה בתוך השורה ----------
// לחיצה על השעה / הסכום פותחת את השדה הזה בלבד; ״ערוך גבייה״ פותח את כל השדות של אותה גבייה (כמו בעריכה הרגילה).
// השמירה מעדכנת רק את הגבייה שנבחרה לפי המזהה שלה. בכישלון — השדות נשארים פתוחים עם מה שהוקלד, ו״שמור״ שוב.
const ALL_EF = ['n', 'p', 'a', 'g', 't', 'h', 'c', 'cn']; // ״הערה לגובה״ — אחרונה: מתחת לכל השדות ומעל ״שמור״ / ״ביטול״
const efGot = (e) => normStatus(e.s) === 'נאסף' ? (e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0;
const efVal = (e, k) => k === 'cn' ? String(e.cn ?? '') : k === 'a' ? String(num(e.a)) : k === 'g' ? String(r2(efGot(e))) : k === 't' ? (normTime(e.t) || '') : k === 'c' ? cleanColl(e.c) : String(e[k] ?? '');
function inlineEditor(ctx, e) {
  const E = ctx.edit, v = (k) => E.vals[k] ?? efVal(e, k), dis = E.busy ? ' disabled' : '';
  const L = (k, inner, wide) => `<label class="f${wide ? ' ied-w' : ''}">${EF_NAMES[k]}${inner}</label>`;
  const fld = {
    n: () => L('n', `<input class="in" data-ei="n" value="${esc(v('n'))}" autocomplete="off"${dis}>`, true),
    p: () => L('p', `<input class="in num" data-ei="p" type="tel" inputmode="tel" value="${esc(v('p'))}" autocomplete="off"${dis}>`),
    a: () => L('a', `<input class="in num" data-ei="a" inputmode="decimal" value="${esc(v('a'))}" autocomplete="off"${dis}>`),
    g: () => L('g', `<input class="in num" data-ei="g" inputmode="decimal" value="${esc(v('g'))}" autocomplete="off" aria-describedby="ied-gh-${esc(e._k)}"${dis}><span class="small muted" id="ied-gh-${esc(e._k)}">0 = לא נאסף</span>`),
    t: () => L('t', `<input class="in num" data-ei="t" type="time" value="${esc(normTime(v('t')) || '')}"${dis}>`),
    h: () => L('h', `<select class="in" data-ei="h"${dis}>${['', 'קשה', 'לא קשה'].map(x => `<option value="${x}" ${v('h') === x ? 'selected' : ''}>${x || '—'}</option>`).join('')}</select>`),
    cn: () => L('cn', `<textarea class="in ied-cn" data-ei="cn" rows="2" maxlength="500" placeholder="הערה שהגובה יראה בשורה הזו (אפשר להשאיר ריק)"${dis}>${esc(v('cn'))}</textarea>`, true),
    c: () => L('c', `<select class="in" data-ei="c"${dis}><option value="">ללא גובה</option>${[...new Set((ctx.collList || []).concat(v('c') ? [v('c')] : []))].map(x => `<option ${collKey(x) === collKey(v('c')) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`),
  };
  return `<div class="ied no-print" data-ied="${esc(e._k)}">${E.fields.length > 1 ? '<b class="ied-h">עריכת גבייה</b>' : ''}<div class="ied-f">${E.fields.map(k => fld[k]()).join('')}</div>
    ${E.err ? `<div class="note err" role="alert">${esc(E.err)}</div>` : ''}
    <div class="row ied-b"><button type="button" class="btn" data-esave${dis}>${E.busy ? 'שומר…' : 'שמור'}</button><button type="button" class="btn ghost" data-ecancel${dis}>ביטול</button></div></div>`;
}
function openInline(ctx, key, fields) {
  const e = (ctx.a.entries || []).find(x => x._k === key); if (!e) return;
  if (ctx.edit && ctx.edit.busy) return;
  // base: הערכים כפי שהיו במסך בתחילת העריכה — השרת דוחה שמירה של שדה שמישהו אחר (למשל הגובה) שינה בינתיים
  ctx.edit = { key, fields, vals: {}, busy: false, err: '', opId: uid(), sent: '', base: Object.fromEntries(ALL_EF.map(k => [k, efVal(e, k)])) };
  if (fields.includes('c')) activeColls().then(l => { const ch = JSON.stringify(l) !== JSON.stringify(ctx.collList || []); ctx.collList = l; if (ch && ctx.edit && ctx.edit.key === key) { redraw(ctx); focusInline(ctx); } }).catch(() => {});
  redraw(ctx); focusInline(ctx);
}
function focusInline(ctx) {
  const box = ctx.edit && ctx.view.querySelector(`[data-ied="${CSS.escape(ctx.edit.key)}"]`); if (!box) return;
  const f = ctx.edit.focus || ctx.edit.fields[0]; const el = $(`[data-ei="${f}"]`, box) || $('[data-ei]', box); if (!el) return;
  try { el.focus({ preventScroll: true }); } catch { el.focus(); }
  if (f === 'a' && el.select) el.select(); // הסכום הקיים מסומן ומוכן לעריכה
  if (f === 't' && el.showPicker && !ctx.edit.picked) { ctx.edit.picked = true; try { el.showPicker(); } catch { /* */ } }
  // השדה הפתוח צריך להיות גלוי: מתחת לשורת החיפוש הדביקה ומעל סרגל הלשוניות (פס הוואטסאפ מוסתר בזמן עריכה)
  const top = (($('.search', ctx.view) || box).getBoundingClientRect().bottom || 0) + 8, bottom = innerHeight - 90, rc = box.getBoundingClientRect();
  if (rc.bottom > bottom || rc.top < top) HOLD = null;
  if (rc.bottom > bottom) window.scrollBy(0, Math.min(rc.bottom - bottom, rc.top - top)); else if (rc.top < top) window.scrollBy(0, rc.top - top);
}
async function saveInline(ctx) {
  const E = ctx.edit; if (!E || E.busy) return;
  const e = (ctx.a.entries || []).find(x => x._k === E.key); if (!e) { ctx.edit = null; return redraw(ctx); }
  const set = {}; for (const k of E.fields) if (k in E.vals && String(E.vals[k]) !== E.base[k]) set[k] = E.vals[k];
  if (!Object.keys(set).length) { ctx.edit = null; return redraw(ctx); } // לא שונה כלום
  const sig = JSON.stringify(set); if (E.sent && E.sent !== sig) E.opId = uid(); E.sent = sig; // ניסיון חוזר עם אותם ערכים — אותו מזהה פעולה
  E.busy = true; E.err = ''; redraw(ctx); SaveCtl.saving();
  try {
    const base = {}; for (const k of Object.keys(set)) base[k] = E.base[k];
    const r = await save('POST', `/api/accounts/${ctx.a.id}/entry`, { key: E.key, set, base, opId: E.opId }, { queue: false, label: 'עריכת גבייה של ' + e.n });
    const cur = (ctx.a.entries || []).find(x => x._k === E.key); // השורה ברשימה המוצגת עכשיו
    if (cur && r.entry) { for (const k of [...ALL_EF, 's', 'ga']) if (!(k in r.entry)) delete cur[k]; Object.assign(cur, r.entry); }
    if (r.version > ctx.a._version) ctx.a._version = r.version;
    ctx.edit = null; SaveCtl.saved(); toast('הגבייה של ' + ((cur || e).n) + ' עודכנה');
  } catch (err) {
    E.busy = false; SaveCtl.failed();
    if (err.status === 409) { // שדה ששונה בינתיים: טוענים את הגרסה העדכנית; מה שהקלדת נשאר בשדות, ו״שמור״ שוב שומר אותו במודע
      E.err = 'לא נשמר — ' + err.message; E.opId = uid(); E.sent = '';
      try { const a = await get('/api/accounts/' + ctx.id); if (a._version >= ctx.a._version) ctx.a = a; const e2 = (ctx.a.entries || []).find(x => x._k === E.key); if (e2) E.base = Object.fromEntries(ALL_EF.map(k => [k, efVal(e2, k)])); } catch { /* */ }
    } else E.err = 'לא נשמר — ' + (err.network ? 'אין תשובה מהשרת (בעיית קליטה).' : err.message) + ' לחץ ״שמור״ כדי לנסות שוב.';
  }
  if (ctx.nav !== undefined && ctx.nav !== App.nav) return;
  redraw(ctx); if (ctx.edit) focusInline(ctx);
}
function bindInline(ctx) {
  const { view } = ctx;
  $$('[data-ef]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); openInline(ctx, b.dataset.efk, [b.dataset.ef]); });
  $$('[data-edrow]', view).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); const k = b.dataset.edrow; if (ctx.edit && ctx.edit.key === k && ctx.edit.fields.length > 1 && !ctx.edit.busy) { ctx.edit = null; return redraw(ctx); } openInline(ctx, k, ALL_EF); });
  const box = ctx.edit && view.querySelector(`[data-ied="${CSS.escape(ctx.edit.key)}"]`); if (!box) return;
  box.onclick = (ev) => ev.stopPropagation();
  $$('[data-ei]', box).forEach(i => {
    const upd = () => { if (ctx.edit) { ctx.edit.vals[i.dataset.ei] = i.value; ctx.edit.focus = i.dataset.ei; } };
    i.oninput = upd; i.onchange = upd;
    i.onkeydown = (ev) => { if (ev.key === 'Enter' && i.tagName === 'INPUT') { ev.preventDefault(); upd(); saveInline(ctx); } else if (ev.key === 'Escape') { ctx.edit = null; redraw(ctx); } };
  });
  $('[data-esave]', box).onclick = () => { $$('[data-ei]', box).forEach(i => { ctx.edit.vals[i.dataset.ei] = i.value; }); saveInline(ctx); };
  $('[data-ecancel]', box).onclick = () => { ctx.edit = null; redraw(ctx); };
  const cs = $('[data-ei="c"]', box); if (cs && App.can.finance) enhanceCollSelect(cs, { emptyLabel: 'ללא גובה' }); // ״+ הוסף גובה״ בלי לאבד את מה שכבר הוקלד בשדות האחרים
}
// ״שייך לגובה״ / ״העבר לגובה אחר״: שומר רק את הגובה האחראי (c). ״אסף בפועל״, הסטטוס והסכום שנגבה לא משתנים.
// אחרי שמירה מוצלחת הכרטיס עובר מיד לקבוצה של הגובה (וגם לסינון שלו), בלי לצאת מהמסך — גם כשיש חיפוש פעיל.
async function assignSheet(ctx, key) {
  const e = (ctx.a.entries || []).find(x => x._k === key); if (!e) return;
  const cur = cleanColl(e.c), has = !!collKey(cur);
  let list = []; try { const { collectorsList } = await import('./expense-form.js'); list = await collectorsList(); } catch { /* */ }
  let chosen = '', busy = false; const opId = uid();
  const s = openSheet(`<div class="hd"><h2>${has ? 'העבר לגובה אחר' : 'שייך לגובה'}</h2><button class="x" data-close>×</button></div>
    <dl class="kv"><dt>לקוח</dt><dd>${esc(e.n)}</dd><dt>סכום</dt><dd>${money(num(e.a))}</dd><dt>שעה</dt><dd>${esc(e.t || '—')}</dd><dt>גובה אחראי עכשיו</dt><dd>${esc(cur || 'ללא גובה')}</dd>${e.by ? `<dt>אסף בפועל</dt><dd>${esc(e.by === '@' ? 'הגובה עצמו' : e.by)}</dd>` : ''}</dl>
    <label class="f" style="margin-top:10px">הגובה האחראי על השורה<select class="in" id="asel"><option value="">בחר גובה…</option>${list.filter(c => collKey(c) !== collKey(cur)).map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
    <p class="small muted">משנה רק את הגובה האחראי על הגבייה של ${esc(e.n)} ביום הזה. ״אסף בפועל״, הסטטוס והסכום שנגבה לא משתנים.</p>
    <div id="aerr" role="alert"></div>
    <div class="row"><button class="btn ghost xl" data-close style="flex:1">ביטול</button><button class="btn xl" id="asave" style="flex:1" disabled>שמור שיוך</button></div>`);
  const sel = $('#asel', s.el), btn = $('#asave', s.el);
  enhanceCollSelect(sel, { emptyLabel: 'בחר גובה…' });
  sel.onchange = () => { chosen = sel.value; btn.disabled = !chosen || busy; $('#aerr', s.el).innerHTML = ''; };
  btn.onclick = async () => {
    if (!chosen || busy) return;
    busy = true; btn.disabled = true; sel.disabled = true; btn.textContent = 'שומר…'; SaveCtl.saving();
    try {
      const r = await save('POST', `/api/accounts/${ctx.a.id}/assign`, { key, c: chosen, opId }, { queue: false, label: 'שיוך לגובה' });
      const row = (ctx.a.entries || []).find(x => x._k === key); // השורה ברשימה המוצגת עכשיו
      if (r.added) { await freshLoad(ctx, true); toast(`החלק שנגבה נשאר אצל ${r.added.c}; היתרה עברה ל־${r.entry.c}`); } // שולם חלקית: נשמר כשני חלקים (כמו ״תשלום חלקי״)
      else if (row) { row.c = r.entry.c; row.ca = r.entry.ca; }
      if (r.version > ctx.a._version) ctx.a._version = r.version;
      if (ctx.coll && collKey(ctx.coll) !== collKey(r.entry.c)) { ctx.coll = r.entry.c; persist(ctx); } // סינון לפי גובה אחר — עוברים לסינון של הגובה החדש כדי שהכרטיס יישאר במסך
      s.close(); redraw(ctx); SaveCtl.saved();
      const el = ctx.view.querySelector(`[data-key="${CSS.escape(key)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2400); }
      toast(`${e.n} שויך לגובה ${r.entry.c}`);
    } catch (err) {
      busy = false; sel.disabled = false; btn.disabled = !chosen; btn.textContent = 'שמור שיוך'; SaveCtl.failed();
      $('#aerr', s.el).innerHTML = `<div class="note err">השיוך לא נשמר — ${esc(err.network ? 'אין תשובה מהשרת (בעיית קליטה).' : err.message)} לחץ שוב ״שמור שיוך״ כדי לנסות שוב (לא יירשם פעמיים).</div>`;
    }
  };
}
async function rowSheet(ctx, key) {
  const e = ctx.a.entries.find(x => x._k === key); if (!e) return;
  const colls = await get('/api/collectors').catch(() => []);
  const s = openSheet(`<div class="hd"><h2>${esc(e.n)}</h2><button class="x" data-close>×</button></div>
    <dl class="kv"><dt>סכום</dt><dd>${money(num(e.a))}</dd><dt>שעה</dt><dd>${esc(e.t || '—')}</dd><dt>גובה אחראי</dt><dd>${esc(cleanColl(e.c) || 'ללא גובה')}${App.can.finance ? ` <button class="btn sm ghost" id="rassign">${collKey(cleanColl(e.c)) ? 'העבר לגובה אחר' : 'שייך לגובה'}</button>` : ''}</dd><dt>טלפון</dt><dd>${e.p ? `<a href="tel:${esc(e.p)}">${esc(fmtPhone(e.p))}</a>` : '—'}</dd></dl>
    <div class="grid" style="margin-top:12px">
    <label class="f">סטטוס<select class="in" id="rs">${['', 'נאסף', 'לא נאסף', 'לעבור', 'לא ענו'].map(x => `<option value="${x}" ${normStatus(e.s) === x ? 'selected' : ''}>${x || 'ממתין'}</option>`).join('')}</select></label>
    <label class="f">מי אסף בפועל<input class="in" id="rb" list="rbl" value="${esc(e.by === '@' ? 'הגובה עצמו' : (e.by || ''))}" placeholder="הגובה עצמו / שם השליח"><datalist id="rbl"><option>הגובה עצמו</option>${colls.map(c => `<option>${esc(c)}</option>`).join('')}</datalist></label>
    <label class="f">סכום שנגבה (אם חלקי)<input class="in n" id="rga" inputmode="decimal" value="${esc(e.ga ?? '')}" placeholder="${fmt(num(e.a))}"></label>
    <label class="f">אמצעי תשלום<select class="in" id="rp">${['', 'מזומן', 'העברה בנקאית', 'ביט', 'פייבוקס', 'צ׳ק', 'אחר'].map(x => `<option ${e.pmt === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
    <label class="f" style="grid-column:1/-1">הערה<input class="in" id="rn" value="${esc(e.nt || '')}"></label>
    <label class="f" style="grid-column:1/-1">סיבת התיקון (נרשמת ביומן)<input class="in" id="rr" placeholder="למשל: סומן בטעות"></label></div>
    <div id="rerr"></div><button class="btn xl" id="rsave" style="margin-top:12px">שמור</button>
    ${App.can.send ? '<button class="btn wa" id="rpriv" style="margin-top:8px;width:100%">הודעה פרטית בוואטסאפ ללקוח הזה</button>' : ''}
    <h3 style="margin-top:16px">היסטוריית השורה</h3><div id="rh" class="small muted">טוען…</div>`);
  get(`/api/accounts/${ctx.a.id}/history`).then(h => {
    const L = h.filter(x => x.item === key);
    $('#rh', s.el).innerHTML = L.length ? `<div class="list">${L.map(x => { const b = JSON.parse(x.before || '{}'), af = JSON.parse(x.after || '{}'); return `<div class="li noc"><div class="t">${hTxt(b, af)}</div><div class="a small">${when(x.at)}</div><div class="m"><span>${esc(x.user_name)}</span></div></div>`; }).join('')}</div>` : 'אין שינויים מתועדים';
  }).catch(() => { $('#rh', s.el).textContent = ''; });
  const opId = uid();
  const ra = $('#rassign', s.el); if (ra) ra.onclick = () => { s.close(); assignSheet(ctx, key); };
  const rp = $('#rpriv', s.el); if (rp) rp.onclick = () => { const it = itemsOf(ctx).find(x => x.ref === key); s.close(); openPrivate([it], { col: 'accounts', id: ctx.a.id, title: ctx.a.title + ' · ' + e.n, kind: ctx.a.kind }); };
  $('#rsave', s.el).onclick = async (ev) => {
    const btn = ev.target; btn.disabled = true;
    let by = $('#rb', s.el).value.trim(); if (by === 'הגובה עצמו') by = '@';
    try {
      const r = await save('POST', `/api/accounts/${ctx.a.id}/mark`, { opId, key, s: $('#rs', s.el).value, by, ga: $('#rga', s.el).value.trim(), pmt: $('#rp', s.el).value, nt: $('#rn', s.el).value, reason: $('#rr', s.el).value }, { label: 'עדכון איסוף של ' + e.n });
      const cur = (ctx.a.entries || []).find(x => x._k === key) || e; // השורה ברשימה המוצגת עכשיו (ייתכן שהתרעננה בזמן שהחלון היה פתוח)
      Object.keys(cur).forEach(k => { if (!['_k', 'n', 'a', 't', 'p', 'c', 'h', 'pg', 'pp', 'sid', 'spl', '_notes'].includes(k)) delete cur[k]; }); Object.assign(cur, r.entry);
      if (r.version > ctx.a._version) ctx.a._version = r.version;
      s.close(); redraw(ctx); toast('נשמר'); SaveCtl.saved();
    } catch (err) { btn.disabled = false; $('#rerr', s.el).innerHTML = `<div class="note err">${esc(err.network ? 'לא נשמר בגלל בעיית קליטה. לחץ שוב ״שמור״ — הפעולה לא תירשם פעמיים.' : err.message)}</div>`; }
  };
}
document.addEventListener('click', async (e) => {
  if (e.target.id !== 'hist') return;
  const id = location.hash.split('/')[2].split('?')[0];
  const h = await get(`/api/accounts/${id}/history`);
  openSheet(`<div class="hd"><h2>היסטוריית סימונים</h2><button class="x" data-close>×</button></div>${h.length ? `<div class="list">${h.map(x => { const b = JSON.parse(x.before || '{}'), af = JSON.parse(x.after || '{}'); return `<div class="li noc"><div class="t">${esc(x.note || '')}: ${hTxt(b, af)}</div><div class="a small">${when(x.at)}</div><div class="m"><span>${esc(x.user_name)}</span>${af.by ? `<span>אסף: ${esc(af.by === '@' ? 'הגובה' : af.by)}</span>` : ''}</div></div>`; }).join('')}</div>` : '<div class="empty">אין עדיין סימונים</div>'}`);
});

// ---------- ״פצל חוב״ (עריכת הפיצול) ----------
// מפצל חוב אחד לכמה חלקים, כל אחד עם סכום, גובה, שעה והערה. שם הלקוח, הטלפון והקושי מועתקים לכל חלק.
// החלקים מסומנים בקבוצת פיצול (pg, ״חלק 1/2״) — כל גובה רואה רק את חלקו, הלקוח נספר פעם אחת, הסכום הכולל לא משתנה.
async function splitDebtSheet(r, done) {
  if (!r) return;
  const total = r2(num(r.a)); if (!(total > 0)) return toast('אין סכום לפצל בשורה הזו');
  let known = []; try { const { collectorsList } = await import('./expense-form.js'); known = await collectorsList(); } catch { /* */ }
  // הערה כללית — מוצגת לכל הגובים שקיבלו חלק; הערה לחלק — רק לגובה של אותו חלק
  let gnote = [r.gnote, r.note].filter(v => String(v || '').trim()).join('\n');
  const parts = [{ a: '', c: String(r.c || '').trim(), t: r.t || '', note: '', touched: false }, { a: '', c: '', t: r.t || '', note: '', touched: false }];
  const s = openSheet(`<div class="hd"><h2>פצל חוב</h2><button class="x" data-close>×</button></div>
    <div class="note info"><b>${esc(String(r.n || '').trim())}</b>${r.ph ? ' · ' + esc(r.ph) : ''}<br>יתרת החוב: <b>${money(total)}</b>${r.c ? ' · כרגע אצל ' + esc(r.c) : ''}</div>
    <datalist id="spl-colls">${known.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
    <label class="f">הערה כללית (לכל החלקים)<textarea class="in" id="spl-g" rows="2" placeholder="למשל: לבקש מזומן">${esc(gnote)}</textarea></label>
    <div id="spl-parts"></div>
    <button type="button" class="btn ghost sm" id="spl-add">+ חלק נוסף</button>
    <div id="spl-st" class="note" role="status" aria-live="polite" style="margin-top:8px"></div>
    <div class="row"><button class="btn xl" id="spl-ok" style="flex:2" disabled>אשר פיצול</button><button class="btn ghost xl" data-close style="flex:1">ביטול</button></div>`);
  const box = $('#spl-parts', s.el);
  const drawP = () => {
    box.innerHTML = parts.map((p, i) => `<div class="card spl-p" style="padding:10px;margin:8px 0"><div class="row sp"><b>חלק ${i + 1}</b>${parts.length > 2 ? `<button type="button" class="btn plain sm" data-pdel="${i}">הסר חלק</button>` : ''}</div>
      <div class="grid"><label class="f">סכום (₪)<input class="in n" data-pa="${i}" inputmode="decimal" value="${esc(p.a)}" placeholder="0"></label>
      <label class="f">גובה<input class="in" data-pc="${i}" list="spl-colls" value="${esc(p.c)}" placeholder="בחר גובה" autocomplete="off"></label>
      <label class="f">שעה<input class="in num" data-pt="${i}" inputmode="numeric" value="${esc(p.t)}" placeholder="שעה"></label>
      <label class="f">הערה לחלק הזה בלבד<input class="in" data-pn="${i}" value="${esc(p.note)}" placeholder="רק לגובה של החלק"></label></div></div>`).join('');
  };
  const status = () => {
    const amts = parts.map(p => num(p.a)), dealt = r2(sum(amts)), left = r2(total - dealt);
    const bad = parts.some(p => !(num(p.a) > 0)) || Math.abs(left) > 0.004 || parts.some(p => p.t && !normTime(p.t));
    $('#spl-st', s.el).className = 'note ' + (Math.abs(left) <= 0.004 && !bad ? 'ok' : 'warn');
    $('#spl-st', s.el).innerHTML = `חולק: <b>${money(dealt)}</b> · נותר לחלוקה: <b>${money(left)}</b>${left < -0.004 ? ' — הסכומים גבוהים מהחוב' : ''}${parts.some(p => p.t && !normTime(p.t)) ? ' · שעה לא תקינה' : ''}`;
    $('#spl-ok', s.el).disabled = bad;
  };
  // ההצעה: היתרה שנותרה נכנסת לחלק שעוד לא נערך (כשנשאר בדיוק אחד כזה)
  const suggest = (from) => {
    const open = parts.filter((p, i) => i !== from && !p.touched); if (open.length !== 1) return;
    const others = r2(sum(parts.filter(p => p !== open[0]).map(p => num(p.a)))); const left = r2(total - others);
    open[0].a = left > 0 ? String(left) : ''; const inp = box.querySelector(`[data-pa="${parts.indexOf(open[0])}"]`); if (inp) inp.value = open[0].a;
  };
  box.addEventListener('input', (e) => {
    const t = e.target; const i = +(t.dataset.pa ?? t.dataset.pc ?? t.dataset.pt ?? t.dataset.pn); if (!(i >= 0)) return;
    if (t.dataset.pa != null) { parts[i].a = t.value; parts[i].touched = true; suggest(i); }
    else if (t.dataset.pc != null) parts[i].c = t.value; else if (t.dataset.pt != null) parts[i].t = t.value; else parts[i].note = t.value;
    status();
  });
  box.addEventListener('click', (e) => { const d = e.target.closest('[data-pdel]'); if (!d) return; parts.splice(+d.dataset.pdel, 1); drawP(); status(); });
  $('#spl-add', s.el).onclick = () => { parts.push({ a: '', c: '', t: r.t || '', note: '', touched: false }); drawP(); suggest(-1); status(); box.querySelector(`[data-pc="${parts.length - 1}"]`)?.focus(); };
  $('#spl-ok', s.el).onclick = () => {
    const pg = r.pg || ('p' + uid().replace(/-/g, '').slice(0, 10));
    const news = parts.map((p, i) => {
      const g = String($('#spl-g', s.el).value || '').trim();
      const o = { ...r, a: r2(num(p.a)), c: String(p.c || '').trim(), t: p.t ? normTime(p.t) : '', note: String(p.note || '').trim(), pg, pp: `${i + 1}/${parts.length}` };
      if (g) o.gnote = g; else delete o.gnote;
      if (i > 0) delete o._k; if (o.t) o.na = false; delete o.xd; return o;
    });
    s.close(); done(news);
    toast(`החוב של ${String(r.n || '').trim()} (${fmt(total)} ₪) פוצל ל-${news.length} חלקים: ${news.map(x => (x.c || 'ללא גובה') + ' ' + fmt(x.a) + ' ₪').join(' · ')}. לחץ ״שמור שינויים״ כדי לשמור.`);
  };
  drawP(); status();
}

// ---------- עריכה ----------
const COLS = {
  morning: { rows: [['n', 'לקוח'], ['i', 'ריבית', 'n'], ['p', 'קרן', 'n']], loans: [['n', 'הלוואה'], ['a', 'סכום', 'n']] },
  pmonth: { rows: [['n', 'לקוח'], ['i', 'ריבית', 'n'], ['p', 'קרן', 'n']], loans: [['n', 'הלוואה'], ['a', 'סכום', 'n']] },
  collectors: { entries: [['n', 'שם'], ['a', 'סכום', 'n'], ['c', 'גובה'], ['k', 'סוג', 'k'], ['t', 'שעה']] },
  // sprec = ״גביות מיוחדות בכרטיס״: אותה טבלת עריכה, אבל נשמרת ברשימה הנפרדת של התאריך (specials) — לא בפיצול, לא בסכומי האיסוף ולא בחשבון הגובים
  split: { records: [['n', 'שם'], ['ph', 'טלפון'], ['a', 'יתרה', 'n'], ['c', 'גובה'], ['t', 'שעה'], ['h', 'קושי', 'h'], ['note', 'הערה', 'ta'], ['side', 'לא היום', 'b']],
    sprec: [['n', 'שם'], ['ph', 'טלפון'], ['a', 'יתרה', 'n'], ['c', 'גובה'], ['t', 'שעה'], ['h', 'קושי', 'h'], ['note', 'הערה', 'ta']] },
  work: { entries: [['n', 'שם'], ['p', 'טלפון'], ['a', 'סכום', 'n'], ['c', 'גובה'], ['t', 'שעה'], ['h', 'קושי', 'h']], expenses: [['n', 'הוצאה'], ['a', 'סכום', 'n'], ['c', 'גובה']] },
};
const LIST_NAMES = { rows: 'שורות גבייה (ריבית/קרן)', loans: 'הלוואות שיצאו', entries: 'שורות', records: 'איסוף יומי', expenses: 'הוצאות', sprec: 'גביות מיוחדות בכרטיס' };
// גביות מיוחדות: יתרה ריקה = ״לא צוין״ (לא 0)
const spBal = (v) => v === '' || v == null ? null : r2(num(v));
const spFromSrv = (x) => { const o = { n: x.n || '', ph: x.ph || '', a: x.bal == null ? '' : x.bal, c: x.c || '', t: x.t || '', h: x.h || '', note: x.note || '' }; if (x.mg) o.mg = x.mg; if (x.cnt > 1) o.cnt = x.cnt; return o; };
const spToSrv = (list) => (list || []).filter(r => r && String(r.n || '').trim()).map(r => { const o = { n: String(r.n).trim(), ph: r.ph || '', bal: spBal(r.a), note: String(r.note || '').trim(), c: String(r.c || '').trim(), t: r.t || '', h: r.h || '' }; if (r.mg) o.mg = r.mg; if (r.cnt > 1) o.cnt = r.cnt; return o; });
const spSum = (list) => r2(sum((list || []).map(r => spBal(r.a) || 0)));
async function renderEditor(ctx) {
  const a = structuredClone(ctx.a); const { view } = ctx; let spec = COLS[a.kind];
  // פיצול: טוענים את הגביות המיוחדות שכבר נשמרו לתאריך (בלי להעלות שוב את הקובץ)
  let SPX = null, spSnap = '', spSame = [], spDiff = [];
  // אין רשימה לתאריך — מציגים קבוצה ריקה (אפשר להוסיף שורות ידנית). הטעינה נכשלה — לא מציגים, כדי לא לדרוס רשימה קיימת
  const spLoad = (S) => { SPX = S && Array.isArray(S.rows) ? S : null; a.sprec = SPX ? S.rows.map(spFromSrv) : []; spSnap = JSON.stringify(spToSrv(a.sprec)); };
  if (a.kind === 'split') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) { try { spLoad(await get('/api/specials?date=' + encodeURIComponent(a.date))); } catch { spLoad(null); } } else spLoad(null);
    if (ctx.nav && ctx.nav !== App.nav) return;
  }
  const lists = () => Object.entries(spec).filter(([li]) => li !== 'sprec' || SPX);
  const headOf = (li) => {
    if (a.kind === 'split' && li === 'records') return `${LIST_NAMES.records} (${customerCount(a.records)}) · סה״כ ${fmt(calcSplit(a.records || []).all)} ₪`;
    if (li === 'sprec') { const k = (a.sprec || []).filter(r => String(r.n || '').trim()); return `${LIST_NAMES.sprec} (${customerCount(k)}) · יתרות ידועות ${fmt(spSum(k))} ₪`; }
    return `${LIST_NAMES[li]} (${(a[li] || []).length})`;
  };
  const openMg = new Set(); let edCgOpen = true;
  // חיפוש לפי שם הלקוח ברשימת ״איסוף יום״: מסתיר שורות שלא מתאימות (בלי לצייר מחדש — המקלדת לא נסגרת).
  // השורות עצמן לא משתנות: עריכה בתוצאה מעדכנת את השורה המקורית, ו״שמור״ שומר את כל הרשימה.
  const edQ = {}; const searchable = (li) => a.kind === 'work' && li === 'entries';
  const applyQ = (li) => {
    const t = $(`table[data-tl="${li}"]`, view); if (!t) return;
    // אותיות סופיות כמו רגילות (״עידן״ מוצא גם ״עידני״)
    const fold = (v) => normName(v).replace(/[ךםןףץ]/g, c => ({ 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' })[c]);
    const q = fold(edQ[li] || ''); let shown = 0;
    $$('tbody tr', t).forEach(tr => { const n = tr.querySelector(`[data-l="${li}"][data-k="n"]`); const nm = n ? fold(n.value) : ''; const ok = !q || !nm || nm.includes(q); tr.hidden = !ok; if (ok) shown++; });
    const em = $(`[data-edqe="${li}"]`, view); if (em) em.hidden = !q || shown > 0;
    const x = $(`[data-edqx="${li}"]`, view); if (x) x.hidden = !q;
  };
  // ״שמור שינויים״ בעריכה: שומר את כל השורות שנערכו בלחיצה אחת ונשאר באותו מקום. ״שמור וסיים״ חוזר לתצוגה
  let dirty = false, opIdE = uid(), editedAt = 0;
  // editedAt = מתי הוקלד השינוי בפועל. אירוע change של שדה טקסט מגיע לפעמים רק ביציאה מהשדה (למשל בלחיצה על ״שמור״), ולכן הוא לא מזיז את הזמן אם כבר נרשמה הקלדה
  const touch = (late) => { dirty = true; if (!(late && editedAt)) editedAt = Date.now(); SaveCtl.dirty(); };
  timesHooks(ctx);
  const saveE = async () => {
    if (a.kind === 'split') (a.records || []).forEach(r => { if (r.n && !r.fn) { const p = String(r.n).trim().split(' '); r.fn = p[0]; r.ln = p.slice(1).join(' '); } });
    const data = { ...a }; ['prev', '_line', '_version', '_updatedAt', '_updatedBy', '_times', 'id', 'sprec'].forEach(k => delete data[k]);
    if (editedAt) data._editedAt = editedAt;
    const errEl = () => $('#ed-err', view);
    if (a.kind === 'pmonth' && ctx.a._line && ctx.a._line.needOpen) { if (errEl()) errEl().innerHTML = '<div class="note err" role="alert">אשר קודם את קרן הפתיחה של החודש (למעלה), ואז שמור.</div>'; toast('אשר קודם את קרן הפתיחה של החודש', 6000); return false; }
    if (a.kind === 'pmonth' && a.rp == null) { if (errEl()) errEl().innerHTML = '<div class="note err" role="alert">בחר יחס בסרגל ״חלוקת הריבית״ לפני שמירת חישוב חדש.</div>'; toast('בחר יחס בסרגל ״חלוקת הריבית״ לפני השמירה', 6000); return false; }
    try {
      const out = await save('PUT', '/api/accounts/' + a.id, { data, baseVersion: ctx.a._version, opId: opIdE }, { label: 'שמירת ' + a.title, queue: false });
      ctx.a._version = out.version; a._version = out.version; opIdE = uid(); if (out.times) { ctx.a._times = out.times; paintTimes(out.times); }
      // גביות מיוחדות: נשמרות לרשימה של התאריך רק אם השתנו (הערות, איחודים, גובה, שעה, קושי)
      if (SPX) { const rows = spToSrv(a.sprec), js = JSON.stringify(rows);
        if (js !== spSnap) { const S = await save('POST', '/api/specials', { date: SPX.date, splitId: a.id, edit: 1, rows, baseVersion: SPX.version ?? 0, opId: uid() }, { label: 'שמירת גביות מיוחדות', queue: false }); SPX = S; spSnap = js; } }
      dirty = false; editedAt = 0; if (errEl()) errEl().innerHTML = '';
      return true;
    } catch (e) {
      if (errEl()) errEl().innerHTML = `<div class="note err">השמירה נכשלה — נסה שוב. ${esc(e.network ? 'אין קליטה. הערכים שהקלדת נשארו במסך.' : e.message)}${e.status === 409 ? ' <a href="#/acc/' + a.id + '">פתח את הגרסה העדכנית</a>' : ''}</div>`;
      return false;
    }
  };
  SaveCtl.register('editor', { isDirty: () => dirty, save: saveE, discard: () => { dirty = false; } });
  const opId = uid();
  const cell = (r, [k, , t], li, ri) => {
    const v = r[k] ?? '';
    if (t === 'k') return `<select class="in" data-l="${li}" data-r="${ri}" data-k="${k}"><option value="d" ${v !== 'e' ? 'selected' : ''}>חוב</option><option value="e" ${v === 'e' ? 'selected' : ''}>הוצאה</option></select>`;
    if (t === 'h') return `<select class="in" data-l="${li}" data-r="${ri}" data-k="${k}"><option></option><option ${v === 'קשה' ? 'selected' : ''}>קשה</option><option ${v === 'לא קשה' ? 'selected' : ''}>לא קשה</option></select>`;
    if (t === 'b') return `<input type="checkbox" data-l="${li}" data-r="${ri}" data-k="${k}" ${v ? 'checked' : ''}>`;
    if (t === 'ta') return `<textarea class="in edta" rows="1" data-l="${li}" data-r="${ri}" data-k="${k}">${esc(v)}</textarea>`; // הערה: נשמרים מעברי השורה
    const extra = k === 'c' ? ' list="ed-colls" autocomplete="off"' : (k === 'n' && a.kind === 'collectors' && r.k === 'e' ? ' placeholder="תיאור ההוצאה (שליח, דלק…)"' : '');
    return `<input class="in ${t === 'n' ? 'n' : ''}" ${t === 'n' ? 'inputmode="decimal"' : ''}${extra} data-l="${li}" data-r="${ri}" data-k="${k}" value="${esc(v)}">`;
  };
  // עדכון הסיכום בלבד (בלי לצייר מחדש את הטבלה, כדי לא לאבד את מה שמקלידים)
  const summary = () => {
    const el = $('#ed-sum', view); if (!el) return;
    if (isM(a.kind)) {
      const c = calcMorning(a); const pv = ctx.a.prev; const unk = a.kind === 'pmonth' && a.rp == null;
      if (a.kind === 'pmonth' && ctx.a._line) { const L = { ...a, _line: ctx.a._line }, p = plc(L);
        el.innerHTML = payCards(p, a) + plOpenCard(L) + (unk ? `<div class="note warn" id="ed-final">הסיכום השמור: קרן הקו בסוף החודש <b>${money(a.finalKeren ?? 0)}</b>. בחר יחס בסרגל לפני השמירה.</div>`
          : `<div class="note info" id="ed-final">קרן הקו בסוף החודש לפי הנתונים: <b>${money(p.close)}</b> (קרן פתיחה ${fmt(p.open)} + הופרש לקו ${fmt(p.line)} (${fmt(p.lp)}%) − משלוחים (הוצאות העובד) ${fmt(p.courier)}${p.worker ? (p.workerIn ? ` (כולל שכר העובד ${fmt(p.worker)})` : ` − שכר העובד ${fmt(p.worker)}`) : ''} = גידול נטו ${fmt(p.growth)}; יתרת הריבית לחלוקה ${fmt(p.robi)} (${fmt(p.rp)}%): משכורת רובי ${fmt(p.pay.robiPay)} (${fmt(p.pay.ss)}%), משכורת ${esc(a.partner || 'השותף')} ${fmt(p.pay.partnerPay)} (${fmt(p.pay.ps)}%); החזרי קרן ${fmt(p.principal)} — לפירוט בלבד)</div>`);
        pmOpenBind({ ...ctx, view }); return; }
      el.innerHTML = (pv ? `<div class="note ${r2(+a.keren || 0) === pv.final ? 'ok' : 'warn'}">הקרן הסופית של החשבון הקודם (${pv.month ? pmMonth(pv.month) : dmy(pv.date)}): <b>${fmt(pv.final)}</b>. הקרן הקיימת צריכה להיות שווה לה כדי שהקרן תיספר פעם אחת. ${r2(+a.keren || 0) !== pv.final ? `<button class="btn sm" id="ed-carry">העתק ${fmt(pv.final)}</button>` : '✓'}</div>` : '')
        + (unk ? `<div class="note warn" id="ed-final">הסיכום השמור: קרן סופית <b>${money(a.finalKeren ?? 0)}</b>. לא ניתן לזהות בוודאות את החלוקה ששימשה לחישוב — בחר יחס בסרגל לפני השמירה.</div>`
          : `<div class="note info" id="ed-final">קרן סופית לפי הנתונים: <b>${money(c.final)}</b> (ריבית ${fmt(c.interest)}, קרן ${fmt(c.principal)}${a.kind === 'pmonth' ? `, לקרן הקו ${fmt(c.line)} (${fmt(c.lp)}%), יתרת הריבית ${fmt(c.robi)} (${fmt(c.rp)}%)` : ''}, משלוחים ${fmt(c.courier)}, הלוואות ${fmt(c.loansTotal)})</div>`);
      const cy = $('#ed-carry', view); if (cy) cy.onclick = () => { a.keren = pv.final; $('#ed-keren', view).value = pv.final; summary(); };
    } else if (a.kind === 'work') { const c = calcWork((a.entries || []).filter(e => e && (e.n || e.a))); el.innerHTML = `<div class="note info">צפוי ${money(c.total)} · נגבה ${money(c.gotTotal)} · הוצאות ${money(sum(wExpList(a).map(x => x.a)))}</div>`; }
    else if (a.kind === 'split') { const c = calcSplit(a.records || []); el.innerHTML = `<div class="note info">${customerCount(a.records)} לקוחות · סה״כ גובים ${money(c.grand)} · סה״כ הכול ${money(c.all)}</div>`; ['records', 'sprec'].forEach(li => { const h = $('#ed-h-' + li, view); if (h) h.textContent = headOf(li); }); const G2 = new Map([...mgGroups(a.records), ...mgGroups(a.sprec)]); $$('tr.mghead', view).forEach(tr => { const g = G2.get(tr.dataset.mg); const s = tr.querySelector('.mgsum'); if (g && s) s.innerHTML = money(mgTotal(g)); }); }
    else if (a.kind === 'collectors') {
      const c = calcCollectors((a.entries || []).filter(e => e && (e.n || num(e.a) || e.k === 'e')));
      el.innerHTML = `<div class="note info" id="ed-ctot">חובות ${money(c.totalDebts)} · הוצאות ${money(c.totalExp)} · נטו ${money(c.totalNet)}</div>
        <details class="ed-cg" ${edCgOpen ? 'open' : ''}><summary>סיכום לפי גובה (${c.groups.length})</summary><div class="tbl-wrap"><table><thead><tr><th>גובה</th><th class="a">חובות</th><th class="a">הוצאות</th><th class="a">נטו</th></tr></thead><tbody>${c.groups.map(g => `<tr data-cg="${esc(g.c)}"><td>${esc(g.c)}</td><td class="a">${money(g.debtTotal)}</td><td class="a">${money(g.expTotal)}</td><td class="a"><b>${money(g.net)}</b></td></tr>`).join('')}</tbody></table></div></details>`;
      const d = $('.ed-cg', el); if (d) d.ontoggle = () => { edCgOpen = d.open; };
    }
  };
  // פיצול: חובות מאוחדים (mg) מוצגים כשורה אחת של הלקוח עם ״פירוט חובות״; כל חוב נשאר שורה עם הגובה שלו
  const rowTr = (r, ri, li, cols, cls = '') => `<tr class="${cls}${a.kind === 'collectors' && r.k === 'e' ? ' exp-row' : ''}"><td>${ri + 1}${a.kind === 'collectors' && r.k === 'e' ? '<div class="pill warn exp-tag">הוצאה</div>' : ''}${r.pp ? `<div class="pill acc" title="חלק של חוב שפוצל">חלק ${esc(r.pp)}</div>` : ''}</td>${cols.map(c => `<td>${cell(r, c, li, ri)}</td>`).join('')}<td class="rowacts">${a.kind === 'split' && li === 'records' ? `<button type="button" class="btn ghost sm" data-spl="${ri}">פצל חוב</button>` : ''}<button class="x" data-del="${li}|${ri}" aria-label="מחק">×</button></td></tr>`;
  const tbody = (li, cols) => {
    const list = a[li] || [];
    if (!(a.kind === 'split' && (li === 'records' || li === 'sprec'))) return list.map((r, ri) => rowTr(r, ri, li, cols)).join('');
    const G = mgGroups(list), shown = new Set(); let out = '';
    list.forEach((r, ri) => {
      const g = r && r.mg && G.get(r.mg);
      if (!g) { out += rowTr(r, ri, li, cols); return; }
      if (shown.has(r.mg)) return; shown.add(r.mg);
      const open = openMg.has(r.mg);
      out += `<tr class="mghead" data-mg="${esc(r.mg)}"><td>${ri + 1}</td><td colspan="${cols.length}"><div class="row" style="flex-wrap:wrap;gap:6px 14px;justify-content:flex-start;max-width:min(78vw,640px)"><span><b>${esc(String(r.n || '').trim())}</b> <span class="pill acc">${g.length} חובות</span></span><span>יתרה <b class="mgsum">${money(mgTotal(g))}</b></span><button class="btn ghost sm" data-mgd="${esc(r.mg)}" aria-expanded="${open}">${open ? 'סגור פירוט' : 'פירוט חובות'}</button><button class="btn ghost sm" data-mgsep="${esc(r.mg)}">הפרד לשורות</button></div>
        <div class="mgnotes">${g.map(x => `<label class="mgn"><span>${money(num(x.a))}${x.c ? ' · ' + esc(String(x.c).trim()) : ''}</span><input class="in" data-l="${li}" data-r="${list.indexOf(x)}" data-k="note" value="${esc(x.note || '')}" placeholder="הערה" aria-label="הערה לחוב של ${esc(String(x.n || '').trim())}"></label>`).join('')}</div></td><td></td></tr>`;
      if (open) {
        out += `<tr class="mgdet"><td></td><td colspan="${cols.length}"><div class="mglines">${g.map(x => `<div>${esc(String(x.c || '').trim() || 'ללא גובה')} — ${money(num(x.a))}${x.t ? ' · ' + esc(x.t) : ''}${x.note ? ' · ' + esc(x.note) : ''}</div>`).join('')}</div><button class="btn plain sm" data-mgu="${esc(r.mg)}">ביטול האיחוד של ${esc(String(r.n || '').trim())}</button></td><td></td></tr>`;
        g.forEach(x => { out += rowTr(x, list.indexOf(x), li, cols, 'mgpart'); });
      }
    });
    return out;
  };
  const lmRun = async (li, kind) => {
    const label = kind === 'rows' ? 'איחוד שורות' : 'איחוד חובות כפולים', act = (R.editorActions.split || []).find(y => y.label === label); if (!act) return;
    const isSp = li === 'sprec', lines = (l) => (l || []).filter(r => r && (String(r.n || '').trim() || num(r.a))).length;
    const grouped = (l) => [...mgGroups(l).values()].reduce((t, g) => t + g.length, 0), total = (l) => isSp ? spSum(l) : r2(sum((l || []).map(r => num(r.a))));
    const list = a[li] || [], b0 = { lines: lines(list), grp: grouped(list) };
    const nul = new Set(isSp ? list.filter(r => spBal(r.a) == null) : []);
    const st = { records: list, mgSame: isSp ? spSame : (a.mgSame || []), mgDiff: isSp ? spDiff : (a.mgDiff || []) };
    const y = window.scrollY; let changed = false;
    await act.run(st, () => { changed = true;
      st.records.forEach(r => { if (nul.has(r) && !num(r.a)) r.a = ''; if (isSp) delete r.done; });
      a[li] = st.records; if (isSp) { spSame = st.mgSame || spSame; spDiff = st.mgDiff || spDiff; } else { if (st.mgSame) a.mgSame = st.mgSame; if (st.mgDiff) a.mgDiff = st.mgDiff; }
      touch(); drawE(); window.scrollTo(0, y); }, ctx);
    $('#mgmsg', view)?.remove();
    const L = a[li] || [], n = kind === 'rows' ? grouped(L) - b0.grp : b0.lines - lines(L);
    const msg = `נבדקה הרשימה ״${LIST_NAMES[li]}״ (${label}): ` + (changed && n > 0 ? `אוחדו ${n} שורות · עכשיו ${customerCount(L)} לקוחות · סה״כ ${fmt(total(L))} ₪ (הסכום לא השתנה). ההערות מכל השורות נשמרו. לחץ ״שמור שינויים״ כדי לשמור.` : 'לא אוחדו שורות — אין לקוח שמופיע ברשימה הזו יותר מפעם אחת (או שסימנת שהם אנשים שונים).');
    const card = $(`table[data-tl="${li}"]`, view)?.closest('.card'); if (card) card.insertAdjacentHTML('afterbegin', `<div class="note ${changed && n > 0 ? 'ok' : 'info'}" id="mgmsg" role="status">${esc(msg)}</div>`);
    toast(msg, 7000);
  };
  // ״ניקוי דף״: האיסוף היומי / הגביות המיוחדות / כל הדף. קודם נשמרים השינויים שבמסך, ואז השרת שומר עותק ומנקה (server/features/split-clear.js)
  const reopen = async (cleared) => { const fresh = await get('/api/accounts/' + a.id); ctx.a = fresh; ctx.cleared = cleared || null; window.scrollTo(0, 0); return renderEditor(ctx); };
  const clearSheet = () => {
    const nR = (a.records || []).filter(r => r && (String(r.n || '').trim() || num(r.a))).length, nS = (a.sprec || []).filter(r => r && String(r.n || '').trim()).length;
    const opt = (v, t, n, keep) => `<label class="clr-o"><input type="radio" name="clr" value="${v}"><span><b>${t}</b><small><b data-clr-n="${v}">${n}</b> שורות יפונו${keep ? ' · ' + keep : ''}</small></span></label>`;
    const s = openSheet(`<div class="hd"><h2>ניקוי דף</h2><button class="x" data-close>×</button></div>
      <p>תאריך הפיצול: <b id="clr-date">${esc(dmy(a.date))}</b>${a.title && !String(a.title).includes(dmy(a.date)) ? ' · ' + esc(a.title) : ''} — מתחילים מחדש באותו תאריך. בחר מה לנקות:</p>
      <div class="clr-opts">${opt('daily', 'ניקוי האיסוף היומי בלבד', nR, 'הגביות המיוחדות נשארות')}${opt('special', 'ניקוי הגביות המיוחדות בלבד', nS, 'האיסוף היומי נשאר')}${opt('all', 'ניקוי כל דף הפיצול', nR + nS, 'התאריך והכותרת נשארים')}</div>
      <div class="note info small">לפני הניקוי נשמר עותק של הדף — כולל ההערות והעריכות האחרונות — שאפשר לפתוח ולשחזר. פיצולים אחרים, דפי גבייה שכבר הופקו, סימוני ״נאסף״ וחשבונות הגובים לא משתנים.</div>
      <div id="clr-err"></div>
      <div class="row" style="margin-top:10px"><button class="btn danger" id="clr-ok" disabled style="flex:2">נקה והמשך באותו תאריך</button><button class="btn ghost" type="button" data-close style="flex:1">ביטול</button></div>
      <button class="btn plain sm" type="button" id="clr-snaps" style="margin-top:8px">עותקים שנשמרו לפני ניקוי</button>`);
    const ok = $('#clr-ok', s.el), errB = $('#clr-err', s.el);
    $$('input[name=clr]', s.el).forEach(x => x.onchange = () => { ok.disabled = false; });
    $('#clr-snaps', s.el).onclick = snapsSheet;
    ok.onclick = async () => {
      const scope = $('input[name=clr]:checked', s.el)?.value; if (!scope) return;
      const n = { daily: nR, special: nS, all: nR + nS }[scope], name = { daily: 'האיסוף היומי', special: 'הגביות המיוחדות', all: 'כל דף הפיצול' }[scope];
      ok.disabled = true; ok.textContent = 'שומר עותק ומנקה…'; errB.innerHTML = '';
      const fail = (m) => { errB.innerHTML = `<div class="note err" role="alert">${esc(m)}</div>`; ok.disabled = false; ok.textContent = 'נקה והמשך באותו תאריך'; };
      if (dirty && !(await SaveCtl.saveAll())) return fail('לא הצלחתי לשמור קודם את השינויים שבמסך, ולכן לא נשמר עותק ולא נוקה כלום. הנתונים נשארו בדף — נסה שוב.');
      let out; try { out = await save('POST', '/api/split-clear', { splitId: a.id, scope, baseVersion: ctx.a._version, opId: uid() }, { label: 'ניקוי דף', queue: false }); }
      catch (e) { return fail('הניקוי לא בוצע — ' + (e.network ? 'אין קליטה.' : e.message) + ' הנתונים נשארו בדף.'); }
      s.close(); dirty = false;
      const msg = `נוקה ${name} (${n} שורות) · נשמר עותק לפני הניקוי. התאריך והכותרת נשארו — אפשר לטעון קובץ חדש או להוסיף שורות.`;
      toast(msg, 7000); reopen({ snapId: out.snapId, msg });
    };
  };
  const snapsSheet = async () => {
    let L = []; try { L = await get('/api/split-snaps?splitId=' + encodeURIComponent(a.id)); } catch (e) { return toast(e.message); }
    openSheet(`<div class="hd"><h2>עותקים שנשמרו</h2><button class="x" data-close>×</button></div>
      ${L.length ? `<div class="clr-snaps">${L.map(x => `<div class="card clr-snap"><div><b>${esc(when(x.at))}</b> · ${esc(x.why || '')} · ${esc(x.scopeName)}</div><div class="small muted">איסוף יומי ${x.nRec} שורות · גביות מיוחדות ${x.nSp} שורות${x.by ? ' · ' + esc(x.by) : ''}</div>
        <button class="btn sm" type="button" data-snv="${esc(x.id)}">פתח</button></div>`).join('')}</div>` : '<div class="empty">עוד לא נשמרו עותקים לפיצול הזה</div>'}`);
    $$('[data-snv]').forEach(b => b.onclick = () => snapView(b.dataset.snv));
  };
  const snapView = async (id) => {
    let S; try { S = await get('/api/split-snaps/' + encodeURIComponent(id)); } catch (e) { return toast(e.message); }
    const R1 = ((S.account || {}).records || []).filter(r => r && (String(r.n || '').trim() || num(r.a))), R2 = ((S.specials || {}).rows || []);
    const tb = (rows, bal) => rows.length ? `<div class="tbl-wrap"><table><thead><tr><th>שם</th><th>טלפון</th><th>יתרה</th><th>גובה</th><th>הערה</th></tr></thead><tbody>${rows.map(r => `<tr><td>${esc(r.n || '')}</td><td>${esc(r.ph || '')}</td><td>${bal(r) == null ? 'לא צוין' : money(bal(r))}</td><td>${esc(r.c || '')}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="small muted">ריק</div>';
    const s = openSheet(`<div class="hd"><h2>עותק · ${esc(when(S.at))}</h2><button class="x" data-close>×</button></div>
      <p class="small">${esc(S.why || '')} · ${esc(S.scopeName)} · פיצול ${esc(dmy(S.date))}${S.by ? ' · ' + esc(S.by) : ''}</p>
      <h3 id="snv-h1">איסוף יומי (${R1.length})</h3>${tb(R1, r => num(r.a))}
      <h3 id="snv-h2">גביות מיוחדות בכרטיס (${R2.length})</h3>${tb(R2, r => r.bal)}
      <div id="snv-err"></div><div class="row" style="margin-top:10px"><button class="btn" type="button" id="snv-restore" style="flex:2">שחזר לדף (${esc(S.scopeName)})</button><button class="btn ghost" type="button" data-close style="flex:1">סגור</button></div>
      <div class="small muted">השחזור מחזיר את מה שנוקה באותו ניקוי. לפני השחזור נשמר עותק של המצב הנוכחי.</div>`);
    $('#snv-restore', s.el).onclick = async (ev) => {
      if (!confirm('להחזיר לדף את הנתונים מהעותק? מה שנמצא עכשיו באותה רשימה יוחלף (ונשמר בעותק משלו).')) return;
      ev.target.disabled = true;
      if (dirty && !(await SaveCtl.saveAll())) { ev.target.disabled = false; $('#snv-err', s.el).innerHTML = '<div class="note err">לא הצלחתי לשמור קודם את השינויים שבמסך — לא שוחזר כלום.</div>'; return; }
      try { await save('POST', '/api/split-snaps/' + encodeURIComponent(id) + '/restore', { baseVersion: ctx.a._version, opId: uid() }, { label: 'שחזור מעותק', queue: false }); }
      catch (e) { ev.target.disabled = false; $('#snv-err', s.el).innerHTML = `<div class="note err">${esc(e.message)}</div>`; return; }
      s.close(); dirty = false; toast('הנתונים שוחזרו מהעותק ✓', 6000); reopen(null);
    };
  };
  const drawE = () => {
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">עריכה${a.kind === 'pmonth' ? ' · ' + PM : ''}</div><h1 id="pm-title">${esc(a.kind === 'pmonth' ? pmTitle(a) : a.title)}</h1></div><div class="row no-print">${SaveCtl.button('id="hsave"')}${a.kind === 'split' ? '<button class="btn sm" type="button" id="ed-clear">ניקוי דף</button>' : ''}${a.kind === 'pmonth' ? pmPdfBtn() : ''}</div></div>
    ${a.kind === 'split' && ctx.cleared ? `<div class="note ok" id="clr-done">${esc(ctx.cleared.msg)} <button class="btn sm ghost" type="button" id="clr-open">פתח את העותק שנשמר</button></div>` : ''}
    <div class="card"><div class="grid">${a.kind === 'pmonth' ? `<div class="f"><span>חודש החשבון</span><b>${esc(pmMonth(a.month))}</b></div><div class="f"><span>שותף</span><b>${esc(a.partner || '')}</b></div>` : `<label class="f">תאריך<input class="in" type="date" id="ed-date" value="${esc(a.date)}"></label><label class="f">כותרת<input class="in" id="ed-title" value="${esc(a.title)}"></label>`}
    ${isM(a.kind) ? `${a.kind === 'pmonth' && ctx.a._line ? `<div class="f"><span>קרן הפתיחה של החודש</span><b class="num">${money(ctx.a._line.open)}</b></div>` : `<label class="f">קרן קיימת<input class="in n" id="ed-keren" inputmode="decimal" value="${esc(a.keren ?? '')}"></label>`}<label class="f">${a.kind === 'pmonth' && ctx.a._line ? 'משלוחים (מנוכים מחלק הקו)' : 'משלוחים'}<input class="in n" id="ed-courier" inputmode="decimal" value="${esc(a.courier ?? '')}"></label>${a.kind === 'pmonth' && ctx.a._line ? `${true ? `<label class="f">הוצאות העובד (מנוכות מחלק הקו)<input class="in n" id="ed-worker" inputmode="decimal" value="${esc(a.worker ?? '')}"></label><label class="f chk"><input type="checkbox" id="ed-workerin" ${a.workerIn ? 'checked' : ''}> שכר העובד כבר כלול בסכום המשלוחים</label>` : ''}<label class="f">משכורת רובי (% מיתרת הריבית)<input class="in n" id="ed-ss" inputmode="decimal" value="${esc(a.ss ?? ctx.a._line.ssDef ?? 50)}"></label>` : ''}` : ''}</div>
    <div id="ed-sum"></div>${a.kind === 'pmonth' ? pmBarHTML(a.rp ?? null, { unknown: a.rp == null }) : ''}</div>
    ${a.kind === 'split' && R.splitUploads ? R.splitUploads.html(a) : ''}
    ${lists().map(([li, cols]) => `<div class="card${li === 'sprec' ? ' ed-sprec' : ''}" ${li === 'sprec' ? 'id="ed-sprec"' : ''}><div class="row sp"><h2 id="ed-h-${li}">${headOf(li)}</h2><div class="row" style="flex-wrap:wrap;gap:6px">${a.kind === 'split' ? `<button class="btn ghost sm" data-lm="${li}|rows">איחוד שורות</button><button class="btn ghost sm" data-lm="${li}|debts">איחוד חובות כפולים</button>` : ''}<button class="btn ghost sm" data-paste="${li}">הדבקה מאקסל</button><button class="btn sm" data-add="${li}">+ שורה</button>${a.kind === 'collectors' && li === 'entries' ? `<button class="btn sm exp-add" data-addx="${li}">+ הוצאה</button>` : ''}</div></div>
      ${searchable(li) ? `<div class="edsearch" role="search"><input class="in" type="search" data-edq="${li}" value="${esc(edQ[li] || '')}" placeholder="חיפוש לפי שם הלקוח" aria-label="חיפוש לפי שם הלקוח" dir="rtl" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"><button type="button" class="edq-x" data-edqx="${li}" aria-label="נקה חיפוש" ${edQ[li] ? '' : 'hidden'}>נקה חיפוש</button></div>` : ''}
      ${li === 'sprec' ? `<div class="small muted" style="margin:2px 0 6px">${SPX.file ? `מהקובץ ${esc(SPX.file)} · ` : ''}נשמר בנפרד: לא נכלל בסכום האיסוף ובחשבון הגובים</div>` : ''}<div class="tbl-wrap"><table data-tl="${li}"><thead><tr><th>#</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>${tbody(li, cols)}</tbody></table></div>${searchable(li) ? `<div class="empty edq-empty" data-edqe="${li}" hidden>לא נמצאו שורות בשם הזה</div>` : ''}</div>`).join('')}
    ${(R.editorActions[a.kind] || []).length ? `<div class="card row">${R.editorActions[a.kind].map((x, i) => `<button class="btn ghost" data-eact="${i}">${esc(x.label)}${a.kind === 'split' && /^איחוד (שורות|חובות כפולים)$/.test(x.label) ? ' <span class="small">(איסוף יומי)</span>' : ''}</button>`).join('')}</div>` : ''}
    <div class="actionbar edbar${edMin() ? ' is-min' : ''}" id="edbar">
      <button type="button" class="ed-tab" id="edtab" aria-expanded="false" aria-controls="edbody">פעולות <span class="ed-dot" data-dirtydot hidden aria-label="יש שינויים שטרם נשמרו"></span> <span aria-hidden="true">⌃</span></button>
      <div class="ed-body" id="edbody"><div class="wa-top"><b>פעולות</b><button type="button" class="btn plain sm wa-minbtn" id="edmin" aria-expanded="true" aria-controls="edbody">מזער <span aria-hidden="true">⌄</span></button></div>
      <div id="ed-err"></div><div class="row" style="align-items:center"><button class="btn xl" data-save id="ed-savestay" style="flex:2">שמור שינויים</button><button class="btn ghost" id="ed-save" style="flex:1">שמור וסיים</button><a class="btn plain" href="#/acc/${a.id}" style="flex:1">ביטול</a></div><span class="savest small" data-savest role="status" aria-live="polite"></span><div class="acctimes small" data-acctimes>${timesHTML(ctx.a._times)}</div></div></div>`;
    summary();
    if (a.kind === 'pmonth') bindPmBar($('[data-pmbar]', view), { rp: a.rp ?? null, data: () => a, finalOf: ctx.a._line ? (rp) => plc({ ...a, rp, _line: ctx.a._line }).close : null, onChange: (rp) => { a.rp = rp; touch(); summary(); } });
    paintSave(); // בעריכה הכפתור נמצא גם בפס התחתון הדביק
    $('#edmin', view).onclick = () => setEdMin(true); $('#edtab', view).onclick = () => setEdMin(false);
    $$('[data-edq]', view).forEach(inp => { inp.addEventListener('input', () => { edQ[inp.dataset.edq] = inp.value; applyQ(inp.dataset.edq); }); inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } }); applyQ(inp.dataset.edq); });
    $$('[data-edqx]', view).forEach(b => b.onclick = () => { const li = b.dataset.edqx; edQ[li] = ''; const inp = $(`[data-edq="${li}"]`, view); inp.value = ''; applyQ(li); inp.focus(); });
    $$('[data-l], #ed-date, #ed-title, #ed-keren, #ed-courier', view).forEach(i => i.addEventListener('input', touch));
    $$('[data-addx]', view).forEach(b => b.onclick = () => {
      const li = b.dataset.addx; touch(); (a[li] ||= []).push({ n: '', a: 0, c: '', k: 'e', t: '' }); drawE();
      const ins = $$(`[data-l="${li}"][data-k="n"]`, view); const last = ins[ins.length - 1]; if (last) { last.scrollIntoView({ block: 'center' }); last.focus(); }
    });
    // הסכום והגובה מתעדכנים בסיכום כבר בזמן ההקלדה (בלי לצייר את הטבלה מחדש)
    $$('[data-l][data-k="a"], [data-l][data-k="c"]', view).forEach(inp => inp.addEventListener('input', () => { const r = a[inp.dataset.l][+inp.dataset.r]; if (!r) return; r[inp.dataset.k] = inp.dataset.k === 'a' ? (inp.value === '' ? (inp.dataset.l === 'sprec' ? '' : 0) : num(inp.value)) : inp.value; summary(); }));
    $$('select[data-l][data-k="k"]', view).forEach(sel => sel.addEventListener('change', () => { setTimeout(() => { const y = window.scrollY; drawE(); window.scrollTo(0, y); }, 0); }));
    if (!$('#ed-colls', view)) view.insertAdjacentHTML('beforeend', '<datalist id="ed-colls"></datalist>');
    import('./expense-form.js').then(m => m.collectorsList()).then(list => { const dl = $('#ed-colls', view); if (dl && !dl.children.length) dl.innerHTML = list.map(c => `<option value="${esc(c)}"></option>`).join(''); }).catch(() => {});
    $$('[data-l]', view).forEach(inp => inp.onchange = () => { touch(inp.tagName === 'INPUT' && inp.type !== 'checkbox');
      const r = a[inp.dataset.l][+inp.dataset.r]; const k = inp.dataset.k; const col = spec[inp.dataset.l].find(c => c[0] === k);
      let v = inp.type === 'checkbox' ? inp.checked : inp.value;
      if (col[2] === 'n') v = v === '' ? (inp.dataset.l === 'sprec' ? '' : 0) : num(v);
      if (col[2] === 'b' && !v) delete r[k]; else r[k] = v;
      summary();
    });
    { const w = $('#ed-worker', view), wi = $('#ed-workerin', view), ss = $('#ed-ss', view);
      if (w) { w.addEventListener('input', touch); w.onchange = () => { touch(true); a.worker = num(w.value); summary(); }; }
      if (wi) wi.onchange = () => { touch(); a.workerIn = wi.checked; summary(); };
      if (ss) { ss.addEventListener('input', () => { const n = ssOk(ss.value); if (n != null) { touch(); a.ss = n; summary(); } }); } }
    ['date', 'title', 'keren', 'courier'].forEach(k => { const el = $('#ed-' + k, view); if (el) el.onchange = () => { touch(true); a[k] = ['keren', 'courier'].includes(k) ? num(el.value) : el.value; summary(); }; });
    $$('[data-add]', view).forEach(b => b.onclick = () => { touch(); const li = b.dataset.add; const r = {}; spec[li].forEach(([k, , t]) => { if (t === 'n') r[k] = li === 'sprec' ? '' : 0; else if (t === 'k') r[k] = 'd'; else if (t !== 'b') r[k] = ''; }); if (a.kind === 'split') Object.assign(r, { fn: '', ln: '', cnt: 1, side: false, man: 1 }); if (a.kind === 'work' && li === 'entries') r.s = ''; (a[li] ||= []).push(r); drawE(); const ins = $$(`[data-l="${li}"][data-k="n"]`, view); ins[ins.length - 1]?.focus(); });
    $$('[data-del]', view).forEach(b => b.onclick = () => { const [li, ri] = b.dataset.del.split('|'); const r = a[li][+ri]; if (confirm(`למחוק את השורה ״${r.n || ''}״?`)) { a[li].splice(+ri, 1); touch(); drawE(); } });
    $$('[data-paste]', view).forEach(b => b.onclick = () => {
      const li = b.dataset.paste; const cols = spec[li];
      const s = openSheet(`<div class="hd"><h2>הדבקה מאקסל</h2><button class="x" data-close>×</button></div><p class="small muted">העתק מאקסל עמודות בסדר הזה: ${cols.map(c => c[1]).join(' · ')}. כל שורה תתווסף לסוף הרשימה.</p><textarea class="in" id="pt" style="min-height:200px"></textarea><button class="btn xl" id="pok" style="margin-top:10px">הוסף</button>`);
      $('#pok', s.el).onclick = () => { const lines = $('#pt', s.el).value.split(/\r?\n/).filter(l => l.trim()); for (const l of lines) { const parts = l.split('\t'); const r = {}; cols.forEach(([k, , t], i) => { const v = (parts[i] || '').trim(); r[k] = t === 'n' ? num(v) : t === 'b' ? !!v : t === 'k' ? (/הוצ|^e$/.test(v) ? 'e' : 'd') : v; }); if (a.kind === 'work' && li === 'entries') r.s = ''; if (a.kind === 'split') r.man = 1; (a[li] ||= []).push(r); } s.close(); touch(); drawE(); toast(lines.length + ' שורות נוספו'); };
    });
    $$('[data-eact]', view).forEach(b => b.onclick = () => R.editorActions[a.kind][+b.dataset.eact].run(a, () => { touch(); drawE(); }, ctx));
    // פיצול: כרטיס ״איסוף יומי״ מפעיל את ״קליטה מקובץ אקסל״ הקיים; ״גביות מיוחדות בכרטיס״ — קובץ רשות נפרד (features/specials.js)
    if (a.kind === 'split' && R.splitUploads) R.splitUploads.bind(view, a, () => { const x = (R.editorActions.split || []).find(y => y.label === 'קליטה מקובץ אקסל'); if (x) x.run(a, () => { touch(); drawE(); }, ctx); },
      // קובץ מיוחד חדש נשמר מיד בשרת — הטבלה מתחת לאיסוף היומי מתעדכנת לרשימה החדשה
      (S) => { const y = window.scrollY; spLoad(S); drawE(); window.scrollTo(0, y); });
    // ״איחוד שורות״ / ״איחוד חובות כפולים״ ליד הכותרת של כל רשימה: אותן פעולות קיימות, רק על הרשימה שבה לחצו
    // (לקוח שמופיע בשתי הרשימות — רק השורות שלו ברשימה הזו). הטבלה, המונה והסכום מתעדכנים במקום, והגלילה נשמרת
    $$('[data-lm]', view).forEach(b => b.onclick = () => lmRun(...b.dataset.lm.split('|')));
    const cb = $('#ed-clear', view); if (cb) cb.onclick = clearSheet;
    const co = $('#clr-open', view); if (co) co.onclick = () => snapView(ctx.cleared.snapId);
    $$('[data-mgsep]', view).forEach(b => b.onclick = () => { const g = [...(a.records || []), ...(a.sprec || [])].filter(x => x && x.mg === b.dataset.mgsep); touch(); unmerge(a, b.dataset.mgsep); unmerge({ records: a.sprec }, b.dataset.mgsep); openMg.delete(b.dataset.mgsep); drawE(); toast(`החובות של ${String((g[0] || {}).n || '').trim()} מוצגים כ-${g.length} שורות נפרדות (סה״כ ${fmt(mgTotal(g))} ₪). לחץ ״שמור שינויים״ כדי לשמור.`); });
    $$('[data-spl]', view).forEach(b => b.onclick = () => splitDebtSheet(a.records[+b.dataset.spl], (news) => { const i = a.records.indexOf(a.records[+b.dataset.spl]); a.records.splice(i, 1, ...news); touch(); drawE(); }));
    $$('[data-mgd]', view).forEach(b => b.onclick = () => { const k = b.dataset.mgd; openMg.has(k) ? openMg.delete(k) : openMg.add(k); drawE(); });
    $$('[data-mgu]', view).forEach(b => b.onclick = () => { touch(); unmerge(a, b.dataset.mgu); unmerge({ records: a.sprec }, b.dataset.mgu); openMg.delete(b.dataset.mgu); drawE(); toast('האיחוד בוטל — החובות חזרו להיות שורות נפרדות. לחץ ״שמור״ כדי לשמור.'); });
    $('#ed-save', view).onclick = async (ev) => {
      ev.target.disabled = true;
      dirty = true; // ״שמור וסיים״ שומר תמיד, גם בלי שינוי
      const ok = await SaveCtl.saveAll();
      if (ok) { toast('נשמר ✓'); location.hash = '#/acc/' + a.id; } else ev.target.disabled = false;
    };
  };
  drawE();
}

// לשונית ״חשבון חודשי עם שותף״ במסך החשבונות: הקו המשותף, שמתחשבנים בו פעם בחודש.
// כל חשבון נפתח במסך ״חשבון בוקר״ הרגיל (אותם שדות, סדר, חישובים, עריכה ושמירה) ושייך לשותף ולחודש מרגע היצירה.
// העלאת Excel: חודש ההתחשבנות נקרא מתוך הקובץ ומוצג לפני השמירה (החודש שבקובץ קובע, לא תאריך ההעלאה). חסר / סותר — בוחרים ידנית.
// אותו שותף ואותו חודש — חשבון אחד: העלאה נוספת מציגה ״כבר קיים״, את השינויים, ומעדכנת רק אחרי אישור (השורות מוחלפות, לא נוספות).
import { get, save, uid } from '../api.js';
import { $, $$, esc, money, fmt, dmy, todayISO, toast, openSheet, viewState } from '../ui.js';
import { R } from '../registry.js';
import { calcMorning, calcPLine, num, r2, sum, normName } from '../calc.js';
import { readTables, morningFromTables, extractRows, mRowsOf, cell } from './imports-core.js';
import { pmBarHTML, bindPmBar } from '../rp-bar.js';
import { openPdfSheet } from '../acc-pdf.js';
import { pmDelete } from '../acc.js';

const HE_M = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const HM = { 'ינואר': 1, 'פברואר': 2, 'מרץ': 3, 'מרס': 3, 'אפריל': 4, 'מאי': 5, 'יוני': 6, 'יולי': 7, 'אוגוסט': 8, 'ספטמבר': 9, 'אוקטובר': 10, 'נובמבר': 11, 'דצמבר': 12 };
export const monthHe = (ym) => { const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); return m ? HE_M[+m[2] - 1] + ' ' + m[1] : ''; };
const ymOf = (y, m) => { y = +y; if (y < 100) y += 2000; return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? y + '-' + String(m).padStart(2, '0') : ''; };
const full = (ms) => ms ? new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '') : '—';
const prevMonth = () => { const [y, m] = todayISO().split('-').map(Number); return m === 1 ? ymOf(y - 1, 12) : ymOf(y, m - 1); };
const pctOk = (v) => { const s = String(v ?? '').trim().replace(',', '.'); if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null; const n = +s; return n >= 0 && n <= 100 ? n : null; };

// ---- חודש ההתחשבנות מתוך הקובץ ----
// סימון מפורש: שם חודש + שנה (״נובמבר 2026״), 11/2026, 2026-11, טווח תאריכים בתא אחד, תאריך באזור הכותרת או בשם הקובץ.
// אם אין סימון מפורש — תאריכים בשורות (רק אם כולם באותו חודש). יותר מחודש אחד = סימונים סותרים.
const RX_HE = /(ינואר|פברואר|מרץ|מרס|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר)\s*[׳'"״,]?\s*(20\d{2}|\d{2})(?!\d)/g;
const RX_DATE = /(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](20\d{2}|\d{2})(?!\d)|(?<!\d)(20\d{2})-(\d{2})-(\d{2})(?!\d)/g;
const RX_MY = /(?<![\d./-])(0?[1-9]|1[0-2])[./-](20\d{2})(?![\d./-])|(?<![\d./-])(20\d{2})[./-](0[1-9]|1[0-2])(?![\d./-])/g;
export function detectPeriod(tables, fileName = '', hdrRow = 0) {
  const exp = new Set(), dates = new Set();
  const scan = (s, head) => {
    for (const m of s.matchAll(RX_HE)) { const v = ymOf(m[2], HM[m[1]]); if (v) exp.add(v); }
    const noDates = s.replace(RX_DATE, ' ');
    for (const m of noDates.matchAll(RX_MY)) { const v = m[1] ? ymOf(m[2], +m[1]) : ymOf(m[3], +m[4]); if (v) exp.add(v); }
    const ds = [...s.matchAll(RX_DATE)].map(m => m[1] ? ymOf(m[3], +m[2]) : ymOf(m[4], +m[5])).filter(Boolean);
    if (!ds.length) return;
    if (head || ds.length > 1 || /תקופה|חודש|עבור|מתאריך|עד תאריך|לתקופה/.test(s)) ds.forEach(v => exp.add(v)); else ds.forEach(v => dates.add(v));
  };
  scan(cell(String(fileName).replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ')), true);
  (tables || []).forEach((t, ti) => (t || []).forEach((row, ri) => (row || []).forEach(v => { if (typeof v === 'number') return; const s = cell(v); if (s) scan(s, ti === 0 ? ri < hdrRow : ri < 3); })));
  const E = [...exp].sort();
  if (E.length === 1) return { month: E[0], how: 'file' };
  if (E.length > 1) return { month: '', conflict: E };
  const D = [...dates].sort();
  if (D.length === 1) return { month: D[0], how: 'dates' };
  if (D.length > 1) return { month: '', conflict: D };
  return { month: '', missing: true };
}

// ---- הלשונית ----
let PCACHE = [];
async function partners() { PCACHE = await get('/api/partners'); return PCACHE; }
const pctText = (p) => p.rp == null ? '<b class="neg">טרם הוגדרה חלוקה לקו (נקודת פתיחה: 75% לקרן / 25% למשכורות)</b>' : `לקרן הקו <b class="num">${fmt(r2(100 - p.rp))}%</b> · למשכורות <b class="num">${fmt(p.rp)}%</b>`;
// שורת ההגדרות של השותף: השקעה, גידול קודם, אחוזים, הוצאות חודשיות
const setText = (p) => { const inv = p.inv || {}; const ss = p.ss ?? 50;
  return `השקעה מקורית <b class="num">${+inv.amount > 0 ? money(inv.amount) : '<span class="neg">חסר</span>'}</b> · גידול קודם <b class="num">${money(+inv.growth || 0)}</b><br>חלוקת הריבית: ${pctText(p)}<br>המשכורות: רובי <b class="num">${fmt(ss)}%</b> · ${esc(p.name)} <b class="num">${fmt(r2(100 - ss))}%</b> · הוצאות לחודש: עובד <b class="num">${money(+p.worker || 0)}</b>, משלוחים <b class="num">${money(+p.courier || 0)}</b>`; };

R.partnerTab = async (el) => {
  el.innerHTML = '<div class="boot">טוען את הקו המשותף…</div>';
  let P; try { P = await partners(); } catch (e) { el.innerHTML = `<div class="note err">${esc(e.message)}</div>`; return; }
  if (viewState.get('accounts').kind !== 'pmonth') return; // בינתיים עברו ללשונית אחרת
  let pid = viewState.get('accounts').pid; if (!P.some(p => p.id === pid)) pid = P[0] ? P[0].id : '';
  if (!P.length) {
    el.innerHTML = `<div class="card pm-card"><h2>חשבון חודשי עם שותף</h2><p class="muted">הקו המשותף נפרד מהקו הפרטי: החשבונות שלו מופיעים רק כאן, עם היסטוריה חודשית משלו.</p>
      <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn" id="pm-new">＋ חשבון חודשי חדש</button><button class="btn ghost" id="pm-xl">העלאת קובץ Excel</button></div></div>`;
    $('#pm-new', el).onclick = () => newMonthSheet(''); $('#pm-xl', el).onclick = () => uploadSheet('');
    return;
  }
  const p = P.find(x => x.id === pid);
  const H = await get('/api/pmonths?p=' + encodeURIComponent(pid));
  if (viewState.get('accounts').kind !== 'pmonth') return;
  el.innerHTML = `<div class="card pm-card">
      <label class="f">שותף<select class="in" id="pm-p">${P.map(x => `<option value="${esc(x.id)}" ${x.id === pid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="+">＋ שותף חדש…</option></select></label>
      <div class="small pm-pct" id="pm-pct">${setText(p)} <button class="btn plain sm" type="button" id="pm-pct-ed">הגדרות השותף</button></div>
      ${(H.need || []).length ? `<div class="note warn small pm-need" role="alert"><b>חסרים נתונים להשלמה:</b><ul>${H.need.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn" id="pm-new">＋ חשבון חודשי חדש</button><button class="btn ghost" id="pm-xl">העלאת קובץ Excel</button></div></div>
    <div class="card pm-sum" id="pm-sum"><div class="row sp"><b>סיכום הקו המשותף עם ${esc(p.name)}</b><span class="muted small">${H.items.length} ${H.items.length === 1 ? 'חודש' : 'חודשים'}</span></div>
      <div class="pm-tot">${H.total.line ? `<span>השקעה מקורית <b class="num">${money(H.total.line.invest)}</b></span><span>קרן הקו בסוף החודש האחרון <b class="num" id="pm-tot-final">${money(H.total.line.close)}</b></span><span>גידול מצטבר <b class="num">${money(H.total.line.acc)}</b></span><span>ריבית שנגבתה <b class="num">${money(H.total.interest)}</b></span><span>משכורת רובי <b class="num">${money(H.total.line.robiPay)}</b></span><span>משכורת ${esc(p.name)} <b class="num">${money(H.total.line.partnerPay)}</b></span><span>הוצאות הקו <b class="num">${money(H.total.line.expenses)}</b></span><span>החזרי קרן (מעקב) <b class="num">${money(H.total.principal)}</b></span>` : `<span>ריבית <b class="num">${money(H.total.interest)}</b></span><span>קרן <b class="num">${money(H.total.principal)}</b></span><span>סה״כ סופי <b class="num" id="pm-tot-final">${money(H.total.final)}</b></span>`}</div>${H.total.line && H.total.line.needOpen ? `<div class="note warn small" style="margin-top:8px">יש לאשר את קרן הפתיחה של ${esc(H.items[H.items.length - 1].label)} — פתח את החשבון ובחר.</div>` : ''}</div>
    <div class="list" id="pm-hist">${H.items.map(x => `<div class="accrow pm-acc" data-pmacc="${esc(x.month)}"><a class="li noc link pm-row" href="#/acc/${esc(x.id)}" data-month="${esc(x.month)}" style="text-decoration:none;color:inherit">
      <div class="t">${esc(x.label)}</div><div class="a"><span data-pmfinal>${money(x.final)}</span><div class="small muted">${x.line ? 'קרן הקו בסוף החודש' : 'סה״כ סופי'}</div></div>${x.line ? `<div class="small pm-pays">משכורת רובי <b class="num">${money(x.line.robiPay)}</b> · משכורת ${esc(p.name)} <b class="num">${money(x.line.partnerPay)}</b></div>` : ''}
      <div class="m"><span>עודכן לאחרונה: <span class="num">${esc(full(x.updatedAt))}</span></span><span>${x.rows} שורות</span>${x.uploadedAt ? `<span>הועלה מקובץ: <span class="num">${esc(full(x.uploadedAt))}</span></span>` : ''}</div></a><div class="accbtns"><button class="accpdf" type="button" data-pmpdf="${esc(x.id)}" aria-label="שליחת PDF — ${esc(x.label)}">שליחת<br>PDF</button><button class="accpdf pm-delb" type="button" data-pmdel="${esc(x.id)}" data-month="${esc(x.month)}" aria-label="מחק חשבון — ${esc(x.label)}">מחק<br>חשבון</button></div></div>`).join('') || '<div class="empty">עוד אין חשבונות לשותף הזה. פתח חשבון חודשי חדש או העלה קובץ Excel.</div>'}</div>`;
  $('#pm-p', el).onchange = (e) => { if (e.target.value === '+') return partnerSheet(null, (np) => { viewState.set('accounts', { pid: np.id }); R.partnerTab(el); }, () => { e.target.value = pid; }); viewState.set('accounts', { pid: e.target.value }); R.partnerTab(el); };
  $('#pm-pct-ed', el).onclick = () => partnerSheet(p, () => R.partnerTab(el));
  $('#pm-new', el).onclick = () => newMonthSheet(pid);
  $('#pm-hist', el).onclick = async (e) => {
    const d = e.target.closest('[data-pmdel]'); if (d) { e.preventDefault(); e.stopPropagation(); const later = H.items.filter(x => x.month > d.dataset.month).length; d.disabled = true; if (await pmDelete(d.dataset.pmdel, p.name, d.dataset.month, later)) R.partnerTab(el); else d.disabled = false; return; }
    const b = e.target.closest('[data-pmpdf]'); if (!b) return; e.preventDefault(); e.stopPropagation(); openPdfSheet(b.dataset.pmpdf); };
  $('#pm-xl', el).onclick = () => uploadSheet(pid);
};
R.partnerNew = () => { viewState.set('accounts', { kind: 'pmonth' }); newMonthSheet(viewState.get('accounts').pid || ''); };

// הגדרות השותף (חדש או קיים): שם, השקעה מקורית, גידול שכבר הצטבר, חלוקת הריבית (קרן הקו / משכורות),
// חלוקת המשכורות (רובי / השותף) והוצאות העובד והמשלוחים לחודש. כל זוג אחוזים חייב להסתכם ב־100%.
function partnerSheet(p, done, cancel) {
  const opId = uid(); let ok = false; const inv = (p && p.inv) || {}; const v = (x) => x == null || x === '' ? '' : esc(String(x));
  const ss = p ? (p.ss ?? 50) : 50, rp = p ? p.rp : null;
  const s = openSheet(`<div class="hd"><h2>${p ? 'הגדרות השותף · ' + esc(p.name) : 'שותף חדש · קו משותף'}</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    <form id="pmpf" novalidate>${p ? '' : '<label class="f">שם השותף<input class="in" id="pmp-n" maxlength="60" autocomplete="off"></label>'}
    <div class="grid2"><label class="f">השקעה מקורית (₪)<input class="in num" id="pmp-inv" inputmode="decimal" autocomplete="off" value="${+inv.amount > 0 ? v(inv.amount) : ''}"></label>
      <label class="f">גידול שכבר הצטבר (₪) — בקו קיים<input class="in num" id="pmp-g" inputmode="decimal" autocomplete="off" value="${v(inv.growth ?? 0)}"></label></div>
    <b class="small">חלוקת הריבית שנגבתה</b>${rpFields(rp)}
    <b class="small">חלוקת המשכורות</b><div class="grid2"><label class="f">רובי (%)<input class="in num" id="pmp-sr" inputmode="decimal" autocomplete="off" value="${v(ss)}"></label>
      <label class="f">${p ? esc(p.name) : 'השותף'} (%)<input class="in num" id="pmp-sp" inputmode="decimal" autocomplete="off" value="${v(r2(100 - ss))}"></label></div>
    <b class="small">הוצאות הקו לחודש (מנוכות מחלק הקו בלבד)</b><div class="grid2"><label class="f">הוצאות העובד (₪)<input class="in num" id="pmp-w" inputmode="decimal" autocomplete="off" value="${v(p ? p.worker || 0 : 0)}"></label>
      <label class="f">משלוחים (₪)<input class="in num" id="pmp-c" inputmode="decimal" autocomplete="off" value="${v(p ? p.courier || 0 : 0)}"></label></div>
    <p class="small muted">האחוזים וההוצאות הם ברירת המחדל לחודשים חדשים. אפשר לשנות בתוך חשבון של חודש מסוים — כל חודש נשמר עם האחוזים שחלו עליו. שינוי ההשקעה או הגידול הקודם מחשב מחדש את כל החודשים לפי הסדר.</p>
    <div id="pmp-err"></div>
    <div class="row"><button class="btn xl" type="submit" style="flex:2">שמור</button><button class="btn ghost xl" type="button" data-close style="flex:1">ביטול</button></div></form>`, { onClose: () => { if (!ok && cancel) cancel(); } });
  bindRp(s.el);
  const sr = $('#pmp-sr', s.el), sp = $('#pmp-sp', s.el);
  sr.oninput = () => { const n = pctOk(sr.value); if (n != null) sp.value = String(r2(100 - n)); };
  sp.oninput = () => { const n = pctOk(sp.value); if (n != null) sr.value = String(r2(100 - n)); };
  $('#pmpf', s.el).onsubmit = async (ev) => {
    ev.preventDefault(); const val = (id) => $(id, s.el).value.trim();
    const err = (t) => { $('#pmp-err', s.el).innerHTML = `<div class="note err" role="alert">${esc(t)}</div>`; };
    if (!p && !val('#pmp-n')) return err('כתוב את שם השותף');
    const amt = num(val('#pmp-inv')); if (!(amt > 0)) return err('כתוב את ההשקעה המקורית בקו');
    const a = pctOk(val('#pm-rp')), b = pctOk(val('#pm-lp')), c = pctOk(val('#pmp-sr')), d = pctOk(val('#pmp-sp'));
    if (a == null || b == null) return err('הזן את חלוקת הריבית — לקרן הקו ולמשכורות (0 עד 100)');
    if (r2(a + b) !== 100) return err(`חלוקת הריבית צריכה להסתכם ב־100% (עכשיו ${r2(a + b)}%)`);
    if (c == null || d == null) return err('הזן את חלוקת המשכורות — רובי והשותף (0 עד 100)');
    if (r2(c + d) !== 100) return err(`חלוקת המשכורות צריכה להסתכם ב־100% (עכשיו ${r2(c + d)}%)`);
    const body = { rp: a, lp: b, ss: c, ssP: d, invest: amt, growth: num(val('#pmp-g')), worker: num(val('#pmp-w')), courier: num(val('#pmp-c')), opId, ...(p ? { id: p.id } : { name: val('#pmp-n') }) };
    try { const r = await save('POST', '/api/partners', body, { queue: false, label: 'הגדרות שותף' }); ok = true; s.close(); toast(p ? 'הגדרות השותף נשמרו' + (r.recalculated ? ` · ${r.recalculated} חודשים חושבו מחדש` : '') : `${r.name} נוסף`); done(r); }
    catch (x) { err(x.network ? 'אין קליטה — נסה שוב.' : x.message); }
  };
}
const rpFields = (rp) => `<div class="grid2 pm-rp"><label class="f">לקרן הקו (%)<input class="in num" id="pm-lp" inputmode="decimal" autocomplete="off" value="${rp == null ? '' : esc(String(r2(100 - rp)))}"></label>
  <label class="f">למשכורות (%)<input class="in num" id="pm-rp" inputmode="decimal" autocomplete="off" value="${rp == null ? '' : esc(String(rp))}"></label></div>`;
function bindRp(root) {
  const a = $('#pm-rp', root), b = $('#pm-lp', root); if (!a) return;
  a.oninput = () => { const n = pctOk(a.value); if (n != null) b.value = String(r2(100 - n)); };
  b.oninput = () => { const n = pctOk(b.value); if (n != null) a.value = String(r2(100 - n)); };
}
// בחירת שותף בתוך חלון (כולל ״＋ שותף חדש״ במקום)
const partnerPick = (pid) => `<label class="f">שותף<select class="in" id="pm-sp">${PCACHE.map(x => `<option value="${esc(x.id)}" ${x.id === pid ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}<option value="+" ${PCACHE.length ? '' : 'selected'}>＋ שותף חדש…</option></select></label>
  <div id="pm-np" hidden><label class="f">שם השותף החדש<input class="in" id="pm-nn" maxlength="60" autocomplete="off"></label>
    <label class="f">השקעה מקורית בקו (₪)<input class="in num" id="pm-ninv" inputmode="decimal" autocomplete="off"></label><p class="small muted">שאר ההגדרות (גידול קודם, חלוקת המשכורות, הוצאות) — ב״הגדרות השותף״ בלשונית.</p></div><div id="pm-rpbox"></div>`;
function bindPick(root) {
  const sel = $('#pm-sp', root);
  // אותו סרגל ״חלוקת הריבית״ כמו במסך החשבון: החלוקה שהוגדרה לקו השותף, ואם אין — 75% לקרן / 25% ליתרת הריבית
  const upd = () => { const p = PCACHE.find(x => x.id === sel.value); $('#pm-np', root).hidden = sel.value !== '+';
    $('#pm-rpbox', root).innerHTML = pmBarHTML(p && p.rp != null ? p.rp : 25, { note: p && p.rp != null ? `החלוקה שהוגדרה לקו של ${esc(p.name)}. אפשר לשנות לחודש הזה.` : 'טרם הוגדרה חלוקה לקו הזה — נקודת פתיחה 75% לקרן ו־25% ליתרת הריבית. אפשר לשנות.' });
    root._pmBar = bindPmBar($('[data-pmbar]', root), { rp: p && p.rp != null ? p.rp : 25, data: () => (root._pmData ? root._pmData() : { rows: [] }) }); };
  sel.onchange = upd; upd();
}
// מחזיר את מזהה השותף (יוצר שותף חדש אם צריך) ואת האחוז, או זורק שגיאה בעברית
async function pickedPartner(root) {
  const sel = $('#pm-sp', root).value, rp = root._pmBar ? root._pmBar.get() : null;
  if (rp == null) throw new Error('בחר יחס בסרגל ״חלוקת הריבית״');
  if (sel !== '+') return { pid: sel, rp };
  const name = $('#pm-nn', root).value.trim(); if (!name) throw new Error('כתוב את שם השותף');
  root._npOp ||= uid();
  const inv = num($('#pm-ninv', root).value);
  const r = await save('POST', '/api/partners', inv > 0 ? { name, rp, lp: r2(100 - rp), invest: inv, growth: 0, ss: 50, ssP: 50, opId: root._npOp } : { name, rp, opId: root._npOp }, { queue: false, label: 'שותף חדש' });
  await partners(); viewState.set('accounts', { pid: r.id }); return { pid: r.id, rp };
}

// ---- ״＋ חשבון חודשי חדש״ ----
async function newMonthSheet(pid) {
  try { await partners(); } catch { /* */ }
  if (!pid && PCACHE[0]) pid = PCACHE[0].id;
  const opId = uid(); let busy = false;
  const s = openSheet(`<div class="hd"><h2>חשבון חודשי עם שותף</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    <form id="pmnf" novalidate>${partnerPick(pid)}<label class="f">חודש ההתחשבנות<input class="in" type="month" id="pm-m" value="${prevMonth()}"></label>
    <p class="small muted">החשבון נפתח במסך ״חשבון בוקר״ הרגיל ונשמר בהיסטוריה של השותף תחת החודש שבחרת. אפשר לעשות אותו בכל יום בחודש.</p>
    <div id="pmn-err"></div><div class="row"><button class="btn xl" type="submit" id="pmn-ok" style="flex:2">פתח חשבון</button><button class="btn ghost xl" type="button" data-close style="flex:1">ביטול</button></div></form>`);
  bindPick(s.el);
  $('#pmnf', s.el).onsubmit = async (ev) => {
    ev.preventDefault(); if (busy) return; busy = true;
    const err = (h) => { $('#pmn-err', s.el).innerHTML = `<div class="note err" role="alert">${h}</div>`; busy = false; };
    const month = $('#pm-m', s.el).value; if (!/^\d{4}-\d{2}$/.test(month)) return err('בחר חודש ושנה');
    try {
      const { pid: P, rp } = await pickedPartner(s.el);
      const r = await save('POST', '/api/pmonths', { pid: P, month, rp, opId }, { queue: false, label: 'חשבון חודשי חדש' });
      viewState.set('accounts', { kind: 'pmonth', pid: P }); s.close(); location.hash = `#/acc/${r.id}?edit=1`;
    } catch (x) {
      if (x.status === 409 && x.exists) return err(`${esc(x.message)}. <a href="#/acc/${esc(x.exists)}" data-close>פתח את החשבון הקיים</a>`);
      err(esc(x.network ? 'אין קליטה — לחץ שוב, החשבון לא ייפתח פעמיים.' : x.message));
    }
  };
}

// ---- העלאת קובץ Excel ----
function diffRows(oldRows, newRows) {
  const G = (rows) => { const m = new Map(); for (const r of rows || []) { if (!(r && (r.n || num(r.i) || num(r.p)))) continue; const k = normName(r.n) || '(ללא שם)'; const g = m.get(k) || { n: String(r.n || '').trim() || '(ללא שם)', i: 0, p: 0 }; g.i = r2(g.i + num(r.i)); g.p = r2(g.p + num(r.p)); m.set(k, g); } return m; };
  const A = G(oldRows), B = G(newRows), add = [], del = [], chg = [];
  for (const [k, b] of B) { const a = A.get(k); if (!a) add.push(b); else if (a.i !== b.i || a.p !== b.p) chg.push({ n: b.n, a, b }); }
  for (const [k, a] of A) if (!B.has(k)) del.push(a);
  return { add, del, chg };
}
async function uploadSheet(pid) {
  try { await partners(); } catch { /* */ }
  if (!pid && PCACHE[0]) pid = PCACHE[0].id;
  const opId = uid(); let F = null, busy = false, cur = null;
  const s = openSheet(`<div class="hd"><h2>העלאת Excel · חשבון חודשי עם שותף</h2><button class="x" data-close aria-label="סגירה">×</button></div>
    ${partnerPick(pid)}
    <input type="file" id="pmx-f" accept=".xlsx,.xls,.xml,.csv,.htm,.html" hidden><button class="btn xl" type="button" id="pmx-pick">בחר קובץ Excel</button>
    <div id="pmx-body"></div><div id="pmx-err"></div>`);
  s.el._pmData = () => ({ rows: F ? F.rows : [] });
  bindPick(s.el);
  const body = $('#pmx-body', s.el), errEl = $('#pmx-err', s.el);
  const err = (h) => { errEl.innerHTML = h ? `<div class="note err" role="alert">${h}</div>` : ''; };
  $('#pmx-pick', s.el).onclick = () => $('#pmx-f', s.el).click();
  $('#pmx-f', s.el).onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return; err('');
    body.innerHTML = '<div class="note info">קורא את הקובץ…</div>';
    try {
      const tables = await readTables(f); const M = morningFromTables(tables);
      if (!M.found) { body.innerHTML = ''; return err('לא מצאתי בקובץ עמודות ״תשלום קרן״ ו״תשלום ריבית״. בדוק שזה דו״ח ההכנסות המפורט.'); }
      const ex = extractRows(M.raw, M.hdrRow, M.map); const rows = mRowsOf(ex.rows);
      F = { name: f.name, rows, per: detectPeriod(tables, f.name, M.hdrRow), i: sum(rows.map(r => r.i)), p: sum(rows.map(r => r.p)) };
      if (s.el._pmBar && s.el._pmBar.repaint) s.el._pmBar.repaint();
      draw();
    } catch (x) { body.innerHTML = ''; err('לא הצלחתי לקרוא את הקובץ: ' + esc(x.message || '')); }
  };
  const draw = () => {
    const per = F.per;
    const perHTML = per.month ? `<div class="note ok pm-per" id="pmx-per">חודש ההתחשבנות לפי הקובץ: <b>${esc(monthHe(per.month))}</b>${per.how === 'dates' ? ' (לפי התאריכים בשורות)' : ''}</div>`
      : per.conflict ? `<div class="note warn pm-per" id="pmx-per" role="alert">בקובץ יש סימונים סותרים של תקופה (${per.conflict.map(monthHe).map(esc).join(', ')}). בחר חודש ושנה לפני השמירה.</div>`
      : `<div class="note warn pm-per" id="pmx-per" role="alert">לא מצאתי בקובץ את חודש ההתחשבנות. בחר חודש ושנה לפני השמירה.</div>`;
    body.innerHTML = `<div class="card pm-file"><div><b>${esc(F.name)}</b></div><div class="small">נקראו <b>${F.rows.length}</b> לקוחות · ריבית <b class="num">${money(F.i)}</b> · קרן <b class="num">${money(F.p)}</b></div>
      ${perHTML}<label class="f">חודש ההתחשבנות (נשמר בהיסטוריה תחת החודש הזה)<input class="in" type="month" id="pmx-m" value="${esc(per.month || '')}"></label>
      <div class="small muted">תאריך העלאה: <span class="num" id="pmx-up">${esc(dmy(todayISO()))}</span> — נשמר בנפרד, לא קובע את החודש.</div></div>
      <div id="pmx-ex"></div><button class="btn xl" type="button" id="pmx-save" disabled>שמור</button>`;
    $('#pmx-m', body).oninput = check;
    $('#pmx-save', body).onclick = go; check();
  };
  $('#pm-sp', s.el).addEventListener('change', () => { if (F) check(); });
  let seq = 0;
  async function check() {
    const my = ++seq, month = $('#pmx-m', body).value, btn = $('#pmx-save', body), exEl = $('#pmx-ex', body); cur = null;
    if (!/^\d{4}-\d{2}$/.test(month)) { btn.disabled = true; btn.textContent = 'בחר חודש ושנה כדי לשמור'; exEl.innerHTML = ''; return; }
    const sp = $('#pm-sp', s.el).value; btn.disabled = false; btn.textContent = `שמור תחת ${monthHe(month)}`; exEl.innerHTML = '';
    if (sp === '+') return;
    try {
      const H = await get('/api/pmonths?p=' + encodeURIComponent(sp)); if (my !== seq) return;
      const it = H.items.find(x => x.month === month); if (!it) return;
      const a = await get('/api/accounts/' + it.id); if (my !== seq) return;
      cur = { id: a.id, version: a._version };
      const d = diffRows(a.rows, F.rows), PL = a._line, c0 = PL ? calcPLine(a, PL.open, PL.inv) : calcMorning(a), c1 = PL ? calcPLine({ ...a, rows: F.rows }, PL.open, PL.inv) : calcMorning({ ...a, rows: F.rows });
      if (PL) { c0.final = c0.close; c1.final = c1.close; } const fL = PL ? 'קרן הקו בסוף החודש' : 'סה״כ סופי';
      const line = (x) => `<li>${esc(x.n)}${x.i ? ` · ריבית ${fmt(x.i)}` : ''}${x.p ? ` · קרן ${fmt(x.p)}` : ''}</li>`;
      exEl.innerHTML = `<div class="note warn pm-exists" id="pmx-exists" role="status"><b>החשבון של ${esc(monthHe(month))} כבר קיים</b> (עודכן לאחרונה ${esc(full(it.updatedAt))}). אישור העדכון יחליף את שורות החשבון בשורות מהקובץ — חשבון אחד לחודש, בלי ספירה כפולה.</div>
        <div class="pm-diff" id="pmx-diff"><div class="small">נוספו <b>${d.add.length}</b> · הוסרו <b>${d.del.length}</b> · השתנו <b>${d.chg.length}</b>${!d.add.length && !d.del.length && !d.chg.length ? ' — השורות זהות לחשבון הקיים' : ''}</div>
        <table class="pm-dt"><tbody><tr><td>ריבית</td><td class="num">${money(c0.interest)}</td><td>←</td><td class="num">${money(c1.interest)}</td></tr><tr><td>קרן</td><td class="num">${money(c0.principal)}</td><td>←</td><td class="num">${money(c1.principal)}</td></tr><tr><td>${fL}</td><td class="num">${money(c0.final)}</td><td>←</td><td class="num">${money(c1.final)}</td></tr></tbody></table>
        ${d.add.length || d.del.length || d.chg.length ? `<details><summary>פירוט השינויים</summary>${d.add.length ? `<b>נוספו</b><ul>${d.add.map(line).join('')}</ul>` : ''}${d.del.length ? `<b>הוסרו</b><ul>${d.del.map(line).join('')}</ul>` : ''}${d.chg.length ? `<b>השתנו</b><ul>${d.chg.map(x => `<li>${esc(x.n)}: ריבית ${fmt(x.a.i)} → ${fmt(x.b.i)} · קרן ${fmt(x.a.p)} → ${fmt(x.b.p)}</li>`).join('')}</ul>` : ''}</details>` : ''}</div>`;
      btn.textContent = `אשר עדכון החשבון של ${monthHe(month)}`;
    } catch { /* בלי קליטה — השרת יחזיר ״כבר קיים״ בשמירה */ }
  }
  async function go() {
    if (busy) return; const month = $('#pmx-m', body).value; if (!/^\d{4}-\d{2}$/.test(month)) return check();
    busy = true; const btn = $('#pmx-save', body); btn.disabled = true; err('');
    try {
      const { pid: P, rp } = await pickedPartner(s.el);
      const r = await save('POST', '/api/pmonths', { pid: P, month, rp, rows: F.rows, file: F.name, detected: F.per.month || null, opId, ...(cur ? { replace: cur.id, baseVersion: cur.version } : {}) }, { queue: false, label: 'העלאת חשבון חודשי' });
      viewState.set('accounts', { kind: 'pmonth', pid: P }); s.close();
      toast(r.updated ? `החשבון של ${monthHe(month)} עודכן מהקובץ` : `נשמר בהיסטוריה תחת ${monthHe(month)}`);
      location.hash = '#/acc/' + r.id;
    } catch (x) {
      busy = false; btn.disabled = false;
      if (x.status === 409) { err(esc(x.exists ? x.message + ' — בדוק את השינויים ואשר את העדכון.' : 'החשבון עודכן בינתיים ממכשיר אחר — בדוק שוב את השינויים.')); return check(); }
      err(esc(x.network ? 'אין קליטה — לחץ שוב, החשבון לא יישמר פעמיים.' : x.message));
    }
  }
}

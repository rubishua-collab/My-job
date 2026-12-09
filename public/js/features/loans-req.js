// בקשות להלוואה — מי ביקש, כמה ומתי. רישום בלבד: לא נכנס להלוואות, לקרן או לגבייה.
// מקור: app.html — לשונית 1492-1530, קוד 7088-7232, עיצוב 555-575. האוסף "loan_requests": name, amount, date, phone, note, created, updated.
import { get, save, uid } from '../api.js';
import { chkLine } from './loan-flow.js';
import { chkOk } from './loans-box.js';
import { renewCalc, loanOwe, loanFromTerms, schedSnap } from '../loan-renew.js';
import { termsFieldsHTML, termsOutHTML, mountTerms, tableHTML } from './loan-terms.js';
import { lnCss } from './loans.js';
import { lnBuildPdf, lnFmt, lnD, lnPayOnlyPages, lnPagesPdf } from './loans-pdf.js';
import { openSheet } from '../ui.js';
import { asgHTML, openAccPicker, openWorkerPicker, openHist, openFix, actToast, dstOf, DST, lraCss } from './loan-assign-ui.js';
import { $, $$, esc, fmt, money, dmy, todayISO, toast } from '../ui.js';
import { App, onLive } from '../app.js';
import { route, more } from '../registry.js';
import { r2, sum, num, normName } from '../calc.js';

const isoLabel = dmy;
const RQ = { list: [], state: 'wait', edit: null, delFor: null, q: '', busy: false, flash: null, flT: null, opBusy: null, targets: null, loans: null };
const loanBy = (id) => (RQ.loans || []).find(l => l.id === id) || null;
// שלושת הסכומים לכרטיס: נרשם, קיזוז, למסירה / קיבל בפועל
const amountsHTML = (r) => { const R = renewCalc(r, loanBy); const p = R.prev || (r.prevLoan ? loanBy(r.prevLoan) : null);
  return '<div class="rq-amts"><span>סכום ההלוואה שנרשם: <b>' + money(R.amount) + '</b></span>' + (R.kind === 'renew' ? '<span>קיזוז חוב קודם: <b>' + money(R.offset) + '</b>' + (p ? ' <span class="small muted">(' + esc(p.name || '') + ' · ' + esc(lnLabel(p)) + ')</span>' : '') + '</span>' : '') +
    (r.given ? '<span class="rq-got">הלקוח קיבל בפועל: <b>' + money(R.hand) + '</b></span>' : '<span class="rq-hand">סכום למסירה ללקוח: <b>' + money(R.hand) + '</b></span>') + (R.err && !r.given ? '<span class="neg small">' + esc(R.err) + '</span>' : '') + '<span class="pill ' + (R.kind === 'renew' ? 'acc' : '') + '">' + (R.kind === 'renew' ? 'חידוש הלוואה' : 'הלוואה חדשה') + '</span></div>'; };
const lnLabel = (L) => (L.date ? (L.date.split('-').reverse().join('.')) + ' · ' : '') + (+L.amount || 0).toLocaleString('he-IL') + ' ₪' + (L.n ? ' · ' + L.n + ' תשלומים' : '');
// שם הלשונית כפי שמופיע בתוכנה (נטען מהשרת — /api/loan-req/targets)
const tabName = (k) => ((RQ.targets || []).find(t => t.kind === k) || {}).name || ({ split: 'פיצול', work: 'איסוף יום', morning: 'חשבון בוקר', collectors: 'חשבון גובים', pmonth: 'חשבון חודשי עם שותף' })[k] || k;
const rqCanWrite = () => !!App.can.finance;
const rqCanDel = () => App.me && App.me.role === 'owner';
const rqCntTxt = n => n === 1 ? 'בקשה אחת' : fmt(n) + ' בקשות';
const rqGet = id => RQ.list.find(x => x.id === id) || null;
const failMsg = (e) => e && e.status === 409 ? 'הבקשה עודכנה ממכשיר אחר. הנתונים רועננו — בדוק ונסה שוב.'
  : e && e.network ? 'אין קליטה. הפעולה תישלח שוב אוטומטית (פס למעלה), ושום דבר לא יירשם פעמיים.' : ((e && e.message) || 'שגיאה');

const CSS = `
.rq-req{color:var(--neg);font-weight:700}
.rq-prev:empty{display:none}
.rq-fld{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--muted);min-width:0}
textarea.in.rq-note-in{min-height:64px}
.rq-list{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.rq-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;align-items:center;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;transition:border-color .2s,box-shadow .2s}
.rq-item.flash{border-color:var(--ok-fg);box-shadow:0 0 0 3px var(--ok-bg)}
.rq-item.editing{border-color:var(--accent);box-shadow:inset -4px 0 0 var(--accent)}
.rq-nm{font-weight:700;font-size:16px;overflow-wrap:anywhere}
.rq-amt{font-weight:700;font-size:17px;white-space:nowrap}
.rq-meta{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:2px 14px;color:var(--muted);font-size:13px}
.rq-meta a{color:var(--accent-ink);font-weight:600}
.rq-note{grid-column:1/-1;font-size:13.5px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--field);border:1px solid var(--line);border-radius:6px;padding:6px 10px}
.rq-act{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.rqpo-pv{display:flex;flex-direction:column;gap:8px;max-height:60vh;overflow:auto;background:#eef1f5;border-radius:8px;padding:8px}.rqpo-pv img{width:100%;height:auto;box-shadow:0 1px 4px rgba(0,0,0,.2);background:#fff}
.rq-amts{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;font-size:14px;background:var(--field);border:1px solid var(--line);border-radius:8px;padding:6px 10px}
.rq-amts .rq-got b{color:var(--ok-fg)}.rq-lk{display:flex;gap:14px;flex-wrap:wrap;font-weight:600}.rq-lk label{display:flex;gap:6px;align-items:center}
.rq-flow{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:center;font-size:13.5px}
.rq-xf{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;background:var(--field);border:1px solid var(--line);border-radius:10px;padding:10px}
.rq-xf label{flex:1 1 160px}
.rq-item .ln-confirm{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:8px;background:var(--err-bg);color:var(--err-fg);border-radius:10px;padding:10px 12px;font-weight:600}
.rq-sum{position:sticky;bottom:calc(var(--tabbar-h) + 8px + env(safe-area-inset-bottom,0px));z-index:3;display:flex;flex-wrap:wrap;align-items:stretch;gap:8px 12px;background:var(--band);color:var(--band-fg);border-radius:10px;padding:12px 16px;box-shadow:0 8px 24px -10px rgba(8,20,41,.6);margin-top:10px}
@media (min-width:980px){.rq-sum{bottom:8px}}
.rq-sum:empty{display:none}
.rq-s{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 8px;font-weight:700;font-size:17px;line-height:1.4}
.rq-s.hit{font-size:15.5px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:6px 10px}
.rq-s .lbl{color:var(--band-muted);font-weight:600;font-size:13px}
.rq-s .money{color:var(--gold)}
@media (max-width:520px){.rq-sum{flex-direction:column}.rq-s{font-size:16px}.rq-act .btn{flex:1 1 0}}
`;
let cssDone = false;
function css() { if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); }

// החדשות למעלה: לפי תאריך הבקשה, ובאותו תאריך לפי זמן הרישום
function rqSorted() { return RQ.list.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.created || '').localeCompare(String(a.created || ''))); }
function rqItemHTML(r, can) {
  const ph = String(r.phone || '').trim(), tel = ph.replace(/[^\d+]/g, '');
  const meta = ['<span>תאריך הבקשה: <span class="num">' + esc(isoLabel(r.date)) + '</span></span>'];
  if (ph) meta.push('<span>טלפון: ' + (tel ? '<a class="num" href="tel:' + esc(tel) + '">' + esc(ph) + '</a>' : '<span class="num">' + esc(ph) + '</span>') + '</span>');
  let act = '';
  if (can) {
    act = RQ.delFor === r.id
      ? '<div class="ln-confirm"><span>למחוק את הבקשה של ' + esc(r.name) + ' על ' + money(num(r.amount)) + '?</span><button class="btn danger sm" type="button" data-rq-yes="' + esc(r.id) + '"' + (RQ.busy ? ' disabled' : '') + '>' + (RQ.busy ? 'מוחק…' : 'כן, מחק') + '</button><button class="btn plain sm" type="button" data-rq-no="1"' + (RQ.busy ? ' disabled' : '') + '>ביטול</button></div>'
      : ('<div class="rq-act">' + '<button class="btn sm' + (r.xfer ? ' ghost' : '') + '" type="button" data-rq-xfer="' + esc(r.id) + '"' + (RQ.opBusy === r.id ? ' disabled' : '') + '>' + (r.xfer ? 'שנה לשונית' : 'העבר ללשונית') + '</button>' + (dstOf(r) !== 'done' ? '<button class="btn sm' + (r.asg ? ' ghost' : '') + '" type="button" data-rq-asg="' + esc(r.id) + '"' + (RQ.opBusy === r.id ? ' disabled' : '') + '>העבר לעובד/גובה</button>' : '') + (r.sched ? '<button class="btn sm" type="button" data-rq-pdf="' + esc(r.id) + '">שלח ללקוח PDF</button><button class="btn sm ghost" type="button" data-rq-pay="' + esc(r.id) + '">שליחת לוח תשלומים ללקוח</button>' : '') + '<button class="btn ghost sm" type="button" data-rq-edit="' + esc(r.id) + '">עריכה</button>' + (rqCanDel() ? '<button class="btn danger sm" type="button" data-rq-del="' + esc(r.id) + '">מחיקה</button>' : '') + '</div>');
  }
  const flow = asgHTML(r, { tabName, can, mgr: can });
  return '<div class="rq-item' + (RQ.flash === r.id ? ' flash' : '') + (RQ.edit === r.id && !$('#rq-form').hidden ? ' editing' : '') + '" data-rq-id="' + esc(r.id) + '"><span class="rq-nm">' + esc(r.name) + '</span><span class="rq-amt">' + money(num(r.amount)) + '</span>' +
    '<div class="rq-meta">' + meta.join('') + '</div>' + (String(r.note || '').trim() ? '<div class="rq-note">' + esc(r.note) + '</div>' : '') + amountsHTML(r) + schedHTML(r) + (chkLine(r) ? '<div class="rq-flow rq-chk">' + chkLine(r) + '</div>' : '') + flow + act + '</div>';
}
// ״שנה לשונית״ / ״העבר לעובד/גובה״ — חלונות הבחירה (loan-assign-ui.js). אחרי שמירה במסד: עדכון הכרטיס במקום (בלי קפיצה), הודעה עם ״עבור לחשבון״ ו״בטל״
function rqDone(id, msg, acts) {
  RQ.opBusy = null; RQ.flash = id; rqRender();
  if (acts) actToast(msg, acts); else toast(msg);
  clearTimeout(RQ.flT); RQ.flT = setTimeout(() => { RQ.flash = null; rqRender(); }, 2600);
}
const rqAccOf = (r) => r && r.xfer ? (r.xfer.accId || r.xfer.splitId) : '';
function rqPickAcc(id) {
  const r = rqGet(id); if (!r) return;
  openAccPicker(r, { tabName, onDone: (out, label) => {
    r.xfer = out.xfer; if ('asg' in out) r.asg = out.asg; if (out.version) r._version = out.version;
    const where = tabName(out.xfer.kind) + ' · ' + isoLabel(out.xfer.date);
    if (out.already) return rqDone(id, 'הבקשה כבר נמצאת ב' + where);
    rqDone(id, 'הבקשה של ' + r.name + ' הועברה ל' + where + (label && /חדש/.test(label) ? ' (חשבון חדש)' : ''), [{ label: 'עבור לחשבון', href: '#/acc/' + rqAccOf(r) }, { label: 'בטל העברה אחרונה', fn: () => rqUnxfer(id, 'undo', out.xfer.at) }]);
  } });
}
function rqPickWorker(id) {
  const r = rqGet(id); if (!r) return;
  openWorkerPicker(r, { tabName, onDone: (out, prev) => {
    r.xfer = out.xfer; r.asg = out.asg; delete r.dst; if (out.version) r._version = out.version;
    if (out.already) return rqDone(id, 'הבקשה כבר אצל ' + out.asg.c + ' ב-' + isoLabel(out.xfer.date));
    const moved = !prev.xfer || prev.xfer.at !== out.xfer.at;
    rqDone(id, 'הבקשה של ' + r.name + ' הועברה ל' + out.asg.c + ' · ' + tabName(out.xfer.kind) + ' ' + isoLabel(out.xfer.date) + (out.warn ? ' — ' + out.warn : ''), [{ label: 'עבור לחשבון', href: '#/acc/' + rqAccOf(r) }, { label: 'בטל', fn: () => rqUndoAssign(id, prev, moved ? out.xfer.at : null) }]);
  } });
}
async function rqOp(id, url, body, label) {
  if (RQ.opBusy) return null; RQ.opBusy = id; rqRender();
  try { return await save('POST', url, { id, ...body, opId: uid() }, { label, queue: false }); }
  catch (e) { RQ.opBusy = null; rqRender(); toast(label + ' לא נשמר: ' + failMsg(e).replace(/ הפעולה תישלח.*$/, '')); return null; }
}
async function rqUnxfer(id, mode, at) {
  const r = rqGet(id); if (!r) return;
  if (mode === 'cancel' && !confirm('לבטל את ההעברה של ' + r.name + '? הבקשה תחזור להיות ״לא הועברה״ (גם השיוך לעובד יבוטל). שום דבר כספי לא משתנה.')) return;
  const out = await rqOp(id, '/api/loan-req/unxfer', { mode, at }, mode === 'undo' ? 'ביטול העברה' : 'ביטול העברה');
  if (!out) return;
  r.xfer = out.xfer || undefined; r.asg = out.asg || undefined; if (!out.xfer) delete r.xfer; if (!out.asg) delete r.asg;
  rqDone(id, out.already ? 'אין העברה לבטל' : out.xfer ? 'ההעברה בוטלה — הבקשה חזרה ל' + tabName(out.xfer.kind) + ' ' + isoLabel(out.xfer.date) : 'ההעברה בוטלה — הבקשה לא מועברת');
}
async function rqUnassign(id) {
  const r = rqGet(id); if (!r || !r.asg) return;
  if (!confirm('לבטל את השיוך של ' + r.name + ' ל' + r.asg.c + '? הבקשה נשארת בחשבון, ״ממתינה למסירה״.')) return;
  const out = await rqOp(id, '/api/loan-req/unassign', {}, 'ביטול שיוך'); if (!out) return;
  delete r.asg; rqDone(id, 'השיוך לעובד בוטל');
}
async function rqUndoAssign(id, prev, xferAt) {
  const r = rqGet(id); if (!r) return;
  if (xferAt) { const o = await rqOp(id, '/api/loan-req/unxfer', { mode: 'undo', at: xferAt }, 'ביטול'); if (!o) return; r.xfer = o.xfer || undefined; if (!o.xfer) delete r.xfer; r.asg = o.asg || undefined; RQ.opBusy = null; }
  const out = prev.asg ? await rqOp(id, '/api/loan-req/assign', { c: prev.asg.c, date: (r.xfer && r.xfer.date) || prev.asg.date }, 'ביטול') : await rqOp(id, '/api/loan-req/unassign', {}, 'ביטול');
  if (!out) return;
  if (prev.asg) { r.asg = out.asg; r.xfer = out.xfer; } else delete r.asg;
  rqDone(id, 'בוטל — ' + (prev.asg ? 'הבקשה חזרה ל' + prev.asg.c : 'הבקשה לא משויכת לעובד'));
}
async function rqStatus(id, st) {
  const r = rqGet(id); if (!r) return;
  const note = st === 'wait' ? '' : prompt((st === 'cancel' ? 'סימון ״בוטלה״' : 'סימון ״הוחזרה למנהל״') + ' — הערה (לא חובה):', '');
  if (note === null) return;
  const out = await rqOp(id, '/api/loan-req/status', { st, note }, 'שינוי סטטוס'); if (!out) return;
  if (st === 'wait') delete r.dst; else r.dst = st;
  rqDone(id, 'הסטטוס עודכן: ' + DST[out.dst]);
}
// חידוש: רשימת ההלוואות הפתוחות (קודם של אותו לקוח לפי השם), ושלושת הסכומים בזמן ההקלדה
async function rqLoadLoans(force) { if (RQ.loans && !force) return RQ.loans; try { RQ.loans = await get('/api/docs/loans'); } catch { RQ.loans = RQ.loans || []; } return RQ.loans; }
function rqLoanForm() {
  const lk = ($('input[name="rq-f-lk"]:checked') || {}).value || 'new', w = $('#rq-f-prevw'), sel = $('#rq-f-prev'), calc = $('#rq-f-calc'); if (!w) return;
  w.hidden = lk !== 'renew';
  if (lk === 'renew') {
    if (!RQ.loans) { sel.innerHTML = '<option value="">טוען הלוואות…</option>'; rqLoadLoans().then(rqLoanForm); }
    else {
      const nm = normName($('#rq-f-name').value), open = RQ.loans.filter(L => !L.offsetBy && loanOwe(L).owe > 0);
      const mine = open.filter(L => nm && normName(L.name) === nm), others = open.filter(L => !mine.includes(L)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
      const opt = (L) => '<option value="' + esc(L.id) + '"' + (RQ.fPrev === L.id ? ' selected' : '') + '>' + esc(L.name) + ' · ' + esc(lnLabel(L)) + ' · יתרה ' + loanOwe(L).owe.toLocaleString('he-IL') + ' ₪</option>';
      const cur = RQ.fPrev && !open.some(L => L.id === RQ.fPrev) && loanBy(RQ.fPrev) ? opt(loanBy(RQ.fPrev)) : '';
      sel.innerHTML = '<option value="">בחר הלוואה…</option>' + cur + (mine.length ? '<optgroup label="של הלקוח">' + mine.map(opt).join('') + '</optgroup>' : '') + (others.length ? '<optgroup label="הלוואות פתוחות אחרות">' + others.map(opt).join('') + '</optgroup>' : '');
      if (!RQ.fPrev && mine.length === 1) { RQ.fPrev = mine[0].id; sel.value = RQ.fPrev; }
    }
  }
  const amount = r2(num($('#rq-f-amount').value)), r = { amount, lk, prevLoan: lk === 'renew' ? (sel.value || RQ.fPrev) : '' };
  if (!(amount > 0)) { calc.innerHTML = '<span class="small muted">הזן סכום כדי לראות את הסכום למסירה</span>'; return; }
  calc.innerHTML = amountsHTML(Object.assign({ id: RQ.edit }, r));
}
// הלוח ששמרת בבקשה (צילום מלא — תאריכים וסכומים בדיוק כמו בשמירה)
function schedHTML(r) {
  if (!r.sched || !r.terms) return '';
  const S = r.sched, unit = r.terms.type === 'week' ? 'שבועי' : 'חודשי';
  return '<details class="rq-sch" data-rq-sch="' + esc(r.id) + '"><summary>' + (r.given ? 'לוח התשלומים' : 'הצעת לוח תשלומים') + ': ' + S.n + ' תשלומים · ' + unit + ' ' + esc(lnFmt(S.pay)) + ' · סה״כ להחזר ' + esc(lnFmt(S.totalPay)) + ' · ראשון ' + esc(lnD(S.rows[0].date)) + '</summary>' +
    '<div class="small muted" style="margin:4px 0">ריבית ' + (r.terms.auto ? 'מחושבת ' + esc(String(Math.round(+r.terms.rate * 1000) / 1000)) : esc(r.terms.rate)) + '% ל' + (r.terms.type === 'week' ? 'שבוע' : 'חודש') + ' · סה״כ ריבית ' + esc(lnFmt(S.totalInt)) + '</div><div class="tbl-wrap ln-sched">' + tableHTML({ amount: r.given && r.given.loanA != null ? r.given.loanA : r.amount }, S) + '</div></details>';
}
// ״שלח ללקוח PDF״: מהלוח השמור — צפייה, הורדה ושיתוף הקובץ עצמו (וואטסאפ בטלפון)
async function rqPdf(id) {
  const r = rqGet(id); if (!r || !r.terms) return;
  const R = renewCalc(r, loanBy), amount = R.amount;
  const L = loanFromTerms(r.terms, { amount, name: r.name, phone: r.phone, date: r.terms.date });
  const title = r.given ? 'לוח סילוקין' : 'הצעת הלוואה ולוח תשלומים';
  const extra = (R.kind === 'renew' ? [['קיזוז חוב קודם', R.offset]] : []).concat([[r.given ? 'הלקוח קיבל בפועל' : 'סכום למסירה ללקוח', R.hand]]);
  const fname = (r.given ? 'לוח-סילוקין-' : 'הצעת-הלוואה-') + String(r.name || '').replace(/[\\/:*?"<>|\s]+/g, '-') + '.pdf';
  const s = openSheet('<div class="hd"><h2>' + esc(title) + ' · ' + esc(r.name) + '</h2><button class="x" data-close>×</button></div><div id="rqp-st" class="small muted">מכין את ה-PDF…</div><div id="rqp-b" class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px"></div>');
  let blob; try { blob = await lnBuildPdf(L, { title, extra }); } catch (e) { s.el.querySelector('#rqp-st').innerHTML = '<span class="neg">לא הצלחתי ליצור PDF: ' + esc(e.message || '') + '</span>'; return; }
  window.__rqPdf = blob; // לבדיקות
  const url = URL.createObjectURL(blob), file = new File([blob], fname, { type: 'application/pdf' });
  const text = title + ' — ' + r.name + ': ' + (r.sched ? r.sched.n + ' תשלומים של ' + lnFmt(r.sched.pay) : '');
  s.el.querySelector('#rqp-st').textContent = 'הקובץ מוכן: ' + fname + ' (' + Math.round(blob.size / 1024) + ' KB)';
  s.el.querySelector('#rqp-b').innerHTML = '<a class="btn ghost" id="rqp-view" href="' + url + '" target="_blank" rel="noopener">צפייה</a><a class="btn ghost" id="rqp-dl" href="' + url + '" download="' + esc(fname) + '">הורדה</a><button class="btn wa" type="button" id="rqp-share">שיתוף בוואטסאפ</button>';
  s.el.querySelector('#rqp-share').onclick = async () => {
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    s.el.querySelector('#rqp-dl').click(); const ph = String(r.phone || '').replace(/\D/g, '').replace(/^0/, '972');
    window.open('https://wa.me/' + (ph.length >= 11 ? ph : '') + '?text=' + encodeURIComponent(text + ' (הקובץ ירד — צרף אותו בשיחה)'), '_blank', 'noopener');
  };
}
// ״שליחת לוח תשלומים ללקוח״: PDF מסונן מהלוח השמור — מספר, תאריך וסכום לכל תשלום, וסה״כ לתשלום. בלי ריבית, קרן ויתרות.
// תצוגה מקדימה = תמונות העמודים שבתוך הקובץ עצמו; ״שלח PDF ללקוח״ שולח את אותו קובץ (לא מפיק מחדש), לבקשה הזו בלבד.
async function rqPayPdf(id) {
  const r = rqGet(id); if (!r || !r.sched || !Array.isArray(r.sched.rows)) return;
  const fname = 'לוח-תשלומים-' + String(r.name || '').replace(/[\\/:*?"<>|\s]+/g, '-') + '.pdf';
  const ph = String(r.phone || '').trim();
  const s = openSheet('<div class="hd"><h2>שליחת לוח תשלומים ללקוח</h2><button class="x" data-close>×</button></div>' +
    '<div class="rqpo-to"><span class="small muted">נמען:</span> <b>' + esc(r.name) + '</b>' + (ph ? ' · <span class="num">' + esc(ph) + '</span>' : ' · <span class="neg small">אין טלפון בבקשה</span>') + '</div>' +
    '<div id="rqpo-st" class="small muted" style="margin:6px 0">מכין תצוגה מקדימה…</div><div id="rqpo-pv" class="rqpo-pv"></div>' +
    '<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px"><button class="btn wa xl" type="button" id="rqpo-send" disabled>שלח PDF ללקוח</button><a class="btn ghost" id="rqpo-dl" hidden>הורדה</a></div>');
  const el = s.el;
  let out; try { const P = lnPayOnlyPages({ name: r.name, rows: r.sched.rows }); out = await lnPagesPdf(P.pages); out.total = P.total; }
  catch (e) { el.querySelector('#rqpo-st').innerHTML = '<span class="neg">לא הצלחתי ליצור PDF: ' + esc(e.message || '') + '</span>'; return; }
  const file = new File([out.blob], fname, { type: 'application/pdf' }), url = URL.createObjectURL(out.blob);
  window.__rqPayPdf = { blob: out.blob, imgs: out.imgs, name: fname }; // לבדיקות: הקובץ ותמונות התצוגה המקדימה
  el.querySelector('#rqpo-st').textContent = 'תצוגה מקדימה של הקובץ שיישלח: ' + fname + ' · ' + r.sched.rows.length + ' תשלומים';
  el.querySelector('#rqpo-pv').innerHTML = out.imgs.map((u, i) => '<img src="' + u + '" alt="עמוד ' + (i + 1) + ' של לוח התשלומים">').join('');
  const dl = el.querySelector('#rqpo-dl'); dl.href = url; dl.download = fname; dl.hidden = false;
  const send = el.querySelector('#rqpo-send'); send.disabled = false;
  const text = 'לוח תשלומים — ' + r.name;
  send.onclick = async () => {
    try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); toast('נפתח חלון השיתוף עם לוח התשלומים'); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    dl.click(); const d = ph.replace(/\D/g, '').replace(/^0/, '972');
    window.open('https://wa.me/' + (d.length >= 11 ? d : '') + '?text=' + encodeURIComponent(text + ' (הקובץ ירד — צרף אותו בשיחה)'), '_blank', 'noopener');
  };
}
// שורת הסיכום: תמיד הסכום של כל הבקשות, ובזמן חיפוש גם הסכום של הבקשות שתואמות
function rqRenderSum(all, hits, q) {
  const el = $('#rq-sum'); if (!el) return;
  if (RQ.state === 'wait' && !all.length) { el.innerHTML = ''; return; }
  const tot = sum(all.map(r => num(r.amount))), ht = sum(hits.map(r => num(r.amount)));
  const allTxt = '<span>' + rqCntTxt(all.length) + ' | סה״כ מבוקש ' + money(tot) + '</span>';
  if (!q) { el.innerHTML = '<div class="rq-s all">' + allTxt + '</div>'; return; }
  el.innerHTML = '<div class="rq-s all"><span class="lbl">כל הבקשות:</span>' + allTxt + '</div>' +
    '<div class="rq-s hit"><span class="lbl">תואמות לחיפוש ״' + esc(q) + '״:</span><span>' + rqCntTxt(hits.length) + ' | סה״כ מבוקש ' + money(ht) + '</span></div>';
}
function rqRender() {
  const list = $('#rq-list'); if (!list) return;
  const all = RQ.list;
  $('#rq-n').textContent = all.length ? rqCntTxt(all.length) : '';
  const can = rqCanWrite(), nb = $('#rq-new');
  if (nb) { nb.disabled = !can; nb.title = can ? '' : 'אין לך הרשאה להוסיף בקשות'; }
  if (!can && !$('#rq-form').hidden) { $('#rq-form').hidden = true; RQ.edit = null; }
  const stEl = $('#rq-state');
  const stMsg = RQ.state === 'err' ? 'לא הצלחתי לטעון את הבקשות. רענן את הדף.' : (!can ? 'צפייה בלבד: אין לך הרשאה להוסיף, לערוך ולמחוק בקשות.' : '');
  stEl.hidden = !stMsg; stEl.className = 'note ' + (RQ.state === 'err' ? 'err' : 'info'); stEl.textContent = stMsg;
  const q = RQ.q.trim(), nq = normName(q), sorted = rqSorted(), hits = nq ? sorted.filter(r => normName(r.name).indexOf(nq) >= 0) : sorted;
  $('#rq-qclr').hidden = !RQ.q;
  if (RQ.state === 'wait' && !all.length) list.innerHTML = '<div class="empty small">טוען בקשות…</div>';
  else if (!all.length) list.innerHTML = '<div class="empty"><b>אין עדיין בקשות</b><br>' + (can ? 'לחץ על ״+ הוספת בקשה״ כדי לרשום את הראשונה.' : '') + '</div>';
  else if (!hits.length) list.innerHTML = '<div class="empty"><b>לא נמצאו בקשות עבור השם שהוזן</b><br>נקה את החיפוש כדי לראות את כל הבקשות.</div>';
  else list.innerHTML = hits.map(r => rqItemHTML(r, can)).join('');
  rqRenderSum(all, hits, q);
}
function rqFormMsg(t) { const m = $('#rq-form-msg'); if (!m) return; m.hidden = !t; m.textContent = t || ''; }
function rqAmtPrev() {
  const el = $('#rq-amt-prev'); if (!el) return;
  const v = $('#rq-f-amount').value.trim(), a = r2(num(v));
  el.innerHTML = !v ? '' : (a > 0 ? 'יירשם: ' + money(a) : '<span style="color:var(--neg)">הסכום לא מובן. כתוב מספר, למשל 10,000</span>');
}
function rqFormTitles() { const ed = !!RQ.edit; $('#rq-form-h').textContent = ed ? 'עריכת בקשה' : 'בקשה חדשה'; const b = $('#rq-save'); if (!RQ.busy) b.textContent = ed ? 'שמור שינויים' : 'שמור בקשה'; }
function rqFillForm(r) {
  RQ.edit = r ? r.id : null;
  $('#rq-f-name').value = r ? String(r.name || '') : '';
  $('#rq-f-amount').value = r ? fmt(num(r.amount)) : '';
  $('#rq-f-date').value = r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')) ? r.date : todayISO();
  $('#rq-f-phone').value = r ? String(r.phone || '') : '';
  $('#rq-f-note').value = r ? String(r.note || '') : '';
  $('#rq-f-chk').value = r && chkOk(r.chk) ? String(+r.chk) : '';
  $$('input[name="rq-f-lk"]').forEach(i => { i.checked = i.value === ((r && r.lk) || 'new'); i.disabled = !!(r && r.given); });
  RQ.fPrev = (r && r.prevLoan) || ''; rqLoanForm();
  if (RQ.LT) { RQ.LT.set((r && r.terms) || {}); $$('#rq-terms input, #rq-terms button').forEach(x => { x.disabled = !!(r && r.given); }); }
  rqFormTitles(); rqFormMsg(''); rqAmtPrev();
}
function rqOpenForm(r) {
  if (!rqCanWrite()) return;
  rqFillForm(r); $('#rq-form').hidden = false; rqRender();
  setTimeout(() => { const f = $('#rq-form'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); const n = $('#rq-f-name'); if (n) { try { n.focus({ preventScroll: true }); } catch (e) { n.focus(); } } }, 60);
}
function rqCloseForm() { if (RQ.busy) return; $('#rq-form').hidden = true; RQ.edit = null; rqFormMsg(''); rqRender(); }
async function rqReload() { if (!RQ.targets) get('/api/loan-req/targets').then(t => { RQ.targets = t; rqRender(); }).catch(() => {}); try { [RQ.list] = await Promise.all([get('/api/docs/loan_requests'), rqLoadLoans(true)]); RQ.state = 'on'; } catch (e) { RQ.state = 'err'; if (e.status === 401) throw e; } }
async function rqSave() {
  if (RQ.busy) return;
  if (!rqCanWrite()) return rqFormMsg('אין לך הרשאה לשמור בקשות.');
  const name = $('#rq-f-name').value.replace(/\s+/g, ' ').trim(), amtRaw = $('#rq-f-amount').value.trim(), amount = r2(num(amtRaw));
  const bad = []; if (!name) bad.push('שם המבקש'); if (!(amount > 0)) bad.push('הסכום המבוקש (מספר גדול מ-0)');
  if (bad.length) { rqFormMsg('חובה למלא: ' + bad.join(' ו') + '.'); (!name ? $('#rq-f-name') : $('#rq-f-amount')).focus(); return; }
  const chkRaw = $('#rq-f-chk').value.trim();
  if (chkRaw && !chkOk(chkRaw)) { rqFormMsg('מספר השיקים צריך להיות מספר שלם, 1 ומעלה (או להשאיר ריק ולהשלים בהמשך).'); $('#rq-f-chk').focus(); return; }
  const dRaw = $('#rq-f-date').value, date = /^\d{4}-\d{2}-\d{2}$/.test(dRaw) ? dRaw : todayISO();
  const old = RQ.edit ? rqGet(RQ.edit) : null;
  if (RQ.edit && !old) return rqFormMsg('הבקשה הזו כבר לא קיימת (אולי נמחקה). סגור את הטופס והוסף בקשה חדשה.');
  const now = new Date().toISOString(), id = old ? old.id : 'Q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const doc = { name, amount, date, phone: $('#rq-f-phone').value.trim(), note: $('#rq-f-note').value.trim(), created: old && old.created ? old.created : now, updated: now };
  doc.chk = chkRaw ? +chkRaw : '';
  if (old && old.given) { if (old.terms) doc.terms = old.terms; if (old.sched) doc.sched = old.sched; } // אחרי המסירה הלוח נעול — ההלוואה כבר נפתחה לפיו
  else {
    const t = RQ.LT.get(), any = t.auto ? String(t.payAmt).trim() || t.nIn : String(t.rate).trim() || String(t.mode === 'pay' ? t.payAmt : t.n).trim();
    if (any) {
      const L = loanFromTerms(t, { amount, name, date }), sn = !isNaN(L.rate) ? schedSnap(L) : null;
      // החזר קבוע בלי מספר תשלומים — שומרים כטיוטה (בלי לוח), ומשלימים בהמשך
      if (!sn && t.auto && !(L.n >= 1)) doc.terms = { ...t, date };
      else if (!sn && t.auto) { rqFormMsg(L.payAmt > 0 ? 'סך התשלומים נמוך מסכום ההלוואה. הגדל את ההחזר או את מספר התשלומים.' : 'מלא את ההחזר הקבוע, או נקה את תנאי ההלוואה כדי לשמור בלי לוח.'); return; }
      else if (!sn) { rqFormMsg('תנאי ההלוואה לא שלמים: ' + (t.mode === 'pay' ? 'ריבית והחזר קבוע (ההחזר גבוה מהריבית הראשונה).' : 'ריבית ומספר תשלומים.') + ' מלא אותם, או נקה אותם כדי לשמור בלי לוח.'); return; }
      else { doc.terms = { ...t, date }; doc.sched = sn; }
    }
  }
  const lk = ($('input[name="rq-f-lk"]:checked') || {}).value || 'new';
  if (old && old.given) { doc.lk = old.lk || 'new'; if (old.prevLoan) doc.prevLoan = old.prevLoan; } // אחרי המסירה סוג ההלוואה והקיזוז נעולים
  else { doc.lk = lk; if (lk === 'renew') { const pv = $('#rq-f-prev').value; if (!pv) { rqFormMsg('בחידוש הלוואה — בחר את ההלוואה הקודמת של הלקוח.'); $('#rq-f-prev').focus(); RQ.busy = false; $('#rq-save').disabled = false; rqFormTitles(); return; } doc.prevLoan = pv; } }
  if (old && old.xfer) doc.xfer = old.xfer; if (old && old.given) doc.given = old.given; // עריכה לא מבטלת העברה לפיצול או אישור מסירה
  const sb = $('#rq-save'); RQ.busy = true; sb.disabled = true; sb.textContent = 'שומר…';
  let out;
  try {
    out = old ? await save('PUT', '/api/docs/loan_requests/' + encodeURIComponent(id), { data: doc, baseVersion: old._version, action: 'עריכת בקשה', note: name }, { label: 'עריכת בקשה', queue: false })
      : await save('POST', '/api/docs/loan_requests', { id, data: doc }, { label: 'בקשה חדשה', queue: false });
  } catch (e) {
    RQ.busy = false; sb.disabled = false; rqFormTitles();
    if (e.status === 409) { await rqReload(); rqRender(); }
    return rqFormMsg('השמירה נכשלה: ' + failMsg(e) + ' נסה שוב.');
  }
  RQ.busy = false; sb.disabled = false;
  const rec = Object.assign({ id, _version: out && out.version }, doc), i = RQ.list.findIndex(x => x.id === id); if (i >= 0) RQ.list[i] = rec; else RQ.list.push(rec);
  $('#rq-form').hidden = true; RQ.edit = null; rqFormTitles(); RQ.flash = id;
  rqRender(); toast(old ? 'השינויים בבקשה נשמרו' : 'הבקשה נשמרה');
  setTimeout(() => { const el = $$('[data-rq-id]').find(x => x.getAttribute('data-rq-id') === id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
  clearTimeout(RQ.flT); RQ.flT = setTimeout(() => { RQ.flash = null; rqRender(); }, 2600);
}
async function rqDelete(id) {
  const r = rqGet(id); if (!r || RQ.busy) return;
  if (!rqCanDel()) return toast('רק בעל התוכנה יכול למחוק בקשות');
  RQ.busy = true; rqRender();
  try { await save('DELETE', '/api/docs/loan_requests/' + encodeURIComponent(id), {}, { label: 'מחיקת בקשה', queue: false }); }
  catch (e) { RQ.busy = false; rqRender(); return toast('המחיקה נכשלה: ' + failMsg(e)); }
  RQ.busy = false; RQ.delFor = null; RQ.list = RQ.list.filter(x => x.id !== id);
  if (RQ.edit === id) { RQ.edit = null; $('#rq-form').hidden = true; rqFormTitles(); }
  rqRender(); toast('הבקשה של ' + r.name + ' נמחקה');
}

async function renderRequestsPage(view) {
  css(); lnCss();
  RQ.state = 'wait'; RQ.edit = null; RQ.delFor = null; RQ.busy = false;
  view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">רישום בלבד — לא נכנס להלוואות, לקרן ולגבייה</div><h1>בקשות להלוואה</h1></div>
    <button class="btn" id="rq-new" type="button">+ הוספת בקשה</button></div>
  <p class="small muted" style="margin:0 0 10px">מי ביקש הלוואה, כמה ומתי. בקשה היא רישום בלבד: היא לא נכנסת להלוואות, לקרן ולגבייה עד שפותחים הלוואה בפועל.</p>
  <div class="card" id="rq-form" hidden>
    <h2 id="rq-form-h">בקשה חדשה</h2>
    <div class="grid">
      <label class="rq-fld" for="rq-f-name"><span>שם המבקש <span class="rq-req" aria-hidden="true">*</span></span><input class="in" id="rq-f-name" type="text" autocomplete="off" aria-required="true" placeholder="לדוגמה: משה כהן"></label>
      <label class="rq-fld" for="rq-f-amount"><span>הסכום המבוקש (₪) <span class="rq-req" aria-hidden="true">*</span></span><input class="in n" id="rq-f-amount" type="text" inputmode="decimal" autocomplete="off" aria-required="true" placeholder="10,000"><span class="small muted rq-prev" id="rq-amt-prev" aria-live="polite"></span></label>
      <label class="rq-fld" for="rq-f-date">תאריך הבקשה<input class="in" id="rq-f-date" type="date"></label>
      <label class="rq-fld" for="rq-f-phone">טלפון<input class="in n" id="rq-f-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="050-0000000"></label>
    </div>
    <label class="rq-fld" for="rq-f-note" style="margin-top:10px">הערה<textarea class="in rq-note-in" id="rq-f-note" rows="2"></textarea></label>
    <div class="rq-fld" style="margin-top:10px"><span>סוג ההלוואה</span><div class="rq-lk" role="radiogroup"><label><input type="radio" name="rq-f-lk" value="new" checked> הלוואה חדשה</label><label><input type="radio" name="rq-f-lk" value="renew"> חידוש הלוואה</label></div></div>
    <label class="rq-fld" id="rq-f-prevw" hidden style="margin-top:6px">ההלוואה הקודמת של הלקוח<select class="in" id="rq-f-prev"><option value="">בחר הלוואה…</option></select></label>
    <div class="rq-amts" id="rq-f-calc" style="margin-top:6px"></div>
    <div class="rq-terms" id="rq-terms"><h3 style="margin:12px 0 4px">תנאי ההלוואה ולוח הסילוקין</h3>
      <p class="small muted" style="margin:0 0 6px">שם הלקוח וסכום ההלוואה נלקחים מהבקשה. בחידוש הלוח מחושב על סכום ההלוואה החדשה. בשלב הבקשה הלוח הוא הצעה בלבד — ההלוואה נפתחת לפיו רק באישור המסירה.</p>
      <div class="grid">${termsFieldsHTML('rq-t')}</div>${termsOutHTML('rq-t')}</div>
    <label class="rq-fld" for="rq-f-chk" style="margin-top:10px">לכמה שיקים חולקה ההלוואה?<input class="in n" id="rq-f-chk" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="למשל 10"><span class="small muted">אפשר לשמור בלי מספר ולהשלים בהמשך. חובה לפני אישור מסירה.</span></label>
    <p class="small muted"><span class="rq-req">*</span> שדה חובה. התאריך מתמלא בתאריך של היום, ואפשר לשנות אותו.</p>
    <div class="row"><button class="btn" id="rq-save" type="button">שמור בקשה</button><button class="btn plain" id="rq-cancel" type="button">ביטול</button></div>
    <div class="note err" id="rq-form-msg" role="alert" hidden></div>
  </div>
  <div class="card"><div class="row sp"><h2>הבקשות</h2><span class="small muted" id="rq-n"></span></div>
    <div class="row" role="search" style="flex-wrap:nowrap"><input class="in" id="rq-q" type="search" placeholder="חיפוש לפי שם המבקש…" aria-label="חיפוש בקשה לפי שם המבקש" aria-controls="rq-list" autocomplete="off" spellcheck="false" enterkeyhint="search" value="${esc(RQ.q)}">
      <button class="btn plain" type="button" id="rq-qclr" aria-label="ניקוי החיפוש" title="ניקוי החיפוש" hidden>×</button></div>
    <div id="rq-state" class="note info" hidden></div>
    <div class="rq-list" id="rq-list"><div class="empty small">טוען בקשות…</div></div>
    <div class="rq-sum" id="rq-sum" role="status" aria-live="polite"></div></div>`;
  $('#rq-new').onclick = () => { RQ.delFor = null; rqOpenForm(null); };
  $('#rq-cancel').onclick = rqCloseForm;
  $('#rq-save').onclick = rqSave;
  $('#rq-form').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') { e.preventDefault(); rqSave(); } });
  $('#rq-f-amount').addEventListener('input', () => { rqAmtPrev(); rqFormMsg(''); });
  $('#rq-f-amount').addEventListener('blur', e => { const v = e.target.value.trim(), a = r2(num(v)); if (v && a > 0) { const f = fmt(a); if (f !== v) e.target.value = f; } });
  $('#rq-f-name').addEventListener('input', () => { rqFormMsg(''); rqLoanForm(); });
  $('#rq-f-amount').addEventListener('input', () => { rqLoanForm(); RQ.LT.render(); });
  RQ.LT = mountTerms(view, 'rq-t', { base: () => ({ amount: r2(num($('#rq-f-amount').value)), name: $('#rq-f-name').value.trim(), phone: $('#rq-f-phone').value.trim(), date: $('#rq-f-date').value || todayISO() }), autoPay: true, nDefault: () => { const v = $('#rq-f-chk').value.trim(); return chkOk(v) ? v : ''; } });
  $('#rq-f-chk').addEventListener('input', () => RQ.LT.render());
  ['#rq-f-name', '#rq-f-date'].forEach(k => $(k).addEventListener('input', () => RQ.LT.render()));
  $$('input[name="rq-f-lk"]').forEach(i => i.addEventListener('change', () => rqLoanForm()));
  $('#rq-f-prev').addEventListener('change', () => { RQ.fPrev = $('#rq-f-prev').value; rqLoanForm(); });
  const qi = $('#rq-q');
  qi.addEventListener('input', () => { RQ.q = qi.value; RQ.delFor = null; rqRender(); });
  $('#rq-qclr').onclick = () => { qi.value = ''; RQ.q = ''; rqRender(); qi.focus(); };
  $('#rq-list').addEventListener('click', e => {
    const ed = e.target.closest('[data-rq-edit]'); if (ed) { const r = rqGet(ed.getAttribute('data-rq-edit')); if (r) { RQ.delFor = null; rqOpenForm(r); } return; }
    const py = e.target.closest('[data-rq-pay]'); if (py) { rqPayPdf(py.getAttribute('data-rq-pay')); return; }
    const pf = e.target.closest('[data-rq-pdf]'); if (pf) { rqPdf(pf.getAttribute('data-rq-pdf')); return; }
    const xf = e.target.closest('[data-rq-xfer]'); if (xf) { RQ.delFor = null; rqPickAcc(xf.getAttribute('data-rq-xfer')); return; }
    const ag = e.target.closest('[data-rq-asg]'); if (ag) { RQ.delFor = null; rqPickWorker(ag.getAttribute('data-rq-asg')); return; }
    const hi = e.target.closest('[data-rq-hist]'); if (hi) { const r = rqGet(hi.getAttribute('data-rq-hist')); if (r) openHist(r, { tabName }); return; }
    const fx = e.target.closest('[data-rq-fix]'); if (fx) { const r = rqGet(fx.getAttribute('data-rq-fix')); if (r && r.given) openFix(r, +fx.dataset.i || 0, { onDone: (out) => { r.given = out.given; rqDone(r.id, 'המסירה תוקנה ונשמרה'); } }); return; }
    const ua = e.target.closest('[data-rq-unasg]'); if (ua) { rqUnassign(ua.getAttribute('data-rq-unasg')); return; }
    const ux = e.target.closest('[data-rq-unx]'); if (ux) { rqUnxfer(ux.getAttribute('data-rq-unx'), 'cancel'); return; }
    const sx = e.target.closest('[data-rq-st]'); if (sx) { rqStatus(sx.dataset.id, sx.getAttribute('data-rq-st')); return; }
    const dl = e.target.closest('[data-rq-del]'); if (dl) { RQ.delFor = dl.getAttribute('data-rq-del'); rqRender(); return; }
    if (e.target.closest('[data-rq-no]')) { if (!RQ.busy) { RQ.delFor = null; rqRender(); } return; }
    const y = e.target.closest('[data-rq-yes]'); if (y) { rqDelete(y.getAttribute('data-rq-yes')); return; }
  });
  RQ.opBusy = null; lraCss();
  rqRender();
  await rqReload();
  if (RQ.delFor && !rqGet(RQ.delFor)) RQ.delFor = null;
  rqRender();
  let tm = null;
  return onLive((ev) => {
    if (ev.col !== 'loan_requests') return;
    clearTimeout(tm); tm = setTimeout(async () => { if (RQ.busy || RQ.opBusy || !$('#rq-list')) return; await rqReload().catch(() => {}); if (RQ.delFor && !rqGet(RQ.delFor)) RQ.delFor = null; rqRender(); }, 250);
  });
}
route('requests-manage', renderRequestsPage);
route('requests', renderRequestsPage); // פעיל ברגע שהנתיב הישן של הליבה יוסר
more({ href: '#/requests-manage', label: 'בקשות להלוואה — הוספה, עריכה וסיכום', can: A => A.can.finance, order: 11 });

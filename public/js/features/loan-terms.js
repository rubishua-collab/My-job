// רכיב תנאי ההלוואה ולוח הסילוקין — משותף ל״הלוואות״ (+ הלוואה חדשה) ול״בקשות להלוואה״ (בקשה חדשה / עריכה).
// אותו חישוב (lnSchedule מ-calc.js) ואותה תצוגה בשני המסכים: אותם נתונים → בדיוק אותו לוח.
// תנאים: סוג (חודשית / שבועית), ריבית לתקופה, חישוב לפי מספר תשלומים או לפי החזר קבוע, ותאריך תשלום ראשון (לא חובה).
// ״מספר תשלומים״: מזינים ריבית + מספר תשלומים → ההחזר מחושב. ״החזר קבוע״: מזינים ריבית + החזר → מספר התשלומים מחושב (ריבית על יתרת הקרן, האחרון סוגר).
import { $, esc } from '../ui.js';
import { lnSchedule, lnR2 } from '../calc.js';
import { lnFmt, lnMoney, lnD } from './loans-pdf.js';
import { loanFromTerms, termsCheck, schedFacts } from '../loan-renew.js';

// מזהים: במסך ההלוואות — המזהים הקיימים (בדיקות ותיעוד); בשאר — לפי קידומת
const LNID = { segM: 'ln-seg-m', segW: 'ln-seg-w', segN: 'ln-seg-n', segP: 'ln-seg-p', rate: 'ln-f-rate', rateL: 'ln-rate-l', n: 'ln-f-n', pay: 'ln-f-pay', payL: 'ln-pay-l', lN: 'ln-l-n', lP: 'ln-l-p', nOut: 'ln-n-out', lNo: 'ln-l-nout', first: 'ln-f-first', prev: 'ln-prev', sched: 'ln-sched', schedW: 'ln-sched-wrap', legacy: 'ln-legacy' };
const idOf = (px) => (k) => px === 'ln' ? LNID[k] : px + '-' + k;

export function termsFieldsHTML(px) {
  const I = idOf(px);
  return `<div class="ln-fld"><span>סוג</span><div class="ln-seg" role="group" aria-label="תדירות ההחזר"><button type="button" id="${I('segM')}" aria-pressed="true">חודשית</button><button type="button" id="${I('segW')}" aria-pressed="false">שבועית</button></div></div>
      <label class="ln-fld" for="${I('rate')}"><span id="${I('rateL')}">ריבית לחודש (%)</span><input class="in n" id="${I('rate')}" type="number" inputmode="decimal" min="0" step="any"></label>
      <div class="ln-fld"><span>חישוב לפי</span><div class="ln-seg" role="group" aria-label="חישוב לפי"><button type="button" id="${I('segN')}" aria-pressed="true">מספר תשלומים</button><button type="button" id="${I('segP')}" aria-pressed="false">החזר קבוע</button></div></div>
      <label class="ln-fld" for="${I('n')}" id="${I('lN')}">מספר תשלומים<input class="in n" id="${I('n')}" type="number" inputmode="numeric" min="1" step="1"></label>
      <label class="ln-fld" for="${I('pay')}" id="${I('lP')}" hidden><span id="${I('payL')}">החזר חודשי קבוע (₪)</span><input class="in n" id="${I('pay')}" type="number" inputmode="decimal" min="0" step="any"></label>
      <div class="ln-fld" id="${I('lNo')}" hidden><span>מספר תשלומים (מחושב)</span><output class="in n ln-nout" id="${I('nOut')}" aria-live="polite">—</output></div>
      <label class="ln-fld" for="${I('first')}">תאריך תשלום ראשון<input class="in" id="${I('first')}" type="date"><span class="small muted" style="font-weight:400">ריק = חודש / שבוע אחרי מתן ההלוואה</span></label>`;
}
export function termsOutHTML(px) {
  const I = idOf(px);
  return `<div class="note info small" id="${I('legacy')}" hidden>הבקשה נשמרה בשיטה הקודמת (החזר ומספר תשלומים, הריבית חושבה). הלוח נשאר בדיוק כמו שנשמר. שינוי של שדה כלשהו יחשב אותו מחדש לפי ריבית והחזר קבוע.</div>
    <div class="ln-prev" id="${I('prev')}" aria-live="polite"></div>
    <div id="${I('schedW')}" hidden><h3 style="margin-bottom:8px">לוח הסילוקין</h3><div class="tbl-wrap ln-sched" id="${I('sched')}"></div></div>`;
}
// סיכום ולוח — אותה תצוגה בכל מקום
export function summaryHTML(L, s) {
  const unit = L.type === 'month' ? 'חודשי' : 'שבועי', per = L.type === 'month' ? 'חודש' : 'שבוע', F = schedFacts(L, s);
  const it = (l, v, c) => '<div' + (c ? ' class="' + c + '"' : '') + '><span>' + l + '</span><b class="num">' + v + '</b></div>';
  const rate = it(L.auto ? 'ריבית מחושבת ל' + per : 'ריבית ל' + per, rateFmt(L.rate));
  if (L.mode === 'pay' && !L.auto) return it('סכום ההלוואה', lnFmt(L.amount)) + rate + it('החזר ' + unit + ' קבוע', lnFmt(F.pay)) +
    it('מספר תשלומים (מחושב)', F.n, 'ln-key') + it('תשלומים מלאים', F.full) + it('התשלום האחרון', lnFmt(F.last)) +
    it('סה״כ ריבית', lnFmt(s.totalInt)) + it('סה״כ להחזר', lnFmt(s.totalPay)) + it('תשלום ראשון', lnD(F.firstDate)) + it('תאריך התשלום האחרון', lnD(F.lastDate)) + it('משך ההלוואה', F.dur);
  return it('סכום ההלוואה', lnFmt(L.amount)) + rate + it('תשלום ' + unit + ' קבוע', lnFmt(s.pay)) + it('מספר תשלומים', F.n) + (agrEq(F.last, s.pay) ? '' : it('התשלום האחרון', lnFmt(F.last))) +
    it('סה״כ ריבית', lnFmt(s.totalInt)) + it('סה״כ להחזר', lnFmt(s.totalPay)) + it('תשלום ראשון', lnD(F.firstDate)) + it('תאריך התשלום האחרון', lnD(F.lastDate)) + it('משך ההלוואה', F.dur);
}
const agrEq = (a, b) => Math.round(a * 100) === Math.round(b * 100);
export function tableHTML(L, s) {
  return '<table class="ln-tbl"><thead><tr><th>#</th><th>תאריך</th><th>יתרת פתיחה</th><th>תשלום</th><th>ריבית</th><th>קרן</th><th>יתרת סגירה</th></tr></thead><tbody>' +
    s.rows.map(x => '<tr><td><span class="num">' + x.i + '</span></td><td><span class="num">' + lnD(x.date) + '</span></td><td>' + lnMoney(x.open) + '</td><td>' + lnMoney(x.payment) + '</td><td>' + lnMoney(x.interest) + '</td><td>' + lnMoney(x.principal) + '</td><td>' + lnMoney(x.close) + '</td></tr>').join('') +
    '</tbody><tfoot><tr><td colspan="3">סה״כ</td><td>' + lnMoney(s.totalPay) + '</td><td>' + lnMoney(s.totalInt) + '</td><td>' + lnMoney(L.amount) + '</td><td></td></tr></tfoot></table>';
}
export const loanFrom = loanFromTerms;
const rateFmt = (r) => (Math.round((+r || 0) * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 }) + '%';

// חיבור הרכיב: ctx.base() → {amount, name, phone, date}; ctx.onChange(terms, L, s, err) אחרי כל שינוי
// בקשה שנשמרה בשיטה הישנה (auto: החזר + מספר תשלומים → ריבית מחושבת) נשמרת ומוצגת כמו שהיא עד שמשנים שדה כלשהו
export function mountTerms(root, px, ctx = {}) {
  const I = idOf(px), q = (k) => root.querySelector('#' + I(k)) || $('#' + I(k));
  const T = { type: 'month', mode: 'n', legacy: null };
  // כל מצב מחזיר רק את השדות שלו: ״מספר תשלומים״ → ריבית + מספר; ״החזר קבוע״ → ריבית + החזר (מספר התשלומים מחושב)
  const get = () => {
    if (T.legacy) return { ...T.legacy };
    const t = { type: T.type, mode: T.mode, rate: q('rate').value.trim(), first: q('first').value };
    if (T.mode === 'pay') t.payAmt = q('pay').value.trim(); else t.n = q('n').value.trim();
    return t;
  };
  const base = () => (ctx.base ? ctx.base() : {});
  const loan = () => loanFrom(get(), base());
  const check = () => termsCheck(get(), base());
  const any = () => { const t = get(); return !!(t.auto || t.rate || (t.mode === 'pay' ? t.payAmt : t.n)); };
  const render = () => {
    const C = check(), L = C.L, s = C.err ? null : C.s, box = q('prev');
    q('legacy').hidden = !T.legacy;
    const no = q('nOut'); if (no) no.textContent = s && L.mode === 'pay' ? String(s.rows.length) : '—';
    if (!s) {
      const t = get(), empty = t.mode === 'pay' ? !t.payAmt : !t.n, bad = !!C.err && !(String(t.rate || '') === '' && empty) && !/^חסר סכום/.test(C.err);
      const m = bad ? C.err : (L.mode === 'pay' ? 'מלא סכום, ריבית והחזר קבוע — מספר התשלומים יחושב לבד' : 'מלא סכום, ריבית ומספר תשלומים כדי לראות את החישוב');
      box.innerHTML = '<div class="msg' + (bad ? ' bad' : '') + '">' + esc(m) + '</div>'; q('schedW').hidden = true; q('sched').innerHTML = '';
    } else { box.innerHTML = summaryHTML(L, s); q('schedW').hidden = false; q('sched').innerHTML = tableHTML(L, s); }
    if (ctx.onChange) ctx.onChange(get(), L, s, C.err);
  };
  const touch = () => { if (T.legacy) { const l = T.legacy; T.legacy = null; T.type = l.type || 'month'; } };
  const labels = () => { const t = T.type; q('segM').setAttribute('aria-pressed', String(t === 'month')); q('segW').setAttribute('aria-pressed', String(t === 'week')); q('rateL').textContent = t === 'month' ? 'ריבית לחודש (%)' : 'ריבית לשבוע (%)'; q('payL').textContent = t === 'month' ? 'החזר חודשי קבוע (₪)' : 'החזר שבועי קבוע (₪)'; };
  const modeUI = () => { const m = T.mode; q('segN').setAttribute('aria-pressed', String(m === 'n')); q('segP').setAttribute('aria-pressed', String(m === 'pay')); q('lN').hidden = m !== 'n'; q('lP').hidden = m !== 'pay'; q('lNo').hidden = m !== 'pay'; q('rate').closest('label').hidden = false; };
  const setType = (t) => { touch(); T.type = t; labels(); render(); };
  const setMode = (m) => { touch(); T.mode = m; modeUI(); render(); };
  const set = (t = {}) => {
    T.legacy = t.auto && t.mode === 'pay' && parseInt(t.n, 10) >= 1 ? { ...t } : null; // טיוטה ישנה בלי מספר תשלומים — נפתחת במצב החדש (ההחזר נשמר, הריבית להשלמה)
    if (t.auto && !T.legacy) t = { ...t, rate: '' };
    const rr = parseFloat(t.rate);
    q('rate').value = T.legacy ? (isNaN(rr) ? '' : String(Math.round(rr * 10000) / 10000)) : (t.rate ?? '');
    q('n').value = t.mode === 'pay' ? '' : (t.n ?? ''); q('pay').value = t.mode === 'pay' ? (t.payAmt ?? '') : ''; q('first').value = t.first || '';
    T.type = t.type || 'month'; T.mode = t.mode || 'n'; labels(); modeUI(); render();
  };
  q('segM').onclick = () => setType('month'); q('segW').onclick = () => setType('week');
  q('segN').onclick = () => setMode('n'); q('segP').onclick = () => setMode('pay');
  ['rate', 'n', 'pay', 'first'].forEach(k => q(k).addEventListener('input', () => { touch(); render(); }));
  return { get, set, render, loan, check, any, setType, setMode, state: T, auto: () => !!T.legacy };
}

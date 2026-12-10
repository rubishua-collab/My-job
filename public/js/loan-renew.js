// חידוש הלוואה: יתרת החוב של ההלוואה הקודמת (לפי התשלומים ששולמו בפועל) מקוזזת מההלוואה החדשה; ללקוח נמסר ההפרש.
// משותף לשרת (אישור המסירה, הרישום הכספי) ולמסכים (הכרטיס והטופס) — אותו חישוב בכל מקום.
// דוגמה: 5,000 ב-10 תשלומים של 750, שולמו 5 → יתרה 3,750. חידוש על 5,000 → ללקוח 1,250.
import { lnSchedule, lnPart, lnR2, r2, num } from './calc.js';

// תנאי הלוואה (מהרכיב המשותף) + סכום/שם/תאריך → אובייקט הלוואה, כמו שנשמר ב״הלוואות״. משמש גם את השרת באישור המסירה
export function loanFromTerms(t, { amount, name = '', phone = '', date } = {}) {
  t = t || {};
  const L = { name, phone, amount: +amount, rate: parseFloat(t.rate), type: t.type === 'week' ? 'week' : 'month', date: date || t.date || new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), mode: t.mode === 'pay' ? 'pay' : 'n', ...(t.first ? { first: t.first } : {}) };
  if (L.mode === 'pay' && t.auto) { // החזר קבוע + מספר תשלומים → הריבית מחושבת (ריבית שהוקלדה לא נלקחת בחשבון)
    L.payAmt = parseFloat(t.payAmt); L.n = parseInt(t.n, 10) || 0; L.auto = 1;
    if (L.n >= 1) L.payN = L.n;
    const rr = L.n >= 1 ? solveRate(L.amount, L.payAmt, L.n) : null;
    L.rate = rr == null || lnR2(L.payAmt * L.n) < lnR2(L.amount) ? NaN : rr;
  } else if (L.mode === 'pay') { L.payAmt = parseFloat(t.payAmt); const s = isNaN(L.rate) ? null : lnSchedule(L); L.n = s ? s.rows.length : 0; }
  else L.n = parseInt(t.n, 10);
  return L;
}
// צילום הלוח לשמירה בבקשה (מה שהוצג ונשלח ללקוח)
export function schedSnap(L) {
  const s = lnSchedule(L); if (!s) return null;
  return { pay: s.pay, totalPay: s.totalPay, totalInt: s.totalInt, n: s.rows.length, rows: s.rows.map(x => ({ i: x.i, date: x.date, open: x.open, payment: x.payment, interest: x.interest, principal: x.principal, close: x.close })) };
}

// יתרת החוב = סכום התשלומים שעוד לא שולמו (פחות תשלומים חלקיים שנרשמו עליהם)
export function loanOwe(L) {
  const s = L && lnSchedule(L); if (!s) return { owe: 0, rows: [] };
  const paid = L.paid || {}, rows = [];
  for (const x of s.rows) { if (paid[x.i]) continue; const left = r2(x.payment - lnPart(L, x.i).a); if (left > 0.004) rows.push({ i: x.i, left }); }
  return { owe: r2(rows.reduce((a, x) => a + x.left, 0)), rows };
}
// loans: (id) => הלוואה | null. מחזיר את שלושת הסכומים; אחרי המסירה — מה שנרשם בפועל (given)
export function renewCalc(q, loans) {
  const amount = r2(num(q && q.amount));
  if (q && q.given) return { kind: q.lk || 'new', amount: q.given.loanA != null ? q.given.loanA : amount, offset: q.given.offset || 0, hand: q.given.a != null ? q.given.a : amount, rows: [], prev: null };
  if (!q || q.lk !== 'renew') return { kind: 'new', amount, offset: 0, hand: amount, rows: [], prev: null };
  const prev = q.prevLoan ? loans(q.prevLoan) : null;
  if (!prev) return { kind: 'renew', amount, offset: 0, hand: amount, rows: [], prev: null, err: 'בחר את ההלוואה הקודמת שמחדשים' };
  if (prev.offsetBy && prev.offsetBy.req !== (q.id || q._id)) return { kind: 'renew', amount, offset: 0, hand: amount, rows: [], prev, err: 'ההלוואה הקודמת כבר קוזזה בחידוש אחר' };
  const O = loanOwe(prev);
  const hand = r2(amount - O.owe);
  return { kind: 'renew', amount, offset: O.owe, hand, rows: O.rows, prev, ...(hand < 0 ? { err: `יתרת החוב (${O.owe.toLocaleString('he-IL')} ₪) גדולה מסכום ההלוואה החדשה` } : {}) };
}
// תנאי ההחזר להלוואה החדשה: מהפירוט (״750 כפול 10״ / ״750 x 10״), אחרת מספר השיקים בלי ריבית (וסימון ״להשלמה״)
export function termsFrom(q, amount) {
  const m = /(\d[\d,]*(?:\.\d+)?)\s*(?:כפול|x|×|\*)\s*(\d{1,3})/i.exec(String(q.note || ''));
  if (m) { const pay = num(m[1].replace(/,/g, '')), n = +m[2]; if (pay > 0 && n >= 1) { const rate = solveRate(amount, pay, n); if (rate != null) return { n, rate }; } }
  const n = /^\d+$/.test(String(q.chk ?? '')) && +q.chk >= 1 ? +q.chk : 1;
  return { n, rate: 0, need: true };
}
// ריבית לתקופה (באחוזים) שבה n תשלומים של pay מחזירים את P. אם pay*n <= P — אין ריבית
export function solveRate(P, pay, n) {
  if (!(P > 0) || !(pay > 0) || !(n >= 1)) return null;
  if (pay * n <= P + 0.005) return 0;
  const f = (r) => P * r / (1 - Math.pow(1 + r, -n)) - pay;
  let lo = 1e-9, hi = 1; while (f(hi) < 0 && hi < 64) hi *= 2;
  for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
  return Math.round(((lo + hi) / 2) * 100 * 1e6) / 1e6;
}

// ---- בדיקת תנאי הלוואה (משותף למסך ולשרת) ----
// מחזיר {L, s, err}: הלוואה, לוח, והודעת שגיאה ברורה אם התנאים לא שלמים / לא הגיוניים. ריבית ריקה ≠ 0% (0 רק כשהוזן במפורש).
const agr = (x) => Math.round((+x || 0) * 100);
export function termsCheck(t, base = {}) {
  t = t || {};
  const L = loanFromTerms(t, base), unitW = L.type === 'week' ? 'השבועית' : 'החודשית';
  const out = (err) => ({ L, s: null, err });
  if (!(L.amount > 0)) return out('חסר סכום הלוואה');
  if (t.auto) { const s = isNaN(L.rate) ? null : lnSchedule(L); return s ? { L, s, err: schedVerify(L, s) } : out('תנאי ההלוואה לא שלמים'); } // בקשה ישנה (החזר + מספר תשלומים) — נשמרת כמו שהיא
  const rs = String(t.rate ?? '').trim();
  if (rs === '') return out('הזן את אחוז הריבית ' + unitW + ' (ללא ריבית — הזן 0)');
  if (!/^\d*\.?\d+$/.test(rs) || isNaN(L.rate)) return out('אחוז הריבית לא תקין');
  if (L.rate > 100) return out('אחוז הריבית גבוה מ-100%');
  if (L.mode === 'pay') {
    if (!(+t.payAmt > 0)) return out('הזן את סכום ההחזר הקבוע');
    const i1 = agr(L.amount * L.rate / 100);
    if (agr(t.payAmt) <= i1) return out('ההחזר אינו מספיק להקטנת הקרן: הריבית בתשלום הראשון היא ' + (i1 / 100).toLocaleString('he-IL') + ' ₪, וההחזר הקבוע חייב להיות גבוה ממנה');
  } else if (!(parseInt(t.n, 10) >= 1) || !/^\d+$/.test(String(t.n).trim())) return out('הזן מספר תשלומים (מספר שלם, 1 ומעלה)');
  const s = lnSchedule(L);
  if (!s) return out(L.mode === 'pay' ? 'ההחזר נמוך מדי — ההלוואה לא נסגרת (יותר מ-2,000 תשלומים)' : 'לא הצלחתי לחשב את לוח הסילוקין');
  return { L, s, err: schedVerify(L, s) };
}
// בדיקת הלוח עד האגורה: סך הקרן = סכום ההלוואה, סך התשלומים = קרן + ריבית, יתרת סיום 0, אין תשלום עודף / יתרה שלילית
export function schedVerify(L, s) {
  if (!s || !s.rows.length) return 'לוח הסילוקין ריק';
  let P = 0, I = 0, T = 0;
  for (const x of s.rows) {
    if (agr(x.open) - agr(x.principal) !== agr(x.close) || agr(x.interest) + agr(x.principal) !== agr(x.payment)) return 'שגיאת חישוב בתשלום ' + x.i;
    if (agr(x.close) < 0 || agr(x.payment) <= 0) return 'שגיאת חישוב בתשלום ' + x.i + ' (יתרה שלילית או תשלום אפס)';
    if (L.mode === 'pay' && !L.payN && agr(x.payment) > agr(L.payAmt)) return 'תשלום ' + x.i + ' גבוה מההחזר הקבוע';
    P += agr(x.principal); I += agr(x.interest); T += agr(x.payment);
  }
  if (P !== agr(L.amount)) return 'סך החזרי הקרן (' + P / 100 + ') שונה מסכום ההלוואה (' + L.amount + ')';
  if (T !== P + I || agr(s.totalPay) !== T || agr(s.totalInt) !== I) return 'סך התשלומים שונה מקרן + ריבית';
  if (agr(s.rows[s.rows.length - 1].close) !== 0) return 'יתרת הסיום אינה 0';
  return null;
}
// תקציר להצגה: מספר תשלומים, תשלומים מלאים, התשלום האחרון, משך
export function schedFacts(L, s) {
  const n = s.rows.length, last = s.rows[n - 1], pay = L.mode === 'pay' && !L.payN ? lnR2(+L.payAmt) : s.pay;
  const full = s.rows.filter(x => agr(x.payment) === agr(pay)).length;
  const u = L.type === 'week' ? ['שבוע', 'שבועות'] : ['חודש', 'חודשים'];
  return { n, full, pay, last: last.payment, lastDate: last.date, firstDate: s.rows[0].date, dur: n === 1 ? u[0] + ' אחד' : n + ' ' + u[1] };
}

// ״סיכום סוף יום״ — מנגנון החישוב היחיד לכל גובה ולכל תאריך. רץ גם בשרת (בקרה, סריקה, סגירת יום) וגם בדפדפן (מסכים ו-PDF),
// על אותן שורות שמוצגות בטבלת האיסוף — כך שאין סכום שנכנס לחישוב בלי שורה גלויה בדוח.
//   נאסף בפועל = סכום מה שנגבה בפועל בשורות של הגובה באותו יום (מלא — הסכום; חלקי — מה שהתקבל; לא נאסף / לא ענו / עבר / ממתין — 0;
//                גבייה מיוחדת — רק אם נגבתה, ומפורטת). שורה שנמחקה לא קיימת ברשימה ולכן לא נספרת.
//   הוצאות    = כל ההוצאות של הגובה ברשימת האיסוף של אותו יום — בדיוק אלה שמופיעות בטבלה (שנמחקה — לא קיימת).
//   יתרת סוף יום = נאסף בפועל − הוצאות. בלי יתרות מימים קודמים ובלי שום סכום מתאריך אחר.
// כל החישוב באגורות שלמות (מספרים שלמים) — בלי שגיאות עיגול.
import { num, normStatus, cleanColl, collKey, ST_GOT, NOC_SP, CHANGE, workGroups, wExpList } from './calc.js';

export const ag = (v) => Math.round((+num(v) || 0) * 100);           // ₪ → אגורות
export const sh = (a) => a / 100;                                     // אגורות → ₪
const live = (e) => e && (String(e.n || '').trim() || num(e.a));
// מה שנגבה בפועל בשורה, באגורות
export const gotAg = (e) => normStatus(e.s) === ST_GOT ? (e.ga != null && e.ga !== '' ? ag(e.ga) : ag(e.a)) : 0;

export function dayCalc(acc) {
  const es = (acc && acc.entries || []).filter(live), xs = (acc && acc.expenses || []).filter(x => x && (String(x.n || '').trim() || num(x.a)));
  const G = new Map(), disp = new Map();
  const key = (c) => collKey(cleanColl(c)) || '~';
  const grp = (c) => { const k = key(c); if (!G.has(k)) G.set(k, { c: cleanColl(c) || NOC_SP, k, due: 0, got: 0, left: 0, rows: 0, sp: [], cust: new Map(), x: [], xT: 0, nf: [], nfT: 0, byOther: [], forOthers: [] }); return G.get(k); };
  es.forEach((e, i) => {
    const g = grp(e.c), got = gotAg(e), a = ag(e.a);
    if (e.sp) { if (got > 0) { g.got += got; g.sp.push({ n: String(e.n || '').trim(), a: sh(got) }); } }
    else { g.rows++; g.due += a; g.got += got; g.left += Math.max(0, a - got); const ck = e.dg || e._k || 'i' + i; const u = g.cust.get(ck) || { due: 0, got: 0 }; u.due += a; u.got += got; g.cust.set(ck, u); }
    // מי אסף בפועל (שדה ״אסף בפועל״) — רק לידיעה: הסכום נשאר אצל הגובה האחראי על השורה, כמו בטבלה
    const by = String(e.by || '').trim();
    if (got > 0 && by && by !== '@' && collKey(cleanColl(by)) && collKey(cleanColl(by)) !== g.k) {
      g.byOther.push({ n: String(e.n || '').trim(), a: sh(got), by: cleanColl(by) });
      grp(by).forOthers.push({ n: String(e.n || '').trim(), a: sh(got), c: g.c });
    }
  });
  xs.forEach(x => { const g = grp(x.c), a = ag(x.a), it = { n: String(x.n || '').trim() || 'הוצאה', a: sh(a), ...(x.lk ? { loan: true } : {}) };
    g.x.push(it); g.xT += a; });
  const list = [...G.values()].filter(g => g.rows || g.got || g.xT || g.nfT || g.sp.length).map(g => {
    let full = 0, part = 0, none = 0, open = 0;
    for (const u of g.cust.values()) { const l = Math.max(0, u.due - u.got); if (u.got <= 0) none++; else if (l > 0) part++; else full++; if (l > 0) open++; }
    return { c: g.c, k: g.k, real: g.c !== NOC_SP && g.c !== CHANGE, n: g.cust.size, full, part, none, open, rows: g.rows,
      due: sh(g.due), got: sh(g.got), left: sh(g.left), sp: g.sp, x: g.x, exp: sh(g.xT), nf: g.nf, nfT: sh(g.nfT), end: sh(g.got - g.xT), byOther: g.byOther, forOthers: g.forOthers,
      _ag: { due: g.due, got: g.got, left: g.left, exp: g.xT, end: g.got - g.xT } };
  }).sort((p, q) => (p.real ? 0 : 1) - (q.real ? 0 : 1) || p.c.localeCompare(q.c, 'he'));
  const T = list.reduce((t, g) => ({ due: t.due + g._ag.due, got: t.got + g._ag.got, left: t.left + g._ag.left, exp: t.exp + g._ag.exp, end: t.end + g._ag.end }), { due: 0, got: 0, left: 0, exp: 0, end: 0 });
  return { date: acc && acc.date || '', list, tot: { due: sh(T.due), got: sh(T.got), left: sh(T.left), exp: sh(T.exp), end: sh(T.end), _ag: T } };
}
export const dayOf = (D, name) => D && D.list.find(g => g.k === (collKey(cleanColl(name)) || '~')) || null;

// בקרה חשבונאית: כל סכום מחושב בדרך נוספת ובלתי תלויה (ישירות מהשורות וההוצאות) ומושווה לסיכום — אי התאמה של אגורה אחת = שגיאה
export function verifyDay(acc, D = dayCalc(acc), onlyC = null) {
  const errs = [], es = (acc && acc.entries || []).filter(live), xs = (acc && acc.expenses || []);
  const seen = new Map(); es.forEach(e => { if (e._k) seen.set(e._k, (seen.get(e._k) || 0) + 1); });
  for (const [k, n] of seen) if (n > 1) { const e = es.find(x => x._k === k); if (!onlyC || collKey(cleanColl(e.c)) === collKey(cleanColl(onlyC))) errs.push({ c: cleanColl(e.c) || NOC_SP, what: 'שורת גבייה כפולה', detail: `״${e.n}״ מופיעה ${n} פעמים עם אותו מזהה`, a: 0, b: 0 }); }
  const sx = new Map(); xs.forEach(x => { if (x && x._k) sx.set(x._k, (sx.get(x._k) || 0) + 1); });
  for (const [k, n] of sx) if (n > 1) { const x = xs.find(y => y && y._k === k); errs.push({ c: cleanColl(x.c) || NOC_SP, what: 'הוצאה כפולה', detail: `״${x.n}״ מופיעה ${n} פעמים עם אותו מזהה`, a: 0, b: 0 }); }
  for (const g of D.list) {
    if (onlyC && g.k !== collKey(cleanColl(onlyC))) continue;
    const mine = es.filter(e => (collKey(cleanColl(e.c)) || '~') === g.k), myX = xs.filter(x => x && (String(x.n || '').trim() || num(x.a)) && (collKey(cleanColl(x.c)) || '~') === g.k);
    const rowsGot = mine.reduce((t, e) => t + gotAg(e), 0), rowsDue = mine.filter(e => !e.sp).reduce((t, e) => t + ag(e.a), 0), xT = myX.reduce((t, x) => t + ag(x.a), 0);
    const chk = (what, a, b) => { if (a !== b) errs.push({ c: g.c, what, a: sh(a), b: sh(b), diff: sh(b - a) }); };
    chk('נאסף בפועל: סכום השורות מול הסיכום', rowsGot, g._ag.got);
    chk('צפוי: סכום השורות מול הסיכום', rowsDue, g._ag.due);
    chk('הוצאות: סכום ההוצאות המפורטות מול הסיכום', xT, g._ag.exp);
    chk('יתרת סוף יום: נאסף פחות הוצאות', rowsGot - xT, g._ag.end);
    chk('פירוט ההוצאות בתיבה', g.x.reduce((t, x) => t + ag(x.a), 0), g._ag.exp);
  }
  // מול החישוב של הטבלה עצמה (calcWork/workGroups — הכותרת, ״סה״כ״, ״נאסף״ ו״נטו למסירה״ בטבלה)
  const tg = workGroups(es, wExpList(acc || {})) || [];
  for (const t of tg) { const g = dayOf(D, t.name); if (onlyC && (!g || g.k !== collKey(cleanColl(onlyC)))) continue;
    const tGot = ag(t.calc.gotTotal), tDue = ag(t.calc.total), tX = ag(t.expTotal), b = g ? g._ag : { got: 0, due: 0, exp: 0 }, nm = g ? g.c : t.name;
    if (tGot !== b.got) errs.push({ c: nm, what: 'נאסף בפועל: הטבלה מול תיבת סוף היום', a: sh(tGot), b: sh(b.got), diff: sh(b.got - tGot) });
    if (tDue !== b.due) errs.push({ c: nm, what: 'צפוי: הטבלה מול תיבת סוף היום', a: sh(tDue), b: sh(b.due), diff: sh(b.due - tDue) });
    if (tX !== b.exp) errs.push({ c: nm, what: 'הוצאות: הטבלה מול תיבת סוף היום', a: sh(tX), b: sh(b.exp), diff: sh(b.exp - tX) }); }
  if (!onlyC) { const all = es.reduce((t, e) => t + gotAg(e), 0); if (all !== D.tot._ag.got) errs.push({ c: 'כל הגובים', what: 'נאסף בפועל: כל השורות מול הסיכום הכללי', a: sh(all), b: sh(D.tot._ag.got), diff: sh(D.tot._ag.got - all) }); }
  return errs;
}
const F = (n) => (Math.round(n * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
export const dmyD = (d) => String(d || '').split('-').reverse().join('.');
export function verifyMsg(errs, date) {
  return 'שגיאה חשבונאית – נמצאה אי התאמה. הדוח לא הופק.\n' + errs.map(e => `גובה – ${e.c} · תאריך – ${dmyD(date)} · ${e.what}` + (e.detail ? ` · ${e.detail}` : ` · לפי השורות ${F(e.a)} · לפי הסיכום ${F(e.b)} · הפרש ${F(Math.abs(e.diff || 0))}`)).join('\n');
}

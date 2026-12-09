// ״סיכום חשבון״ לכל גובה — מודול אחד לכל המסכים וה-PDF (איסוף יום, דף הגבייה של המנהל ושל הגובה, דוחות PDF, תצוגה לפני הדפסה).
// 1) ספירת לקוחות (custStats): לפי לקוח ולא לפי שורה — חלקים של אותו חוב (dg) הם לקוח אחד; ״שילם במלואו״ רק כשנאסף כל החוב,
//    ״שילם חלקית״ כשנאסף פחות — והוא נשאר ״עם יתרה פתוחה״ עד שנסגר כל החוב; ״לא שילם״ — לא נאסף כלום.
// 2) ״סיכום סוף יום״ (settleHTML / settleSumHTML): המספרים מ-day-calc.js בלבד — מאותן שורות והוצאות שבטבלה של אותו יום;
//    נאסף בפועל − הוצאות = נשאר אצל הגובה סוף יום. בלי יתרות מימים קודמים.
import { num, r2, normStatus, ST_GOT, collKey, cleanColl } from './calc.js';
import { dayCalc, dayOf } from './day-calc.js';

const fmt = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ils = (n) => '<span class="num">' + fmt(n) + ' ₪</span>';
const dmy = (d) => String(d || '').split('-').reverse().join('.');
const wday = (iso) => { try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'UTC' }); } catch { return ''; } };
const gotOf = (e) => normStatus(e.s) === ST_GOT ? (e.ga != null && e.ga !== '' ? r2(num(e.ga)) : r2(num(e.a))) : 0;

// שורות של איסוף יום (או שורות calcWork) ← ספירה לפי לקוח
export function custStats(rows) {
  const G = new Map();
  (rows || []).forEach((e, i) => {
    if (!e || !(e.n || num(e.a)) || (e.sp && !(gotOf(e) > 0))) return; // גבייה מיוחדת — נספרת רק כשנגבתה בפועל
    const k = e.dg || e._k || e.k || ('i' + (e.i ?? i));
    const g = G.get(k) || { due: 0, got: 0 }; g.due += num(e.a); g.got += gotOf(e); G.set(k, g);
  });
  let full = 0, part = 0, none = 0, open = 0, due = 0, got = 0, left = 0;
  for (const g of G.values()) {
    const d = r2(g.due), p = r2(g.got), l = Math.max(0, r2(d - p));
    due += d; got += p; left += l;
    if (p <= 0.004) none++; else if (l > 0.004) part++; else full++;
    if (l > 0.004) open++;
  }
  return { n: G.size, full, part, none, open, paid: full + part, due: r2(due), got: r2(got), left: r2(left) };
}
export const stlOf = () => null; // (הוחלף) — ״סיכום סוף יום״ מחושב מהשורות בלבד: day-calc.js

// ״סיכום סוף יום | גובה״ — מתחת לטבלה של כל גובה. רק היום הזה: צפוי, נאסף בפועל, נשאר לגבייה, פירוט הוצאות, ובגדול כמה נשאר אצלו.
export function settleHTML({ g, date }) {
  if (!g || !g.real) return '';
  const row = (l, v, cls = '') => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + l + '</td><td class="a">' + ils(v) + '</td></tr>';
  const neg = g.end < 0, zero = Math.abs(g.end) < 0.005;
  let h = '<div class="stl-box' + (neg ? ' stl-neg' : zero ? ' stl-zero' : '') + '" data-stl="' + esc(g.c) + '"><div class="stl-h"><b>סיכום סוף יום | ' + esc(g.c) + '</b><span class="num">' + esc(dmy(date)) + '</span></div><table class="stl-t"><tbody>';
  h += row('סה״כ צפוי לגבייה', g.due) + row('סה״כ נאסף בפועל', g.got, 'stl-got') + row('נשאר לגבייה', g.left);
  if (g.sp.length) h += '<tr class="stl-items"><td colspan="2">כולל גבייה מיוחדת: ' + g.sp.map(x => esc(x.n) + ' ' + ils(x.a)).join(' · ') + '</td></tr>';
  if (g.x.length) { h += '<tr class="stl-sep"><td colspan="2">פירוט הוצאות</td></tr>' + g.x.map(x => row(esc(x.n), x.a, 'stl-xi')).join(''); }
  h += row('סה״כ הוצאות', g.exp, 'stl-xt');
  if (g.byOther.length) h += '<tr class="stl-items"><td colspan="2">לידיעה: ' + g.byOther.map(x => esc(x.n) + ' ' + ils(x.a) + ' — אסף בפועל ' + esc(x.by)).join(' · ') + '</td></tr>';
  if (g.forOthers.length) h += '<tr class="stl-items"><td colspan="2">לידיעה: ' + esc(g.c) + ' אסף גם עבור גובים אחרים (נספר אצלם): ' + g.forOthers.map(x => esc(x.n) + ' ' + ils(x.a) + ' (' + esc(x.c) + ')').join(' · ') + '</td></tr>';
  h += '</tbody></table><div class="stl-fin"><div class="stl-fh">' + (neg ? esc(g.c) + ' צריך לקבל סוף יום' : 'נשאר אצל ' + esc(g.c) + ' סוף יום') + '</div><div class="stl-fa">' + ils(Math.abs(g.end)) + '</div></div></div>';
  return h;
}
// סוף הדוח: לכל גובה — נאסף, הוצאות, נשאר סוף יום; וסה״כ
export function settleSumHTML(D) {
  const L = (D && D.list || []).filter(g => g.real);
  if (L.length < 2) return '';
  const rows = L.map(g => '<tr><td>' + esc(g.c) + '</td><td class="a">' + ils(g.got) + '</td><td class="a">' + ils(g.exp) + '</td><td class="a' + (g.end < 0 ? ' stl-negc' : '') + '">' + ils(g.end) + '</td></tr>').join('');
  const t = L.reduce((a, g) => ({ got: a.got + g._ag.got, exp: a.exp + g._ag.exp, end: a.end + g._ag.end }), { got: 0, exp: 0, end: 0 });
  return '<section class="stl-sum"><table class="stl-st"><thead><tr><th>סיכום סוף יום — כל הגובים</th><th class="a">נאסף בפועל</th><th class="a">הוצאות</th><th class="a">נשאר סוף יום</th></tr></thead><tbody>' + rows +
    '<tr class="stl-tot"><td>סה״כ</td><td class="a">' + ils(t.got / 100) + '</td><td class="a">' + ils(t.exp / 100) + '</td><td class="a">' + ils(t.end / 100) + '</td></tr></tbody></table></section>';
}

export const SETTLE_CSS = `
.stl-box{break-inside:avoid;page-break-inside:avoid;border:2px solid #b8913f;border-radius:12px;margin:12px 0 18px;overflow:hidden;background:#fff;color:#14233a;direction:rtl;text-align:right}
.stl-box.stl-neg{border-color:#b42318}.stl-box.stl-zero{border-color:#1f8a5a}
.stl-h{display:flex;justify-content:space-between;gap:8px;background:#1c3557;color:#fff;padding:8px 12px;font-size:15px}
.stl-t{width:100%;border-collapse:collapse;font-size:14px}.stl-t td{padding:5px 12px;border-bottom:1px solid #e6e9ef}.stl-t td.a{text-align:left;white-space:nowrap;font-weight:700}
.stl-sep td{background:#f1f4f8;font-weight:800;color:#1c3557}.stl-xi td{font-size:13px}.stl-xt td{font-weight:800}.stl-got td{font-weight:800}
.stl-items td{font-size:12px;color:#5b6576;background:#fafbfc}
.stl-fin{text-align:center;padding:10px 12px 12px;border-top:3px double #1c3557;background:#fff5e0;color:#7a4300}
.stl-neg .stl-fin{background:#fdeaea;color:#9b1c1c}.stl-zero .stl-fin{background:#e8f6ee;color:#14633f}
.stl-fh{font-weight:800;font-size:17px}.stl-fa{font-weight:900;font-size:30px;line-height:1.25}
.stl-negc{color:#b42318}
.stl-sum{break-inside:avoid;page-break-inside:avoid;margin:18px 0;direction:rtl;text-align:right}
.stl-st{width:100%;border-collapse:collapse;font-size:13.5px}.stl-st th{background:#1c3557;color:#fff;padding:6px 8px;text-align:right}.stl-st th.a,.stl-st td.a{text-align:left;white-space:nowrap}.stl-st td{padding:6px 8px;border-bottom:1px solid #e6e9ef}.stl-st td.a{font-weight:700}
.stl-st .stl-tot td{font-weight:900;border-top:2px solid #1c3557;background:#eef2f8}
@media (max-width:520px){.stl-st{font-size:12px}.stl-st th,.stl-st td{padding:4px 5px}.stl-fa{font-size:26px}}
`;
let cssOn = false;
export function settleCss() { if (cssOn || typeof document === 'undefined') return; cssOn = true; const s = document.createElement('style'); s.textContent = SETTLE_CSS; document.head.appendChild(s); }
// ספירת הלקוחות של חישוב calcWork (נשמרת על האובייקט — מחושבת פעם אחת)
export const custN = (c) => c._cs || (c._cs = custStats((c.rows || []).concat(c.sp || [])));
// בלוק ״סיכום סוף יום״ של גובה וטבלה מרכזת — מאותו חישוב (dayCalc) על אותו חשבון שהטבלה מציגה
export const dayOfAcc = (acc) => dayCalc(acc); // בכל ציור מחדש — מהנתונים העדכניים (בלי זיכרון מטמון)
export const groupSettle = (acc, g) => settleHTML({ g: dayOf(dayOfAcc(acc), g.name || g.c), date: acc.date });
export const allSettle = (acc) => settleSumHTML(dayOfAcc(acc));

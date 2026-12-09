// ״סיכום חשבון״ לכל גובה — מודול אחד לכל המסכים וה-PDF (איסוף יום, דף הגבייה של המנהל ושל הגובה, דוחות PDF, תצוגה לפני הדפסה).
// 1) ספירת לקוחות (custStats): לפי לקוח ולא לפי שורה — חלקים של אותו חוב (dg) הם לקוח אחד; ״שילם במלואו״ רק כשנאסף כל החוב,
//    ״שילם חלקית״ כשנאסף פחות — והוא נשאר ״עם יתרה פתוחה״ עד שנסגר כל החוב; ״לא שילם״ — לא נאסף כלום.
// 2) ההתחשבנות (S — מהשרת, a._stl): אותו חישוב של ״החשבון בינינו״ — יתרה קודמת + נאסף בפועל אצל הגובה + העברות משליחים
//    − הוצאות שאושרו − הלוואות מכספי הגבייה − העברות לגובים אחרים − מסירות למנהל = יתרה סופית. כל תנועה נספרת פעם אחת.
import { num, r2, normStatus, ST_GOT, collKey, cleanColl } from './calc.js';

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
export const stlOf = (stl, name) => stl && Array.isArray(stl.list) ? stl.list.find(x => collKey(x.c) === collKey(cleanColl(name))) || null : null;
const sameP = (a, b) => collKey(a) === collKey(b);

// נטו סוף יום של הגובה (רק היום): נאסף + העברות משליחים − הוצאות − הלוואות מכספי הגבייה − העברות לאחרים − מה שמסר למנהל
export const dayNet = (S) => r2(S.after - (S.pre ? 0 : S.before));
export function finalLine(S, name) {
  const v = dayNet(S);
  if (Math.abs(v) < 0.005) return { cls: 'zero', head: 'סוף יום – ' + name + ': מאוזן', amt: 0 };
  if (v > 0) return { cls: 'pos', head: 'נשאר אצל ' + name + ' סוף יום', amt: v };
  return { cls: 'neg', head: name + ' צריך לקבל', amt: -v };
}

// תיבה קצרה מתחת לכל גובה: מה נאסף, מה יצא, וכמה נשאר אצלו סוף יום
export function settleHTML({ name, C, S }) {
  if (!S) return '';
  const F = finalLine(S, name), xs = (S.xs || []).filter(x => x.kind === 'exp' && !x.loan);
  const parts = ['נאסף ' + ils(r2(S.got + (S.trin || 0)))];
  if (S.exp) parts.push('הוצאות ' + ils(S.exp) + (xs.length ? ' <span class="stl-x">(' + xs.map(x => esc(x.n)).join(', ') + ')</span>' : ''));
  if (S.loan) parts.push('הלוואות ' + ils(S.loan));
  if (S.trout) parts.push('העביר לגובה אחר ' + ils(S.trout));
  if (S.hand) parts.push('מסר למנהל ' + ils(S.hand));
  let h = '<div class="stl-box stl-' + F.cls + '" data-stl="' + esc(name) + '"><div class="stl-l">' + parts.join(' · ') + '</div>';
  h += '<div class="stl-fin"><span class="stl-fh">' + esc(F.head) + '</span>' + (F.cls === 'zero' ? '' : ' <b class="stl-fa">' + ils(F.amt) + '</b>') + '</div>';
  const more = [];
  if (C && C.left > 0.004) more.push('נותר לגבות מלקוחות ' + ils(C.left) + ' (' + C.open + ')');
  if (!S.pre && Math.abs(S.before) > 0.004) more.push('עם יתרה מימים קודמים (' + ils(S.before) + '): ' + ils(S.after));
  if (more.length) h += '<div class="stl-m">' + more.join(' · ') + '</div>';
  return h + '</div>';
}

// סוף הדוח: לכל גובה כמה נשאר אצלו סוף יום, וסה״כ
export function settleSumHTML(items) {
  const L = items.filter(x => x.S);
  if (!L.length) return '';
  const rows = L.map(x => { const F = finalLine(x.S, x.name); return '<tr><td>' + esc(x.name) + '</td><td class="a stl-' + F.cls + 'c">' + (F.cls === 'neg' ? 'צריך לקבל ' : '') + ils(F.amt) + '</td></tr>'; }).join('');
  const tot = r2(L.reduce((t, x) => t + dayNet(x.S), 0));
  return '<section class="stl-sum"><table class="stl-st"><thead><tr><th>נשאר אצל כל גובה סוף יום</th><th class="a"></th></tr></thead><tbody>' + rows +
    '<tr class="stl-tot"><td>סה״כ</td><td class="a">' + ils(tot) + '</td></tr></tbody></table></section>';
}

export const SETTLE_CSS = `
.stl-box{break-inside:avoid;page-break-inside:avoid;border:2px solid #b8913f;border-radius:10px;margin:10px 0 14px;padding:8px 12px;background:#fff8ea;color:#14233a;direction:rtl;text-align:right}
.stl-box.stl-neg{border-color:#b42318;background:#fdeeee}.stl-box.stl-zero{border-color:#1f8a5a;background:#eaf7f0}
.stl-l{font-size:13.5px;line-height:1.6}.stl-l .num{font-weight:700}.stl-x{color:#5b6576;font-size:12px}
.stl-fin{margin-top:4px;font-size:16px;font-weight:800}.stl-fa{font-size:22px;font-weight:900}
.stl-pos .stl-fin{color:#7a4300}.stl-neg .stl-fin{color:#9b1c1c}.stl-zero .stl-fin{color:#14633f}
.stl-m{font-size:12px;color:#5b6576;margin-top:2px}
.stl-posc{color:#7a4300}.stl-negc{color:#b42318}.stl-zeroc{color:#14633f}
.stl-sum{break-inside:avoid;page-break-inside:avoid;margin:16px 0;direction:rtl;text-align:right}
.stl-st{width:100%;border-collapse:collapse;font-size:14px}.stl-st th{background:#1c3557;color:#fff;padding:6px 10px;text-align:right}.stl-st td{padding:6px 10px;border-bottom:1px solid #e6e9ef}.stl-st td.a{text-align:left;white-space:nowrap;font-weight:700}
.stl-st .stl-tot td{font-weight:900;border-top:2px solid #1c3557;background:#eef2f8}
`;
let cssOn = false;
export function settleCss() { if (cssOn || typeof document === 'undefined') return; cssOn = true; const s = document.createElement('style'); s.textContent = SETTLE_CSS; document.head.appendChild(s); }
// ספירת הלקוחות של חישוב calcWork (נשמרת על האובייקט — מחושבת פעם אחת)
export const custN = (c) => c._cs || (c._cs = custStats((c.rows || []).concat(c.sp || [])));
// בלוק הסיכום של גובה אחד + הטבלה המרכזת בסוף — לשימוש בכל הדוחות של איסוף יום
const realC = (n) => !!n && n !== 'ללא גובה' && n !== 'לשנות';
export const groupSettle = (acc, g, C) => realC(g.name) ? settleHTML({ name: g.name, date: acc.date, C: C || custN(g.calc), S: stlOf(acc._stl, g.name), mgr: (acc._stl && acc._stl.mgr) || 'המנהל' }) : '';
export const allSettle = (acc, gs, cOf) => acc._stl && (gs || []).filter(g => realC(g.name)).length > 1 ? settleSumHTML((gs || []).filter(g => realC(g.name)).map(g => ({ name: g.name, C: cOf ? cOf(g) : custN(g.calc), S: stlOf(acc._stl, g.name) })), acc._stl.mgr || 'המנהל') : '';

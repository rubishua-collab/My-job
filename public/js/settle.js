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

// מי חייב למי (הטקסט הסופי, דינמי לפי השמות)
export function finalLine(S, name, mgr) {
  const v = r2(S.after), self = sameP(name, mgr);
  if (Math.abs(v) < 0.005) return { cls: 'zero', head: 'החשבון סגור ומאוזן – 0 ₪', amt: 0, sub: '' };
  if (v > 0) return self ? { cls: 'pos', head: 'הכסף נמצא אצל ' + name, amt: v, sub: '' } : { cls: 'pos', head: 'נותר אצל ' + name + ' להעברה ל' + mgr, amt: v, sub: name + ' צריך להעביר ל' + mgr + ' ' + fmt(v) + ' ₪' };
  return self ? { cls: 'neg', head: 'יתרה שלילית אצל ' + name, amt: -v, sub: '' } : { cls: 'neg', head: mgr + ' צריך להעביר ל' + name, amt: -v, sub: mgr + ' צריך להעביר ל' + name + ' ' + fmt(-v) + ' ₪' };
}

// טבלת ״סיכום חשבון״ של גובה אחד. C = custStats של הלקוחות שלו; S = ההתחשבנות מהשרת (יכול להיות חסר — אז רק נתוני הלקוחות)
export function settleHTML({ name, date, C, S, mgr = 'המנהל' }) {
  const row = (l, v, cls = '') => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + l + '</td><td class="a">' + v + '</td></tr>';
  let h = '<div class="stl-box' + (S ? ' stl-' + finalLine(S, name, mgr).cls : '') + '" data-stl="' + esc(name) + '"><div class="stl-h"><b>סיכום חשבון – ' + esc(name) + '</b><span>' + esc(wday(date)) + ' ' + esc(dmy(date)) + '</span></div><table class="stl-t"><tbody>';
  h += row('סה״כ חובות שהועברו לגובה (' + C.n + ' לקוחות)', ils(C.due));
  h += row('נאסף בפועל מהלקוחות', ils(C.got));
  h += row('נותר לגבייה (' + C.open + ' לקוחות עם יתרה פתוחה)', ils(C.left));
  h += row('שילמו במלואם · שילמו חלקית · לא שילמו', '<span class="num">' + C.full + ' · ' + C.part + ' · ' + C.none + '</span>', 'stl-cnt');
  if (S) {
    h += '<tr class="stl-sep"><td colspan="2">התחשבנות</td></tr>';
    h += S.pre ? row('יתרה קודמת', '<span class="small">לא נכללת (לפני תחילת ״החשבון בינינו״)</span>') : row('יתרה קודמת', ils(S.before));
    h += row('+ נאסף בפועל אצל ' + esc(name), ils(S.got));
    if (Math.abs(r2(S.got - C.got)) > 0.004) h += '<tr class="stl-note"><td colspan="2">' + (S.got > C.got ? 'כולל גביות ש' + esc(name) + ' אסף עבור גובים אחרים' : 'חלק מהלקוחות של ' + esc(name) + ' נגבו ע״י גובה אחר — הכסף נספר אצל מי שאסף') + '</td></tr>';
    if (S.trin) h += row('+ העברות משליחים', ils(S.trin));
    const xs = (S.xs || []).filter(x => x.kind === 'exp' && !x.loan);
    h += row('− הוצאות (' + xs.length + ')', ils(S.exp));
    if (xs.length) h += '<tr class="stl-items"><td colspan="2">' + xs.map(x => esc(x.n) + ' ' + ils(x.a)).join(' · ') + '</td></tr>';
    h += row('− הלוואות שחולקו מכספי הגבייה', ils(S.loan));
    if (S.trout) h += row('− העברות לגובים אחרים', ils(S.trout));
    h += row('− הועבר למנהל', ils(S.hand));
    const info = [S.xmgr ? 'הוצאות ששילם המנהל ' + fmt(S.xmgr) + ' ₪' : '', S.loanMgr ? 'הלוואות מכספי המנהל ' + fmt(S.loanMgr) + ' ₪' : '', S.xpend ? 'הוצאות שממתינות לאישור ' + fmt(S.xpend) + ' ₪' : '', S.hpend ? 'מסירות שממתינות לאישור ' + fmt(S.hpend) + ' ₪' : ''].filter(Boolean);
    if (info.length) h += '<tr class="stl-note"><td colspan="2">לא מנוכים: ' + info.join(' · ') + '</td></tr>';
    h += row('= יתרה סופית להתחשבנות', ils(S.after), 'stl-tot');
  }
  h += '</tbody></table>';
  if (S) { const F = finalLine(S, name, mgr); h += '<div class="stl-fin stl-' + F.cls + '"><div class="stl-fh">' + esc(F.head) + '</div>' + (F.cls === 'zero' ? '' : '<div class="stl-fa">' + ils(F.amt) + '</div>') + (F.sub ? '<div class="stl-fs">' + esc(F.sub) + '</div>' : '') + '</div>'; }
  else h += '<div class="stl-fin stl-zero"><div class="stl-fs">ההתחשבנות (הוצאות, הלוואות ומסירות) תוצג אחרי טעינה מהשרת</div></div>';
  return h + '</div>';
}

// טבלה מרכזת לכל הגובים (סוף הדוח)
export function settleSumHTML(items, mgr = 'המנהל') {
  const L = items.filter(x => x.S);
  if (!L.length) return '';
  const T = (f) => r2(L.reduce((t, x) => t + num(f(x)), 0));
  const rows = L.map(x => { const F = finalLine(x.S, x.name, mgr); return '<tr><td>' + esc(x.name) + '</td><td class="a">' + ils(x.S.got) + '</td><td class="a">' + ils(x.S.exp) + '</td><td class="a">' + ils(x.S.loan) + '</td><td class="a">' + ils(x.S.hand) + '</td><td class="a stl-' + F.cls + 'c">' + ils(x.S.after) + '</td></tr>'; }).join('');
  const atColl = T(x => sameP(x.name, mgr) ? 0 : Math.max(0, x.S.after)), owe = T(x => sameP(x.name, mgr) ? 0 : Math.max(0, -x.S.after));
  const net = T(x => x.S.after);
  return '<section class="stl-sum"><h3 class="stl-sh">סיכום התחשבנות — כל הגובים</h3><table class="stl-st"><thead><tr><th>גובה</th><th class="a">נאסף בפועל</th><th class="a">הוצאות</th><th class="a">הלוואות</th><th class="a">הועבר למנהל</th><th class="a">יתרה סופית</th></tr></thead><tbody>' + rows + '</tbody></table>' +
    '<table class="stl-t stl-tt"><tbody>' +
    '<tr><td>סה״כ נאסף מכל הגובים</td><td class="a">' + ils(T(x => x.S.got)) + '</td></tr>' +
    '<tr><td>סה״כ הוצאות</td><td class="a">' + ils(T(x => x.S.exp)) + '</td></tr>' +
    '<tr><td>סה״כ הלוואות שחולקו מכספי הגבייה</td><td class="a">' + ils(T(x => x.S.loan)) + '</td></tr>' +
    '<tr><td>סה״כ התקבל אצל המנהל</td><td class="a">' + ils(T(x => x.S.hand)) + '</td></tr>' +
    '<tr><td>סה״כ כסף שעדיין נמצא אצל הגובים</td><td class="a">' + ils(atColl) + '</td></tr>' +
    (owe ? '<tr><td>סה״כ ש' + esc(mgr) + ' צריך להעביר לגובים</td><td class="a">' + ils(owe) + '</td></tr>' : '') +
    '<tr><td>סה״כ יתרות פתוחות לגבייה מלקוחות</td><td class="a">' + ils(T(x => x.C.left)) + '</td></tr>' +
    '<tr class="stl-tot"><td>סיכום התחשבנות סופי נטו</td><td class="a">' + ils(net) + '</td></tr></tbody></table></section>';
}

export const SETTLE_CSS = `
.stl-box{break-inside:avoid;page-break-inside:avoid;border:2px solid #1c3557;border-radius:12px;margin:12px 0 18px;overflow:hidden;background:#fff;color:#14233a;direction:rtl;text-align:right}
.stl-h{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 10px;background:#1c3557;color:#fff;padding:8px 12px;font-size:15px}.stl-h span{opacity:.85;font-size:13px}
.stl-t{width:100%;border-collapse:collapse;font-size:13.5px}.stl-t td{padding:5px 12px;border-bottom:1px solid #e6e9ef}.stl-t td.a{text-align:left;white-space:nowrap;font-weight:700}
.stl-sep td{background:#f1f4f8;font-weight:800;color:#1c3557}.stl-note td,.stl-items td{font-size:12px;color:#5b6576;background:#fafbfc}.stl-items td .num{font-weight:700;color:#14233a}
.stl-tot td{font-weight:800;background:#eef2f8;border-top:2px solid #1c3557}
.stl-fin{text-align:center;padding:10px 12px 12px;border-top:3px double #1c3557}.stl-fh{font-weight:800;font-size:17px}.stl-fa{font-weight:900;font-size:28px;line-height:1.25}.stl-fs{font-size:13px;font-weight:700;margin-top:2px}
.stl-fin.stl-pos{background:#fff5e0;color:#7a4300}.stl-fin.stl-neg{background:#fdeaea;color:#9b1c1c}.stl-fin.stl-zero{background:#e8f6ee;color:#14633f}
.stl-box.stl-pos{border-color:#b8913f}.stl-box.stl-neg{border-color:#b42318}.stl-box.stl-zero{border-color:#1f8a5a}
.stl-posc{color:#7a4300}.stl-negc{color:#b42318}.stl-zeroc{color:#14633f}
.stl-sum{break-inside:avoid;page-break-inside:avoid;margin:18px 0;direction:rtl;text-align:right}.stl-sh{margin:0 0 6px;font-size:17px;color:#1c3557}
.stl-st{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:8px}.stl-st th{background:#1c3557;color:#fff;padding:6px 8px;text-align:right}.stl-st th.a,.stl-st td.a{text-align:left;white-space:nowrap}.stl-st td{padding:5px 8px;border-bottom:1px solid #e6e9ef}
.stl-tt{border:2px solid #1c3557;border-radius:10px}
@media (max-width:520px){.stl-st{font-size:12px}.stl-st th,.stl-st td{padding:4px 5px}.stl-fa{font-size:24px}}
`;
let cssOn = false;
export function settleCss() { if (cssOn || typeof document === 'undefined') return; cssOn = true; const s = document.createElement('style'); s.textContent = SETTLE_CSS; document.head.appendChild(s); }
// ספירת הלקוחות של חישוב calcWork (נשמרת על האובייקט — מחושבת פעם אחת)
export const custN = (c) => c._cs || (c._cs = custStats((c.rows || []).concat(c.sp || [])));
// בלוק הסיכום של גובה אחד + הטבלה המרכזת בסוף — לשימוש בכל הדוחות של איסוף יום
const realC = (n) => !!n && n !== 'ללא גובה' && n !== 'לשנות';
export const groupSettle = (acc, g, C) => realC(g.name) ? settleHTML({ name: g.name, date: acc.date, C: C || custN(g.calc), S: stlOf(acc._stl, g.name), mgr: (acc._stl && acc._stl.mgr) || 'המנהל' }) : '';
export const allSettle = (acc, gs, cOf) => acc._stl && (gs || []).filter(g => realC(g.name)).length > 1 ? settleSumHTML((gs || []).filter(g => realC(g.name)).map(g => ({ name: g.name, C: cOf ? cOf(g) : custN(g.calc), S: stlOf(acc._stl, g.name) })), acc._stl.mgr || 'המנהל') : '';

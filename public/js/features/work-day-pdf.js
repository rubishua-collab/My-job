// ״PDF לוואטסאפ״ בתחתית איסוף יום — דוח האיסוף הכללי של היום, לכל הגובים יחד (גם כשהמסך מסונן לגובה אחד).
// בכל לחיצה הדוח נבנה מחדש מהנתונים האחרונים שנשמרו בשרת. לכל גובה: הלקוחות לפי השעה המעודכנת; בכל שורה — שעה, מצב,
// סכום צפוי ונגבה בפועל; גבייה שבוצעה מסומנת ✓ וקו דק (השורה נשארת קריאה). הסיכומים — לפי מה שנגבה בפועל (כולל חלקי וביטולים).
import { num, r2, cleanColl, collKey, normStatus, normTime, timeMin, wExpList, ST_GOT, ST_NOT, ST_PASS, ST_NA } from '../calc.js';
import { esc } from '../ui.js';
import { loansGivenHTML, RSEAL, fmt } from './work-tools-lib.js';
import { custStats, groupSettle, allSettle } from '../settle.js';

const NOC = 'ללא גובה';
const money = (n) => '<span class="num' + (n < 0 ? ' neg' : '') + '">' + fmt(n) + ' ₪</span>';
const dmy = (d) => String(d || '').split('-').reverse().join('.');
const wday = (iso) => { try { return new Date(iso + 'T12:00:00').toLocaleDateString('he-IL', { weekday: 'long' }); } catch { return ''; } };
export const gotOf = (e) => normStatus(e.s) === ST_GOT ? (e.ga != null && e.ga !== '' ? r2(num(e.ga)) : r2(num(e.a))) : 0;
const stOf = (e) => { const s = normStatus(e.s); if (s === ST_GOT) { const g = gotOf(e), a = r2(num(e.a)); return g < a ? ['נגבה חלקית', 'part'] : g > a ? ['נגבה יותר', 'got'] : ['נאסף', 'got']; } if (s === ST_NOT) return [ST_NOT, 'hard']; if (s === ST_PASS) return [ST_PASS, 'pass']; if (s === ST_NA) return [ST_NA, 'na']; return ['ממתין', 'wait']; };

// קבוצות לפי גובה; בתוך כל גובה — לפי שעה (בלי שעה — בסוף), ואותה שעה — לפי הסדר ברשימה
export function dayGroups(acc) {
  const es = (acc.entries || []).filter(e => e && (e.n || num(e.a)));
  const xs = wExpList(acc), G = new Map();
  const g = (c) => { const k = collKey(c) || '~'; if (!G.has(k)) G.set(k, { name: c || NOC, rows: [], x: [] }); return G.get(k); };
  es.forEach((e, i) => g(cleanColl(e.c)).rows.push({ e, i }));
  xs.forEach(x => g(cleanColl(x.c)).x.push(x));
  const out = [...G.values()].map(G1 => {
    G1.rows.sort((p, q) => { const a = normTime(p.e.t) ? timeMin(normTime(p.e.t)) : 1e9, b = normTime(q.e.t) ? timeMin(normTime(q.e.t)) : 1e9; return a - b || p.i - q.i; });
    const exp = r2(G1.rows.reduce((s, r) => s + num(r.e.a), 0)), got = r2(G1.rows.reduce((s, r) => s + gotOf(r.e), 0)), xp = r2(G1.x.reduce((s, x) => s + num(x.a), 0));
    const left = r2(G1.rows.reduce((s, r) => s + Math.max(0, num(r.e.a) - gotOf(r.e)), 0)), over = r2(G1.rows.reduce((s, r) => s + Math.max(0, gotOf(r.e) - num(r.e.a)), 0));
    return { ...G1, exp, got, left, over, xp, net: r2(got - xp), nGot: G1.rows.filter(r => gotOf(r.e) > 0).length };
  });
  return out.sort((p, q) => (p.name === NOC) - (q.name === NOC) || p.name.localeCompare(q.name, 'he'));
}

export function dayReportHTML(acc, { at = Date.now(), stale = '' } = {}) {
  const gs = dayGroups(acc);
  const T = gs.reduce((t, g) => ({ exp: t.exp + g.exp, got: t.got + g.got, xp: t.xp + g.xp, left: t.left + g.left, over: t.over + g.over, n: t.n + g.rows.length, nGot: t.nGot + g.nGot }), { exp: 0, got: 0, xp: 0, left: 0, over: 0, n: 0, nGot: 0 });
  T.exp = r2(T.exp); T.got = r2(T.got); T.xp = r2(T.xp); T.left = r2(T.left); T.over = r2(T.over); T.net = r2(T.got - T.xp);
  const made = new Date(at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  let h = '<header class="rhead">' + RSEAL + '<div class="rht"><span class="rbrand">יומן חשבון בוקר</span><h2 class="rtitle">דוח איסוף יומי · כל הגובים</h2>' +
    '<div class="rsub">תאריך הדוח: ' + esc(wday(acc.date)) + ' ' + esc(dmy(acc.date)) + ' · הופק: <span class="num">' + esc(made) + '</span></div></div></header>';
  if (stale) h += '<p class="dr-stale">' + esc(stale) + '</p>';
  const tbl = (g) => {
    const rows = g.rows.map(({ e }, i) => {
      const got = gotOf(e), [st, cls] = stOf(e), done = got > 0;
      return '<tr' + (done ? ' class="done"' : '') + '><td class="ix">' + (i + 1) + '</td><td class="t"><span class="num">' + esc(normTime(e.t) || '—') + '</span></td>' +
        '<td>' + (done ? '<b class="okv">✓</b> ' : '') + esc(e.n || '') + (e.cn ? '<div class="rnotes">הערה לגובה: ' + esc(e.cn) + '</div>' : '') + '</td><td><span class="stl ' + cls + '">' + esc(st) + '</span></td>' +
        '<td class="a">' + money(r2(num(e.a))) + '</td><td class="a">' + (done ? money(got) : '<span class="num">—</span>') + (got > r2(num(e.a)) ? '<div class="dr-ov">מעבר למתוכנן ' + money(r2(got - num(e.a))) + '</div>' : '') + '</td></tr>';
    }).join('');
    let foot = '<tr class="tot"><td></td><td colspan="3">סה״כ ' + esc(g.name) + ' (' + g.rows.length + ' לקוחות · ' + g.nGot + ' נגבו)</td><td class="a">' + money(g.exp) + '</td><td class="a">' + money(g.got) + '</td></tr>' +
      '<tr class="tot2"><td></td><td colspan="4">נשאר לגבייה</td><td class="a">' + money(g.left) + '</td></tr>' +
      (g.over ? '<tr class="tot2"><td></td><td colspan="4">מתוכם שולם מעבר למתוכנן</td><td class="a">' + money(g.over) + '</td></tr>' : '');
    if (g.x.length) foot += '<tr class="tot2"><td></td><td colspan="4">הוצאות (' + g.x.map(x => esc(x.n) + ' ' + fmt(x.a)).join(' · ') + ')</td><td class="a">' + money(g.xp) + '</td></tr>' +
      '<tr class="tot2"><td></td><td colspan="4">נטו למסירה (נגבה בפועל פחות הוצאות)</td><td class="a">' + money(g.net) + '</td></tr>';
    return '<table class="rt dr"><thead><tr><th class="ix">#</th><th>שעה</th><th>לקוח</th><th>מצב</th><th class="a">צפוי</th><th class="a">נגבה בפועל</th></tr></thead><tbody>' + rows + '</tbody><tfoot>' + foot + '</tfoot></table>';
  };
  h += gs.map(g => '<section class="cblock"><div class="cband"><span>' + esc(g.name) + '</span><span class="cbs">נגבה ' + money(g.got) + ' מתוך ' + money(g.exp) + '</span></div>' + tbl(g) + groupSettle(acc, g, custStats(g.rows.map(r => r.e))) + '</section>').join('');
  h += '<section class="rs"><h3 class="rh">סיכום היום — כל הגובים</h3><table class="rt"><tbody>' +
    '<tr class="tot"><td>צפוי (' + T.n + ' לקוחות)</td><td class="a">' + money(T.exp) + '</td></tr>' +
    '<tr class="tot2"><td>נגבה בפועל (' + T.nGot + ' לקוחות, כולל גבייה חלקית)</td><td class="a">' + money(T.got) + '</td></tr>' +
    '<tr class="tot2"><td>נשאר לגבייה</td><td class="a">' + money(T.left) + '</td></tr>' +
    (T.over ? '<tr class="tot2"><td>מתוכם שולם מעבר למתוכנן</td><td class="a">' + money(T.over) + '</td></tr>' : '') +
    (T.xp ? '<tr class="tot2"><td>סה״כ הוצאות (' + gs.reduce((n, g) => n + g.x.length, 0) + ')</td><td class="a">' + money(T.xp) + '</td></tr><tr class="tot2"><td>נטו למסירה</td><td class="a">' + money(T.net) + '</td></tr>' : '') +
    '</tbody></table></section>';
  h += allSettle(acc, gs, g => custStats(g.rows.map(r => r.e))); // טבלה מרכזת לכל הגובים
  h += loansGivenHTML(acc.loans);
  return h;
}
export function dayReportText(acc, at = Date.now()) {
  const gs = dayGroups(acc), made = new Date(at).toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
  const L = ['*דוח איסוף יומי — ' + dmy(acc.date) + '*', 'הופק ב-' + made];
  let exp = 0, got = 0, left = 0; gs.forEach(g => { exp += g.exp; got += g.got; left += g.left; L.push(g.name + ': נגבה ' + fmt(g.got) + ' ₪ מתוך ' + fmt(g.exp) + ' ₪ · נשאר ' + fmt(g.left) + ' ₪'); });
  L.push('', '*סה״כ: נגבה ' + fmt(r2(got)) + ' ₪ מתוך ' + fmt(r2(exp)) + ' ₪ · נשאר ' + fmt(r2(left)) + ' ₪*');
  return L.join('\n');
}
export const DR_CSS = `.wt-rep .dr-ov{font-size:11.5px;font-weight:700;color:#14573f;white-space:nowrap}.wt-rep .rt.dr td.t{white-space:nowrap;font-weight:700}.wt-rep .rt .stl.wait{background:#eef1f5;color:#4b5565}.wt-rep .dr-stale{background:#fff4e0;color:#8a4b00;border-radius:6px;padding:6px 10px;font-weight:700;margin:10px 0 0}`;

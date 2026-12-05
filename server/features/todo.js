// ״לטיפול״: כל מה שדורש החלטה או בדיקה של המנהל לפני סגירת היום — במקום אחד, וכל פריט מוביל לרשומה המדויקת.
// קריאה בלבד: לא משנה נתונים ולא מחשב מחדש סכומים. הסכומים לכל גובה — אותם כללים כמו בדף ״איסוף כללי״
// (צפוי, נאסף בפועל כולל חלקי, נשאר, הוצאות, נטו למסירה = נאסף פחות הוצאות).
import { num, r2, normStatus, cleanColl, collKey, ST_GOT, ST_NOT, ST_NA } from '../../public/js/calc.js';
import { todayIL } from '../clock.js';

const NOC = 'ללא גובה';
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));

export async function register(ctx) {
  const { r, need, can, db, listDocs, err } = ctx;
  const hhIL = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
  const hasCev = () => { try { db.prepare('SELECT 1 FROM cev LIMIT 1').get(); return true; } catch { return false; } };

  r.get('/api/todo', (req, res, { user, q }) => {
    need(can.finance(user));
    const date = q.get('date') || todayIL(); if (!okDate(date)) throw err(400, 'תאריך לא תקין');
    const works = listDocs('accounts').filter(d => d.data && d.data.kind === 'work' && d.data.date === date);
    const rows = { partial: [], over: [], notGot: [], noAns: [], noColl: [], open: [] };
    const C = new Map(); const col = (c) => { const n = cleanColl(c) || NOC, k = collKey(n) || '~'; if (!C.has(k)) C.set(k, { c: n, n: 0, exp: 0, got: 0, left: 0, xp: 0, nGot: 0, open: 0 }); return C.get(k); };
    for (const W of works) {
      for (const e of (W.data.entries || [])) {
        if (!e || !e._k) continue;
        const s = normStatus(e.s), a = r2(num(e.a)), got = s === ST_GOT ? (e.ga != null && e.ga !== '' ? r2(num(e.ga)) : a) : 0;
        const it = { work: W.id, key: e._k, n: e.n || '', c: cleanColl(e.c) || '', t: e.t || '', a, got, s: s || '' };
        const G = col(e.c); G.n++; G.exp = r2(G.exp + a); G.got = r2(G.got + got); G.left = r2(G.left + Math.max(0, a - got)); if (s === ST_GOT) G.nGot++; else G.open++;
        if (!cleanColl(e.c)) rows.noColl.push(it);
        if (s === ST_GOT && got < a) rows.partial.push({ ...it, rest: r2(a - got) });
        else if (s === ST_GOT && got > a) rows.over.push({ ...it, extra: r2(got - a) });
        else if (s === ST_NOT) rows.notGot.push(it);
        else if (s === ST_NA) rows.noAns.push(it);
        else if (s !== ST_GOT) rows.open.push(it);
      }
      for (const x of (W.data.expenses || [])) { if (!x) continue; const G = col(x.c); G.xp = r2(G.xp + r2(num(x.a))); }
    }
    const colls = [...C.values()].map(G => ({ ...G, net: r2(G.got - G.xp) })).sort((p, q2) => (p.c === NOC) - (q2.c === NOC) || p.c.localeCompare(q2.c, 'he'));
    // עדכוני גובים שטרם נבדקו + בקשות פתוחות; ״נערך שוב אחרי בדקתי״ = לפני העדכון הזה כבר נבדק עדכון של אותה שורה
    let cev = [];
    if (hasCev()) {
      const ids = works.map(w => w.id); const inW = ids.length ? ` OR work IN (${ids.map(() => '?').join(',')})` : '';
      const L = db.prepare(`SELECT * FROM cev WHERE (date=?${inW}) AND (seen=0 OR status='pending') AND kind NOT IN ('approve','reject','xok','xno','delok','delno') ORDER BY id ASC`).all(date, ...ids);
      const prevSeen = db.prepare(`SELECT seen_by, seen_at, at FROM cev WHERE work=? AND key=? AND id<? AND seen=1 AND kind NOT IN ('approve','reject','xok','xno','delok','delno','time') ORDER BY id DESC LIMIT 1`);
      cev = L.map(x => { const p = prevSeen.get(x.work, x.key, x.id);
        return { id: x.id, hh: hhIL(x.at), at: x.at, work: x.work, key: x.key, c: x.c || '', n: x.n || '', kind: x.kind, text: x.text || '', status: x.status || '', seen: !!x.seen,
          reEdit: p && p.seen_at && p.seen_at < x.at ? { by: p.seen_by || '', hh: hhIL(p.seen_at) } : null }; });
    }
    const T = colls.reduce((t, G) => ({ exp: r2(t.exp + G.exp), got: r2(t.got + G.got), left: r2(t.left + G.left), xp: r2(t.xp + G.xp), n: t.n + G.n, nGot: t.nGot + G.nGot }), { exp: 0, got: 0, left: 0, xp: 0, n: 0, nGot: 0 });
    T.net = r2(T.got - T.xp);
    const count = cev.length + rows.partial.length + rows.over.length + rows.notGot.length + rows.noAns.length + rows.noColl.length;
    return { date, works: works.map(w => ({ id: w.id, title: w.data.title || '' })), cev, rows, colls, total: T, count };
  });
}

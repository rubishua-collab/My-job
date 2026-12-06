// עדכונים לגובה על שינויים של המנהל בדף הגבייה שלו: כל שמירה של רשימת איסוף (מכל מסך — איסוף יום, עריכה, הדף הכללי)
// מושווית לגרסה הקודמת; לכל גובה שהשינוי נוגע אליו נשמר עדכון אחד (כל הפרטים של אותה שמירה), נשלחת התראת Push
// לטלפון שלו (אם הפעיל), והדף שלו מציג אותו מיד. ״ראיתי״ של הגובה נשמר ומוצג למנהל. שמירה בלי שינוי — בלי עדכון.
import { putHooks } from '../db.js';
import { todayIL } from '../clock.js';
import { cleanColl, collKey, normStatus, normTime, r2, num } from '../../public/js/calc.js';

const F = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
const hhIL = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
const gotOf = (e) => normStatus(e.s) === 'נאסף' ? (e.ga != null && e.ga !== '' ? r2(num(e.ga)) : r2(num(e.a))) : 0;
const stLabel = (e) => { const s = normStatus(e.s) || ''; if (s !== 'נאסף') return s || 'ממתין'; const g = gotOf(e), a = r2(num(e.a)); return g < a ? `נגבה חלקית (${F(g)})` : g > a ? `נגבה יותר (${F(g)})` : 'נאסף'; };
// השדות שמשפיעים על הדף של הגובה: [מפתח, שם, הצגה]
const FIELDS = [['n', 'שם הלקוח', v => v || '—'], ['t', 'השעה', v => normTime(v) || '—'], ['a', 'הסכום', v => F(v)], ['p', 'הטלפון', v => v || '—'], ['addr', 'הכתובת', v => v || '—'], ['nt', 'ההערה', v => v || '—'], ['h', 'הקושי', v => v || '—'], ['pmt', 'אמצעי התשלום', v => v || '—'], ['cn', 'ההערה לגובה', v => v || '—']];
const same = (k, x, y) => k === 'a' ? r2(num(x)) === r2(num(y)) : k === 't' ? (normTime(x) || '') === (normTime(y) || '') : String(x ?? '').trim() === String(y ?? '').trim();
const joinHe = (parts) => parts.length < 2 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' ו' + parts[parts.length - 1];
const real = (e) => e && (e.n || num(e.a));

export async function register(ctx) {
  const { r, need, can, db, listDocs, now } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS mev(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, date TEXT, work TEXT, c TEXT, ck TEXT, keys TEXT, text TEXT, items TEXT, seen INTEGER DEFAULT 0, seen_at INTEGER, by TEXT)`);
  const row = (x) => ({ id: x.id, at: x.at, hh: hhIL(x.at), date: x.date, work: x.work, c: x.c, keys: JSON.parse(x.keys || '[]'), text: x.text, items: JSON.parse(x.items || '[]'), seen: !!x.seen, seenAt: x.seen_at || null, seenHH: x.seen_at ? hhIL(x.seen_at) : '', by: x.by || '' });
  ctx.mevRow = row;
  // הדף של הגובה ״לאותו יום״: רשימת היום, או רשימה שכבר נשלח ממנה קישור לגובה
  const relevant = (date, work) => date === todayIL() || listDocs('clinks').some(x => x.data && !x.data.perm && x.data.work === work);

  putHooks.push((col, id, before, after, user) => {
    if (col !== 'accounts' || !before || !after || after.kind !== 'work' || before.kind !== 'work') return;
    if (!user || String(user.id || '').startsWith('clink:') || user.id === 'system') return; // שינוי של הגובה עצמו — לא מתריעים לו
    if (!relevant(after.date, id)) return;
    const per = new Map();
    const add = (c, key, n, text, kind) => { const ck = collKey(c); if (!ck) return; if (!per.has(ck)) per.set(ck, { c, items: [] }); per.get(ck).items.push({ key, n: n || '', kind, text }); };
    const B = new Map((before.entries || []).filter(real).map(e => [e._k, e])), A = new Map((after.entries || []).filter(real).map(e => [e._k, e]));
    // העברה של לקוח שנגבה חלקית: החלק שנגבה נשאר שורה ״נאסף״ חדשה אצל הגובה הקודם (אותה קבוצת dg) — הודעה אחת ברורה במקום ״הוסר״ + ״נוסף״
    const newGot = [...A.values()].filter(x => !B.has(x._k) && x.dg && normStatus(x.s) === 'נאסף'), skip = new Set();
    for (const k of new Set([...B.keys(), ...A.keys()])) {
      if (skip.has(k)) continue;
      const b = B.get(k), a = A.get(k), cb = b ? cleanColl(b.c) : '', ca = a ? cleanColl(a.c) : '', moved = b && a && collKey(cb) !== collKey(ca);
      const kept = moved && a.dg ? newGot.find(x => x.dg === a.dg && collKey(cleanColl(x.c)) === collKey(cb)) : null;
      if (kept) { skip.add(kept._k); add(cb, k, b.n, `היתרה של ${b.n} (${F(a.a)}) הועברה ל${ca}. ${F(gotOf(kept))} שגבית נשארים בחשבון שלך.`, 'removed'); }
      else if (b && cb && (!a || moved)) add(cb, k, b.n, `האיסוף של ${b.n} הוסר מהדף שלך${moved ? ` (הועבר ל${ca || 'גובה אחר'})` : ''} — ${F(b.a)}${normTime(b.t) ? ', ' + normTime(b.t) : ''}.`, 'removed');
      if (a && ca && (!b || moved)) add(ca, k, a.n, `נוסף לך איסוף: ${a.n} — ${F(a.a)}${normTime(a.t) ? ', ' + normTime(a.t) : ''}.`, 'added');
      if (a && b && !moved && ca) {
        const parts = FIELDS.filter(([f]) => !same(f, b[f], a[f])).map(([f, nm, fmt]) => `${nm} ${['t', 'addr', 'nt', 'cn'].includes(f) ? 'השתנתה' : 'השתנה'} מ־${fmt(b[f])} ל־${fmt(a[f])}`);
        if (stLabel(b) !== stLabel(a)) parts.push(`סטטוס הגבייה השתנה מ־${stLabel(b)} ל־${stLabel(a)}`);
        if (parts.length) add(ca, k, a.n, `המנהל עדכן את האיסוף של ${a.n}. ${joinHe(parts)}.`, 'changed');
      }
    }
    // הוצאות של הגובה באותו דף
    const XB = new Map((before.expenses || []).filter(x => x && (x.n || num(x.a))).map(x => [x._k, x])), XA = new Map((after.expenses || []).filter(x => x && (x.n || num(x.a))).map(x => [x._k, x]));
    for (const k of new Set([...XB.keys(), ...XA.keys()])) {
      const b = XB.get(k), a = XA.get(k);
      if (b && !a) add(cleanColl(b.c), k, b.n, `המנהל הסיר את ההוצאה ${b.n} (${F(b.a)}).`, 'xremoved');
      else if (a && !b) add(cleanColl(a.c), k, a.n, `המנהל הוסיף לך הוצאה: ${a.n} — ${F(a.a)}.`, 'xadded');
      else if (a && b) {
        if (collKey(cleanColl(a.c)) !== collKey(cleanColl(b.c))) { add(cleanColl(b.c), k, b.n, `ההוצאה ${b.n} (${F(b.a)}) הוסרה מהדף שלך.`, 'xremoved'); add(cleanColl(a.c), k, a.n, `נוספה לך הוצאה: ${a.n} — ${F(a.a)}.`, 'xadded'); continue; }
        const parts = []; if (!same('a', b.a, a.a)) parts.push(`הסכום השתנה מ־${F(b.a)} ל־${F(a.a)}`); if (!same('n', b.n, a.n)) parts.push(`התיאור השתנה מ־${b.n} ל־${a.n}`); if (!same('t', b.t, a.t)) parts.push(`השעה השתנתה מ־${b.t || '—'} ל־${a.t || '—'}`);
        if (parts.length) add(cleanColl(a.c), k, a.n, `המנהל עדכן את ההוצאה ${b.n}. ${joinHe(parts)}.`, 'xchanged');
      }
    }
    if (!per.size) return; // שמירה בלי שינוי בדף של אף גובה
    const t = now(), ins = db.prepare('INSERT INTO mev(at,date,work,c,ck,keys,text,items,by) VALUES(?,?,?,?,?,?,?,?,?)');
    for (const [ck, G] of per) {
      const text = G.items.map(x => x.text).join(' ');
      const rid = ins.run(t, after.date, id, G.c, ck, JSON.stringify(G.items.map(x => x.key)), text, JSON.stringify(G.items), user.name || '').lastInsertRowid;
      setImmediate(() => { // אחרי השמירה: עדכון חי לדף הגובה, והתראה לטלפון שלו
        try { ctx.bus.emit('change', { col: 'mev', id: String(rid), ck, work: id }); } catch { /* */ }
        try { if (ctx.pushToCollector) { const tok = ctx.collPermFor ? ctx.collPermFor(G.c) : ''; ctx.pushToCollector(ck, { title: 'חשבון בוקר', body: 'יש עדכון בדף הגבייה שלך', url: '/coll.html?k=' + encodeURIComponent(tok) + '&mev=' + rid, tag: 'mev' + rid }); } } catch (e) { console.error('push', e); }
      });
    }
  });

  // המנהל: העדכונים שנשלחו לגובים ברשימה הזו ומצב ״ראיתי״
  r.get('/api/mev', (req, res, { user, q }) => { need(can.finance(user)); return db.prepare('SELECT * FROM mev WHERE work=? ORDER BY id DESC LIMIT 300').all(q.get('work') || '').map(row); });
}

// ״ניהול גובים בדף היומי״ (איסוף כללי): אילו גובים מקבלים כרטיסייה בדף, באיזה סדר, ומי מוסתר להיום בלבד.
// נשמר במסמך settings/coll_page — מסונכרן לכל המכשירים בערוץ העדכונים. בעל התוכנה בלבד משנה; מנהלים רק קוראים (לסדר).
// כלל הכסף: גובה שיש לו היום לקוחות, גביות או הוצאות — הכרטיסייה שלו מוצגת תמיד (גם אם הוסר), כדי שאף סכום לא ייעלם מהדף.
// ההגדרה משפיעה רק על התצוגה. שום שורה, גבייה, הוצאה או היסטוריה לא נמחקת, ושום גובה לא נמחק ממאגר התוכנה.
//   list — הגובים שבדף, לפי הסדר (שם). day — { תאריך: [מפתחות גובים מוסתרים להיום] }.
import { cleanColl, collKey, CHANGE, NOC_SP, num, r2, normStatus, ST_GOT } from '../../public/js/calc.js';
import { knownCollectors } from '../data.js';
import { todayIL } from '../clock.js';

const ID = 'coll_page', ISO = /^\d{4}-\d{2}-\d{2}$/;
const DROP = ['אושר 2', 'אתר']; // בקשת בעל התוכנה: לא בדף היומי (נשארים במאגר ובכל החשבונות)

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, once, now, logAudit } = ctx;
  const owner = (u) => need(u && u.role === 'owner', 'רק בעל התוכנה יכול לנהל את הגובים בדף היומי');
  const bad = (c) => !c || c === CHANGE || c === NOC_SP || c === 'ללא גובה';
  // ברירת המחדל (פעם אחת, כשאין עדיין הגדרה): הגובים הפעילים שעבדו באיסוף היומי ב-14 הימים האחרונים, בלי ״אושר 2״ ו״אתר״
  const initial = () => {
    const act = new Map(knownCollectors().map(c => [collKey(c), c])), from = new Date(Date.parse(todayIL() + 'T12:00:00Z') - 14 * 864e5).toISOString().slice(0, 10), seen = new Map();
    for (const a of listDocs('accounts')) { if (a.deleted || a.data.kind !== 'work' || !(a.data.date >= from)) continue; for (const e of a.data.entries || []) { const c = cleanColl(e && e.c), k = collKey(c); if (!bad(c) && act.has(k)) seen.set(k, act.get(k)); } }
    const drop = new Set(DROP.map(collKey));
    return [...seen.entries()].filter(([k]) => !drop.has(k)).map(([, c]) => c).sort((a, b) => a.localeCompare(b, 'he'));
  };
  const cfg = (user) => {
    const d = getDoc('settings', ID);
    if (d && !d.deleted) return { list: Array.isArray(d.data.list) ? d.data.list : [], day: d.data.day || {}, version: d.version };
    const data = { list: initial(), day: {}, at: now(), init: 1 };
    const out = putDoc('settings', ID, data, { user, action: 'ניהול גובים בדף היומי', note: 'הגדרה ראשונה: ' + data.list.join(', ') + ' (בלי ' + DROP.join(', ') + ')' });
    return { list: data.list, day: {}, version: out.version };
  };
  const pub = (C, date) => ({ list: C.list, hidden: (C.day[date] || []), version: C.version });

  r.get('/api/coll-page/cfg', (req, res, { user, q }) => {
    need(can.finance(user), 'אין הרשאה');
    const date = ISO.test(q.get('date') || '') ? q.get('date') : todayIL();
    return { ...pub(cfg(user), date), owner: user.role === 'owner', all: knownCollectors().filter(c => !bad(c)) };
  });
  // op: add | remove | hide | unhide | order (list) | move (c, dir: up/down/top/bottom)
  r.post('/api/coll-page/cfg', (req, res, { user, body }) => {
    owner(user);
    return once(body.opId, user, () => {
      const C = cfg(user), date = ISO.test(body.date || '') ? body.date : todayIL();
      const list = C.list.slice(), day = { ...C.day }, c = cleanColl(body.c), k = collKey(c), at = (L) => L.findIndex(x => collKey(x) === k);
      let txt = '';
      switch (body.op) {
        case 'add': { if (bad(c)) throw err(400, 'בחר גובה מהרשימה'); const ex = knownCollectors().find(x => collKey(x) === k); if (!ex) throw err(400, 'הגובה לא נמצא במאגר. מוסיפים גובה חדש ב״גובים״'); if (at(list) < 0) list.push(ex); day[date] = (day[date] || []).filter(x => x !== k); txt = 'נוסף לדף: ' + ex; break; }
        case 'remove': { if (at(list) >= 0) list.splice(at(list), 1); day[date] = (day[date] || []).filter(x => x !== k); txt = 'הוסר מהדף (קבוע): ' + c; break; }
        case 'hide': { if (!k) throw err(400, 'חסר גובה'); day[date] = [...new Set([...(day[date] || []), k])]; txt = 'הוסתר להיום (' + date + '): ' + c; break; }
        case 'unhide': { day[date] = (day[date] || []).filter(x => x !== k); txt = 'הוחזר להיום (' + date + '): ' + c; break; }
        case 'order': {
          const want = (Array.isArray(body.list) ? body.list : []).map(cleanColl), keys = new Set(list.map(collKey));
          if (want.length !== list.length || !want.every(x => keys.has(collKey(x)))) throw err(409, 'הרשימה השתנתה בינתיים. פתח שוב את ניהול הגובים');
          list.splice(0, list.length, ...want.map(x => list.find(y => collKey(y) === collKey(x)))); txt = 'סדר חדש: ' + list.join(', '); break; }
        case 'move': {
          const i = at(list); if (i < 0) throw err(400, c + ' לא ברשימה הקבועה של הדף');
          const [x] = list.splice(i, 1), j = body.dir === 'top' ? 0 : body.dir === 'bottom' ? list.length : body.dir === 'up' ? Math.max(0, i - 1) : Math.min(list.length, i + 1);
          list.splice(j, 0, x); txt = 'שינוי מיקום: ' + c; break; }
        default: throw err(400, 'פעולה לא מוכרת');
      }
      for (const dt of Object.keys(day)) if (dt < new Date(Date.parse(todayIL() + 'T12:00:00Z') - 7 * 864e5).toISOString().slice(0, 10) || !day[dt].length) delete day[dt]; // הסתרות ישנות
      const cur = getDoc('settings', ID);
      const out = putDoc('settings', ID, { ...(cur ? cur.data : {}), list, day, at: now(), by: user.name }, { user, action: 'ניהול גובים בדף היומי', note: txt });
      logAudit({ user, action: 'ניהול גובים בדף היומי', col: 'settings', doc_id: ID, item: c || '', note: txt });
      return pub({ list, day, version: out.version }, date);
    });
  });

  // ״העבר את כל הלקוחות לגובה אחר״: רק מה שטרם נגבה עובר. נגבה במלואו — נשאר אצל הגובה (ונרשם מי אסף); חלקי — הנגבה נשאר, היתרה עוברת.
  // גבייה מיוחדת והוצאות לא זזות. אותה פעולה בדיוק של ״העבר לגובה אחר״ לשורה אחת (assignEntry), בשמירה אחת.
  r.post('/api/accounts/:id/move-all', (req, res, { user, params, body }) => {
    owner(user);
    return once(body.opId, user, () => {
      const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
      const from = cleanColl(body.from), to = cleanColl(body.to), fk = collKey(from);
      if (!fk) throw err(400, 'חסר הגובה שממנו מעבירים');
      if (bad(to) || !knownCollectors().some(x => collKey(x) === collKey(to))) throw err(400, 'בחר גובה מהרשימה');
      if (collKey(to) === fk) throw err(400, 'בחר גובה אחר');
      const gotOf = (e) => normStatus(e.s) === ST_GOT ? r2(e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0;
      const open = (d.data.entries || []).filter(e => e && !e.sp && collKey(cleanColl(e.c)) === fk && (e.n || num(e.a)) && r2(num(e.a) - gotOf(e)) > 0.004);
      if (!open.length) throw err(400, `אין אצל ${from} לקוחות שטרם נגבו`);
      const moved = [];
      for (const e of open) { const left = r2(num(e.a) - gotOf(e)); assign(d, e, to, user); moved.push({ n: e.n, a: left }); }
      d.data.updatedAt = now();
      const sum = r2(moved.reduce((s, x) => s + x.a, 0)), note = `${moved.length} לקוחות (${sum.toLocaleString('he-IL')} ₪) עברו מ${from} ל${to}`;
      const out = putDoc('accounts', params.id, d.data, { user, action: 'העברת כל הלקוחות', item: from + ' ← ' + to, note });
      logAudit({ user, action: 'העברת כל הלקוחות לגובה אחר', col: 'accounts', doc_id: params.id, item: from, before: { c: from }, after: { c: to, n: moved.length, a: sum }, note: moved.map(x => x.n).join(', ').slice(0, 300) });
      return { ok: true, version: out.version, moved, sum, note };
    });
  });
  const assign = (d, e, c, user) => ctx.assignEntry(d, e, c, user);
}

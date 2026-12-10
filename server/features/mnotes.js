// ״הערות מנהל״ ליד לקוח בדף הגבייה: המנהל כותב / עורך / מוחק; הגובה רואה רק הערות של הלקוחות שמשויכים אליו היום,
// ומאשר ״קראתי והבנתי״. נשמר במסד (אוסף mnotes, עם יומן שינויים), לא בזיכרון המכשיר. לא נוגע בסכומים, בסטטוסים או ביתרות.
// ההערות לא נכנסות לשורות הגבייה עצמן — ולכן לא מגיעות להודעות וואטסאפ, לקבלות או לקובצי PDF ללקוחות.
import { collKey, cleanColl } from '../../public/js/calc.js';
import { mnActive, mnMatch, mnFor, mnCheck, mnClient } from '../../public/js/mnotes-lib.js';
import { todayIL } from '../clock.js';

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, once, now } = ctx;
  const all = () => listDocs('mnotes').filter(x => x.data && !x.data.del).map(x => ({ id: x.id, ...x.data }));
  const pubAck = (n, k) => (n.acks && n.acks[k]) ? { at: n.acks[k].at } : null;
  // לגובה: רק הטקסט, המשך ואישור הקריאה שלו — בלי אישורים של גובים אחרים
  const forColl = (n, k) => ({ id: n.id, text: n.text, dur: n.dur, until: n.until || '', by: n.by || '', at: n.at, ver: n.ver || 1, ack: pubAck(n, k) });
  ctx.mnEntries = (entries, date, k) => { const L = all().filter(n => mnActive(n, date)); return entries.map(e => { const m = mnFor(L, e, date); return m.length ? { ...e, mn: m.map(n => forColl(n, k)) } : e; }); };

  const create = (v, e, work, user) => {
    const t = now(), id = 'MN' + t.toString(36) + Math.random().toString(36).slice(2, 6), cl = mnClient(e);
    const data = { text: v.text, dur: v.dur, date: v.date, until: v.until, rk: String(e._k || ''), ph: cl.ph, nk: cl.nk, n: String(e.n || ''), work: String(work || ''), by: user.name, at: t, ver: 1, acks: {} };
    const out = putDoc('mnotes', id, data, { user, action: 'הערת מנהל', item: data.n, note: v.text.slice(0, 80) });
    return { note: { id, ...data }, version: out.version };
  };
  // הערה שנכתבת יחד עם הוספת לקוח לגבייה (work-add.js) — אותה בדיקה ואותה שמירה
  ctx.mnCreate = (b, e, work, user, today) => { const v = mnCheck(b, today); if (v.err) throw err(400, 'הערת מנהל: ' + v.err); return create(v, e, work, user); };
  // מנהל: כל ההערות הפעילות בתאריך (כולל מי קרא ומתי)
  r.get('/api/mnotes', (req, res, { user, q }) => {
    need(can.finance(user), 'רק המנהל רואה את כל הערות המנהל');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '') ? q.get('date') : todayIL();
    return { date, notes: all().filter(n => mnActive(n, date)) };
  });
  // מנהל: הוספה / עריכה. עריכה מאפסת את אישורי הקריאה (צריך לאשר מחדש)
  r.post('/api/mnotes', (req, res, { user, body }) => {
    need(can.finance(user), 'רק המנהל יכול לכתוב הערות מנהל');
    return once(body.opId, user, () => {
      const v = mnCheck(body, todayIL()); if (v.err) throw err(400, v.err);
      const t = now();
      if (body.id) {
        const cur = getDoc('mnotes', String(body.id)); if (!cur || cur.deleted || cur.data.del) throw err(404, 'ההערה לא נמצאה (אולי נמחקה)');
        const o = cur.data, changed = o.text !== v.text || o.dur !== v.dur || (o.until || '') !== v.until;
        const data = { ...o, text: v.text, dur: v.dur, until: v.until, upd: t, updBy: user.name, ...(changed ? { acks: {}, ver: (o.ver || 1) + 1 } : {}) };
        const out = putDoc('mnotes', cur.id, data, { user, action: 'עריכת הערת מנהל', item: o.n, note: v.text.slice(0, 80) });
        return { note: { id: cur.id, ...data }, version: out.version };
      }
      const e = body.row || {}; if (!e._k && !e.n) throw err(400, 'חסר הלקוח');
      return create(v, e, body.work, user);
    });
  });
  // מנהל: מחיקה (נשמרת ביומן — אפשר לשחזר)
  r.del('/api/mnotes/:id', (req, res, { user, params }) => {
    need(can.finance(user), 'רק המנהל יכול למחוק הערות מנהל');
    const cur = getDoc('mnotes', String(params.id)); if (!cur || cur.deleted || cur.data.del) return { ok: true };
    putDoc('mnotes', cur.id, { ...cur.data, del: 1, delAt: now(), delBy: user.name }, { user, action: 'מחיקת הערת מנהל', item: cur.data.n, note: String(cur.data.text || '').slice(0, 80) });
    return { ok: true };
  });
  // גובה (מהקישור שלו): ״קראתי והבנתי״ — רק על הערה של לקוח שמשויך אליו היום
  r.post('/api/public/coll/:token/mnote/:id/ack', (req, res, { params, body }) => {
    const B = ctx.collByTok(params.token); if (!B.W) throw err(404, 'אין רשימת גבייה להיום');
    const cur = getDoc('mnotes', String(params.id)); if (!cur || cur.deleted || cur.data.del) throw err(404, 'ההערה נמחקה');
    const n = { id: cur.id, ...cur.data };
    const mine = (B.W.data.entries || []).filter(e => e && (e.n || e.a) && collKey(cleanColl(e.c)) === B.k);
    if (!mine.some(e => mnMatch(n, e, B.date))) throw err(403, 'ההערה לא שייכת ללקוחות שלך');
    if (body && body.ver && +body.ver !== (n.ver || 1)) throw err(409, 'המנהל עדכן את ההערה — קרא אותה שוב ואשר');
    if (!(n.acks && n.acks[B.k])) {
      const acks = { ...(n.acks || {}), [B.k]: { c: B.L.data.c, at: now(), ver: n.ver || 1 } };
      putDoc('mnotes', cur.id, { ...cur.data, acks }, { user: { id: 'coll', name: B.L.data.c }, action: 'אישור קריאת הערת מנהל', item: n.n });
    }
    return { ok: true };
  });
}

// ״הוספה של לקוח״ באיסוף יום: שורת איסוף חדשה אצל הגובה שנבחר, בתאריך של הרשימה, בסטטוס ״ממתין״ — נשמרת מיד.
// אותו מנגנון שמירה של השורות הקיימות (putDoc): הדף של הגובה, הדוח וההתראה לגובה מתעדכנים מעצמם. opId: לחיצה כפולה — שורה אחת.
import { cleanColl, normTime, r2, num, CHANGE, NOC_SP } from '../../public/js/calc.js';

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, putDoc, once, newId, now, logAudit } = ctx;
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  r.post('/api/accounts/:id/add-entry', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להוסיף לקוח לאיסוף');
    return tx(() => once(body.opId, user, () => {
      const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
      const n = String(body.n || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!n) throw err(400, 'כתוב את שם הלקוח');
      const rawA = String(body.a ?? '').trim(), a = r2(num(rawA)); if (!rawA || !(a > 0)) throw err(400, 'כתוב סכום מתוכנן לאיסוף, למשל 500');
      const c = cleanColl(body.c); if (!c || c === CHANGE || c === NOC_SP) throw err(400, 'בחר גובה');
      const rawT = String(body.t || '').trim(), t = rawT ? normTime(rawT) : ''; if (rawT && !t) throw err(400, 'השעה לא מובנת. בחר שעה, למשל 18:30');
      const p = String(body.p || '').trim().slice(0, 30), nt = String(body.nt || '').trim().slice(0, 300);
      const e = { _k: 'e' + newId(), n, a, c, ...(t ? { t } : {}), ...(p ? { p } : {}), ...(nt ? { nt } : {}), add: { u: user.name, at: now() } };
      const data = { ...d.data, entries: (d.data.entries || []).concat([e]), updatedAt: now() };
      const out = putDoc('accounts', d.id, data, { user, action: 'הוספת לקוח לאיסוף', item: n + ' (' + e._k + ')', note: c + ' · ' + a + ' ₪' });
      logAudit({ user, action: 'עריכת גבייה', col: 'accounts', doc_id: d.id, item: e._k, before: {}, after: { _t: `נוסף לאיסוף אצל ${c}: ${n} · ${a.toLocaleString('he-IL')} ₪${t ? ' · ' + t : ''} · הוסיף: ${user.name}` }, note: n });
      return { ok: true, entry: e, version: out.version };
    }));
  });
}

// ״הוספה של לקוח״ באיסוף יום: שורת איסוף חדשה אצל הגובה שנבחר, בתאריך של הרשימה, בסטטוס ״ממתין״ — נשמרת מיד.
// אותו מנגנון שמירה של השורות הקיימות (putDoc): הדף של הגובה, הדוח וההתראה לגובה מתעדכנים מעצמם. opId: לחיצה כפולה — שורה אחת.
// רק בעל התוכנה (המנהל הראשי) — נבדק כאן, בשרת, בכל בקשה. כל הוספה נרשמת ביומן: מי, מתי, סכום, גובה.
// לקוח שכבר בגבייה של אותו יום (לפי טלפון, ובלי טלפון — לפי שם): לא נוסף בשקט. המנהל בוחר: איחוד עם הגבייה הקיימת,
// גבייה נפרדת, העברת הגבייה הקיימת לגובה הזה, או ביטול. הוספה לא משנה סכומים שכבר נאספו, הוצאות או נטו, ולא יוצרת הלוואה או חוב.
import { cleanColl, collKey, normTime, normStatus, ST_GOT, r2, num, CHANGE, NOC_SP } from '../../public/js/calc.js';
import { mnSameClient, mnClient } from '../../public/js/mnotes-lib.js';

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, putDoc, once, newId, now, logAudit } = ctx;
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  const F = (n) => (+n || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
  const gotOf = (e) => normStatus(e.s) === ST_GOT ? (e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0;
  const live = (e) => e && (e.n || num(e.a)) && !e.pay;
  r.post('/api/accounts/:id/add-entry', (req, res, { user, params, body }) => {
    need(can.addEntry(user), 'רק בעל התוכנה יכול להוסיף לקוח לגבייה');
    return tx(() => once(body.opId, user, () => {
      const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
      const n = String(body.n || '').replace(/\s+/g, ' ').trim().slice(0, 80); if (!n) throw err(400, 'כתוב את שם הלקוח');
      const rawA = String(body.a ?? '').trim(), a = r2(num(rawA)); if (!rawA || !(a > 0)) throw err(400, 'כתוב סכום מתוכנן לאיסוף, למשל 500');
      const c = cleanColl(body.c); if (!c || c === CHANGE || c === NOC_SP) throw err(400, 'בחר גובה');
      const rawT = String(body.t || '').trim(), t = rawT ? normTime(rawT) : ''; if (rawT && !t) throw err(400, 'השעה לא מובנת. בחר שעה, למשל 18:30');
      const p = String(body.p || '').trim().slice(0, 30), nt = String(body.nt || '').trim().slice(0, 300), addr = String(body.addr || '').replace(/\s+/g, ' ').trim().slice(0, 200), sp = body.sp ? 1 : 0;
      const mn = body.mn && String(body.mn.text || '').trim() ? body.mn : null;
      const date = d.data.date, entries = (d.data.entries || []).slice();
      // כפילות: אותו לקוח כבר בגבייה של היום
      const probe = { n, p }, dups = entries.filter(e => live(e) && mnSameClient({ ...mnClient(probe) }, e));
      const mode = ['separate', 'merge', 'move'].includes(body.dup) ? body.dup : '';
      if (dups.length && !mode) {
        throw Object.assign(err(409, `${n} כבר בגבייה של היום — ` + dups.map(e => `אצל ${cleanColl(e.c) || 'ללא גובה'} · ${F(e.a)}`).join(' · ')), { extra: { dup: dups.map(e => ({ _k: e._k, n: e.n, c: cleanColl(e.c), a: r2(num(e.a)), got: gotOf(e), s: normStatus(e.s) || '', t: normTime(e.t) || '', sp: e.sp ? 1 : 0 })) } });
      }
      const stamp = { u: user.name, at: now() }, tag = sp ? ' (גבייה מיוחדת)' : '';
      let row, action, auditT, note;
      if (mode === 'merge' || mode === 'move') {
        const i = entries.findIndex(e => e && e._k === body.key && dups.includes(e)); if (i < 0) throw err(409, 'הגבייה הקיימת השתנתה — פתח שוב את החלון ובחר מחדש');
        const o = entries[i], e = { ...o };
        if (mode === 'merge') {
          // איחוד: הסכום המתוכנן גדל. מה שכבר נאסף לא משתנה — אם השורה סומנה ״נאסף״ במלואה, נשמר הסכום שנגבה (ga) כדי שלא ״ייאסף״ סכום שלא שולם
          if (normStatus(o.s) === ST_GOT && (o.ga == null || o.ga === '')) e.ga = r2(num(o.a));
          e.a = r2(num(o.a) + a); if (!e.t && t) e.t = t; if (!e.p && p) e.p = p; if (!e.addr && addr) e.addr = addr;
          e.mg = (o.mg || []).concat([{ a, u: user.name, at: stamp.at }]).slice(-20);
          action = 'איחוד לקוח בגבייה'; note = `${cleanColl(o.c)} · ${F(o.a)} + ${F(a)} = ${F(e.a)}`;
          auditT = `איחוד בגבייה של ${cleanColl(o.c)}: ${n} · ${F(o.a)} + ${F(a)} = ${F(e.a)} · הוסיף: ${user.name}`;
        } else {
          // העברה: הגבייה הקיימת עוברת לגובה הזה (בלי שורה חדשה). גבייה שכבר נאסף בה כסף — לא מועברת מכאן
          if (gotOf(o) > 0) throw err(400, `בגבייה של ${cleanColl(o.c)} כבר נאספו ${F(gotOf(o))} — אי אפשר להעביר אותה. בחר ״גבייה נפרדת״ או ״איחוד״`);
          if (collKey(o.c) === collKey(c)) throw err(400, `הגבייה כבר אצל ${c}`);
          e.c = c; action = 'העברת גבייה לגובה'; note = `${cleanColl(o.c)} ← ${c}`;
          auditT = `הועבר מ${cleanColl(o.c)} ל${c}: ${n} · ${F(o.a)} · ע״י: ${user.name}`;
        }
        entries[i] = e; row = e;
      } else {
        row = { _k: 'e' + newId(), n, a, c, ...(t ? { t } : {}), ...(p ? { p } : {}), ...(addr ? { addr } : {}), ...(nt ? { nt } : {}), ...(sp ? { sp: 1, spd: [] } : {}), add: stamp };
        entries.push(row); action = 'הוספת לקוח לאיסוף'; note = c + ' · ' + a + ' ₪' + tag;
        auditT = `נוסף לאיסוף אצל ${c}${tag}: ${n} · ${a.toLocaleString('he-IL')} ₪${t ? ' · ' + t : ''}${mode === 'separate' ? ' · גבייה נפרדת (הלקוח כבר בגבייה)' : ''} · הוסיף: ${user.name}`;
      }
      const out = putDoc('accounts', d.id, { ...d.data, entries, updatedAt: now() }, { user, action, item: n + ' (' + row._k + ')', note });
      logAudit({ user, action: 'עריכת גבייה', col: 'accounts', doc_id: d.id, item: row._k, before: {}, after: { _t: auditT, a, c, date }, note: n });
      const mnOut = mn && ctx.mnCreate ? ctx.mnCreate({ ...mn, date }, row, d.id, user, date) : null;
      return { ok: true, entry: row, mode: mode || 'new', version: out.version, ...(mnOut ? { note: mnOut.note } : {}) };
    }));
  });
}

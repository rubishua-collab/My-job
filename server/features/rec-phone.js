// ״＋ הוסף טלפון״ בשורת לקוח בלי מספר (מסך ״חשבונות״ — פיצול): שמירה מיידית בשרת, בלי ״שמור שינויים״.
// הלקוח מזוהה לפי מזהה הלקוח במערכת (cid) — לא לפי שם, כדי שלקוח אחר עם אותו שם לא יושפע. בלי מזהה: השורה עצמה
// וחלקי אותו חוב מאוחד (mg) בלבד. המספר נכתב רק בשורות שאין בהן טלפון (מספר קיים לא נדרס), ומשם:
//   · שורות האיסוף היומי שהגיעו מהשורות האלה (sid + spl) — דף הגבייה של הגובה מתעדכן בערוץ העדכונים, בלי רענון;
//   · כרטיס הלקוח במאגר (clients/<cid>) — המספר נוסף לרשימת הטלפונים שלו (אם לא קיים).
// שום סכום, סטטוס או שיוך לגובה לא משתנה.
import { checkPhone } from '../../public/js/phone-check.js';

const str = (v) => String(v == null ? '' : v).trim();
const digits = (p) => str(p).replace(/\D/g, '').replace(/^972/, '0');

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, once, logAudit } = ctx;
  r.post('/api/accounts/:id/rec-phone', (req, res, { user, params, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const cur = getDoc('accounts', params.id); if (!cur || cur.deleted) throw err(404, 'החשבון לא נמצא');
      if (cur.data.kind !== 'split') throw err(400, 'הוספת טלפון מהשורה זמינה בחשבון פיצול בלבד');
      const chk = checkPhone(str(body.phone));
      if (!str(body.phone)) throw err(400, 'כתוב מספר טלפון');
      if (!chk.ok) throw err(400, 'המספר לא תקין: ' + chk.why);
      const ph = chk.local, d = { ...cur.data };
      d.records = (d.records || []).map(x => x && typeof x === 'object' ? { ...x } : x);
      d.xstash = (d.xstash || []).map(x => x && typeof x === 'object' ? { ...x } : x);
      const all = d.records.concat(d.xstash).filter(Boolean);
      const key = str(body.key), rec = all.find(x => x._k === key);
      if (!rec) throw err(409, 'השורה כבר לא נמצאת בחשבון (אולי נמחקה או הועברה). רענן את המסך.');
      if (str(rec.ph) && digits(rec.ph) !== digits(ph)) throw err(409, 'לשורה כבר יש מספר: ' + rec.ph + '. רענן את המסך.');
      const cid = str(rec.cid);
      // אותו לקוח: אותו מזהה לקוח; בלי מזהה — רק השורה וחלקי אותו חוב מאוחד
      const same = (x) => x === rec || (cid ? str(x.cid) === cid : (rec.mg && x.mg === rec.mg));
      const hit = all.filter(x => same(x) && !str(x.ph));
      hit.forEach(x => { x.ph = ph; });
      const keys = new Set(all.filter(same).map(x => x._k));
      const out = putDoc('accounts', cur.id, d, { user, baseVersion: cur.version, action: 'הוספת טלפון ללקוח', item: rec.n, note: ph });
      // שורות האיסוף היומי שהגיעו מהשורות האלה
      let works = 0;
      for (const w of listDocs('accounts')) {
        if (w.deleted || w.data.kind !== 'work' || !Array.isArray(w.data.entries)) continue;
        let n = 0; const ents = w.data.entries.map(e => { if (e && e.spl === cur.id && keys.has(str(e.sid).replace('#g', '')) && !str(e.p)) { n++; return { ...e, p: ph }; } return e; });
        if (!n) continue;
        try { putDoc('accounts', w.id, { ...w.data, entries: ents }, { user, baseVersion: w.version, action: 'הוספת טלפון ללקוח', item: rec.n, note: ph + ' (מהפיצול)' }); works += n; } catch { /* שינוי מקביל — נשאר להוספה ידנית */ }
      }
      // כרטיס הלקוח במאגר
      let client = false;
      const cd = cid ? getDoc('clients', cid) : null;
      if (cd && !cd.deleted) {
        const ps = Array.isArray(cd.data.phones) ? cd.data.phones.slice() : (str(cd.data.phone) ? [{ ...checkPhone(cd.data.phone), src: 'טלפון' }] : []);
        if (!ps.some(p => digits(p.local || p.raw) === digits(ph))) {
          ps.push({ ...chk, src: 'הוספה מהחשבונות' });
          const ok = ps.find(p => p.ok);
          try { putDoc('clients', cd.id, { ...cd.data, phones: ps, phone: ok ? ok.local : ph, updated: new Date().toISOString() }, { user, baseVersion: cd.version, action: 'הוספת טלפון', item: cd.data.name, note: ph }); client = true; } catch { /* */ }
        } else client = true;
      }
      logAudit({ user, action: 'הוספת טלפון ללקוח', col: 'accounts', doc_id: cur.id, item: rec.n, note: `${ph} · ${hit.length} שורות בפיצול · ${works} שורות באיסוף${client ? ' · כרטיס הלקוח' : ''}` });
      return { ph, version: out.version, keys: hit.map(x => x._k), works, client };
    });
  });
}

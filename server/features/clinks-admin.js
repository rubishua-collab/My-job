// ״קישורי גובים״ (באישור בעל התוכנה): רשימת כל הקישורים שנשלחו לגובים — קבועים (״הגבייה שלי״) ויומיים —
// עם ״בטל קישור״ ו״החזר קישור״. קישור מבוטל מציג לגובה ״הקישור לא תקף״; שום נתון לא נמחק, וכל שינוי נרשם ביומן.
import { cleanColl, collKey } from '../../public/js/calc.js';
import { todayIL } from '../clock.js';

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, now, logAudit } = ctx;
  const base = (req) => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  r.get('/api/clinks', (req, res, { user }) => {
    need(can.finance(user));
    const today = todayIL();
    return listDocs('clinks').filter(x => x.data && x.data.c).map(x => ({
      id: x.id, c: cleanColl(x.data.c), perm: !!x.data.perm, date: x.data.date || '', work: x.data.work || '', created: x.data.created || 0, by: x.data.by || '',
      off: !!x.data.off, offAt: x.data.offAt || 0, offBy: x.data.offBy || '', past: !x.data.perm && !!x.data.date && x.data.date < today,
      url: base(req) + (x.data.perm ? '/coll.html?k=' : '/coll.html#') + x.id,
    })).sort((a, b) => a.c.localeCompare(b.c, 'he') || (b.perm - a.perm) || String(b.date).localeCompare(String(a.date)) || b.created - a.created);
  });
  r.post('/api/clinks/:id/off', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לבטל קישור');
    const d = getDoc('clinks', params.id); if (!d || d.deleted || !d.data) throw err(404, 'הקישור לא נמצא');
    const off = !!body.off;
    if (!off && d.data.perm && listDocs('clinks').some(x => x.id !== d.id && x.data && x.data.perm && !x.data.off && collKey(x.data.c) === collKey(d.data.c)))
      throw err(409, 'לגובה הזה כבר יש קישור קבוע פעיל אחר. בטל אותו קודם.');
    const data = { ...d.data }; if (off) { data.off = 1; data.offAt = now(); data.offBy = user.name; } else { delete data.off; delete data.offAt; delete data.offBy; }
    putDoc('clinks', d.id, data, { user, action: off ? 'ביטול קישור לגובה' : 'החזרת קישור לגובה', item: cleanColl(d.data.c), note: d.data.perm ? 'הגבייה שלי (קבוע)' : (d.data.date || '') });
    logAudit({ user, action: off ? 'ביטול קישור לגובה' : 'החזרת קישור לגובה', col: 'clinks', doc_id: d.id, item: cleanColl(d.data.c), before: { off: !!d.data.off }, after: { off }, note: d.data.perm ? 'קבוע' : (d.data.date || '') });
    return { ok: true, off };
  });
}

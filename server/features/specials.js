// ״גביות מיוחדות בכרטיס״: רשימת מעקב שנייה לתאריך הפיצול — לקוחות שניתקו קשר ואינם משלמים.
// נשמרת לפי תאריך וסוג הקובץ (מסמך specials/sp-YYYY-MM-DD), בנפרד לגמרי מהפיצול ומהאיסוף היומי:
// לא נכנסת לסכום המתוכנן, לסכום שנאסף, לחשבון הגובה או ל״החשבון בינינו״. החלפת קובץ מחליפה רק את הרשימה הזו.
// מנהל בלבד (קריאה וכתיבה) — הגובים לא רואים את הרשימה.
import { num, r2, normName, cleanPh } from '../../public/js/calc.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const docId = (date) => 'sp-' + date;

export async function register(ctx) {
  const { r, err, need, can, getDoc, putDoc, once, now, logAudit } = ctx;
  const pub = (date) => {
    const d = getDoc('specials', docId(date)); const x = d && !d.deleted ? d.data : null;
    if (!x) return { date, file: null, rows: [], count: 0, known: 0, unknown: 0, total: 0 };
    const rows = x.rows || [], known = rows.filter(v => v.bal != null);
    // מספר הרשומות = לקוחות אחרי ״איחוד שורות״ (חובות עם אותו mg נספרים פעם אחת)
    const mg = new Set(); let count = 0; for (const v of rows) { if (v.mg) { if (mg.has(v.mg)) continue; mg.add(v.mg); } count++; }
    return { date, file: x.file || '', at: x.at || null, by: x.by || '', splitId: x.splitId || null, rows, count, lines: rows.length, known: known.length, unknown: rows.length - known.length, total: r2(known.reduce((s, v) => s + v.bal, 0)), editedAt: x.editedAt || null, version: d.version };
  };
  r.get('/api/specials', (req, res, { user, q }) => {
    need(can.finance(user), 'הרשימה מיועדת למנהל בלבד');
    const date = q.get('date') || ''; if (!ISO.test(date)) throw err(400, 'תאריך לא תקין');
    return pub(date);
  });
  // העלאה / החלפת קובץ: הרשומות כבר נקראו ומופו בדפדפן. כאן — ניקוי, איחוד שורות זהות (טעינה חוזרת לא יוצרת כפילות) ושמירה.
  // edit=1 — שמירה ממסך עריכת הפיצול (הערות, גובה, שעה, קושי, איחודים): אותה רשימה, בלי איחוד שורות זהות ובלי לשנות את פרטי הקובץ
  r.post('/api/specials', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להעלות גביות מיוחדות');
    return once(body.opId, user, () => {
      const date = String(body.date || ''); if (!ISO.test(date)) throw err(400, 'חסר תאריך הפיצול');
      if (!Array.isArray(body.rows)) throw err(400, 'לא נקלטו רשומות מהקובץ');
      const edit = !!body.edit;
      const seen = new Set(), rows = [];
      for (const v of body.rows.slice(0, 5000)) {
        const n = String(v && v.n || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!n) continue;
        const ph = cleanPh(String(v.ph || '')).slice(0, 40);
        const b = v.bal == null || String(v.bal).trim() === '' ? null : r2(num(v.bal));
        const note = String(v.note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        const o = { n, ph, bal: b, note };
        const c = String(v.c || '').trim().slice(0, 60), t = String(v.t || '').trim().slice(0, 10), h = ['קשה', 'לא קשה'].includes(v.h) ? v.h : '';
        if (c) o.c = c; if (t) o.t = t; if (h) o.h = h;
        if (v.mg && /^[\w-]{1,40}$/.test(String(v.mg))) o.mg = String(v.mg); if (+v.cnt > 1) o.cnt = Math.min(999, Math.floor(+v.cnt));
        if (!edit) { const key = [normName(n), ph, b, note].join('|'); if (seen.has(key)) continue; seen.add(key); }
        rows.push(o);
      }
      const prev = pub(date), old = getDoc('specials', docId(date)), od = old && !old.deleted ? old.data : null;
      if (edit) {
        if (!od) throw err(409, 'אין רשימת גביות מיוחדות שמורה לתאריך הזה — רענן את הדף');
        if (body.baseVersion != null && +body.baseVersion !== old.version) throw Object.assign(err(409, 'הרשימה עודכנה בינתיים במקום אחר (למשל הועלה קובץ חדש). רענן את הדף ונסה שוב.'), { extra: { current: prev } });
        putDoc('specials', docId(date), { ...od, rows, editedAt: now(), editedBy: user.name || '' }, { user, action: 'עריכת גביות מיוחדות', note: `${date} · ${rows.length} רשומות` });
        return pub(date);
      }
      if (!rows.length) throw err(400, 'לא נמצאו בקובץ שמות לקוחות. בדוק שבחרת את עמודת השם.');
      putDoc('specials', docId(date), { date, file: String(body.file || '').slice(0, 200), at: now(), by: user.name || '', splitId: body.splitId || null, cols: body.cols || null, rows },
        { user, action: prev.file ? 'החלפת קובץ גביות מיוחדות' : 'קובץ גביות מיוחדות', note: `${date} · ${rows.length} רשומות` });
      if (prev.file) logAudit({ user, action: 'החלפת קובץ גביות מיוחדות', col: 'specials', doc_id: docId(date), before: { file: prev.file, count: prev.count, total: prev.total } });
      return pub(date);
    });
  });
}

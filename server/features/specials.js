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
    return { date, file: x.file || '', at: x.at || null, by: x.by || '', splitId: x.splitId || null, rows, count: rows.length, known: known.length, unknown: rows.length - known.length, total: r2(known.reduce((s, v) => s + v.bal, 0)), version: d.version };
  };
  r.get('/api/specials', (req, res, { user, q }) => {
    need(can.finance(user), 'הרשימה מיועדת למנהל בלבד');
    const date = q.get('date') || ''; if (!ISO.test(date)) throw err(400, 'תאריך לא תקין');
    return pub(date);
  });
  // העלאה / החלפת קובץ: הרשומות כבר נקראו ומופו בדפדפן. כאן — ניקוי, איחוד שורות זהות (טעינה חוזרת לא יוצרת כפילות) ושמירה
  r.post('/api/specials', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להעלות גביות מיוחדות');
    return once(body.opId, user, () => {
      const date = String(body.date || ''); if (!ISO.test(date)) throw err(400, 'חסר תאריך הפיצול');
      if (!Array.isArray(body.rows)) throw err(400, 'לא נקלטו רשומות מהקובץ');
      const seen = new Set(), rows = [];
      for (const v of body.rows.slice(0, 5000)) {
        const n = String(v && v.n || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!n) continue;
        const ph = cleanPh(String(v.ph || '')).slice(0, 40);
        const b = v.bal == null || String(v.bal).trim() === '' ? null : r2(num(v.bal));
        const note = String(v.note || '').replace(/\s+/g, ' ').trim().slice(0, 300);
        const key = [normName(n), ph, b, note].join('|'); if (seen.has(key)) continue; seen.add(key);
        rows.push({ n, ph, bal: b, note });
      }
      if (!rows.length) throw err(400, 'לא נמצאו בקובץ שמות לקוחות. בדוק שבחרת את עמודת השם.');
      const prev = pub(date);
      putDoc('specials', docId(date), { date, file: String(body.file || '').slice(0, 200), at: now(), by: user.name || '', splitId: body.splitId || null, cols: body.cols || null, rows },
        { user, action: prev.file ? 'החלפת קובץ גביות מיוחדות' : 'קובץ גביות מיוחדות', note: `${date} · ${rows.length} רשומות` });
      if (prev.file) logAudit({ user, action: 'החלפת קובץ גביות מיוחדות', col: 'specials', doc_id: docId(date), before: { file: prev.file, count: prev.count, total: prev.total } });
      return pub(date);
    });
  });
}

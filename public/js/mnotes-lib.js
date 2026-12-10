// ״הערות מנהל״ — הלוגיקה המשותפת לשרת ולמסכים: מתי הערה פעילה, ולאיזו שורת גבייה היא שייכת.
// הערה: { id, text, dur: 'today' | 'perm' | 'until', date (התאריך שבו נכתבה, שעון ישראל), until, rk (מזהה שורת הגבייה), ph (טלפון מנורמל), nk (שם מנורמל), n, by, at, acks }
// שיוך: ״להיום בלבד״ — לשורה (rk), ואם השורה פוצלה / אוחדה באותו יום — לאותו לקוח. ״קבועה״ / ״עד תאריך״ — ללקוח:
// לפי הטלפון כשיש טלפון בשורה ובהערה; שם בלבד רק כשאין טלפון. כך ההערה עוברת עם הלקוח לגובה אחר, והגובה הקודם לא רואה אותה.
import { normName } from './calc.js';
import { normPhone } from './phone.js';

export const MN_DUR = { today: 'להיום בלבד', perm: 'קבועה עד למחיקה', until: 'עד תאריך' };
const isoOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const mnActive = (n, date) => !!n && !n.del && (n.dur === 'today' ? date === n.date : n.dur === 'until' ? date >= n.date && date <= n.until : date >= n.date);
export const mnClient = (e) => ({ ph: normPhone((e && e.p) || '') || '', nk: normName((e && e.n) || '') });
export function mnSameClient(n, e) {
  const c = mnClient(e);
  if (n.ph && c.ph) return n.ph === c.ph;
  return !!n.nk && n.nk === c.nk;
}
export const mnMatch = (n, e, date) => mnActive(n, date) && !!e && (n.rk === e._k || mnSameClient(n, e));
export const mnFor = (notes, e, date) => (notes || []).filter(n => mnMatch(n, e, date)).sort((a, b) => (a.at || 0) - (b.at || 0));
// בדיקת קלט (שרת ומסך): טקסט, משך ותאריך יעד
export function mnCheck(b, today) {
  const text = String((b && b.text) || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { err: 'כתוב את ההערה' };
  if (text.length > 2000) return { err: 'ההערה ארוכה מדי (עד 2,000 תווים)' };
  const dur = MN_DUR[b.dur] ? b.dur : 'today';
  const date = isoOk(b.date) ? b.date : today;
  if (dur === 'until') { if (!isoOk(b.until)) return { err: 'בחר תאריך סיום להערה' }; if (b.until < date) return { err: 'תאריך הסיום מוקדם מתאריך ההערה' }; }
  return { text, dur, date, until: dur === 'until' ? b.until : '' };
}

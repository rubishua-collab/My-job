// יומן היום — חישוב אחד לכל המסך: הסיכום למעלה, "אבחר בעצמי", "הצע לי את הארוחה הבאה" ו"בנה לי יום שלם".
// סוגי רישום:
//   נאכל     — status 'eaten' (מה שנאכל בפועל, פעם אחת)
//   משוריין  — מתוכנן שהמשתמש בחר בעצמו ("שמור להמשך היום", ארוחה קבועה, אוכל בחוץ…): נשמר בבנייה חוזרת ונגרע מהפנוי
//   הצעה     — מתוכנן שהמערכת הציעה (source 'suggestion'): עדיין פתוח, מתעדכן לפי היתרה
import { nutrients } from './foods.js';

export const isSuggestion = e => e.status !== 'eaten' && e.source === 'suggestion';
export const isReserved = e => e.status !== 'eaten' && e.source !== 'suggestion';
const KEYS = ['kcal', 'protein', 'carbs', 'fat'];
const zero = () => ({ kcal: 0, protein: 0, carbs: 0, fat: 0 });

/** ערכי רישום אחד (לפי הכמות הנוכחית — אחרי "אכלתי" זו הכמות שנאכלה בפועל) */
export function entryValues(e, foods) {
  const f = foods.get?.(e.foodId) || e.snapshot; if (!f) return zero();
  const n = nutrients(f, e.grams); return { kcal: n.kcal, protein: n.protein, carbs: n.carbs || 0, fat: n.fat || 0 };
}

/**
 * מה נשאר לי היום.
 * נשאר לאכול = יעד − נאכל.  פנוי להצעות = נשאר לאכול − משוריין.  חריגה = כמה מעבר ליעד (לכל ערך בנפרד).
 * יעד פחמימות/שומן שלא הוגדר → null (לא מוצג כיתרה).
 */
export function dayBudget({ target, entries = [], foods }) {
  const eaten = zero(), reserved = zero(), suggested = zero();
  for (const e of entries) {
    const v = entryValues(e, foods); const into = e.status === 'eaten' ? eaten : isReserved(e) ? reserved : suggested;
    for (const k of KEYS) into[k] += v[k];
  }
  const T = { kcal: target?.kcal || 0, protein: target?.protein || 0, carbs: target?.carbs ?? null, fat: target?.fat ?? null };
  const remain = {}, free = {}, over = {};
  for (const k of KEYS) {
    if (T[k] == null) { remain[k] = free[k] = over[k] = null; continue; }
    remain[k] = T[k] - eaten[k]; over[k] = Math.max(0, -remain[k]); free[k] = remain[k] - reserved[k];
  }
  return { target: T, eaten, reserved, suggested, remain, free, over, hasReserved: reserved.kcal > 0.5 };
}

/** אחרי הארוחה הזו (meal = סכומי הארוחה) — כמה יישאר לאכול היום */
export function afterMeal(budget, meal) {
  const out = {};
  for (const k of KEYS) out[k] = budget.remain[k] == null ? null : budget.remain[k] - (meal[k] || 0);
  return out;
}

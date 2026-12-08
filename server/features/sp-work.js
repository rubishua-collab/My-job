// ״גבייה מיוחדת״ בדף ״איסוף יום״: החובות שנשמרו ב״גביות מיוחדות בכרטיס״ של הפיצול (מסמך specials/sp-YYYY-MM-DD)
// מופיעים ברשימת האיסוף של אותו תאריך — שורה אחת לכל לקוח אצל כל גובה (כמה חובות של אותו לקוח מאוחדים, עם פירוט).
// השורה נשמרת ברשימת האיסוף עצמה (sp:1), ולכן כל פעולות הגבייה הקיימות עובדות עליה (סימון, תשלום חלקי, דף הגובה),
// ומה שנגבה נספר פעם אחת — בסיכום היום ובחשבון הגובה. יתרת החוב המיוחד לא נכנסת ל״צפוי״ (calcWork / ledger-calc).
// מקור האמת לחובות = רשימת הגביות המיוחדות: הוספה, מחיקה או העברה לגובה אחר בפיצול מתעדכנות כאן בכל שמירה ובכל טעינה.
// שורה שכבר סומנה (נאסף / לא נאסף / ...) לא נמחקת גם אם החוב הוסר מהרשימה — היא רישום של מה שקרה בפועל.
import crypto from 'node:crypto';
import { mainWork } from './day-expense.js';
import { num, r2, normName, cleanColl, collKey, cleanPh, normStatus, normTime, timeMin } from '../../public/js/calc.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const SYS = { name: 'מערכת (גבייה מיוחדת)' };
const keyOf = (date, ck, cust) => 'sp-' + crypto.createHash('sha1').update(date + '|' + ck + '|' + cust).digest('hex').slice(0, 14);

// הרשומות של התאריך → שורות איסוף (לפי גובה + לקוח)
export function spEntries(date, rows) {
  const G = new Map();
  for (const v of rows || []) {
    const n = String(v && v.n || '').trim(); if (!n) continue;
    const c = cleanColl(v.c || ''), ck = collKey(c) || '~', cust = v.mg ? 'm:' + v.mg : 'n:' + normName(n), k = keyOf(date, ck, cust);
    if (!G.has(k)) G.set(k, { _k: k, sp: 1, n, p: '', a: 0, c, t: '', spd: [] });
    const g = G.get(k), bal = v.bal == null ? null : r2(num(v.bal)), t = normTime(v.t || '');
    if (bal != null) g.a = r2(g.a + bal);
    if (!g.p && v.ph) g.p = cleanPh(v.ph);
    if (t && (!g.t || timeMin(t) < timeMin(g.t))) g.t = t;
    g.spd.push({ n, a: bal, ...(v.note ? { note: String(v.note) } : {}), ...(v.ph ? { p: cleanPh(v.ph) } : {}), ...(t ? { t } : {}) });
  }
  return [...G.values()];
}

export async function register(ctx) {
  const { listDocs, getDoc, putDoc, now } = ctx;
  // מסנכרן את רשימת האיסוף הראשית של התאריך עם הגביות המיוחדות. מחזיר true אם משהו השתנה
  const spSync = (date, user) => {
    if (!ISO.test(String(date || ''))) return false;
    const W = mainWork(listDocs, date); if (!W || W.deleted) return false;
    const S = getDoc('specials', 'sp-' + date), rows = S && !S.deleted && S.data ? S.data.rows || [] : [];
    const want = new Map(spEntries(date, rows).map(e => [e._k, e]));
    const old = W.data.entries || [], out = [];
    // תשלום חלקי / פיצול (״/part״) יוצר שורות נוספות באותה קבוצת חוב (dg) — הסכום שלהן יורד מהיתרה של השורה הראשית
    const dgOther = (e) => r2(old.filter(o => o && o !== e && e.dg && o.dg === e.dg).reduce((t, o) => t + (o.pay ? (o.ga != null && o.ga !== '' ? num(o.ga) : num(o.a)) : num(o.a)), 0));
    let changed = false;
    for (const e of old) {
      if (!e || !e.sp || !/^sp-[0-9a-f]{14}$/.test(String(e._k))) { out.push(e); continue; } // רק השורות שנוצרו מהרשימה מתעדכנות ממנה
      const w = want.get(e._k);
      if (!w) { if (normStatus(e.s) || e.dg) out.push(e); else changed = true; continue; } // הוסר מהרשימה: שורה שסומנה / שולם עליה נשארת
      want.delete(e._k);
      // שורה שסומנה — הסכומים שלה לא משתנים (מה שנגבה כבר נרשם). הגובה לא מתעדכן כאן: העברה בפיצול = לקוח אצל גובה אחר (מפתח חדש)
      const x = { ...e, n: w.n, p: w.p || e.p || '', spd: w.spd, ...(normStatus(e.s) ? {} : { t: w.t, a: e.dg ? Math.max(0, r2(w.a - dgOther(e))) : w.a, ...(e.dg ? { dgA: w.a } : {}) }) };
      if (!x.p) delete x.p; if (!x.t) delete x.t;
      if (JSON.stringify(x) !== JSON.stringify(e)) changed = true;
      out.push(x);
    }
    for (const w of want.values()) { const x = { ...w }; if (!x.p) delete x.p; if (!x.t) delete x.t; out.push(x); changed = true; }
    if (!changed) return false;
    const nS = out.filter(e => e && e.sp).length;
    putDoc('accounts', W.id, { ...W.data, entries: out, updatedAt: now() }, { user: user || SYS, action: 'גבייה מיוחדת — עדכון מהפיצול', note: `${date} · ${nS} שורות גבייה מיוחדת` });
    return true;
  };
  ctx.spSync = (date, user) => { try { return spSync(date, user); } catch (e) { console.error('spSync', e); return false; } };
}

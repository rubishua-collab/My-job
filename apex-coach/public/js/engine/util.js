// כלים משותפים: תאריכים, יחידות, מזהים. קוד טהור — רץ גם בדפדפן וגם בבדיקות Node.
export const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const DAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
export const LB = 0.45359237;

export function uid(prefix = '') {
  const c = globalThis.crypto;
  const r = c && c.randomUUID ? c.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  return prefix + r;
}
export const pad = (n) => String(n).padStart(2, '0');
export function iso(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); }
export function weekday(s) { return parseISO(s).getDay(); }
export function weekStart(s) { return addDays(s, -weekday(s)); } // השבוע מתחיל ביום ראשון
export function daysBetween(a, b) { return Math.round((parseISO(b) - parseISO(a)) / 86400000); }
export function fmtDate(s) { const d = parseISO(s); return `${DAYS_HE[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}`; }
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const round = (v, step = 0.5) => Math.round(v / step) * step;
export const sum = (a) => a.reduce((s, x) => s + x, 0);

// משקל נשמר תמיד בק״ג; התצוגה לפי בחירת המשתמש
export function toUnit(kg, units) { if (kg == null || kg === '') return ''; const v = units === 'lb' ? kg / LB : kg; return Math.round(v * 10) / 10; }
export function fromUnit(v, units) { if (v == null || v === '') return null; const n = Number(v); return units === 'lb' ? n * LB : n; }
export function unitLabel(units) { return units === 'lb' ? 'ליב׳' : 'ק״ג'; }
export function fmtW(kg, units) { return `${toUnit(kg, units)} ${unitLabel(units)}`; }
export function fmtMin(sec) { return Math.round(sec / 60); }
export function fmtClock(sec) { sec = Math.max(0, Math.round(sec)); return `${Math.floor(sec / 60)}:${pad(sec % 60)}`; }
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// אומדן 1RM (אפלי) — מוצג תמיד כ״אומדן״, לא כשיא שנמדד
export function e1rm(w, r) { if (!w || !r) return 0; if (r === 1) return w; return w * (1 + Math.min(r, 15) / 30); }

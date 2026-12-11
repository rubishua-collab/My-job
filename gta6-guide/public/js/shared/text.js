// כלי טקסט משותפים לשרת ולאפליקציה: נרמול עברית/אנגלית, פירוק למילים, מזהים יציבים.
const NIQQUD = /[֑-ׇ]/g;
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

export function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(NIQQUD, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/[׳'"״`’‘“”]/g, '')
    .replace(/[־\-_/.,:;!?()[\]{}<>|+*=~@#$%^&\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// מילים שלא מוסיפות לחיפוש
const STOP = new Set(('של את על עם זה זאת אני לי לא אבל גם כל או מה איך איפה למה כי אם יש אין עוד כבר רק הוא היא ' +
  'the a an of to in on at for and or is are was it this that with from by be as i my me how where what').split(' '));

// הסרת תחיליות עבריות נפוצות (ו, ה, ב, ל, מ, ש, כ) כשהמילה ארוכה מספיק
function stem(w) {
  if (/^[א-ת]+$/.test(w) && w.length > 3) {
    let x = w;
    for (let i = 0; i < 2 && x.length > 3 && /^[והבלמשכ]/.test(x); i++) x = x.slice(1);
    return x;
  }
  return w;
}

export function tokens(s) {
  return norm(s).split(' ').filter((w) => w && !STOP.has(w)).map(stem);
}

export function slug(s) {
  const t = norm(s).replace(/[^a-z0-9א-ת ]/g, '').trim().replace(/\s+/g, '-');
  return t.slice(0, 80) || 'x';
}

export function jaccard(a, b) {
  const A = new Set(a), B = new Set(b);
  if (!A.size || !B.size) return 0;
  let i = 0; for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i);
}

export const money = (n) => (n == null || Number.isNaN(+n) ? '' : '$' + Math.round(+n).toLocaleString('en-US'));
export function moneyRange(min, max) {
  if (min == null && max == null) return '';
  if (max == null || min === max) return money(min ?? max);
  return money(min) + '–' + money(max);
}

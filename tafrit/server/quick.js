// תשובות מיידיות מהמאגר ומהיומן — בלי Claude. רצות לפני המודל, ולכן עובדות גם כשה-AI לא זמין,
// והמספרים זהים לכרטיס המזון וליומן (אותה פונקציה: portionOf).
import * as S from './store.js';
import { chatList } from './db.js';
import { foodCard } from './tools.js';
import { israelDate } from '../shared/dates.js';
import { COMMON_IDS } from '../shared/catalog.js';
import { norm, unitsFor, defaultUnit, portionOf, unitQtyLabel, SRC_LABEL } from '../shared/foods.js';

const NUM_WORDS = { 'אחת': 1, 'אחד': 1, 'שתיים': 2, 'שתים': 2, 'שתי': 2, 'שניים': 2, 'שנים': 2, 'שני': 2, 'זוג': 2, 'שלוש': 3, 'שלושה': 3, 'שלושת': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'חצי': 0.5 };
const SIZE_RE = [[/אקסטרה ?לארג|\bxl\b|גדולה מא(ו)?ד|ענקית/i, 'XL'], [/לארג|\bl\b|large|גדולה|גדול\b/i, 'L'], [/מדיום|\bm\b|medium|בינונית|בינוני\b/i, 'M'], [/סמול|\bs\b|small|קטנה|קטן\b/i, 'S']];
const NUTRIENT = [[/חלבון(?! ביצה| של ביצ)/, 'protein'], [/פחמימ/, 'carbs'], [/שומן/, 'fat'], [/קלורי|קק.?ל|אנרגיה/, 'kcal']];
// מילים שאינן שם המזון (אחרי נרמול: אותיות סופיות → רגילות, בלי גרשיים)
const STOP = new Set(['כמה', 'קלוריות', 'קלוריה', 'קקל', 'יש', 'של', 'מה', 'זה', 'לי', 'אמ', 'ואמ', 'אכלתי', 'אוכל', 'אוכלת', 'אני', 'עמ', 'בלי', 'קליפה', 'ערכימ', 'ערכ', 'תזונתיימ', 'הערכימ', 'חלבונ', 'פחמימות', 'שומנ', 'גודל', 'מידה', 'בגודל', 'בערכ', 'סהכ', 'בסהכ', 'כ', 'ב', 'ו', 'ה', 'מכילה', 'מכיל', 'יחידה', 'יחידות', 'גרמ', 'גרמימ', 'ג', 'גר', 'ק', 'מ', 'בה', 'בו', 'אנרגיה', 'כמות', 'היומ', 'זאת', 'ואמ', 'מנה', 'אחרי', 'לפני', 'בישול',
  'לארג', 'xl', 'l', 'm', 's', 'large', 'medium', 'small', 'מדיומ', 'סמול', 'אקסטרה', 'גדולה', 'גדול', 'בינונית', 'בינוני', 'קטנה', 'קטנ', 'מאד', 'מאוד', 'ענקית', ...Object.keys(NUM_WORDS)].map(norm));
// מילות יחידה: לא חלק מהשם, אבל רמז ליחידה
const UNIT_WORDS = [[/פרוס(ה|ות|ת)/, 'פרוסה'], [/גביע(ים)?/, 'גביע'], [/קופס(ה|ת|אות)/, 'קופסה'], [/כפות|כף\b/, 'כף'], [/כפיות|כפית/, 'כפית'], [/כוס(ות)?\b/, 'כוס'], [/אריז(ה|ת)/, 'אריזה']];
const UNIT_NORM = new Set(['פרוסה', 'פרוסות', 'פרוסת', 'גביע', 'גביעים', 'קופסה', 'קופסת', 'קופסאות', 'כפות', 'כף', 'כפית', 'כפיות', 'כוס', 'כוסות', 'אריזה', 'אריזת'].map(norm));

/** הכמות מתוך הטקסט: "2", "שתי", "חצי", "אחת וחצי", "150 גרם" */
export function parseAmount(t) {
  const s = String(t);
  const gm = s.match(/(\d+(?:[.,]\d+)?)\s*(?:גרם|גר['׳]?|ג['׳]|g\b)/);
  if (gm) return { grams: +gm[1].replace(',', '.') };
  const d = s.match(/(?:^|[^\d])(\d+(?:[.,]\d+)?)(?![\d])/);
  let n = d ? +d[1].replace(',', '.') : null;
  if (n == null) for (const w of norm(s).split(' ')) { const k = Object.keys(NUM_WORDS).find(x => norm(x) === w || norm('ו' + x) === w || norm('ב' + x) === w); if (k && NUM_WORDS[k] !== 0.5) { n = NUM_WORDS[k]; break; } }
  if (/וחצי/.test(s)) n = (n || 0) + 0.5;
  else if (n == null && /חצי/.test(s)) n = 0.5;
  return n != null && n > 0 && n < 50 ? { qty: n } : null;
}
export function parseSize(t) { for (const [re, s] of SIZE_RE) if (re.test(t)) return s; return null; }
function nutrientOf(t) { const x = t.replace(/חלבונים|חלבוני ביצ\S*|חלבון (של |מ)?ביצ\S*|חלבון בלבד|ה?חלבון לבד/g, ''); for (const [re, k] of NUTRIENT) if (re.test(x)) return k; return null; }
function eggPart(t) {
  if (/חלמונ|חלמון|הצהוב|צהוב של/.test(t)) return 'm1578';
  if (/חלבונים|חלבוני ביצ|חלבון של ביצ|חלבון ביצה|חלבון מביצ|הלבן|לבן של ביצ|חלבון בלבד/.test(t)) return 'm1574';
  return null;
}

/** מציאת המזון מהשאלה (מוריד מילות שאלה, תחיליות ב/ו/ה/ל, יחידות וגדלים) */
export function findFood(uid, text) {
  const idx = S.foodsFor(uid);
  const part = eggPart(text);
  if (part) return idx.get(part);
  const words = norm(text).split(' ').filter(w => w && !STOP.has(w) && !UNIT_NORM.has(w) && !/^\d/.test(w));
  if (!words.length) return null;
  const all = idx.personal ? [...idx.personal(), ...S.globalFoods.list] : S.globalFoods.list;
  const has = w => all.some(f => !f.hide && f._n.includes(w));
  const heads = headWords(all);
  const PRE = ['וב', 'וה', 'ול', 'של', 'ב', 'ו', 'ה', 'ל', 'מ', 'ש', 'כ'];
  const fixed = words.map(w => {
    // "בביצה" → "ביצה" (כשהמילה בלי התחילית היא שם של מזון), אבל "בצל" נשאר "בצל"
    for (const p of PRE) { const x = w.slice(p.length); if (w.startsWith(p) && x.length >= 2 && !STOP.has(x) && heads.has(x)) return x; }
    if (has(w)) return w;
    for (const p of PRE) { const x = w.slice(p.length); if (w.startsWith(p) && x.length >= 2 && !STOP.has(x) && !UNIT_NORM.has(x) && has(x)) return x; }
    return null;
  }).filter(w => w && !STOP.has(w) && !UNIT_NORM.has(w));
  if (!fixed.length) return null;
  const fav = new Set();
  // קודם כל המילים יחד; אם אין — המילה הראשונה (שם המזון בדרך כלל)
  return idx.search(fixed.join(' '), { limit: 1, boost: fav, common: COMMON_IDS })[0] || idx.search(fixed[0], { limit: 1, common: COMMON_IDS })[0] || null;
}

let HEADS = null;
const headWords = all => { if (!HEADS || HEADS.size === 0) { HEADS = new Set(); for (const f of all) { const h = norm(f.n).split(' ')[0]; if (h) HEADS.add(h); } } return HEADS; };

/** בחירת יחידה: גודל (L/M...) או מילת יחידה (פרוסה/גביע) או ברירת המחדל של המזון */
function pickUnit(f, size, text) {
  const us = unitsFor(f).filter(u => u.key !== 'g');
  if (size) { const u = us.find(x => new RegExp(`(^| )${size}$`).test(x.label)); if (u) return u.key; }
  const du = defaultUnit(f)?.[0]; const dl = us.find(x => x.key === du)?.label || '';
  for (const [re, w] of UNIT_WORDS) if (re.test(text)) { if (dl.startsWith(w)) return du; const u = us.find(x => x.label.startsWith(w)) || us.find(x => x.label.includes(w)); if (u) return u.key; }
  return du || null;
}
const FEM = /^(ביצה|פיתה|פרוסה|כוס|כף|כפית|קופסה|טורטייה|יחידה|אריזה|מנה|לחמניה|חלה)/;
function phrase(f, unit, qty) {
  if (!unit || unit === 'g') return `ב־${Math.round(qty)} ג׳ ${f.n}`;
  const u = unitsFor(f).find(x => x.key === unit);
  if (qty === 1) return `ב${u.label} ${FEM.test(u.label) ? 'אחת' : 'אחד'}`;
  if (qty === 0.5) return `בחצי ${u.label}`;
  return `ב־${unitQtyLabel(f, unit, qty)}`;
}

/** "כמה קלוריות יש בביצה לארג׳ אחת?" → תשובה + כרטיס הוספה (מידע בלבד עד שלוחצים) */
function foodAnswer(uid, f, { unit, qty, grams, nutrient }) {
  let p;
  if (grams) p = portionOf(f, 'g', grams);
  else if (unit) p = portionOf(f, unit, qty || 1);
  else p = portionOf(f, 'g', 100);
  if (!p) return null;
  const isEggish = /^ביצה/.test(f.n);
  const ap = p.approx ? 'כ־' : '';
  const where = p.unit === 'g' ? `ב־${Math.round(p.grams)} ג׳ ${f.n}` : `${phrase(f, p.unit, p.qty)} (${ap}${fmt(p.grams)} ג׳${isEggish ? ' בלי קליפה' : ''})`;
  const main = nutrient && nutrient !== 'kcal'
    ? `${where} יש ${ap}${p[nutrient]} ג׳ ${{ protein: 'חלבון', carbs: 'פחמימות', fat: 'שומן' }[nutrient]} (${ap}${p.kcal} קק״ל).`
    : `${where} יש ${ap}${p.kcal} קק״ל.`;
  const rest = `חלבון ${p.protein} ג׳ · פחמימות ${p.carbs} ג׳ · שומן ${p.fat} ג׳.`;
  const src = `מקור: ${SRC_LABEL[f.src] || 'המאגר'}${p.approx ? ', לפי משקל ממוצע ליחידה' : ''}. אלה אותם ערכים כמו ב"אבחר בעצמי".`;
  const tip = !unit && !grams ? '\nכתוב כמה אכלת (למשל "150 גרם") ואחשב בדיוק.' : '';
  const card = foodCard(f, p);
  return { text: `${main}\n${rest}\n${src}${tip}`, cards: [card], ctx: { foodId: f.id, unit: p.unit === 'g' ? null : p.unit, qty: p.qty, grams: p.unit === 'g' ? p.grams : null }, mode: 'db' };
}
const fmt = x => String(Math.round(x * 10) / 10);

/** ההקשר מהתשובה הקודמת: על איזה מזון דיברנו */
function lastCtx(uid) {
  const list = chatList(uid, 12);
  for (let i = list.length - 1; i >= 0; i--) { const c = list[i].content; if (list[i].role === 'assistant' && c?.ctx?.foodId) return c.ctx; }
  return null;
}

/** כמה נשאר היום — לפי היעד האישי ומה שסומן "אכלתי" בלבד */
function remainAnswer(uid, t) {
  const sum = S.daySummary(uid, israelDate());
  if (!sum.target) return { text: 'עוד אין יעד יומי. סיים את השאלון ואז אוכל לחשב כמה נשאר.', cards: [], mode: 'db' };
  const rm = sum.remaining; const pl = sum.planned;
  const wantP = /חלבון/.test(t) && !/קלורי/.test(t); const wantK = /קלורי|קק/.test(t) && !/חלבון/.test(t);
  const prot = rm.protein >= 0 ? `נשארו לך היום ${rm.protein} ג׳ חלבון` : `עברת את יעד החלבון ב־${-rm.protein} ג׳`;
  const kcal = rm.kcal >= 0 ? `נשארו לך היום ${rm.kcal} קק״ל` : `עברת את יעד הקלוריות ב־${-rm.kcal} קק״ל`;
  const first = wantP ? `${prot} (מתוך ${sum.target.protein} ג׳).` : wantK ? `${kcal} (מתוך ${sum.target.kcal}).` : `${kcal} ו־${rm.protein >= 0 ? `${rm.protein} ג׳ חלבון` : `חריגה של ${-rm.protein} ג׳ חלבון`}.`;
  const second = wantP ? `${kcal.replace('נשארו לך היום', 'ובקלוריות נשארו')}.` : wantK ? `${prot.replace('נשארו לך היום', 'ובחלבון נשארו')}.` : '';
  const eaten = `סומן "אכלתי": ${sum.eaten.kcal} קק״ל ו־${sum.eaten.protein} ג׳ חלבון.`;
  const plan = pl.kcal ? ` מתוכננים עוד ${pl.kcal} קק״ל ו־${pl.protein} ג׳ חלבון שעדיין לא סומנו "אכלתי" — הם לא נספרים.` : '';
  return { text: [first, second, eaten + plan].filter(Boolean).join('\n'), cards: [], mode: 'db' };
}

const VALUE_Q = /כמה (קלוריות|קלוריה|קק.?ל|חלבון|פחמימות|שומן)|ערכים (של|ב|תזונתיים)|ערך תזונתי|קלוריות (יש )?ב|כמה .{0,20} (מכיל|מכילה|יש)/;
const REMAIN_Q = /(נשאר|נשארו|נותר|נותרו|יתרה|היתרה)/;
const FOLLOW_Q = /^\s*(ו?אם|ומה (עם|אם)|וב|ול|ואם זה|ו(שתיים|שתי|שלוש|אחת|חצי|\d))/;

/** מחזיר תשובה מיידית או null (ואז ממשיכים ל-Claude / למצב הבסיסי) */
export function instantReply(uid, text) {
  const t = String(text || '').trim(); if (!t || t.length > 160) return null;
  if (/מתכון|שף|בא לי|מתחשק|משהו אחר|תציע|הצע לי/.test(t)) return null;
  // 1) כמה נשאר לי היום
  if (REMAIN_Q.test(t) && /(כמה|מה)\s.{0,25}(נשאר|נשארו|נותר|נותרו|היתרה)|^\s*(יתרה|היתרה)/.test(t) && !/אחרי|אם אוכל|אם אכל|תציע|הצע|ארוחה|מתאים|במקום/.test(t) && t.length < 70) return remainAnswer(uid, t);
  const amt = parseAmount(t); const size = parseSize(t); const nutrient = nutrientOf(t);
  // 2) שאלה על ערכים של מזון מסוים
  if (VALUE_Q.test(t)) {
    const f = findFood(uid, t);
    if (f) {
      const unit = amt?.grams ? null : pickUnit(f, size, t);
      return foodAnswer(uid, f, { unit, qty: amt?.qty || 1, grams: amt?.grams, nutrient });
    }
  }
  // 3) המשך: "ואם אכלתי שתיים?" / "ואם זה XL?" / "וכמה חלבון?" — אותו מזון ואותו גודל
  if (FOLLOW_Q.test(t) || (t.length < 40 && (amt || size) && /אכלתי|אוכל|זה|ואם/.test(t))) {
    const ctx = lastCtx(uid); if (!ctx) return null;
    const f = S.foodsFor(uid).get(ctx.foodId); if (!f) return null;
    const other = findFood(uid, t);
    if (other && other.id !== f.id && !eggPart(t)) { const unit = amt?.grams ? null : pickUnit(other, size, t); return foodAnswer(uid, other, { unit, qty: amt?.qty || 1, grams: amt?.grams, nutrient }); }
    const g = eggPart(t) ? S.foodsFor(uid).get(eggPart(t)) : f;
    let unit = ctx.unit;
    if (g !== f) unit = pickUnit(g, size || sizeOf(f, ctx.unit), t);
    else if (size) unit = pickUnit(f, size, t);
    if (amt?.grams) return foodAnswer(uid, g, { grams: amt.grams, nutrient });
    if (!unit && ctx.grams && !amt) return foodAnswer(uid, g, { grams: ctx.grams, nutrient });
    return foodAnswer(uid, g, { unit: unit || pickUnit(g, size, t), qty: amt?.qty || ctx.qty || 1, nutrient });
  }
  return null;
}
const sizeOf = (f, unit) => { const u = unitsFor(f).find(x => x.key === unit); return u?.label.match(/ (S|M|L|XL)$/)?.[1] || null; };

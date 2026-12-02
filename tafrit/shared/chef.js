// מתכוני שף: מתכון אמיתי (מהרשת, שנבדק על ידי המלווה, או מהמאגר של האפליקציה) שמותאם לכמות שנשארה לי היום.
// הטעם נשמר: מגדילים או מקטינים את החלבון והתוספת, הרוטב "הולך עם" החלבון (הזיגוג עדיין מכסה את הדג),
// והשמן יורד רק עד חצי. אם כדי להיכנס ליעד צריך מנה קטנה מדי — המתכון לא מוצע (מחפשים אחר).
import { COMPONENTS } from './catalog.js';
import { nutrients, sumNutrients, fmtQty } from './foods.js';
import { prepInfo } from './yields.js';

const COMP_BY_FOOD = new Map(Object.entries(COMPONENTS).map(([k, c]) => [c.id, k]));
// scale: p — החלבון הראשי; pw — הולך עם החלבון (מרינדה, זיגוג, תיבול); c — התוספת (פחמימה); f — שמן/שומן (יורד עד חצי); x — קבוע (ירקות, עשבים)
export const SCALE = ['p', 'pw', 'c', 'f', 'x', 'u']; // u — יחידות מתבנית שלמה (חטיפים): כמה יחידות נכנסות לצלחת
export const ROLES = ['protein', 'carb', 'veg', 'fruit', 'fat', 'sauce', 'extra'];
const LIM = { p: [0.65, 1.8], c: [0.4, 2.2] };
const MIN_PROTEIN_G = { meat: 90, fish: 100, egg: 2 }; // מתחת לזה המנה כבר לא משביעה
const r1 = x => Math.round(x * 10) / 10;

const STATE_HE = { cooked: 'אחרי בישול', raw: 'לפני בישול', dry: 'לפני בישול', drained: 'מסונן' };
export const stateOf = (ing, food) => STATE_HE[ing.state || food?.st] || null;

function roundG(ing, g) {
  if (ing.unitG) { const q = Math.max(1, Math.round(g / ing.unitG)); return { grams: Math.round(q * ing.unitG), qty: q }; }
  const step = g >= 100 ? 10 : g >= 20 ? 5 : 1;
  return { grams: Math.max(step === 1 ? 1 : step, Math.round(g / step) * step), qty: null };
}

/**
 * מתאים מתכון לתקציב הארוחה. מחזיר { items, totals, factors } או { fail: 'סיבה' }.
 * budget: { kcal, protein, carbs?, fat? } — כמו budgetForSlot
 */
export function fitChef(recipe, budget, foods) {
  const ings = (recipe.ingredients || []).filter(i => !i.removed).map(i => ({ ...i, food: foods.get(i.foodId) }));
  const missing = ings.filter(i => !i.food).map(i => i.name);
  if (missing.length) return { fail: `חסר במאגר: ${missing.join(', ')}` };
  const val = (i, f = 1) => nutrients(i.food, i.grams * f);
  const sumBy = (pred, f = 1) => ings.filter(pred).reduce((a, i) => { const n = val(i, f); a.kcal += n.kcal; a.protein += n.protein; return a; }, { kcal: 0, protein: 0 });
  const isP = i => i.scale === 'p' || i.scale === 'pw';
  const fac = { p: 1, c: 1, f: 1 };
  // 1) חלבון: הגורם שמביא את החלבון ליעד הארוחה (המרינדה והזיגוג זזים יחד איתו)
  const pBase = sumBy(i => isP(i)).protein, other = sumBy(i => !isP(i)).protein;
  if (budget.protein > 0 && pBase > 0) {
    const want = (budget.protein - other) / pBase;
    if (want < LIM.p[0] - 0.05 && budget.kcal < sumBy(() => true).kcal * 0.7) return { fail: 'כדי להיכנס ליעד צריך מנה קטנה מדי — עדיף מתכון אחר' };
    fac.p = Math.min(LIM.p[1], Math.max(LIM.p[0], want));
  }
  // 2) תוספת: ממלאת את הקלוריות שנשארו
  fac.u = 1;
  const facOf = i => i.scale === 'c' ? fac.c : isP(i) ? fac.p : i.scale === 'f' ? fac.f : i.scale === 'u' ? fac.u : 1;
  const kcalAt = () => ings.reduce((a, i) => a + val(i, facOf(i)).kcal, 0);
  const cBase = sumBy(i => i.scale === 'c').kcal;
  if (cBase > 0) {
    const rest = kcalAt() - cBase * fac.c;
    const want = (budget.kcal - rest) / cBase;
    if (want < LIM.c[0] - 0.05 && fac.p <= LIM.p[0] + 0.01) return { fail: 'גם עם תוספת קטנה המנה חורגת מהיעד — עדיף מתכון אחר' };
    fac.c = Math.min(LIM.c[1], Math.max(LIM.c[0], want));
  }
  // 2ב) מתכון של תבנית שלמה: כמה יחידות (חטיפים) נכנסות לצלחת — מספר שלם
  const uBase = sumBy(i => i.scale === 'u').kcal;
  if (uBase > 0) {
    const rest = kcalAt() - uBase * fac.u;
    fac.u = Math.max(1, Math.min(recipe.uniform?.max || 4, Math.round((budget.kcal - rest) / uBase)));
  }
  // 3) עדיין חורג: שמן עד חצי, ואז מעט פחות חלבון
  if (kcalAt() > budget.kcal * 1.1) fac.f = 0.5;
  while (kcalAt() > budget.kcal * 1.1 && fac.p > LIM.p[0] + 0.01) fac.p = Math.max(LIM.p[0], fac.p - 0.05);
  const items = ings.map(i => {
    const f = facOf(i);
    const { grams, qty } = i.scale === 'u' ? { grams: Math.round(i.grams * f * 10) / 10, qty: null } : roundG(i, i.grams * f);
    const n = nutrients(i.food, grams);
    const comp = COMP_BY_FOOD.get(i.foodId) || (i.scale === 'p' ? recipe.proteinComp : null) || null;
    return { comp, foodId: i.foodId, name: i.name, foodName: i.food.n, role: i.role || (i.scale === 'p' ? 'protein' : i.scale === 'c' ? 'carb' : i.scale === 'f' ? 'fat' : 'extra'), grams, unit: i.unitG ? i.unit : null, qty, st: i.state || i.food.st || null,
      kcal: Math.round(n.kcal), protein: r1(n.protein), fat: r1(n.fat), carbs: r1(n.carbs), fiber: r1(n.fiber || 0), vegFruitG: ['veg', 'fruit'].includes(i.role) ? grams : 0, base: i.grams, scale: i.scale, raw: +i.raw || null, ...(i.mine ? { mine: true, why: i.why || null } : {}) };
  });
  const t = sumNutrients(items.map(i => ({ ...i, kcal: i.kcal, protein: i.protein })));
  const totals = { kcal: Math.round(t.kcal), protein: Math.round(t.protein), fat: Math.round(t.fat), carbs: Math.round(t.carbs), fiber: Math.round(t.fiber), vegFruitG: Math.round(items.reduce((a, i) => a + i.vegFruitG, 0)) };
  if (totals.kcal > budget.kcal * 1.15 && budget.kcal > 0) return { fail: 'המנה גדולה מהיתרה להיום גם אחרי התאמה' };
  // מנה משביעה: מספיק חלבון ראשי, ולא פחות משני שלישים מהתקציב
  const main = items.find(i => i.scale === 'p');
  const kind = recipe.proteinKind || 'meat';
  if (main && (kind === 'egg' ? (main.qty || main.grams / 58) < MIN_PROTEIN_G.egg : main.grams < (MIN_PROTEIN_G[kind] || 0))) return { fail: 'המנה יוצאת קטנה מדי כדי להשביע' };
  if (budget.kcal > 0 && totals.kcal < budget.kcal * 0.6) return { fail: 'המנה קטנה מדי לעומת מה שנשאר לך לארוחה' };
  return { items, totals, factors: fac, units: uBase > 0 ? fac.u : null };
}

/** "מה שיניתי": הכמויות שהותאמו ליעד (בנוסף לשינויים שהמלווה עשה במתכון המקורי) */
export function scaleNotes(items) {
  return items.filter(i => i.base && Math.abs(i.grams - i.base) / i.base > 0.12 && ['p', 'c', 'f'].includes(i.scale))
    .map(i => `${i.name}: ${i.qty ? `${i.qty} ${i.unit || 'יח׳'}` : `${i.grams} ג׳`} במקום ${i.qty && i.base ? Math.round(i.base / (i.grams / i.qty)) + ` ${i.unit || 'יח׳'}` : `${i.base} ג׳`}`);
}

// כמה לשקול לפני הבישול — אותו חישוב כמו בכרטיס הארוחה (shared/yields.js). מצב המצרך במתכון קובע (אחרי/לפני בישול)
const prepOfChef = (it, servings = 1) => it.food ? prepInfo(it.food, it.grams * servings, it.name, { state: it.state || undefined }) : null;
const prepFields = (it, servings) => { const p = prepOfChef(it, servings); return { prep: p?.kind === 'cook' ? p.text.replace(/^להכנה — /, '') : p?.kind === 'none' ? 'משקל לפני הבישול: אין הערכה זמינה' : p?.kind === 'raw' ? p.text : null, prepKind: p?.kind || null }; };
const roundRaw = g => g >= 100 ? Math.round(g / 10) * 10 : Math.max(1, Math.round(g / 5) * 5 || Math.round(g));
/** משקל לפני בישול (להערכה): מבושל ÷ מקדם הבישול */
export const rawGrams = (it, servings = 1) => it.raw ? roundRaw(it.grams * servings / it.raw) : null;
export const unitsTxt = (u, n) => n === 1 && u.one ? u.one : `${n} ${u.unit}`;
/** כמות להצגה בשלבי ההכנה: [[n]] → הכמות של מצרך n (אחרי ההתאמה ומספר המנות) */
export function amountText(it, servings = 1) {
  const g = Math.round(it.grams * servings);
  if (it.qty) { const q = it.qty * servings; return `${fmtQty(q)} ${it.unit || 'יח׳'} (${g} ג׳)`; }
  return `${g} ג׳`;
}
export function fillSteps(steps, items, servings = 1, units = null) {
  return (steps || []).map(s => ({ ...s, text: String(s.text || '').replace(/\[\[units\]\]/g, units || '').replace(/\[\[(\d+)(:raw)?\]\]/g, (m, n, raw) => { const it = items[+n]; if (!it || it.removed) return ''; if (!raw) return amountText(it, servings); const p = prepOfChef(it, servings); return p?.kind === 'cook' ? `${p.amount} ג׳` : p?.kind === 'none' ? `${amountText(it, servings)} (משקל מוכן — אין הערכה למשקל לפני הבישול)` : p?.kind === 'raw' || !it.raw ? amountText(it, servings) : `${roundRaw(it.grams * servings / it.raw)} ג׳`; }) }));
}

/** בדיקת תקינות למתכון שמגיע מהמלווה (או מהמאגר) לפני שמירה */
export function validateRecipe(r) {
  const errs = [];
  if (!r || typeof r !== 'object') return ['מתכון ריק'];
  if (!String(r.name || '').trim()) errs.push('חסר שם מנה');
  if (!Array.isArray(r.ingredients) || r.ingredients.length < 2) errs.push('צריך לפחות שני מצרכים');
  if (!Array.isArray(r.steps) || r.steps.length < 2) errs.push('צריך לפחות שני שלבי הכנה');
  for (const [i, x] of (r.ingredients || []).entries()) {
    if (!x.foodId) errs.push(`למצרך ${i} (${x.name}) אין מזון מהמאגר`);
    if (!(+x.grams > 0)) errs.push(`למצרך ${i} (${x.name}) אין כמות בגרמים`);
    if (!SCALE.includes(x.scale)) errs.push(`למצרך ${i} סוג התאמה לא תקין`);
  }
  if (!(r.ingredients || []).some(x => x.scale === 'p')) errs.push('חסר מצרך חלבון ראשי (scale: p)');
  for (const s of r.steps || []) if (!s.title || !s.text) errs.push('לכל שלב צריך כותרת והסבר');
  return errs;
}

/** מצרכים שהמתכון אוסר לפי הפרופיל (אלרגיה, כשרות, סוג תזונה) — רשימת סיבות; ריק = מותר */
export function chefBlocked(recipe, profile = {}, filt) {
  const out = [];
  const al = new Set(profile.allergies || []);
  for (const a of recipe.allergens || []) if (al.has(a)) out.push('אלרגיה');
  if (recipe.proteinComp && filt && COMPONENTS[recipe.proteinComp] && (!filt.allowed(recipe.proteinComp) || !filt.auto(recipe.proteinComp))) out.push('לא מתאים לפרופיל האכילה');
  if (recipe.kosherInfo && ['pending', 'blocked'].includes(recipe.kosherInfo.status)) out.push(recipe.kosherInfo.status === 'pending' ? 'ממתין לבירור כשרות' : 'לא כשר');
  else if (profile.kosher && !recipe.kosherInfo && recipe.kosher === 'mixed') out.push('בשר וחלב');
  const avoid = (profile.avoid || []).map(s => String(s).trim()).filter(w => w.length > 1);
  const text = [recipe.name, ...(recipe.ingredients || []).map(i => i.name)].join(' ');
  if (avoid.some(w => text.includes(w))) out.push('מכיל משהו שביקשת להימנע ממנו');
  return out;
}

/**
 * המתכון להצגה ("איך מכינים?") לפי הכמויות שבצלחת בפועל. items — פריטי ההצעה או רשומות היומן.
 * אם המשתמש החליף או הוציא מצרך, המתכון של השף כבר לא תואם — מחזירים null (ומציגים מתכון שנבנה מהפריטים).
 */
export function chefView(recipe, items, { servings = 1, foods } = {}) {
  const pool = [...(items || [])];
  const aligned = [];
  for (const ing of recipe.ingredients || []) {
    if (ing.removed) { aligned.push({ removed: true, name: ing.name, grams: 0, foodId: ing.foodId }); continue; }
    const k = pool.findIndex(x => x.foodId === ing.foodId);
    if (k < 0) return null;
    const it = pool.splice(k, 1)[0];
    aligned.push({ ...it, name: ing.name, raw: +ing.raw || null, unit: ing.unitG ? ing.unit : it.unit, qty: ing.unitG ? (it.qty || Math.max(1, Math.round(it.grams / ing.unitG))) : null, food: foods?.get?.(ing.foodId), state: ing.state });
  }
  if (pool.length) return null;
  servings = Math.max(1, Math.min(12, Math.round(+servings) || 1));
  const u0 = (recipe.ingredients || []).find(g => g.scale === 'u'); const uIt = u0 && aligned.find(x => x.foodId === u0.foodId);
  const unitsN = recipe.uniform && uIt ? Math.max(1, Math.round(uIt.grams / u0.grams)) : null;
  return {
    title: recipe.name, flavor: recipe.flavor || null, servings, prepMin: +recipe.activeMin || +recipe.prepMin || 0, cookMin: +recipe.cookMin || 0, waitMin: +recipe.waitMin || 0, simple: false, chef: true,
    chefName: recipe.chef || recipe.source?.author || null, kosher: recipe.kosherInfo || null, kosherOf: recipe.kosherOf || null, mode: recipe.mode || 'plate', serves: recipe.serves || null, servesNote: recipe.servesNote || null, batch: recipe.batch || null, options: recipe.options || null, partNote: recipe.partNote || null,
    units: recipe.uniform && unitsN ? `${unitsTxt(recipe.uniform, unitsN * servings)} מתוך תבנית של ${recipe.uniform.yield}` : null,
    ingredients: aligned.filter(it => !it.removed).map(it => { const g = recipe.ingredients.find(x => x.foodId === it.foodId && x.name === it.name) || {}; return { name: it.name, amount: amountText(it, servings), state: stateOf(it, it.food), mine: !!g.mine, ...prepFields(it, servings), note: [g.mine ? g.why || null : null].filter(Boolean).join(' · ') || null, hechsher: (recipe.kosherInfo?.hechsher || {})[it.name] || null }; }),
    spices: recipe.spices || null,
    steps: fillSteps(recipe.steps, aligned, servings, recipe.uniform && unitsN ? unitsTxt(recipe.uniform, unitsN * servings) : null).map(s => ({ title: s.title, text: s.text, heat: s.heat || null, time: s.time || null, done: s.done || null, par: s.par || null, wait: !!s.wait })),
    notes: [], tip: recipe.tip || null, source: recipe.source || { type: 'app' }, changes: recipe.changes || [],
  };
}

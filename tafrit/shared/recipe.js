// "איך מכינים?" — מתכון מלא לכל ארוחה, נבנה מהפריטים שבאמת בצלחת (לא מטקסט קבוע).
// החלפת תוספת → המצרכים והשלבים מתעדכנים; מספר מנות → הכמויות מוכפלות (הערכים התזונתיים נשארים למנה אחת).
// הפונקציה דטרמיניסטית: אותם פריטים + אותו מספר מנות = אותו מתכון, גם אחרי רענון.
import { COMPONENTS, TEMPLATES } from './catalog.js';
import { qtyText, fmtQty } from './foods.js';
import { fillTitle } from './planner.js';
import { prepInfo } from './yields.js';

const COMP_BY_FOOD = new Map(Object.entries(COMPONENTS).map(([k, c]) => [c.id, k]));
export const compOf = it => (it.comp && COMPONENTS[it.comp] ? it.comp : COMP_BY_FOOD.get(it.foodId)) || null;

// ---- מצב הכמות: הערכים התזונתיים של המזון מבוססים על משקל אחרי בישול / לפני בישול ----
// cooked: שוקלים אחרי הכנה; raw/dry: שוקלים לפני; factor = משקל מבושל ÷ משקל לפני (להערכת הכמות לקנייה/לסיר)
const COOK = {
  rice: ['cooked', 3, 'אורז יבש'], brownRice: ['cooked', 2.6, 'אורז מלא יבש'], bulgur: ['cooked', 2.7, 'בורגול יבש'], couscous: ['cooked', 2.5, 'קוסקוס יבש'],
  ptitim: ['cooked', 2.4, 'פתיתים יבשים'], quinoa: ['cooked', 2.8, 'קינואה יבשה'], pasta: ['cooked', 2.3, 'פסטה יבשה'], riceNoodles: ['cooked', 2.4, 'אטריות אורז יבשות'],
  majadra: ['cooked', 2.6, 'אורז ועדשים יבשים יחד'], lentils: ['cooked', 2.5, 'עדשים יבשות'], chickpeas: ['cooked', 2.2, 'גרגרי חומוס יבשים (או מקופסה, מסוננים)'],
  potato: ['cooked', 0.85, 'תפוחי אדמה טריים'], sweetPotato: ['cooked', 0.85, 'בטטה טרייה'], potatoWedges: ['cooked', 0.8, 'תפוחי אדמה טריים'],
  chicken: ['cooked', 0.75, 'חזה עוף נא'], thigh: ['cooked', 0.75, 'פרגית נאה'], beef: ['cooked', 0.75, 'בקר טחון נא'], steak: ['cooked', 0.75, 'סטייק נא'],
  leanBeef: ['cooked', 0.75, 'בקר טחון רזה נא'], sirloin: ['cooked', 0.75, 'סינטה נאה'], turkeyPatty: ['cooked', 0.8, 'הודו טחון נא'], schnitzel: ['cooked', 0.85, 'חזה עוף נא (לפני ציפוי)'],
  salmon: ['cooked', 0.8, 'פילה סלמון נא'], tilapia: ['cooked', 0.8, 'פילה אמנון נא'], dennis: ['cooked', 0.8, 'פילה דניס נא'], seaBass: ['cooked', 0.8, 'פילה לברק נא'], cod: ['cooked', 0.8, 'פילה בקלה נא'],
  omelet: ['cooked', 0.9, 'ביצים'], scrambled: ['cooked', 0.9, 'ביצים'], hardEgg: ['cooked', 1, null], egg: ['raw', 1, null], chickenGround: ['raw', 0.75, null],
  broccoli: ['cooked', 1, 'ברוקולי טרי'], greenBeans: ['cooked', 1, 'שעועית ירוקה טרייה'], zucchini: ['cooked', 0.85, 'קישואים טריים'], peas: ['cooked', 1, 'אפונה קפואה'],
  searedOnion: ['cooked', 0.6, 'בצל טרי'], mushrooms: ['raw', 0.6, null], tofu: ['raw', 1, null], oats: ['dry', 1, null],
};
const OIL_INSIDE = { omelet: 'שמן זית', potatoWedges: 'שמן זית', cod: 'שמן זית', dennis: 'שמן', majadra: 'שמן זית', cabbageSalad: 'שמן', searedOnion: 'שמן', schnitzel: 'שמן קנולה', scrambled: 'שמן' };

// תבלינים — לא משנים את הערכים התזונתיים, מופיעים בנפרד
const SPICE = {
  shawarma: 'כמון, כורכום, פפריקה מתוקה, מלח ופלפל שחור', schnitzel: 'פירורי לחם, פפריקה, מלח ופלפל', arayes: 'כמון, פפריקה, מלח ופלפל שחור',
  chickenBalls: 'כמון, כורכום, מלח ופלפל שחור', pargitSkewers: 'בהרט או ראס אל חנות, מלח ופלפל', chickenLemon: 'פפריקה מתוקה, מלח ופלפל שחור',
  thighOven: 'פפריקה מתוקה ומעושנת, מלח ופלפל שחור', turkeyPatties: 'כמון, מלח ופלפל', chraime: 'פפריקה מתוקה, כמון, כורכום ומלח', fishTacos: 'כמון, פפריקה ומלח',
  seaBassSmashed: 'מלח גס ופלפל שחור', salmonTeriyaki: 'פלפל שחור', fishLemon: 'מלח, פלפל שחור ופפריקה', fishTahini: 'מלח, פלפל שחור וכמון',
  beefMeatballs: 'כמון, פפריקה, מלח ופלפל', sirloinStir: 'פלפל שחור', steakGrill: 'מלח גס ופלפל שחור גרוס', beefPasta: 'אורגנו, מלח ופלפל',
  lentilRice: 'כמון, מלח ופלפל', tofuStir: 'פלפל שחור', omelet: 'מלח ופלפל', eggPitaCottage: 'מלח ופלפל',
};

const ACTIVE = new Set(['shawarma', 'schnitzel', 'arayes', 'chickenBalls', 'pargitSkewers', 'chickenLemon', 'thighOven', 'turkeyPatties', 'chraime', 'fishTacos', 'seaBassSmashed', 'salmonTeriyaki', 'fishLemon', 'fishTahini', 'beefMeatballs', 'sirloinStir', 'steakGrill', 'beefPasta', 'lentilRice', 'tofuStir', 'omelet', 'eggPitaCottage']);
const ALIAS = { tahiniSauce: 'טחינה', greenTahini: 'טחינה', tahini: 'טחינה', oliveOil: 'שמן', lemon: 'לימון', garlic: 'שום', chili: 'חריף', cilantro: 'כוסברה', parsley: 'פטרוזיליה', soySauce: 'סויה', teriyaki: 'טריאקי', sesame: 'שומשום', onion: 'בצל', greenOnion: 'בצל ירוק', searedOnion: 'בצל', crushedTomatoes: 'עגבניות', tomatoSauce: 'רוטב עגבניות', lime: 'ליים', mango: 'מנגו', ginger: 'ג׳ינג׳ר', avocado: 'אבוקדו', hummusSpread: 'חומוס', almonds: 'שקדים', walnuts: 'אגוזי', peanutButter: 'חמאת בוטנים' };
const tplById = id => TEMPLATES.find(t => t.id === id) || null;
const FISH = new Set(['salmon', 'tilapia', 'dennis', 'seaBass', 'cod']);
const R = (a, b) => (a === b ? `${a}` : `${a}–${b}`);

/** שם קצר למצרך (בתוך משפט) */
const SHORT = { chicken: 'חזה העוף', thigh: 'הפרגית', beef: 'הבקר הטחון', steak: 'הסטייק', leanBeef: 'הבקר הטחון', sirloin: 'רצועות הסינטה', turkeyPatty: 'קציצות ההודו', schnitzel: 'השניצל',
  salmon: 'הסלמון', tilapia: 'פילה האמנון', dennis: 'פילה הדניס', seaBass: 'פילה הלברק', cod: 'פילה הבקלה', tofu: 'הטופו', chickenGround: 'העוף הטחון',
  rice: 'האורז', brownRice: 'האורז המלא', bulgur: 'הבורגול', couscous: 'הקוסקוס', ptitim: 'הפתיתים', quinoa: 'הקינואה', pasta: 'הפסטה', riceNoodles: 'אטריות האורז', majadra: 'המג׳דרה',
  potato: 'תפוחי האדמה', sweetPotato: 'הבטטה', potatoWedges: 'תפוחי האדמה' };
const sh = k => SHORT[k] || ('ה' + (COMPONENTS[k]?.name || '').split(/[ (]/)[0]);

/**
 * בונה מתכון.
 * items: [{ comp?, foodId, grams, unit?, qty?, label?, name? }] — הפריטים של הארוחה (רשומות יומן או פריטי הצעה)
 * opts: { templateId, servings, foodOf(item)→food, homeRecipes: [...], source, title }
 * מחזיר { title, servings, prepMin, cookMin, simple, ingredients[], spices, steps[], notes[] }
 */
export function buildRecipe(items, { templateId = null, servings = 1, foodOf = () => ({}), homeRecipes = [], source = null, title = null } = {}) {
  servings = Math.max(1, Math.min(12, Math.round(+servings) || 1));
  const list = (items || []).filter(i => i && +i.grams > 0).map(i => ({ ...i, comp: compOf(i), food: foodOf(i) || {} }));
  const by = Object.fromEntries(list.filter(i => i.comp).map(i => [i.comp, i]));
  const has = k => !!by[k];
  const tpl = templateId ? tplById(templateId) : null;
  const tid = tpl && ACTIVE.has(tpl.id) ? tpl.id : null;

  // ---- מצרכים ----
  const ingredients = list.map(i => ingredientOf(i, servings));
  const oilItem = by.oliveOil || null;
  for (const [k, oil] of Object.entries(OIL_INSIDE)) if (by[k]) {
    const fat = (+by[k].food.f || 0) * by[k].grams / 100 * servings;
    const tsp = Math.max(1, Math.round(fat * 0.6 / 4.5));
    ingredients.push({ name: oil, amount: `כ-${fmtQty(tsp)} ${tsp === 1 ? 'כפית' : 'כפיות'}`, state: null, note: `כבר כלול בערכים של ${COMPONENTS[k].name} — לא להוסיף מעבר לזה` });
  }

  // ---- סוגי מטבח: ארוחה מבחוץ / מתכון ביתי / מוצר בלי רכיב מוכר ----
  const notes = [];
  if (source === 'eatout') return finish({ title: title || 'ארוחה מבחוץ', servings, prepMin: 0, cookMin: 0, simple: true, ingredients, spices: null, steps: [step('מגישים', 'זו ארוחה ממסעדה או מבחוץ — אין צורך בהכנה. אם נשאר, שומרים במקרר בקופסה סגורה ומחממים עד שהמנה חמה לכל עומקה.', { time: '0 דק׳', done: 'המנה בצלחת' })], notes });
  for (const i of list) if (String(i.foodId).startsWith('r:')) {
    const r = homeRecipes.find(x => 'r:' + x.id === i.foodId);
    if (r) notes.push({ kind: 'home', name: r.name, text: r.note || '', items: (r.items || []).map(x => ({ name: foodOf({ foodId: x.foodId })?.n || x.foodId, amount: `${Math.round(x.grams * (i.grams * servings) / (+r.cookedGrams || (r.items || []).reduce((a, y) => a + +y.grams, 0) || 1))} ג׳` })) });
  }

  // ---- שלבים: מה מתחילים קודם, מה במקביל ----
  const steps = [];
  const carbs = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'carb');
  const carb = carbs.find(i => !COMPONENTS[i.comp].nocook && COOK[i.comp]) || carbs[0];
  const prot = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'protein');
  const mainP = prot.find(i => !COMPONENTS[i.comp].nocook) || null;
  const coldP = prot.filter(i => COMPONENTS[i.comp].nocook);
  const consumed = new Set(); // רכיבים שכבר בושלו בתוך המנה העיקרית (פלפל בחריימה, ירקות בווק)
  let cookedVeg = [], freshVeg = [];
  const fruit = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'fruit');
  const unknown = list.filter(i => !i.comp && !String(i.foodId).startsWith('r:'));
  const home = list.filter(i => String(i.foodId).startsWith('r:'));
  const oil = oilItem ? `${amt(oilItem, servings)} שמן זית` : null;
  const panOil = oil ? `מחממים במחבת ${oil}` : 'מחממים מחבת נון-סטיק בלי להוסיף שמן (אין שמן ברשימת המצרכים)';
  const cooking = list.some(i => i.comp && !COMPONENTS[i.comp].nocook && COMPONENTS[i.comp].role !== 'fat') || unknown.some(i => prepOf(i, 1)?.kind === 'cook');

  // מתכון פשוט: רק הרכבה (יוגורט ופרי, קוטג׳ ולחם, כריך)
  if (!cooking && !home.length) {
    const s = assemblySteps(list, by, servings);
    for (const i of unknown) s.splice(s.length - 1, 0, step(`מוסיפים ${nameOf(i)}`, `${amt(i, servings)} — כמו שהוא, בלי הכנה נוספת.`, { time: '1 דק׳' }));
    return finish({ title: title || mealTitle(list, tpl), servings, prepMin: Math.max(3, s.length * 2), cookMin: 0, simple: true, ingredients, spices: null, steps: s, notes });
  }

  // 1. חימום תנור
  const ovenT = ovenTemp(list, tid, by);
  if (ovenT) steps.push(step('מחממים תנור', `מדליקים תנור על ${ovenT}° (טורבו/חום עליון-תחתון) ומרפדים תבנית בנייר אפייה.`, { heat: `תנור ${ovenT}°`, time: '10 דק׳ חימום', done: 'נורית התנור כבתה', par: 'בזמן שהתנור מתחמם ממשיכים לשלב הבא' }));

  // 2. הפחמימה שלוקחת הכי הרבה זמן מתחילה ראשונה (פרט ללחם/פיתה — חימום בסוף)
  const longCarb = carb && carbCook(carb, servings, oil, ovenT);
  if (longCarb && longCarb.first) steps.push(...longCarb.steps);

  // 3. המנה העיקרית
  if (mainP) steps.push(...proteinSteps(mainP, { tid, by, servings, oil, panOil, ovenT, consumed }));
  cookedVeg = list.filter(i => ['broccoli', 'greenBeans', 'zucchini', 'peas', 'mushrooms'].includes(i.comp) && !consumed.has(i.comp));
  freshVeg = list.filter(i => ['salad', 'cucumber', 'tomato', 'pepper', 'carrot', 'redCabbage', 'cabbageSalad'].includes(i.comp) && !consumed.has(i.comp));
  for (const i of home) steps.push(step(`מחממים את ${i.food.n || 'המנה הביתית'}`, `מנה של ${amt(i, servings)} מהמתכון הביתי שלך. מחממים במיקרוגל 2–3 דקות או בסיר קטן על אש בינונית, מערבבים באמצע.`, { heat: 'אש בינונית / מיקרוגל', time: '3–5 דק׳', done: 'אדים עולים מכל המנה' }));

  // 4. ירקות מבושלים
  for (const v of cookedVeg) steps.push(vegCook(v, servings, oil, by));
  if (longCarb && !longCarb.first) steps.push(...longCarb.steps);

  // 5. טרי: סלט וירקות חתוכים, פרי, חלבון קר
  if (freshVeg.length) steps.push(freshStep(freshVeg, by, servings));
  for (const p of coldP) steps.push(step(`מכינים את ${COMPONENTS[p.comp].name}`, `${amt(p, servings)}${p.comp === 'tuna' ? ' — מסננים היטב מהמים ומפוררים במזלג' : ' — כמו שהוא, מהמקרר'}.`, { time: '1–2 דק׳' }));
  for (const i of unknown) steps.push(unknownStep(i, servings, panOil));

  // 6. רטבים
  const sauce = sauceStep(by, servings, tid);
  if (sauce) steps.push(sauce);

  // 7. הגשה
  steps.push(serveStep(list, by, servings, tid, fruit));
  // כל מצרך (כולל שמן, רטבים ותיבול) חייב להופיע בשלבים — מה שלא שובץ נכנס לשלב ההגשה
  const left = list.filter(i => i.comp && ['sauce', 'fat'].includes(COMPONENTS[i.comp].role) && !consumed.has(i.comp) && !steps.some(st => st.text.includes(amt(i, servings)) && st.text.includes(ALIAS[i.comp] || COMPONENTS[i.comp].name.split(' ')[0])));
  if (left.length) { const last = steps[steps.length - 1]; last.text += ` מוסיפים לצלחת: ${left.map(i => `${amt(i, servings)} ${COMPONENTS[i.comp].name}${i.comp === 'oliveOil' ? ' (מזלפים מעל)' : ''}`).join(', ')}.`; }

  for (let k = steps.length - 1; k >= 0; k--) if (!steps[k]) steps.splice(k, 1);
  const prepMin = Math.min(25, 5 + (freshVeg.length ? 5 : 0) + (mainP ? 5 : 0) + (sauce ? 3 : 0));
  const cookMin = Math.max(tpl?.time ? tpl.time - prepMin : 0, ...steps.map(s => s.min || 0));
  return finish({ title: title || mealTitle(list, tpl), servings, prepMin, cookMin, simple: false, ingredients, spices: tid ? SPICE[tid] || null : mainP ? 'מלח ופלפל שחור' : null, steps, notes });
}

function finish(r) { r.steps = r.steps.filter(Boolean); return r; }
function step(title, text, { heat = null, time = null, done = null, par = null, min = 0 } = {}) { return { title, text, heat, time, done, par, min }; }
const nameOf = i => i.label || COMPONENTS[i.comp]?.name || i.food.n || i.name || 'פריט';
function mealTitle(list, tpl) {
  const its = list.filter(i => i.comp).map(i => ({ comp: i.comp, role: COMPONENTS[i.comp].role, name: COMPONENTS[i.comp].name }));
  if (tpl?.title) return fillTitle(tpl.title, its);
  if (tpl?.name) return tpl.name;
  if (its.some(i => i.role === 'protein') && its.length >= 2) return fillTitle(its.some(i => i.role === 'carb') ? '{p} עם {c} ו{v}' : '{p} עם {v}', its);
  return list.slice(0, 3).map(nameOf).join(', ');
}

/** כמות למצרך, כפול מספר המנות */
function amt(i, servings) {
  const g = i.grams * servings; const q = i.qty ? i.qty * servings : null;
  if (i.food && (i.food.u || i.food.pp) && (i.unit || !i.food.u)) return qtyText(i.food, g, i.unit, q);
  return q && i.unit && i.unit !== 'g' ? `${fmtQty(q)} ${i.unit} (${Math.round(g)} ג׳)` : `${Math.round(g)} ג׳`;
}
// כמה לשקול לפני הבישול — אותו חישוב כמו בכרטיס הארוחה (shared/yields.js)
function prepOf(i, s) { const c = i.comp ? COOK[i.comp] : null; return prepInfo(i.food, i.grams * s, `${nameOf(i)} ${COMPONENTS[i.comp]?.name || ''}`, { state: c?.[0] || undefined }); }
/** "195–220 ג׳ סטייק נא" לשלבים, או הכמות המוכנה כשאין הערכה */
const preTxt = (i, s, a) => { const p = prepOf(i, s); return p?.kind === 'cook' ? `${p.amount} ג׳ ${p.noun}` : a; };
function ingredientOf(i, servings) {
  const c = i.comp ? COOK[i.comp] : null; const st = c ? c[0] : i.food.st || null;
  const state = st === 'cooked' ? 'אחרי בישול' : st === 'raw' || st === 'dry' ? 'לפני בישול' : null;
  const p = prepOf(i, servings);
  const prep = p?.kind === 'cook' ? p.text.replace(/^להכנה — /, '') : p?.kind === 'none' ? 'משקל לפני הבישול: אין הערכה זמינה' : p?.kind === 'raw' ? p.text : null;
  const note = i.comp === 'chickpeas' ? 'אפשר גם מקופסה, מסוננים ושטופים' : null;
  return { name: nameOf(i), amount: amt(i, servings), state, note, prep, prepKind: p?.kind || null };
}

function ovenTemp(list, tid, by) {
  if (['chickenLemon', 'thighOven', 'turkeyPatties', 'seaBassSmashed', 'salmonTeriyaki', 'fishLemon', 'fishTahini'].includes(tid)) {
    const okP = list.some(i => i.comp && (FISH.has(i.comp) || ['chicken', 'thigh', 'turkeyPatty'].includes(i.comp)));
    if (okP) return FISH.has(list.find(i => FISH.has(i.comp))?.comp) && tid !== 'seaBassSmashed' ? 200 : 210;
  }
  if (by.potato || by.sweetPotato || by.potatoWedges || by.schnitzel) return 210;
  if (!tid && list.some(i => FISH.has(i.comp) && i.comp !== 'tuna')) return 200;
  if (!tid && by.turkeyPatty) return 200;
  return null;
}

// מצרך בלי רכיב מוכר שמבשלים (למשל סטייק סקירט שנוסף בשם): שלב שקילה + הכנה לפי סוג המזון
const DONE_BY = {
  beef: ['אש גבוהה מאוד / גריל', '3–4 דק׳ לכל צד (נתח דק) + 5 דק׳ מנוחה', 'שחום מבחוץ; בפנים לפי הטעם — מנוחה לפני פריסה נגד הסיבים'],
  ground: ['אש בינונית-גבוהה', '8–10 דק׳', 'אין ורוד והנוזלים התאדו'],
  poultry: ['אש בינונית-גבוהה', '6–8 דק׳ לכל צד', 'לבן לגמרי בפנים והמיץ שקוף'],
  fish: ['אש בינונית-גבוהה / תנור 200°', '8–12 דק׳', 'הבשר אטום ונפרד בקלות במזלג'],
  grain: ['רתיחה ואז אש קטנה', 'לפי האריזה', 'רך והמים נספגו'],
  veg: ['אש בינונית-גבוהה', '6–10 דק׳', 'רך עם קצוות שחומים'],
};
const KIND_OF = { skirt: 'beef', flank: 'beef', ribeye: 'beef', steak: 'beef', groundPatty: 'ground', ground: 'ground', turkeyGround: 'ground', breast: 'poultry', thigh: 'poultry',
  salmon: 'fish', trout: 'fish', tunaFresh: 'fish', cod: 'fish', seabass: 'fish', tilapia: 'fish', whiteFish: 'fish',
  riceNoodles: 'grain', brownRice: 'grain', rice: 'grain', ptitim: 'grain', pasta: 'grain', bulgur: 'grain', couscous: 'grain', quinoa: 'grain', lentils: 'grain', chickpeas: 'grain' };
function unknownStep(i, s, panOil) {
  const p = prepOf(i, s); const a = amt(i, s); const n = nameOf(i);
  if (p?.kind !== 'cook') return step(`מוסיפים ${n}`, `${a} — ${i.food.st === 'cooked' ? 'מחממים במיקרוגל 1–2 דקות אם הוא מוכן מראש' : 'כמו שהוא'}.`, { time: '1–2 דק׳' });
  const [heat, time, done] = DONE_BY[KIND_OF[p.rule]] || DONE_BY.veg;
  const how = KIND_OF[p.rule] === 'grain' ? 'מבשלים לפי הוראות האריזה' : KIND_OF[p.rule] === 'beef' ? `מייבשים, מפזרים מלח גס ופלפל, ו${panOil.startsWith('מחממים במחבת') ? panOil.replace('מחממים במחבת', 'צולים במחבת עם') : 'צולים במחבת ברזל חמה מאוד או בגריל'}` : `מתבלים ומבשלים (${p.verb.replace(/^ה/, '')})`;
  return step(`מכינים ${n}`, `שוקלים ${p.amount} ג׳ ${p.noun} (לפני ${p.verb}). ${how}. אחרי ההכנה יוצא בערך ${a} — זה המשקל שנרשם ביומן.`, { heat, time, done, min: 12 });
}

// ---- פחמימות ----
function carbCook(i, s, oil, ovenT) {
  const oven = `תנור ${ovenT || 210}°`;
  const k = i.comp; const a = amt(i, s); const c = COOK[k]; const pp = prepOf(i, s); const dry = preTxt(i, s, a);
  const pot = (name, water, simmer, rest, extra = '') => ({ first: true, steps: [step(`מבשלים ${name}`, `שוטפים ${dry} ושמים בסיר עם ${water} ומעט מלח${extra}. מביאים לרתיחה, מנמיכים לאש הכי קטנה ומכסים.`, { heat: 'רתיחה ואז אש קטנה מכוסה', time: `${simmer} דק׳ + ${rest} דק׳ מנוחה`, done: 'כל המים נספגו ויש חורים קטנים על פני השטח', par: 'לא פותחים את המכסה — בינתיים ממשיכים למנה העיקרית', min: simmer + rest })] });
  const w = (ratio) => `${Math.round((pp?.kind === 'cook' ? pp.mid : i.grams * s / c[1]) * ratio)} מ״ל מים`;
  switch (k) {
    case 'rice': return pot('אורז', w(1.5), 15, 10);
    case 'brownRice': return pot('אורז מלא', w(2.2), 40, 10);
    case 'bulgur': return pot('בורגול', w(1.7), 12, 10);
    case 'quinoa': return pot('קינואה', w(2), 15, 5);
    case 'ptitim': return pot('פתיתים', w(1.4), 10, 5, oil ? '' : ' (קולים 2 דקות בסיר יבש לפני המים)');
    case 'majadra': return { first: true, steps: [step('מבשלים את המג׳דרה', `שוטפים עדשים חומות ואורז ביחס 1:1 (אין הערכה מדויקת למשקל היבש — מכינים כמות ושוקלים ${a} מוכן לצלחת). מבשלים את העדשים 10 דקות במים רותחים, מוסיפים את האורז, מים בגובה 1.5 ס״מ מעל, כמון ומלח, ומבשלים מכוסה על אש קטנה.`, { heat: 'אש קטנה מכוסה', time: '30 דק׳ + 10 דק׳ מנוחה', done: 'האורז רך והמים נספגו', par: 'בינתיים מכינים את המנה העיקרית', min: 40 })] };
    case 'couscous': return { first: false, steps: [step('מכינים קוסקוס', `שמים ${dry} בקערה, יוצקים ${w(1.1)} רותחים עם קורט מלח, מכסים בצלחת.`, { heat: 'קומקום', time: '5 דק׳ מנוחה', done: 'הגרגירים תפחו — מפרידים במזלג', min: 5 })] };
    case 'pasta': return { first: true, steps: [step('מבשלים פסטה', `מרתיחים סיר גדול עם 2 ליטר מים ומלח. מוסיפים ${dry} ומבשלים לפי זמן האריזה פחות דקה. שומרים חצי כוס ממי הבישול ומסננים.`, { heat: 'אש גבוהה, רתיחה מלאה', time: '9–11 דק׳', done: 'אל דנטה — רכה מבחוץ ועם התנגדות קלה בביס', par: 'בזמן שהמים רותחים מתחילים את הרוטב', min: 11 })] };
    case 'riceNoodles': return { first: false, steps: [step('משרים אטריות אורז', `מכסים ${dry} במים רותחים מהקומקום ומשאירים להשרות, ואז מסננים ושוטפים במים קרים.`, { heat: 'קומקום', time: '6–8 דק׳', done: 'האטריות רכות וגמישות', min: 8 })] };
    case 'potato': case 'sweetPotato': { const n = k === 'potato' ? 'תפוחי האדמה' : 'הבטטה';
      return { first: true, steps: [step(`אופים את ${n}`, `שוטפים ${preTxt(i, s, a)}, חותכים לקוביות של 3 ס״מ${oil ? ` ומערבבים עם חצי מה${oil.replace(/^[^ ]+ /, '')}` : ' (בלי שמן — על נייר אפייה)'} ומלח. מניחים בשכבה אחת בתבנית.`, { heat: oven, time: ovenT && ovenT < 210 ? '40–45 דק׳' : '35–40 דק׳', done: 'מזלג נכנס בקלות והקצוות זהובים', par: 'בזמן האפייה מכינים את שאר הארוחה', min: 40 })] }; }
    case 'potatoWedges': return { first: true, steps: [step('אופים פלחי תפוחי אדמה', `חותכים ${preTxt(i, s, a)} לפלחים, מערבבים עם השמן שבמתכון ומלח, ומניחים בשכבה אחת עם הקליפה למטה.`, { heat: oven, time: '35–40 דק׳ (הופכים באמצע)', done: 'זהובים ופריכים מבחוץ, רכים בפנים', par: 'בינתיים מכינים את המנה העיקרית', min: 40 })] };
    case 'oats': return null;
    case 'pita': case 'wwPita': case 'bread': case 'lightBread': case 'tortilla': case 'cornTortilla': case 'challah': case 'riceCakes': return null; // מטפלים בהגשה
    default: return null;
  }
}

// ---- מנה עיקרית ----
function proteinSteps(i, { tid, by, servings: s, oil, panOil, ovenT, consumed }) {
  const r = proteinSteps0(i, { tid, by, servings: s, oil, panOil, ovenT, consumed });
  return r.filter(Boolean);
}
function proteinSteps0(i, { tid, by, servings: s, oil, panOil, ovenT, consumed }) {
  const k = i.comp; const a = amt(i, s); const nm = sh(k); const raw = preTxt(i, s, a);
  const lemon = by.lemon ? ` ו${amt(by.lemon, s)} מיץ לימון` : '';
  const garlic = by.garlic ? `, ${amt(by.garlic, s)} שום כתוש` : '';
  const isFish = FISH.has(k);
  // סגנון לפי התבנית — רק אם החלבון בפועל מתאים לה (אחרי החלפה חוזרים לדרך הבסיסית של המצרך)
  const fits = (...ks) => ks.includes(k);
  if (tid === 'shawarma' && fits('chicken', 'thigh')) return [
    step(`פורסים ומתבלים את ${nm}`, `פורסים ${raw} לרצועות דקות (1 ס״מ) ומערבבים עם התבלינים.`, { time: '5 דק׳' }),
    step('צורבים שווארמה', `${panOil}. מפזרים את הרצועות בשכבה אחת ולא מזיזים 2 דקות, ואז מערבבים.`, { heat: 'אש גבוהה', time: '6–8 דק׳', done: 'הקצוות משחימים והעוף לבן לגמרי בפנים', min: 8 }),
    by.searedOnion ? step('צורבים בצל', `באותה מחבת צורבים ${amt(by.searedOnion, s)} בצל צרוב (בצל טרי פרוס; שוקלים את הכמות אחרי הצריבה).`, { heat: 'אש בינונית-גבוהה', time: '5–6 דק׳', done: 'רך ושחום בקצוות' }) : null];
  if (tid === 'schnitzel' && fits('schnitzel')) return [
    step('מכינים את השניצלים', `פורסים ${raw} לפרוסות דקות (1 ס״מ), טובלים בביצה טרופה ומצפים בפירורי לחם.`, { time: '10 דק׳' }),
    step('אופים או מטגנים', `מניחים על נייר אפייה ומרססים קלות מהשמן שכבר כלול בערכים — או מטגנים במחבת עם שכבת שמן דקה.`, { heat: `תנור ${ovenT || 210}° / אש בינונית-גבוהה`, time: '18–20 דק׳ בתנור (הופכים באמצע) / 3 דק׳ לכל צד במחבת', done: 'זהוב ופריך, והמיץ שיוצא שקוף', min: 20 })];
  if (tid === 'arayes' && fits('chickenGround')) return [
    step('מכינים מלית', `מערבבים ${a} עוף טחון עם התבלינים${by.onion ? ' וחצי מהבצל קצוץ דק' : ''}.`, { time: '5 דק׳' }),
    step('ממלאים ונוצלים', `חוצים את הפיתה, ממרחים את המלית בשכבה דקה בפנים וסוגרים. ${oil ? `מברישים את הפיתה מבחוץ ב${oil}` : 'מניחים במחבת יבשה'}.`, { heat: 'אש בינונית', time: '5–6 דק׳ לכל צד', done: 'הפיתה פריכה והבשר בפנים לבן ולא ורוד', min: 12 })];
  if (tid === 'chickenBalls' && fits('chickenGround')) { if (by.peas) consumed.add('peas'); return [
    step('מכינים קציצות', `מערבבים ${a} עוף טחון${garlic} ותבלינים, ויוצרים קציצות בגודל של כדור פינג-פונג.`, { time: '10 דק׳' }),
    step('מבשלים ברוטב לימון', `${oil ? `מחממים בסיר רחב ${oil}, ` : ''}מוסיפים כוס מים${lemon} ומלח, מביאים לרתיחה ומניחים את הקציצות${by.peas ? `. אחרי 15 דקות מוסיפים ${amt(by.peas, s)} אפונה` : ''}.`, { heat: 'רתיחה ואז אש בינונית-נמוכה מכוסה', time: '25 דק׳', done: 'הקציצות לבנות לגמרי בפנים והרוטב הסמיך', min: 25 })]; }
  if (tid === 'pargitSkewers' && fits('thigh')) return [
    step('משפדים את הפרגית', `חותכים ${raw} לקוביות של 3 ס״מ, מתבלים ומשפדים.`, { time: '7 דק׳' }),
    step('צולים', 'צולים על גריל או במחבת פסים לוהטת, הופכים כל 3 דקות.', { heat: 'אש גבוהה', time: '12–14 דק׳', done: 'שחום מכל הצדדים, ובחיתוך — בלי ורוד', min: 14 })];
  if (tid === 'chraime' && isFish) { consumed.add('pepper'); return [
    step('מכינים את הרוטב', `${oil ? `מחממים בסיר רחב ${oil}` : 'מחממים סיר רחב'}, מטגנים ${by.garlic ? amt(by.garlic, s) + ' שום' : 'שום'}${by.pepper ? ` ו${amt(by.pepper, s)} פלפל ברצועות` : ''}${by.chili ? ` עם ${amt(by.chili, s)} פלפל חריף` : ''} ומוסיפים ${by.crushedTomatoes ? amt(by.crushedTomatoes, s) + ' עגבניות מרוסקות' : 'עגבניות מרוסקות'}, התבלינים וחצי כוס מים.`, { heat: 'אש בינונית', time: '10 דק׳', done: 'הרוטב מבעבע וסמיך מעט', min: 10 }),
    step(`מבשלים את ${nm} ברוטב`, `מניחים ${raw} בתוך הרוטב, מכסים ומבשלים.`, { heat: 'אש בינונית-נמוכה מכוסה', time: '12–15 דק׳', done: 'הדג לבן ומתפרק בקלות במזלג', min: 15 })]; }
  if (tid === 'fishTacos' && isFish) return [
    step(`צורבים את ${nm}`, `מתבלים ${raw}${by.lime ? ' בחצי ממיץ הליים' : ''} ובתבלינים. ${panOil} וצורבים.`, { heat: 'אש בינונית-גבוהה', time: '3 דק׳ לכל צד', done: 'הדג לבן ומתפרק לפתיתים', min: 6 })];
  if (tid === 'salmonTeriyaki' && fits('salmon')) return [
    step('אופים סלמון בטריאקי', `מניחים ${raw} בתבנית, מברישים ב${by.teriyaki ? amt(by.teriyaki, s) + ' רוטב טריאקי' : 'רוטב טריאקי'}${by.sesame ? ` ומפזרים ${amt(by.sesame, s)} שומשום` : ''}.`, { heat: `תנור ${ovenT || 200}°`, time: '12–15 דק׳', done: 'הסלמון ורדרד-אטום ומתפרק בקלות במרכז', min: 15 })];
  if (tid === 'beefMeatballs' && fits('leanBeef', 'beef')) return [
    step('יוצרים קציצות', `מערבבים ${raw}${garlic} ותבלינים, ויוצרים 8–10 קציצות.`, { time: '10 דק׳' }),
    step('מבשלים ברוטב עגבניות', `${oil ? `${panOil}, משחימים את הקציצות 2 דקות מכל צד, ` : 'מניחים את הקציצות בסיר, '}מוסיפים ${by.tomatoSauce ? amt(by.tomatoSauce, s) + ' רוטב עגבניות' : 'רוטב עגבניות'} וחצי כוס מים ומכסים.`, { heat: 'אש בינונית-נמוכה מכוסה', time: '20–25 דק׳', done: 'הקציצות חומות לגמרי בפנים והרוטב הסמיך', min: 25 })];
  if (tid === 'beefPasta' && fits('leanBeef', 'beef')) return [
    step('מכינים רוטב בולונז', `${panOil}, מוסיפים ${raw} ומפוררים בכף עץ עד שמשחים. מוסיפים ${by.tomatoSauce ? amt(by.tomatoSauce, s) + ' רוטב עגבניות' : 'רוטב עגבניות'}, תבלינים וחצי כוס מים.`, { heat: 'אש בינונית-גבוהה ואז קטנה', time: '5 דק׳ השחמה + 15 דק׳ בישול', done: 'הבשר חום לגמרי והרוטב סמיך', min: 20 })];
  if ((tid === 'sirloinStir' || tid === 'tofuStir') && fits('sirloin', 'tofu', 'chicken')) { const wv = ['pepper', 'broccoli', 'mushrooms', 'zucchini', 'greenBeans'].filter(k => by[k]); wv.forEach(k => consumed.add(k)); const vt = wv.length ? wv.map(k => `${amt(by[k], s)} ${COMPONENTS[k].name}`).join(', ') + ' חתוכים לרצועות' : 'הירקות'; return [
    step(`מקפיצים את ${nm}`, `חותכים ${raw} ${k === 'tofu' ? 'לקוביות של 2 ס״מ ומייבשים במגבת' : 'לרצועות דקות'}. ${panOil.replace('במחבת', 'בווק או במחבת גדולה')} וצורבים בשכבה אחת.`, { heat: 'אש גבוהה מאוד', time: k === 'tofu' ? '8 דק׳' : '3–4 דק׳', done: k === 'tofu' ? 'זהוב ופריך מכל הצדדים' : 'שחום מבחוץ, ורדרד-עדין בפנים', min: 8 }),
    step('מוסיפים ירקות ורוטב', `מוציאים לצלחת, מקפיצים באותו ווק ${vt}${garlic} 3 דקות, מוסיפים ${by.soySauce ? amt(by.soySauce, s) + ' רוטב סויה' : 'רוטב סויה'} ומחזירים את ${nm}.`, { heat: 'אש גבוהה', time: '3–4 דק׳', done: 'הירקות עדיין פריכים והכול מבריק מהרוטב' })]; }
  if (tid === 'steakGrill' && fits('steak')) return [
    step('מוציאים את הסטייק מהמקרר', `מוציאים ${raw} 20 דקות לפני הצלייה, מייבשים בנייר ומתבלים במלח גס.`, { time: '20 דק׳ (במקביל)' }),
    step('צולים סטייק', `${oil ? `מברישים את הסטייק ב${oil}` : 'מחבת פסים יבשה'}, צולים בלי להזיז.`, { heat: 'אש גבוהה מאוד', time: '3–4 דק׳ לכל צד (מדיום)', done: 'מדחום 55–57° במרכז למדיום', min: 8 }),
    step('מנוחה', 'מעבירים לקרש, מכסים ברפרוף ופורסים נגד הסיבים.', { time: '5 דק׳', done: 'המיצים נשארים בבשר בחיתוך' })];
  if (tid === 'lentilRice' && fits('lentils')) return [step('מבשלים עדשים', `שוטפים ${raw}, מבשלים במים רותחים עם כמון ומלח.`, { heat: 'רתיחה ואז אש בינונית', time: '20–25 דק׳', done: 'העדשים רכות ושומרות על צורתן', min: 25 })];

  // דרך הבסיס למצרך
  switch (k) {
    case 'chicken': case 'thigh': {
      if (ovenT && ['chickenLemon', 'thighOven'].includes(tid) || ovenT && !by.searedOnion && tid) return [
        step(`מתבלים את ${nm}`, `מערבבים ${raw}${garlic}${lemon}, התבלינים${oil ? ` ו${oil}` : ''}.`, { time: '5 דק׳' }),
        step(`אופים את ${nm}`, 'מניחים בתבנית בשכבה אחת.', { heat: `תנור ${ovenT}°`, time: k === 'chicken' ? '18–22 דק׳' : '30–35 דק׳', done: k === 'chicken' ? 'לבן לגמרי בחיתוך, המיץ שקוף (74° במדחום)' : 'שחום, נפרד בקלות, בלי ורוד ליד העצם', min: k === 'chicken' ? 22 : 35 })];
      return [
        step(`מכינים את ${nm}`, `${k === 'chicken' ? `פורסים ${raw} לפרוסות בעובי אחיד (2 ס״מ)` : `מייבשים ${raw} בנייר`} ומתבלים במלח ופלפל${garlic}.`, { time: '5 דק׳' }),
        step(`צורבים את ${nm}`, `${panOil} ומניחים את ה${k === 'chicken' ? 'פרוסות' : 'פרגיות'} בשכבה אחת.`, { heat: 'אש בינונית-גבוהה', time: k === 'chicken' ? '4–5 דק׳ לכל צד' : '6–7 דק׳ לכל צד', done: k === 'chicken' ? 'לבן לגמרי בחיתוך, המיץ שקוף' : 'שחום מבחוץ, בלי ורוד בפנים', min: k === 'chicken' ? 10 : 14 })];
    }
    case 'chickenGround': case 'leanBeef': case 'beef': case 'turkeyPatty':
      if (k === 'turkeyPatty' || (k === 'leanBeef' && ovenT)) return [
        step('יוצרים קציצות', `מערבבים ${raw}${garlic} ותבלינים, ויוצרים קציצות שטוחות (2 ס״מ).`, { time: '10 דק׳' }),
        step('אופים את הקציצות', 'מניחים על נייר אפייה בשכבה אחת.', { heat: `תנור ${ovenT || 200}°`, time: '18–20 דק׳ (הופכים באמצע)', done: 'חומות לגמרי בפנים, בלי ורוד', min: 20 })];
      return [step(`מבשלים את ${nm}`, `${panOil}, מוסיפים ${raw} ומפוררים בכף עץ. מתבלים במלח ופלפל${garlic}.`, { heat: 'אש בינונית-גבוהה', time: '8–10 דק׳', done: 'אין יותר חלקים ורודים והנוזלים התאדו', min: 10 })];
    case 'steak': case 'sirloin': return [
      step(`צורבים את ${nm}`, `מייבשים ${raw} בנייר ומתבלים במלח. ${panOil} עד שהיא מעשנת קלות.`, { heat: 'אש גבוהה מאוד', time: k === 'steak' ? '3–4 דק׳ לכל צד' : '3 דק׳', done: k === 'steak' ? 'קרום חום, ומדחום 55–57° במרכז' : 'שחום מבחוץ', min: 8 }),
      step('מנוחה ופריסה', 'מניחים על קרש 5 דקות ופורסים נגד הסיבים.', { time: '5 דק׳', done: 'המיצים נשארים בבשר' })];
    case 'schnitzel': return [step('מכינים שניצל', `מצפים ${raw} בביצה ופירורי לחם. אופים על נייר אפייה או מטגנים בשכבת שמן דקה (השמן כבר כלול בערכים).`, { heat: ovenT ? `תנור ${ovenT}°` : 'אש בינונית-גבוהה', time: ovenT ? '18–20 דק׳' : '3 דק׳ לכל צד', done: 'זהוב ופריך, בלי ורוד בחיתוך', min: 20 })];
    case 'salmon': case 'tilapia': case 'dennis': case 'seaBass': case 'cod':
      if (ovenT) return [
        step(`מתבלים את ${nm}`, `מניחים ${raw} בתבנית עם העור למטה${garlic}${lemon}${oil ? `, מזלפים ${oil}` : ''}, מלח ופלפל.`, { time: '5 דק׳' }),
        step(`אופים את ${nm}`, by.tahiniSauce && tid === 'fishTahini' ? 'אופים 10 דקות, מוציאים, יוצקים מעל חצי מהטחינה ומחזירים לתנור.' : 'מכניסים לרף האמצעי.', { heat: `תנור ${ovenT}°`, time: k === 'salmon' ? '12–15 דק׳' : '14–18 דק׳', done: 'הדג אטום ומתפרק בקלות במזלג', min: 18 })];
      return [step(`צורבים את ${nm}`, `מייבשים ${raw} ומתבלים. ${panOil} ומניחים עם העור למטה.`, { heat: 'אש בינונית-גבוהה', time: '3–4 דק׳ ועוד 2 אחרי ההיפוך', done: 'הדג אטום ומתפרק לפתיתים', min: 6 })];
    case 'tofu': return [step('צורבים טופו', `חותכים ${a} לקוביות ומייבשים במגבת. ${panOil} וצורבים מכל הצדדים.`, { heat: 'אש בינונית-גבוהה', time: '8–10 דק׳', done: 'זהוב ופריך', min: 10 })];
    case 'lentils': return [step('מבשלים עדשים', `שוטפים ${raw} ומבשלים במים רותחים עם קורט מלח.`, { heat: 'רתיחה ואז אש בינונית', time: '20–25 דק׳', done: 'העדשים רכות ושומרות על צורתן', min: 25 })];
    case 'chickpeas': return [step('מכינים גרגרי חומוס', `מסננים ושוטפים ${a} גרגרי חומוס מבושלים (או מקופסה) ומחממים בסיר קטן עם 2 כפות מים.`, { heat: 'אש בינונית', time: '3–4 דק׳', done: 'חמים לכל עומקם', min: 4 })];
    case 'egg': return [step('מכינים ביצים', `${panOil}, שוברים ${a} ומטגנים כמו שאוהבים (עין או חביתה). מתבלים במלח ופלפל.`, { heat: 'אש בינונית', time: '3–4 דק׳', done: 'החלבון לבן ויציב לגמרי', min: 4 })];
    case 'omelet': return [
      step('טורפים ביצים', `טורפים ${COOK.omelet[2] ? `${Math.max(1, Math.round(i.grams * s / 0.9 / 58))} ביצים` : a} עם מלח ופלפל${by.salad || by.tomato ? '' : ''}.`, { time: '2 דק׳' }),
      step('מכינים חביתה', 'מחממים מחבת עם השמן שבמתכון (כבר כלול בערכים), יוצקים, ומקפלים כשהתחתית יציבה.', { heat: 'אש בינונית', time: '3–4 דק׳', done: 'זהובה מלמטה ויציבה במרכז', min: 4 })];
    case 'scrambled': return [step('מכינים ביצים מקושקשות', `טורפים ${Math.max(1, Math.round(i.grams * s / 0.9 / 58))} ביצים, יוצקים למחבת חמה עם השמן שבמתכון ומערבבים לאט עם מרית.`, { heat: 'אש בינונית-נמוכה', time: '3 דק׳', done: 'רכות ומבריקות, בלי נוזל', min: 3 })];
    case 'hardEgg': return [step('מבשלים ביצים קשות', `שמים ${a} בסיר עם מים קרים שמכסים אותן, מביאים לרתיחה ומבשלים. מעבירים למים קרים וקולפים.`, { heat: 'רתיחה ואז אש בינונית', time: '10 דק׳ מרגע הרתיחה', done: 'החלמון יציב לגמרי', min: 12 })];
    default: return [step(`מכינים ${nameOf(i)}`, `${a} — מבשלים לפי ההוראות הרגילות עד שהמנה מוכנה לגמרי.`, { heat: 'אש בינונית', time: '10–15 דק׳', done: 'חם לכל עומקו', min: 15 })];
  }
}

function vegCook(v, s, oil, by) {
  const a = amt(v, s);
  switch (v.comp) {
    case 'broccoli': return step('מאדים ברוקולי', `מפרקים ${a} לפרחים ומאדים בסיר עם מעט מים מכוסה (או 3 דקות במיקרוגל בקערה מכוסה).`, { heat: 'אש בינונית מכוסה', time: '4–5 דק׳', done: 'ירוק עז, מזלג נכנס עם התנגדות קלה', min: 5 });
    case 'greenBeans': return step('מבשלים שעועית ירוקה', `קוטמים קצוות ל-${a} ומבשלים במים רותחים עם מלח, ואז שוטפים במים קרים.`, { heat: 'רתיחה', time: '5–6 דק׳', done: 'ירוקה ופריכה-רכה', min: 6 });
    case 'zucchini': return step('מבשלים קישואים', `פורסים ${a} לחצאי עיגולים ומאדים במחבת מכוסה עם 3 כפות מים ומלח.`, { heat: 'אש בינונית', time: '6–8 דק׳', done: 'רכים ושקופים בשוליים', min: 8 });
    case 'peas': return by.chickenGround ? null : step('מחממים אפונה', `מבשלים ${a} (אפשר מקפואה) במעט מים רותחים ומסננים.`, { heat: 'רתיחה', time: '3–4 דק׳', done: 'ירוקה עזה ורכה', min: 4 });
    case 'mushrooms': return step('מקפיצים פטריות', `פורסים ${a} ומקפיצים במחבת חמה${oil ? '' : ' יבשה'} עם קורט מלח.`, { heat: 'אש גבוהה', time: '5–6 דק׳', done: 'הנוזלים התאדו והפטריות הזהיבו', min: 6 });
    default: return null;
  }
}

function freshStep(vs, by, s) {
  const parts = vs.map(v => v.comp === 'salad' ? `סלט קצוץ: ${amt(v, s)} מלפפון, עגבנייה ובצל קצוצים דק` : v.comp === 'cabbageSalad' ? `סלט כרוב: ${amt(v, s)} כרוב פרוס דק עם לימון והשמן שבמתכון (כבר כלול בערכים)` : v.comp === 'redCabbage' ? `${amt(v, s)} כרוב סגול פרוס דק` : `${amt(v, s)} ${COMPONENTS[v.comp].name} — חותכים לקוביות או לרצועות`);
  const dress = by.lemon ? ' מתבלים במלח ובקצת מיץ לימון' : ' מתבלים במלח';
  return step(vs.length === 1 && vs[0].comp === 'salad' ? 'קוצצים סלט' : 'חותכים ירקות טריים', `${parts.join('; ')}.${dress} רגע לפני ההגשה.`, { time: '5–7 דק׳', done: 'הירקות פריכים ולא מימיים', par: 'אפשר לעשות בזמן שהמנה העיקרית בתנור או בסיר' });
}

function sauceStep(by, s, tid) {
  const out = [];
  if (by.tahiniSauce) out.push(`${amt(by.tahiniSauce, s)} טחינה לימונית מוכנה`);
  if (by.greenTahini) out.push(`${amt(by.greenTahini, s)} טחינה ירוקה`);
  if (by.tahini) out.push(`${amt(by.tahini, s)} טחינה גולמית, מדוללת ב-2–3 כפות מים קרים ומיץ לימון עד מרקם חלק`);
  if (by.hummusSpread) out.push(`${amt(by.hummusSpread, s)} חומוס`);
  if (by.avocado) out.push(`${amt(by.avocado, s)} אבוקדו מעוך עם מלח`);
  if (by.mango) out.push(`סלסה: ${amt(by.mango, s)} מנגו קצוץ${by.cilantro ? ` עם ${amt(by.cilantro, s)} כוסברה` : ''}${by.lime ? ' ומיץ ליים' : ''}`);
  if (by.onion) out.push(`${amt(by.onion, s)} בצל אדום פרוס דק עם סומאק`);
  if (by.lemon && !out.length && !['chickenLemon', 'fishLemon', 'chickenBalls', 'seaBassSmashed'].includes(tid)) out.push(`${amt(by.lemon, s)} פלחי לימון להגשה`);
  if (by.greenOnion) out.push(`${amt(by.greenOnion, s)} בצל ירוק קצוץ לפיזור`);
  if (by.parsley) out.push(`${amt(by.parsley, s)} פטרוזיליה קצוצה לפיזור`);
  if (!out.length) return null;
  return step('מכינים רטבים ותוספות', out.join('; ') + '.', { time: '3–5 דק׳', done: 'הרוטב חלק ומוכן ליד הצלחת', par: 'אפשר להכין בזמן הבישול' });
}

function serveStep(list, by, s, tid, fruit) {
  const bread = list.find(i => ['pita', 'wwPita', 'bread', 'lightBread', 'tortilla', 'cornTortilla', 'challah', 'riceCakes'].includes(i.comp));
  const warm = bread && !['riceCakes', 'bread', 'lightBread'].includes(bread.comp) ? `מחממים ${amt(bread, s)} ${COMPONENTS[bread.comp].name} 1–2 דקות במחבת יבשה או בטוסטר. ` : bread ? `${amt(bread, s)} ${COMPONENTS[bread.comp].name} ליד הצלחת. ` : '';
  const fr = fruit.length ? ` לקינוח: ${fruit.map(f => `${amt(f, s)} ${COMPONENTS[f.comp].name}`).join(', ')}.` : '';
  const split = s > 1 ? ` מחלקים ל-${s} צלחות שוות.` : '';
  const how = tid === 'shawarma' ? 'ממלאים את הפיתה בעוף ובבצל, מוסיפים עגבנייה וטחינה.' : tid === 'fishTacos' ? 'ממלאים כל טורטייה בדג, כרוב סגול וסלסה, וסוחטים ליים.' : tid === 'arayes' ? 'חותכים כל פיתה לשניים ומגישים עם הטחינה והבצל.' : tid === 'chraime' ? `מגישים בצלחת עמוקה עם הרוטב, מפזרים ${by.cilantro ? amt(by.cilantro, s) + ' כוסברה' : 'כוסברה'}, והחלה בצד לניגוב.` : 'מסדרים בצלחת: המנה העיקרית, התוספת והירקות, והרוטב מעל או בצד.';
  return step('מגישים', `${warm}${how}${split}${fr}`, { time: '2–3 דק׳', done: 'הכול חם בצלחת והסלט טרי' });
}

function assemblySteps(list, by, s) {
  const out = [];
  const dairy = list.filter(i => ['yogurt', 'cottage', 'whiteCheese', 'yellowCheese', 'milk'].includes(i.comp));
  const fruit = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'fruit');
  const bread = list.filter(i => ['pita', 'wwPita', 'bread', 'lightBread', 'tortilla', 'cornTortilla', 'challah', 'riceCakes'].includes(i.comp));
  const veg = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'veg');
  const fats = list.filter(i => i.comp && COMPONENTS[i.comp].role === 'fat');
  const other = list.filter(i => i.comp && !dairy.includes(i) && !fruit.includes(i) && !bread.includes(i) && !veg.includes(i) && !fats.includes(i));
  if (by.oats) out.push(step('מכינים שיבולת שועל', `${amt(by.oats, s)} שיבולת שועל — מערבבים ישר לתוך ${by.yogurt ? 'היוגורט' : 'הקערה'} או משרים 5 דקות ב-3 כפות מים חמים.`, { time: '1–5 דק׳', done: 'השיבולת התרככה' }));
  if (dairy.length) out.push(step(by.milk && dairy.length === 1 ? 'מוזגים חלב' : 'בסיס חלבי', `${dairy.map(d => `${amt(d, s)} ${COMPONENTS[d.comp].name}`).join(' + ')} ${by.milk && dairy.length === 1 ? 'לכוס' : 'לקערה או לצלחת'}.`, { time: '1 דק׳' }));
  for (const o of other) if (o.comp !== 'oats') out.push(step(`מכינים ${COMPONENTS[o.comp].name}`, `${amt(o, s)}${o.comp === 'tuna' ? ' — מסננים היטב ומפוררים במזלג' : o.comp === 'turkey' ? ' — פרוסות מהמקרר' : ''}.`, { time: '1–2 דק׳' }));
  if (veg.length) out.push(step('חותכים ירקות', `${veg.map(v => `${amt(v, s)} ${COMPONENTS[v.comp].name}`).join(', ')} — שוטפים וחותכים לרצועות או לקוביות.`, { time: '3–5 דק׳', done: 'חתוך ומוכן לאכילה' }));
  if (fruit.length) out.push(step('מכינים פרי', `${fruit.map(f => `${amt(f, s)} ${COMPONENTS[f.comp].name}`).join(', ')} — שוטפים, ${fruit.some(f => ['banana', 'orange', 'clementine'].includes(f.comp)) ? 'קולפים ' : ''}וחותכים לקוביות${dairy.length ? ' ומוסיפים מעל' : ''}.`, { time: '2–3 דק׳' }));
  if (fats.length) out.push(step('מוסיפים', `${fats.map(f => `${amt(f, s)} ${COMPONENTS[f.comp].name}`).join(', ')}${fats.some(f => f.comp === 'tahini') ? ' (טחינה גולמית — מדללים במעט מים ולימון)' : ''}.`, { time: '1 דק׳' }));
  if (bread.length) out.push(step(bread.some(b => ['pita', 'wwPita', 'tortilla'].includes(b.comp)) ? 'ממלאים' : 'מרכיבים', `${bread.map(b => `${amt(b, s)} ${COMPONENTS[b.comp].name}`).join(', ')} — ${dairy.length || other.length ? 'מורחים או ממלאים במה שהוכן' : 'מגישים ליד'}. אפשר לחמם דקה בטוסטר.`, { time: '2 דק׳' }));
  out.push(step('מגישים', s > 1 ? `מחלקים ל-${s} מנות שוות.` : 'אוכלים מיד, או סוגרים בקופסה ושומרים במקרר עד 24 שעות.', { time: '1 דק׳', done: 'מוכן' }));
  return out;
}

/** חתימה של הארוחה — כדי לדעת אם התוכן השתנה מאז שהמתכון נשמר */
export function mealSig(items) { return (items || []).filter(i => +i.grams > 0).map(i => `${i.foodId}:${Math.round(i.grams)}`).sort().join('|'); }

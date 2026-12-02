// כשרות ברמת הארוחה כולה: כל מצרך (כולל ציר, רוטב, מרינדה ותוספות) מסווג לבשרי / חלבי / פרווה, דג מסומן בנפרד,
// ומצרך לא כשר מוחלף או חוסם. בשר + חלב → החלפת מוצרי החלב בפרווה; בשר + דג → החלפת רכיב הדג (רוטב דגים, אנשובי).
// כשסוג הדג או הרכב הרוטב לא ידועים — המתכון "ממתין לבירור" ולא מוצג ככשר עד שמשלימים מידע.
// הערכים התזונתיים מחושבים מחדש אוטומטית, כי ההחלפה משנה את המזון במאגר (foodId) ולא רק את השם.

const norm = s => String(s || '').toLowerCase();
const has = (s, list) => list.some(w => s.includes(w));

const NOT_MEAT = ['קוקוס', 'coconut', 'חמאת', 'peanut'];
const MEAT = ['בשר', 'עוף', 'הודו', 'בקר', 'כבש', 'עגל', 'פרגית', 'שניצל', 'קציצות בקר', 'קציצות עוף', 'ציר עוף', 'ציר בקר', 'פסטרמה', 'chicken', 'beef', 'turkey', 'lamb', 'veal', 'steak', 'sirloin', 'skirt', 'מונגולי'];
const DAIRY = ['חלב', 'גבינ', 'יוגורט', 'לבנה', 'שמנת', 'חמאה', 'קוטג', 'ריקוטה', 'פקורינו', 'גרוייר', 'פרמזן', 'מוצרלה', 'בולגרית', 'צפתית', 'קרם פרש', 'butter', 'cheese', 'cream', 'milk', 'yogurt', 'yoghurt', 'ghee', 'labneh', 'whey', 'curd', 'gruyere', 'pecorino', 'ricotta'];
const NOT_DAIRY = ['חמאת בוטנים', 'חמאת שקדים', 'חלב קוקוס', 'קרם קוקוס', 'משקה סויה', 'חלב סויה', 'חלב שקדים', 'חלב שיבולת', 'יוגורט סויה', 'peanut butter', 'coconut', 'soy yogurt', 'soy milk', 'silk', 'cocoa butter', 'חמאת קקאו'];
// דגים כשרים (סנפירים וקשקשים)
const KOSHER_FISH = ['סלמון', 'בקלה', 'קוד', 'מרלוזה', 'אמנון', 'מושט', 'דניס', 'לברק', 'פורל', 'טונה', 'סרדין', 'אנשובי', 'הרינג', 'מקרל', 'קרפיון', 'בורי', 'נסיכת הנילוס', 'סול', 'הליבוט', 'פולוק', 'הייק', 'לוקוס', 'אילתית', 'salmon', 'cod', 'tilapia', 'sea bass', 'bream', 'trout', 'tuna', 'sardine', 'anchov', 'herring', 'mackerel', 'carp', 'mullet', 'hake', 'halibut', 'pollock', 'haddock', 'whiting', 'perch', 'grouper', 'snapper', 'lingcod', 'seatrout'];
const FISH_WORDS = ['דג', 'fish', 'רוטב דגים', ...KOSHER_FISH];
// לא כשר — חלופה כשרה אם יש, אחרת חוסם
const TREIF = [
  { words: ['רוטב צדפות', 'oyster sauce', 'sauce, oyster'], swap: { name: 'רוטב פטריות אסייתי (צמחי, בהכשר)', hechsher: 'רק בהכשר: רוטב צמחי על בסיס פטריות', why: 'רוטב פטריות אסייתי צמחי בהכשר במקום הרוטב הלא כשר שבמקור' }, text: [['רוטב צדפות', 'רוטב פטריות אסייתי'], ['רוטב הצדפות', 'רוטב הפטריות'], ['oyster sauce', 'רוטב פטריות אסייתי']] },
  { words: ['חזיר', 'בייקון', 'לארד', 'pork', 'bacon', 'ham', 'lard', 'prosciutto', 'pancetta', 'chorizo'] },
  { words: ['שרימפס', 'חסילון', 'קלמרי', 'דיונון', 'תמנון', 'סרטן', 'לובסטר', 'צדפ', 'מולים', 'shrimp', 'prawn', 'squid', 'calamari', 'octopus', 'crab', 'lobster', 'scallop', 'mussel', 'clam', 'oyster'] },
  { words: ['שפמנון', 'צלופח', 'כריש', 'דג חרב', 'catfish', 'eel', 'shark', 'swordfish', 'monkfish', 'sturgeon'] },
];
// מוצרים שצריך לקנות בהכשר — מוצגים ברשימת המצרכים
const HECHSHER = [
  [['גבינ', 'פקורינו', 'גרוייר', 'פרמזן', 'cheese'], 'גבינה בהכשר'],
  [['יין', 'סאקה', 'מירין', 'wine', 'sake', 'mirin'], 'יין / יין אורז כשר'],
  [['ציר'], 'ציר בהכשר (בשרי לארוחה בשרית, פרווה לחלבית)'],
  [['רוטב סויה', 'סויה כהה', 'טריאקי', 'רוטב דגים', 'אריסה', 'מיסו', 'מיונז', 'וואסבי', 'סלסה', 'רוטב צ׳ילי', 'רוטב צ\'ילי', 'רוטב עגבניות'], 'רוטב מוכן בהכשר'],
  [['חלב מרוכז'], 'חלב מרוכז בהכשר'],
  [['ג׳לטין', 'gelatin'], 'ג׳לטין כשר (פרווה)'],
];
// חלופות פרווה למוצרי חלב בארוחה בשרית (foodId במאגר → הערכים מחושבים מחדש)
const DAIRY_SWAPS = [
  { words: ['פירה', 'mashed'], to: { name: 'פירה בשמן זית ושום צלוי', foodId: 'm3507', ratio: 1 }, text: [['פירה תפוחי אדמה עם חמאה', 'פירה בשמן זית ושום צלוי'], ['פירה', 'פירה בשמן זית ושום צלוי']], why: 'פירה בשמן זית ושום צלוי במקום פירה בחמאה — ארוחה בשרית' },
  { words: ['חמאה', 'butter', 'ghee'], to: { name: 'שמן זית', foodId: 'm4443', ratio: 0.82 }, text: [['חמאה', 'שמן זית'], ['butter', 'שמן זית']], why: 'שמן זית במקום חמאה — ארוחה בשרית' },
  { words: ['שמנת', 'cream'], to: { name: 'חלב קוקוס', foodId: 'k14_889', ratio: 1 }, text: [['שמנת', 'חלב קוקוס']], why: 'חלב קוקוס במקום שמנת — ארוחה בשרית' },
  { words: ['יוגורט', 'לבנה', 'curd', 'yogurt', 'yoghurt', 'labneh'], to: { name: 'יוגורט סויה טבעי', foodId: 'u175227', ratio: 1 }, text: [['יוגורט מסונן', 'יוגורט סויה'], ['יוגורט', 'יוגורט סויה'], ['לבנה', 'יוגורט סויה']], why: 'יוגורט סויה במקום יוגורט — ארוחה בשרית' },
  { words: ['חלב', 'milk'], to: { name: 'משקה סויה', foodId: 'm1755', ratio: 1 }, text: [['חלב', 'משקה סויה']], why: 'משקה סויה במקום חלב — ארוחה בשרית' },
  { words: ['גבינ', 'cheese', 'פקורינו', 'גרוייר', 'פרמזן'], to: null, text: [], why: 'הגבינה הוצאה — ארוחה בשרית' },
];
// רכיב דג במנה בשרית (רוטב דגים, אנשובי) → רוטב סויה
const FISH_IN_MEAT = { to: { name: 'רוטב סויה מופחת נתרן (במקום רוטב דגים)', foodId: 'm1709', ratio: 1 }, text: [['רוטב דגים', 'רוטב סויה'], ['רוטב הדגים', 'רוטב הסויה'], ['אנשובי', 'רוטב סויה']], why: 'רוטב סויה במקום רוטב דגים — לא מערבבים דג ובשר' };

/** סיווג מצרך אחד לפי השם שלו במתכון, השם במאגר ורכיב האפליקציה */
export function classify(ing, food) {
  if (ing.kosher_cat) return { cat: ing.kosher_cat, fish: !!ing.fish, treif: null, unknownFish: false };
  const s = norm(`${ing.name} ${food?.n || ''}`);
  const treif = TREIF.find(t => has(s, t.words.map(norm)));
  const dairy = has(s, DAIRY.map(norm)) && !has(s, NOT_DAIRY.map(norm));
  const species = has(s, KOSHER_FISH.map(norm)) && !/רוטב דגים|fish sauce|sauce, fish/.test(s);
  const meat = !dairy && !species && has(s, MEAT.map(norm)) && !has(s, NOT_MEAT.map(norm));
  const fish = !meat && has(s, FISH_WORDS.map(norm)) && !has(s, ['דגנ', 'דגים מעושנים']) || /רוטב דגים|fish sauce|sauce, fish/.test(s);
  const unknownFish = fish && !/רוטב דגים|fish sauce|sauce, fish/.test(s) && !has(s, KOSHER_FISH.map(norm)) && !ing.fish_species;
  return { cat: meat ? 'meat' : dairy ? 'dairy' : 'parve', fish, treif: treif ? { swap: treif.swap || null, text: treif.text || null } : null, unknownFish, s };
}
const hechsherFor = (c, ing) => {
  const out = [];
  if (c.cat === 'meat') out.push('בשר/עוף כשר בהשגחה');
  if (c.fish && !/רוטב/.test(c.s)) out.push('דג עם סנפירים וקשקשים (לקנות עם עור או בהשגחה)');
  for (const [words, txt] of HECHSHER) if (has(c.s, words.map(norm))) out.push(txt);
  if (ing.kosherSwap) out.push('בהכשר פרווה');
  if (ing.hechsher) out.push(ing.hechsher);
  return [...new Set(out)];
};

/**
 * מחזיר גרסה כשרה של המתכון + מידע כשרות. לא משנה את המקור.
 * info: { type: 'בשרי'|'חלבי'|'פרווה', cat, fish, status: 'ok'|'changed'|'pending'|'blocked', pending: [...], changes: [...], hechsher: {name: [..]} }
 */
export function kosherize(recipe, foods) {
  const ings = (recipe.ingredients || []).map(i => ({ ...i }));
  const cls = ings.map(i => classify(i, foods?.get?.(i.foodId)));
  const changes = []; const pending = []; const blocked = [];
  let stepText = [];
  // 1) לא כשר
  cls.forEach((c, k) => {
    if (!c.treif) return;
    if (c.treif.swap) { changes.push(c.treif.swap.why || `${ings[k].name} → ${c.treif.swap.name}`); ings[k] = { ...ings[k], name: c.treif.swap.name, hechsher: c.treif.swap.hechsher }; cls[k] = { ...c, treif: null, cat: 'parve', fish: false, s: norm(c.treif.swap.name) }; stepText.push(...(c.treif.text || [])); }
    else blocked.push(ings[k].name);
  });
  // 2) דג שסוגו לא ידוע / רוטב שהרכבו לא ידוע — ממתין לבירור
  cls.forEach((c, k) => { if (c.unknownFish) pending.push({ k, kind: 'fish', name: ings[k].name, ask: `איזה דג? (${ings[k].name})` }); });
  ings.forEach((i, k) => { if (i.unknown_sauce) pending.push({ k, kind: 'sauce', name: i.name, ask: `מה בדיוק ב${i.name}? (בשרי, חלבי או פרווה)` }); });
  const isMeat = () => cls.some(c => c.cat === 'meat');
  // 3) בשר + חלב → מוצרי החלב מוחלפים בפרווה (חמאה → שמן זית, שמנת → חלב קוקוס…)
  if (isMeat()) {
    for (let k = ings.length - 1; k >= 0; k--) {
      if (cls[k].cat !== 'dairy') continue;
      const sw = DAIRY_SWAPS.find(d => has(cls[k].s, d.words.map(norm)));
      if (!sw) { blocked.push(ings[k].name); continue; }
      changes.push(sw.why);
      stepText.push(...sw.text);
      if (!sw.to) { ings[k] = { ...ings[k], removed: true }; cls[k] = { cat: 'parve', fish: false, s: '' }; continue; }
      ings[k] = { ...ings[k], name: sw.to.name, foodId: sw.to.foodId, grams: Math.round(ings[k].grams * sw.to.ratio * 10) / 10, kosherSwap: true, state: undefined };
      cls[k] = { cat: 'parve', fish: false, s: norm(sw.to.name) };
    }
    // 4) בשר + דג → רכיב הדג מוחלף (רוטב דגים, אנשובי)
    cls.forEach((c, k) => {
      if (!c.fish) return;
      changes.push(FISH_IN_MEAT.why); stepText.push(...FISH_IN_MEAT.text);
      ings[k] = { ...ings[k], name: FISH_IN_MEAT.to.name, foodId: FISH_IN_MEAT.to.foodId, kosherSwap: true };
      cls[k] = { cat: 'parve', fish: false, s: norm(FISH_IN_MEAT.to.name) };
    });
  }
  const cat = isMeat() ? 'meat' : cls.some(c => c.cat === 'dairy') ? 'dairy' : 'parve';
  const fish = cls.some(c => c.fish);
  const uniqChanges = [...new Set(changes)];
  const status = blocked.length ? 'blocked' : pending.length ? 'pending' : uniqChanges.length ? 'changed' : 'ok';
  const hechsher = Object.fromEntries(ings.map((i, k) => i.removed ? null : [i.name, hechsherFor(cls[k], i)]).filter(x => x && x[1].length));
  const info = { cat, type: { meat: 'בשרי', dairy: 'חלבי', parve: 'פרווה' }[cat], fish, status, pending, blocked, changes: uniqChanges, hechsher };
  if (status === 'ok' || status === 'blocked' || status === 'pending') return { recipe: { ...recipe, ingredients: ings, kosherInfo: info }, info };
  // גרסה כשרה: שם הקרדיט, השלבים מעודכנים לפי ההחלפה, והמזון החדש (הערכים יחושבו מחדש)
  // החלפה אחת לכל מקום בטקסט (המילה הארוכה קודם) — כדי לא לקבל "יוגורט סויה סויה"
  const pairs = [...new Map(stepText.filter(([a]) => a)).entries()].sort((x, y) => y[0].length - x[0].length);
  const rx = pairs.length ? new RegExp(pairs.map(([a]) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null;
  const map = new Map(pairs);
  const repl = t => { const x = String(t || ''); return rx ? x.replace(rx, m => map.get(m)).replace(/\s{2,}/g, ' ') : x; };
  const chefName = recipe.chef || recipe.source?.author;
  return {
    recipe: { ...recipe, ingredients: ings, kosherInfo: info, kosherOf: chefName || null, flavor: recipe.flavor ? repl(recipe.flavor) : recipe.flavor, desc: recipe.desc ? repl(recipe.desc) : recipe.desc,
      batch: (recipe.batch || []).map(repl), steps: (recipe.steps || []).map(s => ({ ...s, title: repl(s.title), text: repl(s.text) })), changes: [...uniqChanges.map(c => 'גרסה כשרה: ' + c), ...(recipe.changes || [])] },
    info,
  };
}

/** סימון להצגה: 🥩 בשרי / 🧀 חלבי / 🌿 פרווה, ו-🐟 לדג */
export const kosherBadge = k => !k ? '' : `${{ meat: '🥩 בשרי', dairy: '🧀 חלבי', parve: '🌿 פרווה' }[k.cat]}${k.fish ? ' · 🐟 דג' : ''}`;
export const KOSHER_FILTERS = [['all', 'הכול'], ['meat', '🥩 בשרי'], ['dairy', '🧀 חלבי'], ['parve', '🌿 פרווה'], ['fish', '🐟 דגים']];
export const kosherMatch = (k, f) => !f || f === 'all' || (f === 'fish' ? k?.fish : k?.cat === f);
/** בחירת דג לבירור: מינים כשרים שיש במאגר */
export const FISH_CHOICES = [['m1206', 'בקלה'], ['m1298', 'סלמון'], ['m1152', 'אמנון'], ['m1139', 'דניס'], ['m9850', 'לברק'], ['u175155', 'פורל'], ['m1360', 'טונה']];

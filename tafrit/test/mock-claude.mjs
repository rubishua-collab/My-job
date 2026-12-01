// שרת Claude מדומה לבדיקות: מחזיר תסריט קבוע של חיפוש מתכון שף — get_status → חיפוש ברשת (pause_turn) →
// ניסיון לשמור בלי לפתוח את העמוד (צריך להידחות) → web_fetch + save_chef_meal → תשובה עם המספרים מהכלי.
// לא מחקה את המודל עצמו; רק את צורת התגובות של ה-API, כדי לבדוק את הלולאה, הכלים והממשק מקצה לקצה.
import http from 'node:http';

const RECIPES = {
  butter: { url: 'https://www.example-chef.test/garlic-butter-chicken', site: 'Chef Test', recipe: {
    name: 'עוף בחמאת שום ולימון עם פירה', cuisine: 'צרפתי', flavor: 'חזה עוף צרוב ברוטב חמאת שום ולימון, עם פירה.', source_title: 'Garlic Butter Chicken', source_site: 'Chef Test', chef_or_author: 'שף בדיקה',
    servings_in_source: 2, ingredients_in_source: ['2 חזות עוף', '3 כפות חמאה', '4 שיני שום', 'לימון', 'פירה תפוחי אדמה עם חמאה'], batch_recipe: false, active_minutes: 20, wait_minutes: 0, changes: [],
    prep_minutes: 10, cook_minutes: 20, method: 'pan', sauce: 'butter', protein_comp: 'chicken', protein_kind: 'meat', allergens: ['milk'], kosher: 'mixed',
    ingredients: [
      { name: 'חזה עוף', food_id: 'm805', grams: 130, state: 'cooked', scale: 'p', role: 'protein', raw_factor: 0.75 },
      { name: 'חמאה', food_id: 'm4387', grams: 14, scale: 'f', role: 'fat' },
      { name: 'שום', food_id: 'm3798', grams: 6, scale: 'x', role: 'sauce' },
      { name: 'לימון', food_id: 'm3115', grams: 20, scale: 'x', role: 'sauce' },
      { name: 'פירה תפוחי אדמה עם חמאה', food_id: 'm3508', grams: 150, scale: 'c', role: 'carb' },
    ],
    steps: [
      { title: 'צורבים', text: 'צורבים [[0:raw]] חזה עוף בחצי מ-[[1]] חמאה.', heat: 'בינונית-גבוהה', time: '5 דק׳ לכל צד', done: 'לבן לגמרי' },
      { title: 'רוטב', text: 'ממיסים את שאר החמאה עם [[2]] שום ומיץ מ-[[3]] לימון ויוצקים מעל.', time: '2 דק׳', done: 'רוטב מבריק' },
      { title: 'מגישים', text: 'מגישים עם [[4]] פירה.', time: '1 דק׳', done: 'חם' },
    ],
    chef_tip: 'מורידים מהאש לפני שהחמאה משחימה מדי.',
  } },
  unknownFish: { url: 'https://www.example-chef.test/baked-white-fish', site: 'Chef Test', recipe: {
    name: 'דג אפוי בעשבי תיבול ולימון', cuisine: 'ים תיכוני', flavor: 'פילה דג לבן אפוי עם שום, לימון ועשבים.', source_title: 'Baked White Fish', source_site: 'Chef Test', chef_or_author: 'שף בדיקה',
    servings_in_source: 2, ingredients_in_source: ['2 פילה דג לבן', 'שום', 'לימון', 'שמן זית', 'תפוחי אדמה'], batch_recipe: false, active_minutes: 10, wait_minutes: 0, changes: [],
    prep_minutes: 10, cook_minutes: 15, method: 'oven', sauce: 'lemon', protein_comp: 'cod', protein_kind: 'fish', allergens: ['fish'], kosher: 'parve',
    ingredients: [
      { name: 'פילה דג לבן', food_id: 'k16_158', grams: 120, scale: 'p', role: 'protein' },
      { name: 'תפוחי אדמה אפויים', food_id: 'm3453', grams: 200, state: 'cooked', scale: 'c', role: 'carb', raw_factor: 0.85 },
      { name: 'שמן זית', food_id: 'm4443', grams: 7, scale: 'f', role: 'fat' },
      { name: 'לימון ושום', food_id: 'm3115', grams: 20, scale: 'x', role: 'sauce' },
    ],
    steps: [
      { title: 'אופים', text: 'מניחים [[0]] דג עם [[3]] לימון ושום ו-[[2]] שמן זית ואופים.', heat: 'תנור 200°', time: '15 דק׳', done: 'מתפרק בקלות' },
      { title: 'מגישים', text: 'מגישים עם [[1]] תפוחי אדמה.', time: '1 דק׳', done: 'חם' },
    ],
    chef_tip: 'לא לאפות יותר מדי — הדג ממשיך להתבשל מחוץ לתנור.',
  } },
  discover: { url: 'https://www.marionskitchen.com/test-mongolian-beef', site: 'Marion’s Kitchen', recipe: {
    name: 'בקר מונגולי מבריק עם אורז וברוקולי', cuisine: 'סיני', flavor: 'רצועות בקר צרובות ברוטב סויה, ג׳ינג׳ר ושום מתקתק-מבריק, על אורז עם ברוקולי.',
    source_title: 'Mongolian Beef', source_site: 'Marion’s Kitchen', chef_or_author: 'מריון גרסבי', servings_in_source: 4, ingredients_in_source: ['500 ג׳ סטייק פלנק', '3 כפות סויה', 'ג׳ינג׳ר ושום', 'אורז מאודה'],
    batch_recipe: false, active_minutes: 15, wait_minutes: 0, changes: ['פחות סוכר ברוטב'],
    prep_minutes: 10, cook_minutes: 10, method: 'wok', sauce: 'soy', protein_comp: 'steak', protein_kind: 'meat', allergens: ['soy'], kosher: 'meat',
    ingredients: [
      { name: 'סטייק בקר', food_id: 'm609', grams: 120, state: 'cooked', scale: 'p', role: 'protein', raw_factor: 0.75 },
      { name: 'רוטב סויה', food_id: 'm1706', grams: 15, scale: 'pw', role: 'sauce' },
      { name: 'אורז לבן מבושל', food_id: 'm2721', grams: 170, state: 'cooked', scale: 'c', role: 'carb', raw_factor: 3 },
      { name: 'ברוקולי', food_id: 'm8215', grams: 100, scale: 'x', role: 'veg' },
      { name: 'שמן', food_id: 'm4443', grams: 7, scale: 'f', role: 'fat' },
    ],
    steps: [
      { title: 'אורז', text: 'מבשלים [[2:raw]] אורז יבש.', time: '15 דק׳', done: 'המים נספגו' },
      { title: 'צורבים בקר', text: 'צורבים [[0:raw]] בקר פרוס ב-[[4]] שמן בווק לוהט.', heat: 'גבוהה מאוד', time: '3 דק׳', done: 'שחום מבחוץ' },
      { title: 'רוטב', text: 'מוסיפים [[1]] סויה ו-[[3]] ברוקולי ומצמצמים.', time: '2 דק׳', done: 'רוטב מבריק' },
    ],
    chef_tip: 'צורבים בסבבים קטנים כדי שהבשר ישחים.',
  } },
  chicken: { url: 'https://www.seriouseats.com/test-ginger-soy-chicken', site: 'Serious Eats', recipe: {
    name: 'עוף צרוב בג׳ינג׳ר וסויה עם אורז ומלפפון כבוש', cuisine: 'אסייתי', flavor: 'רצועות עוף צרובות ברוטב ג׳ינג׳ר-סויה מבריק, אורז חם ומלפפון חמוץ-פריך.',
    source_title: 'Ginger-Soy Chicken', source_site: 'Serious Eats', chef_or_author: 'Test Kitchen', servings_in_source: 4, ingredients_in_source: ['600 ג׳ חזה עוף', '2 כפות סויה', 'ג׳ינג׳ר', 'אורז'], changes: ['שמן: כפית אחת במקום 2 כפות', 'דבש במקום סוכר חום, בכמות קטנה'],
    prep_minutes: 10, cook_minutes: 15, method: 'wok', sauce: 'soy', protein_comp: 'chicken', protein_kind: 'meat', allergens: ['soy'], kosher: 'meat',
    ingredients: [
      { name: 'חזה עוף', food_id: 'm805', grams: 150, state: 'cooked', scale: 'p', role: 'protein', raw_factor: 0.75 },
      { name: 'ג׳ינג׳ר טרי', food_query: 'ג׳ינג׳ר', food_id: 'k13_890', grams: 8, scale: 'pw', role: 'sauce' },
      { name: 'רוטב סויה', food_id: 'm1706', grams: 15, scale: 'pw', role: 'sauce' },
      { name: 'אורז לבן מבושל', food_id: 'm2721', grams: 170, state: 'cooked', scale: 'c', role: 'carb', raw_factor: 3 },
      { name: 'מלפפון', food_id: 'm3793', grams: 120, scale: 'x', role: 'veg' },
      { name: 'שמן', food_id: 'm4443', grams: 5, scale: 'f', role: 'fat' },
    ],
    spices: 'חומץ אורז, קורט סוכר',
    steps: [
      { title: 'מבשלים אורז', text: 'שוטפים [[3:raw]] אורז יבש ומבשלים מכוסה.', heat: 'אש קטנה מכוסה', time: '15 דק׳', done: 'המים נספגו', parallel: 'בינתיים מכינים את העוף' },
      { title: 'צורבים עוף', text: 'מחממים [[5]] שמן בווק וצורבים [[0:raw]] חזה עוף נא ברצועות.', heat: 'אש גבוהה', time: '5 דק׳', done: 'לבן לגמרי ושחום בשוליים' },
      { title: 'מזגגים', text: 'מוסיפים [[1]] ג׳ינג׳ר ו-[[2]] סויה ומצמצמים.', heat: 'אש גבוהה', time: '2 דק׳', done: 'הרוטב מבריק ונצמד' },
      { title: 'מגישים', text: 'אורז, עוף מעל, ו-[[4]] מלפפון כבוש בצד.', time: '2 דק׳', done: 'מגישים מיד' },
    ],
    chef_tip: 'לא מעמיסים את הווק — עוף צפוף מתאדה במקום להשחים.',
  } },
  fish: { url: 'https://www.bbcgoodfood.com/test-lemon-cod-traybake', site: 'BBC Good Food', recipe: {
    name: 'בקלה בתנור עם לימון, עגבניות ותפוחי אדמה', cuisine: 'ים תיכוני', flavor: 'דג לבן עסיסי מעל עגבניות צלויות ולימון, עם תפוחי אדמה פריכים מאותה תבנית.',
    source_title: 'Lemon cod traybake', source_site: 'BBC Good Food', chef_or_author: 'BBC Good Food', servings_in_source: 2, ingredients_in_source: ['2 פילה בקלה', 'תפוחי אדמה', 'עגבניות', 'לימון'], changes: ['פחות שמן — השמן כבר בתוך ערכי הדג האפוי'],
    prep_minutes: 10, cook_minutes: 35, method: 'oven', sauce: 'lemon', protein_comp: 'cod', protein_kind: 'fish', allergens: ['fish'], kosher: 'parve',
    ingredients: [
      { name: 'פילה בקלה', food_id: 'm9119', grams: 170, state: 'cooked', scale: 'p', role: 'protein', raw_factor: 0.8 },
      { name: 'תפוחי אדמה', food_id: 'm3453', grams: 220, state: 'cooked', scale: 'c', role: 'carb', raw_factor: 0.85 },
      { name: 'עגבניות', food_id: 'm3663', grams: 150, scale: 'x', role: 'veg' },
      { name: 'לימון', food_id: 'm3115', grams: 30, scale: 'x', role: 'sauce' },
    ],
    spices: 'מלח, פלפל, טימין',
    steps: [
      { title: 'תפוחי אדמה לתנור', text: 'חותכים [[1:raw]] תפוחי אדמה ואופים.', heat: 'תנור 210°', time: '35 דק׳', done: 'זהובים ורכים', parallel: 'בינתיים מכינים את הדג' },
      { title: 'הדג', text: 'מניחים [[0]] בקלה על [[2]] עגבניות עם פרוסות [[3]] לימון.', heat: 'תנור 210°', time: '15 דק׳', done: 'הדג מתפרק בלחיצה' },
      { title: 'מגישים', text: 'מגישים מהתבנית עם הנוזלים.', time: '2 דק׳', done: 'חם' },
    ],
    chef_tip: 'מכניסים את הדג רק ל-15 הדקות האחרונות — כך הוא לא מתייבש.',
  } },
};

let seq = 0; const log = [];
const id = p => `${p}_${(++seq).toString(36)}`;
const msg = (content, stop) => ({ id: id('msg'), type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } });
const textOf = c => typeof c === 'string' ? c : (c || []).filter(b => b.type === 'text').map(b => b.text).join(' ');

function reply(body) {
  const ms = body.messages;
  // השיחה הנוכחית מתחילה בהודעת המשתמש האחרונה שיש בה טקסט (לא תוצאות כלים)
  let start = ms.length - 1; while (start > 0 && !(ms[start].role === 'user' && textOf(ms[start].content))) start--;
  const ask = textOf(ms[start].content);
  const turns = ms.slice(start + 1).filter(m => m.role === 'assistant').length;
  const lastResults = (ms[ms.length - 1].content || []).filter?.(b => b.type === 'tool_result') || [];
  const pick = /דג לבן/.test(ask) ? RECIPES.unknownFish : /: עוף בחמאה/.test(ask) ? RECIPES.butter : /גלה/.test(ask) ? RECIPES.discover : /אחר|דג/.test(ask) ? RECIPES.fish : RECIPES.chicken;
  const slot = (ask.match(/slot=(\w+)/) || [])[1] || 'dinner';
  if (!/מתכון|שף|משהו אחר|גלה/.test(ask)) return msg([{ type: 'text', text: 'שלום! (תשובה מדומה)' }], 'end_turn');
  if (turns === 0) return msg([{ type: 'tool_use', id: id('toolu'), name: 'get_status', input: {} }], 'tool_use');
  if (turns === 1) return msg([
    { type: 'server_tool_use', id: id('srvtoolu'), name: 'web_search', input: { query: 'chef recipe ' + pick.site } },
    { type: 'web_search_tool_result', tool_use_id: 'x', content: [{ type: 'web_search_result', url: pick.url, title: pick.recipe.source_title, encrypted_content: 'x', page_age: null }] },
  ], 'pause_turn');
  // ניסיון לשמור בלי לפתוח את העמוד — הכלי צריך לסרב
  if (turns === 2) return msg([{ type: 'tool_use', id: id('toolu'), name: 'save_chef_meal', input: { slot, request_summary: ask.slice(0, 60), recipe: { ...pick.recipe, source_url: pick.url } } }], 'tool_use');
  if (turns === 3) return msg([
    { type: 'server_tool_use', id: id('srvtoolu'), name: 'web_fetch', input: { url: pick.url } },
    { type: 'web_fetch_tool_result', tool_use_id: 'y', content: { type: 'web_fetch_result', url: pick.url, content: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'ingredients… method…' }, title: pick.recipe.source_title }, retrieved_at: '2026-12-01T10:00:00Z' } },
    { type: 'tool_use', id: id('toolu'), name: 'save_chef_meal', input: { slot, request_summary: ask.slice(0, 60), recipe: { ...pick.recipe, source_url: pick.url } } },
  ], 'tool_use');
  let r = {}; try { r = JSON.parse(lastResults[0]?.content || '{}'); } catch {}
  return msg([{ type: 'text', text: r.pending ? `שמרתי את "${pick.recipe.name}", אבל לפני שאציג אותו ככשר: ${r.kosher_question.join(' ')}` : r.saved ? `מצאתי ב-${pick.site} את "${pick.recipe.name}". המנה שלך: ${r.totals.kcal} קק״ל ו-${r.totals.protein} ג׳ חלבון — מתוך ${r.budget_for_meal.kcal} קק״ל שנשארו ל${r.slot_label}.` : `לא הצלחתי: ${r.reason || r.error}` }], 'end_turn');
}

export function startMock(port) {
  const srv = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/log') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(log)); }
    let raw = ''; req.on('data', d => raw += d); req.on('end', () => {
      const body = JSON.parse(raw || '{}'); const out = reply(body);
      log.push({ path: req.url, tools: (body.tools || []).map(t => t.type || t.name), effort: body.output_config?.effort, lastUser: body.messages.at(-1), out: out.content.map(b => b.type + ':' + (b.name || '')) });
      res.writeHead(200, { 'Content-Type': 'application/json', 'request-id': id('req') }); res.end(JSON.stringify(out));
    });
  });
  return new Promise(r => srv.listen(port, () => r(srv)));
}

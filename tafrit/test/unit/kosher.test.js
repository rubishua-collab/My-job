// כשרות ברמת הארוחה: סיווג, חלופות שמחשבות ערכים מחדש, דג ובשר, דג לא ידוע, וכל הספרייה
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FoodIndex } from '../../shared/foods.js';
import { kosherize } from '../../shared/kosher.js';
import { fitChef } from '../../shared/chef.js';
import { CHEF_IMPORTS } from '../../shared/chef-imports.js';
import { CHEF_SEED } from '../../shared/chef-seed.js';

const idx = new FoodIndex(JSON.parse(readFileSync(new URL('../../data/foods.json', import.meta.url))).foods);
idx.add(JSON.parse(readFileSync(new URL('../../data/foods-world.json', import.meta.url))).foods);
const R = id => CHEF_IMPORTS.find(r => r.id === id);
const butterChicken = {
  id: 'bc', name: 'עוף בחמאה', chef: 'שף', source: { type: 'web', url: 'https://x.test/a', author: 'שף' }, slots: ['lunch'],
  ingredients: [{ name: 'חזה עוף', foodId: 'm805', grams: 130, scale: 'p', role: 'protein' }, { name: 'חמאה', foodId: 'm4387', grams: 14, scale: 'f', role: 'fat' }, { name: 'פירה תפוחי אדמה עם חמאה', foodId: 'm3508', grams: 150, scale: 'c', role: 'carb' }],
  steps: [{ title: 'צורבים', text: 'צורבים [[0]] עוף ב-[[1]] חמאה.', time: '5 דק׳', done: 'לבן' }, { title: 'מגישים', text: 'עם [[2]] פירה.', time: '1 דק׳', done: 'חם' }],
};

test('עוף בחמאה → שמן זית ופירה בשמן זית, השלבים והערכים מתעדכנים', () => {
  const { recipe, info } = kosherize(butterChicken, idx);
  assert.equal(info.cat, 'meat'); assert.equal(info.status, 'changed');
  assert.deepEqual(recipe.ingredients.map(i => i.foodId), ['m805', 'm4443', 'm3507']);
  assert.ok(!recipe.steps.some(s => /חמאה/.test(s.text)) && /שמן זית/.test(recipe.steps[0].text));
  assert.equal(recipe.kosherOf, 'שף');
  const b = { kcal: 600, protein: 45 };
  assert.notDeepEqual(fitChef(butterChicken, b, idx).totals, fitChef(recipe, b, idx).totals);
});
test('טיקה מסאלה: בלי מוצרי חלב; בשר עם רוטב דגים → רוטב סויה ורוטב פטריות אסייתי כשר', () => {
  const t = kosherize(R('kapur-chicken-tikka-masala'), idx).recipe;
  assert.ok(!t.ingredients.some(i => ['m4387', 'y97', 'u171304'].includes(i.foodId)));
  const m = kosherize(R('marion-thai-basil-chicken'), idx);
  assert.ok(!m.recipe.ingredients.some(i => i.foodId === 'u174531') && m.recipe.ingredients.some(i => /^רוטב פטריות אסייתי \(צמחי, בהכשר\)$/.test(i.name)));
  assert.ok(!JSON.stringify(m.recipe).includes("צדפ"), "רק השם הכשר — בלי רוטב צדפות בתיאור, בכמויות או בשלבים");
  assert.equal(new Set(m.recipe.ingredients.map(i => i.foodId)).size, m.recipe.ingredients.length, 'בלי מזון כפול');
});
test('דג ממין לא ידוע → ממתין לבירור; פורל הוא דג ולא בשר', () => {
  const r = { ...butterChicken, id: 'f', ingredients: [{ name: 'פילה דג לבן', foodId: 'k16_158', grams: 120, scale: 'p', role: 'protein' }, { name: 'לימון', foodId: 'm3115', grams: 20, scale: 'x', role: 'sauce' }], steps: butterChicken.steps };
  const k = kosherize(r, idx).info; assert.equal(k.status, 'pending'); assert.equal(k.pending[0].kind, 'fish');
  const tr = kosherize(R('jamie-grilled-trout'), idx).info; assert.ok(tr.fish && tr.cat === 'dairy');
});
test('כל הספרייה כשרה או גרסה כשרה, ולכל מנה סיווג', () => {
  for (const r of [...CHEF_IMPORTS, ...CHEF_SEED]) { const k = kosherize(r, idx).info; assert.ok(['ok', 'changed'].includes(k.status), r.id + ' ' + k.status); assert.ok(['meat', 'dairy', 'parve'].includes(k.cat)); }
});

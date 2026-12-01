// ספריית מתכוני השף המיובאים: כל מתכון תקין, כל מצרך במאגר, כל [[n]] בשלבים מפנה למצרך, ויש התאמה ליעד טיפוסי
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FoodIndex } from '../../shared/foods.js';
import { CHEF_IMPORTS } from '../../shared/chef-imports.js';
import { validateRecipe, fitChef, chefView } from '../../shared/chef.js';

const idx = new FoodIndex(JSON.parse(readFileSync(new URL('../../data/foods.json', import.meta.url))).foods);
idx.add(JSON.parse(readFileSync(new URL('../../data/foods-world.json', import.meta.url))).foods);

test('16 מתכונים עם קרדיט, קישור ומספר מנות', () => {
  assert.equal(CHEF_IMPORTS.length, 16);
  for (const r of CHEF_IMPORTS) {
    assert.deepEqual(validateRecipe(r), [], r.id);
    assert.ok(r.chef && /^https:\/\//.test(r.source.url) && r.source.author, r.id);
    assert.ok(r.serves || r.servesNote, r.id + ' מספר מנות'); assert.ok(r.batch?.length, r.id + ' כמה להכין');
  }
});
test('כל מצרך במאגר וכל כמות בשלבים מפנה למצרך', () => {
  for (const r of CHEF_IMPORTS) {
    for (const i of r.ingredients) assert.ok(idx.get(i.foodId), `${r.id}: ${i.name}`);
    const refs = r.steps.flatMap(s => [...s.text.matchAll(/\[\[(\d+)(:raw)?\]\]/g)].map(m => +m[1]));
    for (const n of refs) assert.ok(r.ingredients[n], `${r.id}: [[${n}]]`);
    assert.deepEqual(r.ingredients.map((_, k) => k).filter(k => !refs.includes(k)), [], `${r.id}: מצרך בלי כמות בשלבים`);
  }
});
test('מותאם לארוחה טיפוסית והמתכון מוצג לפי הכמויות שלי', () => {
  for (const r of CHEF_IMPORTS) {
    const b = r.slots.includes('lunch') ? { kcal: 800, protein: 55 } : r.slots.includes('breakfast') ? { kcal: 600, protein: 51 } : { kcal: 300, protein: 20 };
    const f = fitChef(r, b, idx); assert.ok(!f.fail, `${r.id}: ${f.fail}`);
    const v = chefView(r, f.items, { foods: idx }); assert.ok(v && v.steps.every(s => !/\[\[/.test(s.text)), r.id);
  }
});

// מנוע "איך מכינים?": מתכון מהפריטים בפועל, החלפת תוספת, הכפלת מנות, ארוחה פשוטה, שמן רק אם ברשימה
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRecipe } from '../../shared/recipe.js';
import { COMPONENTS, TEMPLATES } from '../../shared/catalog.js';

const foods = Object.fromEntries(JSON.parse(readFileSync(new URL('../../data/foods.json', import.meta.url))).foods.map(f => [f.id, f]));
const foodOf = i => foods[i.foodId] || {};
const mk = (comp, grams) => ({ comp, foodId: COMPONENTS[comp].id, grams });
const txt = r => r.steps.map(s => s.title + ' ' + s.text).join(' ');

test('החלפת תוספת מעדכנת מצרכים ושלבים', () => {
  const a = buildRecipe([mk('seaBass', 150), mk('bulgur', 350), mk('salad', 150)], { templateId: 'fishTahini', foodOf });
  const b = buildRecipe([mk('seaBass', 150), mk('potato', 300), mk('salad', 150)], { templateId: 'fishTahini', foodOf });
  assert.match(txt(a), /בורגול/); assert.doesNotMatch(txt(b), /בורגול/); assert.match(txt(b), /תפוחי האדמה/);
  assert.match(a.steps[1].title, /בורגול/, 'הפחמימה הארוכה מתחילה מוקדם');
});
test('מנות מכפילות כמויות, אותו קלט = אותו מתכון', () => {
  const r1 = buildRecipe([mk('chicken', 150), mk('rice', 200)], { foodOf, servings: 1 });
  const r3 = buildRecipe([mk('chicken', 150), mk('rice', 200)], { foodOf, servings: 3 });
  assert.ok(r3.ingredients.some(i => i.amount.includes('600')));
  assert.deepEqual(buildRecipe([mk('chicken', 150), mk('rice', 200)], { foodOf, servings: 3 }), r3);
  assert.equal(r1.ingredients.find(i => /אורז/.test(i.name)).state, 'אחרי בישול');
});
test('שמן מופיע רק אם הוא ברשימה, וכל רוטב נכנס לשלבים', () => {
  assert.doesNotMatch(txt(buildRecipe([mk('chicken', 150), mk('rice', 200)], { foodOf })), /שמן זית/);
  const r = buildRecipe([mk('lentils', 180), mk('rice', 150), mk('oliveOil', 5)], { templateId: 'lentilRice', foodOf });
  assert.match(txt(r), /שמן זית/);
});
test('יוגורט ופרי — הרכבה קצרה בלי בישול', () => {
  const r = buildRecipe([mk('yogurt', 200), mk('strawberry', 150)], { foodOf });
  assert.ok(r.simple && r.steps.length <= 4); assert.doesNotMatch(txt(r), /תנור|מחבת|סיר/);
});
test('כל התבניות מייצרות מתכון תקין', () => {
  for (const t of TEMPLATES) {
    const items = t.parts.map(p => Array.isArray(p) ? p[0] : p.opt[0]).map(k => mk(k, 100));
    const r = buildRecipe(items, { templateId: t.id, foodOf, servings: 2 });
    assert.ok(r.steps.length >= 2, t.id); assert.doesNotMatch(JSON.stringify(r.steps), /undefined|NaN/, t.id);
  }
});

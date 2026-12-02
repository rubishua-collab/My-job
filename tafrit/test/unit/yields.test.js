// כמה לשקול לפני הבישול: משקל להכנה = משקל מוכן ÷ (מבושל/נא), לפי מקור (USDA), עם טווח כשיש; הערכים התזונתיים לא משתנים
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FoodIndex, nutrients } from '../../shared/foods.js';
import { COMPONENTS } from '../../shared/catalog.js';
import { prepInfo, YIELD_RULES } from '../../shared/yields.js';
import { buildRecipe } from '../../shared/recipe.js';

const idx = new FoodIndex(JSON.parse(readFileSync(new URL('../../data/foods.json', import.meta.url))).foods);
const food = k => idx.get(COMPONENTS[k].id);

test('סטייק סקירט 150 ג׳ אחרי צלייה → כ־195–220 ג׳ סטייק נא (USDA: 72.9% ± 4.5)', () => {
  const p = prepInfo({ n: 'סטייק סקירט צלוי', st: 'cooked' }, 150);
  assert.equal(p.kind, 'cook'); assert.equal(p.lo, 195); assert.equal(p.hi, 220);
  assert.equal(p.text, 'להכנה — שקול כ־195–220 גרם סטייק נא לפני הצלייה');
  assert.match(p.src, /USDA/);
});
test('אורז, פסטה, קטניות: "שקול כ־… גרם אורז יבש"', () => {
  assert.equal(prepInfo(food('rice'), 150).text, 'להכנה — שקול כ־55 גרם אורז יבש לפני הבישול');
  assert.match(prepInfo(food('pasta'), 200).text, /כ־85 גרם פסטה יבשה/);
  assert.match(prepInfo(food('chickpeas'), 115).text, /גרגרי חומוס יבשים/);
  assert.match(prepInfo(food('chicken'), 150).text, /חזה עוף נא לפני הצלייה/);
  assert.match(prepInfo(food('salmon'), 150).text, /פילה סלמון נא/);
  assert.match(prepInfo(food('broccoli'), 150).text, /ברוקולי טרי/);
});
test('מוכן לאכילה (טורטייה, לחם, גבינה) — בלי שורת הכנה; נא/יבש — ציון שזה כבר המשקל לפני בישול; אין נתון — "אין הערכה זמינה"', () => {
  for (const k of ['cornTortilla', 'tortilla', 'pita', 'cottage', 'tuna', 'cucumber', 'omelet']) assert.equal(prepInfo(food(k), 100), null, k);
  assert.equal(prepInfo(food('oats'), 40), null); // שיבולת שועל — לא מבשלים לפי משקל מבושל
  assert.equal(prepInfo({ n: 'אורז לבן, יבש', st: 'dry' }, 60).kind, 'raw');
  assert.equal(prepInfo({ n: 'חזה עוף נא', st: 'raw' }, 150).kind, 'raw');
  assert.equal(prepInfo(food('majadra'), 200).text, 'להכנה — אין הערכה זמינה');
  assert.equal(prepInfo(food('schnitzel'), 150).text, 'להכנה — אין הערכה זמינה');
});
test('הכמות להכנה גדלה עם הכמות ומספר המנות; הערכים התזונתיים נשארים לפי המשקל המוכן', () => {
  const f = food('steak'); const a = prepInfo(f, 150), b = prepInfo(f, 300);
  assert.ok(b.lo >= a.lo * 2 - 10 && b.hi >= a.hi * 2 - 10);
  const r = buildRecipe([{ comp: 'steak', foodId: f.id, grams: 150 }, { comp: 'rice', foodId: food('rice').id, grams: 150 }], { servings: 2, foodOf: i => idx.get(i.foodId) });
  const st = r.ingredients.find(i => /סטייק/.test(i.name));
  assert.equal(st.prep, prepInfo(f, 300).text.replace('להכנה — ', ''));
  assert.ok(r.steps.some(s => s.text.includes(`${prepInfo(f, 300).amount} ג׳`)), 'אותו מספר בשלבי ההכנה');
  assert.ok(r.steps.some(s => s.text.includes(`${prepInfo(food('rice'), 300).amount} ג׳ אורז יבש`)));
  const n = nutrients(f, 150); assert.ok(n.kcal > 0); // לא תלוי ב-prepInfo
});
test('לכל כלל עם נתון יש מקור', () => {
  for (const r of YIELD_RULES) if (r.y) { assert.ok(r.src && r.noun, r.id); assert.ok(r.y[0] <= r.y[1], r.id); }
});

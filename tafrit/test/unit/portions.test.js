// יחידות טבעיות: ביצה לפי גודל, חלבון/חלמון לבד, חצי פיתה — אותו חישוב בכל מקום
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FoodIndex, unitsFor, defaultUnit, portionOf, qtyText, unitQtyLabel } from '../../shared/foods.js';
import { parseAmount, parseSize } from '../../server/quick.js';

const F = new FoodIndex(JSON.parse(fs.readFileSync(new URL('../../data/foods.json', import.meta.url))).foods);

test('ביצה L: 58 ג׳ אכיל, כ־83 קק״ל; 2 ביצים = 166', () => {
  const e = F.get('m1561');
  assert.equal(e.n, 'ביצה שלמה (בלי קליפה)');
  assert.deepEqual(defaultUnit(e), ['יחידה גדולה', 58]);
  assert.deepEqual(unitsFor(e).map(u => u.label), ['גרם', 'ביצה S', 'ביצה M', 'ביצה L', 'ביצה XL']);
  const one = portionOf(e, 'יחידה גדולה', 1), two = portionOf(e, 'יחידה גדולה', 2);
  assert.deepEqual([one.grams, one.kcal, one.protein, one.approx], [58, 83, 7.3, true]);
  assert.deepEqual([two.grams, two.kcal, two.protein], [116, 166, 14.6]);
  assert.equal(qtyText(e, 116, 'יחידה גדולה', 2), '2 ביצים L (כ־116 ג׳ בסך הכול)');
});

test('חלבון וחלמון בלבד — ערכים משלהם, לפי גודל', () => {
  const w = F.get('m1574'), y = F.get('m1578');
  assert.equal(w.st, undefined); assert.equal(y.st, undefined); // לא "שקול לפני בישול"
  assert.deepEqual(portionOf(w, 'יחידה', 1).grams, 38);
  assert.equal(unitQtyLabel(w, 'יחידה', 2), '2 חלבונים L');
  assert.equal(portionOf(y, 'יחידה', 1).kcal, 61);
  assert.ok(unitsFor(w).some(u => u.label === 'חלבון M'));
});

test('חיפוש "ביצה": שלמה, חלבון, חלמון ראשונים; הכפילות "100 ג׳, כ-2 ביצים" מוסתרת', () => {
  const r = F.search('ביצה', { limit: 5 }).map(f => f.id);
  assert.deepEqual(r.slice(0, 3), ['m1561', 'm1574', 'm1578']);
  assert.ok(!F.search('ביצה', { limit: 60 }).some(f => f.id === 'y75'));
  assert.ok(F.get('y75')); // רישומים ישנים עדיין נפתחים
});

test('יחידות טבעיות ברשימה הנפוצה + חצי פיתה', () => {
  const pita = F.get('y29');
  assert.equal(portionOf(pita, 'פיתה', 0.5).grams, 50);
  assert.deepEqual(defaultUnit(F.get('y90')), ['גביע', 200]);
  assert.deepEqual(defaultUnit(F.get('y70')), ['קופסה (מסוננת)', 130]);
});

test('פענוח כמות וגודל מהשאלה', () => {
  assert.equal(parseSize('כמה קלוריות יש בביצה לארג׳ אחת?'), 'L');
  assert.deepEqual(parseAmount('ביצה לארג׳ אחת'), { qty: 1 });
  assert.deepEqual(parseAmount('ואם אכלתי שתיים?'), { qty: 2 });
  assert.deepEqual(parseAmount('בחצי פיתה'), { qty: 0.5 });
  assert.deepEqual(parseAmount('150 גרם אורז'), { grams: 150 });
});

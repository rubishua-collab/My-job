// "הצע לי את הארוחה הבאה": המשבצת הפנויה הראשונה אחרי הארוחה האחרונה שנאכלה — לא לפי השעה, ולא מדלג בגלל ארוחה שמורה
import test from 'node:test';
import assert from 'node:assert/strict';
import { nextSlot } from '../../shared/planner.js';

const profile = { meals: 4 };
const e = (meal, status, source = 'manual') => ({ meal, status, source });
test('בוקר נאכל → צהריים, גם ב-15:30', () => assert.equal(nextSlot(profile, [e('breakfast', 'eaten')], 15 * 60 + 30), 'lunch'));
test('ביניים שמור להמשך לא מדלג על הצהריים', () => assert.equal(nextSlot(profile, [e('breakfast', 'eaten'), e('snack', 'planned')], 15 * 60), 'lunch'));
test('הצעה פתוחה בצהריים לא תופסת את המשבצת', () => assert.equal(nextSlot(profile, [e('breakfast', 'eaten'), e('lunch', 'planned', 'suggestion')], 9 * 60), 'lunch'));
test('יום ריק — לפי השעה', () => assert.equal(nextSlot(profile, [], 19 * 60), 'dinner'));

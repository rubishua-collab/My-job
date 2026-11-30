// בדיקות למנוע: תוכנית, זמן, נפח, התקדמות. הרצה: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { generatePlan, DEFAULT_SETTINGS, equipmentFor, dumbbellWeights, shortenTemplate, swapCandidates, diffPlans } from '../public/js/engine/plan.js';
import { recommend } from '../public/js/engine/progression.js';
import { EX, EXERCISES, exAvailable } from '../public/js/engine/exercises.js';

const S = DEFAULT_SETTINGS;
const beginnerHome = {
  goal: 'cut', experience: 'none', lastWorkout: 'never', recentFreq: 0, age: 32, daysPerWeek: 2,
  availableDays: [0, 1, 2, 3, 4, 5, 6], restDays: [], durations: { 0: 35, 3: 35 }, defaultDuration: 35,
  location: 'home', equipProfiles: { home: { items: ['dumbbells'], adjustable: true, dbMax: 24, dbStep: 2 } }, limits: [],
};
const advMass = {
  goal: 'mass', experience: 'advanced', lastWorkout: 'week', recentFreq: 4, age: 28, daysPerWeek: 4,
  availableDays: [0, 1, 2, 3, 4, 5, 6], restDays: [2], defaultDuration: 60, durations: {}, cardioIncluded: true, cardioMin: 20,
  location: 'gym', equipProfiles: {}, limits: [],
};

test('library has at least 50 exercises with full guidance', () => {
  assert.ok(EXERCISES.length >= 50, EXERCISES.length);
  for (const e of EXERCISES) { assert.ok(e.setup && e.cues.length >= 2 && e.mistake && e.fix && e.anim, e.id); }
});

test('acceptance 1: beginner, cut, 2×35 min at home with dumbbells', () => {
  const p = generatePlan(beginnerHome, S, { adaptation: true });
  assert.equal(p.trainingDays.length, 2);
  const eq = equipmentFor(beginnerHome, 'home');
  for (const wd of p.trainingDays) {
    const t = p.templates[p.schedule[wd]];
    assert.ok(t.estSec <= 35 * 60, `${t.name} ${t.estSec}`);
    assert.ok(t.items.length >= 3, 'enough exercises');
    for (const it of t.items) assert.ok(exAvailable(EX[it.exId], eq), it.exId);
  }
  assert.equal(p.split, 'fullbody');
  assert.match(p.explanation[0], /שני האימונים עובדים על כל הגוף/);
});

test('acceptance 2: advanced, mass, 4 days, Tuesday rest, 20 min cardio inside 60', () => {
  const p = generatePlan(advMass, S);
  assert.equal(p.trainingDays.length, 4);
  assert.ok(!p.trainingDays.includes(2), 'Tuesday free');
  for (const wd of p.trainingDays) {
    const t = p.templates[p.schedule[wd]];
    assert.equal(t.cardioMin, 20);
    assert.ok(t.estSec <= 60 * 60, `${t.name} ${t.estSec / 60}`);
    assert.ok(t.estSec - 20 * 60 <= 40 * 60);
  }
  assert.ok(p.volume.chest.direct > 0 && p.volume.quads.direct > 0);
});

test('dumbbell weights from adjustable profile', () => {
  const w = dumbbellWeights(beginnerHome, 'home', S);
  assert.equal(w[0], 2); assert.equal(w.at(-1), 24);
});

const item = { exId: 'db_bench', sets: 3, repMin: 8, repMax: 12, rirLo: 1, rirHi: 3 };
const ctx = { units: 'kg', dbWeights: [16, 18, 20, 22, 24], increments: S.increments, requiredSessions: 2 };
const W = (reps, extra = {}) => reps.map((r) => ({ weight: 20, reps: r, rir: 2, ...extra }));

test('progression: 10,9,8 → add a rep at same weight', () => {
  const r = recommend(item, [{ date: '2026-11-20', sets: W([10, 9, 8]) }], ctx);
  assert.equal(r.kind, 'addRep'); assert.equal(r.target.load, 20); assert.deepEqual(r.target.reps, [10, 9, 9]);
});
test('progression: 12,12,12 twice → next available dumbbell with numbers', () => {
  const r = recommend(item, [{ date: '2026-11-24', sets: W([12, 12, 12]) }, { date: '2026-11-20', sets: W([12, 12, 12]) }], ctx);
  assert.equal(r.kind, 'increase'); assert.equal(r.target.load, 22);
  assert.match(r.detail, /בשני האימונים האחרונים/); assert.match(r.detail, /22 ק״ג לכל יד/);
});
test('acceptance 3: top of range but new pain → no increase', () => {
  const h = [{ date: '2026-11-24', sets: W([12, 12, 12]).map((s, i) => ({ ...s, pain: i === 2 })) }, { date: '2026-11-20', sets: W([12, 12, 12]) }];
  const r = recommend(item, h, ctx);
  assert.equal(r.kind, 'pain'); assert.equal(r.target, null);
});
test('failure blocks increase', () => {
  const h = [{ date: '2026-11-24', sets: W([12, 12, 12]).map((s, i) => ({ ...s, fail: i === 2 })) }, { date: '2026-11-20', sets: W([12, 12, 12]) }];
  assert.equal(recommend(item, h, ctx).kind, 'hold');
});
test('big jump → progress via reps first', () => {
  const ctx2 = { ...ctx, dbWeights: [5, 7.5, 10] };
  const it = { ...item }; const h = [1, 2].map(() => ({ date: '2026-11-2' + Math.random(), sets: [5, 5, 5].map(() => ({ weight: 5, reps: 12, rir: 2 })) }));
  const r = recommend(it, h, ctx2);
  assert.equal(r.kind, 'bigJump'); assert.equal(r.target.load, 5);
});
test('assisted pull-up: top of range → less assistance', () => {
  const it = { exId: 'assisted_pullup', sets: 3, repMin: 6, repMax: 10, rirLo: 1, rirHi: 3 };
  const s = [10, 10, 10].map((r) => ({ assist: 30, reps: r, rir: 2 }));
  const r = recommend(it, [{ date: 'b', sets: s }, { date: 'a', sets: s }], ctx);
  assert.equal(r.kind, 'increase'); assert.equal(r.target.load, 25); assert.match(r.detail, /פחות סיוע/);
});

test('short version keeps main lifts and lists what drops', () => {
  const p = generatePlan(advMass, S);
  const t = p.templates[p.schedule[p.trainingDays[0]]];
  const sh = shortenTemplate(t, 25, advMass, S);
  assert.ok(sh.estSec <= 25 * 60); assert.ok(sh.items.some((i) => i.main)); assert.ok(sh.dropped.length > 0);
});

test('swap candidates respect equipment', () => {
  const p = generatePlan(advMass, S);
  const t = p.templates[p.schedule[p.trainingDays[0]]];
  const it = t.items.find((i) => i.role === 'hpush');
  const eq = new Set(['dumbbells', 'bench']);
  const c = swapCandidates(it, advMass, eq);
  assert.ok(c.length > 0); assert.ok(c.every((e) => exAvailable(e, eq)));
});

test('goal change produces a readable diff', () => {
  const a = generatePlan(advMass, S); const b = generatePlan({ ...advMass, goal: 'cut' }, S);
  const d = diffPlans(a, b); assert.ok(d.length > 0);
});

test('top of range but harder than planned → hold with explanation', () => {
  const h = [{ date: 'b', sets: W([12, 12, 12], { rir: 0 }) }, { date: 'a', sets: W([12, 12, 12], { rir: 0 }) }];
  const r = recommend(item, h, ctx); assert.equal(r.kind, 'hold'); assert.match(r.detail, /המאמץ|המתוכנן/);
});

test('scheduleMap moves a workout to another weekday and keeps the same template', () => {
  const base = generatePlan({ ...advMass, restDays: [5, 6], cardioIncluded: false }, S);
  const map = Object.fromEntries(Object.entries(base.schedule).map(([wd, id]) => [wd, base.templates[id].base]));
  const thu = map[4]; map[3] = thu; delete map[4];
  const moved = generatePlan({ ...advMass, restDays: [5, 6], cardioIncluded: false, scheduleMap: map, availableDays: [0, 1, 2, 3, 4] }, S);
  assert.equal(moved.templates[moved.schedule[3]].base, thu); assert.equal(moved.schedule[4], undefined);
  assert.deepEqual(moved.templates[moved.schedule[3]].items.map((i) => i.exId), base.templates[base.schedule[4]].items.map((i) => i.exId));
});

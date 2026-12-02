// תרחיש "היום": 4 ארוחות, יעד 2,400 קק״ל / 180 ג׳ חלבון / 250 פחמימה / 80 שומן. בוקר בבחירה עצמית (600/45/60/20) ← אכלתי,
// ואז "הצע לי את הארוחה הבאה" ו"בנה לי יום שלם" מאותה יתרה; ארוחה שמורה, ביטול אכלתי, מחיקה ושמירה. הרצה: node test/e2e-scenario.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8921, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-scenario-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-scenario-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: path.join(HERE, '..'), env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), MAIL_DEV: '1', NODE_ENV: 'test', DATA_ENCRYPTION_KEY: 'e'.repeat(64) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(r => srv.stdout.once('data', r));
const api = async (method, url, body, tok) => { const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw new Error(url + ' ' + j.error); return j; };
const code = async e => (await (await fetch(BASE + '/api/dev/outbox')).json()).filter(m => m.to === e).at(-1).code;
async function user(email, profile, kg) {
  await fetch(BASE + '/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'Secret123', acceptPrivacy: true }) });
  const v = await (await fetch(BASE + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code: await code(email), kind: 'bearer' }) })).json();
  await api('PUT', '/api/profile', { profile: { ...profile, onboarding: { done: true } } }, v.token);
  for (let i = 3; i >= 0; i--) await api('PUT', '/api/weights/' + addDays(T, -i), { kg }, v.token);
  await api('POST', '/api/plans', { kind: 'initial', goal: profile.goal, settings: { rate: profile.rate, meals: profile.meals, likes: profile.likes, diet: profile.diet, prepMinutes: profile.prepMinutes }, startDate: addDays(T, -3), reason: 'חישוב ראשוני' }, v.token);
  return v.token;
}
const b = await chromium.launch();
const errs = [];
async function page(tok) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(t => { localStorage.setItem('tafrit-token', t); window.Capacitor = { isNativePlatform: () => true }; }, tok);
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
}
const shot = async (p, n) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }); };
const noSheet = p => p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
const st = p => p.evaluate(async () => { const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('tafrit-token') } }); return r.json(); });
const FAM = { m1561: 'egg', m1564: 'egg', m805: 'chicken', m880: 'pargit', u172849: 'turkey', m1478: 'beef', m609: 'beef', m815: 'chicken', m1009: 'turkeyDeli' };



const click = async l => { await l.evaluate(e => e.scrollIntoView({ block: 'center' })); await l.click(); };
const sheet = p => p.locator('.sheet-wrap').last();
const noSheets = p => p.waitForFunction(() => !document.querySelector('.sheet-wrap'), null, { timeout: 20000 });
const MAC = ['kcal', 'protein', 'carbs', 'fat'];
const remain = async p => { await p.locator('[data-rem="kcal"]').waitFor(); return Object.fromEntries(await Promise.all(MAC.map(async k => [k, +(await p.locator(`[data-rem="${k}"]`).getAttribute('data-v'))]))); };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} מול ${b} (±${tol})`);
const ents = async (p, meal) => (await st(p)).entries.filter(e => e.date === T && (!meal || e.meal === meal));
const manual = async (p, { meal, name, k, pr, c, f, status }) => {
  await sheet(p).locator('#fpmeal').waitFor();
  if (meal) await sheet(p).locator('#fpmeal').selectOption(meal);
  await click(sheet(p).locator('#fptabs [data-t="manual"]'));
  await sheet(p).locator('#mn').fill(name); await sheet(p).locator('#mk').fill(String(k)); await sheet(p).locator('#mp').fill(String(pr)); await sheet(p).locator('#mc').fill(String(c)); await sheet(p).locator('#mf').fill(String(f));
  await click(sheet(p).locator(`[data-manadd="${status}"]`)); await noSheets(p);
};

try {
  const tok = await user('scenario@test.local', { ...ROBI, meals: 4, kosher: true }, 118);
  await api('POST', '/api/targets', { kcal: 2400, protein: 180, carbs: 250, fat: 80, effectiveFrom: T, reason: 'יעד לבדיקה', source: 'manual', opId: 'tg1' }, tok);
  const p = await page(tok);
  // אחר הצהריים — "הארוחה הבאה" נקבעת לפי רצף היום ולא לפי השעה
  await p.clock.setFixedTime(new Date(`${T}T15:30:00+02:00`));
  await p.goto(BASE + '/#/today'); await p.locator('[data-meal="breakfast"]').waitFor();
  assert.deepEqual(await remain(p), { kcal: 2400, protein: 180, carbs: 250, fat: 80 });
  assert.equal(await p.locator('[data-meal]').count(), 4);
  ok('יום של 4 ארוחות, יעד 2,400 קק״ל · 180 חלבון · 250 פחמימה · 80 שומן');

  // 1. בוקר דרך "אבחר בעצמי" + אכלתי → היתרה מתעדכנת מיד בכל ארבעת הערכים
  await click(p.locator('[data-act="self"]'));
  await manual(p, { meal: 'breakfast', name: 'ארוחת הבוקר שלי', k: 600, pr: 45, c: 60, f: 20, status: 'eaten' });
  assert.deepEqual(await remain(p), { kcal: 1800, protein: 135, carbs: 190, fat: 60 });
  const bf = await ents(p, 'breakfast'); assert.equal(bf.length, 1); assert.equal(bf[0].status, 'eaten');
  ok('בוקר בבחירה עצמית ← "אכלתי": נשארו 1,800 קק״ל · 135 חלבון · 190 פחמימה · 60 שומן');

  // 2. "הצע לי את הארוחה הבאה" → צהריים בלבד, מתוך היתרה, ומשאיר לביניים ולערב
  await click(p.locator('[data-act="next"]'));
  await p.locator('.sheet-wrap h2', { hasText: 'הצעות לארוחת צהריים' }).waitFor();
  const share = await p.evaluate(async () => { const d = await import('/js/data.js'); const { mealWeights } = await import('/shared/nutrition.js'); const w = mealWeights(d.profile(d.today())); const g = id => w.find(x => x.id === id).share; return g('lunch') / (g('lunch') + g('snack') + g('dinner')); });
  const bk = +(await sheet(p).locator('[data-bk]').textContent()).replace(/\D/g, ''), bp = +(await sheet(p).locator('[data-bp]').textContent()).replace(/\D/g, '');
  near(bk, 1800 * share, 2, 'תקציב הצהריים = החלק של הצהריים מהיתרה'); near(bp, 135 * share, 2, 'חלבון לצהריים');
  assert.ok(bk < 1800 * 0.6, 'נשאר מקום לביניים ולערב');
  const sk = +(await sheet(p).locator('#sgpanel .tot b.num').first().textContent()).replace(/\D/g, '');
  near(sk, bk, bk * 0.15, 'ההצעה בגודל התקציב');
  assert.match(await sheet(p).locator('[data-after]').textContent(), new RegExp(`${(1800 - sk).toLocaleString('he-IL')}|${1800 - sk}`), 'מה יישאר אחרי הארוחה — מאותה יתרה');
  assert.equal((await ents(p)).length, 1, 'הצעה לא נרשמת');
  await p.keyboard.press('Escape'); await noSheets(p);
  ok(`"הצע לי את הארוחה הבאה" (15:30): צהריים בלבד — תקציב ${bk} קק״ל / ${bp} ג׳ חלבון מתוך 1,800 / 135, הצעה ${sk} קק״ל`);

  // 3. "בנה לי יום שלם" → צהריים, ביניים וערב מאותה יתרה; הבוקר נשאר
  await click(p.locator('[data-act="day"]')); await p.locator('.sheet-wrap h2', { hasText: 'יום שלם' }).waitFor();
  assert.deepEqual(await sheet(p).locator('h3').allInnerTexts(), ['ארוחת צהריים', 'ארוחת ביניים', 'ארוחת ערב']);
  assert.match(await sheet(p).innerText(), /נשארות כמו שהן[^\n]*ארוחת בוקר/);
  const tots = await sheet(p).locator('.sugg .tot').allTextContents();
  const sum = tots.map(t => t.match(/[\d,]+/g).map(x => +x.replace(/,/g, ''))).reduce((a, [k, pr, c, f]) => ({ kcal: a.kcal + k, protein: a.protein + pr, carbs: a.carbs + c, fat: a.fat + f }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });
  near(sum.kcal, 1800, 1800 * 0.08, 'קלוריות שלוש הארוחות'); near(sum.protein, 135, 135 * 0.12, 'חלבון');
  near(sum.carbs, 190, 190 * 0.25, 'פחמימות'); near(sum.fat, 60, 60 * 0.3, 'שומן');
  await click(sheet(p).locator('[data-all]')); await noSheets(p);
  const after = await ents(p);
  assert.deepEqual(after.filter(e => e.meal === 'breakfast').map(e => e.status), ['eaten'], 'הבוקר כפי שתועד');
  assert.deepEqual([...new Set(after.filter(e => e.meal !== 'breakfast').map(e => e.meal))].sort(), ['dinner', 'lunch', 'snack']);
  assert.deepEqual(await remain(p), { kcal: 1800, protein: 135, carbs: 190, fat: 60 }, 'מתוכנן לא נספר כנאכל');
  ok(`"בנה לי יום שלם": צהריים, ביניים וערב = ${sum.kcal} קק״ל · ${sum.protein} חלבון · ${sum.carbs} פחמימה · ${sum.fat} שומן (יתרה 1,800/135/190/60); הבוקר נשאר "אכלתי"`);

  // 4. ארוחה שבחרתי ושמרתי להמשך (ביניים) נשארת, נכנסת לתכנון, ונספרת כנאכל רק ב"אכלתי" — פעם אחת
  await click(p.locator('[data-meal="snack"] [data-mact="replace"]'));
  await manual(p, { name: 'יוגורט וגרנולה שלי', k: 250, pr: 20, c: 30, f: 8, status: 'planned' });
  for (let i = 0; i < 20 && (await ents(p, 'snack')).length !== 1; i++) await p.waitForTimeout(250);
  assert.equal((await ents(p, 'snack')).length, 1, 'הביניים שבחרתי במקום ההצעה');
  await p.locator('.toast', { hasText: 'ההצעה הוחלפה' }).waitFor().catch(() => {});
  await click(p.locator('[data-act="day"]')); await p.locator('.sheet-wrap h2', { hasText: 'יום שלם' }).waitFor();
  assert.deepEqual(await sheet(p).locator('h3').allInnerTexts(), ['ארוחת צהריים', 'ארוחת ערב']);
  const tots2 = await sheet(p).locator('.sugg .tot').allTextContents();
  const k2 = tots2.reduce((a, t) => a + +t.match(/[\d,]+/)[0].replace(/,/g, ''), 0);
  near(k2, 1800 - 250, 1550 * 0.08, 'צהריים וערב = היתרה פחות הביניים השמור');
  await click(sheet(p).locator('[data-all]')); await noSheets(p);
  assert.equal((await ents(p, 'snack')).length, 1, 'הביניים השמור לא הוחלף');
  await click(p.locator('[data-meal="snack"] [data-mact="eaten"]')); await click(sheet(p).locator('[data-ok]')); await noSheets(p);
  assert.deepEqual(await remain(p), { kcal: 1550, protein: 115, carbs: 160, fat: 52 });
  await click(p.locator('[data-meal="snack"] [data-mact="eaten"]')); await click(sheet(p).locator('[data-ok]')); await noSheets(p);
  assert.deepEqual(await remain(p), { kcal: 1550, protein: 115, carbs: 160, fat: 52 }, 'אכלתי פעמיים — נספר פעם אחת');
  ok(`ביניים שבחרתי ושמרתי: נשאר בתכנון (צהריים וערב = ${k2} קק״ל), ונספר פעם אחת כש"אכלתי" — נשארו 1,550/115/160/52`);

  // 5. ביטול "אכלתי", שינוי כמות ומחיקה — היתרה מתעדכנת מיד; נשמר אחרי כניסה מחדש
  await click(p.locator('[data-meal="snack"] [data-mact="planned"]')); await p.waitForTimeout(500);
  assert.deepEqual(await remain(p), { kcal: 1800, protein: 135, carbs: 190, fat: 60 }, 'ביטול אכלתי');
  const bfe = (await ents(p, 'breakfast'))[0];
  await click(p.locator(`[data-entry="${bfe.id}"]`)); await click(sheet(p).locator('[data-edit]'));
  await sheet(p).locator('#fq').fill('0.5'); await click(sheet(p).locator('[data-save]')); await noSheets(p);
  assert.deepEqual(await remain(p), { kcal: 2100, protein: 158, carbs: 220, fat: 70 }, 'חצי ארוחת בוקר');
  await click(p.locator('[data-act="next"]')); await p.locator('.sheet-wrap h2', { hasText: 'הצעות לארוחת צהריים' }).waitFor();
  const bk2 = +(await sheet(p).locator('[data-bk]').textContent()).replace(/\D/g, '');
  assert.ok(bk2 > bk, `אחרי השינוי — תקציב צהריים גדל (${bk} → ${bk2})`);
  await p.keyboard.press('Escape'); await noSheets(p);
  const sn = (await ents(p, 'snack'))[0];
  await click(p.locator(`[data-entry="${sn.id}"]`)); await click(sheet(p).locator('[data-del]')); await noSheets(p);
  assert.equal((await ents(p, 'snack')).length, 0);
  await p.goto(BASE + '/#/more'); await p.reload(); await p.goto(BASE + '/#/today'); await p.locator('[data-meal="breakfast"]').waitFor();
  assert.deepEqual(await remain(p), { kcal: 2100, protein: 158, carbs: 220, fat: 70 }, 'אחרי כניסה מחדש');
  assert.equal((await ents(p, 'breakfast'))[0].status, 'eaten');
  ok(`ביטול "אכלתי", חצי מנת בוקר ומחיקת הביניים מעדכנים מיד (תקציב צהריים ${bk} → ${bk2}); אחרי כניסה מחדש: 2,100/158/220/70`);
  await p.locator('.card.sum').screenshot({ path: path.join(SHOTS, 'remain.png') });
  assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); }

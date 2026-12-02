// "איך מכינים?" — מתכון מלא בכל כרטיס ארוחה, בהדמיית iPhone 13.  הרצה: node test/e2e-howto.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8931, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-prep-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-prep-'));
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
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem', bypassCSP: !!process.env.AXE });
  await ctx.addInitScript(t => { localStorage.setItem('tafrit-token', t); window.Capacitor = { isNativePlatform: () => true }; }, tok);
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); return p;
}
const shot = async (p, n) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }); };
const noSheet = p => p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
const st = p => p.evaluate(async () => { const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('tafrit-token') } }); return r.json(); });
const FAM = { m1561: 'egg', m1564: 'egg', m805: 'chicken', m880: 'pargit', u172849: 'turkey', m1478: 'beef', m609: 'beef', m815: 'chicken', m1009: 'turkeyDeli' };



const click = async l => { await l.evaluate(e => e.scrollIntoView({ block: 'center' })); await l.click(); };
const card = (p, slot) => p.locator(`[data-meal="${slot}"]`);
const rowTxt = (p, slot, re) => card(p, slot).locator('li.item').filter({ hasText: re }).first().evaluate(li => li.querySelector('.nm').innerText.replace(/\s+/g, ' ').trim());
const ingTxt = (p, slot, re) => card(p, slot).locator('details.recipe .rcp > .ring li').filter({ hasText: re }).first().evaluate(li => li.textContent.replace(/\s+/g, ' ').trim());
const stepsTxt = (p, slot) => card(p, slot).locator('details.recipe .rsteps').evaluate(o => o.textContent.replace(/\s+/g, ' '));

try {
  const tok = await user('prep@test.local', { ...ROBI, meals: 4 }, 118);
  // ארוחת הצהריים מהצילום: סטייק סקירט 150 ג׳ אחרי צלייה (308 קק״ל / 40.1 ג׳ חלבון), טורטיות תירס, ואורז מבושל
  await api('POST', '/api/entries', { entries: [
    { date: T, meal: 'lunch', foodId: 'u168744', grams: 150, label: 'סטייק סקירט', status: 'planned', source: 'manual', order: 0 },
    { date: T, meal: 'lunch', foodId: 'm2051', grams: 175, comp: 'cornTortilla', status: 'planned', source: 'manual', order: 1 },
    { date: T, meal: 'lunch', foodId: 'm2721', grams: 150, comp: 'rice', status: 'planned', source: 'manual', order: 2 },
  ] }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await card(p, 'lunch').waitFor();

  // 1. בכרטיס, ישירות מתחת למשקל — בלי לפתוח "איך מכינים?"
  let s = await rowTxt(p, 'lunch', 'סקירט');
  assert.match(s, /150 ג/); assert.match(s, /להכנה — שקול כ־195–220 גרם סטייק נא לפני הצלייה/, s);
  const r0 = await rowTxt(p, 'lunch', 'אורז');
  assert.match(r0, /להכנה — שקול כ־55 גרם אורז יבש לפני הבישול/, r0);
  const t0 = await rowTxt(p, 'lunch', 'טורטי');
  assert.ok(!/להכנה/.test(t0), 'טורטייה — מוכן לאכילה, רק כמות להגשה: ' + t0);
  assert.equal(await card(p, 'lunch').locator('[data-prep]').count(), 2);
  await shot(p, '1-card'); ok('בכרטיס: "150 ג׳" ומתחת "להכנה — שקול כ־195–220 גרם סטייק נא לפני הצלייה"; אורז יבש; טורטייה בלי שורה');

  // 2. אותו מספר ב"איך מכינים?" — במצרכים ובשלב השקילה
  await click(card(p, 'lunch').locator('details.recipe > summary'));
  await p.waitForFunction(() => document.querySelector('[data-meal="lunch"] details.recipe')?.open);
  assert.match(await ingTxt(p, 'lunch', 'סקירט'), /שקול כ־195–220 גרם סטייק נא לפני הצלייה/);
  assert.match(await ingTxt(p, 'lunch', 'אורז'), /שקול כ־55 גרם אורז יבש/);
  let steps = await stepsTxt(p, 'lunch');
  assert.ok(steps.includes('55 ג׳ אורז יבש'), 'שלב בישול האורז: ' + steps.slice(0, 300));
  ok('"איך מכינים?" מציג את אותן כמויות להכנה, גם בשלבים');

  // 3. מספר מנות 2 → מתעדכן מיד
  await click(card(p, 'lunch').locator('[data-rsv="lunch|1"]'));
  await p.waitForFunction(() => document.querySelector('[data-meal="lunch"] [data-rservings]')?.textContent.trim() === '2');
  assert.match(await ingTxt(p, 'lunch', 'סקירט'), /שקול כ־390–440 גרם סטייק נא/);
  steps = await stepsTxt(p, 'lunch'); assert.ok(steps.includes('105 ג׳ אורז יבש') || steps.includes('106 ג׳ אורז יבש') || /1[01]\d ג׳ אורז יבש/.test(steps), steps.slice(0, 300));
  assert.match(await rowTxt(p, 'lunch', 'סקירט'), /195–220/, 'בכרטיס — למנה אחת');
  await click(card(p, 'lunch').locator('[data-rsv="lunch|-1"]'));
  await p.waitForFunction(() => document.querySelector('[data-meal="lunch"] [data-rservings]')?.textContent.trim() === '1');
  ok('שינוי מספר מנות מעדכן מיד את הכמות להכנה במתכון');

  // 4. ערוך כמות: 200 ג׳ סטייק → שורת ההכנה מתעדכנת בזמן ההקלדה ואחרי שמירה
  await click(card(p, 'lunch').locator('[data-mact="edit"]'));
  const sh = p.locator('.sheet-wrap').last();
  const stId = (await (await st(p)).entries.find(e => e.meal === 'lunch' && e.foodId === 'u168744')).id;
  await sh.locator(`[data-g="${stId}"]`).fill('200');
  await p.waitForFunction(id => /260–295/.test(document.querySelector(`[data-prepfor="${id}"]`)?.textContent || ''), stId);
  await click(sh.locator('[data-ok]')); await noSheet(p);
  await p.waitForFunction(() => /260–295/.test(document.querySelector('[data-meal="lunch"]')?.textContent || ''));
  s = await rowTxt(p, 'lunch', 'סקירט'); assert.match(s, /שקול כ־260–295 גרם סטייק נא/, s);
  assert.match(await ingTxt(p, 'lunch', 'סקירט'), /260–295/);
  ok('"ערוך כמות" → הכמות להכנה מתעדכנת מיד (200 ג׳ → כ־260–295 ג׳ נא)');

  // 5. חזרה ל-150 ואכלתי: נרשם פעם אחת לפי המשקל המוכן — 308 קק״ל / 40.1 ג׳ חלבון
  await click(card(p, 'lunch').locator('[data-mact="edit"]'));
  await sh.locator(`[data-g="${stId}"]`).fill('150'); await click(p.locator('.sheet-wrap').last().locator('[data-ok]')); await noSheet(p);
  await click(card(p, 'lunch').locator('[data-mact="eaten"]'));
  const es = p.locator('.sheet-wrap').last(); await es.locator('[data-ok]').waitFor(); await click(es.locator('[data-ok]')); await noSheet(p);
  const all = (await st(p)).entries.filter(e => e.date === T && e.meal === 'lunch');
  const steak = all.filter(e => e.foodId === 'u168744');
  assert.equal(steak.length, 1, 'נרשם פעם אחת'); assert.equal(steak[0].status, 'eaten'); assert.equal(steak[0].grams, 150, 'לפי המשקל המוכן, לא 195–220');
  const kc = await card(p, 'lunch').locator('li.item').filter({ hasText: 'סקירט' }).locator('.kc').innerText();
  assert.match(kc, /308/); assert.match(kc, /40\.1/);
  assert.match(await rowTxt(p, 'lunch', 'סקירט'), /שקול כ־195–220/, 'ההנחיה נשארת גם אחרי אכלתי');
  await shot(p, '2-eaten'); ok('אכלתי: נרשם פעם אחת, 150 ג׳ — 308 קק״ל / 40.1 ג׳ חלבון (המשקל להכנה הוא הנחיה בלבד)');

  // 6. הצעה: גם בכרטיסי "הצע" יש שורת הכנה למצרכים מבושלים
  await click(card(p, 'dinner').locator('[data-mact="suggest"]'));
  const sg = p.locator('.sheet-wrap').last(); await sg.locator('.sugg').first().waitFor();
  const preps = await sg.locator('.sugg').first().locator('[data-prep]').allInnerTexts();
  assert.ok(preps.length >= 1 && preps.every(x => /להכנה — (שקול כ־[\d–]+ גרם .+ לפני |אין הערכה זמינה)/.test(x)), preps.join(' | '));
  await shot(p, '3-suggest'); ok('בכרטיס הצעה: ' + preps.join(' | '));

  assert.deepEqual(errs, []);
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} finally { await b.close(); srv.kill(); }

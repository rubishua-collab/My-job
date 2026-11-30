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
const PORT = 8911, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-howto-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-howto-'));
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
const recipeOf = async (p, slot) => {
  const c = card(p, slot); const d = c.locator('details.recipe');
  return d.evaluate(el => ({ open: el.open, summary: el.querySelector('summary').textContent.trim(), title: el.querySelector('.rtitle')?.textContent.trim(),
    ing: [...el.querySelectorAll('.rcp > .ring li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
    steps: [...el.querySelectorAll('.rsteps > li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()),
    serv: el.querySelector('[data-rservings]')?.textContent.trim(), notes: el.querySelector('textarea')?.value }));
};
const openRecipe = async (p, slot) => { const s = card(p, slot).locator('details.recipe > summary'); await click(s); await p.waitForFunction(sl => document.querySelector(`[data-meal="${sl}"] details.recipe`)?.open, slot); };

try {
  const tok = await user('howto@test.local', { ...ROBI, meals: 4 }, 118);
  // ארוחה ישנה: רשומות בלי comp ובלי recipe (כמו בצילום: לברק, בורגול, סלט, טחינה, עשבי תיבול)
  await api('POST', '/api/entries', { entries: [['m9850', 150], ['m9550', 350], ['m9704', 150], ['m1886', 30], ['m3823', 5]].map(([foodId, grams], k) => ({ date: T, meal: 'dinner', foodId, grams, status: 'planned', source: 'manual', order: k })) }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await card(p, 'dinner').waitFor();

  // 1. ארוחה ישנה: יש "איך מכינים?" והוא פותח מתכון מלא בתוך הכרטיס
  let r = await recipeOf(p, 'dinner');
  assert.equal(r.summary.replace(/[^֐-׿ ?]/g, '').trim(), 'איך מכינים?'); assert.equal(r.open, false);
  await openRecipe(p, 'dinner'); r = await recipeOf(p, 'dinner');
  assert.match(p.url(), /#\/today/, 'לא יצאנו מהתפריט היומי');
  assert.equal(r.ing.length >= 5, true, 'כל המצרכים: ' + r.ing.join(' | '));
  assert.ok(r.ing.some(x => /בורגול/.test(x) && /350/.test(x) && /אחרי בישול/.test(x) && /יבש/.test(x)), 'בורגול 350 ג׳ אחרי בישול + כמה יבש');
  assert.ok(r.ing.some(x => /לברק/.test(x) && /אחרי בישול/.test(x)), 'לברק מסומן אחרי בישול');
  assert.ok(r.steps.length >= 4, 'שלבים ממוספרים');
  assert.ok(/בורגול/.test(r.steps[0] + r.steps[1]), 'הבורגול (הארוך) מתחיל ראשון: ' + r.steps[0]);
  assert.ok(r.steps.some(s => /במקביל|בינתיים|בזמן/.test(s)), 'מסומן מה עושים במקביל');
  assert.ok(r.steps.every(s => /⏱/.test(s)), 'לכל שלב זמן משוער');
  assert.ok(r.steps.some(s => /מוכן כש/.test(s)), 'סימני מוכנות');
  assert.ok(/מגישים/.test(r.steps.at(-1)), 'השלב האחרון הוא הגשה');
  assert.ok(!r.steps.join(' ').includes('שמן זית'), 'אין שמן זית כי הוא לא ברשימה');
  assert.ok(r.steps.join(' ').includes('טחינה'), 'הטחינה מופיעה בשלבים');
  await shot(p, '1-old-meal-recipe'); ok('ארוחה ישנה (בלי נתוני מתכון): "איך מכינים?" פותח מתכון מלא בתוך הכרטיס');

  // 2. ארוחה חדשה מ"הצע" — כבר בכרטיס ההצעה יש "איך מכינים?", ואחרי ההוספה גם בכרטיס היומי
  await click(card(p, 'lunch').locator('[data-mact="suggest"]'));
  const sh = p.locator('.sheet-wrap').last(); await sh.locator('.sugg').first().waitFor();
  const sr = sh.locator('.sugg').first().locator('details.recipe');
  await click(sr.locator('summary')); assert.ok(await sr.evaluate(d => d.open && d.querySelectorAll('.rsteps li').length >= 2 && d.querySelectorAll('.ring li').length >= 2), 'מתכון בכרטיס ההצעה');
  await shot(p, '2-suggest-recipe');
  await click(sh.locator('.sugg').first().locator('[data-addopt]'));
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  await card(p, 'lunch').locator('details.recipe').waitFor();
  const lunchItems = (await st(p)).entries.filter(e => e.date === T && e.meal === 'lunch');
  await openRecipe(p, 'lunch'); r = await recipeOf(p, 'lunch');
  assert.ok(r.ing.length >= lunchItems.length && r.steps.length >= 2, 'מתכון מלא לארוחה החדשה');
  ok(`ארוחה חדשה מ"הצע לי": "איך מכינים?" גם בהצעה וגם בכרטיס (${lunchItems.length} פריטים, ${r.steps.length} שלבים)`);

  // 3. "בנה לי יום שלם" — לכל ארוחה שנבנתה יש מתכון
  await click(p.locator('[data-act="day"]')); const ds = p.locator('.sheet-wrap').last(); await ds.locator('.sugg').first().waitFor();
  const nDay = await ds.locator('.sugg').count(); const nRec = await ds.locator('.sugg details.recipe').count();
  assert.equal(nRec, nDay, 'כל כרטיס ביום השלם עם "איך מכינים?"');
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  ok(`"בנה לי יום שלם": ${nRec}/${nDay} ארוחות עם "איך מכינים?"`);

  // 4. החלפת תוספת בכרטיס הישן: בורגול → תפוח אדמה (דרך "החלף")
  await click(card(p, 'dinner').locator('.item', { hasText: 'בורגול' }));
  await click(p.locator('.sheet-wrap').last().locator('[data-swap]'));
  await click(p.locator('.sheet-wrap').last().locator('[data-k="potato"]'));
  await p.locator('.sheet-wrap h2', { hasText: 'הוחלף' }).waitFor(); await click(p.locator('.sheet-wrap').last().locator('.btn[data-x]'));
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  await p.waitForFunction(() => [...document.querySelectorAll('[data-meal="dinner"] .ring li')].some(li => /תפוח אדמה/.test(li.textContent)));
  r = await recipeOf(p, 'dinner');
  assert.equal(r.open, true, 'המתכון נשאר פתוח אחרי ההחלפה');
  assert.ok(!r.ing.some(x => /בורגול/.test(x)) && !r.steps.some(s => /בורגול/.test(s)), 'אין יותר בורגול במצרכים ובשלבים');
  assert.ok(r.steps.some(s => /אופים את תפוחי האדמה/.test(s) && /תנור/.test(s)), 'שלב אפיית תפוחי אדמה');
  ok('החלפת בורגול בתפוח אדמה: המצרכים והשלבים התעדכנו');

  // 5. שינוי מספר מנות → הכמויות מוכפלות
  const potG = (await st(p)).entries.find(e => e.date === T && e.meal === 'dinner' && e.foodId === 'm3453').grams;
  await click(card(p, 'dinner').locator('[data-rsv="dinner|1"]')); await p.waitForFunction(() => document.querySelector('[data-meal="dinner"] [data-rservings]')?.textContent === '2');
  await click(card(p, 'dinner').locator('[data-rsv="dinner|1"]')); await p.waitForFunction(() => document.querySelector('[data-meal="dinner"] [data-rservings]')?.textContent === '3');
  r = await recipeOf(p, 'dinner');
  assert.ok(r.ing.some(x => x.includes(`${Math.round(potG * 3)} ג׳`) && /תפוח אדמה/.test(x)), `תפוח אדמה ×3 = ${Math.round(potG * 3)} ג׳: ` + r.ing.join(' | '));
  assert.ok(r.ing.some(x => /לברק/.test(x) && x.includes('450 ג׳')), 'לברק ×3 = 450 ג׳');
  assert.ok(r.steps.some(s => /3 צלחות/.test(s)), 'ההגשה מחולקת ל-3');
  // הערות אישיות
  await card(p, 'dinner').locator('textarea').fill('פחות מלח, 5 דקות יותר בתנור');
  await click(card(p, 'dinner').locator('[data-rnsave]')); await p.waitForTimeout(400);
  const before = r;
  await card(p, 'dinner').screenshot({ path: path.join(SHOTS, 'dinner-card.png') }); await shot(p, '3-swapped-3-servings'); ok('3 מנות: הכמויות הוכפלו פי 3 והערה אישית נשמרה');

  // 6. רענון: אותו מתכון בדיוק
  await p.reload(); await card(p, 'dinner').waitFor();
  await openRecipe(p, 'dinner'); r = await recipeOf(p, 'dinner');
  assert.equal(r.serv, '3'); assert.deepEqual(r.ing, before.ing); assert.deepEqual(r.steps, before.steps);
  assert.equal(r.notes, 'פחות מלח, 5 דקות יותר בתנור');
  ok('אחרי רענון: 3 מנות, אותם מצרכים, כמויות ושלבים, וההערה שלי נשמרה');

  // 7. ארוחה פשוטה (יוגורט ופרי) → הוראות הרכבה קצרות
  const snackSlot = await p.evaluate(() => [...document.querySelectorAll('[data-meal]')].map(c => c.dataset.meal).find(id => !['lunch', 'dinner', 'breakfast'].includes(id)));
  await api('POST', '/api/entries', { entries: [{ date: T, meal: snackSlot, foodId: 'm56', grams: 200, unit: 'גביע', qty: 1, comp: 'yogurt', status: 'planned', source: 'manual' }, { date: T, meal: snackSlot, foodId: 'm3339', grams: 150, comp: 'strawberry', status: 'planned', source: 'manual' }] }, tok);
  await p.reload(); await card(p, snackSlot).locator('details.recipe').waitFor();
  await openRecipe(p, snackSlot); r = await recipeOf(p, snackSlot);
  assert.ok(r.steps.length <= 4 && !r.steps.some(s => /תנור|מחבת|סיר/.test(s)), 'בלי בישול: ' + r.steps.join(' | '));
  await shot(p, '4-simple'); ok(`ארוחה פשוטה: ${r.steps.length} שלבי הרכבה, בלי בישול`);

  // 8. פריסה בנייד: בלי גלילה אופקית, RTL
  const ov = await p.evaluate(() => ({ w: document.documentElement.scrollWidth, v: innerWidth, dir: getComputedStyle(document.querySelector('.rcp')).direction }));
  assert.ok(ov.w <= ov.v + 1, 'אין גלילה אופקית'); assert.equal(ov.dir, 'rtl');
  ok('מוצג בנייד: ימין לשמאל, בלי גלילה הצידה');
  if (process.env.AXE) {
    await p.reload(); await card(p, 'dinner').waitFor(); await openRecipe(p, 'dinner');
    await p.addScriptTag({ content: fs.readFileSync(process.env.AXE, 'utf8') });
    const v = await p.evaluate(async () => (await axe.run('[data-meal="dinner"]', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map(x => x.id + ': ' + x.nodes.length));
    assert.deepEqual(v, [], 'axe במתכון הפתוח'); ok('axe: 0 הפרות נגישות במתכון הפתוח');
  }
  assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); }

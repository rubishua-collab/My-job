// עריכת שם של מוצר אישי — בהדמיית iPhone 13, דרך הכפתורים.  הרצה: node test/e2e-rename.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8909, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-rename-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-rename-'));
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
const openList = async p => { await p.goto(BASE + '/#/more'); await p.getByText('מוצרים אישיים').first().waitFor(); await click(p.locator('[data-sec="custom"] > :first-child')); await p.locator('.sheet-wrap h2', { hasText: 'מוצרים אישיים' }).waitFor(); };

try {
  const tok = await user('rename@test.local', { ...ROBI, meals: 3 }, 118);
  // המוצר מהתמונה: פרו שייק, 350 ג׳ = 196 קק״ל, 40.3 ג׳ חלבון
  const c = await api('PUT', '/api/custom', { name: 'פרו שייק', k: 56, p: 11.5, c: 1.5, f: 0.5 }, tok);
  await api('POST', '/api/entries', { entries: [{ date: T, meal: 'breakfast', foodId: 'c:' + c.id, grams: 350, status: 'planned', source: 'manual' }] }, tok);
  const p = await page(tok);

  // 1. בזמן ההוספה: שדה "שם המוצר" ניתן לעריכה לפני "שמור מוצר"
  await openList(p); await click(sheet(p).locator('[data-new]')); await p.locator('.sheet-wrap h2', { hasText: 'מוצר אישי לפי תווית' }).waitFor();
  await p.locator('#cn').fill('יוגורט חלבון'); await p.locator('#cn').fill('יוגורט חלבון 0%');
  for (const [id, v] of [['ck', '60'], ['cp', '10'], ['cc', '4'], ['cf', '0']]) await p.locator('#' + id).fill(v);
  await click(sheet(p).locator('[data-ok]')); await noSheets(p);
  assert.ok((await st(p)).custom.some(x => x.name === 'יוגורט חלבון 0%'), 'השם שנערך לפני השמירה נשמר');
  ok('"מוצר אישי לפי תווית": שם המוצר נערך בשדה לפני "שמור מוצר" ונשמר כפי שנערך');

  // 2. עריכת שם ברשימה
  await openList(p);
  const pen = sheet(p).locator(`[data-cren="${c.id}"]`);
  assert.match(await pen.innerText(), /ערוך שם/);
  await click(pen); await p.locator(`#cname-${c.id}`).waitFor();
  assert.equal(await p.locator(`#cname-${c.id}`).inputValue(), 'פרו שייק');
  await shot(p, 'r01-edit-row');
  // ביטול לא משנה
  await click(sheet(p).locator('[data-ccancel]'));
  assert.equal((await st(p)).custom.find(x => x.id === c.id).name, 'פרו שייק');
  // שם ריק / רק רווחים — לא נשמר
  await click(pen); await p.locator(`#cname-${c.id}`).fill('   ');
  await click(sheet(p).locator(`[data-csave="${c.id}"]`));
  assert.match(await sheet(p).locator(`[data-cerr="${c.id}"]`).innerText(), /לפחות תו אחד/);
  assert.equal((await st(p)).custom.find(x => x.id === c.id).name, 'פרו שייק');
  // שם חדש
  await p.locator(`#cname-${c.id}`).fill('פרו שייק וניל');
  await click(sheet(p).locator(`[data-csave="${c.id}"]`)); await sheet(p).locator(`[data-cren="${c.id}"]`).waitFor();
  assert.match(await sheet(p).innerText(), /פרו שייק וניל/);
  await shot(p, 'r02-saved');
  ok('ברשימה: ✏️ ערוך שם → עריכה בשורה עם שמור וביטול; ביטול ושם ריק לא משנים; "פרו שייק וניל" נשמר');

  // 3. פתיחה מחדש: פעם אחת, חיפוש, ובארוחה
  const p2 = await page(tok); await p2.goto(BASE + '/#/today'); await p2.locator('#remain').waitFor();
  const s2 = await st(p2); const same = s2.custom.filter(x => x.name.startsWith('פרו שייק'));
  assert.equal(same.length, 1, 'המוצר מופיע פעם אחת'); assert.equal(same[0].id, c.id, 'אותו מזהה');
  assert.deepEqual([same[0].k, same[0].p, same[0].c, same[0].f], [56, 11.5, 1.5, 0.5], 'ערכים לא השתנו');
  await openList(p2);
  assert.equal(await sheet(p2).locator('[data-crow]').filter({ hasText: 'פרו שייק' }).count(), 1);
  await sheet(p2).locator('.sh button').first().click(); await noSheets(p2);
  await p2.goto(BASE + '/#/today'); await p2.locator('#remain').waitFor();
  const bf = await p2.locator('[data-meal="breakfast"]').innerText();
  assert.match(bf, /פרו שייק וניל/); assert.match(bf, /350 ג׳/); assert.match(bf, /196/);
  const e = s2.entries.find(x => x.foodId === 'c:' + c.id);
  assert.equal(e.grams, 350); assert.equal(e.snapshot.n, 'פרו שייק וניל'); assert.equal(e.status, 'planned');
  await click(p2.locator('[data-act="self"]')); await p2.locator('#fpq').fill('וניל'); await p2.waitForTimeout(400);
  assert.ok(await p2.locator(`[data-food="c:${c.id}"]`).count() >= 1, 'נמצא בחיפוש לפי השם החדש');
  await p2.locator('#fpq').fill('פרו שייק'); await p2.waitForTimeout(400);
  assert.equal(await p2.locator(`[data-food="c:${c.id}"]`).count(), 1, 'מופיע פעם אחת בחיפוש');
  await shot(p2, 'r03-search');
  await sheet(p2).locator('.sh button').first().click(); await noSheets(p2);
  ok('אחרי פתיחה מחדש: מופיע פעם אחת, נמצא בחיפוש "וניל", ובארוחת הבוקר "פרו שייק וניל" · 350 ג׳ · 196 קק״ל (ערכים וכמות לא השתנו)');

  // 4. רק המשתמש המחובר
  const tok2 = await user('other@test.local', { ...ROBI, meals: 3 }, 80);
  const r = await fetch(BASE + `/api/custom/${c.id}/name`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok2 }, body: JSON.stringify({ name: 'נפרץ' }) });
  assert.equal(r.status, 404);
  assert.equal((await st(p2)).custom.find(x => x.id === c.id).name, 'פרו שייק וניל');
  ok('משתמש אחר לא יכול לשנות את השם (404), והשם נשאר');

  assert.deepEqual(errs, []); ok('אין שגיאות JavaScript');
  console.log(`\nכל ${step} הבדיקות עברו. צילומי מסך: ${SHOTS}`);
} catch (e) { console.error('✗', e.message, errs); process.exitCode = 1; }
finally { await b.close(); srv.kill(); }

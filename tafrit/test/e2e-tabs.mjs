// חלון "הצעות לארוחה": לשוניות "🔄 הצע מנה אחרת" / "👨‍🍳 מתכוני שף" בכל סוגי הארוחות, בהדמיית iPhone 13 (שרת Claude מדומה). הרצה: node test/e2e-tabs.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
import { startMock } from './mock-claude.mjs';
const MOCK = 8916; const mock = await startMock(MOCK);
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8915, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-tabs-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-tabs-'));
const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: path.join(HERE, '..'), env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), MAIL_DEV: '1', NODE_ENV: 'test', DATA_ENCRYPTION_KEY: 'e'.repeat(64), ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: `http://localhost:${MOCK}` }, stdio: ['ignore', 'pipe', 'inherit'] });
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
const sheet = p => p.locator('.sheet-wrap').last();
const dish = async p => (await sheet(p).locator('#sgpanel .dish').first().textContent()).trim();
const tabState = p => sheet(p).locator('[data-tab]').evaluateAll(bs => bs.map(b => ({ t: b.dataset.tab, sel: b.getAttribute('aria-selected'), on: b.classList.contains('on'), y: Math.round(b.getBoundingClientRect().top), w: Math.round(b.getBoundingClientRect().width), bg: getComputedStyle(b).backgroundColor })));
const entries = async (p, slot) => (await st(p)).entries.filter(e => e.date === T && e.meal === slot);

try {
  const tok = await user('tabs@test.local', { ...ROBI, meals: 4 }, 118);
  await api('POST', '/api/account/ai-consent', { consent: true }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await p.locator('[data-meal]').first().waitFor();
  const ids = await p.locator('[data-meal]').evaluateAll(xs => xs.map(x => x.dataset.meal));
  const snack = ids.find(x => x.startsWith('snack'));
  let n = 0;
  for (const slot of ['breakfast', 'lunch', 'dinner', snack]) {
    await click(p.locator(`[data-meal="${slot}"] [data-mact="suggest"]`));
    await sheet(p).locator('#sgpanel .dish').waitFor();
    // ברירת מחדל: "הצע מנה אחרת", שתי הלשוניות זו לצד זו, הפעילה מודגשת
    let ts = await tabState(p);
    assert.deepEqual(ts.map(t => t.t), ['reg', 'chef']);
    assert.equal(ts[0].sel, 'true'); assert.equal(ts[1].sel, 'false'); assert.ok(ts[0].on && !ts[1].on);
    assert.equal(ts[0].y, ts[1].y, 'באותה שורה'); assert.ok(ts[0].bg !== ts[1].bg, 'הלשונית הפעילה מודגשת');
    // "הוסף לתכנון" בשורה נפרדת מתחת ללשוניות
    const addY = await sheet(p).locator('[data-addopt]').evaluate(b => b.getBoundingClientRect().top);
    assert.ok(addY > ts[0].y + 30, 'הוסף לתכנון בשורה נפרדת מתחת');
    const reg1 = await dish(p);
    // לחיצה נוספת על "הצע מנה אחרת" = מנה אחרת מהמאגר הרגיל
    await click(sheet(p).locator('[data-tab="reg"]'));
    const reg2 = await dish(p); assert.notEqual(reg2, reg1, 'מנה אחרת מהמאגר');
    assert.equal(await sheet(p).locator('#sgpanel .chefbadge').count(), 0, 'במאגר הרגיל אין מתכון שף');
    if (slot === 'lunch') { await sheet(p).locator('[data-addopt]').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(SHOTS, 'v-regular.png') }); }
    // מעבר ל"מתכוני שף": חיפוש ברשת, רק מתכון שף לארוחה הזו
    await click(sheet(p).locator('[data-tab="chef"]'));
    await sheet(p).locator('#sgpanel .chefbadge').waitFor({ timeout: 40000 });
    ts = await tabState(p); assert.equal(ts[1].sel, 'true'); assert.ok(ts[1].on && !ts[0].on);
    const chef1 = await dish(p);
    const panel = sheet(p).locator('#sgpanel .sugg').first();
    assert.ok(await panel.locator('.sitems li').count() >= 2, 'כמויות למנה שלי');
    assert.match(await panel.locator('.tot').textContent(), /קק״ל.*חלבון.*פחמימה.*שומן/, 'ערכים תזונתיים');
    assert.match(await panel.locator('.chefhd').textContent(), /דק׳ בסך הכול/, 'זמן הכנה');
    assert.match(await panel.locator('.chefsrc').textContent(), /מקור:/, 'מקור');
    const web = await panel.locator('.chefsrc a').count();
    await click(panel.locator('details.recipe > summary'));
    assert.ok(await panel.locator('.rsteps > li').count() >= 2, 'שלבי הכנה');
    if (slot === 'lunch') { await sheet(p).locator('[data-addopt]').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(SHOTS, 'v-chef.png') }); await panel.locator('.chefhd').scrollIntoViewIfNeeded(); await p.screenshot({ path: path.join(SHOTS, 'v-chef-top.png') }); }
    // "הצע מתכון שף נוסף"
    await click(sheet(p).locator('[data-chefmore]'));
    await p.waitForFunction(c => { const d = document.querySelector('.sheet-wrap:last-child #sgpanel .dish'); return d && d.textContent.trim() !== c && !document.querySelector('.sheet-wrap:last-child [data-chefmore][disabled]'); }, chef1, { timeout: 40000 }).catch(() => {});
    const chef2 = await dish(p);
    // חזרה לרגיל — אותה הצעה אחרונה; חזרה לשף — אותו מתכון אחרון; היומן לא השתנה
    await click(sheet(p).locator('[data-tab="reg"]')); assert.equal(await dish(p), reg2, 'חזרה להצעה הרגילה האחרונה');
    await click(sheet(p).locator('[data-tab="chef"]')); assert.equal(await dish(p), chef2, 'חזרה למתכון השף האחרון');
    assert.equal((await entries(p, slot)).length, 0, 'מעבר בין לשוניות לא רושם ביומן');
    // בחירה: בארוחות זוגיות — מתכון השף, באחרות — ההצעה הרגילה
    const pickChef = n % 2 === 0;
    if (!pickChef) await click(sheet(p).locator('[data-tab="reg"]'));
    const picked = await dish(p);
    await click(sheet(p).locator('[data-addopt]')); await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
    const es = await entries(p, slot);
    assert.ok(es.length >= 2, 'נוסף לארוחה שממנה נפתח החלון');
    assert.equal(es.some(e => e.recipe?.startsWith('chef:')), pickChef, pickChef ? 'נוסף מתכון השף' : 'נוספה ההצעה הרגילה');
    ok(`${slot}: רגיל "${reg1}" → "${reg2}"; שף (${web ? 'מהרשת' : 'מהמאגר'}) "${chef1}"${chef2 !== chef1 ? ` → "${chef2}"` : ''}; חזרה לשתיהן; נוסף: ${pickChef ? 'שף' : 'רגיל'} "${picked}"`);
    n++;
  }
  const ov = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  assert.ok(ov, 'בלי גלילה הצידה'); assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); mock.close(); }

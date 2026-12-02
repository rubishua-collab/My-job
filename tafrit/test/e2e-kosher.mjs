// כשרות בלשונית "👨‍🍳 מתכוני שף": עוף בחמאה → גרסה כשרה עם ערכים מחושבים מחדש; דג מסוג לא ידוע → ממתין לבירור;
// תפריט שף ליום שלם אחרי ארוחת בוקר שנאכלה → משלים רק את היתרה, פעם אחת. iPhone 13, Claude מדומה. הרצה: node test/e2e-kosher.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
import { startMock } from './mock-claude.mjs';
const MOCK = 8920; const mock = await startMock(MOCK);
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8919, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-kosher-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-kosher-'));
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
const ents = async (p, slot) => (await st(p)).entries.filter(e => e.date === T && (!slot || e.meal === slot));
const openChef = async (p, slot) => {
  await click(p.locator(`[data-meal="${slot}"] [data-mact="suggest"]`));
  await sheet(p).locator('#sgpanel').waitFor();
  await click(sheet(p).locator('[data-tab="chef"]'));
  await sheet(p).locator('.kfilter').waitFor();
};
const discover = async (p, text) => {
  await sheet(p).locator('#wq').fill(text); await click(sheet(p).locator('[data-discover]'));
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap:last-child [data-discover][disabled]'), null, { timeout: 40000 });
};

try {
  const tok = await user('kosher@test.local', { ...ROBI, meals: 4 }, 118);
  await api('POST', '/api/account/ai-consent', { consent: true }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await p.locator('[data-meal="lunch"]').waitFor();

  // 0. כל מנה ברשימה מסווגת: בשרי / חלבי / פרווה, ודג בנפרד; סינון עובד
  await openChef(p, 'lunch');
  const tags = await sheet(p).locator('.chefpick .cp-kosher').allTextContents();
  assert.ok(tags.length >= 5 && tags.every(t => /בשרי|חלבי|פרווה/.test(t)), 'סיווג לכל מנה: ' + tags.join(' | '));
  assert.ok(tags.some(t => /🐟 דג/.test(t)), 'דג מסומן בנפרד');
  await click(sheet(p).locator('[data-kf="fish"]'));
  const fishTags = await sheet(p).locator('.chefpick .cp-kosher').allTextContents();
  assert.ok(fishTags.length && fishTags.every(t => /🐟 דג/.test(t)), 'סינון דגים');
  await click(sheet(p).locator('[data-kf="meat"]'));
  const meatTags = await sheet(p).locator('.chefpick .cp-kosher').allTextContents();
  assert.ok(meatTags.length && meatTags.every(t => /^🥩 בשרי$/.test(t.trim())), 'סינון בשרי');
  const shaking = sheet(p).locator('.chefitem', { hasText: 'שייקינג ביף' });
  if (await shaking.count()) { await click(shaking.locator('.cp-more > summary')); await click(shaking.locator('details.recipe > summary'));
    const txt = await shaking.locator('details.recipe').textContent(); assert.ok(!/רוטב דגים \d/.test(txt) && /רוטב סויה/.test(txt) && /רוטב פטריות אסייתי \(צמחי, בהכשר\)/.test(txt) && !/צדפ/.test(txt), 'בקר בלי רוטב דגים ובלי רוטב צדפות אמיתי'); }
  ok(`סיווג כשרות לכל מנה (${tags.length}), דג מסומן בנפרד, סינון "דגים" (${fishTags.length}) ו"בשרי" (${meatTags.length}); בקר עם רוטב דגים קיבל רוטב סויה`);

  // 1. מתכון עוף עם חמאה → גרסה כשרה: שמן זית במקום חמאה, פירה בלי חמאה, השלבים והערכים מחושבים מחדש
  await click(sheet(p).locator('[data-kf="all"]'));
  await discover(p, 'עוף בחמאה');
  const card = sheet(p).locator('.chefitem.fresh').first(); await card.waitFor();
  const label = await card.locator('.chefpick .cp-chef').textContent();
  assert.match(label, /גרסה כשרה בהשראת שף בדיקה/);
  assert.match(await card.locator('.chefpick .cp-kosher').textContent(), /בשרי/);
  await click(card.locator('.cp-more > summary')); await click(card.locator('details.recipe > summary'));
  const rec = await card.locator('details.recipe').evaluate(d => ({ ing: [...d.querySelectorAll('.ring:not(.batch) li')].map(x => x.textContent), steps: [...d.querySelectorAll('.rsteps > li')].map(x => x.textContent), batch: [...d.querySelectorAll('.ring.batch li')].map(x => x.textContent), kline: d.querySelector('.kline')?.textContent }));
  assert.ok(!rec.ing.some(x => /חמאה/.test(x)) && rec.ing.some(x => /שמן זית/.test(x)) && rec.ing.some(x => /פירה/.test(x) && /שמן זית/.test(x)), 'מצרכים: ' + rec.ing.join(' | '));
  assert.ok(!rec.steps.join(' ').includes('חמאה') && rec.steps.join(' ').includes('שמן זית'), 'שלבים עודכנו: ' + rec.steps.join(' | '));
  assert.ok(rec.ing.some(x => /אחרי בישול/.test(x)) && rec.steps.every(x => /⏱/.test(x) && /מוכן כש/.test(x)), 'גרמים, לפני/אחרי בישול, זמן וסימן מוכנות');
  assert.ok(rec.ing.some(x => /בשר\/עוף כשר בהשגחה/.test(x)), 'ציון הכשר נדרש');
  const vals = await p.evaluate(async () => {
    const d = await import('/js/data.js'); const { fitChef } = await import('/shared/chef.js'); const { budgetForSlot } = await import('/shared/planner.js');
    const raw = d.D.state.chefRecipes.find(r => /חמאת שום/.test(r.name)); const kos = d.chefLib().find(r => r.id === raw.id);
    const date = d.today(); const b = budgetForSlot({ profile: d.profile(date), target: d.targetOn(date), entries: d.entriesOn(date), foods: d.D.foods, slot: 'lunch' });
    return { raw: fitChef(raw, b, d.D.foods).totals, kos: fitChef(kos, b, d.D.foods).totals };
  });
  const shown = +(await card.locator('.cp-meta b.num').first().textContent()).replace(/\D/g, '');
  assert.equal(shown, vals.kos.kcal, 'הכרטיס מציג את ערכי הגרסה הכשרה');
  assert.ok(vals.raw.fat !== vals.kos.fat || vals.raw.kcal !== vals.kos.kcal, 'הערכים חושבו מחדש לפי ההחלפה');
  await card.screenshot({ path: path.join(SHOTS, '1-butter-chicken.png') });
  ok(`עוף בחמאה → "גרסה כשרה בהשראת…": שמן זית במקום חמאה, פירה בשמן זית; ערכים ${vals.raw.kcal}→${vals.kos.kcal} קק״ל, שומן ${vals.raw.fat}→${vals.kos.fat} ג׳`);

  // 2. מתכון עם דג מסוג לא ידוע → ממתין לבירור (לא מוצג ככשר), ואחרי בחירת הדג — נכנס לרשימה
  await discover(p, 'דג לבן');
  await sheet(p).locator('.pend', { hasText: 'דג אפוי בעשבי תיבול' }).waitFor();
  assert.equal(await sheet(p).locator('.chefpick', { hasText: 'דג אפוי בעשבי תיבול' }).count(), 0, 'לא מוצג ככשר עד הבירור');
  assert.match(await sheet(p).locator('.pend').first().textContent(), /איזה דג\?/);
  await sheet(p).locator('.pend [data-pendsel]').first().selectOption('m1206');
  await click(sheet(p).locator('.pend [data-pendok]').first());
  await sheet(p).locator('.chefpick', { hasText: 'דג אפוי בעשבי תיבול' }).waitFor();
  assert.match(await sheet(p).locator('.chefitem', { hasText: 'דג אפוי בעשבי תיבול' }).locator('.chefpick .cp-kosher').textContent(), /פרווה · 🐟 דג/);
  ok('דג מסוג לא ידוע: "ממתין לבירור — איזה דג?"; אחרי בחירת בקלה — מסווג פרווה · דג ונכנס לרשימה');

  // 3. תפריט שף ליום שלם אחרי ארוחת בוקר שנאכלה: רק יתרת היום, עוף/דג/בקר, הוספה פעם אחת
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  await api('POST', '/api/entries', { entries: [{ date: T, meal: 'breakfast', foodId: 'm494', grams: 250, comp: 'cottage', status: 'eaten', source: 'manual' }, { date: T, meal: 'breakfast', foodId: 'm1995', grams: 64, comp: 'bread', status: 'eaten', source: 'manual' }] }, tok);
  await p.reload(); await p.locator('[data-meal="lunch"]').waitFor();
  const remain0 = await p.evaluate(async () => { const t = await import('/js/screens/today.js'); const d = await import('/js/data.js'); return t.budgetOn(d.today()).remain; });
  await openChef(p, 'lunch'); await click(sheet(p).locator('[data-cmode="day"]'));
  await sheet(p).locator('.dayslot').first().waitFor();
  const slotsPlanned = await sheet(p).locator('.dayslot').allTextContents();
  assert.ok(!slotsPlanned.some(x => /בוקר/.test(x)) && slotsPlanned.some(x => /צהריים/.test(x)) && slotsPlanned.some(x => /ערב/.test(x)), 'משלים רק את הפנויות: ' + slotsPlanned.join(','));
  assert.match(await sheet(p).locator('#sgpanel .note').first().textContent(), /ארוחת בוקר/);
  const names = await sheet(p).locator('.chefitem .cp-name').allTextContents();
  assert.ok(names.some(n => /עוף|פרגית|דג|סלמון|בקלה|בקר|סטייק|פורל|טונה|טאקוס|שווארמה/.test(n)), 'עוף/דג/בקר: ' + names.join(' | '));
  await sheet(p).locator('#sgpanel').screenshot({ path: path.join(SHOTS, '2-day-menu.png') }).catch(() => {});
  const add = sheet(p).locator('[data-dayadd]');
  await add.evaluate(b => { b.click(); b.click(); });
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap'), null, { timeout: 20000 });
  await p.waitForTimeout(500);
  const es = await ents(p);
  const perSlot = Object.groupBy(es, e => e.meal);
  assert.equal(perSlot.breakfast.length, 2, 'הבוקר לא השתנה'); assert.ok(perSlot.breakfast.every(e => e.status === 'eaten'));
  for (const sl of ['lunch', 'dinner']) assert.ok(perSlot[sl]?.length && perSlot[sl].every(e => e.status === 'planned'), sl);
  const onceKeys = new Set(es.filter(e => e.once).map(e => e.meal)); assert.equal(onceKeys.size, slotsPlanned.length, 'כל ארוחה נוספה פעם אחת');
  const remain1 = await p.evaluate(async () => { const t = await import('/js/screens/today.js'); const d = await import('/js/data.js'); return t.budgetOn(d.today()); });
  assert.ok(Math.abs(remain1.free.kcal) <= remain0.kcal * 0.15, `התפריט ממלא את יתרת היום: נשאר פנוי ${remain1.free.kcal} מתוך ${remain0.kcal}`);
  ok(`תפריט שף ליום שלם אחרי בוקר שנאכל: ${slotsPlanned.join(', ')} — ${names.join(' · ')}; נוסף פעם אחת, פנוי ${Math.round(remain1.free.kcal)} מתוך ${remain0.kcal} קק״ל`);

  const ov = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  assert.ok(ov, 'בלי גלילה הצידה'); assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); mock.close(); }

// מסך "היום" — יומן אחד וחישוב אחד ל"אבחר בעצמי", "הצע לי את הארוחה הבאה" ו"בנה לי יום שלם". בהדמיית iPhone 13, דרך הכפתורים.
// תרחיש הקבלה: יעד 2,200 קק״ל / 150 ג׳ חלבון (240 פחמימה / 70 שומן), 4 ארוחות.  הרצה: node test/e2e-daybook.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8908, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-daybook-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-daybook-'));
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
/** הסיכום בראש המסך: { rem, res, free } לכל ערך (מספרים מתוך data-v) */
const summary = p => p.evaluate(() => {
  const g = (sel) => Object.fromEntries([...document.querySelectorAll(sel)].map(x => [x.dataset.rem || x.dataset.res || x.dataset.free, +x.dataset.v]));
  return { rem: g('[data-rem]'), res: g('[data-res]'), free: g('[data-free]') };
});
const eq = (got, want, what) => { for (const [k, v] of Object.entries(want)) assert.ok(Math.abs(got[k] - v) <= 1, `${what} ${k}: ${got[k]} ≠ ${v}`); };
/** "אבחר בעצמי" (או "הוסף"/"החלף" בכרטיס) → מוצר אישי → 100 ג׳ → פעולה */
async function pickCustom(p, id, meal, action) {
  if (meal) await p.locator('#fpmeal').selectOption(meal);
  await click(p.locator('#fptabs [data-t="mine"]'));
  await click(p.locator(`[data-food="c:${id}"]`));
  await p.locator('#fq').fill('100');
  const after = await p.locator('[data-fafter]').innerText().catch(() => '');
  await click(sheet(p).locator(`[data-add="${action}"]`)); await noSheets(p);
  await p.waitForTimeout(300);
  return after;
}

try {
  const tok = await user('daybook@test.local', { ...ROBI, meals: 4 }, 118);
  await api('POST', '/api/targets', { kcal: 2200, protein: 150, carbs: 240, fat: 70, effectiveFrom: T, reason: 'בדיקת קבלה' }, tok);
  const mk = async (name, k, pr, c, f) => (await api('PUT', '/api/custom', { name, k, p: pr, c, f }, tok)).id;
  const BF = await mk('ארוחת בוקר לבדיקה', 500, 35, 50, 17), SN = await mk('ביניים לבדיקה', 250, 20, 25, 8), LU = await mk('צהריים שבחרתי לבדיקה', 700, 45, 70, 20);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await p.locator('#remain').waitFor();
  assert.deepEqual(await p.locator('[data-meal]').evaluateAll(xs => xs.map(x => x.dataset.meal)), ['breakfast', 'lunch', 'snack', 'dinner']);
  let s = await summary(p); eq(s.rem, { kcal: 2200, protein: 150, carbs: 240, fat: 70 }, 'התחלה');

  // 1. בוקר — בחירה עצמית, "אכלתי"
  await click(p.locator('[data-act="self"]')); await p.locator('#fpmeal').waitFor();
  const preview = await pickCustom(p, BF, 'breakfast', 'eaten');
  assert.match(preview, /יישארו לך היום: 1,?700 קק״ל · 115 ג׳ חלבון/);
  s = await summary(p); eq(s.rem, { kcal: 1700, protein: 115, carbs: 190, fat: 53 }, 'אחרי בוקר');
  await shot(p, 'd01-breakfast');
  ok(`בוקר (בחירה עצמית, אכלתי): נשארו ${s.rem.kcal} קק״ל · ${s.rem.protein} חלבון · ${s.rem.carbs} פחמימה · ${s.rem.fat} שומן; בכרטיס המזון הופיע מראש "${preview.split('\n')[0]}"`);

  // 2. ביניים — "שמור להמשך היום"
  await click(p.locator('[data-act="self"]')); await p.locator('#fpmeal').waitFor();
  await pickCustom(p, SN, 'snack', 'planned');
  s = await summary(p);
  eq(s.rem, { kcal: 1700, protein: 115, carbs: 190, fat: 53 }, 'נשאר אחרי שמירה'); eq(s.res, { kcal: 250, protein: 20, carbs: 25, fat: 8 }, 'משוריין'); eq(s.free, { kcal: 1450, protein: 95, carbs: 165, fat: 45 }, 'פנוי');
  assert.match(await p.locator('[data-meal="snack"]').innerText(), /שמור להמשך/);
  await shot(p, 'd02-reserved');
  ok(`ביניים נשמר להמשך: נשאר לאכול ${s.rem.kcal}/${s.rem.protein}, משוריין ${s.res.kcal}/${s.res.protein}, פנוי להצעות ${s.free.kcal}/${s.free.protein} (פחמימה ${s.free.carbs}, שומן ${s.free.fat})`);

  // 3. בנה לי יום שלם — רק צהריים וערב
  const before = (await st(p)).entries.filter(e => e.date === T).map(e => `${e.id}|${e.meal}|${e.status}|${e.grams}`).sort();
  await click(p.locator('[data-act="day"]')); await p.locator('.sheet-wrap h2', { hasText: 'יום שלם' }).waitFor();
  const built = await sheet(p).locator('h3').allInnerTexts();
  assert.deepEqual(built, ['ארוחת צהריים', 'ארוחת ערב'], built.join(','));
  assert.match(await sheet(p).innerText(), /נשארות כמו שהן \(נאכלו, נשמרו להמשך או ננעלו\): ארוחת בוקר, ארוחת ביניים/);
  await click(sheet(p).locator('[data-all]')); await noSheets(p);
  let es = (await st(p)).entries.filter(e => e.date === T);
  for (const x of before) assert.ok(es.some(e => `${e.id}|${e.meal}|${e.status}|${e.grams}` === x), 'בוקר וביניים לא השתנו: ' + x);
  const sug = es.filter(e => e.source === 'suggestion');
  assert.deepEqual([...new Set(sug.map(e => e.meal))].sort(), ['dinner', 'lunch']);
  s = await summary(p); eq(s.free, { kcal: 1450, protein: 95 }, 'פנוי אחרי בנייה (הצעות לא משוריינות)');
  // בנייה חוזרת — מעדכנת באותן משבצות, בלי כפילויות
  await click(p.locator('[data-act="day"]')); await p.locator('.sheet-wrap h2', { hasText: 'יום שלם' }).waitFor();
  await click(sheet(p).locator('[data-all]')); await noSheets(p);
  es = (await st(p)).entries.filter(e => e.date === T);
  const count = m => es.filter(e => e.meal === m).length;
  for (const m of ['lunch', 'dinner']) {
    const xs = es.filter(e => e.meal === m);
    assert.equal(new Set(xs.map(e => e.recipe)).size, 1, `${m}: מתכון אחד בלבד אחרי בנייה חוזרת`);
    assert.equal(new Set(xs.map(e => e.foodId)).size, xs.length, `${m}: בלי פריטים כפולים`);
  }
  assert.equal(count('breakfast'), 1); assert.equal(count('snack'), 1);
  await shot(p, 'd03-built');
  ok(`בנה לי יום שלם: הוצעו רק צהריים וערב (${sug.length} פריטים); בוקר וביניים נשארו; בנייה חוזרת לא יצרה כפילויות`);

  // 4. צהריים: "החלף בארוחה שבחרתי" (700/45), ואז "אכלתי" על הביניים ששמרתי
  await click(p.locator('[data-meal="lunch"] [data-mact="replace"]')); await p.locator('#fpmeal').waitFor();
  await pickCustom(p, LU, null, 'eaten');
  es = (await st(p)).entries.filter(e => e.date === T);
  assert.ok(!es.some(e => e.meal === 'lunch' && e.source === 'suggestion'), 'ההצעה לצהריים הוחלפה');
  await click(p.locator('[data-meal="snack"] [data-mact="eaten"]')); await sheet(p).locator('[data-ok]').waitFor();
  await click(sheet(p).locator('[data-ok]')); await noSheets(p); await p.waitForTimeout(500);
  s = await summary(p); eq(s.rem, { kcal: 750, protein: 50, carbs: 95, fat: 25 }, 'אחרי צהריים וביניים');
  es = (await st(p)).entries.filter(e => e.date === T);
  assert.equal(es.filter(e => e.meal === 'snack').length, 1, 'הביניים נספר פעם אחת');
  const dinnerK = es.filter(e => e.meal === 'dinner').reduce((a, e) => a + e.snapshot.k * e.grams / 100, 0);
  await shot(p, 'd04-lunch-snack');
  ok(`צהריים 700/45 (החלף בארוחה שבחרתי) + אכלתי ביניים: נשארו לערב ${s.rem.kcal} קק״ל · ${s.rem.protein} חלבון · ${s.rem.carbs} פחמימה · ${s.rem.fat} שומן; הצעת הערב הפתוחה עודכנה ל-${Math.round(dinnerK)} קק״ל`);

  // 5. חצי מנה ביניים
  await click(p.locator('[data-meal="snack"] [data-mact="edit"]')); await sheet(p).locator('[data-g]').waitFor();
  await sheet(p).locator('[data-g]').fill('50'); await click(sheet(p).locator('[data-ok]')); await noSheets(p); await p.waitForTimeout(500);
  s = await summary(p); eq(s.rem, { kcal: 875, protein: 60, carbs: 108, fat: 29 }, 'אחרי חצי מנה');
  ok(`ביניים לחצי מנה: נשארו ${s.rem.kcal} קק״ל · ${s.rem.protein} חלבון · ${s.rem.carbs} פחמימה · ${s.rem.fat} שומן`);

  // 6. הצע לי את הארוחה הבאה — ערב, לפי היתרה החדשה; תצוגה מקדימה והצע חלופה לא רושמות
  const nBefore = (await st(p)).entries.length;
  await click(p.locator('[data-act="next"]')); await p.locator('.sheet-wrap h2', { hasText: 'הצעות לארוחת ערב' }).waitFor();
  assert.equal(+(await sheet(p).locator('[data-bk]').innerText()).replace(/\D/g, ''), 875);
  assert.equal(+(await sheet(p).locator('[data-bp]').innerText()).replace(/\D/g, ''), 60);
  const card = sheet(p).locator('.sugg').first(); const ck = num(await card.locator('.tot').innerText());
  const afterTxt = await card.locator('[data-after]').innerText();
  assert.match(afterTxt, /^אם תאכל את הארוחה הזאת, יישארו לך היום:/);
  assert.ok(Math.abs(ck - 875) <= 875 * 0.15, `ארוחת ערב ${ck} קק״ל מול 875`);
  await click(sheet(p).locator('[data-tab="reg"]')); // "🔄 הצע מנה אחרת" — לשונית המאגר הרגיל
  await click(sheet(p).locator('[data-tab="chef"]')); await click(sheet(p).locator('[data-tab="reg"]')); // מעבר בין הלשוניות — לעיון בלבד
  assert.equal((await st(p)).entries.length, nBefore, 'תצוגה מקדימה והצע חלופה לא רושמות');
  await shot(p, 'd05-next-dinner');
  ok(`"הצע לי את הארוחה הבאה" → ארוחת ערב, תקציב 875 קק״ל / 60 ג׳ חלבון; הצעה ${ck} קק״ל; "${afterTxt}"; לא נרשם כלום`);
  await sheet(p).locator('.sh button').first().click(); await noSheets(p);

  // 7. ביטול "אכלתי" ומחיקה — היתרה מתעדכנת; ואחרי סגירה ופתיחה מחדש — אותם נתונים
  await click(p.locator('[data-meal="snack"] [data-mact="planned"]')); await p.waitForTimeout(600);
  s = await summary(p); eq(s.rem, { kcal: 1000, protein: 70 }, 'אחרי ביטול אכלתי'); eq(s.res, { kcal: 250, protein: 20 }, 'הביניים חזר להיות משוריין בכמות שתוכננה');
  const p2 = await page(tok); await p2.goto(BASE + '/#/today'); await p2.locator('#remain').waitFor();
  const s2 = await summary(p2); eq(s2.rem, s.rem, 'אחרי פתיחה מחדש'); eq(s2.res, s.res, 'משוריין אחרי פתיחה מחדש');
  ok(`ביטול "אכלתי" בביניים (חוזר לכמות שתוכננה): נשארו ${s.rem.kcal}/${s.rem.protein}, משוריין ${s.res.kcal}/${s.res.protein}; אחרי פתיחה מחדש — אותם מספרים`);

  // 8. חריגה מיעד — מוצגת, ושאר הערכים ממשיכים
  await api('POST', '/api/entries', { entries: [{ date: T, meal: 'dinner', foodId: 'c:' + LU, grams: 200, status: 'eaten', source: 'manual' }] }, tok);
  await p2.reload(); await p2.locator('#remain').waitFor();
  const overTxt = await p2.locator('[data-rem="kcal"]').innerText();
  assert.match(overTxt, /חריגה/); assert.match(await p2.locator('#remain').innerText(), /פחמימות/);
  await shot(p2, 'd06-over');
  ok(`חריגה מוצגת: "${overTxt.trim()}", ושאר הערכים ממשיכים להופיע`);

  assert.deepEqual(errs, []); ok('אין שגיאות JavaScript');
  console.log(`\nכל ${step} הבדיקות עברו. צילומי מסך: ${SHOTS}`);
} catch (e) { console.error('✗', e.message, errs); process.exitCode = 1; }
finally { await b.close(); srv.kill(); }
function num(t) { return +String(t).match(/([\d,]+)/)[1].replace(',', ''); }

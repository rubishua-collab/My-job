// ספריית "👨‍🍳 מתכוני שף": מוכנה בפתיחה, הקשה אחת משבצת, "גלה עוד" עם שדה ריק, שמירה בין כניסות. iPhone 13, Claude מדומה. הרצה: node test/e2e-library.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
import { startMock } from './mock-claude.mjs';
const MOCK = 8918; const mock = await startMock(MOCK);
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8917, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-library-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-library-'));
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
const mockLog = async () => (await fetch(`http://localhost:${MOCK}/log`)).json();
const lunchEs = async p => (await st(p)).entries.filter(e => e.date === T && e.meal === 'lunch');
const openChef = async p => {
  await click(p.locator('[data-meal="lunch"] [data-mact="suggest"]'));
  await sheet(p).locator('#sgpanel').waitFor();
  await click(sheet(p).locator('[data-tab="chef"]'));
  await sheet(p).locator('.cheflist').waitFor();
};

try {
  const tok = await user('library@test.local', { ...ROBI, kosher: false, meals: 4 }, 118);
  await api('POST', '/api/account/ai-consent', { consent: true }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/today'); await p.locator('[data-meal="lunch"]').waitFor();

  // 1. הלשונית מוכנה מיד, בלי חיפוש ברשת: שם, שף, זמן, קלוריות וחלבון למנה שלי
  await openChef(p);
  const cards = await sheet(p).locator('.chefpick').evaluateAll(bs => bs.map(b => ({ name: b.querySelector('.cp-name').textContent.trim(), chef: b.querySelector('.cp-chef').textContent, meta: b.querySelector('.cp-meta').textContent })));
  assert.ok(cards.length >= 5, 'מתכונים מוכנים: ' + cards.length);
  assert.ok(cards.every(c => /👨‍🍳 \S/.test(c.chef) && /דק׳/.test(c.meta) && /קק״ל/.test(c.meta) && /חלבון/.test(c.meta)), 'שם שף, זמן וערכים בכל כרטיס');
  assert.ok(cards.some(c => /טאקוס/.test(c.name) && /ריק ביילס/.test(c.chef)), 'הטאקוס של ריק ביילס ברשימה');
  assert.equal((await mockLog()).length, 0, 'בלי פנייה לרשת בפתיחה');
  assert.equal((await lunchEs(p)).length, 0, 'פתיחה לא רושמת כלום');
  await sheet(p).locator('.cheflist').screenshot({ path: path.join(SHOTS, '1-list.png') }).catch(() => {});
  if (process.env.AXE) {
    await p.addScriptTag({ content: fs.readFileSync(process.env.AXE, 'utf8') });
    const v = await p.evaluate(async () => (await axe.run('.sheet-wrap', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } })).violations.map(x => x.id + ': ' + x.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' ; ')));
    assert.deepEqual(v, [], 'axe ברשימת מתכוני השף');
  }
  ok(`לשונית "מתכוני שף" מצהריים: ${cards.length} מתכונים מוכנים מיד — ${cards.slice(0, 4).map(c => c.name).join(' · ')}…`);

  // 2. "גלה עוד" כשהשדה ריק → מתכון שלא בספרייה, בראש הרשימה כ"חדש"
  assert.equal(await sheet(p).locator('#wq').inputValue(), '');
  await click(sheet(p).locator('[data-discover]'));
  await p.waitForFunction(() => document.querySelector('.sheet-wrap:last-child .chefitem.fresh'), null, { timeout: 40000 });
  const fresh = (await sheet(p).locator('.chefitem.fresh .cp-name').first().textContent()).trim();
  assert.match(fresh, /בקר מונגולי/); assert.ok(!cards.some(c => c.name === fresh.replace(/^חדש\s*/, '')), 'לא אחד ממתכוני הפתיחה');
  const log = await mockLog(); const first = log[0].lastUser.content;
  const askTxt = typeof first === 'string' ? first : first.map(x => x.text || '').join(' ');
  assert.match(askTxt, /גלה לי מתכון שף חדש/); assert.match(askTxt, /slot=lunch/); assert.match(askTxt, /טאקוס סטייק/, 'רשימת המתכונים הקיימים נשלחה כדי לא לחזור עליהם');
  ok(`"גלה עוד" עם שדה ריק: המלווה ניסח חיפוש לבד (צהריים, בלי לחזור על הקיימים) ומצא "${fresh.replace(/^חדש\s*/, '')}"`);

  // 3. הקשה אחת על המתכון שהתגלה → ארוחת הצהריים
  await click(sheet(p).locator('.chefitem.fresh .chefpick'));
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  let es = await lunchEs(p);
  assert.ok(es.length === 5 && es.every(e => e.status === 'planned' && e.recipe?.startsWith('chef:ch')), 'שובץ כמתוכנן: ' + es.length);
  await click(p.locator('[data-meal="lunch"] details.recipe > summary'));
  let rec = await p.locator('[data-meal="lunch"] details.recipe').evaluate(d => ({ steps: d.querySelectorAll('.rsteps > li').length, ing: [...d.querySelectorAll('.ring li')].map(x => x.textContent), batch: !!d.querySelector('.ring.batch') }));
  assert.ok(rec.steps >= 3 && rec.ing.some(x => /אורז/.test(x)) && rec.batch, 'מצרכים, כמויות והכנה');
  ok('הקשה אחת על המתכון החדש: נבנתה ארוחת צהריים מתוכננת עם מצרכים, כמויות, "כמה להכין" והכנה');

  // 4. כניסה הבאה: המתכון שהתגלה עדיין בספרייה; בוחרים טאקוס בהקשה כפולה — נרשמת ארוחה אחת
  await p.reload(); await p.locator('[data-meal="lunch"]').waitFor();
  await openChef(p);
  const names2 = await sheet(p).locator('.chefpick .cp-name').allTextContents();
  assert.ok(names2.some(n => /בקר מונגולי/.test(n)), 'המתכון שהתגלה זמין בכניסה הבאה');
  const taco = sheet(p).locator('.chefitem', { hasText: 'טאקוס סטייק' }).locator('.chefpick');
  const tacoTxt = await taco.textContent();
  await taco.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await taco.evaluate(b => { b.click(); b.click(); }); // שתי הקשות מהירות על אותו כרטיס
  await p.locator('.sheet-wrap h2', { hasText: 'יש כבר תכנון' }).waitFor(); // ארוחה שבחרתי קודם — מבקשים אישור להחליף
  await click(p.locator('.sheet-wrap').last().locator('.btn', { hasText: 'החלף' }).first());
  await p.waitForFunction(() => !document.querySelector('.sheet-wrap'), null, { timeout: 15000 });
  await p.waitForTimeout(600);
  es = await lunchEs(p);
  assert.ok(es.length === 6 && es.every(e => e.recipe === 'chef:bayless-skirt-steak-tacos' && e.status === 'planned'), `טאקוס פעם אחת: ${es.length} פריטים`);
  const tort = es.find(e => e.foodId === 'm2051');
  assert.ok(tort.qty >= 2 && tort.unit === 'טורטיות', 'מספר טורטיות');
  ok(`הקשה כפולה על הטאקוס: ארוחה אחת (${es.length} פריטים, ${tort.qty} טורטיות), במקום המתכון הקודם ואחרי אישור`);

  // 5. כרטיס הצהריים: ערכים = סכום הרכיבים; "איך מכינים?" בעברית עם "כמה להכין" ו"בצלחת שלי"
  const sum = await p.evaluate(async () => { const d = await import('/js/data.js'); const { nutrients } = await import('/shared/foods.js'); return Math.round(d.entriesOn(d.today()).filter(e => e.meal === 'lunch').reduce((a, e) => a + nutrients(d.foodOf(e), e.grams).kcal, 0)); });
  const head = await p.locator('[data-meal="lunch"] .mh .t div').textContent();
  assert.ok(head.includes(sum.toLocaleString('he-IL')) || head.includes(String(sum)), `סך הקלוריות בכרטיס (${head}) = סכום הרכיבים (${sum})`);
  assert.match(tacoTxt, new RegExp(`${sum}|${sum - 1}|${sum + 1}`), 'הערכים בכרטיס הבחירה = מה שנרשם');
  await click(p.locator('[data-meal="lunch"] details.recipe > summary'));
  rec = await p.locator('[data-meal="lunch"] details.recipe').evaluate(d => ({ t: d.querySelector('.rtitle').textContent, h5: [...d.querySelectorAll('h5')].map(x => x.textContent), steps: [...d.querySelectorAll('.rsteps > li')].map(x => x.textContent), src: d.querySelector('a[href*="rickbayless"]')?.href }));
  assert.match(rec.t, /טאקוס/); assert.ok(rec.h5.some(h => /כמה להכין/.test(h)) && rec.h5.some(h => /בצלחת שלי/.test(h)));
  assert.ok(rec.steps.some(s => /⏳ המתנה/.test(s)), 'זמן המתנה מסומן בנפרד (השריה)');
  assert.ok(rec.steps.every(s => /[א-ת]/.test(s) && /מוכן כש/.test(s)) && rec.src, 'עברית, סימני מוכנות וקישור');
  await p.locator('[data-meal="lunch"]').screenshot({ path: path.join(SHOTS, '2-lunch-tacos.png') });
  ok(`כרטיס הצהריים: ${sum} קק״ל = סכום הרכיבים; "איך מכינים?" בעברית עם "כמה להכין", "בצלחת שלי", השריה כהמתנה וקישור`);

  // 6. נשמר אחרי יציאה וחזרה; רק "אכלתי" רושם אכילה
  await p.goto(BASE + '/#/more'); await p.goto(BASE + '/#/today'); await p.reload(); await p.locator('[data-meal="lunch"]').waitFor();
  assert.match(await p.locator('[data-meal="lunch"]').textContent(), /טורטיות|טורטיית/);
  assert.ok((await lunchEs(p)).every(e => e.status === 'planned'), 'עדיין מתוכנן — לא נאכל');
  ok('אחרי יציאה וחזרה: הטאקוס עדיין בצהריים כ"מתוכנן"');

  const ov = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  assert.ok(ov, 'בלי גלילה הצידה'); assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); mock.close(); }

// מתכוני שף: צ׳אט + "הצע" + "בנה לי יום שלם", עם שרת Claude מדומה (test/mock-claude.mjs). הרצה: node test/e2e-chef.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
import { startMock } from './mock-claude.mjs';
const MOCK = 8914; const mock = await startMock(MOCK);
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8913, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-chef-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-chef-'));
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
const mockLog = async () => (await fetch(`http://localhost:${MOCK}/log`)).json();
const lastCard = p => p.locator('.msg.a').last().locator('[data-card]').first();
const budgetIn = (p, slot) => p.evaluate(async sl => {
  const { budgetForSlot } = await import('/shared/planner.js'); const d = await import('/js/data.js');
  const date = d.today(); return budgetForSlot({ profile: d.profile(date), target: d.targetOn(date), entries: d.entriesOn(date), foods: d.D.foods, slot: sl });
}, slot);
const remain = p => p.evaluate(async () => { const t = await import('/js/screens/today.js'); const d = await import('/js/data.js'); return t.budgetOn(d.today()).remain; });

try {
  const tok = await user('chef@test.local', { ...ROBI, meals: 4 }, 118);
  await api('POST', '/api/account/ai-consent', { consent: true }, tok);
  // ארוחת בוקר שנאכלה — כדי שהיתרה לא תהיה היום המלא
  await api('POST', '/api/entries', { entries: [{ date: T, meal: 'breakfast', foodId: 'm494', grams: 250, comp: 'cottage', status: 'eaten', source: 'manual' }, { date: T, meal: 'breakfast', foodId: 'm1995', grams: 64, comp: 'bread', status: 'eaten', source: 'manual' }] }, tok);
  const p = await page(tok);
  await p.goto(BASE + '/#/chat'); await p.locator('#ci').waitFor();

  // 1. בקשה בצ׳אט → חיפוש ברשת, פתיחת העמוד, כרטיס עם מקור, שינויים וערכים לפי מה שנשאר
  const before = await budgetIn(p, 'dinner');
  await p.locator('#ci').fill('מצא לי ארוחת ערב ברמת שף שמתאימה למה שנשאר לי היום'); await p.locator('#cs').click();
  await p.locator('.msg.a').last().locator('.chefbadge').waitFor({ timeout: 30000 });
  const card = lastCard(p);
  const href = await card.locator('.chefsrc a').getAttribute('href');
  assert.equal(href, 'https://www.seriouseats.com/test-ginger-soy-chicken', 'קישור למתכון המקורי');
  assert.match(await card.locator('.chefchg').textContent(), /שמן: כפית אחת/, 'מה שיניתי');
  const kc = +(await card.locator('.tot b.num').first().textContent());
  assert.ok(Math.abs(kc - before.kcal) / before.kcal < 0.15, `ערכים לפי היתרה: ${kc} מול ${before.kcal}`);
  assert.match(await p.locator('.msg.a').last().textContent(), new RegExp(`${kc} קק״ל`), 'הטקסט מצטט את המספר מהכלי');
  const log1 = await mockLog();
  assert.ok(log1[0].tools.includes('web_search_20260209') && log1[0].tools.includes('web_fetch_20260209'), 'כלי חיפוש ופתיחת עמודים מחוברים');
  assert.equal(log1[0].effort, 'medium');
  const rejected = log1.find(l => (l.lastUser?.content || []).some?.(b => b.type === 'tool_result' && /לא פתחת את עמוד המתכון/.test(b.content)));
  assert.ok(rejected, 'שמירה בלי לפתוח את העמוד נדחתה');
  assert.ok(log1.some(l => l.out.includes('server_tool_use:web_search')) && log1.length >= 5, 'pause_turn נמשך עד הסוף');
  ok(`צ׳אט: מתכון מ-Serious Eats אחרי פתיחת העמוד, ${kc} קק״ל לעומת ${before.kcal} שנשארו לארוחת ערב, עם קישור ו"מה שיניתי"`);

  // 2. "איך מכינים?" בכרטיס: מצרכים עם לפני/אחרי בישול, שלבים עם זמן וסימן, טיפ שף
  await click(card.locator('details.recipe > summary'));
  const rec = await card.locator('details.recipe').evaluate(d => ({ ing: [...d.querySelectorAll('.ring li')].map(x => x.textContent), steps: [...d.querySelectorAll('.rsteps > li')].map(x => x.textContent), tip: d.querySelector('.cheftip')?.textContent }));
  assert.ok(rec.ing.some(x => /חזה עוף/.test(x) && /אחרי בישול/.test(x) && /לפני הבישול/.test(x)), 'לפני/אחרי בישול: ' + rec.ing.join(' | '));
  assert.ok(rec.steps.length >= 4 && rec.steps.every(x => /⏱/.test(x) && /מוכן כש/.test(x)), 'שלבים עם זמן וסימן');
  assert.ok(rec.steps.some(x => /ג׳ אורז יבש/.test(x)), 'כמות לפני בישול בתוך השלב');
  assert.match(rec.tip || '', /טיפ שף/);
  await card.screenshot({ path: path.join(SHOTS, 'chat-card.png') }); await shot(p, '1-chat-chef'); ok('"איך מכינים?": מצרכים לפי משקל לפני/אחרי בישול, שלבים עם זמן וסימן מוכנות, טיפ שף');

  // 3. הוסף לארוחה → אכלתי: נרשם פעם אחת, והיתרה מתעדכנת
  await click(card.locator('[data-addcard]')); await p.waitForFunction(() => /נוסף לארוחה/.test(document.querySelector('.msg.a:last-child [data-addcard]')?.textContent || ''));
  let es = (await st(p)).entries.filter(e => e.date === T && e.meal === 'dinner');
  assert.ok(es.length >= 4 && es.every(e => e.status === 'planned' && e.recipe?.startsWith('chef:') && e.once), 'נוסף כמתוכנן');
  const r0 = await remain(p);
  await click(card.locator('[data-eatcard]')); await p.waitForFunction(() => /נרשם כ"אכלתי"/.test(document.querySelector('.msg.a:last-child .cardacts')?.textContent || ''));
  const es2 = (await st(p)).entries.filter(e => e.date === T && e.meal === 'dinner');
  assert.equal(es2.length, es.length, 'לא הוכפל'); assert.ok(es2.every(e => e.status === 'eaten'));
  const r1 = await remain(p);
  assert.ok(Math.abs((r0.kcal - r1.kcal) - kc) <= 3, `היתרה ירדה ב-${r0.kcal - r1.kcal} (הכרטיס ${kc})`);
  const dup = await fetch(BASE + '/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ entries: [{ date: T, meal: 'dinner', foodId: 'm805', grams: 100, once: es[0].once }] }) });
  assert.equal(dup.status, 409, 'שליחה חוזרת של אותו כרטיס נחסמת');
  ok(`"הוסף לארוחה" ואז "אכלתי": ${es.length} פריטים נרשמו פעם אחת, היתרה ירדה ב-${Math.round(r0.kcal - r1.kcal)} קק״ל`);

  // 4. שמור כקבועה + תציע משהו אחר (שונה בטעם/שיטה)
  await click(card.locator('[data-fixcard]')); await p.waitForFunction(() => /נשמר כקבועה/.test(document.querySelector('.msg.a:last-child [data-fixcard]')?.textContent || ''));
  assert.ok((await st(p)).fixedMeals.some(m => /ג׳ינג׳ר/.test(m.name)), 'נשמרה כקבועה');
  const n0 = await p.locator('.msg.a').count();
  await click(card.locator('[data-othercard]'));
  await p.waitForFunction(n => document.querySelectorAll('.msg.a').length > n && document.querySelector('.msg.a:last-child .chefbadge'), n0, { timeout: 30000 });
  const other = lastCard(p);
  assert.match(await other.locator('.dish').textContent(), /בקלה/); assert.equal(await other.locator('.chefsrc a').getAttribute('href'), 'https://www.bbcgoodfood.com/test-lemon-cod-traybake');
  ok('"שמור כקבועה" נשמר; "תציע משהו אחר" החזיר מנה אחרת (דג בתנור במקום עוף מוקפץ)');

  // 5. מסך היום: הארוחה מהצ׳אט עם מתכון השף, קישור וטיפ — גם אחרי רענון
  await p.goto(BASE + '/#/today'); await p.locator('[data-meal="dinner"] details.recipe').waitFor();
  await p.reload(); await p.locator('[data-meal="dinner"] details.recipe').waitFor();
  await click(p.locator('[data-meal="dinner"] details.recipe > summary'));
  const dr = await p.locator('[data-meal="dinner"] details.recipe').evaluate(d => ({ t: d.querySelector('.rtitle').textContent, src: d.querySelector('a[href^="https://www.seriouseats"]')?.href, tip: !!d.querySelector('.cheftip'), n: d.querySelectorAll('.rsteps > li').length }));
  assert.match(dr.t, /ג׳ינג׳ר/); assert.ok(dr.src && dr.tip && dr.n >= 4);
  ok('מסך היום: ארוחת הערב מהצ׳אט מציגה את מתכון השף, הקישור והטיפ גם אחרי רענון');

  // 6. "✨ הצע" לצהריים: מתכוני שף מהמאגר (מסומנים כמקור "מאגר"), וחיפוש ברשת מתוך החלון
  await click(p.locator('[data-meal="lunch"] [data-mact="suggest"]'));
  const sh = p.locator('.sheet-wrap').last(); await sh.locator('.sugg').first().waitFor();
  const lib = await sh.locator('.sugg .chefbadge').count();
  assert.ok(lib >= 1, 'יש מתכון שף בהצעות');
  assert.match(await sh.locator('.sugg .chefsrc').first().textContent(), /מאגר תפריטי פרו|מקור:/);
  await sh.locator('#wq').fill('משהו עם דג, לא יותר מ-45 דקות'); await click(sh.locator('#wf button'));
  await p.waitForFunction(() => document.querySelector('.sheet-wrap:last-child [data-opt="w0"] .chefsrc a'), null, { timeout: 30000 });
  assert.equal(await sh.locator('[data-opt="w0"] .chefsrc a').getAttribute('href'), 'https://www.bbcgoodfood.com/test-lemon-cod-traybake');
  await shot(p, '2-suggest-web');
  await click(sh.locator('[data-opt="w0"] [data-addopt]')); await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  const lunch = (await st(p)).entries.filter(e => e.date === T && e.meal === 'lunch');
  assert.ok(lunch.length && lunch.every(e => e.recipe?.startsWith('chef:')), 'מתכון הרשת נוסף לצהריים');
  ok(`"✨ הצע": ${lib} מתכוני שף מהמאגר + חיפוש ברשת מתוך החלון, והמנה נוספה לצהריים`);

  // 7. "בנה לי יום שלם": משאיר מה שנבחר/נאכל, משלים פנויות, עם מתכוני שף וכללי חלבון
  await click(p.locator('[data-act="day"]')); const ds = p.locator('.sheet-wrap').last(); await ds.locator('h3').first().waitFor();
  const keepNote = await ds.locator('.note').first().textContent();
  assert.match(keepNote, /בוקר/); assert.match(keepNote, /ערב/); assert.match(keepNote, /צהריים/);
  const nChef = await ds.locator('.sugg .chefbadge').count(); const nCards = await ds.locator('.sugg').count();
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.sheet-wrap'));
  ok(`"בנה לי יום שלם": בוקר, צהריים וערב נשמרו; ${nCards} ארוחות פנויות הושלמו (${nChef} מהן מתכוני שף)`);

  // 8. בלי חיבור ל-AI (ביטול הסכמה): מתכוני שף מהמאגר, מסומנים ככאלה
  await api('POST', '/api/account/ai-consent', { consent: false }, tok);
  const basic = await api('POST', '/api/chef/search', { slot: 'snack' }, tok);
  assert.equal(basic.mode, 'basic'); assert.match(basic.notice, /מאגר/);
  assert.ok(basic.cards.length, 'יש הצעות מהמאגר');
  ok(`בלי חיפוש ברשת: ${basic.cards.length} הצעות מהמאגר, עם הודעה שזה המקור`);

  const ov = await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  assert.ok(ov, 'בלי גלילה הצידה'); assert.deepEqual(errs, [], 'אין שגיאות JS');
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); mock.close(); }

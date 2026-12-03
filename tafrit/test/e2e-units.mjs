// ביצה לפי יחידה: אותם ערכים בצ׳אט, בכרטיס "אבחר בעצמי" וביומן — גם כשה-AI מנותק.  הרצה: node test/e2e-units.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ROBI } from './week-sim.mjs';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8933, BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'tafrit-units-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const T = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let step = 0; const ok = n => console.log(`✓ ${++step}. ${n}`);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tafrit-units-'));
// AI "מחובר" אבל לא זמין: מפתח קיים, השרת של Claude לא עונה — התשובות חייבות להגיע מהמאגר
const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: path.join(HERE, '..'), env: { ...process.env, DATA_DIR: dataDir, PORT: String(PORT), MAIL_DEV: '1', NODE_ENV: 'test', DATA_ENCRYPTION_KEY: 'e'.repeat(64), ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(r => srv.stdout.once('data', r));
const api = async (method, url, body, tok) => { const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); if (!r.ok) throw Object.assign(new Error(url + ' ' + j.error), { status: r.status }); return j; };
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
const shot = async (p, n) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }); };
const txt = l => l.evaluate(e => e.innerText.replace(/\s+/g, ' ').trim());
const num = s => +String(s).replace(/[^\d.]/g, '');

try {
  const tok = await user('units@test.local', { ...ROBI, meals: 4 }, 118);
  await api('POST', '/api/account/ai-consent', { consent: true }, tok);
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(t => { localStorage.setItem('tafrit-token', t); window.Capacitor = { isNativePlatform: () => true }; sessionStorage.setItem('tafrit-ai-asked', '1'); }, tok);
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));

  // 1) הצ׳אט: שאלה ישירה → המספר במשפט הראשון, מהמאגר, בלי הודעת "לא הצלחתי להתחבר"
  await p.goto(BASE + '/#/chat'); await p.locator('#ci').waitFor();
  const chips = await p.locator('.quick .chip').allInnerTexts();
  assert.ok(chips.includes('כמה חלבון נשאר לי היום?') && chips.includes('במה אפשר להחליף את המנה הזאת?'), chips.join(' | '));
  const ask = async q => { const n = await p.locator('.msg.a').count(); await p.fill('#ci', q); await p.click('#cs'); await p.waitForFunction(k => document.querySelectorAll('.msg.a').length > k && !document.querySelector('#typing'), n); return p.locator('.msg.a').last(); };
  const t0 = Date.now();
  let m = await ask('כמה קלוריות יש בביצה לארג׳ אחת?');
  let s = await txt(m);
  assert.ok(Date.now() - t0 < 4000, 'תשובה מיידית');
  assert.match(s.split('\n')[0], /^בביצה L אחת \(כ־58 ג׳ בלי קליפה\) יש כ־83 קק״ל\./, s);
  assert.doesNotMatch(s, /לא הצלחתי להתחבר|אפשר לכתוב לי למשל|מצב בסיסי/, s);
  assert.match(s, /חלבון 7\.3 ג׳/);
  ok('צ׳אט: "כמה קלוריות יש בביצה לארג׳ אחת?" → כ־83 קק״ל במשפט הראשון, בלי הודעת חיבור ובלי רשימת דוגמאות');
  m = await ask('ואם אכלתי שתיים?');
  s = await txt(m);
  assert.match(s, /^ב־2 ביצים L \(כ־116 ג׳ בלי קליפה\) יש כ־166 קק״ל\./, s);
  assert.match(s, /חלבון 14\.6 ג׳/);
  const chatK = 166, chatP = 14.6;
  ok('המשך: "ואם אכלתי שתיים?" → אותו מזון ואותו גודל: 2 ביצים L = כ־166 קק״ל, 14.6 ג׳ חלבון');
  m = await ask('ואם זה חלבון בלבד?');
  s = await txt(m);
  assert.match(s, /^ב־2 חלבונים L \(כ־76 ג׳\) יש כ־40 קק״ל\./, s);
  ok('המשך: "ואם זה חלבון בלבד?" → 2 חלבונים L = כ־40 קק״ל');
  m = await ask('כמה חלבון נשאר לי היום?');
  s = await txt(m);
  assert.match(s, /^נשארו לך היום \d+ ג׳ חלבון \(מתוך \d+ ג׳\)\./, s);
  const left0 = +s.match(/נשארו לך היום (\d+)/)[1];
  ok('"כמה חלבון נשאר לי היום?" → ' + s.split('.')[0]);
  m = await ask('כמה קלוריות בחצי פיתה?');
  s = await txt(m);
  assert.match(s, /^בחצי פיתה \(כ־50 ג׳\) יש כ־121 קק״ל\./, s);
  ok('חצי יחידה: "כמה קלוריות בחצי פיתה?" → כ־121 קק״ל');
  await shot(p, '1-chat');

  // 2) "אבחר בעצמי": ביצה שלמה / חלבון / חלמון בראש החיפוש; נפתח על 1 ביצה L
  await p.goto(BASE + '/#/today'); await p.locator('[data-act="self"]').click();
  await p.fill('#fpq', 'ביצה');
  await p.locator('#fpres [data-food]').first().waitFor();
  const top = await p.locator('#fpres [data-food]').evaluateAll(l => l.slice(0, 3).map(x => x.dataset.food));
  assert.deepEqual(top, ['m1561', 'm1574', 'm1578']);
  const row = await txt(p.locator('#fpres [data-food="m1561"]'));
  assert.match(row, /ביצה L \(כ־58 ג׳\): 83 קק״ל/, row);
  ok('חיפוש "ביצה": ביצה שלמה, חלבון בלבד (הלבן), חלמון בלבד (הצהוב) — עם ערכים לביצה L');
  await shot(p, '2-search');
  await p.locator('#fpres [data-food="m1561"]').click();
  await p.locator('[data-fqty]').waitFor();
  const title = await p.locator('.sheet-wrap').last().locator('h2, .sheet-title, header').first().innerText();
  assert.match(title, /ביצה שלמה \(בלי קליפה\)/); assert.doesNotMatch(title, /100 ג׳/);
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '1 ביצה L');
  assert.equal(await p.locator('[data-fk]').innerText(), 'כ־83');
  ok('הכרטיס נפתח על "1 ביצה L" עם כ־83 קק״ל; הכותרת היא שם הפריט');
  await p.click('[data-step="1"]');
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '2 ביצים L');
  assert.equal(num(await p.locator('[data-fk]').innerText()), chatK);
  assert.equal(num(await p.locator('[data-fp]').innerText()), chatP);
  ok(`+ → "2 ביצים L": ${chatK} קק״ל, ${chatP} ג׳ חלבון — זהה לצ׳אט`);
  await shot(p, '3-card-2eggs');
  await p.click('[data-gtoggle]');
  assert.equal(await p.locator('#fq').inputValue(), '116');
  await p.click('[data-gtoggle]');
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '2 ביצים L');
  await p.click('[data-step="-1"]');
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '1 ביצה L');
  ok('מעבר לגרמים (116 ג׳) וחזרה ליחידות; − חוזר ל-1 ביצה L');
  const meal = await p.locator('#fpmeal').inputValue();
  await p.click('[data-add="eaten"]');
  await p.waitForFunction(() => document.querySelectorAll('.sheet-wrap').length === 0);

  // 3) אותה ארוחה: 2 חלבונים L — בלי להקליד גרמים
  await p.locator('[data-act="self"]').click();
  await p.selectOption('#fpmeal', meal);
  await p.fill('#fpq', 'ביצה');
  await p.locator('#fpres [data-food="m1574"]').click();
  await p.locator('[data-fqty]').waitFor();
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '1 חלבון L');
  await p.click('[data-step="1"]');
  assert.equal(await p.locator('[data-fqty] .big').innerText(), '2 חלבונים L');
  await p.click('[data-add="eaten"]');
  await p.waitForFunction(() => document.querySelectorAll('.sheet-wrap').length === 0);
  const st = await api('GET', '/api/state', null, tok);
  const es = st.entries.filter(e => e.date === T && e.meal === meal);
  const egg = es.find(e => e.foodId === 'm1561'); const wh = es.find(e => e.foodId === 'm1574');
  assert.ok(egg && wh, JSON.stringify(es));
  assert.deepEqual([egg.grams, egg.unit, egg.qty, egg.status], [58, 'יחידה גדולה', 1, 'eaten']);
  assert.deepEqual([wh.grams, wh.unit, wh.qty, wh.status], [76, 'יחידה', 2, 'eaten']);
  const card = p.locator(`[data-meal="${meal}"]`);
  const rows = await card.locator('li.item').allInnerTexts();
  assert.ok(rows.some(r => /ביצה L \(כ־58 ג׳\)/.test(r)) && rows.some(r => /2 חלבונים L \(כ־76 ג׳ בסך הכול\)/.test(r)), rows.join(' | '));
  ok('נרשם ביומן באותה ארוחה: ביצה L אחת (58 ג׳) + 2 חלבונים L (76 ג׳) — בלי הקלדת גרמים');
  await shot(p, '4-diary');

  // 4) כרטיס מהצ׳אט: מידע בלבד; "אכלתי" נרשם פעם אחת ומעדכן את היתרה
  const before = (await api('GET', '/api/state', null, tok)).entries.length;
  await p.goto(BASE + '/#/chat'); await p.locator('#ci').waitFor();
  m = await ask('כמה קלוריות בפרוסת לחם?');
  s = await txt(m);
  assert.match(s, /^בפרוסה בינונית אחת \(כ־\d+ ג׳\) יש כ־\d+ קק״ל\./, s);
  assert.equal((await api('GET', '/api/state', null, tok)).entries.length, before, 'שאלה בצ׳אט לא רושמת כלום');
  await m.locator('[data-feat]').click();
  await m.locator('.note.ok').waitFor();
  const after = (await api('GET', '/api/state', null, tok)).entries.filter(e => e.source === 'chat');
  assert.equal(after.length, 1); assert.equal(after[0].status, 'eaten');
  await assert.rejects(api('POST', '/api/entries', { entries: [{ date: T, meal, foodId: after[0].foodId, grams: after[0].grams, status: 'eaten', once: after[0].once }] }, tok), /כבר נרשמה/);
  ok('שאלה בצ׳אט = מידע בלבד; "אכלתי" בכרטיס נרשם פעם אחת');
  m = await ask('כמה חלבון נשאר לי היום?');
  s = await txt(m);
  const left = +s.match(/נשארו לך היום (\d+) ג׳ חלבון/)[1];
  const sum = (await api('GET', '/api/state', null, tok)).entries.filter(e => e.date === T && e.status === 'eaten');
  assert.equal(sum.length, 3);
  assert.ok(Math.abs(left - (left0 - sum.reduce((a, e) => a + e.grams * e.snapshot.p / 100, 0))) <= 1, `${left0} → ${left} ${JSON.stringify(sum.map(e => [e.foodId, e.grams, e.snapshot.p]))}`);
  ok(`היתרה מתעדכנת לפי "אכלתי" בלבד: נשארו ${left} ג׳ חלבון`);
  await shot(p, '5-chat-card');
  assert.deepEqual(errs, []);
  console.log('\nכל הבדיקות עברו. צילומים:', SHOTS);
} catch (e) { console.error('✗', e); process.exitCode = 1; }
finally { await b.close(); srv.kill(); }

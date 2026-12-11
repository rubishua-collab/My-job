// בדיקות המסלולים שנדרשו לפני מסירה — דרך השרת האמיתי, מסד נתונים אמיתי ודפדפן אמיתי (Chromium בגודל אייפון).
// אתרי המקור מדומים (test/fixture-server.js) כי זו הדרך לשלוט בשינויי תגמול ובכתבות כפולות.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startFixture } from './fixture-server.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gta6-test-'));
Object.assign(process.env, { DATA_DIR: tmp, ALLOW_PRIVATE_SOURCES: '1', DISABLE_LLM: '1', DISABLE_SCHEDULER: '1', NODE_ENV: 'test' });
const { createServer } = await import('../server/index.js');
const { db } = await import('../server/db.js');
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { /* אין דפדפן — בדיקות הממשק יידלגו */ }

let fx, srv, base, browser;
const SRC_A = () => `http://127.0.0.1:${fx.port}/a/feed.json`;
const SRC_B = () => `http://localhost:${fx.port}/b/feed.json`;
const DEV = 'testdevice0001';

async function api(p, opts = {}, dev = DEV) {
  const r = await fetch(base + p, { ...opts, headers: { 'content-type': 'application/json', 'x-device': dev } });
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
}
const data = () => api('/api/data');
const check = () => api('/api/check-now', { method: 'POST' });

async function page(dev = DEV, { landscape = false } = {}) {
  const ctx = await browser.newContext({ viewport: landscape ? { width: 844, height: 390 } : { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'he-IL' });
  await ctx.addInitScript((d) => localStorage.setItem('gta6.device', JSON.stringify(d)), dev);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { throw e; });
  return p;
}

before(async () => {
  fx = await startFixture();
  srv = createServer(); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  db.prepare("UPDATE sources SET enabled=0 WHERE kind='official'").run(); // בסביבת הבדיקה אין גישה לאתר של Rockstar
  await api('/api/sources', { method: 'POST', body: JSON.stringify({ url: SRC_A() }) });
  await api('/api/sources', { method: 'POST', body: JSON.stringify({ url: SRC_B() }) });
  if (chromium) browser = await chromium.launch();
});
after(async () => { await browser?.close(); srv?.close(); fx?.close(); });

test('ייבוא ראשון: שיוך למשחק, אימות, סינון שמועות ו־GTA V, בלי הצפת ״מה חדש״', async () => {
  const r = await check();
  assert.equal(r.ok, true);
  const d = await data();
  const ids = (t) => d.entities[t].map((e) => e.id);
  assert.deepEqual(ids('mission').sort(), ['mission:fixture-chase', 'mission:fixture-heist']);
  assert.ok(!ids('place').includes('place:other-game-spot'), 'מקום מ־GTA V נדחה');
  assert.equal(d.entities.money.find((m) => m.key === 'fixture-stash').verify_level, 'multi');
  assert.equal(d.entities.mission[0].verify_level, 'single');
  assert.equal(d.entities.code_method[0].verify_level, 'multi');
  assert.equal(d.entities.place.find((p) => p.key === 'fixture-lookout').x ?? null, null, 'בלי קואורדינטות → שטח משוער');
  assert.equal(d.news.length, 0, 'ייבוא ראשון הוא בסיס — לא ידיעות');
  const rej = db.prepare("SELECT title, reject_reason FROM pages WHERE game_ok=0").all();
  assert.ok(rej.some((x) => /Rumor/.test(x.title) && /שמועה/.test(x.reject_reason)));
  assert.ok(rej.some((x) => /GTA V/.test(x.title)));
});

test('robots.txt: עמוד שהאתר אוסר על קריאה אוטומטית לא מיובא', async () => {
  const u = `http://127.0.0.1:${fx.port}/private/feed.json`;
  await api('/api/sources', { method: 'POST', body: JSON.stringify({ url: u }) });
  await check();
  const s = (await data()).sources.find((x) => x.url === u);
  assert.match(s.last_error, /robots/);
  await api(`/api/sources/${s.id}`, { method: 'DELETE' });
});

test('מסלול 1: חיפוש משימה בעברית ← רמז ← הנקודה במפה', { skip: !chromium }, async () => {
  const p = await page();
  await p.goto(base + '/#/today');
  await p.getByRole('button', { name: 'דלג' }).click();
  await p.goto(base + '/#/missions');
  await p.fill('#mission-q', 'הגעתי לסימון אבל המשימה לא מתקדמת');
  await p.locator('.item', { hasText: 'נוסעים לדיינר' }).first().click();
  await p.waitForURL(/step=drive/);
  const step = p.locator('[data-step="drive"]');
  // מגיעים מהחיפוש → רמז קצר ראשון מוצג מיד; השאר מוסתר
  await step.getByText('עצור את הרכב לגמרי').waitFor();
  assert.equal(await step.getByText('אם עדיין לא קורה כלום').count(), 0, 'הרמז השני מוסתר עד ״עוד רמז״');
  assert.equal(await step.getByText('סע לדיינר שבווייס סיטי').count(), 0, 'הפתרון המלא מוסתר');
  await step.getByRole('button', { name: 'עוד רמז' }).click();
  await step.getByText('אם עדיין לא קורה כלום').waitFor();
  await step.getByRole('button', { name: 'הצג פתרון מלא' }).click();
  await step.getByRole('button', { name: /ספוילר! לחץ שוב/ }).click();
  await step.getByText('עצור לגמרי ולחץ ✕').waitFor();
  assert.equal(await step.locator('.glyph').count(), 1, 'כפתור ✕ מאומת מוצג');
  await step.locator('[data-act="step-map"]').click();
  await p.waitForURL(/#\/map\?focus=place%3Afixture-diner/);
  await p.locator('.sheet [data-place="place:fixture-diner"]').waitFor();
  assert.match(await p.locator('.sheet').innerText(), /Fixture Diner/);
  // חיפוש בשם עברי ובשם האנגלי מהמשחק
  await p.goto(base + '/#/missions'); await p.fill('#mission-q', 'שוד הבדיקה');
  await p.locator('.item', { hasText: 'Fixture Heist' }).first().waitFor();
  await p.fill('#mission-q', 'Fixture Chase');
  await p.locator('.item', { hasText: 'מרדף הבדיקה' }).first().waitFor();
  await p.context().close();
});

test('מסלול 2: נקודה במפה ← פירוט ← ״נאסף״ ← מסך הכסף וההמלצות מתעדכנים', { skip: !chromium }, async () => {
  await api('/api/me', { method: 'PUT', body: JSON.stringify({ state: { onboarded: true, goal: 'money', minutes: 20, profile: { stage: 'early', lastMission: 'mission:fixture-heist', interests: ['money'] } } }) });
  const p = await page();
  await p.goto(base + '/#/today');
  const hero = p.locator('.card.hero');
  await hero.waitFor();
  assert.match(await hero.innerText(), /מחבוא המזומנים/, 'ההמלצה הראשונה היא הפרס החד־פעמי');
  await hero.getByRole('button', { name: /הצג במפה/ }).click();
  const card = p.locator('.sheet [data-place="place:fixture-cash-stash"]');
  await card.waitFor();
  const txt = await card.innerText();
  assert.match(txt, /Fixture Cash Stash/); assert.match(txt, /\$5,000/); assert.match(txt, /קומת הקרקע/);
  await card.locator('[data-act="collect"]').click();
  await card.getByText('✓ כבר אספת').waitFor();
  assert.match(await card.innerText(), /ביקרתי כאן/, '״ביקרתי״ נשאר פעולה נפרדת');
  await p.goto(base + '/#/money');
  await p.locator('[data-money="money:fixture-stash"]').getByText('✓ כבר אספת את הפרס הזה').waitFor();
  await p.goto(base + '/#/today');
  await p.locator('.card.hero').waitFor();
  assert.doesNotMatch(await p.locator('.card.hero').innerText(), /מחבוא המזומנים/, 'ההמלצה התחלפה');
  const me = await api('/api/me');
  assert.ok(me.marks.some((m) => m.entity_id === 'money:fixture-stash' && m.kind === 'collected'));
  assert.ok(me.marks.some((m) => m.entity_id === 'place:fixture-cash-stash' && m.kind === 'collected'));
  await p.context().close();
});

test('מסלול 3: חיפוש קוד ← תאימות ל־PS5 ← איפה ואיך מפעילים, או תשובה ברורה כשאין', { skip: !chromium }, async () => {
  const p = await page();
  await p.goto(base + '/#/codes');
  await p.fill('#code-q', 'קוד לכסף');
  const none = p.locator('[data-none]');
  await none.getByText('לא נמצא קוד כסף מאומת ל־GTA 6 ב־PS5').waitFor();
  await none.getByRole('button', { name: 'הצג דרכים להרוויח כסף במשחק' }).click();
  await p.waitForURL(/#\/money/);
  // קוד מופיע בשני אתרים (בשמות שונים, אותו רצף) → מאומת
  fx.st.withCode = true; await check();
  await p.goto(base + '/#/codes'); await p.reload();
  await p.fill('#code-q', 'כדורים');
  await p.locator('[data-code="code:seq-r1-r2-l1-cross-left-down-right-up"]').click();
  const c = p.locator('[data-code-card]');
  await c.waitFor();
  const before = await c.innerText();
  assert.match(before, /מתאים ל־PS5/);
  assert.match(before, /בכל מקום — אומת/);
  assert.match(before, /מבטל גביעים/, 'ההשפעה על גביעים מוצגת לפני ההוראות');
  assert.equal(await c.locator('.glyph').count(), 0, 'ההוראות נפתחות רק בלחיצה');
  await c.locator('[data-act="how"]').click();
  await p.locator('.sheet .pad .press').first().waitFor();
  assert.equal(await p.locator('.sheet .pad .press').count(), 8);
  assert.equal(await p.locator('.sheet .pad').getAttribute('dir'), 'ltr');
  const labels = await p.locator('.sheet .pad svg').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  assert.deepEqual(labels.slice(0, 4), ['R1', 'R2', 'L1', 'איקס']);
  const xs = await p.locator('.sheet .pad .press').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().x));
  assert.ok(xs[0] < xs[1], 'הלחיצה הראשונה משמאל');
  await p.locator('.sheet .close').click();
  await p.locator('[data-act="where-enter"]').click();
  await p.locator('[data-where] .card').getByText(/רצף כפתורים/).first().waitFor();
  assert.match(await p.locator('[data-where]').innerText(), /אומת בשני מקורות/);
  await p.context().close();
});

test('מסלול 4: שינוי תגמול במקור ← עדכון בכל המסכים, וההתקדמות נשמרת', { skip: !chromium }, async () => {
  fx.st.stashReward = 7500;
  await check();
  const d = await data();
  const mo = d.entities.money.find((m) => m.key === 'fixture-stash');
  assert.equal(mo.reward_min, 7500);
  assert.ok(d.news.some((n) => n.topic === 'reward' && /\$5,000/.test(n.changed_he) && /\$7,500/.test(n.changed_he)));
  const me = await api('/api/me');
  assert.ok(me.marks.some((m) => m.entity_id === 'place:fixture-cash-stash' && m.kind === 'collected'), 'הסימון ״נאסף״ נשמר אחרי העדכון');
  const p = await page();
  await p.goto(base + '/#/money');
  assert.match(await p.locator('[data-money="money:fixture-stash"]').innerText(), /\$7,500/);
  await p.goto(base + '/#/map?focus=place%3Afixture-cash-stash');
  assert.match(await p.locator('.sheet [data-place="place:fixture-cash-stash"]').innerText(), /\$7,500[\s\S]*כבר אספת/);
  await p.context().close();
  // מכשיר אחר שעוד לא אסף — ההמלצה היומית מציגה את הסכום החדש
  const dev2 = 'testdevice0002';
  await api('/api/me', { method: 'PUT', body: JSON.stringify({ state: { onboarded: true, goal: 'money', minutes: 20, profile: { lastMission: 'mission:fixture-heist' } } }) }, dev2);
  const p2 = await page(dev2);
  await p2.goto(base + '/#/today');
  assert.match(await p2.locator('.card.hero').innerText(), /מחבוא המזומנים[\s\S]*\$7,500/);
  await p2.context().close();
});

test('מסלול 5: שתי כתבות על אותו חידוש ← ידיעה אחת ב״מה חדש״', { skip: !chromium }, async () => {
  const d = await data();
  const codeNews = d.news.filter((n) => n.topic === 'code');
  assert.equal(codeNews.length, 1);
  const hosts = new Set(codeNews[0].sources.map((s) => s.host));
  assert.ok(codeNews[0].sources.filter((s) => /article/.test(s.url)).length >= 2, 'שתי הכתבות צורפו לאותה ידיעה');
  assert.ok(hosts.size >= 2);
  assert.ok(!d.news.some((n) => /Rumor|leak/i.test(n.title_he)), 'שמועות לא נכנסות');
  await check(); // בדיקה נוספת בלי שינוי לא יוצרת כפילות
  assert.equal((await data()).news.filter((n) => n.topic === 'code').length, 1);
  const p = await page();
  await p.goto(base + '/#/news');
  await p.locator('[data-news^="code:verified"]').waitFor();
  assert.equal(await p.locator('[data-news^="code:verified"]').count(), 1);
  await p.locator('[data-news^="code:verified"]').getByRole('button', { name: 'פתח את הקוד' }).click();
  await p.locator('[data-code-card]').waitFor();
  await p.context().close();
});

test('מקור שלא זמין: נשמר המידע האחרון ומועד הבדיקה המוצלחת', async () => {
  fx.st.bDown = true;
  await check();
  const d = await data();
  const b = d.sources.find((s) => s.url === SRC_B());
  assert.ok(b.last_error); assert.ok(b.last_ok_at);
  assert.equal(d.entities.money.find((m) => m.key === 'fixture-stash').verify_level, 'multi', 'המידע מהמקור שנפל לא נמחק');
  fx.st.bDown = false;
});

test('מפה במצב אופקי: גרירה, זום, ״אני כאן״ וסיכה אישית', { skip: !chromium }, async () => {
  const p = await page(DEV, { landscape: true });
  await p.goto(base + '/#/map');
  const svg = p.locator('.mapwrap svg'); await svg.waitFor();
  const vb0 = await svg.getAttribute('viewBox');
  await p.getByRole('button', { name: 'התקרב' }).click();
  assert.notEqual(await svg.getAttribute('viewBox'), vb0);
  const box = await svg.boundingBox();
  await p.mouse.move(box.x + 200, box.y + 200); await p.mouse.down(); await p.mouse.move(box.x + 260, box.y + 230, { steps: 5 }); await p.mouse.up();
  await p.getByRole('button', { name: 'מפה מלאה' }).click();
  // ״אני כאן״ ליד הדיינר → רשימת נקודות קרובות
  await p.getByRole('button', { name: 'אני כאן' }).click();
  const at = await p.evaluate(() => { const s = document.querySelector('.mapwrap svg'); const pt = s.createSVGPoint(); pt.x = 690; pt.y = 570; const m = pt.matrixTransform(s.getScreenCTM()); return { x: m.x, y: m.y }; });
  await p.mouse.click(at.x, at.y);
  await p.locator('.sheet').getByText('קרוב לנקודה שסימנתי').waitFor();
  assert.match(await p.locator('.sheet .item').first().innerText(), /דיינר הבדיקה/);
  await p.locator('.sheet .close').click();
  // לחיצה בים → אין מידע + סיכה
  const sea = await p.evaluate(() => { const s = document.querySelector('.mapwrap svg'); const pt = s.createSVGPoint(); pt.x = 30; pt.y = 560; const m = pt.matrixTransform(s.getScreenCTM()); return { x: m.x, y: m.y, top: document.elementFromPoint(m.x, m.y)?.tagName }; });
  assert.match(sea.top, /svg|rect|polygon/i, 'הנקודה בים לא מוסתרת בפקדים');
  await p.mouse.click(sea.x, sea.y);
  await p.locator('.sheet').getByText('אין כרגע מידע מאומת על הנקודה הזאת.').waitFor();
  await p.locator('.sheet textarea').fill('חנות נשק בפינה');
  await p.getByRole('button', { name: /שמור כאן סיכה אישית/ }).click();
  await p.waitForTimeout(200);
  assert.equal((await api('/api/me')).pins[0].note, 'חנות נשק בפינה');
  await p.screenshot({ path: path.join(tmp, 'map-landscape.png') });
  await p.context().close();
});

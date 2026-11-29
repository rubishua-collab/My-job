// בדיקת קבלה: ״הגבייה שלי״ — קיצור קבוע במסך הבית לכל גובה, פתיחה ישירה לגבייה של היום, מעבר יום בחצות (שעון ישראל)
// ושמירת הדוח של כל תאריך ברשומה אחת ב״חשבונות״. השעון של השרת מוזז בבדיקה (ALLOW_TEST_CLOCK) מ-29.11.2026 ל-30.11.2026.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8593, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-my-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', ALLOW_TEST_CLOCK: '1', DAY_TICK_MS: '300' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const clock = (iso) => api('POST', '/api/test/clock', { iso });
  await clock('2026-11-29T10:00:00+02:00');
  const mk = async (date, entries) => { const { id } = await api('POST', '/api/accounts', { kind: 'work', date, opId: 'w' + date }); const a = await api('GET', '/api/accounts/' + id); const d = { ...a, entries }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + id, { data: d, baseVersion: a._version, opId: 'f' + date }); return id; };
  const W29 = await mk('2026-11-29', [{ _k: 'A', n: 'איציק לחמני', a: 1650, c: 'בן', t: '19:00' }, { _k: 'B', n: 'אריה הליאל', a: 450, c: 'בן', t: '12:00' }, { _k: 'R', n: 'רון בר', a: 700, c: 'רובי', t: '09:00' }]);
  // שיבוצים שהמנהל הכין מראש ל-30.11: איציק שוב — בשעה ובסכום של היום החדש
  const W30 = await mk('2026-11-30', [{ _k: 'A2', n: 'איציק לחמני', a: 1200, c: 'בן', t: '09:30' }, { _k: 'G', n: 'גל רון', a: 400, c: 'בן', t: '11:00' }, { _k: 'R2', n: 'רון בר', a: 900, c: 'רובי', t: '10:00' }]);
  const { url: DAYLINK } = await api('POST', '/api/clinks', { workId: W29, c: 'בן' });
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  let c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = (pg = c) => pg.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const names = async (pg = c) => (await pg.locator('.cp-row .cp-n b').allInnerTexts()).map(x => x.trim());
  let HOME = '';

  await step('דף הגבייה של 29.11 (מהוואטסאפ): ״הוסף את הגבייה שלי למסך הבית״ → כתובת קבועה של הגובה, עם הדרכה לאייפון (Safari ← שיתוף ← הוסף למסך הבית)', async () => {
    await c.goto(DAYLINK); await c.waitForSelector('.cp-row');
    await c.click('[data-home]'); await c.waitForURL(/\/coll\.html\?k=[^&]+&add=1/); await c.waitForSelector('.cp-home');
    HOME = c.url().replace(/&add=1$/, '');
    const t = await c.innerText('.cp-home'); assert.match(t, /Safari/); assert.match(t, /השיתוף/); assert.match(t, /״הוסף למסך הבית״/); assert.match(t, /״הגבייה שלי״/);
    assert.strictEqual(await c.getAttribute('meta[name="apple-mobile-web-app-title"]', 'content'), 'הגבייה שלי');
    assert.strictEqual(await c.getAttribute('link[rel="apple-touch-icon"]', 'href'), '/icons/apple-touch-icon.png');
    const mf = await c.getAttribute('link[rel="manifest"]', 'href'); const m = await (await cctx.request.get(URL + mf)).json();
    assert.strictEqual(m.short_name, 'הגבייה שלי'); assert.strictEqual(URL + m.start_url, HOME, 'הסמל פותח את הכתובת הקבועה'); assert.ok(m.icons.some(i => i.src === '/icons/icon-192.png'));
    assert.match(await c.innerText('.cp-hd'), /הגבייה שלי[\s\S]*בן[\s\S]*29\.11\.2026/);
    assert.deepStrictEqual((await names()).sort(), ['איציק לחמני', 'אריה הליאל'].sort(), 'רק הגביות של בן');
  });

  await step('אנדרואיד: הצעת התקנה (״התקן את ״הגבייה שלי״״) כשהמכשיר מאפשר, אחרת הדרכה מתפריט ⋮', async () => {
    const actx = await b.newContext({ ...devices['Pixel 7'], locale: 'he-IL' }); const ap = await actx.newPage();
    await ap.goto(HOME + '&add=1'); await ap.waitForSelector('.cp-home');
    assert.match(await ap.innerText('.cp-home'), /⋮[\s\S]*״הוספה למסך הבית״|התקן את ״הגבייה שלי״/);
    await ap.evaluate(() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); });
    await ap.waitForSelector('[data-install]'); await ap.click('[data-install]'); assert.ok(await ap.evaluate(() => window.__prompted)); await actx.close();
  });

  await step('29.11 דרך הסמל: גבייה חלקית 400 והוצאה 50 — נשמרות לרשומה של 29.11', async () => {
    await c.goto(HOME); await c.waitForSelector('.cp-row');
    await c.click('[data-ep="A"]'); await c.fill('#cp-in', '400'); await c.click('[data-eok]'); await saved();
    await c.click('[data-xopen]'); await c.fill('#cp-xa', '50'); await c.fill('#cp-xn', 'דלק'); await c.click('[data-xsave]'); await saved();
    const w = await api('GET', '/api/accounts/' + W29); assert.strictEqual(w.entries.find(e => e._k === 'A').ga, 400); assert.strictEqual(w.expenses.length, 1);
  });

  await step('מסך המנהל ״איסוף יום — היום״ = הרשומה של 29.11', async () => {
    await o.goto(URL + '/#/work-today'); await o.waitForURL(new RegExp('#/acc/' + W29 + '\\?today=1')); await o.waitForSelector('.kpis');
    assert.match(await o.innerText('.band'), /29\.11\.2026/);
  });

  await step('חצות (30.11, שעון ישראל): הדפים הפתוחים עוברים לבד — הגובה רואה רק את שלו ל-30.11 (שעה וסכום של היום החדש, מונים מאפס); המנהל — כל הגביות של 30.11', async () => {
    await clock('2026-11-30T00:00:20+02:00');
    await c.waitForFunction(() => /30\.11\.2026/.test(document.querySelector('.cp-hd')?.textContent || ''), null, { timeout: 10000 });
    assert.deepStrictEqual((await names()).sort(), ['איציק לחמני', 'גל רון'].sort());
    assert.match(await c.innerText('.cp-row[data-k="A2"]'), /09:30[\s\S]*1,200 ₪/); assert.strictEqual(await c.getAttribute('[data-ck="A2"]', 'aria-checked'), 'false');
    assert.strictEqual(numOf(await c.innerText('#cp-s-got')), 0); assert.strictEqual(numOf(await c.innerText('#cp-s-xp')), 0); assert.strictEqual(numOf(await c.innerText('#cp-s-exp')), 1600);
    await o.waitForURL(new RegExp('#/acc/' + W30 + '\\?today=1'), { timeout: 10000 }); await o.waitForSelector('.li[data-key="R2"]');
    assert.match(await o.innerText('.band'), /30\.11\.2026/); assert.deepStrictEqual((await o.locator('.kpis .kpi .v').allInnerTexts()).slice(0, 2).map(numOf), [2500, 0]);
  });

  await step('פתיחה מחדש של אותו סמל ב-30.11 (בבוקר): ישר לגבייה של היום', async () => {
    await c.close(); await clock('2026-11-30T07:30:00+02:00');
    c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message)); await c.goto(HOME); await c.waitForSelector('.cp-row');
    assert.match(await c.innerText('.cp-hd'), /30\.11\.2026/); assert.deepStrictEqual((await names()).sort(), ['איציק לחמני', 'גל רון'].sort());
  });

  await step('גובה בלי שיבוצים להיום: ״עדיין לא שובצו לך גביות להיום״; שיוך של המנהל מופיע מיד באותו דף', async () => {
    const { url } = await api('POST', '/api/clinks', { c: 'טל', perm: true });
    const t = await cctx.newPage(); await t.goto(url); await t.waitForSelector('.cp-empty');
    assert.match(await t.innerText('.cp-empty'), /עדיין לא שובצו לך גביות להיום/); assert.match(await t.innerText('.cp-hd'), /טל[\s\S]*30\.11\.2026/);
    await api('POST', `/api/accounts/${W30}/entry`, { key: 'R2', set: { c: 'טל' }, opId: 'as1' });
    await t.waitForSelector('.cp-row[data-k="R2"]', { timeout: 10000 });
    assert.deepStrictEqual(await names(t), ['רון בר']); await t.close();
  });

  await step('״חשבונות״: רשומה אחת לכל תאריך (״איסוף יום 29.11.2026״ / ״30.11.2026״); ״פתיחת יום חדש״ ו״איסוף יום — היום״ לא יוצרים כפילות', async () => {
    await api('POST', '/api/work-today', { opId: 'x1' }); await api('POST', '/api/work-today', { opId: 'x2' });
    const L = (await api('GET', '/api/accounts?kind=work')); const by = (d) => L.filter(a => a.date === d);
    assert.strictEqual(by('2026-11-29').length, 1); assert.strictEqual(by('2026-11-30').length, 1);
    assert.strictEqual(by('2026-11-29')[0].title, 'איסוף יום 29.11.2026'); assert.strictEqual(by('2026-11-30')[0].title, 'איסוף יום 30.11.2026');
    await o.goto(URL + '/#/acc/' + W30); await o.waitForSelector('#dnew'); await o.click('#dnew'); await o.waitForSelector('#dd');
    await o.fill('#dd', '2026-11-30'); await o.click('#ddgo'); await o.waitForFunction(() => /נפתח הדף הקיים של 30\.11\.2026/.test(document.body.textContent), null, { timeout: 10000 }); await o.waitForURL(new RegExp('#/acc/' + W30));
    assert.strictEqual((await api('GET', '/api/accounts?kind=work')).filter(a => a.date === '2026-11-30').length, 1);
  });

  await step('הדוח המלא של 29.11 מתוך ״חשבונות״ ו-PDF עם הסכומים שנשמרו; בקשות שממתינות לבדיקה נשארו ב-29.11', async () => {
    await o.goto(URL + '/#/accounts'); await o.waitForSelector('#alist .li');
    await o.click('.chips .chip[data-k="work"]'); // המסנן הקיים ״איסוף יום״
    const it = o.locator('#alist .li', { hasText: 'איסוף יום 29.11.2026' }); assert.strictEqual(await it.count(), 1, 'רשומה אחת ל-29.11');
    assert.strictEqual(await o.locator('#alist .li', { hasText: 'איסוף יום 30.11.2026' }).count(), 1);
    await it.click();
    await o.waitForURL(new RegExp('#/acc/' + W29)); await o.waitForSelector('.li[data-key="A"]');
    assert.match((await o.locator('.li[data-key="A"]').textContent()).replace(/\s+/g, ' '), /נגבה בפועל 400 ₪/);
    assert.ok((await o.locator('#cev-card .cev-i.new').count()) >= 2, 'הבקשות של 29.11 ממתינות לבדיקה');
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-wpdf-file]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    const txt = (await o.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(txt, /תאריך הדוח: .*29\.11\.2026/); assert.match(txt, /19:00 ✓ איציק לחמני נגבה חלקית 1,650 ₪ 400 ₪/); assert.match(txt, /הוצאות \(דלק 50\)/);
    assert.ok(!/גל רון/.test(txt), 'רק 29.11');
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

// בדיקת קבלה: אייקון שכבר שמור במסך הבית (״הגבייה שלי״ של גובה / ״איסוף כללי״ של המנהל) — גם אם נשמר מדף של יום מסוים
// (כמו בצילום: ?all=<הרשימה של 29.11>) — נפתח תמיד לדף שפורסם להיום לפי שעון ישראל. השעון של השרת מוזז 29.11 → 30.11.2026.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8599, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-icon-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', ALLOW_TEST_CLOCK: '1', DAY_TICK_MS: '300' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  // ״נפתח מהאייקון במסך הבית״ (מצב standalone באייפון)
  const homeApp = async (opts = {}) => { const x = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', ...opts }); await x.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true })); return x; };
  const mctx = await homeApp();
  const login = async (p) => { await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis'); };
  const m0 = await mctx.newPage(); await login(m0);
  const api = async (method, u, body) => { const r = await mctx.request.fetch(URL + u, { method, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const clock = (iso) => api('POST', '/api/test/clock', { iso });
  await clock('2026-11-29T15:00:00+02:00');
  const mk = async (date, entries) => { const { id } = await api('POST', '/api/accounts', { kind: 'work', date, opId: 'w' + date }); const a = await api('GET', '/api/accounts/' + id); const d = { ...a, entries }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + id, { data: d, baseVersion: a._version, opId: 'f' + date }); return id; };
  const W29 = await mk('2026-11-29', [{ _k: 'A', n: 'שלום בילבי', a: 300, c: 'בן', t: '10:00', s: 'נאסף' }, { _k: 'B', n: 'דודו גולן', a: 300, c: 'בן', t: '16:00', s: 'נאסף' }, { _k: 'R', n: 'רון בר', a: 700, c: 'רובי', t: '09:00', s: 'נאסף' }]);
  const { url: DAY29 } = await api('POST', '/api/clinks', { workId: W29, c: 'בן' });
  // ״האייקונים שנשמרו ביום הראשון״ — בדיוק הכתובות שנפתחות מהם: דף הגובה של 29.11, והדף הכללי של הרשימה של 29.11
  const ICON_COLL = DAY29, ICON_ALL = URL + '/coll.html?all=' + W29;
  const cctx = await homeApp();
  const pages = (p) => p.on('pageerror', e => errs.push(e.message));
  const names = async (p) => (await p.locator('.cp-row .cp-n b').allInnerTexts()).map(x => x.trim());
  const amounts = async (p) => (await p.locator('.cp-row .cp-a').allInnerTexts()).map(numOf);
  const head = async (p) => (await p.innerText('.cp-hd')).replace(/\s+/g, ' ');
  let c, m;

  await step('יום ראשון (29.11): האייקון של הגובה ושל המנהל נפתחים לדף של היום', async () => {
    c = await cctx.newPage(); pages(c); await c.goto(ICON_COLL); await c.waitForURL(/coll\.html\?k=/); await c.waitForSelector('.cp-row');
    assert.match(await head(c), /29\.11\.2026/); assert.deepStrictEqual((await names(c)).sort(), ['דודו גולן', 'שלום בילבי'].sort());
    m = await mctx.newPage(); pages(m); await m.goto(ICON_ALL); await m.waitForURL(/coll\.html\?all=today/); await m.waitForSelector('.cp-blk');
    assert.match(await head(m), /איסוף כללי.*29\.11\.2026 · 3 מתוך 3 נאספו/);
    assert.strictEqual(await m.getAttribute('meta[name="apple-mobile-web-app-title"]', 'content'), 'איסוף כללי');
  });

  await step('יום שני (30.11) — הדפים של אתמול נשארו ברקע; עוד לא פורסם: ״טרם פורסם דף גבייה להיום״ עם התאריך', async () => {
    await clock('2026-11-30T08:00:00+02:00');
    for (const p of [c, m]) await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    await c.waitForSelector('.cp-unpub', { timeout: 10000 }); assert.match(await c.innerText('.cp-unpub'), /טרם פורסם דף גבייה להיום[\s\S]*30\.11\.2026/); assert.strictEqual(await c.locator('.cp-row').count(), 0);
    await m.waitForSelector('.cp-unpub', { timeout: 10000 }); assert.match(await m.innerText('.cp-unpub'), /טרם פורסם דף גבייה להיום[\s\S]*30\.11\.2026/);
  });

  let W30, DAY30;
  await step('המנהל מפרסם ומשתף את דף 30.11 (לקוחות וסכומים אחרים): המסכים הפתוחים מציגים אותו לבד; האייקון = בדיוק הקישור החדש', async () => {
    W30 = await mk('2026-11-30', [{ _k: 'X1', n: 'אושר שועה', a: 3250, c: 'בן', t: '09:00' }, { _k: 'X2', n: 'אדיר לביא', a: 2200, c: 'בן', t: '11:00' }, { _k: 'X3', n: 'זאזא באזוב', a: 900, c: 'בן', t: '12:30', s: 'נאסף' }, { _k: 'X4', n: 'רון בר', a: 1100, c: 'רובי', t: '10:00' }]);
    DAY30 = (await api('POST', '/api/clinks', { workId: W30, c: 'בן' })).url;
    await c.waitForSelector('.cp-row[data-k="X1"]', { timeout: 10000 }); await m.waitForSelector('.cp-row[data-k="X4"]', { timeout: 10000 });
    const ref = await (await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' })).newPage(); await ref.goto(DAY30); await ref.waitForSelector('.cp-row'); // הקישור החדש מוואטסאפ
    const dRef = (await head(ref)).match(/\d{2}\.\d{2}\.\d{4}/)[0]; assert.strictEqual(dRef, '30.11.2026');
    assert.strictEqual((await head(c)).match(/\d{2}\.\d{2}\.\d{4}/)[0], dRef);
    assert.deepStrictEqual(await names(c), await names(ref)); assert.deepStrictEqual(await amounts(c), await amounts(ref));
    assert.deepStrictEqual([await c.innerText('#cp-s-exp'), await c.innerText('#cp-s-got'), await c.innerText('#cp-s-left')], [await ref.innerText('#cp-s-exp'), await ref.innerText('#cp-s-got'), await ref.innerText('#cp-s-left')]);
    assert.strictEqual(await c.getAttribute('[data-ck="X3"]', 'aria-checked'), 'true', 'סימוני ״נאסף״ מאותו דף');
    assert.match(await head(m), /30\.11\.2026 · 1 מתוך 4 נאספו/);
  });

  await step('סגירה מלאה ופתיחה מחדש מאותם אייקונים ישנים (בלי וואטסאפ ובלי קיצור חדש): ישר ל-30.11 — אצל הגובה ואצל המנהל', async () => {
    await c.close(); await m.close();
    c = await cctx.newPage(); pages(c); await c.goto(ICON_COLL); await c.waitForURL(/coll\.html\?k=/); await c.waitForSelector('.cp-row');
    assert.match(await head(c), /30\.11\.2026/); assert.deepStrictEqual((await names(c)).sort(), ['אדיר לביא', 'אושר שועה', 'זאזא באזוב'].sort());
    m = await mctx.newPage(); pages(m); await m.goto(ICON_ALL); await m.waitForURL(/coll\.html\?all=today/); await m.waitForSelector('.cp-row[data-k="X4"]');
    assert.match(await head(m), /30\.11\.2026 · 1 מתוך 4 נאספו/); assert.deepStrictEqual(await m.locator('.cp-bh h2').allInnerTexts(), ['בן', 'רובי']);
    assert.strictEqual(numOf(await m.innerText('#cp-s-exp')), 7450);
  });

  await step('גבייה מהאייקון נרשמת לדף של היום (30.11) — לא לאתמול', async () => {
    await c.click('[data-ck="X1"]'); await c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    const w30 = await api('GET', '/api/accounts/' + W30), w29 = await api('GET', '/api/accounts/' + W29);
    assert.strictEqual(w30.entries.find(e => e._k === 'X1').s, 'נאסף'); assert.strictEqual(w29.entries.length, 3);
    await m.waitForFunction(() => document.querySelector('[data-ck="X1"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 8000 });
  });

  await step('אין חיבור כשהמסך של אתמול נשאר פתוח ליום הבא: ״אין חיבור לעדכון דף הגבייה״ — ואי אפשר לרשום עליו בטעות', async () => {
    await c.clock.setFixedTime(new Date('2026-12-01T08:00:00+02:00')); // הטלפון כבר ביום הבא, הדף מציג את 30.11
    await cctx.setOffline(true);
    await c.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    await c.waitForSelector('.cp-stale', { timeout: 10000 }); assert.match(await c.innerText('.cp-stale'), /אין חיבור לעדכון דף הגבייה/);
    await c.click('[data-ck="X2"]'); await c.waitForTimeout(500);
    assert.match(await c.innerText('#cp-st'), /אין חיבור לעדכון דף הגבייה/);
    assert.strictEqual(await c.getAttribute('[data-ck="X2"]', 'aria-checked'), 'false');
    await cctx.setOffline(false); await c.waitForTimeout(1500);
    assert.strictEqual((await api('GET', '/api/accounts/' + W30)).entries.find(e => e._k === 'X2').s || '', '', 'לא נרשם');
  });

  await step('הדוח של 29.11 נשאר בהיסטוריה לפי התאריך שלו', async () => {
    const r = await m0.goto(URL + '/#/acc/' + W29); await m0.waitForSelector('.kpis'); assert.match(await m0.innerText('.band'), /29\.11\.2026/);
    assert.strictEqual((await api('GET', '/api/accounts/' + W29)).entries.filter(e => e.s === 'נאסף').length, 3);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

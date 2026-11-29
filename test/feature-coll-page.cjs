// בדיקת קבלה: דף הגבייה החי של הגובה (קישור מתוך ה-PDF ומהוואטסאפ), בלי כניסה, באייפון.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8576, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cp-'));
const OUT = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cp-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', acceptDownloads: true });
  const o = await octx.newPage(); const errs = []; o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.addInitScript(() => { try { delete Navigator.prototype.canShare; delete Navigator.prototype.share; } catch { /* */ } });
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
    { _k: 'A', n: 'אבי אלון', a: 400, c: 'רפי', t: '09:00', p: '0501111111' }, { _k: 'B', n: 'בני ברק', a: 300, c: 'רפי', t: '10:00' }, { _k: 'C', n: 'כרמל כהן', a: 500, c: 'רפי', t: '16:00' },
    { _k: 'D', n: 'דנה דור', a: 200, c: 'רפי' }, { _k: 'T', n: 'של טל', a: 900, c: 'טל', t: '08:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(e => e._k === k);
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); // הטלפון של הגובה — בלי כניסה
  let c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const order = () => c.locator('.cp-row').evaluateAll(rs => rs.map(r => r.dataset.k));
  const sum = async () => (await c.locator('.cp-sum:not(.cp-sum2) b').allInnerTexts()).map(numOf);
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  let LINK;

  await step('PDF של רפי: כפתור ״פתח ועדכן את דף הגבייה״ לחיץ בתוך הקובץ; אותו קישור גם בהודעת הוואטסאפ', async () => {
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('[data-wper="רפי"]');
    await o.waitForFunction(() => /coll\.html#/.test(decodeURIComponent(document.querySelector('[data-wwa="רפי"]')?.href || '')), null, { timeout: 10000 });
    const wa = decodeURIComponent(await o.getAttribute('[data-wwa="רפי"]', 'href')); LINK = (/פתח ועדכן את דף הגבייה: (\S+)/.exec(wa) || [])[1]; assert.ok(LINK && LINK.includes('/coll.html#'), wa);
    const [dl] = await Promise.all([o.waitForEvent('download', { timeout: 60000 }), o.click('[data-wper="רפי"]')]); const f = path.join(OUT, 'rafi.pdf'); await dl.saveAs(f);
    const raw = fs.readFileSync(f).toString('latin1'); const m = /\/URI \(([^)]+)\)/.exec(raw); assert.ok(m, 'יש קישור לחיץ ב-PDF'); assert.strictEqual(m[1], LINK);
    execFileSync('pdftoppm', ['-r', '60', '-png', '-f', '1', '-l', '1', f, path.join(OUT, 'rafi')]);
  });
  await step('פתיחת הקישור בטלפון (בלי כניסה): רק הרשימה של רפי, ממוינת לפי שעה, בלי שעה — בסוף', async () => {
    await c.goto(LINK); await c.waitForSelector('.cp-row');
    assert.deepStrictEqual(await order(), ['A', 'B', 'C', 'D']); assert.match(await c.innerText('.cp-hd'), /רפי/);
    assert.ok(!(await c.innerText('#cp')).includes('של טל'));
    assert.deepStrictEqual(await sum(), [1400, 0, 1400]);
  });
  await step('סימון כרמל: ✓ ירוק וקו דק לכל אורך השורה; ״נשמר ✓״ רק אחרי השמירה; גם באיסוף יום', async () => {
    await c.click('[data-ck="C"]'); await saved();
    const row = c.locator('.cp-row[data-k="C"]'); assert.strictEqual(await row.getAttribute('class'), 'cp-row got'); assert.strictEqual(await c.getAttribute('[data-ck="C"]', 'aria-checked'), 'true');
    const line = await row.evaluate(el => { const s = getComputedStyle(el, '::after'); const r = el.getBoundingClientRect(); return { h: s.height, top: s.top, l: s.insetInlineStart || s.left, w: parseFloat(s.width) || 0, rw: r.width }; });
    assert.strictEqual(line.h, '1.5px'); assert.ok(line.w > line.rw - 30, 'הקו לכל אורך השורה');
    assert.strictEqual((await ent('C')).s, 'נאסף'); assert.deepStrictEqual(await sum(), [1400, 500, 900]);
  });
  await step('״נגבה חלקית״ 450 מתוך 500 ושעה (16:00 → 09:30) בשורה המסומנת: השורה עוברת בין 09:00 ל-10:00 ונשארת מסומנת; נשמר לפי הלקוח', async () => {
    await c.click('[data-ep="C"]'); await c.fill('#cp-in', '450'); await c.click('[data-eok]'); await saved(); // הסכום שנגבה בפועל; המתוכנן נשאר 500
    await c.click('[data-et="C"]'); await c.fill('#cp-in', ''); await c.type('#cp-in', '0930'); assert.strictEqual(await c.inputValue('#cp-in'), '09:30'); await c.click('[data-eok]'); await saved();
    assert.deepStrictEqual(await order(), ['A', 'C', 'B', 'D']); assert.strictEqual(await c.getAttribute('[data-ck="C"]', 'aria-checked'), 'true');
    const e = await ent('C'); assert.deepStrictEqual([e.a, e.ga, e.t, e.s], [500, 450, '09:30', 'נאסף']); assert.deepStrictEqual(await sum(), [1400, 450, 950]);
    const A = await ent('A'), B = await ent('B'); assert.deepStrictEqual([A.a, A.t, A.s || '', B.a, B.t, B.s || ''], [400, '09:00', '', 300, '10:00', '']);
  });
  await step('באיסוף יום (המשרד): נגבה בפועל 450 אצל רפי; סה״כ וסיכומים זהים לדף הגובה', async () => {
    await o.reload(); await o.waitForSelector('.wgcard[data-wg="רפי"]');
    const g = (await o.locator('.wgcard[data-wg="רפי"] .grid > div b').allInnerTexts()).map(numOf); assert.deepStrictEqual(g.slice(0, 3), await sum());
  });
  await step('סגירה ופתיחה מחדש של אותו קישור — המצב האחרון; ביטול הסימון: כל ה-500 חוזרים לממתין, גם באיסוף יום', async () => {
    await c.close(); c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message)); await c.goto(LINK); await c.waitForSelector('.cp-row');
    assert.deepStrictEqual(await order(), ['A', 'C', 'B', 'D']); assert.strictEqual(await c.getAttribute('[data-ck="C"]', 'aria-checked'), 'true'); assert.match(await c.innerText('.cp-row[data-k="C"] .cp-pl'), /מתוכנן 500 ₪ \| נגבה בפועל 450 ₪ \| נותר לגבייה 50 ₪/);
    await c.click('[data-ck="C"]'); await saved();
    assert.strictEqual(await c.getAttribute('.cp-row[data-k="C"]', 'class'), 'cp-row'); assert.deepStrictEqual(await sum(), [1400, 0, 1400]);
    const e = await ent('C'); assert.strictEqual(e.s, ''); assert.strictEqual(e.a, 500); assert.ok(e.ga == null);
    await o.reload(); await o.waitForSelector('.wgcard[data-wg="רפי"]');
    const g = (await o.locator('.wgcard[data-wg="רפי"] .grid > div b').allInnerTexts()).map(numOf); assert.deepStrictEqual(g.slice(0, 3), [1400, 0, 1400]);
  });
  await step('בלי חיבור: ״ממתינה לסנכרון״, ואחרי שהחיבור חוזר — נשמר פעם אחת ״נשמר ✓״', async () => {
    await cctx.setOffline(true); await c.click('[data-ck="B"]');
    await c.waitForFunction(() => /ממתינה לסנכרון/.test(document.querySelector('#cp-st')?.textContent || ''));
    assert.strictEqual(await c.getAttribute('[data-ck="B"]', 'aria-checked'), 'true'); assert.ok(!(await ent('B')).s);
    await cctx.setOffline(false); await saved(); assert.strictEqual((await ent('B')).s, 'נאסף');
    const h = (await api('GET', `/api/accounts/${W}/history`)).filter(x => x.item === 'B' && x.action === 'שינוי סטטוס'); assert.strictEqual(h.length, 1);
  });
  await step('PDF מעודכן: השעות והסכומים החדשים, ✓ וקו דק על השורות שנאספו; קישור שגוי — הודעה ברורה; אין שגיאות דף', async () => {
    const h = await o.evaluate(async (id) => { const m = await import('/js/features/work-tools-lib.js'); const a = await (await fetch('/api/accounts/' + id)).json(); return m.workHTML(m.wCollAcc({ kind: 'work', date: a.date, entries: a.entries, expenses: [] }, 'רפי')); }, W);
    assert.ok(/<tr class="done">[\s\S]*?<b class="okv">✓<\/b> בני ברק/.test(h), 'בני ברק — ✓ וקו'); assert.ok(h.includes('כרמל כהן') && h.includes('500') && h.includes('09:30'));
    assert.ok(!/okv">✓<\/b> כרמל כהן/.test(h), 'כרמל — כבר לא מסומנת');
    const bad = await cctx.newPage(); await bad.goto(URL + '/coll.html#xxxxxxxx'); await bad.waitForSelector('.note.err'); assert.match(await bad.innerText('.note.err'), /הקישור לא תקף/);
    await c.screenshot({ path: path.join(OUT, 'coll-page.png') });
    assert.deepStrictEqual(errs, []);
  });
  await b.close(); srv.kill(); console.log('   ' + OUT);
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

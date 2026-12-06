// ״איסוף כללי״ — כפתור ״חזרה״ (ומ״קישור ישיר״: ״למסך הראשי״). מחשב ואייפון. נתונים בדויים בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8644, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cb-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const mk = async (kind) => { const c = await b.newContext(kind === 'iphone' ? { ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' } : { viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); return c; };
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const login = async (p, u, pw) => { await p.goto(BASE + '/#/login'); await p.fill('input[name=u]', u); await p.fill('input[name=p]', pw); await p.click('form button'); await p.waitForFunction(() => !location.hash.startsWith('#/login')); await sleep(400); };
  try {
    const c0 = await mk('desktop'); const p0 = await c0.newPage(); await login(p0, 'owner', 'Owner-pass-1');
    const api = async (m, u, body) => { const x = await req(c0, m, u, body); if (x.s >= 400) throw new Error(u + ' ' + x.s + ': ' + JSON.stringify(x.j)); return x.j; };
    // יום קודם (לא היום) — כדי לבדוק שהתאריך שבחרתי חוזר, ולא ברירת המחדל
    const DATE = new Date(Date.now() - 86400e3).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-cb' })).id;
    { const d = await api('GET', '/api/accounts/' + W);
      d.entries = Array.from({ length: 30 }, (_, i) => ({ n: 'לקוח דמה ' + (i + 1), p: '050-00001' + String(i).padStart(2, '0'), a: 100 + i, c: i % 2 ? 'גובה דמה א' : 'גובה דמה ב', t: String(8 + (i % 10)).padStart(2, '0') + ':00', s: i % 3 ? '' : 'לא ענה' }));
      const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-cb' }); }
    await api('POST', '/api/users', { username: 'coll-a', name: 'גובה דמה א', role: 'collector', collector_name: 'גובה דמה א', password: 'Collector-pass-1' });
    await c0.close();

    for (const kind of ['desktop', 'iphone']) {
      const ctx = await mk(kind); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(kind + ': ' + e.message)); p.on('dialog', d => d.accept());
      await login(p, 'owner', 'Owner-pass-1');
      const totalGot = () => p.locator('[data-coll="__total"] td[data-l="נאסף"]').innerText();

      let y0 = 0, got0 = '';
      await step(`${kind}: ״לטיפול״ לתאריך שבחרתי ← גלילה למטה ← ״איסוף כללי״ — באותו חלון, עם כפתור ״חזרה →״ מימין מעל הכותרת`, async () => {
        await p.goto(BASE + '/#/todo?date=' + DATE); await p.waitForSelector('#td-colls');
        got0 = await totalGot();
        await p.evaluate(() => window.scrollTo(0, 600)); await sleep(150); y0 = await p.evaluate(() => window.scrollY); assert.ok(y0 > 300, 'יש גלילה ' + y0);
        await p.evaluate(() => window.scrollTo(0, 0)); await p.click('a:has-text("איסוף כללי")'); // לחיצה רגילה (הדפדפן גולל אליו) — ואז מחזירים את הגלילה למקום שנבחר
        await p.waitForURL(/coll\.html\?all=/); assert.strictEqual(ctx.pages().length, 1, 'לא נפתחה לשונית חדשה');
        await p.goBack(); await p.waitForSelector('#td-colls'); await p.evaluate(() => window.scrollTo(0, 600)); await sleep(150); y0 = await p.evaluate(() => window.scrollY);
        await p.evaluate(() => { const a = document.querySelector('a[href^="/coll.html?all="]'); a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); }); // בלי לגלול אל הכפתור
        await p.waitForURL(/coll\.html\?all=/); await p.waitForSelector('.cp-row');
        const bt = p.locator('.cp-back'); assert.strictEqual((await bt.innerText()).replace(/\s+/g, ' ').trim(), '→ חזרה');
        const bb = await bt.boundingBox(), hb = await p.locator('.cp-hd').boundingBox(), vw = p.viewportSize().width;
        assert.ok(bb.y + bb.height <= hb.y + 1, 'מעל הכותרת'); assert.ok(Math.abs((bb.x + bb.width) - (hb.x + hb.width)) < 3, 'צמוד לימין'); assert.ok(bb.height >= 44, 'גובה ' + bb.height); assert.ok(bb.x + bb.width <= vw);
        await shot(p, `cb-${kind}-1-all`);
      });

      await step(`${kind}: מסמנים ״נאסף״ בדף ← ״חזרה״ — לחיצה אחת חוזרת ל״לטיפול״ באותו תאריך ובאותו מקום, עם הנתונים המעודכנים`, async () => {
        const nGot = async () => (await req(ctx, 'GET', '/api/accounts/' + W)).j.entries.filter(e => e.s === 'נאסף').length; const n0 = await nGot();
        const on0 = await p.locator('.cp-ck[aria-checked="true"]').count();
        await p.locator('.cp-ck[aria-checked="false"]').first().click(); await p.waitForFunction((n) => document.querySelectorAll('.cp-ck[aria-checked="true"]').length > n, on0);
        for (let i = 0; i < 40 && (await nGot()) <= n0; i++) await sleep(150);
        await p.click('.cp-back'); await p.waitForURL(u => u.hash === '#/todo?date=' + DATE); await p.waitForSelector('#td-colls');
        await p.waitForFunction((g) => document.querySelector('[data-coll="__total"] td[data-l="נאסף"]').innerText !== g, got0, { timeout: 8000 });
        await sleep(300); const y = await p.evaluate(() => window.scrollY); assert.ok(Math.abs(y - y0) < 40, `גלילה ${y} מול ${y0}`);
        assert.strictEqual(await p.inputValue('#td-date'), DATE);
        await p.goBack(); await sleep(300); assert.ok(!/coll\.html/.test(p.url()), 'החזרה לא הוסיפה רשומה כפולה בהיסטוריה: ' + p.url());
        await shot(p, `cb-${kind}-2-back`);
      });

      await step(`${kind}: מתוך החשבון (״איסוף כללי״ של העורך) ← ״חזרה״ — לאותו חשבון`, async () => {
        await p.goto(BASE + '/#/acc/' + W); const btn = p.locator('[data-wpdf-all]'); await btn.first().waitFor({ timeout: 10000 });
        await btn.first().click(); await p.waitForURL(/coll\.html\?all=/); await p.waitForSelector('.cp-back');
        await p.click('.cp-back'); await p.waitForURL(u => u.hash === '#/acc/' + W);
      });

      await step(`${kind}: מעבר פנימי בדף (״הוסף לקוח להיום״) — ״חזרה״ עדיין מחזיר לתוכנה`, async () => {
        await p.goto(BASE + '/#/todo?date=' + DATE); await p.waitForSelector('#td-colls'); await p.click('a:has-text("איסוף כללי")'); await p.waitForSelector('.cp-back');
        await p.goto(BASE + '/coll.html?all=' + W + '&x=1', { referer: '' }); await p.waitForSelector('.cp-back');
        assert.strictEqual((await p.locator('.cp-back').innerText()).replace(/\s+/g, ' ').trim(), '→ חזרה');
        await p.click('.cp-back'); await p.waitForURL(u => u.hash === '#/todo?date=' + DATE);
      });
      await ctx.close();

      await step(`${kind}: פתיחה ישירה מקישור (חלון חדש) — ״למסך הראשי״ ← המסך הראשי של המנהל`, async () => {
        const c2 = await mk(kind); const q = await c2.newPage(); q.on('pageerror', e => errs.push(kind + ' direct: ' + e.message));
        await login(q, 'owner', 'Owner-pass-1'); const q2 = await c2.newPage(); q2.on('pageerror', e => errs.push(kind + ' direct: ' + e.message)); await q.close();
        await q2.goto(BASE + '/coll.html?all=' + W); await q2.waitForSelector('.cp-row');
        const t = (await q2.locator('.cp-back').innerText()).replace(/\s+/g, ' ').trim(); assert.strictEqual(t, '⌂ למסך הראשי');
        await shot(q2, `cb-${kind}-3-direct`);
        await q2.click('.cp-back'); await q2.waitForFunction(() => location.pathname === '/' && document.querySelector('.kpis'), null, { timeout: 10000 });
        await c2.close();
      });

      await step(`${kind}: גובה שפותח את הקישור ישירות — רואה רק את הלקוחות שלו, ו״למסך הראשי״ מוביל רק לאזור שלו`, async () => {
        const c3 = await mk(kind); const q = await c3.newPage(); q.on('pageerror', e => errs.push(kind + ' coll: ' + e.message));
        await login(q, 'coll-a', 'Collector-pass-1');
        const q2 = await c3.newPage(); q2.on('pageerror', e => errs.push(kind + ' coll: ' + e.message)); await q.close(); await q2.goto(BASE + '/coll.html?all=' + W); await q2.waitForSelector('.cp-back');
        assert.strictEqual((await q2.locator('.cp-back').innerText()).replace(/\s+/g, ' ').trim(), '⌂ למסך הראשי');
        assert.ok(!/גובה דמה ב/.test(await q2.locator('#cp').innerText()), 'לא רואה גובה אחר בדף');
        await shot(q2, `cb-${kind}-4-collector`);
        await q2.click('.cp-back'); await q2.waitForFunction(() => location.pathname === '/' && !!document.querySelector('#view') && !/טוען/.test(document.querySelector('#view').innerText), null, { timeout: 10000 }); await sleep(800);
        const txt = await q2.locator('#view').innerText(); assert.ok(!/גובה דמה ב/.test(txt), 'לא רואה גובה אחר');
        await c3.close();
      });
    }
    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('שגיאה:', e.message); results.push({ ok: 0 }); }
  await b.close(); srv.kill();
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})();

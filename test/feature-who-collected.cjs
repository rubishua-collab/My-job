// ״מי אסף?״ — גביות שלא צוין בהן מי אסף: המנהל קובע מי אסף בפועל, והכסף עובר לחשבון הנכון. נתונים בדויים בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8643, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-ub-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const A1 = 'גובה דמה א', B1 = 'גובה דמה ב';

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); o.on('dialog', d => d.accept());
  const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const api = async (m, u, body) => { const x = await req(octx, m, u, body); if (x.s >= 400) throw new Error(u + ' ' + x.s + ': ' + JSON.stringify(x.j)); return x.j; };
  try {
    await o.goto(BASE + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-ub' })).id;
    { const d = await api('GET', '/api/accounts/' + W); d.entries = [
      { n: 'לקוח דמה 1', p: '050-0000101', a: 300, c: A1, t: '10:00', s: '' },
      { n: 'לקוח דמה 2', p: '050-0000102', a: 200, c: A1, t: '11:00', s: '' },
      { n: 'לקוח דמה 3', p: '050-0000103', a: 500, c: B1, t: '12:00', s: '' },
      { n: 'לקוח דמה 4', p: '050-0000104', a: 100, c: A1, t: '13:00', s: '' },
    ]; const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-ub' }); }
    const E = Object.fromEntries((await api('GET', '/api/accounts/' + W)).entries.map(e => [e.n, e]));
    const toHand = async (c) => (await api('GET', '/api/between/account?c=' + encodeURIComponent(c))).now.toHand;

    await step('המנהל מסמן ״נאסף״ בלי ״מי אסף״ (3 גביות) — נספרות אצל הגובה האחראי ומופיעות ב״ממתין לפעולה שלי״', async () => {
      for (const n of ['לקוח דמה 1', 'לקוח דמה 2', 'לקוח דמה 3']) await api('POST', `/api/accounts/${W}/mark`, { key: E[n]._k, s: 'נאסף', by: '', opId: 'm' + n });
      await api('POST', `/api/accounts/${W}/mark`, { key: E['לקוח דמה 4']._k, s: 'נאסף', by: A1, opId: 'm4' }); // צוין — לא ברשימה
      assert.strictEqual(await toHand(A1), 600); assert.strictEqual(await toHand(B1), 500);
      assert.strictEqual((await api('GET', '/api/between/summary')).pending.unknownBy, 3);
      await o.goto(BASE + '/#/daily-coll'); await o.waitForSelector('#dc-ub'); assert.ok(/3 גביות בלי ״מי אסף״/.test(await o.locator('#dc-ub').innerText()));
    });

    await step('מסך ״מי אסף?״ — 3 גביות לפי תאריך, עם הגובה האחראי והסכום', async () => {
      await o.click('#dc-ub a'); await o.waitForSelector('[data-ub]');
      assert.strictEqual(await o.locator('[data-ub]').count(), 3);
      await shot(o, 'ub-1-list');
    });

    await step('לקוח 1 נאסף בפועל על ידי גובה ב — 300 ₪ עוברים מ-א ל-ב', async () => {
      const row = o.locator('[data-ub]').filter({ hasText: 'לקוח דמה 1' }); const i = await row.getAttribute('data-ub');
      await o.selectOption(`[data-ub-sel="${i}"]`, B1); await o.click(`[data-ub-save="${i}"]`);
      await o.waitForFunction(() => document.querySelectorAll('[data-ub]').length === 2);
      assert.strictEqual(await toHand(A1), 300); assert.strictEqual(await toHand(B1), 800);
      const e = (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === E['לקוח דמה 1']._k); assert.strictEqual(e.by, B1);
    });

    await step('לקוח 2 נאסף על ידי שליח (שם חופשי) — נספר אצל השליח, לא אצל גובה א', async () => {
      const row = o.locator('[data-ub]').filter({ hasText: 'לקוח דמה 2' }); const i = await row.getAttribute('data-ub');
      await o.selectOption(`[data-ub-sel="${i}"]`, '~'); assert.ok(await o.isDisabled(`[data-ub-save="${i}"]`), 'בלי שם — אי אפשר לשמור');
      await o.fill(`[data-ub-name="${i}"]`, 'שליח דמה'); await o.click(`[data-ub-save="${i}"]`);
      await o.waitForFunction(() => document.querySelectorAll('[data-ub]').length === 1);
      assert.strictEqual(await toHand(A1), 100);
      assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === E['לקוח דמה 2']._k).by, 'שליח דמה');
    });

    let refs3;
    await step('״כולן — הגובה האחראי אסף בעצמו״ — לקוח 3 נשאר אצל ב; הרשימה מתרוקנת', async () => {
      refs3 = (await api('GET', '/api/between/unknown-by')).items[0].refs;
      await o.click('[data-ub-self]'); await o.waitForSelector('text=בכל הגביות מאז תחילת החשבון צוין מי אסף');
      assert.strictEqual(await toHand(B1), 800); assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === E['לקוח דמה 3']._k).by, '@');
      assert.strictEqual((await api('GET', '/api/between/summary')).pending.unknownBy, 0);
      await shot(o, 'ub-2-done');
    });

    await step('לא דורס ״מי אסף״ שכבר צוין (למשל במקביל מטלפון אחר)', async () => {
      const r = await api('POST', '/api/between/set-by', { items: [{ refs: refs3 }], by: A1, opId: 'again' }); assert.strictEqual(r.changed, 0);
      assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === E['לקוח דמה 3']._k).by, '@');
    });

    await step('הרשאות: גובה לא יכול לראות או לשנות', async () => {
      await api('POST', '/api/users', { username: 'coll-a', name: A1, role: 'collector', collector_name: A1, password: 'Collector-pass-1' });
      const cu = await b.newContext(); await req(cu, 'POST', '/api/login', { username: 'coll-a', password: 'Collector-pass-1' });
      assert.strictEqual((await req(cu, 'GET', '/api/between/unknown-by')).s, 403);
      assert.strictEqual((await req(cu, 'POST', '/api/between/set-by', { items: [{ refs: refs3 }], by: A1 })).s, 403); await cu.close();
    });

    await step('נרשם ביומן השינויים', async () => {
      const a = await api('GET', '/api/audit?limit=50').catch(() => null);
      const rows = Array.isArray(a) ? a : (a && (a.items || a.rows)) || [];
      assert.ok(rows.some(x => /מי אסף/.test(x.action || '')), 'יש רשומה ביומן');
    });

    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('שגיאה:', e.message); results.push({ ok: 0 }); }
  await b.close(); srv.kill();
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})();

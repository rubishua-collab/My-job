// בדיקת קבלה: ״הערה לגובה״ על שורת גבייה מסוימת — מתוך ״ערוך גבייה״ (מתחת ל״נגבה בפועל״, מעל ״שמור״/״ביטול״).
// אלירן גבסו בשני חלקים באותה שעה (1/2 400 ₪, 2/2 3 ₪): ההערה רק ליד ה־3 ₪, אצל הגובה מיד, בלי קפיצת גלילה ובלי שינוי בסכומים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8611, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cnote-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.addInitScript(() => { window.__stage = []; navigator.canShare = () => true; navigator.share = async () => {}; new MutationObserver(() => { const st = document.getElementById('wt-pdf-stage'); if (st && st.innerHTML.length > 50) window.__stage.push(st.innerHTML); }).observe(document, { childList: true, subtree: true }); });
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  const es = [];
  for (let i = 0; i < 10; i++) es.push({ _k: 'b' + i, n: 'לקוח בן ' + (i + 1), a: 300 + i, c: 'בן', t: String(8 + Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00') });
  es.push({ _k: 'E1', n: 'אלירן גבסו', a: 400, c: 'בן', t: '14:00', pp: '1/2', dg: 'g1' }, { _k: 'E2', n: 'אלירן גבסו', a: 3, c: 'בן', t: '14:00', pp: '2/2', dg: 'g1' });
  for (let i = 0; i < 6; i++) es.push({ _k: 'z' + i, n: 'לקוח מאוחר ' + (i + 1), a: 200, c: 'בן', t: '1' + (5 + i) + ':00' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: es }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: HOME } = await api('POST', '/api/clinks', { c: 'בן', perm: true });
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const oRow = (k) => o.locator(`.li[data-key="${k}"]`);
  const sums = async () => { const a = await api('GET', '/api/accounts/' + W); return a.entries.map(e => [e._k, e.a, e.s || '', e.ga ?? '']).join('|'); };
  const collTot = async () => c.evaluate(() => [...document.querySelectorAll('.cp-sum, .cp-tot, .cp-kpi')].map(x => x.textContent).join('|'));
  const setNote = async (k, v) => {
    await oRow(k).locator(`[data-edrow="${k}"]`).click(); const sel = `[data-ied="${k}"] [data-ei="cn"]`; await o.waitForSelector(sel);
    await o.fill(sel, v); await o.click(`[data-ied="${k}"] [data-esave]`); await o.waitForFunction((k) => !document.querySelector(`[data-ied="${k}"]`), k, { timeout: 10000 });
  };
  const watchScroll = async () => { await c.evaluate(() => { const r = document.querySelector('.cp-row[data-k="E2"]'); window.scrollBy(0, r.getBoundingClientRect().top - 300); }); await c.waitForTimeout(300); return c.evaluate(() => [window.scrollY, document.querySelector('.cp-row[data-k="E2"]').getBoundingClientRect().top]); };
  const cnOf = () => c.evaluate(() => [...document.querySelectorAll('.cp-cn')].map(x => [x.closest('.cp-row')?.dataset.k, x.textContent.trim()]));

  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.li[data-key="E2"]'); await o.waitForTimeout(500);
  await c.goto(HOME); await c.waitForSelector('.cp-row[data-k="E2"]');
  const S0 = await sums(), T0 = await collTot();

  await step('״ערוך גבייה״ על חלק 2/2: שדה ״הערה לגובה״ מתחת ל״נגבה בפועל״ ומעל ״שמור״ / ״ביטול״', async () => {
    await oRow('E2').locator('[data-edrow="E2"]').click(); const box = o.locator('[data-ied="E2"]'); await box.waitFor();
    const order = await box.evaluate((el) => { const all = [...el.querySelectorAll('[data-ei], [data-esave]')]; return all.map(x => x.dataset.ei || 'SAVE'); });
    assert.ok(order.indexOf('cn') > order.indexOf('g') && order.indexOf('cn') < order.indexOf('SAVE'), order.join(','));
    assert.match(await box.innerText(), /הערה לגובה/);
    await o.click('[data-ied="E2"] [data-close], [data-ied="E2"] [data-ecancel]').catch(async () => { await o.keyboard.press('Escape'); });
    await o.waitForFunction(() => !document.querySelector('[data-ied="E2"]'), null, { timeout: 5000 });
  });

  for (const [label, txt] of [['הוספה', 'החוב הזה על שקית'], ['עריכה', 'החוב הזה על שקית — לגבות מהאח']]) {
    await step(`${label}: ״${txt}״ — מיד אצל הגובה רק בשורת ה־3 ₪, גלילה במקום, סכומים זהים; גם בדף המנהל`, async () => {
      const [y0, t0] = await watchScroll(); await c.evaluate(() => { window.__noReload = true; });
      await setNote('E2', txt);
      await c.waitForFunction((t) => [...document.querySelectorAll('.cp-cn')].some(x => x.textContent.includes(t)), txt, { timeout: 10000 });
      assert.deepStrictEqual(await cnOf(), [['E2', '📝 הערה מהמנהל: ' + txt]]);
      const posOk = await c.evaluate(() => { const r = document.querySelector('.cp-row[data-k="E2"]'), n = r.querySelector('.cp-cn'), act = r.querySelector('.cp-acts'); return !act || n.getBoundingClientRect().top < act.getBoundingClientRect().top; });
      assert.ok(posOk, 'ההערה מעל כפתורי הפעולה');
      await c.waitForTimeout(500); const t1 = await c.evaluate(() => document.querySelector('.cp-row[data-k="E2"]').getBoundingClientRect().top);
      assert.ok(Math.abs(t1 - t0) <= 2, `קפיצת גלילה ${t0}→${t1}`); assert.ok(await c.evaluate(() => window.__noReload));
      assert.strictEqual(await sums(), S0); assert.strictEqual(await collTot(), T0);
      assert.strictEqual((await oRow('E2').locator('.cnote').innerText()).trim(), 'הערה לגובה: ' + txt);
      assert.strictEqual(await oRow('E1').locator('.cnote').count(), 0);
      const e = (await api('GET', '/api/accounts/' + W)).entries; assert.strictEqual(e.find(x => x._k === 'E2').cn, txt); assert.ok(!e.find(x => x._k === 'E1').cn);
    });
  }

  await step('PDF של בן: ההערה רק בשורת 3 ₪', async () => {
    await o.evaluate(() => { window.__stage = []; }); await o.click('[data-wper="בן"]');
    await o.waitForFunction(() => window.__stage.some(h => h.includes('אלירן')), null, { timeout: 30000 });
    const h = await o.evaluate(() => window.__stage.find(x => x.includes('אלירן')));
    assert.strictEqual((h.match(/הערה לגובה: החוב הזה על שקית/g) || []).length, 1);
    await o.waitForTimeout(800); await o.keyboard.press('Escape').catch(() => {});
  });

  await step('אחרי רענון — ההערה נשמרת אצל שניהם', async () => {
    await c.reload(); await c.waitForSelector('.cp-row[data-k="E2"] .cp-cn'); assert.strictEqual((await cnOf()).length, 1);
    await o.reload(); await o.waitForSelector('.li[data-key="E2"] .cnote');
  });

  await step('מחיקה: ההערה נעלמת מיד אצל הגובה ובדף המנהל, בלי תווית ריקה; גלילה וסכומים ללא שינוי', async () => {
    const [, t0] = await watchScroll(); await setNote('E2', '');
    await c.waitForFunction(() => !document.querySelector('.cp-cn'), null, { timeout: 10000 });
    assert.ok(!/הערה מהמנהל/.test(await c.innerText('body')));
    await c.waitForTimeout(500); const t1 = await c.evaluate(() => document.querySelector('.cp-row[data-k="E2"]').getBoundingClientRect().top); assert.ok(Math.abs(t1 - t0) <= 2, `קפיצה ${t0}→${t1}`);
    assert.strictEqual(await o.locator('.cnote').count(), 0); assert.ok(!/הערה לגובה:/.test(await o.innerText('.list, main').catch(() => '')));
    assert.strictEqual(await sums(), S0); const e = (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === 'E2'); assert.ok(!e.cn);
    await c.reload(); await c.waitForSelector('.cp-row[data-k="E2"]'); assert.strictEqual(await c.locator('.cp-cn').count(), 0);
  });

  await step('PDF אחרי מחיקה — בלי ההערה', async () => {
    await o.evaluate(() => { window.__stage = []; }); await o.click('[data-wper="בן"]');
    await o.waitForFunction(() => window.__stage.some(h => h.includes('אלירן')), null, { timeout: 30000 });
    assert.ok(!(await o.evaluate(() => window.__stage.find(x => x.includes('אלירן')))).includes('הערה לגובה'));
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

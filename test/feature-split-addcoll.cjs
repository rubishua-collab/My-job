// בדיקת קבלה: ״＋ הוספת גובה״ במסך הפיצול (בלי עריכה) — גובה חדש נשמר במאגר, נבחר מיד עם כרטיס ריק, ״שייך לקוח לגובה״,
// העברה לאיסוף היומי — הלקוח פעם אחת תחת הגובה שנבחר, והשיוך נשמר אחרי רענון.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8607, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-spc-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = '2026-12-03';
  const { id: SP } = await api('POST', '/api/accounts', { kind: 'split', date: DATE, opId: 's' });
  { const a = await api('GET', '/api/accounts/' + SP); const d = { ...a, records: [
    { _k: 's1', n: 'אבי לוי', a: 1000, c: 'בן', t: '10:00', ph: '0501111111' }, { _k: 's2', n: 'בני כהן', a: 700, c: 'בן', t: '11:00' }, { _k: 's3', n: 'גל רון', a: 500, c: 'בן', t: '12:00' },
    { _k: 's4', n: 'דנה בר', a: 900, c: 'רובי', t: '10:30' }] }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + SP, { data: d, baseVersion: a._version, opId: 'sf' }); }
  const card = (cn) => p.locator('.card', { has: p.locator('h2', { hasText: new RegExp('^' + cn + '$') }) }).first();
  const cardInfo = async (cn) => { const c = card(cn); return { total: numOf(await c.locator('.row.sp b').first().innerText()), n: numOf((await c.locator('.muted.small').first().innerText()).match(/(\d+) לקוחות/)?.[1] || '0') }; };
  const total = async () => (await api('GET', '/api/accounts/' + SP)).records.reduce((s, r) => s + r.a, 0);

  await p.goto(URL + '/#/acc/' + SP); await p.waitForSelector('.chips .chip[data-c=""]');

  await step('״＋ הוספת גובה״ בשורת הגובים, ליד ״כל הגובים״ — בלי מצב עריכה', async () => {
    assert.strictEqual(await p.evaluate(() => document.querySelector('.chips .chip[data-c=""]').nextElementSibling?.id), 'spaddc');
    assert.match(await p.innerText('#spaddc'), /＋ הוספת גובה/); assert.ok(!p.url().includes('edit=1'));
  });

  await step('גובה קיים במאגר: מוצג לבחירה (״קיים במאגר״)', async () => {
    await p.click('#spaddc'); await p.waitForSelector('#spc-n'); await p.waitForTimeout(300);
    await p.fill('#spc-n', 'רוב'); await p.waitForSelector('[data-spex="רובי"]'); assert.match(await p.innerText('#spc-ex'), /רובי[\s\S]*קיים במאגר/);
    await p.click('#sheet [data-close]:has-text("ביטול")');
  });

  await step('גובה חדש ״שמעון״ (לחיצה כפולה): רשומה אחת במאגר; נבחר מיד, כרטיס ״0 לקוחות״ ״0 ₪״ ו״שייך לקוח לגובה״', async () => {
    await p.click('#spaddc'); await p.fill('#spc-n', 'שמעון'); await p.dblclick('#spc-ok');
    await p.waitForSelector('.chip[data-c="שמעון"][aria-pressed="true"]', { timeout: 10000 });
    const all = await api('GET', '/api/collectors/all'); assert.strictEqual(all.filter(x => x.name === 'שמעון').length, 1);
    assert.deepStrictEqual(await cardInfo('שמעון'), { total: 0, n: 0 }); assert.ok(await card('שמעון').locator('[data-spassign]').isVisible());
  });

  let y0;
  await step('״שייך לקוח לגובה״ → בני כהן (מבן): אצל שמעון 1 לקוח 700 ₪, אצל בן 2 לקוחות 1,500 ₪; הסכום הכולל זהה', async () => {
    const t0 = await total();
    await card('שמעון').locator('[data-spassign]').click(); await p.waitForSelector('[data-spk="s2"]'); await p.click('[data-spk="s2"]');
    await p.waitForFunction(() => /בני כהן שויך לשמעון/.test(document.body.textContent), null, { timeout: 10000 });
    assert.deepStrictEqual(await cardInfo('שמעון'), { total: 700, n: 1 });
    await p.click('.chip[data-c=""]'); await p.waitForTimeout(300); assert.deepStrictEqual(await cardInfo('בן'), { total: 1500, n: 2 });
    assert.strictEqual(await total(), t0); const r = (await api('GET', '/api/accounts/' + SP)).records.find(x => x._k === 's2'); assert.strictEqual(r.c, 'שמעון');
  });

  await step('אחרי רענון — השיוך נשמר; התאריך נשאר', async () => {
    await p.reload(); await p.waitForSelector('.card'); assert.deepStrictEqual(await cardInfo('שמעון'), { total: 700, n: 1 }); assert.match(await p.innerText('.band'), /3\.12\.2026|03\.12\.2026/);
  });

  await step('העברה לאיסוף היומי: בני כהן פעם אחת, תחת שמעון', async () => {
    await p.goto(URL + '/#/xfer/' + SP); await p.waitForSelector('#xf-l .xfe'); await p.waitForTimeout(500);
    await p.dblclick('#xf-go'); await p.waitForURL(/#\/acc\//, { timeout: 15000 }); await p.waitForTimeout(800);
    const W = (await api('GET', '/api/accounts?kind=work')).filter(x => x.date === DATE); assert.strictEqual(W.length, 1);
    const w = await api('GET', '/api/accounts/' + W[0].id); const bc = w.entries.filter(e => e.n === 'בני כהן');
    assert.strictEqual(bc.length, 1, 'פעם אחת'); assert.strictEqual(bc[0].c, 'שמעון'); assert.strictEqual(bc[0].a, 700);
    await p.reload(); await p.waitForSelector('.li'); assert.ok((await p.locator('.li', { hasText: 'בני כהן' }).count()) === 1);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

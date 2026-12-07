// בדיקת קבלה: ״בקשות הלוואה״ → ״חישוב לפי ← החזר קבוע״ — מזינים החזר ומספר תשלומים, והריבית מחושבת (בלי ריבית מוקלדת).
// 20,000 ב-10 החזרים שבועיים של 2,600 → סה״כ 26,000, ריבית 6,000; חודשי — שמירה ופתיחה מחדש ואישור מסירה לפי אותו לוח.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8577, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-fp-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
(async () => {
  const C = await import(path.join(ROOT, 'public/js/calc.js'));
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const rowsOf = (sel) => p.locator(sel + ' tbody tr').evaluateAll(trs => trs.map(tr => [...tr.children].map(td => td.textContent.trim())));
  const prev = () => p.innerText('#rq-t-prev');
  const saved = () => p.waitForFunction(() => document.querySelector('#rq-form').hidden);
  const open = async () => { await p.goto(URL + '/#/requests-manage'); await p.waitForSelector('#rq-new'); await p.click('#rq-new'); };

  await step('שבועי: 20,000, החזר שבועי קבוע 2,600, 10 תשלומים, בלי ריבית — סה״כ 26,000, ריבית 6,000, ריבית שבועית מחושבת, יתרה 0', async () => {
    await open(); await p.fill('#rq-f-name', 'בדיקה שבועית'); await p.fill('#rq-f-amount', '20000');
    await p.fill('#rq-t-rate', '3'); // ריבית שהוקלדה קודם — לא משפיעה על החישוב האוטומטי
    await p.click('#rq-t-segW'); await p.click('#rq-t-segP');
    assert.ok(await p.locator('#rq-t-rate').isHidden(), 'שדה הריבית מוסתר'); assert.strictEqual((await p.innerText('#rq-t-payL')).trim(), 'החזר שבועי קבוע (₪)');
    assert.ok(await p.locator('#rq-t-n').isVisible(), 'שדה מספר התשלומים');
    await p.fill('#rq-t-pay', '2600');
    assert.match(await prev(), /הזן מספר תשלומים כדי לחשב את הריבית ולהציג את לוח הסילוקין/);
    await p.fill('#rq-t-n', '10'); await p.waitForSelector('#rq-t-sched tbody tr');
    const t = await prev(); assert.match(t, /סה״כ להחזר\s*26,000\.00/); assert.match(t, /סה״כ ריבית\s*6,000\.00/); assert.match(t, /ריבית מחושבת לשבוע\s*5\.079%/); assert.match(t, /מספר תשלומים\s*10/);
    const R = await rowsOf('#rq-t-sched'); assert.strictEqual(R.length, 10); assert.ok(R.every(r => r[3] === '2,600.00 ₪'), 'כל התשלומים 2,600'); assert.strictEqual(R[9][6], '0.00 ₪');
    // עדכון מיידי: סכום, החזר, מספר תשלומים ותדירות
    await p.fill('#rq-t-n', '12'); assert.match(await prev(), /סה״כ להחזר\s*31,200\.00/);
    await p.fill('#rq-t-pay', '2000'); assert.match(await prev(), /סה״כ ריבית\s*4,000\.00/);
    await p.fill('#rq-f-amount', '24000'); assert.match(await prev(), /ריבית מחושבת לשבוע\s*0%/); assert.match(await prev(), /סה״כ ריבית\s*0\.00/);
    await p.fill('#rq-f-amount', '25000'); assert.match(await prev(), /סך התשלומים נמוך מסכום ההלוואה\. הגדל את ההחזר או את מספר התשלומים/);
    assert.ok(await p.locator('#rq-t-schedW').isHidden());
    await p.fill('#rq-f-amount', '20000'); await p.fill('#rq-t-pay', '2600'); await p.fill('#rq-t-n', '10');
    await p.click('#rq-t-segM'); assert.match(await prev(), /ריבית מחושבת לחודש\s*5\.079%/); await p.click('#rq-t-segW');
    await p.click('#rq-save'); await saved();
    const q = (await api('GET', '/api/docs/loan_requests')).find(x => x.name === 'בדיקה שבועית');
    assert.strictEqual(q.sched.totalPay, 26000); assert.strictEqual(q.sched.totalInt, 6000); assert.strictEqual(q.sched.n, 10); assert.strictEqual(q.terms.auto, 1);
    assert.ok(Math.abs(+q.terms.rate - 5.0787) < 0.001, 'ריבית שנשמרה ' + q.terms.rate);
  });
  await step('מספר תשלומים ממספר השיקים; בלי מספר תשלומים — נשמר כטיוטה עם הודעה', async () => {
    await open(); await p.fill('#rq-f-name', 'טיוטה'); await p.fill('#rq-f-amount', '10000');
    await p.click('#rq-t-segP'); await p.fill('#rq-t-pay', '1000');
    assert.match(await prev(), /הזן מספר תשלומים/);
    await p.fill('#rq-f-chk', '12'); await p.waitForSelector('#rq-t-sched tbody tr');
    assert.match(await prev(), /סה״כ להחזר\s*12,000\.00/); assert.strictEqual(await p.getAttribute('#rq-t-n', 'placeholder'), 'לפי מספר השיקים: 12');
    await p.fill('#rq-f-chk', ''); assert.match(await prev(), /הזן מספר תשלומים כדי לחשב את הריבית/);
    await p.click('#rq-save'); await saved();
    const q = (await api('GET', '/api/docs/loan_requests')).find(x => x.name === 'טיוטה'); assert.ok(!q.sched, 'בלי לוח'); assert.strictEqual(q.terms.payAmt, '1000');
  });
  let QM;
  await step('חודשי: 20,000, החזר חודשי 2,600 × 10 — שמירה, פתיחה מחדש (אותו לוח), ואישור מסירה פותח הלוואה לפי אותו לוח', async () => {
    await open(); await p.fill('#rq-f-name', 'בדיקה חודשית'); await p.fill('#rq-f-amount', '20000');
    await p.click('#rq-t-segP'); assert.strictEqual((await p.innerText('#rq-t-payL')).trim(), 'החזר חודשי קבוע (₪)');
    await p.fill('#rq-t-pay', '2600'); await p.fill('#rq-f-chk', '10'); await p.waitForSelector('#rq-t-sched tbody tr'); // כל שיק = תשלום
    assert.match(await prev(), /ריבית מחושבת לחודש\s*5\.079%/); const tbl = await p.innerHTML('#rq-t-sched');
    await p.click('#rq-save'); await saved();
    await p.reload(); const card = p.locator('.rq-item', { hasText: 'בדיקה חודשית' }); await card.waitFor();
    assert.match(await card.textContent(), /ריבית מחושבת 5\.079% לחודש/);
    await card.locator('[data-rq-edit]').click(); await p.waitForSelector('#rq-t-sched tbody tr');
    assert.strictEqual(await p.getAttribute('#rq-t-segP', 'aria-pressed'), 'true'); assert.strictEqual(await p.inputValue('#rq-t-pay'), '2600'); assert.strictEqual(await p.inputValue('#rq-t-n'), ''); assert.strictEqual(await p.inputValue('#rq-f-chk'), '10');
    assert.strictEqual(await p.innerHTML('#rq-t-sched'), tbl, 'אותו לוח אחרי פתיחה מחדש');
    await p.click('#rq-cancel');
    QM = (await api('GET', '/api/docs/loan_requests')).find(x => x.name === 'בדיקה חודשית');
    const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
    await api('POST', '/api/loan-req/xfer', { id: QM.id, kind: 'work', date: DATE, accId: W, opId: 'x' });
    await api('POST', '/api/loan-req/give', { id: QM.id, c: 'טל', opId: 'g1' });
    const L = (await api('GET', '/api/docs/loans')).filter(l => l.fromReq === QM.id); assert.strictEqual(L.length, 1);
    const s = C.lnSchedule(L[0]); assert.strictEqual(s.rows.length, 10); assert.strictEqual(s.totalPay, 26000); assert.strictEqual(s.totalInt, 6000);
    assert.deepStrictEqual(s.rows.map(x => [x.date, x.payment, x.close]), QM.sched.rows.map(x => [x.date, x.payment, x.close]));
  });
  await step('״לפי מספר תשלומים״ לא השתנה: ריבית 2% × 10 — הריבית שהוקלדה נלקחת', async () => {
    await open(); await p.fill('#rq-f-amount', '5000'); await p.fill('#rq-t-rate', '2'); await p.fill('#rq-t-n', '10'); await p.waitForSelector('#rq-t-sched tbody tr');
    const s = C.lnSchedule({ amount: 5000, rate: 2, n: 10, type: 'month', date: DATE, mode: 'n' });
    assert.match(await prev(), new RegExp('סה״כ להחזר\\s*' + s.totalPay.toLocaleString('en-US', { minimumFractionDigits: 2 }).replace('.', '\\.')));
    assert.ok(!/ריבית מחושבת/.test(await prev())); assert.ok(await p.locator('#rq-t-rate').isVisible());
    // ב״הלוואות״ — ״החזר קבוע״ נשאר עם ריבית כמו היום
    await p.goto(URL + '/#/loans'); await p.waitForSelector('#ln-new'); await p.click('#ln-new'); await p.click('#ln-seg-p');
    assert.ok(await p.locator('#ln-f-rate').isVisible()); assert.ok(await p.locator('#ln-l-n').isHidden());
    assert.deepStrictEqual(errs, []);
  });
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

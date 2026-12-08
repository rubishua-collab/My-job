// בדיקת קבלה: ״גבייה מיוחדת״ בדף ״איסוף יום״. לקוח עם חוב רגיל 300 ₪ ושני חובות מיוחדים 200 + 150 אצל אותו גובה (רובי):
// באיסוף הרגיל שורה של 300, ב״גבייה מיוחדת״ שורה מאוחדת של 350. תשלום 100 → יתרה 250, ״נגבה״ +100 בדיוק (גם בחשבון הגובה).
// אחרי רענון, מעבר בין גובים ופתיחה מחדש; העברה לגובה אחר בפיצול מתעדכנת מיד; דף הגובה; במובייל השורה האחרונה גלויה.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8578, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-wsp-'));
const OUT = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-wsp-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const D = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const money = (s) => +String(s).replace(/[^\d.-]/g, '');
  // פיצול: חוב רגיל 300 של חיים לוי אצל רובי (+ לקוח של טל) → איסוף יום
  const { id: SID } = await api('POST', '/api/accounts', { kind: 'split', date: D, opId: 'mk' });
  { const a = await api('GET', '/api/accounts/' + SID), d = { ...a }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete d[k]);
    d.records = [{ _k: 'r1', n: 'חיים לוי', a: 300, c: 'רובי', t: '10:00', ph: '0501112233' }, { _k: 'r2', n: 'דנה טל', a: 400, c: 'טל', t: '11:00', ph: '0502223344' }];
    await api('PUT', '/api/accounts/' + SID, { data: d, baseVersion: a._version, opId: 'pu' }); }
  const sa = await api('GET', '/api/accounts/' + SID);
  const { workId: W } = await api('POST', '/api/split-tools/xfer', { splitId: SID, baseVersion: sa._version, date: D, workId: null, names: ['רובי', 'טל'], opId: 'xf',
    entries: sa.records.map(r => ({ sid: r._k, id: r._k, man: false, n: r.n, a: r.a, t: r.t, s: '', p: r.ph, c: r.c, h: '' })) });
  // גביות מיוחדות של אותו תאריך (נשמרו בפיצול): שני חובות של חיים לוי אצל רובי + חוב של משה אצל טל
  const SP = [{ n: 'חיים לוי', ph: '0501112233', bal: 200, c: 'רובי', note: 'הלוואה ישנה' }, { n: 'חיים לוי', ph: '0501112233', bal: 150, c: 'רובי', note: 'שיק חוזר' }, { n: 'משה כץ', ph: '0503334455', bal: 500, c: 'טל' }];
  const sp1 = await api('POST', '/api/specials', { date: D, splitId: SID, file: 'special.xlsx', rows: SP, opId: 'sp1' });
  const open = async () => { await p.goto(URL + '/#/acc/' + W); await p.waitForSelector('#wsp-panel'); };
  const kGot = async () => money(await p.locator('.kpi.good .v').innerText());
  const grp = () => p.locator('#wsp-panel .wsp-cust', { hasText: 'חיים לוי' });
  let got0;

  await step('״איסוף יום״: חוב רגיל 300 באיסוף הרגיל, ו״גבייה מיוחדת״ בתחתית (אחרי בקשות הלוואה) — שורה אחת 350 עם פירוט 2 חובות', async () => {
    await open();
    const reg = p.locator('.wgcard[data-wg="רובי"] [data-row]'); assert.strictEqual(await reg.count(), 1); assert.match(await reg.first().innerText(), /חיים לוי/); assert.match(await reg.first().innerText(), /300/);
    assert.strictEqual(await p.locator('.wgcard [data-row]').filter({ hasText: '350' }).count(), 0, 'החוב המיוחד לא ברשימה הרגילה');
    assert.strictEqual(await grp().count(), 1); assert.strictEqual(money(await grp().locator('[data-wsp-due]').innerText()), 350); assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 350);
    await grp().locator('summary').click(); const det = await grp().locator('.wsp-det').innerText(); assert.match(det, /200/); assert.match(det, /150/); assert.match(det, /שיק חוזר/);
    // מקום בדף: אחרי כל הכרטיסים (האחרון לפני סרגל הפעולות)
    const order = await p.evaluate(() => { const L = [...document.querySelectorAll('.wgcard, #lrq-panel, #wsp-panel')]; return L.map(x => x.id || 'wg'); }); assert.strictEqual(order[order.length - 1], 'wsp-panel');
    const blk = p.locator('#wsp-panel .wsp-coll'); assert.deepStrictEqual(await blk.evaluateAll(L => L.map(x => x.dataset.wspC)), ['טל', 'רובי']);
    assert.match(await p.locator('#wsp-panel .wsp-coll[data-wsp-c="רובי"] .wsp-ch').innerText(), /גבייה מיוחדת\s*350/);
    got0 = await kGot(); assert.strictEqual(got0, 0); assert.strictEqual(money(await p.locator('.kpi').first().locator('.v').innerText()), 700, '״צפוי״ — רק החובות הרגילים');
  });
  await step('תשלום 100 ב״גבייה מיוחדת״ (תשלום חלקי): יתרה 250, ״נגבה״ +100 בדיוק; החשבון של רובי +100', async () => {
    await grp().locator('[data-part]').click(); await p.fill('#wsp-panel [data-pv="amount"]', '100');
    await p.click('#wsp-panel [data-psave="pay"]'); await p.waitForFunction(() => !document.querySelector('#wsp-panel [data-pp]'));
    assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 250); assert.strictEqual(money(await grp().locator('[data-wsp-got]').innerText()), 100);
    assert.strictEqual(money(await grp().locator('[data-wsp-due]').innerText()), 350);
    assert.strictEqual(await kGot(), got0 + 100);
    assert.strictEqual(await p.locator('#wsp-panel .wsp-cust').count(), 2, 'התשלום לא נוסף כלקוח');
    const S = await api('GET', '/api/between/summary?date=' + D), rb = S.rows.find(x => x.c === 'רובי'); assert.strictEqual(rb.got, 100); assert.strictEqual(rb.due, 400, 'צפוי של רובי: 300 רגיל + 100 שנגבה');
    const w = await api('GET', '/api/accounts/' + W); assert.strictEqual(w.entries.filter(e => e.sp && e.s === 'נאסף').reduce((s, e) => s + (e.ga ?? e.a), 0), 100);
  });
  await step('אחרי רענון, מעבר בין גובים ופתיחה מחדש של אותו תאריך — אותה תוצאה', async () => {
    await p.reload(); await p.waitForSelector('#wsp-panel'); assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 250); assert.strictEqual(await kGot(), 100);
    await p.click('[data-c="טל"]'); assert.strictEqual(await grp().count(), 0); assert.strictEqual(await p.locator('#wsp-panel .wsp-cust').count(), 1); assert.match(await p.innerText('#wsp-panel'), /משה כץ/);
    await p.click('[data-c="רובי"]'); assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 250); assert.ok(!/משה כץ/.test(await p.innerText('#wsp-panel')));
    await p.fill('#fq', 'אין כזה'); await p.waitForSelector('#wsp-empty'); assert.strictEqual((await p.innerText('#wsp-empty')).trim(), 'אין גבייה מיוחדת לתאריך ולסינון שנבחרו');
    await p.fill('#fq', ''); await p.waitForTimeout(300); await p.click('[data-c=""]');
    await p.goto(URL + '/#/accounts'); await open(); assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 250); assert.strictEqual(await kGot(), 100);
  });
  await step('העברה לגובה אחר והוספת חוב בפיצול — משתקפות מיד באיסוף היום', async () => {
    const cur = await api('GET', '/api/specials?date=' + D);
    const rows = cur.rows.map(r => r.n === 'משה כץ' ? { ...r, c: 'רובי' } : r).concat([{ n: 'רינה אבן', ph: '0504445566', bal: 120, c: 'טל' }]);
    await api('POST', '/api/specials', { date: D, splitId: SID, edit: 1, rows, baseVersion: cur.version, opId: 'sp2' });
    await open(); assert.deepStrictEqual(await p.locator('#wsp-panel .wsp-coll[data-wsp-c="רובי"] .wsp-cust .nm').evaluateAll(L => L.map(x => x.textContent.replace(/\d+ חובות/, '').trim())), ['חיים לוי', 'משה כץ']);
    assert.match(await p.innerText('#wsp-panel .wsp-coll[data-wsp-c="טל"]'), /רינה אבן/); assert.ok(!/משה כץ/.test(await p.innerText('#wsp-panel .wsp-coll[data-wsp-c="טל"]')));
    assert.strictEqual(money(await grp().locator('[data-wsp-left]').innerText()), 250, 'התשלום נשמר'); assert.strictEqual(await kGot(), 100);
  });
  await step('דף הגובה (רובי): רק החובות שלו — 300 ברגיל, ״גבייה מיוחדת״ חיים לוי 350 / נאסף 100 / יתרה 250', async () => {
    const { url } = await api('POST', '/api/clinks', { workId: W, c: 'רובי' });
    const cp = await ctx.newPage(); cp.on('pageerror', e => errs.push('coll: ' + e.message)); await cp.goto(url.replace(/^https?:\/\/[^/]+/, URL)); await cp.waitForSelector('#cp-sp');
    const reg = await cp.locator('#cp > .cp-list .cp-row').evaluateAll(L => L.map(x => x.innerText)); assert.strictEqual(reg.length, 1); assert.match(reg[0], /חיים לוי/); assert.match(reg[0], /300/);
    assert.strictEqual(money(await cp.innerText('#cp-s-exp')), 300); assert.strictEqual(money(await cp.innerText('#cp-s-got')), 100);
    const g = cp.locator('.cp-spc', { hasText: 'חיים לוי' }); assert.strictEqual(money(await g.locator('[data-sp-due]').innerText()), 350); assert.strictEqual(money(await g.locator('[data-sp-left]').innerText()), 250);
    assert.ok(!/רינה אבן|דנה טל/.test(await cp.innerText('#cp')), 'רק של רובי');
    await cp.close();
  });
  await step('מובייל: השורה האחרונה ב״גבייה מיוחדת״ גלויה מעל סרגל הניווט וכפתור הוואטסאפ; בלי שגיאות דף', async () => {
    await open(); await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(400);
    const r = await p.evaluate(() => { const last = [...document.querySelectorAll('#wsp-panel .wsp-cust')].pop().getBoundingClientRect();
      const fixed = [...document.querySelectorAll('body *')].filter(el => { const cs = getComputedStyle(el); return (cs.position === 'fixed' || cs.position === 'sticky') && el.offsetHeight && el.getBoundingClientRect().top > innerHeight / 2; }).map(el => el.getBoundingClientRect().top);
      return { bottom: last.bottom, top: Math.min(innerHeight, ...fixed) }; });
    assert.ok(r.bottom <= r.top, `השורה האחרונה (${r.bottom}) מוסתרת ע״י סרגל (${r.top})`);
    // גם כשהשורה האחרונה בקצה התחתון של המסך — הנקודה התחתונה שלה לא מכוסה (סרגל ניווט / וואטסאפ / הודעות)
    const cov = await p.evaluate(async () => { const L = [...document.querySelectorAll('#wsp-panel .wsp-cust')].pop(); L.scrollIntoView({ block: 'end' }); await new Promise(r => setTimeout(r, 300));
      const R = L.getBoundingClientRect(), y = Math.min(R.bottom - 4, innerHeight - 1), el = document.elementFromPoint(R.left + R.width / 2, y); return { inside: !!(el && L.contains(el)), y, h: innerHeight, what: el ? el.className : '' }; });
    if (!cov.inside) { await p.evaluate(() => window.scrollBy(0, 200)); await p.waitForTimeout(300); }
    const cov2 = await p.evaluate(() => { const L = [...document.querySelectorAll('#wsp-panel .wsp-cust')].pop(), R = L.getBoundingClientRect(), el = document.elementFromPoint(R.left + R.width / 2, R.bottom - 4); return { inside: !!(el && L.contains(el)), bottom: R.bottom, what: el ? el.className : '' }; });
    assert.ok(cov2.inside, 'השורה האחרונה מכוסה: ' + JSON.stringify([cov, cov2]));
    await p.screenshot({ path: path.join(OUT, 'work-special-mobile.png') });
    assert.deepStrictEqual(errs, []);
  });
  await b.close(); srv.kill(); console.log('   ' + OUT);
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

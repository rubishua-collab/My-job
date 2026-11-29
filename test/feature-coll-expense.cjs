// בדיקת קבלה: הוצאות שהגובה רושם בדף הגבייה האישי שלו (מהקישור בוואטסאפ) — אייפון של הגובה + מסך המנהל.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8583, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cx-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  let o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const clean = (d) => { ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); await api('PUT', '/api/accounts/' + W, { data: clean({ ...a, entries: [
    { _k: 'A1', n: 'אבי לוי', a: 1000, c: 'אושר', t: '09:00' }, { _k: 'A2', n: 'בני כהן', a: 1000, c: 'אושר', t: '10:00' }, { _k: 'A3', n: 'גל רון', a: 800, c: 'אושר', t: '11:00' },
    { _k: 'R1', n: 'רון בר', a: 700, c: 'רובי', t: '09:30' }] }), baseVersion: a._version, opId: 'f' }); }
  // חשבון הגובים של אותו תאריך (לבדוק שההוצאה מופיעה גם בו, פעם אחת)
  const { id: C } = await api('POST', '/api/accounts', { kind: 'collectors', date: DATE, opId: 'c' });
  { const a = await api('GET', '/api/accounts/' + C); await api('PUT', '/api/accounts/' + C, { data: clean({ ...a, entries: [{ _k: 'c1', n: 'אבי לוי', a: 1000, c: 'אושר' }] }), baseVersion: a._version, opId: 'cf' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'אושר' });
  const { url: LINK_R } = await api('POST', '/api/clinks', { workId: W, c: 'רובי' });
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const sums = async (pg = c) => Object.fromEntries(await Promise.all(['exp', 'got', 'left', 'xp', 'net'].map(async k => [k, numOf(await pg.innerText('#cp-s-' + k))])));
  const wExp = async () => (await api('GET', '/api/accounts/' + W)).expenses || [];
  const cExp = async () => ((await api('GET', '/api/accounts/' + C)).entries || []).filter(e => e.k === 'e');
  const toastHas = (re) => o.waitForFunction((src) => [...document.querySelectorAll('.cev-t')].some(t => new RegExp(src).test(t.textContent)), re.source, { timeout: 10000 });
  const csVals = async () => (await o.locator('#cs-card tbody tr:not(.cs-old)', { hasText: 'אושר' }).first().locator('td.a').allInnerTexts()).map(numOf); // נגבה, הוצאות, נטו, נשאר

  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card'); await o.waitForTimeout(800); // מסך המנהל פתוח
  await c.goto(LINK); await c.waitForSelector('.cp-row');

  await step('דף הגבייה של אושר: ״＋ הוסף הוצאה״ מתחת לכרטיסי הסיכום; 2,800 לגבייה; ״ההוצאות שלי״ ריק', async () => {
    assert.deepStrictEqual(await sums(), { exp: 2800, got: 0, left: 2800, xp: 0, net: 0 });
    const order = await c.evaluate(() => { const s = document.querySelector('.cp-sum'), x = document.querySelector('[data-xopen]'); return !!(s.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING); });
    assert.ok(order, 'הכפתור מתחת לכרטיסים'); assert.match(await c.innerText('.cp-x'), /ההוצאות שלי/);
  });

  await step('סימון שנאספו 500 ₪ (גבייה חלקית): נאסף 500, נשאר 2,300', async () => {
    await c.click('[data-ep="A1"]'); await c.fill('#cp-in', '500'); await c.click('[data-eok]'); await saved();
    const s = await sums(); assert.deepStrictEqual([s.got, s.left], [500, 2300]);
  });

  await step('טופס הוצאה: שני שדות חובה — סכום ותיאור; בלי תיאור לא נשמר', async () => {
    await c.click('[data-xopen]'); await c.waitForSelector('#cp-xa');
    await c.fill('#cp-xa', '60'); await c.click('[data-xsave]');
    assert.match(await c.innerText('.cp-xf'), /כתוב תיאור להוצאה/);
    assert.strictEqual((await wExp()).length, 0);
  });

  await step('60 ₪ דלק → אישור שמירה, השדות מתנקים והטופס נשאר פתוח; 20 ₪ חניה ברצף (לחיצה כפולה) — שתי הוצאות בלבד', async () => {
    await c.fill('#cp-xn', 'דלק'); await c.click('[data-xsave]'); await saved();
    await c.waitForFunction(() => /ההוצאה נשמרה ✓ — דלק 60/.test(document.querySelector('.cp-xf')?.textContent || ''));
    assert.strictEqual(await c.inputValue('#cp-xa'), ''); assert.strictEqual(await c.inputValue('#cp-xn'), '');
    await c.fill('#cp-xa', '20'); await c.fill('#cp-xn', 'חניה'); await c.dblclick('[data-xsave]'); await saved();
    await c.waitForFunction(() => /ההוצאה נשמרה ✓ — חניה 20/.test(document.querySelector('.cp-xf')?.textContent || ''));
    await c.waitForTimeout(800);
    const xs = await wExp(); assert.deepStrictEqual(xs.map(x => [x.c, x.n, x.a]), [['אושר', 'דלק', 60], ['אושר', 'חניה', 20]]);
    assert.ok(await c.isVisible('#cp-xf'), 'הטופס נשאר פתוח');
  });

  await step('בדף: נאסף 500, נשאר לגבייה 2,300, סה״כ הוצאות 80, נטו למסירה 420; ״ההוצאות שלי״ — שעה, תיאור וסכום', async () => {
    assert.deepStrictEqual(await sums(), { exp: 2800, got: 500, left: 2300, xp: 80, net: 420 });
    const L = await c.locator('.cp-xi').allInnerTexts(); assert.strictEqual(L.length, 2);
    assert.match(L[0], /^\d{2}:\d{2}[\s\S]*דלק[\s\S]*60 ₪/); assert.match(L[1], /^\d{2}:\d{2}[\s\S]*חניה[\s\S]*20 ₪/);
  });

  await step('המנהל (מסך פתוח): עדכון מיידי עם שם הגובה, השעה, הסכום והתיאור; ב״עדכוני גובים״', async () => {
    await toastHas(/^\d{2}:\d{2} \| הוצאה \| אושר רשם הוצאה: דלק 60 ₪/); await toastHas(/אושר רשם הוצאה: חניה 20 ₪/);
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i')].filter(x => /רשם הוצאה/.test(x.textContent)).length === 2, null, { timeout: 10000 });
    assert.match(await o.locator('#cev-card .cev-i', { hasText: 'דלק' }).innerText(), /סכום: 60 ₪ · תיאור: דלק/);
  });

  await step('רענון הדף של הגובה ומסך המנהל: שתי ההוצאות נשמרו; הנטו 420 זהה בשני המסכים; פעם אחת באיסוף יום ובחשבון גובים', async () => {
    await c.reload(); await c.waitForSelector('.cp-row');
    assert.deepStrictEqual(await sums(), { exp: 2800, got: 500, left: 2300, xp: 80, net: 420 });
    await o.reload(); await o.waitForSelector('#cs-card');
    assert.deepStrictEqual(await csVals(), [500, 80, 420, 2300]);
    const w = await wExp(), ce = await cExp();
    assert.strictEqual(w.length, 2); assert.strictEqual(ce.length, 2);
    assert.deepStrictEqual(ce.map(e => [e.c, e.n, e.a]).sort(), [['אושר', 'דלק', 60], ['אושר', 'חניה', 20]].sort());
    assert.deepStrictEqual(ce.map(e => e.xk).sort(), w.map(x => x._k).sort(), 'אותה הוצאה — רשומה משותפת');
    const wa = await api('GET', '/api/accounts/' + W); assert.strictEqual(wa.date, DATE);
  });

  await step('כל גובה רואה ומוסיף הוצאות רק בדף שלו: אצל רובי אין את ההוצאות של אושר; הוצאה של רובי לא מופיעה אצל אושר', async () => {
    const r = await cctx.newPage(); await r.goto(LINK_R); await r.waitForSelector('.cp-row');
    assert.ok(!/דלק|חניה/.test(await r.innerText('.cp-x'))); assert.strictEqual(numOf(await r.innerText('#cp-s-xp')), 0);
    await r.click('[data-xopen]'); await r.fill('#cp-xa', '30'); await r.fill('#cp-xn', 'מונית'); await r.click('[data-xsave]');
    await r.waitForFunction(() => /ההוצאה נשמרה ✓/.test(document.querySelector('.cp-xf')?.textContent || ''));
    await c.reload(); await c.waitForSelector('.cp-row'); assert.ok(!/מונית/.test(await c.innerText('.cp-x'))); assert.strictEqual((await sums()).xp, 80);
    const pub = await (await cctx.request.get(URL + '/api/public/coll/' + LINK.split('#')[1])).json(); assert.ok(pub.exp.every(x => x.n !== 'מונית'));
    await r.close();
  });

  await step('הגובה בלי קליטה: ההוצאה ״ממתינה לסנכרון״; בחיבור — נשמרת פעם אחת', async () => {
    await cctx.setOffline(true);
    await c.click('[data-xopen]'); await c.fill('#cp-xa', '15'); await c.fill('#cp-xn', 'מים'); await c.click('[data-xsave]');
    await c.waitForFunction(() => /ממתינה לסנכרון/.test(document.querySelector('#cp-st')?.textContent || ''));
    assert.match(await c.innerText('.cp-x'), /מים[\s\S]*ממתינה לסנכרון/); assert.strictEqual((await sums()).net, 405);
    await cctx.setOffline(false); await c.evaluate(() => window.dispatchEvent(new Event('online'))); await saved();
    await c.waitForTimeout(500); await c.evaluate(() => window.dispatchEvent(new Event('online'))); await c.waitForTimeout(1000); // חיבור מחדש נוסף — לא נשלח שוב
    assert.strictEqual((await wExp()).filter(x => x.n === 'מים').length, 1);
    await c.reload(); await c.waitForSelector('.cp-row'); assert.deepStrictEqual(await sums(), { exp: 2800, got: 500, left: 2300, xp: 95, net: 405 });
  });

  await step('מסך המנהל סגור: הוצאה חדשה נשמרת בשרת ומופיעה ב״עדכוני גובים״ כשנפתח אותו', async () => {
    await o.close();
    await c.click('[data-xopen]'); await c.fill('#cp-xa', '10'); await c.fill('#cp-xn', 'קפה'); await c.click('[data-xsave]'); await saved();
    o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card .cev-i');
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i.new')].some(x => /אושר רשם הוצאה: קפה 10 ₪/.test(x.textContent)), null, { timeout: 10000 });
    assert.deepStrictEqual(await csVals(), [500, 105, 395, 2300]);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

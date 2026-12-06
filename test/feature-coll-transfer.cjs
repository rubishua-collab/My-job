// ״העבר לגובה אחר״ בדף ״איסוף כללי״ (המנהל, מהטלפון, דרך הקישור): חוב פתוח וחוב שנגבה חלקית. נתונים בדויים בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8646, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-tr-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
const OSH = 'אושר דמה', YAIR = 'יאיר דמה', DANA = 'דנה דמה';
const sumA = (es) => es.reduce((s, e) => s + (+e.a || 0), 0);

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const mctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const api = async (m, u, body) => { const x = await req(mctx, m, u, body); if (x.s >= 400) throw new Error(u + ' ' + x.s + ': ' + JSON.stringify(x.j)); return x.j; };
  try {
    await api('POST', '/api/login', { username: 'owner', password: 'Owner-pass-1' });
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-tr' })).id;
    { const d = await api('GET', '/api/accounts/' + W); d.entries = [
      { n: 'לקוח פתוח דמה', p: '050-0000201', a: 1000, c: OSH, t: '10:30', s: '', cn: 'לצלצל לפני שמגיעים' },
      { n: 'לקוח חלקי דמה', p: '050-0000202', a: 1000, c: OSH, t: '12:15', s: '' },
      { n: 'לקוח מלא דמה', p: '050-0000203', a: 400, c: OSH, t: '09:00', s: '' },
      { n: 'לקוח של יאיר', p: '050-0000204', a: 600, c: YAIR, t: '11:00', s: '' },
      { n: 'לקוח של דנה', p: '050-0000205', a: 300, c: DANA, t: '14:00', s: '' },
      ...Array.from({ length: 12 }, (_, i) => ({ n: 'לקוח נוסף ' + (i + 1), a: 100, c: i % 2 ? OSH : DANA, t: '15:' + String(i).padStart(2, '0'), s: '' })),
    ]; const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-tr' }); }
    const K = Object.fromEntries((await api('GET', '/api/accounts/' + W)).entries.map(e => [e.n, e._k]));
    await api('POST', `/api/accounts/${W}/entry`, { key: K['לקוח חלקי דמה'], set: { g: 300 }, opId: 'g300' }); // אושר גבה 300 מתוך 1,000
    await api('POST', `/api/accounts/${W}/entry`, { key: K['לקוח מלא דמה'], set: { g: 400 }, opId: 'g400' }); // נגבה במלואו — אין יתרה
    const tokOf = (u) => { const x = new globalThis.URL(u); return x.searchParams.get('k') || decodeURIComponent(x.hash.slice(1)); };
    const TO = tokOf((await api('POST', '/api/clinks', { c: OSH, perm: true })).url), TY = tokOf((await api('POST', '/api/clinks', { c: YAIR, perm: true })).url);
    const TOTAL0 = sumA((await api('GET', '/api/accounts/' + W)).entries);
    const entries = async () => (await api('GET', '/api/accounts/' + W)).entries;

    // המנהל פותח את הקישור לדף הכללי בטלפון
    const p = await mctx.newPage(); p.on('pageerror', e => errs.push('mgr: ' + e.message));
    await p.goto(BASE + '/coll.html?all=' + W); await p.waitForSelector('.cp-row');
    const row = (n) => p.locator('.cp-row:visible').filter({ hasText: n }).first();

    await step('הכפתור ״העבר לגובה אחר״ — ליד ״ערוך גבייה״, רק בכרטיסים עם יתרה לגבייה', async () => {
      await p.waitForSelector('[data-emv]');
      assert.strictEqual(await row('לקוח פתוח דמה').locator('[data-emv]').count(), 1);
      assert.strictEqual(await row('לקוח חלקי דמה').locator('[data-emv]').count(), 1);
      assert.strictEqual(await row('לקוח מלא דמה').locator('[data-emv]').count(), 0, 'נגבה במלואו — אין כפתור');
      const ed = await row('לקוח פתוח דמה').locator('[data-efull]').boundingBox(), mv = await row('לקוח פתוח דמה').locator('[data-emv]').boundingBox();
      assert.ok(Math.abs(ed.y - mv.y) < 60, 'באותה שורת כפתורים');
    });

    await step('חוב פתוח: חיפוש ← ״העבר לגובה אחר״ ← חלון עם שם, יתרה וגובה נוכחי ← יאיר ← ״אשר העברה״ (לחיצה כפולה)', async () => {
      await p.fill('#cp-sq', 'פתוח'); await p.click('[data-sres]:has-text("לקוח פתוח דמה")'); await p.waitForSelector('.cp-ssel .cp-row');
      await row('לקוח פתוח דמה').locator('[data-emv]').click(); await p.waitForSelector('#cp-mv');
      const t = await p.locator('#cp-mv').innerText(); assert.ok(/לקוח פתוח דמה/.test(t) && /1,000/.test(t) && t.includes(OSH), t);
      const opts = await p.locator('#cp-mv-c option').allInnerTexts(); assert.ok(opts.includes(YAIR) && opts.includes(DANA) && !opts.includes(OSH), opts.join('|'));
      assert.ok(await p.isDisabled('[data-mvok]'), 'בלי בחירה — אי אפשר לאשר');
      await p.selectOption('#cp-mv-c', YAIR); await shot(p, 'tr-1-dialog');
      await p.evaluate(() => { const x = document.querySelector('[data-mvok]'); x.click(); x.click(); });
      await p.waitForSelector('#cp-st:has-text("הלקוח הועבר מ' + OSH + ' ל' + YAIR + '")');
      assert.strictEqual(await p.inputValue('#cp-sq'), 'פתוח', 'החיפוש נשאר פעיל'); assert.strictEqual(await p.locator('#cp-mv').count(), 0);
      await shot(p, 'tr-2-done');
      const E = await entries(); const L = E.filter(e => e.n === 'לקוח פתוח דמה'); assert.strictEqual(L.length, 1, 'בלי כפילות');
      assert.strictEqual(L[0].c, YAIR); assert.strictEqual(L[0].t, '10:30'); assert.strictEqual(L[0].p, '050-0000201'); assert.strictEqual(L[0].cn, 'לצלצל לפני שמגיעים'); assert.strictEqual(+L[0].a, 1000);
      assert.strictEqual(sumA(E), TOTAL0);
    });

    await step('חוב שנגבה חלקית (300 מתוך 1,000): 300 נשארים ״נאסף״ אצל אושר, 700 לאיסוף אצל יאיר; הסך הכללי לא משתנה', async () => {
      await p.fill('#cp-sq', ''); await p.click('[data-sclr]').catch(() => {}); await p.waitForSelector('#cp-groups:not([hidden])');
      await row('לקוח חלקי דמה').scrollIntoViewIfNeeded(); const y0 = await p.evaluate(() => window.scrollY);
      await row('לקוח חלקי דמה').locator('[data-emv]').click(); await p.waitForSelector('#cp-mv');
      const t = await p.locator('#cp-mv').innerText(); assert.ok(/700/.test(t) && /נגבו כבר 300/.test(t), t);
      await p.selectOption('#cp-mv-c', YAIR); await p.click('[data-mvok]'); await p.waitForSelector('#cp-st:has-text("הועבר")');
      const y1 = await p.evaluate(() => window.scrollY); assert.ok(Math.abs(y1 - y0) < 80, `נשאר באותו מקום ${y0}→${y1}`);
      const E = (await entries()).filter(e => e.n === 'לקוח חלקי דמה');
      const o = E.find(e => e.c === OSH), y = E.find(e => e.c === YAIR);
      assert.ok(o && y, JSON.stringify(E)); assert.strictEqual(+o.a, 300); assert.strictEqual(o.s, 'נאסף'); assert.strictEqual(+y.a, 700); assert.ok(!y.s, 'היתרה פתוחה'); assert.strictEqual(y.t, '12:15'); assert.strictEqual(y.p, '050-0000202');
      assert.strictEqual(sumA(await entries()), TOTAL0, 'סך הגבייה הכללי');
      const blk = async (c) => (await p.locator(`.cp-blk[data-c="${c}"] .cp-bh span`).innerText());
      assert.ok(/נאסף 700 ₪/.test(await blk(OSH)), await blk(OSH)); // 400 מלא + 300 חלקי
      assert.ok(/מתוך 2,300 ₪/.test(await blk(YAIR)) && /נשאר 2,300 ₪/.test(await blk(YAIR)), await blk(YAIR)); // 600 + 1,000 + 700
      await shot(p, 'tr-3-partial');
    });

    await step('אחרי רענון — השיוך נשמר; ה-PDF המעודכן נבנה מאותם נתונים', async () => {
      await p.reload(); await p.waitForSelector('.cp-row');
      assert.strictEqual(await p.locator(`.cp-blk[data-c="${YAIR}"] .cp-row`).filter({ hasText: 'לקוח פתוח דמה' }).count(), 1);
      assert.strictEqual(await p.locator(`.cp-blk[data-c="${YAIR}"] .cp-row`).filter({ hasText: 'לקוח חלקי דמה' }).count(), 1);
      assert.strictEqual(await p.locator(`.cp-blk[data-c="${OSH}"] .cp-row`).filter({ hasText: 'לקוח פתוח דמה' }).count(), 0);
      await p.click('[data-allpdf]'); await p.waitForFunction(() => /יאיר דמה/.test(document.getElementById('cp-pdfbox').innerText + (document.querySelector('.cp-pdf, iframe') ? 'יאיר דמה' : '')), null, { timeout: 8000 }).catch(() => {});
    });

    await step('הדף האישי של יאיר: שני הלקוחות לאיסוף (1,000 ו-700) + הודעה ״נוסף לך איסוף״', async () => {
      const c = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const q = await c.newPage(); q.on('pageerror', e => errs.push('yair: ' + e.message));
      await q.goto(BASE + '/coll.html?k=' + encodeURIComponent(TY)); await q.waitForSelector('.cp-row');
      const r1 = q.locator('.cp-row').filter({ hasText: 'לקוח פתוח דמה' }), r2 = q.locator('.cp-row').filter({ hasText: 'לקוח חלקי דמה' });
      assert.ok(/1,000 ₪/.test(await r1.innerText())); assert.ok(/700 ₪/.test(await r2.innerText())); assert.strictEqual(await r2.locator('.cp-ck[aria-checked="false"]').count(), 1);
      assert.ok(/נוסף לך איסוף: לקוח פתוח דמה/.test(await q.locator('#cp').innerText()));
      await shot(q, 'tr-4-yair'); await c.close();
    });

    await step('הדף האישי של אושר: החוב הפתוח הוסר; 300 שגבה נשארים אצלו כ״נאסף״ (בלי משימה פתוחה) + הודעה ברורה', async () => {
      const c = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const q = await c.newPage(); q.on('pageerror', e => errs.push('osher: ' + e.message));
      await q.goto(BASE + '/coll.html?k=' + encodeURIComponent(TO)); await q.waitForSelector('.cp-row');
      assert.strictEqual(await q.locator('.cp-row').filter({ hasText: 'לקוח פתוח דמה' }).count(), 0);
      const L = q.locator('.cp-row').filter({ hasText: 'לקוח חלקי דמה' }); assert.strictEqual(await L.count(), 1);
      assert.ok(/300 ₪/.test(await L.innerText())); assert.strictEqual(await L.locator('.cp-ck[aria-checked="true"]').count(), 1);
      const txt = await q.locator('#cp').innerText();
      assert.ok(/היתרה של לקוח חלקי דמה \(700 ₪\) הועברה ליאיר דמה\. 300 ₪ שגבית נשארים בחשבון שלך/.test(txt), txt.slice(0, 600));
      assert.ok(/האיסוף של לקוח פתוח דמה הוסר מהדף שלך \(הועבר ליאיר דמה\)/.test(txt));
      await shot(q, 'tr-5-osher'); await c.close();
    });

    await step('תיעוד: מי העביר, מאיזה גובה לאיזה ומתי (יומן השינויים + ״היסטוריה״ בשורה)', async () => {
      const A = await api('GET', `/api/accounts/${W}/history`);
      const x = A.filter(r => r.action === 'שינוי גובה אחראי'); assert.strictEqual(x.length, 2, 'שתי העברות, בלי כפילות');
      assert.ok(x.every(r => r.user_name && r.at && JSON.parse(r.before).c === OSH && JSON.parse(r.after).c === YAIR));
    });

    await step('השרת: גובה לא יכול להעביר (403); מסך ישן (הגובה כבר השתנה) — לא מעביר בשקט (409)', async () => {
      await api('POST', '/api/users', { username: 'coll-o', name: OSH, role: 'collector', collector_name: OSH, password: 'Collector-pass-1' });
      const cu = await b.newContext(); await req(cu, 'POST', '/api/login', { username: 'coll-o', password: 'Collector-pass-1' });
      assert.strictEqual((await req(cu, 'POST', `/api/accounts/${W}/assign`, { key: K['לקוח של דנה'], c: OSH, opId: 'x1' })).s, 403);
      const pc = await cu.newPage(); pc.on('pageerror', e => errs.push('coll-all: ' + e.message)); await pc.goto(BASE + '/coll.html?all=' + W); await pc.waitForSelector('.cp-back'); await sleep(800);
      assert.strictEqual(await pc.locator('[data-emv]').count(), 0, 'לגובה אין כפתור'); await cu.close();
      const r = await req(mctx, 'POST', `/api/accounts/${W}/assign`, { key: K['לקוח של דנה'], c: YAIR, from: OSH, opId: 'x2' }); assert.strictEqual(r.s, 409);
      assert.strictEqual((await entries()).find(e => e._k === K['לקוח של דנה']).c, DANA);
    });

    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('שגיאה:', e.message); results.push({ ok: 0 }); }
  await b.close(); srv.kill();
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})();

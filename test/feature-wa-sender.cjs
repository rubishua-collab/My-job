// וואטסאפ עסקי — המספר השולח, עצירה מראש במספר בדיקה, מניעת שליחה כפולה, תיקון מספר במקום, ״נסה שוב לנכשלים בלבד״, נוסח משלי.
// נתונים בדויים במסד ריק ושרת Meta מדומה (test/fake-graph.js). לא נשלחת אף הודעה אמיתית ואין פנייה ללקוחות.
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8460, FPORT = PORT + 500, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-wasnd-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };

(async () => {
  const fake = await import(path.join(ROOT, 'test/fake-graph.js')).then(m => m.startFakeGraph({ port: FPORT, appUrl: URL, appSecret: 'testsecret', mode: 'sandbox' }));
  const env = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), WA_GRAPH_URL: 'http://localhost:' + FPORT, WA_TOKEN: 'TEST_TOKEN', WA_PHONE_NUMBER_ID: 'PN1', WA_BUSINESS_ACCOUNT_ID: 'WABA1', WA_APP_SECRET: 'testsecret', WA_VERIFY_TOKEN: 'verifyme', PUBLIC_URL: URL, COOKIE_SECURE: '0', OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', IMPORT_ON_START: '' };
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  global.SRV = srv;
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.route(/wa\.me|whatsapp\.com/, r => r.abort()); // אף חלון וואטסאפ לא נפתח
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); return { status: r.status(), json: await r.json().catch(() => null) }; };
  const shots = process.env.SHOTS; const shot = (n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  try {
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    await api('POST', '/api/wa/templates/sync', {});
    // רשימת איסוף בדויה: שתי שורות של אותו לקוח, מספר בינלאומי, מספר שגוי ומספר חסר
    const a = (await api('POST', '/api/accounts', { kind: 'work', date: '2026-12-06', opId: 'mk-ws' })).json;
    const d = (await api('GET', '/api/accounts/' + a.id)).json;
    d.entries = [
      { n: 'דמה אלף', p: '050-0000010', a: 1000, c: 'בן', t: '18:30', s: '' },
      { n: 'דמה אלף', p: '050-0000010', a: 500, c: 'בן', t: '19:00', s: '' },
      { n: 'דמה בית', p: '+972 50-000-0011', a: 700, c: 'בן', t: '17:45', s: '' },
      { n: 'דמה גימל', p: '050-0000012', a: 300, c: 'בן', t: '20:00', s: '' },
      { n: 'דמה שגוי', p: '12345', a: 150, c: 'בן', t: '18:10', s: '' },
      { n: 'דמה חסר', p: '', a: 200, c: 'בן', t: '18:00', s: '' },
    ];
    const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
    assert.strictEqual((await api('PUT', '/api/accounts/' + a.id, { data, baseVersion: d._version, opId: 'put-ws' })).status, 200);
    await api('POST', '/api/wa/consent', { phones: ['0500000010', '0500000011', '0500000012', '0500000013'], status: 'opt_in', source: 'נתוני בדיקה' });
    const openSheet = async () => {
      if (await p.locator('#sheet:not([hidden]) .x').count()) await p.click('#sheet .x');
      await p.goto(URL + '/#/acc/' + a.id); await p.waitForSelector('#selall');
      await p.check('#selall', { timeout: 8000 }).catch(async (e) => { await shot('fail-selall'); throw e; });
      await p.waitForFunction(() => /ל־\d+ לקוחות/.test(document.querySelector('#sendwa')?.innerText || ''), null, { timeout: 6000 });
      await p.click('#sendwa'); await p.waitForSelector('#wgo');
    };
    const batches = async () => (await api('GET', '/api/wa/batches')).json.filter(x => x.id !== 'hold-batch-1');

    await step('מספר בדיקה של Meta: מוצגת בעיה אחת לפני יצירת משלוח, הכפתור חסום, ושום משלוח לא נוצר', async () => {
      await openSheet();
      const note = await p.locator('#wsender.note.err').innerText(); assert.ok(/מספר בדיקה/.test(note) && /131030/.test(note), note);
      assert.ok(await p.locator('#wsender a[href="#/wa"]').count(), 'פעולת תיקון');
      assert.ok(await p.locator('#wgo').isDisabled(), 'הכפתור צריך להיות חסום');
      await shot('wa-sender-1-sandbox');
      const r = await api('POST', '/api/wa/batches', { batchId: 'force-1', items: [{ ref: 'x', name: 'דמה אלף', phone: '0500000010', amount: 1 }], template: 'collection_reminder', language: 'he' });
      assert.strictEqual(r.status, 409, JSON.stringify(r.json)); assert.ok(/מספר בדיקה/.test(r.json.error));
      assert.strictEqual((await batches()).length, 0); assert.strictEqual(fake.sent.length, 0);
      await p.click('#sheet .x');
    });
    await step('מסך החיבור: כרטיס ״המספר השולח״ עם מצב בדיקה והסבר מה נשאר לעשות', async () => {
      await p.goto(URL + '/#/wa'); await p.waitForSelector('#wa-sender');
      const t = await p.locator('#wa-sender').innerText(); assert.ok(/מספר בדיקה של Meta/.test(t) && /\+1 555/.test(t) && /WhatsApp Business/.test(t), t.slice(0, 300));
    });

    fake.ctl.mode = 'live';
    await step('131030 באמצע משלוח: הראשונה נכשלת, השאר ״נעצרו״ ולא נשלחים; ״נסה שוב לנכשלים בלבד״ אחרי תיקון', async () => {
      fake.ctl.reject131030 = true;
      const items = [1, 2, 3].map(i => ({ ref: 'h' + i, name: 'דמה עצירה ' + i, phone: '05000001' + (20 + i), amount: 100 * i, date: '2026-12-06' }));
      await api('POST', '/api/wa/consent', { phones: items.map(i => i.phone), status: 'opt_in', source: 'נתוני בדיקה' });
      const r = await api('POST', '/api/wa/batches', { batchId: 'hold-batch-1', opId: 'hold-batch-1', items, template: 'collection_reminder', language: 'he' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.json)); await sleep(1500);
      let B = (await api('GET', '/api/wa/batches/hold-batch-1')).json; assert.strictEqual(B.counts.failed, 1, JSON.stringify(B.counts)); assert.strictEqual(B.counts.held, 2, JSON.stringify(B.counts));
      await p.goto(URL + '/#/batch/hold-batch-1'); await p.waitForSelector('.kpis');
      assert.ok(await p.locator('.kpi', { hasText: 'נעצרו לפני שליחה' }).count(), 'קופסת ״נעצרו״');
      await shot('wa-sender-3-held');
      fake.ctl.reject131030 = false;
      const sentBefore = fake.sent.length;
      await p.goto(URL + '/#/batch/hold-batch-1'); await p.reload(); await p.waitForSelector('#retry:not([disabled])'); assert.ok(/לנכשלים בלבד \(3\)/.test(await p.locator('#retry').innerText()));
      await p.click('#retry'); await sleep(1800);
      B = (await api('GET', '/api/wa/batches/hold-batch-1')).json;
      assert.strictEqual(fake.sent.length - sentBefore, 3); assert.ok(!B.counts.failed && !B.counts.held, JSON.stringify(B.counts));
      // ניסיון חוזר נוסף לא שולח שוב הודעות שכבר התקבלו
      const again = await api('POST', '/api/wa/batches/hold-batch-1/retry', { opId: 'retry-again' }); assert.strictEqual(again.json.requeued, 0);
      assert.strictEqual(fake.sent.length - sentBefore, 3);
    });
    await step('מחובר מספר פעיל: ״שולח מ־״ ליד הכפתור, 3 לקוחות (שתי שורות אוחדו), תיקון מספר במקום → 4', async () => {
      if (await p.locator('#sheet:not([hidden]) .x').count()) await p.click('#sheet .x');
      await p.goto(URL + '/#/wa'); await p.waitForSelector('#sxre'); await Promise.all([p.waitForResponse(r => r.url().includes('/api/wa/consent')), p.click('#sxre')]); await p.waitForTimeout(300); await p.waitForSelector('#wa-sender .pill.ok', { timeout: 5000 }).catch(async () => { throw new Error('card: ' + (await p.locator('#wa-sender').innerText().catch(() => p.url()))); });
      await openSheet();
      const from = await p.locator('.actionbar').last().innerText(); assert.ok(/שולח מ־/.test(from) && /\+972 50-000-0000/.test(from), from);
      assert.ok(/ל־3 לקוחות/.test(await p.locator('#wgo').innerText()), await p.locator('#wgo').innerText());
      assert.ok(await p.locator('.pill', { hasText: '2 שורות אוחדו' }).count(), 'איחוד');
      const pv = await p.locator('[data-pv="972500000010"]').innerText(); assert.ok(/1,500/.test(pv), 'סכום כולל בהודעה: ' + pv);
      // מספר בינלאומי נקלט כמו מקומי
      assert.ok(await p.locator('[data-rc="972500000011"]').count(), '+972 נקלט');
      // תיקון מספר שגוי ליד השם
      const row = p.locator('[data-fix]', { hasText: 'דמה שגוי' }); await row.locator('input').fill('050-0000013'); await row.locator('button').click();
      await p.waitForFunction(() => /ל־4 לקוחות/.test(document.querySelector('#wgo')?.innerText || ''), null, { timeout: 6000 });
      assert.ok(await p.locator('[data-fix]', { hasText: 'דמה חסר' }).count(), 'לקוח בלי מספר נשאר לתיקון, והשאר נשלחים');
      await shot('wa-sender-2-ready');
    });
    let bid;
    await step('לחיצה כפולה: משלוח אחד, הודעה פרטית אחת לכל לקוח', async () => {
      const s0 = fake.sent.length;
      await p.locator('#wgo').dblclick(); await p.waitForURL(/#\/batch\//, { timeout: 8000 }); bid = p.url().split('/batch/')[1];
      await sleep(1500);
      const B = await batches(); assert.strictEqual(B.length, 1); assert.strictEqual(B[0].total, 4); assert.ok(/50-000-0000/.test(B[0].sender || ''), 'המספר השולח נשמר במשלוח');
      const to = fake.sent.slice(s0).map(s => s.to).sort(); assert.deepStrictEqual(to, ['972500000010', '972500000011', '972500000012', '972500000013']);
      assert.deepStrictEqual(fake.sent.find(s => s.to === '972500000010').params.slice(0, 2), ['דמה אלף', '1,500 ₪']);
    });
    await step('רענון ופתיחה מחדש + שליחה שוב של אותה בחירה לא שולחים שוב', async () => {
      await p.reload(); await p.waitForSelector('.kpis');
      const before = fake.sent.length;
      await openSheet(); await p.locator('#wgo').click(); await p.waitForURL(/#\/batch\//, { timeout: 8000 }); await sleep(800);
      assert.strictEqual(fake.sent.length, before, 'נשלחו שוב: ' + (fake.sent.length - before));
      assert.strictEqual((await batches()).length, 1, 'משלוח חוזר צריך להחזיר את הקיים');
    });
    await step('נוסח משלי: רק לקוח עם שיחה פתוחה (24 שעות) נכלל, השאר מסומנים מראש', async () => {
      await fake.inbound('972500000012', 'היי'); await sleep(300);
      await openSheet(); await p.selectOption('#wt', '__text'); await p.waitForSelector('#wtext');
      await p.fill('#wtext', 'שלום {שם}, יתרה {סכום} — בדיקה'); await p.waitForTimeout(200);
      assert.ok(/ל־1 לקוחות/.test(await p.locator('#wgo').innerText()), await p.locator('#wgo').innerText());
      assert.ok(await p.locator('.pill', { hasText: 'דורש תבנית מאושרת' }).count() >= 3);
      assert.ok(/שלום דמה גימל, יתרה 300 ₪ — בדיקה/.test(await p.locator('[data-pv="972500000012"]').innerText()));
      const before = fake.sent.length;
      await p.locator('#wgo').click(); await p.waitForURL(/#\/batch\//, { timeout: 8000 }); await sleep(800);
      const nw = fake.sent.slice(before); assert.strictEqual(nw.length, 1); assert.strictEqual(nw[0].to, '972500000012'); assert.strictEqual(nw[0].text, 'שלום דמה גימל, יתרה 300 ₪ — בדיקה');
    });
    await step('המספר שהוגדר לשליחה שונה מהמחובר → עצירה מראש', async () => {
      assert.strictEqual((await api('POST', '/api/wa/sender/expected', { phone: '054-0000000' })).status, 200);
      const r = await api('POST', '/api/wa/batches', { batchId: 'mismatch-1', items: [{ ref: 'm', name: 'דמה אלף', phone: '0500000010', amount: 9 }], template: 'collection_reminder', language: 'he' });
      assert.strictEqual(r.status, 409); assert.ok(/שונה מהמספר שהגדרת/.test(r.json.error), r.json.error);
      await api('POST', '/api/wa/sender/expected', { phone: '' });
    });
    await step('אין שגיאות בדף', async () => { assert.deepStrictEqual(errs, []); });
  } finally {
    await b.close(); srv.kill(); fake.close();
  }
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length}`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); global.SRV && global.SRV.kill(); process.exit(1); });

// בדיקת קבלה: בקרת מנהל בזמן אמת על דף הגבייה של הגובה — שני מכשירים (המשרד והגובה), אייפון.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8577, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cw-'));
const OUT = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cw-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const o = await octx.newPage(); const errs = []; o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [{ _k: 'L', n: 'ליאור גושן', a: 500, c: 'בן', t: '10:00' }, { _k: 'M', n: 'מאיר טל', a: 300, c: 'בן', t: '11:00' }, { _k: 'X', n: 'אחר', a: 700, c: 'רובי', t: '09:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const toastHas = (re) => o.waitForFunction((src) => [...document.querySelectorAll('.cev-t')].some(t => new RegExp(src).test(t.textContent)), re.source, { timeout: 10000 });
  const benGot = async () => numOf((await o.locator('.wgcard[data-wg="בן"] .grid > div b').allInnerTexts())[1]);
  const unseen = async () => numOf(await o.locator('#cev-card .cev-n').innerText());
  const partial = async (v) => { await c.click('[data-ep="L"]'); await c.fill('#cp-in', String(v)); await c.click('[data-eok]'); await saved(); };

  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card'); await o.waitForTimeout(800); // מסך המנהל פתוח
  await c.goto(LINK); await c.waitForSelector('.cp-row');

  await step('הגובה מדווח ״נגבה חלקית״ 400 מתוך 500: אצלו — ״מתוכנן 500 | נגבה בפועל 400 | נותר לגבייה 100״', async () => {
    await c.click('[data-ep="L"]'); await c.fill('#cp-in', '400'); assert.match(await c.innerText('#cp-calc'), /נגבה בפועל 400 ₪ · נותר לגבייה 100 ₪/);
    await c.click('[data-eok]'); await saved();
    assert.match(await c.innerText('.cp-row[data-k="L"] .cp-pl'), /מתוכנן 500 ₪ \| נגבה בפועל 400 ₪ \| נותר לגבייה 100 ₪/);
    assert.match(await c.innerText('.cp-row[data-k="L"]'), /נגבה חלקית/);
  });
  await step('אצל המנהל מיד (בלי רענון): התראה ״HH:MM | ליאור גושן | בן דיווח על גבייה חלקית — תוכנן 500 ₪, נגבה 400 ₪, נותרו 100 ₪״, השורה, סיכום הגובה ומונה', async () => {
    await toastHas(/^\d{2}:\d{2} \| ליאור גושן \| בן דיווח על גבייה חלקית — תוכנן 500 ₪, נגבה 400 ₪, נותרו 100 ₪/);
    await o.waitForFunction(() => /נגבה בפועל/.test(document.querySelector('.li[data-key="L"] .galine')?.textContent || ''), null, { timeout: 10000 });
    assert.match(await o.innerText('.li[data-key="L"] .galine'), /מתוכנן\s*500 ₪\s*\|\s*נגבה בפועל\s*400 ₪\s*\|\s*נותר לגבייה\s*100 ₪[\s\S]*נגבה חלקית/);
    assert.strictEqual(await benGot(), 400);
    await o.waitForFunction(() => document.querySelectorAll('#cev-card .cev-i').length >= 1); assert.strictEqual(await unseen(), 1);
    assert.match(await o.innerText('#cev-card .cev-i'), /בן[\s\S]*ליאור גושן[\s\S]*נגבה חלקית[\s\S]*קודם: ממתין · חדש: נגבו 400 ₪ מתוך 500 ₪/);
  });
  await step('תיקון ל-350: אצל המנהל היתרה 150, נגבה בפועל 350, ושתי הפעולות בהיסטוריה — בלי רענון', async () => {
    await partial(350);
    await toastHas(/ליאור גושן \| בן תיקן את הסכום שנגבה מ־400 ₪ ל־350 ₪ — תוכנן 500 ₪, נותרו 150 ₪/);
    await o.waitForFunction(() => /נותר לגבייה\s*150/.test(document.querySelector('.li[data-key="L"] .galine')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual(await benGot(), 350);
    await o.waitForFunction(() => document.querySelectorAll('#cev-card .cev-i').length >= 2); assert.strictEqual(await unseen(), 2);
    const first = await o.innerText('#cev-card .cev-i >> nth=0'); assert.match(first, /תיקן את הסכום שנגבה מ־400 ₪ ל־350 ₪/, 'האחרון למעלה');
    await o.click('.li[data-key="L"] [data-rhist]'); await o.waitForSelector('#cevh .cev-i');
    const H = await o.locator('#cevh .cev-x').allInnerTexts(); assert.strictEqual(H.length, 2); assert.match(H[0], /גבייה חלקית — תוכנן 500 ₪, נגבה 400 ₪/); assert.match(H[1], /תיקן את הסכום שנגבה מ־400 ₪ ל־350 ₪/);
    await o.click('#sheet [data-close]');
  });
  await step('ביטול הגבייה ושינוי שעה (10:00 → 12:30): התראות מיידיות; בהיסטוריה שלוש פעולות הגבייה לפי הסדר', async () => {
    await c.click('[data-ck="L"]'); await saved();
    await toastHas(/ליאור גושן \| בן ביטל את סימון ״נאסף״ \(היה: נגבה 350 ₪\)/);
    await c.click('[data-et="L"]'); await c.fill('#cp-in', ''); await c.type('#cp-in', '1230'); await c.click('[data-eok]'); await saved();
    await toastHas(/ליאור גושן \| בן שינה את שעת האיסוף מ־10:00 ל־12:30/);
    const ev = await api('GET', `/api/cev/row?work=${W}&key=L`); assert.deepStrictEqual(ev.map(x => x.kind), ['partial', 'partial', 'unmark', 'time']);
    await c.click('[data-eh="L"]'); await c.waitForFunction(() => document.querySelectorAll('.cp-hist > div').length === 4); // גם הגובה רואה את ההיסטוריה
  });
  await step('״בקשה לשינוי סכום״ 500 → 400 עם סיבה: לא משנה את הסכום; אצל המנהל ״אשר שינוי״ / ״דחה״; אישור מעדכן את המתוכנן', async () => {
    await c.click('[data-ea="L"]'); await c.fill('#cp-in', '400'); await c.fill('#cp-rs', 'שילם 100 אתמול במשרד'); await c.click('[data-eok]'); await saved();
    assert.match(await c.innerText('.cp-row[data-k="L"]'), /בקשה לשינוי סכום ל-400 ₪ ממתינה לאישור/);
    assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.find(e => e._k === 'L').a, 500, 'הסכום לא השתנה לפני אישור');
    await toastHas(/ליאור גושן \| בן ביקש לשנות את הסכום המתוכנן מ־500 ₪ ל־400 ₪ — ממתין לאישורך\. סיבה: שילם 100 אתמול במשרד/);
    await o.waitForSelector('#cev-card [data-cok]'); assert.strictEqual(await o.locator('#cev-card [data-cno]').count(), 1);
    await o.click('#cev-card [data-cok]'); await o.waitForFunction(() => !document.querySelector('#cev-card [data-cok]'), null, { timeout: 10000 });
    assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.find(e => e._k === 'L').a, 400);
    await o.waitForFunction(() => !document.querySelector('.li[data-key="L"] .areqline'), null, { timeout: 10000 });
  });
  await step('״בדקתי״ מוריד את המונה; ההתראה שנעלמה נשארת ברשימה עד ״בדקתי״', async () => {
    const n0 = await unseen(); assert.ok(n0 >= 3, String(n0)); // שינוי שעה לא ממתין לבדיקה
    await o.click('#cev-card [data-cseen] >> nth=0'); await o.waitForFunction((n) => +document.querySelector('#cev-card .cev-n').textContent === n - 1, n0, { timeout: 10000 });
  });
  await step('ניתוק במשרד: ״העדכונים בזמן אמת מושהים״; פעולה של הגובה בזמן הניתוק מופיעה אחרי החיבור, פעם אחת, כממתינה לבדיקה', async () => {
    await octx.setOffline(true); await o.waitForSelector('#cev-off', { timeout: 15000 }); assert.match(await o.innerText('#cev-off'), /העדכונים בזמן אמת מושהים/);
    await c.click('[data-ck="M"]'); await saved();
    await octx.setOffline(false); await o.waitForSelector('#cev-off', { state: 'detached', timeout: 20000 });
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i.new')].some(x => x.textContent.includes('מאיר טל')), null, { timeout: 15000 });
    assert.strictEqual(await o.locator('#cev-card .cev-i', { hasText: 'מאיר טל' }).count(), 1, 'פעם אחת');
    await o.screenshot({ path: path.join(OUT, 'office.png') });
  });
  await step('מזעור האפליקציה (מעבר לוואטסאפ) שסוגר את החיבור, וחזרה: בלי הודעת ״מושהים״, החיבור חוזר לבד, ועדכון שקרה בזמן המזעור מופיע', async () => {
    await o.evaluate(async () => {
      const { App } = await import('/js/app.js');
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
      App.live.close(); App.live.onerror && App.live.onerror(new Event('error')); // באייפון: המערכת סוגרת את החיבור כשהאפליקציה ברקע
    });
    await c.click('[data-ck="L"]'); await saved(); // הגובה מסמן בזמן שהאפליקציה ממוזערת
    await o.waitForTimeout(1500);
    await o.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await o.waitForFunction(async () => { const { App } = await import('/js/app.js'); return App.live && App.live.readyState === 1; }, null, { timeout: 10000 });
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i')].some(x => /בן דיווח על גבייה מלאה — תוכנן 400 ₪, נגבה 400 ₪/.test(x.textContent)), null, { timeout: 10000 });
    await o.waitForTimeout(9000); assert.strictEqual(await o.locator('#cev-off').count(), 0, 'אין ״מושהים״ אחרי חזרה');
    await c.click('[data-ck="L"]'); await saved(); await toastHas(/ליאור גושן \| בן ביטל את סימון ״נאסף״/); // החיבור החדש מקבל עדכונים בזמן אמת
  });
  await step('בפתיחה הבאה (מכשיר אחר / רענון): העדכונים שטרם נבדקו ממתינים ברשימה; אין שגיאות דף', async () => {
    await o.reload(); await o.waitForSelector('#cev-card .cev-i');
    const n = await unseen(); assert.ok(n >= 4); assert.ok(await o.locator('#cev-card .cev-i.new', { hasText: 'מאיר טל' }).count() === 1);
    await c.screenshot({ path: path.join(OUT, 'coll.png') });
    assert.deepStrictEqual(errs, []);
  });
  await b.close(); srv.kill(); console.log('   ' + OUT);
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

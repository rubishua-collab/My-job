// בדיקת קבלה: ״נגבה יותר״ בדף הגובה — הלקוח שילם יותר מהמתוכנן. שני מכשירים: הגובה (אייפון) והמנהל (מחשב נייד).
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8587, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-over-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [{ _k: 'I', n: 'איציק לחמני', a: 1650, c: 'בן', t: '19:00', p: '0509944666' }, { _k: 'A', n: 'אריה הליאל', a: 450, c: 'בן', t: '19:00' }, { _k: 'R', n: 'רון בר', a: 700, c: 'רובי', t: '09:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === k);
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const sums = async () => ({ exp: numOf(await c.innerText('#cp-s-exp')), got: numOf(await c.innerText('#cp-s-got')), left: numOf(await c.innerText('#cp-s-left')) });
  const rowI = () => o.locator('.li[data-key="I"]');
  const LINE = (g, ov) => new RegExp(`מתוכנן 1,650 ₪ \\| נגבה בפועל ${g} ₪ \\| שולם מעבר למתוכנן ${ov} ₪`);
  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card'); await o.waitForTimeout(600);
  await c.goto(LINK); await c.waitForSelector('.cp-row');

  await step('״נגבה יותר״ ליד ״נגבה חלקית״ בכל שורה; בלחיצה — הסכום המתוכנן ושדה ״כמה נגבה בפועל?״; העודף מחושב אוטומטית', async () => {
    assert.strictEqual(await c.locator('.cp-row [data-eo]').count(), 2);
    const acts = await c.locator('.cp-row[data-k="I"] .cp-acts button').allInnerTexts(); assert.deepStrictEqual(acts.slice(0, 2), ['נגבה חלקית', 'נגבה יותר']);
    await c.click('[data-eo="I"]');
    const f = await c.innerText('.cp-row[data-k="I"] .cp-ed'); assert.match(f, /הסכום המתוכנן: 1,650 ₪/); assert.match(f, /כמה נגבה בפועל\?/);
    await c.fill('#cp-in', '1500'); assert.match(await c.innerText('#cp-calc'), /נמוך מהמתוכנן/);
    await c.fill('#cp-in', '1850'); assert.match(await c.innerText('#cp-calc'), /נגבה בפועל 1,850 ₪ · שולם מעבר למתוכנן 200 ₪/);
  });

  await step('״שמור״: השורה מסומנת ✓ ומציגה ״מתוכנן 1,650 ₪ | נגבה בפועל 1,850 ₪ | שולם מעבר למתוכנן 200 ₪״; בשרת — אותה שורה, המתוכנן נשמר בנפרד', async () => {
    await c.click('[data-eok]'); await saved();
    assert.strictEqual(await c.getAttribute('[data-ck="I"]', 'aria-checked'), 'true');
    assert.match(await c.innerText('.cp-row[data-k="I"]'), LINE('1,850', 200));
    const e = await ent('I'); assert.deepStrictEqual([e.s, e.a, e.ga], ['נאסף', 1650, 1850]);
    assert.strictEqual((await api('GET', '/api/accounts/' + W)).entries.length, 3, 'אותה שורה — לא שורה נוספת');
    assert.deepStrictEqual(await sums(), { exp: 2100, got: 1850, left: 450 }); // נשאר — אריה 450 (העודף לא מקטין את מה שנשאר אצל אחרים)
  });

  await step('אצל המנהל מיד: שם הגובה, שעה, לפני ואחרי; ״ממתין לבדיקה״ עם ״בדקתי״; הסיכומים לפי הסכום שנגבה בפועל', async () => {
    await o.waitForFunction(() => /שולם מעבר למתוכנן 200 ₪/.test(document.querySelector('.li[data-key="I"]')?.textContent || ''), null, { timeout: 10000 });
    const rt = (await rowI().textContent()).replace(/\s+/g, ' ');
    assert.ok(/מתוכנן 1,650 ₪\s*\| נגבה בפועל 1,850 ₪\s*\| שולם מעבר למתוכנן 200 ₪/.test(rt), rt.slice(0, 300));
    await rowI().locator('.cev-rp').waitFor({ timeout: 10000 });
    assert.match(await rowI().locator('.cev-rp').innerText(), /ממתין לבדיקה[\s\S]*\d{2}:\d{2} · בן דיווח על גבייה מעבר למתוכנן — תוכנן 1,650 ₪, נגבה 1,850 ₪, שולם מעבר למתוכנן 200 ₪/);
    const it = await o.locator('#cev-card .cev-i', { hasText: 'מעבר למתוכנן' }).first().innerText();
    assert.match(it, /בן[\s\S]*איציק לחמני[\s\S]*נגבה יותר/); assert.match(it, /קודם: ממתין · חדש: נגבו 1,850 ₪ מתוך 1,650 ₪/);
    const k = (await o.locator('.kpis .kpi .v').allInnerTexts()).slice(0, 3).map(numOf); assert.deepStrictEqual(k, [2800, 1850, 1150]);
    const cs = (await o.locator('#cs-card tbody tr:not(.cs-old)', { hasText: 'בן' }).first().locator('td.a').allInnerTexts()).map(numOf); assert.deepStrictEqual([cs[0], cs[3]], [1850, 450]);
  });

  await step('״בדקתי״ — ואז הגובה מתקן שוב (1,900): השינוי החדש ממתין לבדיקה משלו', async () => {
    await rowI().locator('[data-rseen]').click(); await o.waitForFunction(() => !document.querySelector('.li[data-key="I"] .cev-rp'), null, { timeout: 10000 });
    await c.click('[data-eo="I"]'); assert.strictEqual(await c.inputValue('#cp-in'), '1850', 'אפשר לתקן אחרי ״נאסף״'); await c.fill('#cp-in', '1900'); await c.click('[data-eok]'); await saved();
    await rowI().locator('.cev-rp').waitFor({ timeout: 10000 });
    assert.match(await rowI().locator('.cev-rp').innerText(), /ממתין לבדיקה[\s\S]*בן תיקן את הסכום שנגבה מ־1,850 ₪ ל־1,900 ₪ — תוכנן 1,650 ₪, שולם מעבר למתוכנן 250 ₪/);
  });

  await step('המנהל מתקן ל-1,850 (״ערוך גבייה״): הגובה רואה מיד; עריכת המנהל לא מוסיפה בדיקה', async () => {
    const pend0 = await rowI().locator('.cev-rpi').count();
    await rowI().locator('[data-edrow="I"]').click(); await o.fill('[data-ied="I"] [data-ei="g"]', '1850'); await o.click('[data-ied="I"] [data-esave]');
    await o.waitForFunction(() => !document.querySelector('[data-ied="I"]'), null, { timeout: 10000 });
    await c.waitForFunction(() => /נגבה בפועל 1,850 ₪ \| שולם מעבר למתוכנן 200 ₪/.test(document.querySelector('.cp-row[data-k="I"]')?.textContent || ''), null, { timeout: 8000 });
    await o.waitForTimeout(800); assert.strictEqual(await rowI().locator('.cev-rpi').count(), pend0);
    const e = await ent('I'); assert.deepStrictEqual([e.a, e.ga], [1650, 1850]);
  });

  await step('אחרי רענון הדף של הגובה: 1,850 נגבו בפועל, מתוכם 200 מעבר למתוכנן', async () => {
    await c.reload(); await c.waitForSelector('.cp-row');
    assert.match(await c.innerText('.cp-row[data-k="I"]'), LINE('1,850', 200)); assert.strictEqual(await c.getAttribute('[data-ck="I"]', 'aria-checked'), 'true');
    assert.deepStrictEqual(await sums(), { exp: 2100, got: 1850, left: 450 });
  });

  await step('PDF חדש לוואטסאפ: 1,850 נגבו בפועל, מתוכם 200 מעבר למתוכנן; הסיכומים לפי הנגבה בפועל, פעם אחת', async () => {
    await o.reload(); await o.waitForSelector('[data-wpdf-file]');
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-wpdf-file]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    const raw = await o.evaluate(() => window.__pdf[window.__pdf.length - 1]);
    const txt = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    // בלי ״סיכום חשבון״ (תיבה נפרדת שמציגה את אותו נאסף פעם נוספת, בכוונה)
    const txt0 = await o.evaluate((h) => { const d = document.createElement('div'); d.innerHTML = h; d.querySelectorAll('.stl-box,.stl-sum').forEach(x => x.remove()); return d.innerHTML; }, raw).then(h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
    assert.match(txt, /19:00 ✓ איציק לחמני נגבה יותר 1,650 ₪ 1,850 ₪ מעבר למתוכנן 200 ₪/);
    assert.match(txt, /סה״כ בן \(2 לקוחות · 1 נגבו\) 2,100 ₪ 1,850 ₪ נשאר לגבייה 450 ₪ מתוכם שולם מעבר למתוכנן 200 ₪/);
    assert.match(txt, /צפוי \(3 לקוחות\) 2,800 ₪ נגבה בפועל \(1 לקוחות, כולל גבייה חלקית\) 1,850 ₪ נשאר לגבייה 1,150 ₪ מתוכם שולם מעבר למתוכנן 200 ₪/);
    assert.strictEqual((txt0.match(/1,850 ₪/g) || []).length, 4, 'השורה, הכותרת של בן, סיכום בן וסיכום היום — בלי כפילות');
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

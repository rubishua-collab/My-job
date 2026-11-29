// בדיקת קבלה: ״PDF לוואטסאפ״ באיסוף יום → הדף החי ״איסוף כללי״ (אותו רכיב של דף הגובה, כל הגובים, עריכה של המנהל),
// סנכרון בשני הכיוונים עם דף הגובה, ״בדקתי״ רק על שינויי גבייה / סכום, מניעת דריסה, הוצאות, מחיקה, שיתוף ו-PDF מעודכן.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8595, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-all-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); // המנהל — בטלפון, כמו בתמונה
  let o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), DMY = DATE.split('-').reverse().join('.');
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [{ _k: 'M', n: 'מאיר טל', a: 300, c: 'בן', t: '18:00' }, { _k: 'L', n: 'ליאור גושן', a: 600, c: 'בן', t: '16:00', p: '0501112233' }, { _k: 'D', n: 'דנה לוי', a: 200, c: 'בן', t: '19:00' }, { _k: 'R', n: 'רון בר', a: 700, c: 'רובי', t: '09:00', s: 'נאסף' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === k);
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); // המכשיר השני — הגובה
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const savedC = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const savedO = () => o.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const oRow = (k) => o.locator(`.cp-row[data-k="${k}"]`), cRow = (k) => c.locator(`.cp-row[data-k="${k}"]`);
  const txt = async (loc) => (await loc.textContent()).replace(/\s+/g, ' ');
  const sums = async (pg) => ({ exp: numOf(await pg.innerText('#cp-s-exp')), got: numOf(await pg.innerText('#cp-s-got')), left: numOf(await pg.innerText('#cp-s-left')) });

  await step('״PDF לוואטסאפ״ (המסך מסונן לבן) פותח ישר את ״איסוף כללי״: אותו דף — כותרת כחולה, תאריך ומונה, מסך הבית, שלוש משבצות, הוצאות וכרטיסים; בלוק לכל גובה לפי שעות', async () => {
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('[data-wpdf-all]');
    if (await o.locator('.chip[data-c="בן"]').count()) await o.click('.chip[data-c="בן"]');
    await o.click('[data-wpdf-all]'); await o.waitForURL(new RegExp('/coll\\.html\\?all=' + W)); await o.waitForSelector('.cp-blk');
    assert.match(await o.innerText('.cp-hd'), new RegExp(`איסוף כללי[\\s\\S]*${DMY.replace(/\./g, '\\.')} · 1 מתוך 4 נאספו`));
    assert.ok(await o.isVisible('[data-home]')); assert.deepStrictEqual(await sums(o), { exp: 1800, got: 700, left: 1100 });
    assert.deepStrictEqual(await o.locator('.cp-bh h2').allInnerTexts(), ['בן', 'רובי'], 'כל הגובים, גם עם סינון');
    assert.deepStrictEqual(await o.locator('.cp-blk[data-c="בן"] .cp-row').evaluateAll(l => l.map(x => x.dataset.k)), ['L', 'M', 'D'], 'לפי שעות');
    assert.ok(await o.isVisible('.cp-blk[data-c="בן"] [data-xopen="בן"]')); assert.match(await o.innerText('.cp-blk[data-c="רובי"] .cp-x'), /ההוצאות של רובי[\s\S]*נטו למסירה[\s\S]*700/);
    assert.ok(await o.isVisible('[data-allwa]') && await o.isVisible('[data-allpdf]'));
  });

  await c.goto(LINK); await c.waitForSelector('.cp-row');

  await step('הגובה מדווח ״נגבה חלקית״ 400 מתוך 600: בדף הכללי מיד — 400 נגבו, 200 נשארו, מה השתנה, מי ומתי, ״ממתין לבדיקה״ ו״בדקתי״; הסיכומים מתעדכנים', async () => {
    await c.click('[data-ep="L"]'); await c.fill('#cp-in', '400'); await c.click('[data-eok]'); await savedC();
    await o.waitForFunction(() => /נגבה בפועל 400 ₪ \| נותר לגבייה 200 ₪/.test(document.querySelector('.cp-row[data-k="L"]')?.textContent || ''), null, { timeout: 10000 });
    await oRow('L').locator('.cp-pend').waitFor({ timeout: 10000 });
    const p = await txt(oRow('L').locator('.cp-pend'));
    assert.match(p, /ממתין לבדיקה/); assert.match(p, /\d{2}:\d{2} · בן דיווח על גבייה חלקית — תוכנן 600 ₪, נגבה 400 ₪, נותרו 200 ₪/); assert.match(p, /קודם: לא נגבה · עכשיו: נגבו 400 ₪/);
    assert.strictEqual(await oRow('L').locator('[data-seen]').count(), 1);
    assert.deepStrictEqual(await sums(o), { exp: 1800, got: 1100, left: 700 });
    assert.match(await txt(o.locator('.cp-blk[data-c="בן"] .cp-bh')), /נאסף 400 ₪ מתוך 1,100 ₪ · נשאר 700 ₪/);
  });

  await step('״בדקתי״ — ואז הגובה משנה רק את השעה ל-17:10: מתעדכן בדף הכללי, הגבייה נשארת בדוקה', async () => {
    await oRow('L').locator('[data-seen]').click(); await o.waitForFunction(() => !document.querySelector('.cp-row[data-k="L"] .cp-pend'), null, { timeout: 10000 });
    await c.click('[data-et="L"]'); await c.fill('#cp-in', '17:10'); await c.click('[data-eok]'); await savedC();
    await o.waitForFunction(() => document.querySelector('.cp-row[data-k="L"] [data-et]')?.textContent.trim() === '17:10', null, { timeout: 10000 });
    await o.waitForTimeout(1200); assert.strictEqual(await oRow('L').locator('.cp-pend').count(), 0, 'שינוי שעה לא ממתין לבדיקה');
  });

  await step('לחיצה על הסכום בדף הכללי: ״הסכום הצפוי״ ו״הסכום שנגבה בפועל״ בנפרד; תיקון הנגבה ל-450 — מיד אצל הגובה (450 נגבו, 150 נשארו), בלי ״בדקתי״', async () => {
    await oRow('L').locator('[data-ea="L"]').click();
    const f = await txt(oRow('L').locator('.cp-ed')); assert.match(f, /הסכום הצפוי \(מתוכנן\)/); assert.match(f, /הסכום שנגבה בפועל/);
    assert.strictEqual(await o.inputValue('#cp-in-a'), '600'); assert.strictEqual(await o.inputValue('#cp-in-g'), '400');
    await o.fill('#cp-in-g', '450'); await oRow('L').locator('[data-eok]').click(); await savedO();
    await c.waitForFunction(() => /מתוכנן 600 ₪ \| נגבה בפועל 450 ₪ \| נותר לגבייה 150 ₪/.test(document.querySelector('.cp-row[data-k="L"]')?.textContent || ''), null, { timeout: 8000 });
    assert.match(await txt(cRow('L')), /17:10/);
    await o.waitForTimeout(800); assert.strictEqual(await oRow('L').locator('.cp-pend').count(), 0);
    const e = await ent('L'); assert.deepStrictEqual([e.a, e.ga, e.t, e.s], [600, 450, '17:10', 'נאסף']);
  });

  await step('PDF מעודכן מהדף הכללי: 450 נגבו, 150 נשארו, 17:10; תאריך הדוח ושעת ההפקה', async () => {
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-allpdf]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 30000 });
    const t = (await o.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(t, new RegExp('תאריך הדוח: .*' + DMY.replace(/\./g, '\\.') + ' · הופק: \\d{2}\\.\\d{2}\\.\\d{4},? \\d{2}:\\d{2}'));
    assert.match(t, /17:10 ✓ ליאור גושן נגבה חלקית 600 ₪ 450 ₪/); assert.match(t, /סה״כ בן \(3 לקוחות · 1 נגבו\) 1,100 ₪ 450 ₪ נשאר לגבייה 650 ₪/);
    assert.match(t, /רובי/);
  });

  await step('עריכה במקביל: הגובה מעדכן ל-500 בזמן שהמנהל עורך — אותו שדה לא נדרס בשקט (התרעה); שדה אחר נשמר', async () => {
    await oRow('L').locator('[data-ea="L"]').click(); // בסיס: 450
    await c.click('[data-ep="L"]'); await c.fill('#cp-in', '500'); await c.click('[data-eok]'); await savedC();
    await o.fill('#cp-in-g', '480'); await oRow('L').locator('[data-eok]').click();
    await o.waitForFunction(() => /הסכום שנגבה שונה בינתיים ל-500/.test(document.querySelector('#cp-st')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual((await ent('L')).ga, 500);
    await oRow('L').locator('[data-efull="L"]').click(); await o.fill('#cp-in-p', '0507778899'); await oRow('L').locator('[data-eok]').click(); await savedO();
    const e = await ent('L'); assert.deepStrictEqual([e.ga, e.p], [500, '0507778899']);
    await c.waitForFunction(() => /0507778899/.test(document.querySelector('.cp-row[data-k="L"]')?.textContent || ''), null, { timeout: 8000 });
  });

  await step('המנהל מסמן ״נאסף״ בתיבה (✓ ופס דק) ומבטל — אצל הגובה מיד', async () => {
    await oRow('M').locator('[data-ck="M"]').click(); await savedO();
    assert.strictEqual(await oRow('M').getAttribute('class').then(x => /got/.test(x)), true);
    await c.waitForFunction(() => document.querySelector('[data-ck="M"]')?.getAttribute('aria-checked') === 'true', null, { timeout: 8000 });
    await oRow('M').locator('[data-ck="M"]').click(); await savedO();
    await c.waitForFunction(() => document.querySelector('[data-ck="M"]')?.getAttribute('aria-checked') === 'false', null, { timeout: 8000 });
  });

  await step('הוספה ותיקון של הוצאה אצל בן מהדף הכללי — מופיעה אצל הגובה, נטו למסירה מתעדכן', async () => {
    await o.click('[data-xopen="בן"]'); await o.fill('#cp-xa', '30'); await o.fill('#cp-xn', 'חניה'); await o.click('[data-xsave]'); await savedO();
    await c.waitForFunction(() => /חניה[\s\S]*30 ₪/.test(document.querySelector('.cp-x')?.textContent || ''), null, { timeout: 8000 });
    await o.locator('.cp-blk[data-c="בן"] [data-xedit]').first().click(); await o.fill('#cp-xa', '40'); await o.click('[data-xsave]'); await savedO();
    await c.waitForFunction(() => /חניה[\s\S]*40 ₪/.test(document.querySelector('.cp-x')?.textContent || ''), null, { timeout: 8000 });
    assert.strictEqual(numOf(await c.innerText('#cp-s-net')), 460);
    assert.match(await txt(o.locator('.cp-blk[data-c="בן"] .cp-x')), /נטו למסירה\s*460 ₪/);
  });

  await step('״מחק מהגבייה של היום״ (דנה, 0 ₪) מהדף הכללי — יורדת גם מדף הגובה; ליאור (נגבה) — חסום', async () => {
    assert.ok(await oRow('L').locator('button', { hasText: 'מחק מהגבייה של היום' }).isDisabled());
    await oRow('D').locator('[data-edd="D"]').click(); assert.match(await txt(oRow('D').locator('.cp-del')), new RegExp(`דנה לוי[\\s\\S]*200 ₪`));
    await oRow('D').locator('[data-eok]').click(); await savedO();
    await c.waitForFunction(() => !document.querySelector('.cp-row[data-k="D"]'), null, { timeout: 8000 });
  });

  await step('שיתוף: הקישור החי בוואטסאפ פותח את אותו דף (למנהל מחובר); בלי כניסה — ״צריך להתחבר״', async () => {
    const href = await o.getAttribute('[data-allwa]', 'href'); const text = new (require('url').URL)(href).searchParams.get('text');
    assert.match(text, new RegExp('/coll\\.html\\?all=' + W));
    const x = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const p = await x.newPage(); await p.goto(URL + '/coll.html?all=' + W); await p.waitForSelector('.cp-hd');
    assert.match(await p.innerText('#cp'), /צריך להתחבר/); assert.strictEqual(await p.locator('.cp-row').count(), 0); await x.close();
  });

  await step('המנהל סגר את הדף — שינוי של הגובה נשמר ומופיע בכניסה הבאה כממתין לבדיקה', async () => {
    await o.close();
    await c.click('[data-ck="L"]'); await savedC(); // ביטול הגבייה
    o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); await o.goto(URL + '/coll.html?all=' + W); await o.waitForSelector('.cp-row[data-k="L"] .cp-pend');
    assert.strictEqual(await oRow('L').locator('.cp-pend').count(), 2, 'כל שינוי כספי — בדיקה משלו');
    assert.match(await txt(oRow('L').locator('.cp-pend', { hasText: 'ביטל' })), /ביטל את סימון ״נאסף״[\s\S]*קודם: נגבו 500 ₪ · עכשיו: לא נגבה/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

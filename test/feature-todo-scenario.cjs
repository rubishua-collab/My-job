// תרחיש מלא (נתונים בדויים בלבד, שרת זמני, בלי שליחה ללקוחות):
// המנהל מוסיף לקוח להיום ומעביר לקוח בין גובים בדף ״איסוף כללי״ → הגובה (אייפון) רושם גבייה חלקית והוצאה →
// המנהל רואה הכל ב״לטיפול״, לוחץ ״בדקתי״ → הגובה עורך שוב → ״נערך שוב אחרי בדקתי״ → PDF.
// משווים את השורה והסכומים בין דף הגובה, ״איסוף כללי״, ״לטיפול״ וה-PDF — עד האגורה.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8611, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-todo-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', WA_TOKEN: '', WA_PHONE_ID: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
      { _k: 'A1', n: 'אבי בדוי', a: 1000, c: 'אושר', t: '09:00' }, { _k: 'B1', n: 'גל בדוי', a: 800, c: 'בן', t: '11:00' }, { _k: 'N1', n: 'דן בלי גובה', a: 300, t: '12:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const entries = async () => (await api('GET', '/api/accounts/' + W)).entries;
  const savedO = () => o.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  let c, LINK, TAL;

  await step('איסוף כללי: ״＋ הוסף לקוח להיום״ — טל בדויה 600 ₪ 15:00 אצל אושר; לחיצה כפולה מוסיפה שורה אחת', async () => {
    await o.goto(URL + '/coll.html?all=' + W); await o.waitForSelector('.cp-blk');
    await o.click('[data-addopen]'); await o.waitForSelector('#cp-addf');
    await o.click('[data-addok]'); assert.match(await o.innerText('#cp-addf'), /כתוב את שם הלקוח/);
    await o.fill('#cp-ad-n', 'טל בדויה'); await o.fill('#cp-ad-a', '600'); await o.fill('#cp-ad-t', '1500'); assert.strictEqual(await o.inputValue('#cp-ad-t'), '15:00');
    await o.click('[data-addok]'); assert.match(await o.innerText('#cp-addf'), /בחר גובה/);
    await o.selectOption('#cp-ad-c', 'אושר'); await o.dblclick('[data-addok]'); await savedO(); await o.waitForTimeout(500);
    const L = (await entries()).filter(e => e.n === 'טל בדויה'); assert.strictEqual(L.length, 1, 'שורה אחת'); TAL = L[0]._k;
    assert.deepStrictEqual([L[0].a, L[0].c, L[0].t], [600, 'אושר', '15:00']);
    assert.match(await o.innerText('.cp-blk[data-c="אושר"]'), /טל בדויה/);
  });

  await step('״ערוך גבייה״ → העברת ״גל בדוי״ מבן לאושר; המזהה של השורה נשמר; ״דן בלי גובה״ משויך לבן', async () => {
    await o.click('[data-efull="B1"]'); await o.waitForSelector('#cp-in-c');
    await o.selectOption('#cp-in-c', 'אושר'); await o.click('[data-eok]'); await savedO();
    let e = (await entries()).find(x => x._k === 'B1'); assert.strictEqual(e.c, 'אושר');
    await o.click('[data-efull="N1"]'); await o.waitForSelector('#cp-in-c'); assert.strictEqual(await o.inputValue('#cp-in-c'), '');
    await o.selectOption('#cp-in-c', 'בן'); await o.click('[data-eok]'); await savedO();
    e = (await entries()).find(x => x._k === 'N1'); assert.strictEqual(e.c, 'בן');
    assert.match(await o.innerText('.cp-blk[data-c="אושר"]'), /גל בדוי/);
  });

  await step('דף הגובה (אושר, אייפון): רואה את טל בדויה ואת גל בדוי; רושם 400 מתוך 600 והוצאה 50 דלק', async () => {
    ({ url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'אושר' }));
    const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
    await c.goto(LINK); await c.waitForSelector('.cp-row');
    const t = await c.innerText('#cp'); assert.match(t, /טל בדויה/); assert.match(t, /גל בדוי/); assert.doesNotMatch(t, /דן בלי גובה/);
    const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    await c.click(`[data-ep="${TAL}"]`); await c.fill('#cp-in', '400'); await c.click('[data-eok]'); await saved();
    await c.click('[data-xopen]'); await c.fill('#cp-xa', '50'); await c.fill('#cp-xn', 'דלק'); await c.click('[data-xsave]'); await saved();
    const e = (await entries()).find(x => x._k === TAL); assert.deepStrictEqual([e.s, e.ga], ['נאסף', 400]);
  });

  let todoOsher;
  await step('״לטיפול״ (מסך היום + לשונית): נגבה חלקית — טל בדויה חסר 200; עדכוני גובים שטרם נבדקו; סיכום אושר = דף הגובה', async () => {
    await o.goto(URL + '/#/today'); await o.waitForSelector('#td-today [data-tdn]');
    await o.waitForFunction(() => /\d/.test(document.querySelector('#td-today [data-tdn]').textContent));
    await o.click('#td-today'); await o.waitForSelector('#td-partial');
    assert.match((await o.innerText('#td-partial')).replace(/\s+/g, ' '), /טל בדויה.*נגבה 400 ₪ מתוך 600 ₪ · חסר 200 ₪/);
    const cv = await o.innerText('#td-cev'); assert.match(cv, /טל בדויה/); assert.match(cv, /דלק/);
    assert.match(await o.innerText('#td-nocoll'), /אין — הכל תקין/);
    todoOsher = (await o.locator('#td-colls tr[data-coll="אושר"] td.n').allInnerTexts()).map(numOf);
    const cs = Object.fromEntries(await Promise.all(['exp', 'got', 'left', 'xp', 'net'].map(async k => [k, numOf(await c.innerText('#cp-s-' + k))])));
    assert.deepStrictEqual(todoOsher.slice(0, 5), [cs.exp, cs.got, cs.left, cs.xp, cs.net]);
    assert.deepStrictEqual(todoOsher.slice(0, 5), [2400, 400, 2000, 50, 350]);
    const href = await o.getAttribute('#td-partial a.td-i', 'href'); assert.strictEqual(href, `#/acc/${W}?hl=${TAL}`);
  });

  await step('״בדקתי״ על הגבייה החלקית → יורד מהרשימה; הגובה עורך שוב ל-450 → ״נערך שוב אחרי בדקתי״', async () => {
    const it = o.locator('#td-cev .td-i', { hasText: 'טל בדויה' }).first(); await it.locator('[data-seen]').click();
    await o.waitForFunction(() => ![...document.querySelectorAll('#td-cev .td-i')].some(x => /טל בדויה/.test(x.textContent)), null, { timeout: 10000 });
    await c.click(`[data-ep="${TAL}"]`); await c.fill('#cp-in', '450'); await c.click('[data-eok]'); await c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓');
    await o.reload(); await o.waitForSelector('#td-cev');
    const re = o.locator('#td-cev .td-i', { hasText: 'טל בדויה' }).first(); assert.match(await re.innerText(), /נערך שוב אחרי ״בדקתי״/);
  });

  await step('פתיחת הפריט מ״לטיפול״ → השורה המדויקת מודגשת באיסוף יום', async () => {
    await o.locator('#td-partial a.td-i').first().click(); await o.waitForURL(new RegExp('#/acc/' + W));
    await o.waitForFunction((k) => !!document.querySelector(`[data-k="${k}"].hl, .hl[data-k="${k}"], tr.hl, .row.hl`), TAL, { timeout: 8000 }).catch(() => {});
    assert.match(o.url(), new RegExp('hl=' + TAL));
  });

  await step('השוואה: אותה שורה ואותם סכומים בדף הגובה, ״איסוף כללי״, ״לטיפול״ וה-PDF', async () => {
    await c.reload(); await c.waitForSelector('.cp-row');
    const cs = Object.fromEntries(await Promise.all(['exp', 'got', 'left', 'xp', 'net'].map(async k => [k, numOf(await c.innerText('#cp-s-' + k))])));
    assert.deepStrictEqual(cs, { exp: 2400, got: 450, left: 1950, xp: 50, net: 400 });
    await o.goto(URL + '/#/todo'); await o.waitForSelector('#td-colls');
    const t = (await o.locator('#td-colls tr[data-coll="אושר"] td.n').allInnerTexts()).map(numOf); assert.deepStrictEqual(t.slice(0, 5), [2400, 450, 1950, 50, 400]);
    await o.goto(URL + '/coll.html?all=' + W); await o.waitForSelector('.cp-blk[data-c="אושר"]');
    const bh = (await o.innerText('.cp-blk[data-c="אושר"] .cp-bh')).replace(/\s+/g, ' '); assert.match(bh, /נאסף 450 ₪ מתוך 2,400 ₪ · נשאר 1,950 ₪/);
    assert.match((await o.innerText('.cp-blk[data-c="אושר"] .cp-list')).replace(/\s+/g, ' '), /טל בדויה/);
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-allpdf]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 30000 });
    const p = (await o.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(p, /15:00 ✓ טל בדויה נגבה חלקית 600 ₪ 450 ₪/);
    assert.match(p, /סה״כ אושר \(3 לקוחות · 1 נגבו\) 2,400 ₪ 450 ₪ נשאר לגבייה 1,950 ₪/);
    assert.match(p, /נטו למסירה \(נגבה בפועל פחות הוצאות\) 400 ₪/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

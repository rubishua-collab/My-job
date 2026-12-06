// בדיקת קבלה: סרגל ״חלוקת הריבית״ בחשבון חודשי עם שותף — ריבית 27,113.38 ₪; 60% לקרן → 16,268.03 / 10,845.35;
// נשמר עם החודש בלבד, חוזר אחרי רענון ומההיסטוריה; חשבון בוקר פרטי של רובי שומר על החלוקה שלו; חשבון ישן בלי יחס ידוע — מבקש לבחור.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8617, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pmr-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const strip = (a) => { const d = { ...a }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  // הקו הפרטי: חשבון הבוקר של רובי עם חלוקה משלו (30%)
  const { id: MOR } = await api('POST', '/api/accounts', { kind: 'morning', date: '2026-12-02', opId: 'm1' });
  { const a = await api('GET', '/api/accounts/' + MOR); await api('PUT', '/api/accounts/' + MOR, { data: { ...strip(a), rows: [{ n: 'פרטי', i: 1000, p: 500 }], rp: 30 }, baseVersion: a._version, opId: 'm1f' }); }
  const M0 = JSON.stringify(await api('GET', '/api/accounts/' + MOR).then(a => [a.rp, a.finalKeren]));
  const { id: PID } = await api('POST', '/api/partners', { name: 'אבי', opId: 'pz' });
  const ROWS = [{ n: 'לקוח א', i: 20000, p: 5000 }, { n: 'לקוח ב', i: 7113.38, p: 1000 }];
  const bar = (sc = '') => sc + ' [data-pmbar]';
  const vals = async (sc = '') => p.evaluate((s) => { const q = (x) => document.querySelector(s + ' ' + x); return { l: q('[data-in="l"]').value, r: q('[data-in="r"]').value, rg: q('[data-rg]').value, al: q('[data-a="l"]').textContent, ar: q('[data-a="r"]').textContent }; }, bar(sc));
  let NOV;

  await step('יצירת חשבון חודשי: אותו סרגל; לשותף בלי חלוקה — נקודת פתיחה 75% לקרן / 25% ליתרת הריבית', async () => {
    await p.goto(URL + '/#/accounts'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('#pm-new'); await p.click('#pm-new');
    await p.waitForSelector('#sheet [data-pmbar]');
    const v = await vals('#sheet'); assert.strictEqual(v.l, '75'); assert.strictEqual(v.r, '25'); assert.strictEqual(v.rg, '25');
    assert.match(await p.innerText('#sheet [data-pmbar]'), /לקרן הקו[\s\S]*יתרת הריבית לחלוקה|יתרת הריבית לחלוקה[\s\S]*לקרן הקו/);
    assert.match(await p.innerText('#sheet [data-pmbar]'), /נקודת פתיחה 75% לקרן/);
    await p.click('#sheet [data-close]');
    NOV = (await api('POST', '/api/pmonths', { pid: PID, month: '2026-11', rows: ROWS, file: 'nov.xlsx', opId: 'nov' })).id;
    await api('POST', '/api/pmonths', { pid: PID, month: '2026-10', rows: [{ n: 'לקוח ג', i: 1000, p: 0 }], opId: 'oct' });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rp, 25);
  });

  await step('״חשבון עם אבי · נובמבר 2026״: הסרגל מעל שורות הגבייה; 60% לקרן → 16,268.03 ₪ לקרן ו־10,845.35 ₪ יתרת ריבית, מיד', async () => {
    await p.goto(URL + '/#/acc/' + NOV); await p.waitForSelector('[data-pmbar]');
    assert.strictEqual((await p.innerText('#pm-title')).trim(), 'חשבון עם אבי · נובמבר 2026');
    assert.ok(await p.evaluate(() => { const b = document.querySelector('[data-pmbar]'), h = [...document.querySelectorAll('.rep h3')].find(x => /שורות הגבייה/.test(x.textContent)); return b.compareDocumentPosition(h) & Node.DOMPosition_FOLLOWING || b.compareDocumentPosition(h) & 4; }), 'הסרגל מעל השורות');
    assert.match(await p.innerText('[data-pmbar] [data-amt]'), /27,113\.38/);
    // גרירה: הסרגל על 40% יתרת ריבית = 60% לקרן
    await p.evaluate(() => { const r = document.querySelector('[data-pmbar] [data-rg]'); r.value = '40'; r.dispatchEvent(new Event('input', { bubbles: true })); });
    let v = await vals(); assert.strictEqual(v.l, '60'); assert.strictEqual(v.r, '40');
    assert.match(v.al, /16,268\.03/); assert.match(v.ar, /10,845\.35/);
    assert.match(await p.innerText('[data-m="line"]'), /16,268\.03/); assert.match(await p.innerText('[data-m="robi"]'), /10,845\.35/);
    // תבנית הקו: קרן הפתיחה (סגירת אוקטובר 750) + 16,268.03 לקו = 17,018.03 — החזרי הקרן לא נוספים (נחשב מחדש מהשורות — לא מצטבר)
    assert.match(await p.innerText('[data-amt-f]'), /17,018\.03/); assert.match(await p.innerText('[data-m="close"]'), /17,018\.03/);
    // הקלדה בצד אחד — השני משלים ל־100%; חזרה ל־60 בהקלדה נותנת אותם סכומים (בלי ספירה כפולה)
    await p.fill('[data-pmbar] [data-in="l"]', '75'); v = await vals(); assert.strictEqual(v.r, '25');
    await p.fill('[data-pmbar] [data-in="l"]', '60'); v = await vals(); assert.strictEqual(v.r, '40'); assert.match(v.al, /16,268\.03/); assert.match(await p.innerText('[data-m="close"]'), /17,018\.03/);
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rp, 25, 'לפני ״שמור שינויים״ — לא נשמר');
  });

  await step('״שמור שינויים״ → נשמר; אחרי רענון ומההיסטוריה הסרגל על 60% / 40%', async () => {
    await p.click('#hsave'); await p.waitForFunction(() => /נשמר בשעה/.test(document.querySelector('[data-savest]')?.textContent || ''), null, { timeout: 10000 });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rp, 40); assert.strictEqual(a.finalKeren, 17018.03);
    await p.reload(); await p.waitForSelector('[data-pmbar]'); let v = await vals(); assert.deepStrictEqual([v.l, v.r, v.rg], ['60', '40', '40']); assert.match(v.al, /16,268\.03/);
    await p.goto(URL + '/#/accounts'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('#pm-hist .pm-row[data-month="2026-11"]');
    assert.match(await p.innerText('#pm-hist .pm-row[data-month="2026-11"]'), /17,018\.03/);
    await p.click('#pm-hist .pm-row[data-month="2026-11"]'); await p.waitForSelector('[data-pmbar]'); v = await vals(); assert.deepStrictEqual([v.l, v.r], ['60', '40']);
  });

  await step('בעריכת החשבון השמור: אותו סרגל ליד סיכום הקרן; ״קרן סופית לפי הנתונים״ מתעדכנת מיד', async () => {
    await p.click('a[href$="?edit=1"]'); await p.waitForSelector('#ed-sum + [data-pmbar], .card [data-pmbar]');
    let v = await vals(); assert.deepStrictEqual([v.l, v.r], ['60', '40']); assert.match(await p.innerText('#ed-final'), /17,018\.03/);
    await p.fill('[data-pmbar] [data-in="l"]', '70'); // 70% לקרן: 18,979.37 → סגירה 19,729.37
    assert.match(await p.innerText('#ed-final'), /19,729\.37/); v = await vals(); assert.match(v.al, /18,979\.37/);
    await p.fill('[data-pmbar] [data-in="l"]', '60'); assert.match(await p.innerText('#ed-final'), /17,018\.03/);
    await p.click('#ed-save'); await p.waitForURL(new RegExp('#/acc/' + NOV + '$'), { timeout: 15000 }); await p.waitForSelector('[data-pmbar]');
    v = await vals(); assert.deepStrictEqual([v.l, v.r], ['60', '40']);
  });

  await step('השינוי חל רק על נובמבר: אוקטובר נשאר 25%, ברירת המחדל של השותף לא השתנתה; רובי הפרטי — 30% שלו', async () => {
    const L = (await api('GET', '/api/pmonths?p=' + PID)).items; assert.strictEqual(L.find(x => x.month === '2026-10').rp, 25); assert.strictEqual(L.find(x => x.month === '2026-11').rp, 40);
    assert.strictEqual((await api('GET', '/api/partners')).find(x => x.id === PID).rp, null);
    assert.strictEqual(JSON.stringify(await api('GET', '/api/accounts/' + MOR).then(a => [a.rp, a.finalKeren])), M0);
    await p.goto(URL + '/#/acc/' + MOR); await p.waitForSelector('#m-split'); assert.strictEqual(await p.inputValue('#m-rp-in'), '30'); assert.strictEqual(await p.inputValue('#m-lp-in'), '70');
    assert.match(await p.innerText('.rep'), /רובי \(30%\)/); assert.strictEqual(await p.locator('[data-pmbar]').count(), 0);
  });

  await step('חשבון ישן בלי חלוקה ידועה: מוצג הסיכום השמור, והשמירה מחכה לבחירת יחס', async () => {
    const OCT = (await api('GET', '/api/pmonths?p=' + PID)).items.find(x => x.month === '2026-10').id;
    const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(path.join(DATA, 'yoman.sqlite'));
    const row = db.prepare("SELECT data FROM docs WHERE col='accounts' AND id=?").get(OCT); const d = JSON.parse(row.data); delete d.rp; d.finalKeren = 777;
    db.prepare("UPDATE docs SET data=? WHERE col='accounts' AND id=?").run(JSON.stringify(d), OCT); db.close();
    await p.goto(URL + '/#/acc/' + OCT + '?edit=1'); await p.waitForSelector('[data-pmbar] [data-rpunk]');
    assert.match(await p.innerText('#ed-final'), /הסיכום השמור: קרן הקו בסוף החודש 777/);
    const inp = p.locator('[data-l="rows"][data-k="i"]').first(); await inp.fill('1000'); await inp.dispatchEvent('change'); // שינוי = חישוב חדש
    await p.click('#ed-savestay'); await p.waitForSelector('#ed-err .note.err'); assert.match(await p.innerText('#ed-err'), /בחר יחס/);
    await p.fill('[data-pmbar] [data-in="l"]', '80'); assert.strictEqual(await p.locator('[data-rpunk]').count(), 0); assert.match(await p.innerText('#ed-final'), /קרן הקו בסוף החודש לפי הנתונים/);
    await p.click('#ed-savestay'); await p.waitForFunction(() => /נשמר בשעה/.test(document.querySelector('[data-savest]')?.textContent || ''), null, { timeout: 10000 });
    const a = await api('GET', '/api/accounts/' + OCT); assert.strictEqual(a.rp, 20); assert.strictEqual(a.finalKeren, 800);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

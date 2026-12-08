// מסך ״פיצול״: איחוד לפי רשימה (״איסוף יומי״ / ״גביות מיוחדות בכרטיס״) ו״ניקוי דף״ — בדיקה דרך המסך, נתונים בדויים בלבד.
// לקוח עם 2 חובות מיוחדים (300 + 500, הערות שונות, רווחים ופורמט טלפון שונים) וחוב יומי 200: איחוד במיוחדות → 800 עם שתי ההערות, ביומי נשאר 200;
// הכיוון ההפוך; לחיצה חוזרת לא מכפילה; ניקוי חלקי / מלא עם עותק שנפתח ומשוחזר; פיצול שמור — בלי להעלות שוב; דף גבייה ו״נאסף״ לא נוגעים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8658, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-clr-')), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-clrf-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 1200)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
const DX = '2026-11-20';
const DAILY = [['מסך דו"ח ראשי'], ['שם פרטי', 'שם משפחה', 'יתרה', 'סוכן', 'טלפון נייד', 'קשה'],
  ['יוסי', 'כפול', 200, 'טל', '0501112222', ''], ['דנה', 'הפוכה', 100, 'טל', '0502223333', ''], ['דנה', 'הפוכה', 150, 'רובי', '0502223333', ''], ['רוני', 'רגיל', 900, 'רובי', '0503334444', ''], ['סה"כ', '', 1350, '', '', '']];
const SPECIAL = [['שם הלקוח', 'נייד', 'יתרת חוב', 'הערות'],
  ['יוסי כפול', '050-111-2222', 300, 'הערה א'], ['יוסי  כפול', '+972501112222', 500, 'הערה ב'], ['דנה הפוכה', '0502223333', 400, 'מיוחד של דנה'],
  ['שרה תאריך', '0504445555', 1000, '2026-12-06T00:00:00.000'], ['משה בלי יתרה', '', '', 'לבדוק']];

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem', viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const xlsx = async (name, aoa) => { const b64 = await p.evaluate(async (aoa) => { if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'גיליון1'); return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }); }, aoa);
    const f = path.join(TMP, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
  const names = (li) => p.$$eval(`[data-l="${li}"][data-k="n"]`, x => x.map(i => i.value));
  const rowOf = async (li, nm) => (await p.$$eval(`[data-l="${li}"][data-k="n"]`, (x, nm) => x.filter(i => i.value.replace(/\s+/g, ' ') === nm).map(i => +i.dataset.r), nm));
  const mgHead = (li, nm) => p.locator(`table[data-tl="${li}"] tr.mghead`, { hasText: nm });
  const openEd = async () => { await p.goto(URL + '/#/acc/' + SID + '?edit=1'); await p.reload(); await p.waitForSelector('#ed-sprec'); };
  let SID, OTHER, WID;

  await step('הכנה: פיצול נשמר עם קובץ איסוף יומי וקובץ גביות מיוחדות; פיצול נוסף ביום אחר', async () => {
    const o = await api('POST', '/api/accounts', { kind: 'split', date: '2026-11-19', opId: 'oth' }); OTHER = o.id;
    const oa = await api('GET', '/api/accounts/' + OTHER), od = { ...oa }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete od[k]);
    od.records = [{ n: 'לקוח קודם', a: 700, c: 'טל' }]; await api('PUT', '/api/accounts/' + OTHER, { data: od, baseVersion: oa._version, opId: 'oth2' });
    await p.goto(URL + '/#/accounts'); await p.click('#newacc'); await p.fill('#nd', DX); await p.click('[data-nk=split]'); await p.waitForSelector('#sp-ups');
    SID = p.url().split('/acc/')[1].split('?')[0];
    await p.click('[data-spu-daily]'); await p.setInputFiles('#imp-file', await xlsx('daily.xlsx', DAILY)); await p.waitForSelector('#sp-imp-ok'); await p.click('#sp-imp-ok');
    await p.click('#ed-save'); await p.waitForURL(/#\/acc\/[^?]+$/);
    await p.goto(URL + '/#/acc/' + SID + '?edit=1'); await p.waitForSelector('[data-spu-special]');
    await p.click('[data-spu-special]'); await p.setInputFiles('#spx-f', await xlsx('special.xlsx', SPECIAL)); await p.waitForFunction(() => document.getElementById('spx-save')?.disabled === false); await p.click('#spx-save');
    await p.waitForSelector('#ed-sprec [data-k="n"]');
    const S = await api('GET', '/api/specials?date=' + DX); assert.strictEqual(S.count, 5); assert.strictEqual(S.rows.find(r => r.n === 'שרה תאריך').note, '06.12.2026', 'תאריך מהקובץ — לא מחרוזת ISO');
  });

  await step('פיצול שמור, בלי להעלות שוב: ״איחוד שורות״ ו״איחוד חובות כפולים״ ליד הכותרת של כל רשימה; בסרגל התחתון כתוב לאיזו רשימה', async () => {
    await openEd();
    for (const li of ['records', 'sprec']) for (const k of ['rows', 'debts']) assert.ok(await p.isVisible(`[data-lm="${li}|${k}"]`), li + k);
    assert.match(await p.innerText('[data-eact]:has-text("איחוד שורות")'), /איחוד שורות\s*\(איסוף יומי\)/); assert.match(await p.innerText('[data-eact]:has-text("איחוד חובות כפולים")'), /\(איסוף יומי\)/);
    assert.match(await p.innerText('#ed-h-records'), /איסוף יומי \(3\) · סה״כ 1,350/); assert.match(await p.innerText('#ed-h-sprec'), /\(5\) · יתרות ידועות 2,200/);
  });

  await step('איחוד שורות בגביות המיוחדות: יוסי — שורה אחת 800 ₪ עם שתי ההערות (רווח כפול ו־+972 זוהו); ביומי נשאר 200; ההודעה אומרת איזו רשימה; הגלילה נשמרת', async () => {
    await p.locator('[data-lm="sprec|rows"]').scrollIntoViewIfNeeded(); const y0 = await p.evaluate(() => window.scrollY);
    await p.click('[data-lm="sprec|rows"]'); await p.waitForSelector('#ed-sprec tr.mghead');
    const h = mgHead('sprec', 'יוסי'); assert.match(await h.innerText(), /2 חובות[\s\S]*800/);
    assert.deepStrictEqual(await h.locator('[data-k="note"]').evaluateAll(x => x.map(i => i.value)), ['הערה א', 'הערה ב']);
    assert.match(await p.innerText('#mgmsg'), /נבדקה הרשימה ״גביות מיוחדות בכרטיס״ \(איחוד שורות\): אוחדו 2 שורות · עכשיו 4 לקוחות · סה״כ 2,200/);
    assert.match(await p.innerText('#ed-h-sprec'), /\(4\) · יתרות ידועות 2,200/);
    const r = await rowOf('records', 'יוסי כפול'); assert.strictEqual(r.length, 1); assert.strictEqual(await p.inputValue(`[data-l="records"][data-r="${r[0]}"][data-k="a"]`), '200');
    assert.strictEqual(await p.$$eval('table[data-tl="records"] tr.mghead', x => x.length), 0, 'האיסוף היומי לא אוחד');
    assert.ok(Math.abs((await p.evaluate(() => window.scrollY)) - y0) < 80, 'מיקום הגלילה נשמר');
  });

  await step('לחיצה חוזרת לא מכפילה; עריכת הערה בשורה המאוחדת', async () => {
    await p.click('[data-lm="sprec|rows"]'); await p.waitForSelector('#mgmsg');
    assert.match(await p.innerText('#mgmsg'), /לא אוחדו שורות/); assert.match(await mgHead('sprec', 'יוסי').innerText(), /800/); assert.match(await p.innerText('#ed-h-sprec'), /יתרות ידועות 2,200/);
    const inp = mgHead('sprec', 'יוסי').locator('[data-k="note"]').nth(1); await inp.fill('הערה ב — עודכנה בשורה המאוחדת'); await inp.dispatchEvent('change');
  });

  await step('הכיוון ההפוך: חוב נוסף לדנה באיסוף היומי (50, ידני) → איחוד באיסוף היומי — דנה 300 בשורה אחת; בגביות המיוחדות דנה נשארת 400 לבד', async () => {
    await p.click('[data-add="records"]'); const nr = (await names('records')).length - 1;
    await p.fill(`[data-l="records"][data-r="${nr}"][data-k="n"]`, 'דנה  הפוכה'); await p.locator(`[data-l="records"][data-r="${nr}"][data-k="n"]`).dispatchEvent('change');
    await p.fill(`[data-l="records"][data-r="${nr}"][data-k="a"]`, '50'); await p.locator(`[data-l="records"][data-r="${nr}"][data-k="a"]`).dispatchEvent('change');
    await p.click('[data-lm="records|rows"]'); await p.waitForSelector('table[data-tl="records"] tr.mghead');
    assert.match(await mgHead('records', 'דנה').innerText(), /2 חובות[\s\S]*300/); assert.match(await p.innerText('#mgmsg'), /״איסוף יומי״ \(איחוד שורות\): אוחדו 2 שורות · עכשיו 3 לקוחות · סה״כ 1,400/);
    const d = await rowOf('sprec', 'דנה הפוכה'); assert.strictEqual(d.length, 1); assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${d[0]}"][data-k="a"]`), '400');
    assert.match(await mgHead('sprec', 'יוסי').innerText(), /800/);
    await p.click('[data-lm="records|rows"]'); assert.match(await mgHead('records', 'דנה').innerText(), /300/); assert.match(await p.innerText('#ed-h-records'), /\(3\) · סה״כ 1,400/);
  });

  await step('איחוד חובות כפולים בגביות המיוחדות: יוסי שורה אחת 800 עם שתי ההערות; פעם שנייה — אותו סכום; היומי לא השתנה', async () => {
    await p.click('[data-lm="sprec|debts"]'); await p.waitForFunction(() => !document.querySelector('#ed-sprec tr.mghead'));
    const y = await rowOf('sprec', 'יוסי כפול'); assert.strictEqual(y.length, 1);
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${y[0]}"][data-k="a"]`), '800');
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${y[0]}"][data-k="note"]`), 'הערה א · הערה ב — עודכנה בשורה המאוחדת');
    assert.match(await p.innerText('#mgmsg'), /״גביות מיוחדות בכרטיס״ \(איחוד חובות כפולים\): אוחדו 1 שורות/);
    await p.click('[data-lm="sprec|debts"]'); assert.match(await p.innerText('#mgmsg'), /לא אוחדו/); assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await rowOf('sprec', 'יוסי כפול'))[0]}"][data-k="a"]`), '800');
    assert.match(await p.innerText('#ed-h-sprec'), /\(4\) · יתרות ידועות 2,200/); assert.match(await p.innerText('#ed-h-records'), /\(3\) · סה״כ 1,400/);
    await p.click('#ed-savestay'); await p.waitForFunction(() => /נשמר/.test(document.querySelector('[data-savest]')?.textContent || ''));
    await openEd(); assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await rowOf('sprec', 'יוסי כפול'))[0]}"][data-k="a"]`), '800');
    const S = await api('GET', '/api/specials?date=' + DX); assert.strictEqual(S.rows.filter(r => /יוסי/.test(r.n)).length, 1); assert.strictEqual(S.total, 2200);
    const A = await api('GET', '/api/accounts/' + SID); assert.strictEqual(A.records.reduce((s, r) => s + r.a, 0), 1400);
  });

  await step('דף גבייה ו״נאסף״: רוני הועבר לאיסוף וסומן נאסף (לפני הניקוי)', async () => {
    const A = await api('GET', '/api/accounts/' + SID), r = A.records.find(x => /רוני/.test(x.n));
    const out = await api('POST', '/api/split-tools/xfer', { splitId: SID, baseVersion: A._version, date: DX, workId: null, names: ['רובי'], opId: 'xf',
      entries: [{ sid: r._k, id: r._k, man: false, n: r.n, a: r.a, t: '10:00', s: '', p: r.ph || '', c: r.c, h: '' }] }); WID = out.workId;
    const w = await api('GET', '/api/accounts/' + WID), data = { ...w }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
    data.entries = data.entries.map(e => ({ ...e, s: 'נאסף' })); await api('PUT', '/api/accounts/' + WID, { data, baseVersion: w._version, opId: 'm1' });
  });

  await step('ניקוי שנכשל (העותק לא נשמר): הדף נשאר פתוח עם הנתונים', async () => {
    await openEd(); await p.route('**/api/split-clear', r => r.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'שמירת העותק נכשלה' }) }));
    await p.click('#ed-clear'); await p.check('input[name=clr][value=all]'); await p.click('#clr-ok'); await p.waitForSelector('#clr-err .note.err');
    assert.match(await p.innerText('#clr-err'), /הניקוי לא בוצע[\s\S]*הנתונים נשארו בדף/); await p.unroute('**/api/split-clear'); await p.click('#sheet [data-close]');
    assert.strictEqual((await names('sprec')).length, 4); assert.strictEqual((await api('GET', '/api/specials?date=' + DX)).count, 4);
  });

  await step('ניקוי חלקי — האיסוף היומי בלבד: הכפתור בראש הדף, תאריך וספירה לכל אפשרות; אחרי רענון היומי ריק והמיוחדות + ההערות נשארו', async () => {
    const hb = await p.locator('#ed-clear').boundingBox(), sb = await p.locator('#hsave').boundingBox(); assert.ok(hb.y < 150 && Math.abs(hb.y - sb.y) < 20, 'ליד ״שמור שינויים״ בראש הדף');
    await p.click('#ed-clear'); await p.waitForSelector('.clr-opts'); const T = await p.innerText('#sheet');
    assert.match(T, /20\.11\.2026/); assert.strictEqual(await p.innerText('[data-clr-n=daily]'), '3'); assert.strictEqual(await p.innerText('[data-clr-n=special]'), '4'); assert.strictEqual(await p.innerText('[data-clr-n=all]'), '7');
    assert.strictEqual(await p.isDisabled('#clr-ok'), true); assert.ok(await p.isVisible('#sheet button[data-close]:has-text("ביטול")'));
    await p.check('input[name=clr][value=daily]'); await p.click('#clr-ok'); await p.waitForSelector('#clr-done');
    assert.match(await p.innerText('#clr-done'), /נוקה האיסוף היומי \(3 שורות\) · נשמר עותק/);
    await openEd(); assert.deepStrictEqual(await names('records'), []); assert.match(await p.innerText('#ed-h-records'), /\(0\) · סה״כ 0/);
    assert.match(await p.innerText('#spu-daily'), /עוד לא נטען קובץ/);
    assert.strictEqual((await names('sprec')).length, 4); assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await rowOf('sprec', 'יוסי כפול'))[0]}"][data-k="note"]`), 'הערה א · הערה ב — עודכנה בשורה המאוחדת');
    assert.match(await p.innerText('#ed-h-sprec'), /\(4\) · יתרות ידועות 2,200/);
  });

  await step('ניקוי מלא: שתי הרשימות ריקות, התאריך והכותרת נשמרו, העותק נפתח עם ההערות, אפשר לטעון קבצים חדשים; שאר הנתונים לא נגעו', async () => {
    await p.click('#ed-clear'); await p.check('input[name=clr][value=all]'); await p.click('#clr-ok'); await p.waitForSelector('#clr-done');
    await openEd(); assert.deepStrictEqual(await names('records'), []); assert.deepStrictEqual(await names('sprec'), []);
    assert.strictEqual(await p.inputValue('#ed-date'), DX); assert.match(await p.inputValue('#ed-title'), /20\.11\.2026/);
    assert.match(await p.innerText('#ed-h-sprec'), /\(0\) · יתרות ידועות 0/); assert.match(await p.innerText('[data-spu-sinfo]'), /לא הועלה קובץ/);
    // העותק שנשמר לפני הניקוי
    await p.click('#ed-clear'); await p.click('#clr-snaps'); await p.waitForSelector('[data-snv]'); assert.strictEqual(await p.$$eval('[data-snv]', x => x.length), 2);
    await p.click('[data-snv] >> nth=0'); await p.waitForSelector('#snv-h2'); assert.match(await p.innerText('#snv-h2'), /\(4\)/);
    assert.match(await p.innerText('#sheet'), /הערה א · הערה ב — עודכנה בשורה המאוחדת/); await p.click('#sheet .x');
    // לא נגעו: פיצול אחר, דף הגבייה וסימון ״נאסף״
    assert.strictEqual((await api('GET', '/api/accounts/' + OTHER)).records.length, 1);
    const w0 = await api('GET', '/api/accounts/' + WID), w = { ...w0, entries: w0.entries.filter(e => !e.sp) }; assert.strictEqual(w.entries.length, 1); assert.strictEqual(w.entries[0].s, 'נאסף'); assert.strictEqual(w.entries[0].a, 900); // ״גבייה מיוחדת״ שסומנה נשארת ברשימה (רישום של מה שנגבה)
    // קבצים חדשים באותו תאריך
    await p.click('[data-spu-daily]'); await p.setInputFiles('#imp-file', await xlsx('daily2.xlsx', DAILY)); await p.waitForSelector('#sp-imp-ok'); await p.click('#sp-imp-ok');
    await p.waitForFunction(() => document.querySelectorAll('[data-l="records"][data-k="n"]').length > 0);
    await p.click('[data-spu-special]'); await p.setInputFiles('#spx-f', await xlsx('special2.xlsx', SPECIAL)); await p.waitForFunction(() => document.getElementById('spx-save')?.disabled === false); await p.click('#spx-save');
    await p.waitForFunction(() => document.querySelectorAll('[data-l="sprec"][data-k="n"]').length === 5); await p.click('#ed-savestay');
    await p.waitForFunction(() => /נשמר/.test(document.querySelector('[data-savest]')?.textContent || ''));
    await openEd(); assert.strictEqual((await names('records')).length, 3); assert.strictEqual((await names('sprec')).length, 5);
  });

  await step('שחזור מעותק: מחזיר את הגביות המיוחדות עם ההערות (ונשמר עותק של המצב שלפני השחזור)', async () => {
    const L = await api('GET', '/api/split-snaps?splitId=' + SID); const full = L.find(x => x.scope === 'all'); assert.ok(full);
    await p.click('#ed-clear'); await p.click('#clr-snaps'); await p.click(`[data-snv="${full.id}"]`); await p.click('#snv-restore');
    await p.waitForFunction(() => document.querySelectorAll('[data-l="sprec"][data-k="n"]').length === 4);
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await rowOf('sprec', 'יוסי כפול'))[0]}"][data-k="a"]`), '800');
    assert.strictEqual((await api('GET', '/api/split-snaps?splitId=' + SID)).length, 3);
    await p.screenshot({ path: path.join(DATA, 'split-clear.png'), fullPage: false });
    await p.click('#ed-clear'); await p.screenshot({ path: path.join(DATA, 'clear-sheet.png') });
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו · צילומים: ${DATA}`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

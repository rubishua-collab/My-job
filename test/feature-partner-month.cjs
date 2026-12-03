// בדיקת קבלה: ״חשבון חודשי עם שותף״ — לשונית נפרדת, מסך ״חשבון בוקר״ כבסיס, חודש לפי הקובץ (לא לפי יום ההעלאה),
// חשבון אחד לחודש (עדכון באישור, בלי ספירה כפולה), והפרדה מלאה מהקו הפרטי.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const XLSX = (() => { const vm = require('vm'); const sb = { console }; sb.self = sb; sb.window = sb; vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/vendor/xlsx.full.min.js'), 'utf8'), sb); return sb.XLSX; })();
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8613, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pm-')), OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pmx-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
// קובץ בדיקה בפורמט דו״ח ההכנסות המפורט
const xl = (name, title, rows) => {
  const aoa = [[title], [], ['שם משפחה', 'שם פרטי', 'תשלום קרן', 'תשלום ריבית'], ...rows.map(r => [r[0], r[1], r[2], r[3]]), ['סה״כ', '', rows.reduce((s, r) => s + r[2], 0), rows.reduce((s, r) => s + r[3], 0)]];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'דוח'); const f = path.join(OUT, name); fs.writeFileSync(f, Buffer.from(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))); return f;
};
const ROWS = [['כהן', 'שמעון', 1000, 200], ['לוי', 'רחל', 500, 150], ['מזרחי', 'דוד', 0, 80]];
const F_NOV = xl('report.xlsx', 'דו״ח הכנסות מפורט · נובמבר 2026', ROWS);
const F_NOV2 = xl('report-fix.xlsx', 'דו״ח הכנסות מפורט · נובמבר 2026', [['כהן', 'שמעון', 1000, 260], ['לוי', 'רחל', 500, 150], ['מזרחי', 'דוד', 0, 80]]);
const F_BAD = xl('mixed.xlsx', 'דו״ח הכנסות · אוקטובר 2026 עד נובמבר 2026', ROWS);
const F_NONE = xl('plain.xlsx', 'דו״ח הכנסות מפורט', ROWS);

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
  const mk = async (kind, date, f, op) => { const { id } = await api('POST', '/api/accounts', { kind, date, opId: op }); const a = await api('GET', '/api/accounts/' + id); await api('PUT', '/api/accounts/' + id, { data: { ...strip(a), ...f }, baseVersion: a._version, opId: op + 'f' }); return id; };
  // הקו הפרטי: חשבון בוקר ואיסוף יום
  await mk('morning', '2026-12-01', { rows: [{ n: 'פרטי אחד', i: 300, p: 2000 }], keren: 10000 }, 'm1');
  await mk('morning', '2026-12-02', { rows: [{ n: 'פרטי שניים', i: 120, p: 700 }] }, 'm2');
  await mk('work', '2026-12-02', { entries: [{ n: 'לקוח איסוף', a: 900, c: 'בן', t: '10:00' }] }, 'w1');
  const priv = async () => (await api('GET', '/api/accounts')).map(a => [a.id, a.kind, a.date, a.rows, a.headline && a.headline.value].join('|')).join('\n');
  const P0 = await priv(), N0 = (await api('GET', '/api/accounts')).length;
  const S0 = JSON.stringify(await api('GET', '/api/search?q=' + encodeURIComponent('מזרחי')));

  const openTab = async () => { await p.goto(URL + '/#/accounts'); await p.waitForSelector('.chip[data-k="pmonth"]'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('#pm-new'); await p.waitForTimeout(300); };
  const upload = async (file) => { await p.click('#pm-xl'); await p.waitForSelector('#pmx-pick'); await p.setInputFiles('#pmx-f', file); await p.waitForSelector('#pmx-per'); await p.waitForTimeout(500); };
  const hist = async () => p.$$eval('#pm-hist .pm-row', els => els.map(e => [e.dataset.month, e.querySelector('.t').textContent.trim(), e.querySelector('[data-pmfinal]').textContent]));
  let ACC;

  await step('״חשבונות״: לשונית ״חשבון חודשי עם שותף״ ליד הלשוניות; ב״+ חשבון חדש״ — מתחת ל״איסוף יום״', async () => {
    await p.goto(URL + '/#/accounts'); await p.waitForSelector('.chip[data-k="pmonth"]');
    assert.strictEqual((await p.innerText('.chip[data-k="pmonth"]')).trim(), 'חשבון חודשי עם שותף');
    await p.click('#newacc'); await p.waitForSelector('#nk-pm');
    assert.deepStrictEqual(await p.$$eval('#sheet .btn.xl', els => els.map(e => e.textContent.trim())), ['חשבון בוקר', 'פיצול', 'חשבון גובים', 'איסוף יום', 'חשבון חודשי עם שותף']);
    await p.click('#sheet [data-close]');
  });

  await step('העלאה ב־3.12.2026 של קובץ ״נובמבר 2026״: החודש מוצג לפני השמירה, תאריך ההעלאה בנפרד; שותף חדש עם אחוזים', async () => {
    await openTab(); await upload(F_NOV);
    assert.match(await p.innerText('#pmx-per'), /חודש ההתחשבנות לפי הקובץ: נובמבר 2026/);
    assert.strictEqual(await p.inputValue('#pmx-m'), '2026-11'); assert.strictEqual(await p.innerText('#pmx-up'), '03.12.2026');
    assert.match(await p.innerText('#pmx-body'), /נקראו 3 לקוחות/);
    await p.fill('#pm-nn', 'משה'); await p.fill('#sheet [data-pmbar] [data-in="r"]', '40'); assert.strictEqual(await p.inputValue('#sheet [data-pmbar] [data-in="l"]'), '60');
    assert.match(await p.innerText('#pmx-save'), /שמור תחת נובמבר 2026/);
    await p.dblclick('#pmx-save'); await p.waitForURL(/#\/acc\/a/, { timeout: 15000 }); await p.waitForSelector('#pm-title');
    ACC = p.url().split('#/acc/')[1].split('?')[0];
    assert.strictEqual((await p.innerText('#pm-title')).trim(), 'חשבון עם משה · נובמבר 2026');
    const a = await api('GET', '/api/accounts/' + ACC); assert.strictEqual(a.kind, 'pmonth'); assert.strictEqual(a.month, '2026-11'); assert.strictEqual(a.rp, 40); assert.strictEqual(a.rows.length, 3);
    assert.strictEqual(new Date(a.uploadedAt).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), '2026-12-03');
  });

  await step('המסך של ״חשבון בוקר״: אותם סעיפים וחישובים, עם אחוזי הקו המשותף (40% יתרת ריבית / 60% לקרן הקו)', async () => {
    const t = await p.innerText('.rep'); for (const h of ['ריבית שנגבתה', 'קרן שנגבתה', 'חלוקת הריבית', 'בניית הקרן', 'הלוואות', 'סיכום סופי']) assert.ok(t.includes(h), h);
    assert.match(t, /יתרת הריבית לחלוקה \(40%\)/); assert.match(t, /לקרן הקו \(60%\)/);
    // ריבית 430: רובי 172, הקו 258; קרן 1,500 → סופי 1,758
    assert.match(await p.innerText('tr.final'), /1,758/);
    assert.strictEqual(await p.locator('#dprev').count(), 0, 'בלי ״יום קודם״ של הקו הפרטי');
  });

  await step('בהיסטוריה של השותף: פעם אחת, תחת נובמבר 2026 — חודש, סכום מסכם ותאריך עדכון', async () => {
    await openTab(); const H = await hist(); assert.strictEqual(H.length, 1); assert.strictEqual(H[0][0], '2026-11'); assert.strictEqual(H[0][1], 'נובמבר 2026'); assert.strictEqual(numOf(H[0][2]), 1758);
    assert.match(await p.innerText('#pm-hist'), /עודכן לאחרונה: 03\.12\.2026/); assert.match(await p.innerText('#pm-pct'), /לקרן הקו 60% · יתרת הריבית לחלוקה 40%/);
  });

  await step('אותו קובץ שוב: ״כבר קיים״, השורות זהות; אישור — עדיין חשבון אחד ו־3 שורות (בלי ספירה כפולה)', async () => {
    await upload(F_NOV); await p.waitForSelector('#pmx-exists');
    assert.match(await p.innerText('#pmx-exists'), /החשבון של נובמבר 2026 כבר קיים/); assert.match(await p.innerText('#pmx-diff'), /השורות זהות/);
    assert.match(await p.innerText('#pmx-save'), /אשר עדכון החשבון של נובמבר 2026/);
    await p.click('#pmx-save'); await p.waitForURL(new RegExp('#/acc/' + ACC)); await p.waitForSelector('#pm-title');
    const a = await api('GET', '/api/accounts/' + ACC); assert.strictEqual(a.rows.length, 3);
    await openTab(); assert.strictEqual((await hist()).length, 1);
  });

  await step('קובץ מתוקן לנובמבר: מוצגים השינויים (השתנו 1, סופי 1,758 → 1,794) ורק אחרי אישור — עדכון', async () => {
    await upload(F_NOV2); await p.waitForSelector('#pmx-diff');
    const d = await p.innerText('#pmx-diff'); assert.match(d, /נוספו 0 · הוסרו 0 · השתנו 1/); assert.match(d, /1,758[\s\S]*1,794/);
    assert.strictEqual(numOf((await api('GET', '/api/pmonths?p=' + (await api('GET', '/api/partners'))[0].id)).total.final), 1758, 'לפני האישור — בלי שינוי');
    await p.click('#pmx-save'); await p.waitForURL(new RegExp('#/acc/' + ACC)); await p.waitForSelector('tr.final');
    assert.match(await p.innerText('tr.final'), /1,794/);
  });

  await step('פתיחה מחדש מההיסטוריה, עריכת סכום ושמירה: הסיכום של נובמבר מתעדכן', async () => {
    await openTab(); await p.click('#pm-hist .pm-row[data-month="2026-11"]'); await p.waitForSelector('#pm-title');
    await p.click('a[href$="?edit=1"]'); await p.waitForSelector('[data-l="rows"][data-k="i"]');
    assert.match(await p.innerText('#pm-title'), /חשבון עם משה · נובמבר 2026/);
    const inp = p.locator('[data-l="rows"][data-k="i"]').nth(1); await inp.fill('250'); await inp.dispatchEvent('change'); // לוי: ריבית 150 → 250
    await p.click('#ed-save'); await p.waitForURL(new RegExp('#/acc/' + ACC + '$'), { timeout: 15000 }); await p.waitForSelector('tr.final');
    assert.match(await p.innerText('tr.final'), /1,854/); // ריבית 590 → הקו 354 + קרן 1,500
    await openTab(); const H = await hist(); assert.strictEqual(H.length, 1); assert.strictEqual(numOf(H[0][2]), 1854); assert.match(await p.innerText('#pm-tot-final'), /1,854/);
  });

  await step('קובץ עם סימונים סותרים / בלי תקופה: מבקש לבחור חודש ושנה לפני השמירה', async () => {
    await upload(F_BAD); assert.match(await p.innerText('#pmx-per'), /סימונים סותרים[\s\S]*אוקטובר 2026, נובמבר 2026/); assert.strictEqual(await p.inputValue('#pmx-m'), ''); assert.ok(await p.isDisabled('#pmx-save'));
    await p.click('#sheet [data-close]'); await upload(F_NONE); assert.match(await p.innerText('#pmx-per'), /לא מצאתי בקובץ את חודש ההתחשבנות/); assert.ok(await p.isDisabled('#pmx-save'));
    await p.fill('#pmx-m', '2026-10'); await p.waitForTimeout(400); assert.ok(!(await p.isDisabled('#pmx-save'))); assert.match(await p.innerText('#pmx-save'), /שמור תחת אוקטובר 2026/);
    await p.click('#sheet [data-close]');
  });

  await step('הקו הפרטי לא השתנה: אותם חשבונות, סכומים ומונה; ״הכול״ בלי חשבון השותף; חיפוש לא מוצא את השותף', async () => {
    assert.strictEqual(await priv(), P0); assert.strictEqual((await api('GET', '/api/accounts')).length, N0);
    await p.goto(URL + '/#/accounts'); await p.click('.chip[data-k=""]'); await p.waitForSelector('#alist .accrow');
    assert.strictEqual((await p.innerText('#acount')).trim(), N0 + ' חשבונות שמורים'); assert.strictEqual(await p.locator('#alist .accrow').count(), N0);
    assert.ok(!/משה|נובמבר 2026/.test(await p.innerText('#alist')));
    assert.strictEqual(JSON.stringify(await api('GET', '/api/search?q=' + encodeURIComponent('מזרחי'))), S0);
    for (const k of ['morning', 'split', 'collectors', 'work']) assert.ok((await api('GET', '/api/accounts?kind=' + k)).every(a => a.kind === k));
  });

  await step('פתיחת יום חדש בקו הפרטי עצמאית: הקרן הקיימת = הקרן הסופית של חשבון הבוקר הפרטי הקודם', async () => {
    const L = await api('GET', '/api/accounts?kind=morning'); const last = L.find(a => a.date === '2026-12-02');
    const { id } = await api('POST', '/api/accounts', { kind: 'morning', date: '2026-12-03', opId: 'm3' }); const a = await api('GET', '/api/accounts/' + id);
    assert.strictEqual(a.keren, last.headline.value); assert.strictEqual(a.prev.id, last.id);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

// ״גביות מיוחדות בכרטיס״ — בדיקת קבלה דרך המסכים, נתונים בדויים בלבד:
// מסך עריכת הפיצול: שני כרטיסי העלאה (״איסוף יומי״ — הקליטה הקיימת; ״גביות מיוחדות בכרטיס״ — קובץ רשות, עמודה לא מזוהה → בחירה),
// איסוף יומי 5,000 ₪ + גביות מיוחדות 12,000 ₪ → ״ניהול גבייה יומית״: 5,000 בסיכום, 12,000 במקטע (פתוח, ענבר, טבלה / כרטיסים בטלפון),
// טעינה חוזרת בלי כפילות, קליטה שנכשלת שומרת את הקודם, החלפת הקובץ המיוחד בלבד — שורות האיסוף, הגובים ו״נאסף״ נשמרים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8657, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-spx-')), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-spxf-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 1000)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
// קובץ האיסוף היומי (מבנה ״מסך דו״ח ראשי״): 5,000 ₪
const DAILY = [['מסך דו"ח ראשי'], ['שם פרטי', 'שם משפחה', 'יתרה', 'סוכן', 'טלפון נייד', 'קשה'],
  ['אבי', 'דמה', 2000, 'טל', '0500000401', ''], ['בני', 'דמה', 1800, 'רובי', '0500000402', ''], ['גדי', 'דמה', 1200, 'טל', '0500000403', ''], ['סה"כ', '', 5000, '', '', '']];
// קובץ הגביות המיוחדות: יתרות ידועות 12,000 ₪, לקוח אחד בלי יתרה, עמודה ״סניף״ שלא מזוהה. ״אבי דמה״ מופיע בשני הקבצים
const SPECIAL = [['גביות מיוחדות — דוח כרטיס'], ['שם הלקוח', 'נייד', 'יתרת חוב', 'הערות', 'סניף'],
  ['דליה מנותקת', '050-000-0501', '5,000', 'לא עונה חודשיים', 'צפון'], ['הדס מנותקת', '0500000502', 4000, 'החליפה מספר', 'דרום'],
  ['אבי דמה', '0500000401', 3000, 'חוב ישן בכרטיס', 'צפון'], ['ורד בלי יתרה', '0500000504', '', 'לבדוק מול הכרטיס', 'מרכז'], ['סה"כ', '', 12000, '', '']];
const SPECIAL2 = [['שם הלקוח', 'טלפון', 'יתרה', 'הערה'], ['זיו חדש', '0500000601', 6000, 'החלפה'], ['חן חדשה', '0500000602', 1000, '']];
const BAD = [['עמודה א', 'עמודה ב'], ['1', '2']];

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const login = async (opts) => { const ctx = await b.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem', ...opts }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis'); return { ctx, p }; };
  let { ctx, p } = await login({ viewport: { width: 1280, height: 900 } });
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const xlsx = async (name, aoa) => { const b64 = await p.evaluate(async (aoa) => { if (!window.XLSX) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/xlsx.full.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'גיליון1'); return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }); }, aoa);
    const f = path.join(TMP, name); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return f; };
  let SID, WID;

  await step('מסך עריכת הפיצול: שני כרטיסים מתחת לתאריך ולכותרת ומעל טבלת הלקוחות — זה לצד זה במחשב', async () => {
    await p.goto(URL + '/#/accounts'); await p.click('#newacc'); await p.fill('#nd', TODAY); await p.click('[data-nk=split]'); await p.waitForSelector('#sp-ups');
    SID = p.url().split('/acc/')[1].split('?')[0];
    const order = await p.evaluate(() => { const u = document.getElementById('sp-ups'), d = document.getElementById('ed-date'), t = document.querySelector('[data-tl="records"]');
      return { afterDate: !!(d.compareDocumentPosition(u) & 4), beforeTable: !!(u.compareDocumentPosition(t) & 4) }; });
    assert.deepStrictEqual(order, { afterDate: true, beforeTable: true });
    const [a, c] = [await p.locator('#spu-daily').boundingBox(), await p.locator('#spu-special').boundingBox()]; assert.ok(Math.abs(a.y - c.y) < 4 && Math.abs(a.x - c.x) > 100, 'זה לצד זה');
    assert.match(await p.innerText('#spu-daily'), /איסוף יומי/); assert.match(await p.innerText('#spu-special'), /גביות מיוחדות בכרטיס/);
    assert.strictEqual((await p.innerText('[data-spu-special]')).trim(), 'העלאת קובץ גביות מיוחדות');
  });

  await step('״איסוף יומי״ — הקליטה הקיימת מקובץ אקסל: 3 לקוחות, 5,000 ₪; הכרטיס מציג שם קובץ, מספר רשומות ו״החלפת קובץ״; שמירה', async () => {
    await p.click('[data-spu-daily]'); await p.setInputFiles('#imp-file', await xlsx('daily-5000.xlsx', DAILY));
    await p.waitForSelector('#sp-imp-ok'); await p.click('#sp-imp-ok'); await p.waitForSelector('#sp-ups [data-spu-dfile]');
    assert.match(await p.innerText('#spu-daily'), /daily-5000\.xlsx · נקלטו 3 רשומות/); assert.strictEqual((await p.innerText('[data-spu-daily]')).trim(), 'החלפת קובץ');
    await p.click('#ed-save'); await p.waitForURL(/#\/acc\/[^?]+$/);
    const a = await api('GET', '/api/accounts/' + SID); assert.strictEqual(a.records.reduce((s, r) => s + r.a, 0), 5000); assert.strictEqual(a.impFile.name, 'daily-5000.xlsx');
  });

  await step('העברה לאיסוף היומי (המנגנון הקיים) — 5,000 ₪ לשני גובים', async () => {
    const a = await api('GET', '/api/accounts/' + SID);
    const out = await api('POST', '/api/split-tools/xfer', { splitId: SID, baseVersion: a._version, date: TODAY, workId: null, names: ['טל', 'רובי'], opId: 'xf1',
      entries: a.records.map((r, i) => ({ sid: r._k, id: r._k, man: false, n: r.n, a: r.a, t: '1' + i + ':00', s: '', p: r.ph || '', c: r.c, h: '' })) });
    WID = out.workId; const w = await api('GET', '/api/accounts/' + WID); assert.strictEqual(w.entries.reduce((s, e) => s + e.a, 0), 5000);
  });

  await step('״גביות מיוחדות בכרטיס״ אחרי שהאיסוף כבר נשמר: עמודה לא מזוהה (״סניף״) — בוחרים שדה לפני השמירה; 4 רשומות, 12,000 ₪', async () => {
    await p.goto(URL + '/#/acc/' + SID + '?edit=1'); await p.waitForSelector('[data-spu-special]');
    await p.click('[data-spu-special]'); await p.setInputFiles('#spx-f', await xlsx('special-12000.xlsx', SPECIAL));
    await p.waitForSelector('#spx-unk'); assert.match(await p.innerText('#spx-unk'), /עמודה אחת לא זוהתה/);
    assert.strictEqual(await p.isDisabled('#spx-save'), true); assert.match(await p.innerText('#spx-save'), /בחר שדה/);
    assert.strictEqual(numOf(await p.innerText('#spx-cnt')), 4); assert.strictEqual(numOf(await p.innerText('#spx-tot')), 12000);
    await p.selectOption('[data-spcol="4"]', 'note'); await p.waitForFunction(() => !document.getElementById('spx-save').disabled);
    await p.click('#spx-save'); await p.waitForFunction(() => /special-12000\.xlsx/.test(document.querySelector('[data-spu-sinfo]')?.textContent || ''));
    assert.match(await p.innerText('[data-spu-sinfo]'), /נקלטו 4 רשומות · יתרות ידועות 12,000/); assert.strictEqual((await p.innerText('[data-spu-special]')).trim(), 'החלפת קובץ');
    const S = await api('GET', '/api/specials?date=' + TODAY); assert.strictEqual(S.count, 4); assert.strictEqual(S.total, 12000); assert.strictEqual(S.unknown, 1);
    assert.strictEqual(S.rows.find(x => x.n === 'דליה מנותקת').note, 'לא עונה חודשיים · צפון');
  });

  await step('״ניהול גבייה יומית״ אחרי רענון וכניסה מחדש: 5,000 ₪ בסיכום, ״גביות מיוחדות בכרטיס״ פתוח מתחת לסיכום — 4 לקוחות, 12,000 ₪', async () => {
    await ctx.close(); ({ ctx, p } = await login({ viewport: { width: 1280, height: 900 } }));
    await p.goto(URL + '/#/daily-coll'); await p.waitForSelector('.dc-sum'); await p.reload(); await p.waitForSelector('#spx');
    assert.strictEqual(numOf(await p.locator('.dc-sum .k').first().locator('.v').innerText()), 5000);
    assert.strictEqual(await p.evaluate(() => document.getElementById('spx').open), true);
    // הסדר: קודם ״איסוף יומי״ (כותרת + הגובים), ומיד אחרי הגובה האחרון — ״גביות מיוחדות בכרטיס״
    const pos = await p.evaluate(() => { const h = document.getElementById('dc-hd-daily'), x = document.getElementById('spx'), cs = document.querySelectorAll('.dc-c'), last = cs[cs.length - 1];
      return { hdFirst: !!(h.compareDocumentPosition(cs[0]) & 4), afterLast: !!(last.compareDocumentPosition(x) & 4), next: x.previousElementSibling === last }; });
    assert.deepStrictEqual(pos, { hdFirst: true, afterLast: true, next: true });
    assert.match(await p.innerText('#dc-hd-daily'), /איסוף יומי\s*3 לקוחות · מתוכנן 5,000/);
    assert.strictEqual(numOf(await p.innerText('[data-spx-count]')), 4); assert.strictEqual(numOf(await p.innerText('[data-spx-total]')), 12000);
    assert.strictEqual(await p.evaluate(() => getComputedStyle(document.getElementById('spx')).borderInlineStartColor), 'rgb(217, 119, 6)');
    const T = await p.innerText('#spx'); for (const t of ['דליה מנותקת', '050-0000501', 'לא עונה חודשיים', 'לא צוין', 'אבי דמה']) assert.ok(T.includes(t), t);
    assert.strictEqual(await p.evaluate(() => getComputedStyle(document.querySelector('#spx thead')).display), 'table-header-group');
    // ״אבי דמה״ מופיע גם באיסוף (2,000) — כל רשימה בהקשר שלה; הסיכום נשאר 5,000
    await p.click('#spx > summary'); assert.strictEqual(await p.evaluate(() => document.getElementById('spx').open), false);
    await p.click('#spx > summary'); assert.strictEqual(await p.evaluate(() => document.getElementById('spx').open), true);
    await p.screenshot({ path: path.join(DATA, 'daily-desktop.png'), fullPage: true });
  });

  await step('הקובץ המיוחד לא משנה סכומים: מתוכנן, נאסף וחשבון הגובים זהים לפני ואחרי', async () => {
    const S = await api('GET', '/api/between/summary?date=' + TODAY); assert.strictEqual(S.T.due, 5000); assert.strictEqual(S.T.got, 0);
    assert.strictEqual(S.rows.find(r => r.c === 'טל').due, 3200); assert.strictEqual(S.rows.find(r => r.c === 'רובי').due, 1800);
  });

  await step('טעינה חוזרת של אותו קובץ — בלי שורות כפולות; קובץ שלא נקלט — הרשימה הקודמת נשמרת והודעה מה לתקן', async () => {
    await p.click('[data-spx-up]'); await p.setInputFiles('#spx-f', await xlsx('special-12000.xlsx', SPECIAL)); await p.selectOption('[data-spcol="4"]', 'ign'); await p.click('#spx-save');
    await p.waitForSelector('#spx-f', { state: 'detached' }); let S = await api('GET', '/api/specials?date=' + TODAY); assert.strictEqual(S.count, 4); assert.strictEqual(S.total, 12000);
    await p.waitForSelector('#spx'); await p.click('[data-spx-up]'); await p.setInputFiles('#spx-f', await xlsx('bad.xlsx', BAD));
    await p.waitForSelector('#spx-st .note.err'); assert.match(await p.innerText('#spx-st'), /לא מצאתי בקובץ שורת כותרות עם עמודת שם[\s\S]*הרשימה הקודמת נשארה/);
    await p.click('#sheet [data-close]'); S = await api('GET', '/api/specials?date=' + TODAY); assert.strictEqual(S.count, 4); assert.strictEqual(S.file, 'special-12000.xlsx');
  });

  await step('החלפת הקובץ המיוחד בלבד: שורות האיסוף, השיוך לגובים וסימוני ״נאסף״ נשמרים', async () => {
    const w0 = await api('GET', '/api/accounts/' + WID); const data = { ...w0 }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
    data.entries = data.entries.map((e, i) => i === 0 ? { ...e, s: 'נאסף' } : e); await api('PUT', '/api/accounts/' + WID, { data, baseVersion: w0._version, opId: 'mark1' });
    const before = await api('GET', '/api/accounts/' + WID), sp0 = await api('GET', '/api/accounts/' + SID);
    await p.goto(URL + '/#/acc/' + SID + '?edit=1'); await p.waitForSelector('[data-spu-sinfo] b');
    await p.click('[data-spu-special]'); await p.setInputFiles('#spx-f', await xlsx('special-new.xlsx', SPECIAL2)); await p.click('#spx-save');
    await p.waitForFunction(() => /special-new\.xlsx/.test(document.querySelector('[data-spu-sinfo]')?.textContent || ''));
    const after = await api('GET', '/api/accounts/' + WID), sp1 = await api('GET', '/api/accounts/' + SID);
    const reg = (w) => w.entries.filter(e => !e.sp).map(e => [e.n, e.a, e.c, e.s]); assert.deepStrictEqual(reg(after), reg(before)); // השורות הרגילות לא השתנו; הגבייה המיוחדת מתעדכנת מהקובץ החדש (sp-work.js)
    assert.deepStrictEqual(after.entries.filter(e => e.sp).map(e => e.n).sort(), ['זיו חדש', 'חן חדשה'].sort(), 'הגבייה המיוחדת באיסוף = הקובץ החדש');
    assert.strictEqual(after.entries[0].s, 'נאסף'); assert.strictEqual(sp1._version, sp0._version, 'הפיצול לא נשמר מחדש');
    const S = await api('GET', '/api/specials?date=' + TODAY); assert.strictEqual(S.count, 2); assert.strictEqual(S.total, 7000);
    const D = await api('GET', '/api/between/summary?date=' + TODAY); assert.strictEqual(D.T.due, 5000); assert.strictEqual(D.T.got, 2000);
  });

  await step('טלפון: המקטע אחרי רשימת הגובים, כרטיס לקוח קריא (בלי כותרות טבלה); הכרטיסים במסך הפיצול אחד מתחת לשני', async () => {
    const m = await login({ ...devices['iPhone 13'] }); const q = m.p;
    await q.goto(URL + '/#/daily-coll'); await q.waitForSelector('#spx[open]');
    assert.strictEqual(await q.evaluate(() => getComputedStyle(document.querySelector('#spx thead')).display), 'none');
    assert.strictEqual(await q.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'בלי גלילה לרוחב');
    assert.match(await q.locator('#spx tbody tr').first().innerText(), /זיו חדש[\s\S]*050-0000601[\s\S]*6,000/);
    assert.deepStrictEqual(await q.evaluate(() => [...document.querySelectorAll('#spx tbody tr:first-child td[data-l]')].map(td => getComputedStyle(td, '::before').content)), ['"טלפון: "', '"יתרת חוב: "', '"הערה: "']);
    await q.screenshot({ path: path.join(DATA, 'daily-phone.png'), fullPage: true });
    await q.goto(URL + '/#/acc/' + SID + '?edit=1'); await q.waitForSelector('#spu-special');
    const [a, c] = [await q.locator('#spu-daily').boundingBox(), await q.locator('#spu-special').boundingBox()]; assert.ok(c.y > a.y + a.height - 2, 'אחד מתחת לשני');
    await m.ctx.close();
  });

  await step('יום בלי קובץ מיוחד — שורה קומפקטית עם העלאה; הרשאות: בלי חיבור — אין גישה', async () => {
    await p.goto(URL + '/#/daily-coll?date=2026-01-05'); await p.waitForSelector('#spx.spx-empty');
    assert.match(await p.innerText('#spx'), /אין קובץ/); assert.ok(await p.isVisible('#spx [data-spx-up]'));
    const anon = await b.newContext(); const r = await anon.request.get(URL + '/api/specials?date=' + TODAY); assert.strictEqual(r.status(), 401);
    const w = await anon.request.post(URL + '/api/specials', { data: { date: TODAY, rows: [{ n: 'x' }] }, headers: { Origin: URL } }); assert.strictEqual(w.status(), 401); await anon.close();
  });

  // ---- עריכת הגביות המיוחדות באותו דף, מתחת לאיסוף היומי ----
  const SPECIAL3 = [['שם הלקוח', 'נייד', 'יתרת חוב', 'הערות'], ['דליה מנותקת', '0500000501', 3000, 'לא עונה'], ['אבי דמה', '0500000401', 3000, 'חוב ישן בכרטיס'],
    ['דליה מנותקת', '0500000501', 2000, 'חוב שני מהכרטיס'], ['ורד בלי יתרה', '0500000504', '', '']];
  const spRow = (name) => p.evaluate((nm) => [...document.querySelectorAll('[data-l="sprec"][data-k="n"]')].filter(i => i.value === nm).map(i => +i.dataset.r), name);
  // פיצול שני (יום קודם) שעוד לא הועבר לאיסוף — כמו בפיצול האמיתי: 47 רגילות + 194 מיוחדות
  const D2 = new Date(Date.parse(TODAY + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10); let S2;
  await step('הקובץ שכבר נשמר נטען לבד: ״איסוף יומי״ (3) ומיד אחריו ״גביות מיוחדות בכרטיס״ (4) עם כל השדות — בלי להעלות שוב', async () => {
    await p.goto(URL + '/#/accounts'); await p.click('#newacc'); await p.fill('#nd', D2); await p.click('[data-nk=split]'); await p.waitForSelector('#sp-ups');
    S2 = p.url().split('/acc/')[1].split('?')[0];
    await p.click('[data-spu-daily]'); await p.setInputFiles('#imp-file', await xlsx('daily-5000.xlsx', DAILY)); await p.waitForSelector('#sp-imp-ok'); await p.click('#sp-imp-ok');
    await p.click('#ed-save'); await p.waitForURL(/#\/acc\/[^?]+$/);
    await p.goto(URL + '/#/acc/' + S2 + '?edit=1'); await p.waitForSelector('[data-spu-special]');
    await p.click('[data-spu-special]'); await p.setInputFiles('#spx-f', await xlsx('special-dup.xlsx', SPECIAL3)); await p.click('#spx-save'); await p.waitForSelector('#ed-sprec [data-k="n"]');
    await p.reload(); await p.waitForSelector('#ed-sprec');
    assert.match(await p.innerText('#ed-h-records'), /איסוף יומי \(3\) · סה״כ 5,000/); assert.match(await p.innerText('#ed-h-sprec'), /גביות מיוחדות בכרטיס \(4\) · יתרות ידועות 8,000/);
    const ord = await p.evaluate(() => { const r = document.querySelector('table[data-tl="records"]').closest('.card'); return r.nextElementSibling && r.nextElementSibling.id; }); assert.strictEqual(ord, 'ed-sprec');
    assert.deepStrictEqual(await p.$$eval('#ed-sprec thead th', t => t.map(x => x.textContent)), ['#', 'שם', 'טלפון', 'יתרה', 'גובה', 'שעה', 'קושי', 'הערה', '']);
    assert.strictEqual(await p.$$eval('[data-l="sprec"][data-k="n"]', x => x.length), 4); assert.strictEqual(await p.$$eval('[data-l="records"][data-k="n"]', x => x.length), 3);
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await spRow('ורד בלי יתרה'))[0]}"][data-k="a"]`), '', 'יתרה חסרה נשארת ריקה');
  });
  await step('״איחוד שורות״ בקבוצה המיוחדת: דליה — 2 חובות בשורה אחת (4→3), הסכום לא משתנה; האיסוף היומי לא נגע; ״הפרד לשורות״ מחזיר', async () => {
    await p.click('[data-lm="sprec|rows"]'); await p.waitForSelector('#ed-sprec tr.mghead');
    assert.match(await p.innerText('#ed-sprec tr.mghead'), /דליה מנותקת[\s\S]*2 חובות[\s\S]*5,000/); assert.match(await p.innerText('#ed-h-sprec'), /\(3\) · יתרות ידועות 8,000/);
    assert.match(await p.innerText('#ed-h-records'), /\(3\) · סה״כ 5,000/); assert.strictEqual(await p.$$eval('#ed-sprec', x => x.length), 1);
    await p.click('#ed-sprec [data-mgsep]'); await p.waitForFunction(() => !document.querySelector('#ed-sprec tr.mghead')); assert.match(await p.innerText('#ed-h-sprec'), /\(4\)/);
  });
  await step('הערה בשורה + ״איחוד חובות כפולים״ בקבוצה המיוחדת בלבד; ״אבי דמה״ נשאר בשתי הקבוצות; שמירה', async () => {
    const v = (await spRow('ורד בלי יתרה'))[0]; await p.fill(`[data-l="sprec"][data-r="${v}"][data-k="note"]`, 'התקשרתי — מבקשת הסדר');
    await p.locator(`[data-l="sprec"][data-r="${v}"][data-k="note"]`).dispatchEvent('change');
    await p.click('[data-lm="sprec|debts"]'); await p.waitForFunction(() => /\(3\)/.test(document.getElementById('ed-h-sprec').textContent));
    assert.match(await p.innerText('#ed-h-sprec'), /\(3\) · יתרות ידועות 8,000/); const d = await spRow('דליה מנותקת'); assert.strictEqual(d.length, 1);
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${d[0]}"][data-k="a"]`), '5000'); assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${d[0]}"][data-k="note"]`), 'לא עונה · חוב שני מהכרטיס');
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await spRow('ורד בלי יתרה'))[0]}"][data-k="note"]`), 'התקשרתי — מבקשת הסדר');
    assert.strictEqual((await spRow('אבי דמה')).length, 1); assert.ok(await p.$$eval('[data-l="records"][data-k="n"]', x => x.some(i => i.value === 'אבי דמה')), 'אבי דמה נשאר באיסוף היומי');
    await p.screenshot({ path: path.join(DATA, 'split-edit.png'), fullPage: true });
    await p.click('#ed-save'); await p.waitForURL(/#\/acc\/[^?]+$/);
  });
  await step('אחרי רענון: ההערה ותוצאת האיחוד בדף הפיצול ובאיסוף היומי של המנהל; האיסוף הרגיל נשמר כפי שהיה', async () => {
    const a = await api('GET', '/api/accounts/' + S2); assert.strictEqual(a.records.length, 3); assert.strictEqual(a.records.reduce((s, r) => s + r.a, 0), 5000); assert.strictEqual(a.sprec, undefined);
    await p.goto(URL + '/#/acc/' + S2 + '?edit=1'); await p.reload(); await p.waitForSelector('#ed-sprec');
    assert.match(await p.innerText('#ed-h-sprec'), /\(3\) · יתרות ידועות 8,000/); assert.match(await p.innerText('#ed-h-records'), /\(3\) · סה״כ 5,000/);
    assert.strictEqual(await p.inputValue(`[data-l="sprec"][data-r="${(await spRow('ורד בלי יתרה'))[0]}"][data-k="note"]`), 'התקשרתי — מבקשת הסדר');
    // העברה לאיסוף היומי של D2 (המנגנון הקיים) ואז מסך המנהל
    await api('POST', '/api/split-tools/xfer', { splitId: S2, baseVersion: a._version, date: D2, workId: null, names: ['טל', 'רובי'], opId: 'xf2',
      entries: a.records.map((r, i) => ({ sid: r._k, id: r._k, man: false, n: r.n, a: r.a, t: '1' + i + ':00', s: '', p: r.ph || '', c: r.c, h: '' })) });
    await p.goto(URL + '/#/daily-coll?date=' + D2); await p.reload(); await p.waitForSelector('#spx[open]');
    assert.strictEqual(numOf(await p.innerText('[data-spx-count]')), 3); assert.strictEqual(numOf(await p.innerText('[data-spx-total]')), 8000);
    const T = await p.innerText('#spx'); for (const t of ['התקשרתי — מבקשת הסדר', 'לא עונה · חוב שני מהכרטיס', '5,000', 'אבי דמה']) assert.ok(T.includes(t), t);
    assert.strictEqual(numOf(await p.locator('.dc-sum .k').first().locator('.v').innerText()), 5000);
    const D = await api('GET', '/api/between/summary?date=' + D2); assert.strictEqual(D.T.due, 5000);
    const D1 = await api('GET', '/api/between/summary?date=' + TODAY); assert.strictEqual(D1.T.due, 5000); assert.strictEqual(D1.T.got, 2000);
    const w = await api('GET', '/api/accounts/' + WID); assert.strictEqual(w.entries[0].s, 'נאסף');
    await p.screenshot({ path: path.join(DATA, 'daily-after-edit.png'), fullPage: true });
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו · צילומים: ${DATA}`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

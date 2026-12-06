// בדיקת קבלה: ״קרן הקו״ בקו המשותף עם צחי — השקעה מקורית 200,000 ₪; הפרשה = ריבית × אחוז; גידול נטו = הפרשה − משלוחים;
// סגירה = פתיחה + גידול נטו; החזרי קרן לפירוט בלבד. נובמבר: 27,113.38 · 60% → 16,268.03 · משלוחים 4,000 → 12,268.03 → 212,268.03 / 223,639.03.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8619, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pml-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  await ctx.addInitScript(() => { window.__stage = []; new MutationObserver(() => { const st = document.getElementById('pdf-stage'); if (st && st.innerHTML.length > 50) window.__stage.push(st.innerHTML); }).observe(document, { childList: true, subtree: true });
    navigator.canShare = () => true; navigator.share = async () => {}; });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw Object.assign(new Error(u + ': ' + JSON.stringify(j)), { status: r.status(), j }); return j; };
  const strip = (a) => { const d = { ...a }; ['prev', '_line', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  const put = async (id, ch, op) => { const a = await api('GET', '/api/accounts/' + id); await api('PUT', '/api/accounts/' + id, { data: { ...strip(a), ...ch }, baseVersion: a._version, opId: op }); return api('GET', '/api/accounts/' + id); };
  const txt = (s) => p.innerText(s).then(t => t.replace(/[\u200e\u200f]/g, '').replace(/\u2212/g, '-').replace(/\s+/g, ' '));
  // הקו הפרטי ושותף אחר — לא מושפעים
  const { id: MOR } = await api('POST', '/api/accounts', { kind: 'morning', date: '2026-12-02', opId: 'm1' });
  await put(MOR, { rows: [{ n: 'פרטי', i: 1000, p: 500 }], rp: 30, keren: 5000 }, 'm1f');
  const M0 = JSON.stringify(await api('GET', '/api/accounts/' + MOR).then(a => [a.rp, a.finalKeren]));
  const { id: OTH } = await api('POST', '/api/partners', { name: 'אבי', rp: 25, opId: 'po' });
  const { id: OM } = await api('POST', '/api/pmonths', { pid: OTH, month: '2026-11', rows: [{ n: 'x', i: 1000, p: 300 }], opId: 'om' });
  const O0 = (await api('GET', '/api/accounts/' + OM)).finalKeren;

  const { id: PID } = await api('POST', '/api/partners', { name: 'צחי', opId: 'pz' });
  const ROWS = [{ n: 'לקוח א', i: 20000, p: 5000 }, { n: 'לקוח ב', i: 7113.38, p: 1000 }];
  const NOV = (await api('POST', '/api/pmonths', { pid: PID, month: '2026-11', rows: ROWS, file: 'nov.xlsx', rp: 40, opId: 'nov' })).id;
  await put(NOV, { courier: 4000, keren: 211371, loans: [{ n: 'הלוואה', a: 1500 }] }, 'nk');

  await step('צחי מוגדר עם השקעה מקורית 200,000 ₪; שותף אחר — בלי', async () => {
    const P = await api('GET', '/api/partners'); assert.strictEqual(P.find(x => x.id === PID).inv.amount, 200000); assert.strictEqual(P.find(x => x.id === OTH).inv.amount, 0, 'שותף בלי השקעה — מסומן כחסר');
  });

  await step('נובמבר: 60% → הופרש 16,268.03, יתרה 10,845.35, משלוחים 4,000, גידול נטו 12,268.03; בלי אישור — פתיחה 200,000 → 212,268.03', async () => {
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a._line.open, 200000); assert.ok(a._line.needOpen); assert.strictEqual(a._line.needOpen.legacy, 211371);
    assert.strictEqual(a.finalKeren, 212268.03);
    await p.goto(URL + '/#/acc/' + NOV); await p.waitForSelector('.pl-break');
    assert.match(await txt('.pm-close'), /קרן הקו בסוף החודש: 212,268\.03/);
    const T = await txt('.pl-break');
    const order = ['השקעה מקורית 200,000', 'גידול מצטבר עד תחילת החודש 0', 'קרן הפתיחה של החודש 200,000', 'ריבית שנגבתה החודש 27,113.38', 'חלק הריבית שהופרש לקו (60%) 16,268.03', 'יתרת הריבית למשכורות (40%) 10,845.35', 'הוצאות הקו — עובד ומשלוחים, נוכו מחלק הקו בלבד -4,000', 'גידול נטו החודש 12,268.03', 'קרן הקו בסוף החודש 212,268.03', 'גידול מצטבר מאז ההשקעה המקורית 12,268.03'];
    let pos = 0; for (const o of order) { const i = T.indexOf(o, pos); assert.ok(i >= 0, 'חסר/לא בסדר: ' + o + '\n' + T); pos = i; }
    assert.match(await txt('.pl-princ'), /החזרי קרן שנגבו מלקוחות: 6,000/);
    assert.match(await txt('#pl-open'), /212,268\.03/); assert.match(await txt('#pl-open'), /223,639\.03/);
  });

  await step('הסרגל מעדכן מיד (בלי שמירה): 50% → 13,556.69 לקו → סגירה 209,556.69; חזרה ל־60%', async () => {
    await p.fill('[data-pmbar] [data-in="l"]', '50');
    assert.match(await txt('[data-m="line"]'), /13,556\.69/); assert.match(await txt('[data-m="growth"]'), /9,556\.69/); assert.match(await txt('.pl-break [data-m="close"]'), /209,556\.69/);
    assert.match(await txt('[data-amt-f]'), /209,556\.69/);
    await p.fill('[data-pmbar] [data-in="l"]', '60'); assert.match(await txt('.pl-break [data-m="close"]'), /212,268\.03/);
    assert.strictEqual((await api('GET', '/api/accounts/' + NOV)).rp, 40);
  });

  await step('אישור קרן פתיחה 211,371 → סגירה 223,639.03 (נשמר בחשבון ובהיסטוריה)', async () => {
    await p.click('[data-plopen="211371"]'); await p.waitForFunction(() => !document.getElementById('pl-open') && /223,639\.03/.test(document.querySelector('.pm-close')?.textContent || ''), null, { timeout: 10000 });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.finalKeren, 223639.03); assert.strictEqual(a._line.open, 211371); assert.ok(!a._line.needOpen);
    assert.match(await txt('.pl-break'), /גידול מצטבר עד תחילת החודש 11,371/); assert.match(await txt('.pl-break'), /גידול מצטבר מאז ההשקעה המקורית 23,639\.03/);
  });

  let DEC;
  await step('דצמבר נפתח מקרן הסגירה של נובמבר; עריכת נובמבר מעדכנת את דצמבר לפי הסדר (כל חודש באחוז שלו)', async () => {
    DEC = (await api('POST', '/api/pmonths', { pid: PID, month: '2026-12', rows: [{ n: 'ד', i: 1000, p: 200 }], rp: 25, opId: 'dec' })).id;
    let d = await api('GET', '/api/accounts/' + DEC); assert.strictEqual(d._line.open, 223639.03); assert.strictEqual(d.finalKeren, 224389.03);
    // נובמבר ל־50% בעריכה
    await p.goto(URL + '/#/acc/' + NOV + '?edit=1'); await p.waitForSelector('#ed-final');
    assert.match(await txt('#ed-final'), /223,639\.03/); assert.strictEqual(await p.locator('#ed-keren').count(), 0);
    await p.fill('[data-pmbar] [data-in="l"]', '50'); assert.match(await txt('#ed-final'), /220,927\.69/);
    await p.click('#ed-savestay'); await p.waitForFunction(() => /נשמר בשעה/.test(document.querySelector('[data-savest]')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual((await api('GET', '/api/accounts/' + NOV)).finalKeren, 220927.69);
    d = await api('GET', '/api/accounts/' + DEC); assert.strictEqual(d._line.open, 220927.69); assert.strictEqual(d.finalKeren, 221677.69); assert.strictEqual(d.rp, 25);
  });

  await step('שמירה חוזרת / העלאה חוזרת של אותו קובץ — ההפרשה נספרת פעם אחת', async () => {
    let a = await put(NOV, {}, 'again1'); a = await put(NOV, {}, 'again2'); assert.strictEqual(a.finalKeren, 220927.69);
    let e; try { await api('POST', '/api/pmonths', { pid: PID, month: '2026-11', rows: ROWS, file: 'nov.xlsx', opId: 'nov2' }); } catch (x) { e = x; } assert.strictEqual(e && e.status, 409);
    const cur = await api('GET', '/api/accounts/' + NOV);
    await api('POST', '/api/pmonths', { pid: PID, month: '2026-11', rows: ROWS, file: 'nov.xlsx', replace: NOV, baseVersion: cur._version, opId: 'nov3' });
    a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.finalKeren, 220927.69);
    assert.strictEqual((await api('GET', '/api/accounts/' + DEC)).finalKeren, 221677.69);
  });

  await step('לשונית השותף: ״קרן הקו בסוף החודש״ בכרטיס, וסיכום הקו', async () => {
    await p.goto(URL + '/#/accounts'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('#pm-hist [data-pmacc="2026-11"]');
    if (!/צחי/.test(await p.inputValue('#pm-p').then(v => p.locator(`#pm-p option[value="${v}"]`).innerText()))) { await p.selectOption('#pm-p', PID); await p.waitForSelector('#pm-hist [data-pmacc="2026-12"]'); }
    assert.match(await txt('[data-pmacc="2026-11"]'), /220,927\.69 ₪ ?קרן הקו בסוף החודש/);
    assert.match(await txt('[data-pmacc="2026-12"]'), /221,677\.69/);
    assert.match(await txt('#pm-sum'), /השקעה מקורית 200,000/); assert.match(await txt('#pm-sum'), /קרן הקו בסוף החודש האחרון 221,677\.69/); assert.match(await txt('#pm-sum'), /גידול מצטבר 21,677\.69/);
  });

  await step('PDF: אותו פירוט ובאותו סדר, החזרי קרן לפירוט בלבד', async () => {
    await p.click('[data-pmacc="2026-11"] [data-pmpdf]'); await p.waitForFunction(() => window.__stage.length > 0, null, { timeout: 30000 });
    const t = await p.evaluate(() => { const el = document.createElement('div'); el.innerHTML = window.__stage[window.__stage.length - 1].replace(/<\/(td|th|div|span|b|h2|h3)>/g, ' </$1>'); return el.textContent.replace(/[\u200e\u200f]/g, '').replace(/\u2212/g, '-').replace(/\s+/g, ' '); });
    const seq = ['השקעה מקורית 200,000', 'גידול מצטבר עד תחילת החודש 11,371', 'קרן הפתיחה של החודש 211,371', 'ריבית שנגבתה החודש 27,113.38', 'חלק הריבית שהופרש לקו (50%) 13,556.69', 'יתרת הריבית למשכורות (50%) 13,556.69', 'הוצאות הקו — עובד ומשלוחים, נוכו מחלק הקו בלבד -4,000', 'גידול נטו החודש 9,556.69', 'קרן הקו בסוף החודש 220,927.69', 'גידול מצטבר מאז ההשקעה המקורית 20,927.69'];
    let pos = 0; for (const s of seq) { const i = t.indexOf(s, pos); assert.ok(i >= 0, 'PDF חסר/לא בסדר: ' + s + '\n' + t.slice(0, 1500)); pos = i; }
    assert.match(t, /החזרי קרן שנגבו מלקוחות: 6,000/); assert.match(t, /לפירוט בלבד/);
  });

  const stageText = async (n0) => { await p.waitForFunction((n) => window.__stage.length > n, n0, { timeout: 30000 });
    return p.evaluate(() => { const el = document.createElement('div'); el.innerHTML = window.__stage[window.__stage.length - 1].replace(/<\/(td|th|div|span|b|h2|h3)>/g, ' </$1>'); return el.textContent.replace(/[‎‏]/g, '').replace(/−/g, '-').replace(/\s+/g, ' '); }); };
  await step('משכורות רובי וצחי מתוך יתרת הריבית: טרם הוגדר → הזנה 50/50 → 5,422.68 + 5,422.67 = 10,845.35; הסרגל מעדכן', async () => {
    await p.goto(URL + '/#/acc/' + NOV); await p.reload(); await p.waitForSelector('.pl-break');
    // בלי יחס שמור — חצי־חצי מיד: שני כרטיסים בראש החשבון, לפני ״קרן הקו״
    assert.strictEqual(await p.inputValue('[data-ss="r"]'), '50'); assert.strictEqual(await p.locator('[data-ssunk]').count(), 0);
    const cards = () => p.evaluate(() => { const c = document.querySelector('[data-paycards]'), h = [...document.querySelectorAll('.rep h3')].find(x => /קרן הקו/.test(x.textContent));
      return { t: c.innerText.replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' '), before: !!(c.compareDocumentPosition(h) & 4), note: document.querySelector('.pl-paynote').innerText.replace(/\s+/g, ' ') }; });
    let C = await cards(); assert.ok(C.before, 'הכרטיסים לפני קרן הקו'); assert.match(C.t, /משכורת רובי 6,778\.35 ₪ משכורת צחי 6,778\.34 ₪/); // 13,556.69 — האגורה העודפת לרובי
    await p.fill('[data-pmbar] [data-in="l"]', '60'); // 60% לקו, 40% למשכורות
    C = await cards(); assert.match(C.t, /משכורת רובי 5,422\.68 ₪ משכורת צחי 5,422\.67 ₪/); assert.match(C.note, /סה״כ משכורות לשניהם — 10,845\.35 ₪, שהם 40% מהריבית שנגבתה החודש/);
    await p.fill('[data-ss="r"]', '60'); C = await cards(); assert.match(C.t, /משכורת רובי 6,507\.21 ₪ משכורת צחי 4,338\.14 ₪/); // יחס 60/40 — מתעדכן מיד
    await p.fill('[data-ss="r"]', '50'); assert.strictEqual(await p.inputValue('[data-ss="p"]'), '50');
    assert.match(await txt('[data-m="robi"]'), /10,845\.35/); assert.match(await txt('[data-m="robiPay"]'), /5,422\.68/); assert.match(await txt('[data-m="partnerPay"]'), /5,422\.67/);
    const T = await txt('.pl-break'); const i0 = T.indexOf('יתרת הריבית למשכורות'), i1 = T.indexOf('משכורת רובי (50% מהיתרה) 5,422.68'), i2 = T.indexOf('משכורת צחי (50% מהיתרה) 5,422.67');
    assert.ok(i0 >= 0 && i1 > i0 && i2 > i1, T);
    await p.click('#hsave'); await p.waitForFunction(() => /נשמר בשעה/.test(document.querySelector('[data-savest]')?.textContent || ''), null, { timeout: 10000 });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rp, 40); assert.strictEqual(a.ss, 50); assert.strictEqual(a.finalKeren, 223639.03);
    assert.strictEqual((await api('GET', '/api/partners')).find(x => x.id === PID).ss, 50);
    await p.reload(); await p.waitForSelector('.pl-break'); assert.match(await txt('[data-m="partnerPay"]'), /5,422\.67/); assert.strictEqual(await p.inputValue('[data-ss="r"]'), '50');
    C = await cards(); assert.match(C.t, /משכורת רובי 5,422\.68 ₪ משכורת צחי 5,422\.67 ₪/);
    const n0 = await p.evaluate(() => window.__stage.length); await p.click('[data-pmpdf-here]'); const S = await stageText(n0);
    const top = S.indexOf('משכורת רובי 5,422.68 ₪ משכורת צחי 5,422.67 ₪'); assert.ok(top > 0 && top < S.indexOf('קרן הקו פריט'), 'ב־PDF הכרטיסים למעלה\n' + S.slice(0, 800));
    assert.match(S, /סה״כ משכורות לשניהם — 10,845\.35 ₪ ?, שהם 40% מהריבית שנגבתה החודש/);
    await p.reload();
  });

  await step('הוצאות העובד (משלוחים) +100 ₪: גידול נטו וקרן הסגירה יורדים ב־100 בדיוק; הריבית, היתרה והמשכורות זהות — במסך וב־PDF', async () => {
    const d0 = (await api('GET', '/api/accounts/' + DEC)).finalKeren;
    const a = await put(NOV, { courier: 4100 }, 'w100');
    assert.strictEqual(a.finalKeren, 223539.03); assert.strictEqual((await api('GET', '/api/accounts/' + DEC)).finalKeren, Math.round((d0 - 100) * 100) / 100);
    await p.goto(URL + '/#/acc/' + NOV); await p.waitForSelector('.pl-break'); const T = await txt('.pl-break');
    const want = ['ריבית שנגבתה החודש 27,113.38', 'יתרת הריבית למשכורות (40%) 10,845.35', 'משכורת רובי (50% מהיתרה) 5,422.68', 'משכורת צחי (50% מהיתרה) 5,422.67', 'הוצאות הקו — עובד ומשלוחים, נוכו מחלק הקו בלבד -4,100', 'גידול נטו החודש 12,168.03', 'קרן הקו בסוף החודש 223,539.03'];
    for (const x of want) assert.ok(T.includes(x), x + '\n' + T);
    assert.ok(!T.includes('שכר העובד'), 'אין ניכוי שכר נפרד'); assert.match(await txt('.pl-ded'), /הוצאות העובד והמשלוחים/);
    assert.match(await txt('.pm-close'), /223,539\.03/);
    const n0 = await p.evaluate(() => window.__stage.length); await p.click('[data-pmpdf-here]'); const S = await stageText(n0);
    for (const x of want) assert.ok(S.includes(x), 'PDF: ' + x + '\n' + S.slice(0, 1500));
    assert.ok(S.indexOf('יתרת הריבית למשכורות') < S.indexOf('↳ משכורת רובי') && S.indexOf('↳ משכורת צחי') < S.indexOf('הוצאות הקו —'));
    await p.reload();
    await p.goto(URL + '/#/acc/' + NOV + '?edit=1'); await p.waitForSelector('#ed-courier'); assert.strictEqual(await p.locator('#ed-worker').count(), 1, 'שדה הוצאות העובד תמיד מוצג');
    assert.match(await txt('label:has(#ed-courier)'), /משלוחים/);
    await put(NOV, { courier: 4000 }, 'w0'); assert.strictEqual((await api('GET', '/api/accounts/' + NOV)).finalKeren, 223639.03);
  });

  await step('שותף אחר והקו הפרטי — ללא שינוי', async () => {
    const o = await api('GET', '/api/accounts/' + OM); assert.ok(O0 !== undefined); assert.strictEqual(o.finalKeren, 750, 'אותה תבנית: 25% מ־1,000 לקו, בלי החזרי הקרן'); assert.ok(o._line.need.some(t => /השקעה מקורית/.test(t)));
    assert.strictEqual(JSON.stringify(await api('GET', '/api/accounts/' + MOR).then(a => [a.rp, a.finalKeren])), M0);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

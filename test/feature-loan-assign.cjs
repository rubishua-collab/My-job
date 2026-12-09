// בדיקת קבלה: העברת בקשות הלוואה לחשבונות ולעובדים/גובים (אייפון) — 15 התרחישים שנדרשו. נתונים בדויים בלבד, בלי שליחת הודעות.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8571, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-la-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 900)); } };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await wait(200);
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const raw = async (c, m, u, body) => { const r = await c.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); let j = null; try { j = await r.json(); } catch { /* */ } return { st: r.status(), j }; };
  const api = async (m, u, body) => { const r = await raw(ctx, m, u, body); if (r.st >= 300) throw new Error(u + ': ' + r.st + ' ' + JSON.stringify(r.j)); return r.j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const addD = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const YEST = addD(DATE, -1), dm = (d) => d.split('-').reverse().join('.');
  const strip = (a) => { const d = { ...a }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  const put = async (id, patch) => { const a = await api('GET', '/api/accounts/' + id); await api('PUT', '/api/accounts/' + id, { data: { ...strip(a), ...patch }, baseVersion: a._version, opId: 'put' + id + Math.random() }); };
  // חשבונות בדויים: איסוף יום של אתמול ושל היום, פיצול של היום. ״רמי בדוי״ גבה היום 35,000 והוציא 500 (דלק)
  const { id: W0 } = await api('POST', '/api/accounts', { kind: 'work', date: YEST, opId: 'w0' });
  await put(W0, { entries: [{ _k: 'y1', n: 'לקוח אתמול', a: 300, c: 'רמי בדוי', t: '09:00' }] });
  const { id: W1 } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w1' });
  await put(W1, { entries: [{ _k: 'e1', n: 'לקוח בדוי א', a: 35000, c: 'רמי בדוי', t: '10:00', s: 'נאסף' }, { _k: 'e2', n: 'לקוח בדוי ב', a: 800, c: 'טל בדוי', t: '11:00' }], expenses: [{ _k: 'x1', n: 'דלק', a: 500, c: 'רמי בדוי', t: '12:00' }] });
  const { id: S1 } = await api('POST', '/api/accounts', { kind: 'split', date: DATE, opId: 's1' });
  await put(S1, { records: [{ _k: 'r1', n: 'לקוח פיצול', a: 1000, c: 'טל בדוי', t: '10:00', cnt: 1 }] });
  const REQ = (name, amount, extra = {}) => ({ name, amount, date: YEST, phone: '', note: '', created: new Date().toISOString(), updated: new Date().toISOString(), ...extra });
  await api('POST', '/api/docs/loan_requests', { id: 'Qa', data: REQ('אבי בדוי', 20000), opId: 'qa' });
  await api('POST', '/api/docs/loan_requests', { id: 'Qb', data: REQ('בני בדוי', 5000), opId: 'qb' });
  await api('POST', '/api/docs/loan_requests', { id: 'Qc', data: REQ('גדי בדוי', 3000), opId: 'qc' });
  await api('POST', '/api/docs/loan_requests', { id: 'Qd', data: REQ('דני בדוי', 10000), opId: 'qd' });
  await api('POST', '/api/docs/loan_requests', { id: 'Qe', data: REQ('הדר בדוי', 2000), opId: 'qe' });
  // בקשה ישנה (לפני העדכון): העברה בלי kind ומסירה בלי parts
  await api('POST', '/api/docs/loan_requests', { id: 'Qold', data: REQ('ותיק בדוי', 1000, { chk: 2, xfer: { splitId: S1, date: DATE, at: 1, by: 'owner' }, given: { c: 'טל בדוי', at: 2, t: '09:00', by: 'owner', a: 1000, loanA: 1000, offset: 0, xk: null, workId: W1, newLoan: 'LRQold' } }), opId: 'qo' });
  const card = (name) => p.locator('.rq-item', { hasText: name });
  const SH = process.env.SHOTS; const shot = async (n) => { if (SH) await p.screenshot({ path: path.join(SH, n + '.png') }); };
  const clrT = () => p.evaluate(() => { const t = document.getElementById('lra-toast'); if (t) t.remove(); });
  const q = (id) => api('GET', '/api/docs/loan_requests/' + id);
  const loans = async () => (await api('GET', '/api/docs/loans')).map(x => x.id).sort();
  const wExp = async (id = W1) => ((await api('GET', '/api/accounts/' + id)).expenses || []);
  const bw = (c, d = DATE) => api('GET', '/api/between/account?c=' + encodeURIComponent(c) + '&from=' + d + '&to=' + d);
  const snap = async () => JSON.stringify({ w1: (await api('GET', '/api/accounts/' + W1)).entries, x1: await wExp(), w0: (await api('GET', '/api/accounts/' + W0)).entries, s1: (await api('GET', '/api/accounts/' + S1)).records, loans: await loans() });
  const before = await snap(), bw0 = await bw('רמי בדוי');

  await step('1. העברה לחשבון מתאריך קודם: ״העבר ללשונית״ פותח את חלון החשבונות; ״אתמול״ ← לחיצה אחת על איסוף היום של אתמול; לחיצה כפולה לא מעבירה פעמיים', async () => {
    await p.goto(URL + '/#/requests-manage'); await card('אבי בדוי').waitFor();
    const acts = (await card('אבי בדוי').locator('.rq-act button').allInnerTexts()).map(s => s.trim());
    assert.deepStrictEqual(acts, ['העבר ללשונית', 'העבר לעובד/גובה', 'עריכה', 'מחיקה']);
    await card('אבי בדוי').locator('[data-rq-xfer]').click();
    await p.waitForSelector('.sheet .lra-it'); assert.match(await p.innerText('.sheet .hd h2'), /בחירת חשבון להעברת הבקשה/);
    const chips = await p.locator('#lra-k button').allInnerTexts();
    for (const k of ['הכל', 'חשבון בוקר', 'פיצול', 'חשבון גובים', 'איסוף יום', 'חשבון חודשי עם שותף']) assert.ok(chips.includes(k), chips.join('|'));
    await p.click('.sheet [data-d="-1"]'); await p.waitForTimeout(100);
    await shot('1-accounts-yesterday'); const rows = await p.locator('.sheet .lra-it').allInnerTexts(); assert.strictEqual(rows.length, 1, rows.join('\n')); assert.ok(rows[0].includes(dm(YEST)) && rows[0].includes('איסוף יום') && rows[0].includes('1 שורות'), rows[0]);
    const y0 = await p.evaluate(() => window.scrollY); assert.ok(y0 > 100, 'הכרטיס לא בראש הדף');
    await p.locator(`.sheet [data-acc="${W0}"]`).dblclick();
    await p.waitForSelector('#lra-toast'); const t = await p.innerText('#lra-toast');
    assert.ok(t.includes('אבי בדוי') && t.includes('איסוף יום') && t.includes(dm(YEST)) && t.includes('עבור לחשבון') && t.includes('בטל העברה אחרונה'), t);
    const Q = await q('Qa'); assert.strictEqual(Q.xfer.accId, W0); assert.strictEqual(Q.xfer.kind, 'work'); assert.strictEqual(Q.xfer.date, YEST);
    assert.strictEqual(Q.lh.filter(h => h.act === 'xfer').length, 1, 'העברה אחת בלבד');
    assert.strictEqual(await p.locator('.sheet:not([hidden])').count(), 0, 'החלון נסגר');
    { const y1 = await p.evaluate(() => window.scrollY); assert.ok(Math.abs(y1 - y0) < 80, 'המסך לא קפץ למעלה ' + y0 + '→' + y1); }
    const ct = await card('אבי בדוי').innerText(); assert.ok(ct.includes('הועברה לאיסוף יום') && ct.includes(dm(YEST)) && ct.includes('ממתינה למסירה'), ct);
  });
  await step('2. העברה לחשבון של היום (פיצול), ״בטל העברה אחרונה״ מחזיר לאתמול, ואז העברה לאיסוף היום של היום', async () => {
    await card('אבי בדוי').locator('[data-rq-xfer]').click(); await p.waitForSelector('.sheet .lra-it');
    assert.ok((await p.locator(`.sheet [data-acc="${W0}"]`).innerText()).includes('החשבון הנוכחי'));
    await p.click('.sheet [data-d="0"]'); await clrT(); await p.locator(`.sheet [data-acc="${S1}"]`).click();
    await p.waitForSelector('#lra-toast'); assert.strictEqual((await q('Qa')).xfer.accId, S1);
    await p.locator('#lra-toast button', { hasText: 'בטל העברה אחרונה' }).click();
    await p.waitForFunction(() => /חזרה/.test(document.getElementById('toast').innerText));
    const Q = await q('Qa'); assert.strictEqual(Q.xfer.accId, W0); assert.strictEqual(Q.xfer.date, YEST); assert.ok(Q.lh.some(h => h.act === 'undo'));
    await card('אבי בדוי').locator('[data-rq-xfer]').click(); await p.waitForSelector('.sheet .lra-it');
    await p.click('.sheet #lra-k button:has-text("איסוף יום")'); await p.fill('.sheet #lra-q', dm(DATE));
    await clrT(); await p.locator(`.sheet [data-acc="${W1}"]`).click(); await p.waitForSelector('#lra-toast');
    assert.strictEqual((await q('Qa')).xfer.accId, W1);
  });
  await step('3. העברה ישירה לגובה קיים: ״העבר לעובד/גובה״ ← הרשימה האמיתית (שם, טלפון, פעיל, שורות בתאריך) ← לחיצה אחת', async () => {
    await card('אבי בדוי').locator('[data-rq-asg]').click(); await p.waitForSelector('.sheet [data-w="רמי בדוי"]');
    assert.match(await p.innerText('#lrw-dest'), /החשבון שכבר נבחר/);
    const t = await p.innerText('.sheet [data-w="רמי בדוי"]'); assert.ok(t.includes('פעיל') && t.includes('1 שורות'), t);
    await shot('3-workers'); await p.fill('#lrw-q', 'רמי'); assert.strictEqual(await p.locator('.sheet .lra-it').count(), 1);
    await clrT(); await p.locator('.sheet [data-w="רמי בדוי"]').dblclick(); await p.waitForSelector('#lra-toast');
    const Q = await q('Qa'); assert.strictEqual(Q.asg.c, 'רמי בדוי'); assert.strictEqual(Q.xfer.accId, W1, 'החשבון שנבחר נשמר');
    assert.strictEqual(Q.lh.filter(h => h.act === 'asg').length, 1);
    await shot('3-toast-card'); const ct = await card('אבי בדוי').innerText(); assert.ok(ct.includes('הועברה לעובד') && ct.includes('רמי בדוי'), ct);
  });
  await step('4. עובד חדש מהחלון: בדיקת כפילות לפי שם וטלפון; ״שמור והעבר אליו את הבקשה״ — ברשימה הקיימת, בלי הרשאת כניסה', async () => {
    await api('POST', '/api/collectors/phone', { name: 'טל בדוי', phone: '052-0000001', opId: 'ph1' });
    assert.strictEqual((await raw(ctx, 'POST', '/api/collectors/worker', { name: 'רמי בדוי', opId: 'd1' })).st, 409);
    const dp = await raw(ctx, 'POST', '/api/collectors/worker', { name: 'מישהו בדוי', phone: '0520000001', opId: 'd2' }); assert.strictEqual(dp.st, 409); assert.strictEqual(dp.j.dup.name, 'טל בדוי');
    await card('גדי בדוי').locator('[data-rq-asg]').click(); await p.waitForSelector('.sheet [data-w]');
    await p.click('#lrw-addb'); await p.fill('#lrf-name', 'נועם בדוי'); await p.fill('#lrf-phone', '052-0000002'); await p.selectOption('#lrf-role', 'both'); await p.fill('#lrf-nick', 'נועם');
    await shot('4-new-worker'); await clrT(); await p.click('#lrf-go'); await p.waitForSelector('#lra-toast');
    const Q = await q('Qc'); assert.strictEqual(Q.asg.c, 'נועם בדוי'); assert.strictEqual(Q.xfer.kind, 'work'); assert.strictEqual(Q.xfer.accId, W1);
    const all = await api('GET', '/api/collectors/all'); assert.ok(all.some(x => x.name === 'נועם בדוי' && x.active));
    const s = await api('GET', '/api/docs/settings/coll'); const k = Object.keys(s.info || {}).find(x => s.info[x].nick === 'נועם'); assert.ok(k && s.info[k].role === 'both');
    const users = await api('GET', '/api/users'); assert.ok(!users.some(u => u.collector_name === 'נועם בדוי'), 'לא נוצרה הרשאת כניסה');
  });
  await step('5. החלפת עובד אחרי העברה: אותה בקשה, השיוך עובר, ההיסטוריה נשמרת', async () => {
    await api('POST', '/api/loan-req/assign', { id: 'Qb', c: 'רמי בדוי', date: DATE, opId: 'b1' });
    await api('POST', '/api/loan-req/assign', { id: 'Qb', c: 'נועם בדוי', opId: 'b2' });
    const Q = await q('Qb'); assert.strictEqual(Q.asg.c, 'נועם בדוי'); assert.deepStrictEqual(Q.lh.map(h => h.act), ['asg', 'reasg']);
    assert.strictEqual(Q.lh[1].from.c, 'רמי בדוי'); assert.strictEqual(Q.lh[1].to.c, 'נועם בדוי');
    assert.strictEqual((await api('GET', '/api/docs/loan_requests')).filter(x => x.name === 'בני בדוי').length, 1, 'אין בקשה כפולה');
    assert.strictEqual((await raw(ctx, 'POST', '/api/loan-req/assign', { id: 'Qb', c: 'לא קיים בכלל', opId: 'b3' })).st, 404);
  });
  await step('6. שינוי לשונית אחרי העברה: השיוך לעובד נשמר; חשבון שנבחר במפורש ולא מתאים — נעצר (לא בוחרים אחר במקומו)', async () => {
    await api('POST', '/api/loan-req/xfer', { id: 'Qb', kind: 'split', date: DATE, accId: S1, opId: 'b4' });
    const Q = await q('Qb'); assert.strictEqual(Q.xfer.kind, 'split'); assert.strictEqual(Q.xfer.accId, S1); assert.strictEqual(Q.asg.c, 'נועם בדוי');
    assert.strictEqual((await raw(ctx, 'POST', '/api/loan-req/xfer', { id: 'Qb', kind: 'split', date: DATE, accId: W1, opId: 'b5' })).st, 409);
    assert.strictEqual((await q('Qb')).xfer.accId, S1);
  });
  await step('15. העברה ושיוך לבדם לא משנים קרן, גבייה, הוצאות או חשבון הגובה', async () => {
    assert.strictEqual(await snap(), before);
    const B = await bw('רמי בדוי'); assert.strictEqual(B.period.after, bw0.period.after); assert.strictEqual(B.period.after, 34500);
  });
  await step('7. אישור מסירה באיסוף היום: העובד המשויך נבחר מראש; הוצאה אחת ״מתן הלוואה״, הלוואה אחת', async () => {
    await p.goto(URL + '/#/acc/' + W1); await p.waitForSelector('#lrq-panel');
    const it = p.locator('#lrq-panel .lrq-item', { hasText: 'אבי בדוי' });
    await p.waitForFunction(() => [...document.querySelectorAll('[data-lrc] option')].some(o => o.selected && o.textContent === 'רמי בדוי'));
    assert.strictEqual(await it.locator('[data-lra-a]').inputValue(), '20000');
    await it.scrollIntoViewIfNeeded(); await shot('7-give'); await it.locator('[data-lrk]').fill('10'); await it.locator('[data-lrok]').dblclick();
    await p.waitForFunction(() => /נמסרו/.test(document.getElementById('toast').innerText));
    const x = (await wExp()).filter(e => e.lr === 'Qa'); assert.strictEqual(x.length, 1); assert.deepStrictEqual([x[0].a, x[0].c, x[0].lk], [20000, 'רמי בדוי', 'מתן הלוואה']);
    const Q = await q('Qa'); assert.strictEqual(Q.given.a, 20000); assert.strictEqual(Q.given.left, 0); assert.strictEqual(Q.given.parts[0].by, 'בעל התוכנה');
    assert.ok((await loans()).includes('LRQa')); assert.strictEqual((await loans()).filter(i => i === 'LRQa').length, 1);
  });
  await step('8. מסירה חלקית: 4,000 מכספי העובד ואז 6,000 מכספי המנהל — הלוואה אחת, הוצאה אחת בלבד, סטטוס ״מסירה חלקית״ ← ״נמסרה ללקוח״', async () => {
    await api('POST', '/api/loan-req/assign', { id: 'Qd', c: 'נועם בדוי', date: DATE, opId: 'd1a' });
    const r1 = await api('POST', '/api/loan-req/give', { id: 'Qd', chk: 10, a: 4000, note: 'חלק ראשון', opId: 'g1' });
    assert.strictEqual(r1.given.left, 6000); assert.strictEqual(r1.part.c, 'נועם בדוי');
    assert.strictEqual((await raw(ctx, 'POST', '/api/loan-req/give', { id: 'Qd', a: 7000, opId: 'g2' })).st, 400, 'יותר מהיתרה');
    await api('POST', '/api/loan-req/give', { id: 'Qd', a: 6000, src: 'mgr', opId: 'g3' });
    const Q = await q('Qd'); assert.strictEqual(Q.given.parts.length, 2); assert.strictEqual(Q.given.left, 0); assert.strictEqual(Q.given.a, 10000);
    const x = (await wExp()).filter(e => e.lr === 'Qd'); assert.strictEqual(x.length, 1); assert.strictEqual(x[0].a, 4000);
    assert.strictEqual((await loans()).filter(i => i === 'LRQd').length, 1);
    const L = await api('GET', '/api/docs/loans/LRQd'); assert.strictEqual(+L.amount, 10000, 'קרן ההלוואה לא השתנתה');
    const N = await bw('נועם בדוי'); assert.strictEqual(N.period.loan, 4000); assert.strictEqual(N.period.loanMgr, 6000); assert.strictEqual(N.period.after, -4000);
  });
  await step('9. ביטול העברה ו״בוטלה״: אין אישור מסירה לבקשה שבוטלה; החזרה ל״ממתינה״', async () => {
    await api('POST', '/api/loan-req/assign', { id: 'Qe', c: 'רמי בדוי', date: DATE, opId: 'e1' });
    await api('POST', '/api/loan-req/unxfer', { id: 'Qe', mode: 'cancel', opId: 'e2' });
    let Q = await q('Qe'); assert.ok(!Q.xfer && !Q.asg); assert.ok(Q.lh.some(h => h.act === 'unxfer'));
    await api('POST', '/api/loan-req/assign', { id: 'Qe', c: 'רמי בדוי', date: DATE, opId: 'e3' });
    await api('POST', '/api/loan-req/status', { id: 'Qe', st: 'cancel', note: 'הלקוח ויתר', opId: 'e4' });
    assert.strictEqual((await raw(ctx, 'POST', '/api/loan-req/give', { id: 'Qe', chk: 2, opId: 'e5' })).st, 409);
    await api('POST', '/api/loan-req/status', { id: 'Qe', st: 'wait', opId: 'e6' }); Q = await q('Qe'); assert.ok(!Q.dst);
    assert.ok(!(await wExp()).some(e => e.lr === 'Qe'));
  });
  await step('10. מניעת כפילות: אותו opId פעמיים / שתי לחיצות במקביל — העברה אחת, מסירה אחת', async () => {
    const r = await Promise.all([1, 2].map(() => raw(ctx, 'POST', '/api/loan-req/assign', { id: 'Qe', c: 'נועם בדוי', opId: 'same1' })));
    assert.ok(r.every(x => x.st === 200)); assert.strictEqual((await q('Qe')).lh.filter(h => h.act === 'reasg').length, 1);
    const g = await Promise.all(['p1', 'p2'].map(o => raw(ctx, 'POST', '/api/loan-req/give', { id: 'Qe', chk: 2, opId: o })));
    assert.ok(g.every(x => x.st === 200), JSON.stringify(g.map(x => x.j)));
    assert.strictEqual((await wExp()).filter(e => e.lr === 'Qe').length, 1);
  });
  await step('11. חישוב העובד: נגבה 35,000 − הלוואה שנמסרה 20,000 − הוצאות 500 = 14,500; מוצג בנפרד ב״החשבון בינינו״', async () => {
    const B = await bw('רמי בדוי'); assert.deepStrictEqual([B.period.got, B.period.loan, B.period.exp - B.period.loan, B.period.after], [35000, 20000, 500, 14500]);
    await p.goto(URL + '/#/between'); await p.waitForTimeout(400);
    const sel = p.locator('select').filter({ has: p.locator('option', { hasText: 'רמי בדוי' }) }).first();
    if (await sel.count()) { await sel.selectOption({ label: 'רמי בדוי' }); await p.waitForSelector('.bw-calc'); const t = await p.innerText('.bw-calc'); assert.ok(t.includes('הלוואות שנמסרו ללקוחות') && t.includes('20,000') && t.includes('הוצאות אחרות') && t.includes('14,500'), t); }
  });
  await step('12. אחרי יציאה וכניסה מחדש — ההעברות, העובדים והסטטוסים נשמרו', async () => {
    const c2 = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const p2 = await c2.newPage();
    await p2.goto(URL + '/#/login'); await p2.fill('input[name=u]', 'owner'); await p2.fill('input[name=p]', 'Owner-pass-1'); await p2.click('form button'); await p2.waitForSelector('.kpis');
    await p2.goto(URL + '/#/requests-manage'); const c = p2.locator('.rq-item', { hasText: 'בני בדוי' }); await c.waitFor();
    const t = await c.innerText(); assert.ok(t.includes('הועברה לפיצול') && t.includes('נועם בדוי') && t.includes('הועברה לעובד'), t);
    const td = await p2.locator('.rq-item', { hasText: 'דני בדוי' }).innerText(); assert.ok(td.includes('נמסרה ללקוח') && td.includes('מכספי המנהל'), td);
    await c.locator('summary').click(); await c.locator('[data-rq-hist]').click(); await p2.waitForSelector('#lrh > div:not(.empty)');
    if (SH) await p2.screenshot({ path: path.join(SH, '12-history.png') }); const h = await p2.innerText('#lrh'); assert.ok(h.includes('החלפת עובד') && h.includes('רמי בדוי') && h.includes('נועם בדוי') && h.includes('בעל התוכנה'), h);
    await c2.close();
  });
  await step('13. סנכרון מנהל–עובד: דף הגבייה של העובד מציג ״הלוואות למסירה״ רק שלו; עובד מחובר לא יכול להעביר', async () => {
    await api('POST', '/api/loan-req/assign', { id: 'Qc', c: 'נועם בדוי', opId: 'c9' });
    const { token } = await api('POST', '/api/clinks', { c: 'נועם בדוי', perm: 1 });
    const pc = await ctx.newPage(); await pc.goto(URL + '/coll.html#' + token); await pc.waitForSelector('#cp-ln');
    await pc.locator('#cp-ln').scrollIntoViewIfNeeded(); if (SH) await pc.screenshot({ path: path.join(SH, '13-collector.png') }); const t = await pc.innerText('#cp-ln'); assert.ok(t.includes('הלוואות למסירה') && t.includes('גדי בדוי') && t.includes('בני בדוי') && !t.includes('אבי בדוי'), t);
    await api('POST', '/api/loan-req/give', { id: 'Qc', chk: 3, opId: 'c10' });
    await pc.waitForFunction(() => !/גדי בדוי/.test((document.getElementById('cp-ln') || {}).innerText || ''), null, { timeout: 8000 });
    await pc.close();
    await api('POST', '/api/users', { username: 'noam', password: 'Noam-pass-12', role: 'collector', name: 'נועם', collector_name: 'נועם בדוי' });
    const cc = await b.newContext({ locale: 'he-IL' }); const cp = await cc.newPage();
    await cp.goto(URL + '/#/login'); await cp.fill('input[name=u]', 'noam'); await cp.fill('input[name=p]', 'Noam-pass-12'); await cp.click('form button'); await cp.waitForTimeout(800);
    assert.strictEqual((await raw(cc, 'POST', '/api/loan-req/assign', { id: 'Qa', c: 'נועם בדוי', opId: 'x' })).st, 403);
    assert.strictEqual((await raw(cc, 'GET', '/api/loan-req/workers')).st, 403);
    assert.strictEqual((await raw(cc, 'GET', '/api/loan-req/hist?id=Qb')).st, 403);
    const mine = await raw(cc, 'GET', '/api/loan-req/mine'); assert.strictEqual(mine.st, 200); assert.deepStrictEqual(mine.j.map(x => x.name), ['בני בדוי']);
    await cc.close();
  });
  await step('14. נתונים ישנים: בקשה מלפני העדכון מוצגת כרגיל (״נמסרה ללקוח״), ותיקון מסירה עובד עליה; תיקון מסירה עם סיבה מעדכן את ההוצאה במקום', async () => {
    await p.goto(URL + '/#/requests-manage'); const t = await card('ותיק בדוי').innerText(); assert.ok(t.includes('הועברה לפיצול') && t.includes('נמסרה ללקוח') && t.includes('טל בדוי'), t);
    assert.strictEqual((await raw(ctx, 'POST', '/api/loan-req/give-fix', { id: 'Qa', i: 0, a: 19000, opId: 'f0' })).st, 400, 'בלי סיבה');
    await api('POST', '/api/loan-req/give-fix', { id: 'Qa', i: 0, a: 19000, reason: 'טעות הקלדה', opId: 'f1' });
    const x = (await wExp()).filter(e => e.lr === 'Qa'); assert.strictEqual(x.length, 1); assert.strictEqual(x[0].a, 19000);
    const Q = await q('Qa'); assert.strictEqual(Q.given.left, 1000); assert.ok(Q.lh.some(h => h.act === 'fix' && h.note === 'טעות הקלדה'));
    assert.strictEqual(+(await api('GET', '/api/docs/loans/LRQa')).amount, 20000, 'ההלוואה לא השתנתה');
    const o = await q('Qold'); assert.strictEqual(o.given.a, 1000);
    const now0 = (await api('GET', '/api/accounts/' + W1)).entries; assert.strictEqual(JSON.stringify(now0), JSON.stringify(JSON.parse(before).w1), 'גביות איסוף היום לא השתנו');
    assert.deepStrictEqual(errs, []);
  });
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

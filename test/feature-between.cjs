// ״ניהול גבייה יומית״ ו״החשבון בינינו״ — בדיקת קבלה על נתונים בדויים בלבד (מסד ריק, שני גובים בדויים, בלי וואטסאפ).
// הדוגמה מהדרישה: גובה קיבל 1,000 ₪, הוצאה מאושרת 100 ₪, דיווח מסירה 600 ₪ → 900 למסירה מתוכם 600 ממתינים; אחרי אישור → 300 אצל שניהם.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8640, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-bw-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const A1 = 'גובה דמה א', B1 = 'גובה דמה ב';

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  global.SRV = srv;
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const pub = async (ctx, m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  try {
    await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-bw' })).id;
    { const d = await api('GET', '/api/accounts/' + W); d.entries = [
      { n: 'לקוח דמה 1', p: '050-0000101', a: 600, c: A1, t: '10:00', s: '' },
      { n: 'לקוח דמה 2', p: '050-0000102', a: 400, c: A1, t: '11:00', s: '' },
      { n: 'לקוח דמה 3', p: '050-0000103', a: 500, c: A1, t: '12:00', s: '' },
      { n: 'לקוח דמה 4', p: '050-0000104', a: 700, c: B1, t: '13:00', s: '' },
    ]; const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-bw' }); }
    const tokOf = (u) => { const x = new globalThis.URL(u); return x.searchParams.get('k') || decodeURIComponent(x.hash.slice(1)); };
    const TA = tokOf((await api('POST', '/api/clinks', { c: A1, perm: true })).url), TB = tokOf((await api('POST', '/api/clinks', { c: B1, perm: true })).url);
    const keys = Object.fromEntries((await api('GET', '/api/accounts/' + W)).entries.map(e => [e.n, e._k]));
    const cA = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }), cB = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    const op = (ctx, tok, body) => pub(ctx, 'POST', `/api/public/coll/${encodeURIComponent(tok)}/op`, { opId: 'op' + Math.random(), date: DATE, ...body });
    const accA = async () => (await pub(cA, 'GET', `/api/public/coll/${encodeURIComponent(TA)}/between`)).j;
    const mgrA = async () => api('GET', '/api/between/account?c=' + encodeURIComponent(A1));

    await step('הגובה מסמן ״נאסף״ בדף הגבייה הקיים (1,000 ₪) ומוסיף הוצאה 100 ₪ — ההוצאה ממתינה ולא מנוכה', async () => {
      assert.strictEqual((await op(cA, TA, { op: 'mark', key: keys['לקוח דמה 1'] })).s, 200);
      assert.strictEqual((await op(cA, TA, { op: 'mark', key: keys['לקוח דמה 2'] })).s, 200);
      assert.strictEqual((await op(cA, TA, { op: 'expense', a: 100, n: 'דלק' })).s, 200);
      const A = await accA(); assert.strictEqual(A.now.toHand, 1000); assert.strictEqual(A.now.pendingExp, 100);
    });
    await step('המנהל מאשר את ההוצאה (״בדקתי״) → 900 ₪ למסירה', async () => {
      const S = await api('GET', '/api/between/summary'); const x = S.pending.expenses.find(e => e.c === A1); assert.ok(x, 'ההוצאה ברשימת הממתינים');
      await api('POST', `/api/cev/${x.id}/seen`, {});
      assert.strictEqual((await accA()).now.toHand, 900);
    });
    await step('הגובה מדווח מסירה של 600 ₪ בדף שלו — לחיצה כפולה רושמת פעם אחת; 900 למסירה מתוכם 600 ממתינים', async () => {
      const p = await cA.newPage(); p.on('pageerror', e => errs.push('A: ' + e.message));
      await p.goto(URL + '/coll.html?k=' + encodeURIComponent(TA)); await p.waitForSelector('.cp-row');
      const rowsBefore = await p.locator('.cp-row').count();
      await p.evaluate(() => window.scrollTo(0, 120)); const y0 = await p.evaluate(() => window.scrollY);
      await p.evaluate(() => document.getElementById('cb-open').click()); await p.waitForSelector('#bw-now');
      assert.ok(/900/.test(await p.locator('#bw-now').innerText()));
      await p.fill('#bw-a', '600'); await p.fill('#bw-n', 'מסרתי במשרד');
      await p.locator('#bw-go').dblclick(); await p.waitForFunction(() => /ממתינים לאישור/.test(document.querySelector('#bw-top')?.innerText || ''), null, { timeout: 6000 });
      const top = await p.locator('#bw-top').innerText(); assert.ok(/900/.test(top) && /600/.test(top) && /300/.test(top), top);
      await shot(p, 'bw-1-collector-pending');
      const A = await accA(); assert.strictEqual(A.now.toHand, 900); assert.strictEqual(A.now.pendingHand, 600); assert.strictEqual(A.now.afterPending, 300);
      assert.strictEqual(A.moves.filter(m => m.kind === 'hpend').length, 1, 'דיווח אחד בלבד');
      await p.click('#cb-close'); await sleep(300); assert.strictEqual(await p.locator('.cp-row').count(), rowsBefore, 'דף הגבייה לא השתנה');
      { const y1 = await p.evaluate(() => window.scrollY); assert.ok(y0 > 50 && Math.abs(y1 - y0) < 3, `חזרה לאותו מקום גלילה (${y0} → ${y1})`); }
      await p.close();
    });
    await step('לשונית ״ניהול גבייה יומית״: סיכום, כרטיס לכל גובה, המסירה ממתינה — אישור → 300 אצל שניהם', async () => {
      await o.goto(URL + '/#/daily-coll'); await o.waitForSelector('[data-dc-c]');
      assert.strictEqual(await o.locator('[data-dc-c]').count(), 2);
      const card = await o.locator(`[data-dc-c="${A1}"]`).innerText(); assert.ok(/900/.test(card), card);
      assert.ok(await o.locator('[data-dc-ok]').count() === 1);
      await shot(o, 'bw-2-manager-daily');
      await o.click('[data-dc-ok]'); await o.waitForFunction(() => !document.querySelector('[data-dc-ok]'), null, { timeout: 6000 });
      assert.strictEqual((await mgrA()).now.toHand, 300); assert.strictEqual((await accA()).now.toHand, 300);
      const M = await mgrA(), C = await accA(); assert.deepStrictEqual(M.moves, C.moves, 'אותן תנועות'); assert.deepStrictEqual(M.now, C.now, 'אותה יתרה');
    });
    await step('״החשבון בינינו״ במסך המנהל: אותה יתרה, פירוט החישוב, ״פתח דף גבייה״ מסונן לגובה', async () => {
      await o.click(`[data-dc-c="${A1}"] a.btn:not(.ghost)`); await o.waitForSelector('#bw-now');
      assert.ok(/300/.test(await o.locator('#bw-now').innerText()));
      const calc = await o.locator('.bw-calc').innerText(); assert.ok(/1,000/.test(calc) && /100/.test(calc) && /600/.test(calc), calc);
      await shot(o, 'bw-3-manager-between');
      await o.goto(URL + '/#/daily-coll'); await o.waitForSelector('[data-dc-c]');
      const href = await o.locator(`[data-dc-c="${A1}"] a.btn.ghost`).getAttribute('href'); assert.ok(href.startsWith('#/acc/' + W) && href.includes('c='), href);
    });
    await step('מסירה שנדחתה לא משנה את היתרה', async () => {
      const r = await pub(cA, 'POST', `/api/public/coll/${encodeURIComponent(TA)}/handover`, { a: 50, opId: 'rej-1' }); assert.strictEqual(r.s, 200);
      const S = await api('GET', '/api/between/summary'); const h = S.pending.handovers[0];
      await api('POST', `/api/between/handover/${h.id}/decide`, { approve: false, note: 'לא התקבל', opId: 'd-rej' });
      const A = await accA(); assert.strictEqual(A.now.toHand, 300); assert.strictEqual(A.now.pendingHand, 0); assert.ok(A.moves.some(m => m.kind === 'hrej'));
    });
    await step('הוצאה ששילם המנהל לא מנוכה מהגובה (וחוזרת לניכוי בלחיצה)', async () => {
      const x = await api('POST', '/api/day-expense', { date: DATE, c: A1, a: 40, n: 'חניה', opId: 'mx-1' });
      assert.strictEqual((await mgrA()).now.toHand, 260, 'הוצאה של המנהל — מאושרת מיד');
      await api('POST', '/api/between/expense-paid', { key: x.expense._k, date: DATE, byManager: true, opId: 'nf-1' });
      assert.strictEqual((await mgrA()).now.toHand, 300);
      await api('POST', '/api/between/expense-paid', { key: x.expense._k, date: DATE, byManager: false, opId: 'nf-2' });
      assert.strictEqual((await mgrA()).now.toHand, 260);
      await api('POST', '/api/between/expense-paid', { key: x.expense._k, date: DATE, byManager: true, opId: 'nf-3' });
    });
    await step('גבייה חלקית ואז העברה לגובה אחר: הכסף שנגבה נשאר אצל א׳, רק היתרה עוברת ל־ב׳', async () => {
      assert.strictEqual((await op(cA, TA, { op: 'partial', key: keys['לקוח דמה 3'], v: 200 })).s, 200);
      assert.strictEqual((await mgrA()).now.toHand, 500);
      const r = await api('POST', `/api/accounts/${W}/assign`, { key: keys['לקוח דמה 3'], c: B1, opId: 'as-1' });
      assert.ok(r.added, 'נשמר כשני חלקים'); assert.strictEqual(r.entry.a, 300); assert.strictEqual(r.added.a, 200);
      assert.strictEqual((await mgrA()).now.toHand, 500, 'א׳ עדיין מחזיק 200');
      // ב׳ גובה את היתרה בדף שלו
      const g = await pub(cB, 'GET', `/api/public/coll/${encodeURIComponent(TB)}`); const e3 = g.j.entries.find(e => e.n === 'לקוח דמה 3'); assert.strictEqual(e3.a, 300);
      assert.strictEqual((await op(cB, TB, { op: 'mark', key: e3._k })).s, 200);
      const B = await api('GET', '/api/between/account?c=' + encodeURIComponent(B1)); assert.strictEqual(B.now.toHand, 300);
      assert.strictEqual((await mgrA()).now.toHand, 500, 'לא נספר פעמיים');
      const d = await api('GET', '/api/accounts/' + W); assert.strictEqual(d.entries.filter(e => e.n === 'לקוח דמה 3').reduce((s, e) => s + e.a, 0), 500, 'החוב המקורי נשמר');
    });
    await step('המנהל רושם ״קיבלתי כסף״ ישירות (מסירה חלקית) → מנוכה מיד; ניסיון חוזר עם אותו מזהה לא נרשם שוב', async () => {
      await api('POST', '/api/between/handover', { c: A1, a: 200, note: 'במשרד', opId: 'mh-1' });
      await api('POST', '/api/between/handover', { c: A1, a: 200, note: 'במשרד', opId: 'mh-1' });
      assert.strictEqual((await mgrA()).now.toHand, 300);
    });
    await step('גובה אחד לא רואה ולא יכול לדווח בשם גובה אחר; קישור לא תקף נחסם', async () => {
      const B = (await pub(cB, 'GET', `/api/public/coll/${encodeURIComponent(TB)}/between?c=${encodeURIComponent(A1)}`)).j; assert.strictEqual(B.c, B1, 'תמיד החשבון של בעל הקישור');
      assert.strictEqual((await pub(cB, 'GET', '/api/between/account?c=' + encodeURIComponent(A1))).s, 401);
      assert.strictEqual((await pub(cB, 'GET', '/api/between/summary')).s, 401);
      assert.strictEqual((await pub(cB, 'GET', '/api/public/coll/nope/between')).s, 404);
      assert.strictEqual((await pub(cB, 'POST', '/api/public/coll/' + encodeURIComponent(TB) + '/handover', { a: 10, c: A1, opId: 'x' })).s, 200);
      assert.strictEqual((await mgrA()).now.pendingHand, 0, 'הדיווח נרשם אצל ב׳ בלבד');
    });
    await step('גובה עם משתמש בתוכנה: רואה רק את החשבון שלו גם כשמבקש של גובה אחר', async () => {
      await api('POST', '/api/users', { username: 'collb', name: 'גובה ב משתמש', role: 'collector', collector_name: B1, password: 'Coll-pass-12' });
      const cu = await b.newContext({ locale: 'he-IL' });
      await cu.request.post(URL + '/api/login', { data: { username: 'collb', password: 'Coll-pass-12' }, headers: { Origin: URL } });
      const r = await pub(cu, 'GET', '/api/between/account?c=' + encodeURIComponent(A1)); assert.strictEqual(r.s, 200); assert.strictEqual(r.j.c, B1);
      assert.strictEqual((await pub(cu, 'GET', '/api/between/summary')).s, 403);
      assert.strictEqual((await pub(cu, 'POST', '/api/between/handover/xyz/decide', { approve: true })).s, 403);
      await cu.close();
    });
    await step('יתרת פתיחה ותאריך התחלה: נשמרים, משפיעים פעם אחת, ונרשמים ביומן', async () => {
      await api('POST', '/api/between/config', { c: A1, open: '150', opId: 'cf-1' });
      assert.strictEqual((await mgrA()).now.toHand, 450);
      await api('POST', '/api/between/config', { c: A1, open: '', opId: 'cf-2' });
      assert.strictEqual((await mgrA()).now.toHand, 300);
    });
    await step('מעבר ליום הבא: היתרה שלא נמסרה עוברת פעם אחת, והיום הקודם נשאר כמו שהיה', async () => {
      const A = await mgrA(); const yday = A.period;
      const C = await api('GET', `/api/between/account?c=${encodeURIComponent(A1)}&from=${DATE}&to=${DATE}`);
      assert.strictEqual(C.period.after, 300); assert.strictEqual(C.period.got, 1200); assert.deepStrictEqual(C.period, yday);
    });
    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } finally { await b.close(); srv.kill(); }
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); global.SRV && global.SRV.kill(); process.exit(1); });

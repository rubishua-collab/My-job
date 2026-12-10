// בדיקת קבלה v113: ״החשבון בינינו״ סופר גביות לפי השורות בטבלת האיסוף — שורה מ״חשבון גובים״ לא נספרת כאילו נאספה.
// + הערות מנהל נכללות בגיבוי המלא ובשחזור. נתונים בדויים בלבד. מנהל (בעל התוכנה) וגובה בדפדפנים נפרדים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8597, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-bt-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const OS = 'אושר', SH = 'שימרי';
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', BACKUP_AUTO: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const mctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const m = await mctx.newPage(); m.on('pageerror', e => errs.push('מנהל: ' + e.message));
  await m.goto(URL + '/#/login'); await m.fill('input[name=u]', 'owner'); await m.fill('input[name=p]', 'Owner-pass-1'); await m.click('form button'); await m.waitForSelector('.kpis');
  const call = async (c, meth, u, body) => { const r = await c.request.fetch(URL + u, { method: meth, data: body, headers: { 'Content-Type': 'application/json' } }); return { ok: r.ok(), status: r.status(), j: await r.json().catch(() => ({})) }; };
  const api = async (meth, u, body) => { const r = await call(mctx, meth, u, body); if (!r.ok) throw new Error(u + ': ' + JSON.stringify(r.j)); return r.j; };
  const put = async (id, fn) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: 'put' + Math.random() }); };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), dd = (n) => new Date(Date.parse(DATE + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const D3 = dd(3), D1 = dd(1);
  await api('POST', '/api/between/config', { start: D3, opId: 'st' });
  const G = (n, a, ga, c, x = {}) => ({ _k: 'k' + Math.random().toString(36).slice(2, 8), n, a, c, s: ga == null ? (x.s || '') : 'נאסף', ...(ga != null && ga !== a ? { ga } : {}), ...x });
  // היום: טבלה + ״חשבון גובים״ של אותו יום
  const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' })).id;
  await put(W, d => { d.entries = [
    G('לעבור דמה', 3000, null, OS, { s: 'לעבור' }),         // ביומן: 3,000 — בטבלה לא נאסף
    G('חלקי דמה', 1000, 500, OS),                             // ביומן: 1,000 — בטבלה נגבו 500
    G('מלא דמה', 2000, 2000, OS),                             // ביומן וגם בטבלה: 2,000
    G('אסף אחר דמה', 700, 700, OS, { by: SH }),              // בטבלה: שימרי אסף בפועל
  ]; d.expenses = [{ _k: 'x1', n: 'דלק', a: 100, c: OS }]; });
  const CA = (await api('POST', '/api/accounts', { kind: 'collectors', date: DATE, opId: 'c' })).id;
  await put(CA, d => { d.entries = [{ k: 'd', n: 'לעבור דמה', a: 3000, c: OS }, { k: 'd', n: 'חלקי דמה', a: 1000, c: OS }, { k: 'd', n: 'מלא דמה', a: 2000, c: OS },
    { k: 'd', n: 'אסף אחר דמה', a: 700, c: OS }, { k: 'd', n: 'רק ביומן דמה', a: 400, c: OS },
    { k: 'e', n: 'דלק', a: 100, c: OS }, { k: 'e', n: 'משכורת דמה', a: 300, c: OS }]; }); // הוצאות: ״דלק״ גם בטבלה; ״משכורת״ רק ביומן
  // לפני 3 ימים: רק ״חשבון גובים״ (בלי רשימת איסוף) — היסטוריה, נספרת כמו קודם
  const CH = (await api('POST', '/api/accounts', { kind: 'collectors', date: D3, opId: 'ch' })).id;
  await put(CH, d => { d.entries = [{ k: 'd', n: 'היסטוריה דמה', a: 900, c: OS }, { k: 'e', n: 'מפרעה ישנה דמה', a: 50, c: OS }]; });
  const acc = (c, from = D3, to = DATE) => api('GET', `/api/between/account?c=${encodeURIComponent(c)}&from=${from}&to=${to}`);

  await step('״לעבור״ בטבלה לא נספר, חלקי נספר לפי מה שנגבה (500), מלא נספר פעם אחת, ושורה שרק ביומן (ביום עם טבלה) לא נספרת', async () => {
    const A = await acc(OS, DATE, DATE); const got = A.moves.filter(x => x.kind === 'got');
    assert.deepStrictEqual(got.map(x => [x.n, x.a]).sort(), [['חלקי דמה', 500], ['מלא דמה', 2000]]);
    assert.strictEqual(A.period.got, 2500); assert.strictEqual(A.period.exp, 400); assert.strictEqual(A.period.after - A.period.before, 2100);
  });
  await step('״אסף בפועל: שימרי״ — הכסף נספר אצל שימרי פעם אחת, לא אצל אושר', async () => {
    const S = await acc(SH, DATE, DATE); assert.deepStrictEqual(S.moves.filter(x => x.kind === 'got').map(x => [x.n, x.a]), [['אסף אחר דמה', 700]]);
  });
  await step('יום היסטורי בלי רשימת איסוף: השורה מ״חשבון גובים״ נספרת כמו קודם (900)', async () => {
    const A = await acc(OS, D3, D3); assert.strictEqual(A.period.got, 900); assert.strictEqual(A.period.exp, 50); assert.ok(!A.moves.some(m => m.jo), 'יום בלי טבלה — לא מסומן');
    const T = await acc(OS); assert.strictEqual(T.now.toHand, 850 + 2100);
  });
  await step('״החשבון בינינו״ של היום = ״סיכום סוף יום״ מהטבלה (2,500 − 100), ו״מי אסף?״ לא מציג את שורות היומן שלא נספרו', async () => {
    const D = (await api('GET', '/api/settle/day?date=' + DATE)).accounts[0].list.find(g => g.c === OS);
    assert.deepStrictEqual([D.got, D.exp, D.end], [3200, 100, 3100]); // בטבלה: 700 של ״אסף אחר״ נשאר בשורה של אושר (לידיעה)
    const A = await api('GET', '/api/settle/audit'); const r = A.rows.find(x => x.c === OS && x.date === DATE);
    assert.ok(r && r.causes.filter(c => c.kind.endsWith('got')).every(c => c.text.includes('אסף אחר דמה')), JSON.stringify(r)); // בגביות — רק ״אסף בפועל״, לא מהיומן
    const U = await api('GET', '/api/between/unknown-by'); const names = JSON.stringify(U);
    assert.ok(!names.includes('לעבור דמה') && !names.includes('רק ביומן דמה'), names);
  });
  await step('גובה מחובר רואה אותם מספרים בדיוק; המסך ״החשבון בינינו״ מציג 2,500 שנגבו היום', async () => {
    await api('POST', '/api/users', { username: 'osh', name: 'אושר משתמש', role: 'collector', collector_name: OS, password: 'Coll-pass-12' });
    const g = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const p = await g.newPage(); p.on('pageerror', e => errs.push('גובה: ' + e.message));
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'osh'); await p.fill('input[name=p]', 'Coll-pass-12'); await p.click('form button'); await p.waitForTimeout(1500);
    const mine = (await call(g, 'GET', `/api/between/account?c=x&from=${DATE}&to=${DATE}`)).j; assert.strictEqual(mine.c, OS); assert.strictEqual(mine.period.got, 2500);
    await p.goto(URL + '/#/between/me'); await p.waitForFunction(() => /2,500/.test(document.body.innerText), null, { timeout: 8000 }); assert.strictEqual(await p.locator('.bw-jo,tr.jo').count(), 0, 'לגובה אין סימון צהוב');
    await m.goto(URL + '/#/between/' + encodeURIComponent(OS)); await m.waitForFunction(() => /2,500/.test(document.body.innerText), null, { timeout: 8000 });
    assert.ok(!(await m.innerText('body')).includes('לעבור דמה'));
    await g.close();
  });
  await step('הוצאה שרשומה רק ב״חשבון גובים״: ממשיכה להיות מנוכה (אין שינוי בסכום), מסומנת בצהוב אצל המנהל בלבד, עם קישור לחשבון הגובים', async () => {
    const A = await acc(OS, DATE, DATE); const x = A.moves.filter(m => m.kind === 'exp');
    assert.deepStrictEqual(x.map(m => [m.n, m.a, !!m.jo]).sort(), [['דלק', 100, false], ['משכורת דמה', 300, true]]);
    assert.deepStrictEqual([A.period.jo, A.period.joN], [300, 1]);
    await m.goto(URL + '/#/between/' + encodeURIComponent(OS)); await m.waitForSelector('.bw-jo');
    assert.strictEqual(await m.locator('.bw-jo').count(), 1);
    const row = m.locator('.bw-mv', { hasText: 'משכורת דמה' }); assert.match(await row.locator('.bw-jo').innerText(), /רשומה רק בחשבון גובים/);
    assert.strictEqual(await row.locator('.bw-jo a').getAttribute('href'), '#/acc/' + CA);
    assert.match(await m.innerText('tr.jo'), /הוצאה אחת רשומה רק בחשבון גובים[\s\S]*300/);
    assert.strictEqual(await m.locator('.bw-mv', { hasText: 'דלק' }).locator('.bw-jo').count(), 0);
    await row.screenshot({ path: path.join(os.tmpdir(), 'bw-jo-row.png') }); await m.locator('.bw-calc').screenshot({ path: path.join(os.tmpdir(), 'bw-jo-calc.png') });
  });
  await step('שינוי בטבלה מתעדכן ב״החשבון בינינו״: ״לעבור״ ⟵ ״נאסף״ = +3,000', async () => {
    await put(W, d => { const e = d.entries.find(x => x.n === 'לעבור דמה'); e.s = 'נאסף'; });
    assert.strictEqual((await acc(OS, DATE, DATE)).period.got, 5500);
  });
  await step('גיבוי מלא כולל הערות מנהל, ושחזור מחזיר הערה שנמחקה; גיבוי ישן בלי הערות — נטען כרגיל', async () => {
    const n = (await api('POST', '/api/mnotes', { text: 'הערה דמה לגיבוי', dur: 'perm', date: DATE, work: W, row: { _k: 'kk', n: 'מלא דמה' }, opId: 'mn' })).note;
    const bk = await api('POST', '/api/backups', { opId: 'bk' }); assert.strictEqual(bk.counts.mnotes, 1);
    await api('DELETE', '/api/mnotes/' + n.id); assert.ok(!(await api('GET', '/api/mnotes?date=' + DATE)).list?.some?.(x => x.id === n.id));
    const pv = (await api('POST', '/api/backups/preview', { id: bk.id })).preview; const pm = pv.find(x => x.k === 'mnotes'); assert.ok(pm && pm.n === 1 && pm.chg === 1, JSON.stringify(pv));
    await api('POST', '/api/backups/restore', { id: bk.id, cols: ['mnotes'], opId: 'rs' });
    const L = await api('GET', '/api/mnotes?date=' + DATE); assert.ok(JSON.stringify(L).includes('הערה דמה לגיבוי'), JSON.stringify(L));
    // גיבוי בפורמט הישן (בלי mnotes): תצוגה מקדימה תקינה, 0 הערות
    const old = JSON.stringify({ format: 'yoman-app-backup', formatVersion: 1, createdAt: new Date().toISOString(), collections: { accounts: [], loans: [], loan_requests: [], clients: [], contracts: [], settings: [] }, files: [] });
    const up = await mctx.request.post(URL + '/api/backups/upload', { data: old, headers: { 'Content-Type': 'application/json' } }); const uj = await up.json();
    assert.ok(up.ok(), JSON.stringify(uj)); assert.strictEqual(uj.preview.find(x => x.k === 'mnotes').n, 0);
    await m.goto(URL + '/#/backups'); await m.waitForSelector('text=הערות מנהל', { timeout: 8000 });
  });
  await step('בלי שגיאות דף', async () => { assert.deepStrictEqual(errs, []); });
  await b.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

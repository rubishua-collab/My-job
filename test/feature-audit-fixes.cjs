// רגרסיה לליקויים שנמצאו בביקורת (נתונים בדויים בלבד):
// F1 ״איסוף כללי״: סימון בתיבה לא דורס בשקט גבייה חלקית שהגובה רשם בינתיים (409 + הודעה);
// F2 פעולה של הגובה שהשרת דחה (השורה הועברה בזמן שלא היה חיבור) — הודעה קבועה ״לא נשמר״ ולא נעלמת בשקט;
// F4 מסך איסוף יום: ״נאסף״ אחרי ביטול — נאסף במלואו (לא נשאר הסכום החלקי הישן);
// F9 קישור של גובה לא מחזיר היסטוריה של שורה של גובה אחר; F10 לחיצה כפולה מהירה על התיבה לא מבטלת את הסימון.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8613, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-afix-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', WA_TOKEN: '', WA_PHONE_ID: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const raw = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); return { st: r.status(), j: await r.json() }; };
  const api = async (m, u, body) => { const { st, j } = await raw(m, u, body); if (st >= 400) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
      { _k: 'M', n: 'מאיר בדוי', a: 300, c: 'אושר', t: '09:00' }, { _k: 'P', n: 'פז בדוי', a: 600, c: 'אושר', t: '10:00' },
      { _k: 'Q', n: 'קרן בדויה', a: 500, c: 'אושר', t: '11:00' }, { _k: 'D', n: 'דנה בדויה', a: 900, c: 'בן', t: '12:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(e => e._k === k);
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'אושר' }); const TOK = decodeURIComponent(LINK.split('#')[1] || '');
  const { url: LINKB } = await api('POST', '/api/clinks', { workId: W, c: 'בן' }); const TOKB = decodeURIComponent(LINKB.split('#')[1] || '');
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const op = (tok, body) => cctx.request.fetch(URL + '/api/public/coll/' + encodeURIComponent(tok) + '/op', { method: 'POST', data: { opId: 'x' + Math.random(), ...body }, headers: { 'Content-Type': 'application/json' } });

  await step('F1: המנהל במצב לא מקוון מסמן ״נאסף״ על מאיר; בינתיים הגובה רשם 120 חלקי → לא נדרס (נשאר 120) והמנהל רואה הודעה', async () => {
    await o.goto(URL + '/coll.html?all=' + W); await o.waitForSelector('.cp-row[data-k="M"]');
    await octx.setOffline(true); await o.click('[data-ck="M"]');
    const r = await op(TOK, { key: 'M', op: 'partial', v: 120 }); assert.strictEqual(r.status(), 200);
    await octx.setOffline(false); await o.evaluate(() => window.dispatchEvent(new Event('online')));
    await o.waitForFunction(() => /שונה בינתיים ל-120/.test(document.querySelector('#cp-st')?.textContent || '') || /שונה בינתיים ל-120/.test(document.querySelector('#cp-lost')?.textContent || ''), null, { timeout: 15000 });
    const e = await ent('M'); assert.deepStrictEqual([e.s, e.ga], ['נאסף', 120]);
  });

  await step('F1: סימון רגיל (בלי שינוי בינתיים) עדיין נשמר כרגיל', async () => {
    await o.reload(); await o.waitForSelector('.cp-row[data-k="Q"]'); await o.click('[data-ck="Q"]');
    await o.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    assert.strictEqual((await ent('Q')).s, 'נאסף');
  });

  await step('F10: לחיצה כפולה מהירה של הגובה על התיבה — נשאר ״נאסף״ (לא מתבטל)', async () => {
    await c.goto(LINK); await c.waitForSelector('.cp-row[data-k="P"]');
    await c.dblclick('[data-ck="P"]'); await c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 }); await c.waitForTimeout(600);
    assert.strictEqual((await ent('P')).s, 'נאסף');
  });

  await step('F2: הגובה בלי חיבור רושם חלקי על פז; בינתיים המנהל מעביר את פז לבן → בחיבור: הודעה קבועה ״לא נשמר … פז בדוי״', async () => {
    await cctx.setOffline(true); await c.click('[data-ep="P"]'); await c.fill('#cp-in', '200'); await c.click('[data-eok]');
    await api('POST', `/api/accounts/${W}/entry`, { opId: 'mv', key: 'P', set: { c: 'בן' } });
    await cctx.setOffline(false); await c.evaluate(() => window.dispatchEvent(new Event('online')));
    await c.waitForSelector('#cp-lost', { timeout: 15000 });
    assert.match(await c.innerText('#cp-lost'), /לא נשמר:[\s\S]*גבייה חלקית[\s\S]*פז בדוי/);
    await c.waitForTimeout(1500); assert.ok(await c.isVisible('#cp-lost'), 'ההודעה נשארת');
    await c.click('[data-lostx]'); assert.strictEqual(await c.locator('#cp-lost').count(), 0);
    const e = await ent('P'); assert.deepStrictEqual([e.c, e.s], ['בן', 'נאסף']);
  });

  await step('F4: מסך איסוף יום — אחרי 400 מתוך 900, ביטול ״נאסף״ וסימון שוב → נאסף במלואו (900), בלי ga ישן', async () => {
    await api('POST', `/api/accounts/${W}/entry`, { opId: 'g4', key: 'D', set: { g: 400 } });
    await api('POST', `/api/accounts/${W}/mark`, { opId: 'u4', key: 'D', s: '', reason: 'בדיקה', ga: '' });
    // כמו הכפתור במסך איסוף יום (acc.js) — שולח ga ריק בכל סימון
    await api('POST', `/api/accounts/${W}/mark`, { opId: 'm4', key: 'D', s: 'נאסף', ga: '' });
    const e = await ent('D'); assert.strictEqual(e.s, 'נאסף'); assert.ok(e.ga == null, JSON.stringify(e));
    const src = fs.readFileSync(path.join(ROOT, 'public/js/acc.js'), 'utf8'); assert.match(src, /\/mark`, \{ key, s, reason, opId, ga: '' \}/);
  });

  await step('F9: קישור של בן לא מחזיר היסטוריה של שורה של אושר (מאיר); השורות שלו — כן', async () => {
    const h1 = await (await cctx.request.get(URL + '/api/public/coll/' + encodeURIComponent(TOKB) + '/hist?key=M')).json(); assert.deepStrictEqual(h1, []);
    const h2 = await (await cctx.request.get(URL + '/api/public/coll/' + encodeURIComponent(TOK) + '/hist?key=M')).json(); assert.ok(h2.length >= 1, 'אושר רואה את ההיסטוריה של מאיר');
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

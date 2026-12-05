// חמשת הסעיפים שאושרו (נתונים בדויים, שרת זמני, בלי שליחה):
// 1 נטו למסירה בהודעה / PDF לכל גובה = נאסף בפועל פחות הוצאות; 2 קישור יומי של יום שעבר — לצפייה בלבד;
// 3 ״קישורי גובים״ — ביטול והחזרה; 4 גובה מחובר לתוכנה — הפעולה נרשמת ב״עדכוני גובים״ ו״אסף בפועל״ = הוא עצמו;
// 5 ״נאסף״ מהגובה לא דורס בשקט סכום חלקי שהמשרד קבע בינתיים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8615, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-ap5-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', WA_TOKEN: '', WA_PHONE_ID: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); o.on('dialog', d => d.accept());
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const raw = async (c, m, u, body) => { const r = await c.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); return { st: r.status(), j: await r.json().catch(() => ({})) }; };
  const api = async (m, u, body) => { const { st, j } = await raw(octx, m, u, body); if (st >= 400) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const clean = (d) => { ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  const mkWork = async (date, entries, expenses) => { const { id } = await api('POST', '/api/accounts', { kind: 'work', date, opId: 'w' + date + Math.random() }); const a = await api('GET', '/api/accounts/' + id); await api('PUT', '/api/accounts/' + id, { data: clean({ ...a, entries, expenses: expenses || [] }), baseVersion: a._version, opId: 'f' + id }); return id; };
  const TODAY = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const YDAY = new Date(Date.now() - 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const W = await mkWork(TODAY, [{ _k: 'A', n: 'אלף בדוי', a: 1000, c: 'בן', t: '09:00' }, { _k: 'B', n: 'בית בדוי', a: 500, c: 'בן', t: '10:00', s: 'נאסף', ga: 450 }, { _k: 'C', n: 'גימל בדוי', a: 700, c: 'בן', t: '11:00' }], [{ _k: 'x1', n: 'דלק', a: 120, c: 'בן' }]);
  const Y = await mkWork(YDAY, [{ _k: 'Y1', n: 'דלת בדוי', a: 800, c: 'בן', t: '09:00', s: 'נאסף' }]);
  const ent = async (id, k) => (await api('GET', '/api/accounts/' + id)).entries.find(e => e._k === k);
  const tokOf = (url) => decodeURIComponent(url.split('#')[1] || '');
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const op = (tok, body) => raw(cctx, 'POST', '/api/public/coll/' + encodeURIComponent(tok) + '/op', { opId: 'o' + Math.random(), ...body });

  await step('1: הודעת הוואטסאפ וה-PDF לגובה — ״נטו למסירה בן: 330 ₪״ (נאסף 450 פחות הוצאות 120), לא 1,380', async () => {
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#wt-per-panel');
    const r = await o.evaluate(async (id) => { const L = await import('/js/features/work-tools-lib.js'); const a = await (await fetch('/api/accounts/' + id)).json(); const fns = Object.keys(L); return { fns, a }; }, W);
    const t = await o.evaluate(async (id) => { const L = await import('/js/features/work-tools-lib.js'); const a = await (await fetch('/api/accounts/' + id)).json(); const f = Object.values(L).filter(x => typeof x === 'function'); for (const fn of f) { try { const out = fn(a, 'בן'); if (typeof out === 'string' && /איסוף יומי/.test(out) && /^בן/m.test(out)) return out; } catch { /* */ } } return ''; }, W);
    assert.ok(t, 'נמצא טקסט לגובה: ' + r.fns.join(','));
    assert.match(t, /נטו למסירה בן: 330 ₪/); assert.doesNotMatch(t, /1,380/);
  });

  await step('2: קישור של אתמול — הדף נפתח לצפייה בלבד עם הודעה; פעולה נחסמת בשרת (403) ובדף', async () => {
    const { url } = await api('POST', '/api/clinks', { workId: Y, c: 'בן' }); const tok = tokOf(url);
    const g = await raw(cctx, 'GET', '/api/public/coll/' + encodeURIComponent(tok)); assert.strictEqual(g.j.ro, true);
    const r = await op(tok, { key: 'Y1', op: 'unmark' }); assert.strictEqual(r.st, 403); assert.match(r.j.error, /לצפייה בלבד/);
    assert.strictEqual((await ent(Y, 'Y1')).s, 'נאסף');
    const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message)); await c.goto(url); await c.waitForSelector('.cp-row');
    assert.match(await c.innerText('.cp-ro'), /יום שעבר.*לצפייה בלבד/);
    await c.click('[data-ck="Y1"]'); await c.waitForFunction(() => /לצפייה בלבד/.test(document.querySelector('#cp-st')?.textContent || ''));
    assert.strictEqual((await ent(Y, 'Y1')).s, 'נאסף'); await c.close();
    const { url: u2 } = await api('POST', '/api/clinks', { workId: W, c: 'בן' }); const g2 = await raw(cctx, 'GET', '/api/public/coll/' + encodeURIComponent(tokOf(u2))); assert.strictEqual(g2.j.ro, false, 'קישור של היום — פעיל');
  });

  let TOK;
  await step('3: ״קישורי גובים״ — רשימה לפי גובה; ״בטל קישור״ → הקישור לא תקף; ״החזר קישור״ → עובד שוב', async () => {
    const { url } = await api('POST', '/api/clinks', { workId: W, c: 'בן' }); TOK = tokOf(url);
    await o.goto(URL + '/#/more'); assert.match(await o.innerText('body'), /קישורי גובים/);
    await o.goto(URL + '/#/clinks'); await o.waitForSelector('.cl-g[data-clc="בן"]');
    const row = o.locator(`[data-cl="${TOK}"]`); assert.match(await row.innerText(), /יומי/);
    assert.match(await o.locator('.cl-g[data-clc="בן"]').innerText(), /לצפייה בלבד/);
    await row.locator('[data-cloff]').click(); await o.waitForSelector(`[data-cl="${TOK}"].off`);
    const g = await raw(cctx, 'GET', '/api/public/coll/' + encodeURIComponent(TOK)); assert.strictEqual(g.st, 404); assert.match(g.j.error, /הקישור לא תקף/);
    await o.locator(`[data-cl="${TOK}"] [data-clon]`).click(); await o.waitForSelector(`[data-cl="${TOK}"]:not(.off)`);
    assert.strictEqual((await raw(cctx, 'GET', '/api/public/coll/' + encodeURIComponent(TOK))).st, 200);
  });

  await step('4: גובה מחובר לתוכנה מסמן 50 על ״אלף בדוי״ עם ״אסף בפועל: מישהו אחר״ → נרשם כ״אסף בפועל״ = הוא עצמו, ומופיע ב״עדכוני גובים״ וב״לטיפול״', async () => {
    await api('POST', '/api/users', { username: 'ben', password: 'Ben-pass-12', role: 'collector', name: 'בן', collector_name: 'בן' });
    const bctx = await b.newContext({ locale: 'he-IL' }); const bp = await bctx.newPage();
    await bp.goto(URL + '/#/login'); await bp.fill('input[name=u]', 'ben'); await bp.fill('input[name=p]', 'Ben-pass-12'); await bp.click('form button'); await bp.waitForTimeout(800);
    const r = await raw(bctx, 'POST', `/api/accounts/${W}/mark`, { opId: 'bm', key: 'A', s: 'נאסף', ga: 50, by: 'מישהו אחר' }); assert.strictEqual(r.st, 200, JSON.stringify(r.j));
    const e = await ent(W, 'A'); assert.deepStrictEqual([e.s, e.ga, e.by], ['נאסף', 50, undefined]);
    const cv = await api('GET', '/api/cev?work=' + W); const it = cv.items.find(x => x.key === 'A'); assert.ok(it && !it.seen, JSON.stringify(cv.items));
    assert.strictEqual(it.kind, 'partial'); assert.match(it.text, /בן רשם נגבה 50 ₪ מתוך 1,000 ₪ \(מתוך התוכנה\)/);
    const td = await api('GET', '/api/todo?date=' + TODAY); assert.ok(td.cev.some(x => x.key === 'A'));
    await bctx.close();
  });

  await step('5: המשרד קבע 250 מתוך 700 ל״גימל״; ״נאסף״ ישן מהגובה (הסכום במסך שלו 0) → לא נדרס (409); ״נאסף״ אחרי רענון → נאסף מלא', async () => {
    await api('POST', `/api/accounts/${W}/entry`, { opId: 'g5', key: 'C', set: { g: 250 } });
    const r = await op(TOK, { key: 'C', op: 'mark', base: { g: '0' } }); assert.strictEqual(r.st, 409); assert.match(r.j.error, /עודכן במשרד ל-250/);
    let e = await ent(W, 'C'); assert.deepStrictEqual([e.s, e.ga], ['נאסף', 250]);
    // בדף עצמו: הגובה רואה 250 ולוחץ על התיבה = החלטה מודעת (ביטול הסימון, כמו היום) → נשמר
    const c = await cctx.newPage(); c.on('pageerror', x => errs.push('coll: ' + x.message)); await c.goto(URL + '/coll.html#' + TOK); await c.waitForSelector('.cp-row[data-k="C"]');
    await c.click('[data-ck="C"]'); await c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    e = await ent(W, 'C'); assert.strictEqual(e.s || '', ''); await c.waitForTimeout(800);
    // הגובה במצב לא מקוון מסמן ״נאסף״; בינתיים המשרד קובע 300 → בחיבור: לא נדרס והודעה ״לא נשמר״
    await cctx.setOffline(true); await c.click('[data-ck="C"]'); await c.waitForTimeout(300);
    await api('POST', `/api/accounts/${W}/entry`, { opId: 'g6', key: 'C', set: { g: 300 } });
    await cctx.setOffline(false); await c.evaluate(() => window.dispatchEvent(new Event('online')));
    await c.waitForSelector('#cp-lost', { timeout: 15000 }); assert.match(await c.innerText('#cp-lost'), /לא נשמר[\s\S]*גימל בדוי[\s\S]*עודכן במשרד ל-300/);
    e = await ent(W, 'C'); assert.deepStrictEqual([e.s, e.ga], ['נאסף', 300]);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

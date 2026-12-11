// בדיקת קבלה: ״＋ הוסף טלפון״ בשורת לקוח בלי מספר בלשונית ״חשבונות״ (פיצול) — נתונים בדויים בלבד.
// לקוח בלי טלפון עם שני חובות מאוחדים (״פירוט חובות (2)״) + לקוח אחר עם אותו שם (מזהה אחר) שלא מושפע.
// דף הגבייה של הגובה פתוח במקביל — המספר מופיע בו בלי רענון. כרטיס הלקוח, וואטסאפ פרטי, ואחרי יציאה וכניסה.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8621, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-rph-')), SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-rph-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const GB = 'גבסו', NAME = 'גרי שייך דמה', PH = '052-7000111';
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 100 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const mctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' });
  const m = await mctx.newPage(); const errs = []; m.on('pageerror', e => errs.push('מנהל: ' + e.message));
  const login = async () => { await m.goto(URL + '/#/login'); await m.fill('input[name=u]', 'owner'); await m.fill('input[name=p]', 'Owner-pass-1'); await m.click('form button'); await m.waitForSelector('.kpis'); };
  await login();
  const api = async (meth, u, body) => { const r = await mctx.request.fetch(URL + u, { method: meth, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const clean = (d) => { const x = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq', 'sprec'].forEach(k => delete x[k]); return x; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  // כרטיס לקוח במאגר, בלי טלפון
  await api('POST', '/api/docs/clients', { id: 'Cgary1', data: { name: NAME, phones: [], phone: '' }, opId: 'c1' });
  await api('POST', '/api/docs/clients', { id: 'Cgary2', data: { name: NAME, phones: [], phone: '' }, opId: 'c2' });
  const SP = (await api('POST', '/api/accounts', { kind: 'split', date: DATE, opId: 'mk' })).id;
  let d = await api('GET', '/api/accounts/' + SP);
  await api('PUT', '/api/accounts/' + SP, { data: { ...clean(d), records: [
    { _k: 'r1', n: NAME, a: 2, c: GB, t: '10:00', cid: 'Cgary1', cons: 1, cnt: 2, src: [{ a: 1, c: GB, note: 'חוב א' }, { a: 1, c: GB, note: 'חוב ב' }] },
    { _k: 'r2', n: NAME, a: 700, c: 'אושר', t: '12:00', cid: 'Cgary2' }, // לקוח אחר עם אותו שם
    { _k: 'r3', n: 'לקוח דמה עם טלפון', a: 300, c: GB, ph: '0521234567', t: '11:00' }] }, baseVersion: d._version, opId: 'p1' });
  // דף האיסוף של היום: השורה של גרי הגיעה מהפיצול (sid + spl)
  const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mkw' })).id;
  d = await api('GET', '/api/accounts/' + W);
  await api('PUT', '/api/accounts/' + W, { data: { ...clean(d), entries: [{ _k: 'e1', n: NAME, a: 2, t: '10:00', c: GB, s: '', p: '', sid: 'r1', spl: SP }, { _k: 'e2', n: NAME, a: 700, t: '12:00', c: 'אושר', s: '', p: '', sid: 'r2', spl: SP }], expenses: [] }, baseVersion: d._version, opId: 'p2' });
  const tok = new globalThis.URL((await api('POST', '/api/clinks', { c: GB, perm: true })).url).searchParams.get('k');
  const gctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const g = await gctx.newPage(); g.on('pageerror', e => errs.push('גובה: ' + e.message));
  await g.goto(URL + '/coll.html?k=' + encodeURIComponent(tok)); await g.waitForSelector('.cp-row[data-k="e1"]');
  const row = (k) => m.locator(`.li[data-key="${k}"]`);

  await step('שורה בלי טלפון: ״＋ הוסף טלפון״ במקום הכיתוב האדום; שורה עם טלפון — המספר', async () => {
    await m.goto(URL + '/#/acc/' + SP); await row('r1').waitFor();
    assert.match(await row('r1').innerText(), /מאוחד/); assert.match(await row('r1').innerText(), /פירוט חובות \(2\)/);
    assert.strictEqual(await row('r1').locator('[data-phadd]').innerText(), '＋ הוסף טלפון');
    assert.strictEqual(await m.locator('.li[data-key] .neg', { hasText: 'אין טלפון' }).count(), 0);
    assert.strictEqual(await row('r3').locator('[data-phadd]').count(), 0); assert.match(await row('r3').innerText(), /052-1234567/);
    await row('r1').screenshot({ path: path.join(SHOTS, 'acc-button.png') });
  });
  await step('פתיחה וביטול: מיקום הגלילה והסימונים נשמרים, שום דבר לא נשמר', async () => {
    await m.waitForTimeout(4300); // עוגן הגלילה של הציור הראשון פעיל 4 שניות
    await row('r3').locator('input.ck').check(); await m.evaluate(() => { const r = document.querySelector('.li[data-key="r1"]').getBoundingClientRect(); window.scrollBy(0, r.top - 300); }); const y0 = await m.evaluate(() => scrollY); assert.ok(y0 > 100, 'גלילה ' + y0);
    await row('r1').locator('[data-phadd]').evaluate(el => el.click()); await m.waitForSelector('#phed-in'); await m.waitForTimeout(400); const yo = await m.evaluate(() => scrollY); assert.ok(Math.abs(yo - y0) < 30, `פתיחה: ${y0} → ${yo}`);
    assert.ok(await m.evaluate(() => document.activeElement && document.activeElement.id === 'phed-in'), 'השדה בפוקוס');
    await m.fill('#phed-in', '0527'); await m.locator('[data-phno]').evaluate(el => el.click()); await m.waitForSelector('#phed-in', { state: 'detached' });
    const y1 = await m.evaluate(() => scrollY); assert.ok(Math.abs(y1 - y0) < 30, `מיקום הגלילה ${y0} → ${y1}`); assert.ok(await row('r3').locator('input.ck').isChecked(), 'הסימון נשאר');
    assert.ok(!(await api('GET', '/api/accounts/' + SP)).records.find(r => r._k === 'r1').ph);
  });
  await step('מספר לא תקין: הודעה, המספר נשאר בשדה, לא נשמר', async () => {
    await row('r1').locator('[data-phadd]').click(); await m.fill('#phed-in', '052123'); await m.click('[data-phok]');
    await m.waitForSelector('.phed-err'); await row('r1').screenshot({ path: path.join(SHOTS, 'acc-editor.png') }); assert.match(await m.innerText('.phed-err'), /לא תקין/); assert.strictEqual(await m.inputValue('#phed-in'), '052123');
  });
  await step('שמירה נכשלת (בלי חיבור): הודעת שגיאה, המספר נשאר; אחרי שהחיבור חוזר — נשמר פעם אחת', async () => {
    await m.fill('#phed-in', PH); await mctx.setOffline(true); await m.click('[data-phok]'); await m.waitForSelector('.phed-err');
    assert.match(await m.innerText('.phed-err'), /לא נשמר/); assert.strictEqual(await m.inputValue('#phed-in'), PH);
    await mctx.setOffline(false); await m.click('[data-phok]'); await m.waitForSelector('#phed-in', { state: 'detached', timeout: 8000 });
    await row('r1').locator('a[href="tel:0527000111"]').waitFor(); assert.match(await row('r1').innerText(), /052-7000111/);
    assert.ok(await row('r3').locator('input.ck').isChecked(), 'הסימון נשאר אחרי השמירה');
    const A = await api('GET', '/api/audit?limit=50'); assert.strictEqual(A.filter(x => x.action === 'הוספת טלפון ללקוח' && x.col === 'accounts' && x.doc_id === SP && /שורות בפיצול/.test(x.note || '')).length, 1, 'פעם אחת');
  });
  await step('בשרת: השורה המאוחדת (שני החובות) קיבלה את המספר; לקוח אחר עם אותו שם — לא', async () => {
    const s = await api('GET', '/api/accounts/' + SP); const r1 = s.records.find(r => r._k === 'r1'), r2 = s.records.find(r => r._k === 'r2');
    assert.strictEqual(r1.ph, '0527000111'); assert.strictEqual(r1.src.length, 2); assert.strictEqual(r1.a, 2); assert.ok(!r2.ph, 'השם הזהה לא הושפע');
    const w = await api('GET', '/api/accounts/' + W); assert.strictEqual(w.entries.find(e => e._k === 'e1').p, '0527000111'); assert.ok(!w.entries.find(e => e._k === 'e2').p);
    assert.deepStrictEqual(w.entries.map(e => [e.a, e.s, e.c]), [[2, '', GB], [700, '', 'אושר']], 'סכומים / סטטוס / גובה לא השתנו');
  });
  await step('דף הגבייה הפתוח אצל הגובה: המספר מופיע לבד, בלי רענון', async () => {
    await g.waitForSelector('.cp-row[data-k="e1"] a[href="tel:0527000111"]', { timeout: 8000 });
    await g.locator('.cp-row[data-k="e1"]').screenshot({ path: path.join(SHOTS, 'collector-row.png') });
  });
  await step('כרטיס הלקוח: במאגר (לפי המזהה) ובכרטיס החיפוש; הכרטיס של השם הזהה לא השתנה', async () => {
    const c1 = await api('GET', '/api/docs/clients/Cgary1'), c2 = await api('GET', '/api/docs/clients/Cgary2');
    const d1 = c1.data || c1, d2 = c2.data || c2;
    assert.strictEqual(d1.phone, '0527000111'); assert.ok(d1.phones.some(p => p.local === '0527000111')); assert.ok(!(d2.phones || []).length && !d2.phone);
    const S = await api('GET', '/api/search?q=' + encodeURIComponent('0527000111')); assert.ok(S.length >= 1, 'נמצא בחיפוש לפי המספר');
    const card = await api('GET', '/api/clients/' + encodeURIComponent(S[0].key)); assert.match(JSON.stringify(card), /0527000111|052-7000111/);
  });
  await step('וואטסאפ פרטי משורת הלקוח פונה למספר שנשמר', async () => {
    let body = null; m.on('request', q => { if (q.url().includes('/api/wa-private/resolve')) body = q.postDataJSON(); });
    await row('r3').locator('input.ck').uncheck(); await row('r1').locator('input.ck').check(); await m.click('#sendpriv');
    for (let i = 0; i < 40 && !body; i++) await m.waitForTimeout(100);
    assert.ok(body, 'נפתח וואטסאפ פרטי'); assert.strictEqual(body.items.length, 1); assert.strictEqual(String(body.items[0].phone).replace(/\D/g, ''), '0527000111');
    await m.keyboard.press('Escape');
  });
  await step('אחרי יציאה וכניסה מחדש — המספר נשמר', async () => {
    await mctx.clearCookies(); await m.goto('about:blank'); await login(); await m.goto(URL + '/#/acc/' + SP); await row('r1').waitFor();
    assert.match(await row('r1').innerText(), /052-7000111/); assert.strictEqual(await row('r1').locator('[data-phadd]').count(), 0);
    assert.strictEqual(await row('r2').locator('[data-phadd]').count(), 1, 'לשם הזהה עדיין חסר מספר');
    await row('r1').screenshot({ path: path.join(SHOTS, 'acc-row.png') });
  });
  await step('הרשאות: בלי כניסה ומקישור גובה — אי אפשר לשמור טלפון', async () => {
    const anon = await b.newContext(); const r = await anon.request.fetch(URL + '/api/accounts/' + SP + '/rec-phone', { method: 'POST', data: { key: 'r2', phone: PH }, headers: { 'Content-Type': 'application/json' } });
    assert.ok([401, 403].includes(r.status()), 'סטטוס ' + r.status()); await anon.close();
    assert.deepStrictEqual(errs, []);
  });
  console.log('   צילומים:', SHOTS);
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

// בדיקת קבלה: ״➕ הוסף לקוח ל…״ בכרטיסיית כל גובה באיסוף כללי — בעל התוכנה בלבד. באייפון, עם מנהל אחר וגובה בדפדפנים נפרדים.
// השלמה מהמאגר, ״שמור והוסף לקוח נוסף״, סדר לפי שעה, עדכון מיידי אצל הגובה ובסיכומים, PDF והיסטוריה, כפילות (ביטול / איחוד / העברה /
// נפרדת), איחוד עם גבייה שנאספה לא משנה את הנאסף, גבייה מיוחדת, לחיצה כפולה וניתוק, הרשאות בשרת ויומן.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8593, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-ca-')), SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-ca-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const OS = 'אושר', SH = 'שימרי', YA = 'יאיר';
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const mctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const m = await mctx.newPage(); m.on('pageerror', e => errs.push('בעלים: ' + e.message));
  await m.goto(URL + '/#/login'); await m.fill('input[name=u]', 'owner'); await m.fill('input[name=p]', 'Owner-pass-1'); await m.click('form button'); await m.waitForSelector('.kpis');
  const call = async (c, meth, u, body) => { const r = await c.request.fetch(URL + u, { method: meth, data: body, headers: { 'Content-Type': 'application/json' } }); return { ok: r.ok(), status: r.status(), j: await r.json().catch(() => ({})) }; };
  const api = async (meth, u, body) => { const r = await call(mctx, meth, u, body); if (!r.ok) throw new Error(u + ': ' + JSON.stringify(r.j)); return r.j; };
  const put = async (id, fn) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: 'put' + Math.random() }); };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), Y = new Date(Date.parse(DATE + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
  // אתמול: שימרי ויאיר עבדו (גובים פעילים) — היום אין להם לקוחות
  const WY = (await api('POST', '/api/accounts', { kind: 'work', date: Y, opId: 'y' })).id;
  await put(WY, d => { d.entries = [{ _k: 'y1', n: 'לקוח דמה אתמול', a: 100, c: SH, s: 'נאסף' }, { _k: 'y2', n: 'לקוח דמה אתמול 2', a: 100, c: YA, s: 'נאסף' }]; d.expenses = []; });
  const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' })).id;
  await put(W, d => { d.entries = [
    { _k: 'k1', n: 'רמי לוי דמה', p: '0521112233', a: 2000, t: '18:00', c: OS, s: '' },
    { _k: 'k2', n: 'נאסף דמה', p: '0524445566', a: 1000, t: '12:00', c: OS, s: 'נאסף' }]; d.expenses = [{ _k: 'x1', n: 'דלק', a: 50, c: OS }]; });
  await api('POST', '/api/docs/clients', { id: 'C1', data: { name: 'דקל אלגריסי', phone: '0527778899', created: '' }, opId: 'cl' });
  const tok = new globalThis.URL((await api('POST', '/api/clinks', { c: OS, perm: true })).url).searchParams.get('k');
  const gctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const g = await gctx.newPage(); g.on('pageerror', e => errs.push('גובה: ' + e.message));
  await g.goto(URL + '/coll.html?k=' + encodeURIComponent(tok)); await g.waitForSelector('.cp-row[data-k="k1"]');
  await m.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await m.waitForSelector(`[data-addc="${OS}"]`);
  const blk = (c) => m.locator(`section.cp-blk[data-c="${c}"]`);
  const sumOf = async () => ({ exp: await m.innerText('#cp-s-exp'), got: await m.innerText('#cp-s-got'), net: await m.innerText('#cp-s-net'), xp: await m.innerText('#cp-s-xp') });
  const acc = () => api('GET', '/api/accounts/' + W);
  const openFor = async (c) => { await m.locator(`[data-addc="${c}"]`).evaluate(el => el.click()); await m.waitForSelector('.ad-dlg'); };
  let S0;

  await step('כפתור ״➕ הוסף לקוח ל…״ מתחת לכותרת של כל גובה — גם לגובה בלי לקוחות היום; ״＋ הוסף לקוח להיום״ נשאר למעלה', async () => {
    for (const c of [OS, SH, YA]) { const t = await blk(c).locator('[data-addc]').innerText(); assert.strictEqual(t.trim(), '➕ הוסף לקוח ל' + c); }
    const pos = await blk(OS).evaluate(s => { const h = s.querySelector('.cp-bh').getBoundingClientRect().bottom, bt = s.querySelector('[data-addc]').getBoundingClientRect(), l = s.querySelector('.cp-list').getBoundingClientRect().top; return [bt.top >= h - 1, bt.bottom <= l + 1]; });
    assert.deepStrictEqual(pos, [true, true], 'בין הכותרת לרשימה');
    assert.ok(await m.locator('[data-addopen]').isVisible()); S0 = await sumOf();
    await blk(SH).screenshot({ path: path.join(SHOTS, 'empty-collector.png') });
  });
  await step('החלון: הגובה נבחר לפי הכרטיסייה; השלמה מהמאגר ממלאת שם וטלפון; כתובת, הערת מנהל, רגילה / מיוחדת; ״שמור והוסף לקוח נוסף״', async () => {
    await m.locator(`[data-addc="${OS}"]`).scrollIntoViewIfNeeded(); await m.evaluate(() => window.scrollBy(0, 150)); const y0 = await m.evaluate(() => window.scrollY);
    await openFor(OS); assert.strictEqual(await m.inputValue('#ad-c'), OS); assert.strictEqual(await m.innerText('#ad-cn'), OS);
    for (const id of ['#ad-n', '#ad-p', '#ad-a', '#ad-t', '#ad-addr', '#ad-mn', '#ad-save', '#ad-more', '#ad-cancel']) assert.ok(await m.locator(id).isVisible(), id);
    assert.strictEqual(await m.isChecked('input[name=ad-sp][value="0"]'), true);
    await m.locator('#ad-n').pressSequentially('דקל', { delay: 30 }); await m.waitForSelector('#ad-sug button'); await m.click('#ad-sug button');
    assert.strictEqual(await m.inputValue('#ad-n'), 'דקל אלגריסי'); assert.match(await m.inputValue('#ad-p'), /7778899/);
    await m.click('#ad-more'); assert.match(await m.innerText('#ad-err'), /כתוב סכום/); // סכום חובה
    await m.fill('#ad-a', '9100'); await m.fill('#ad-t', '0930'); assert.strictEqual(await m.inputValue('#ad-t'), '09:30'); await m.fill('#ad-addr', 'הרצל 10, חולון'); await m.fill('#ad-mn', 'להתקשר אליי לפני ההגעה ללקוח!');
    await m.screenshot({ path: path.join(SHOTS, 'dialog.png') });
    await m.click('#ad-more'); await m.waitForSelector('#ad-done:not([hidden])');
    assert.match(await m.innerText('#ad-done'), /דקל אלגריסי נוסף לגבייה של אושר · 9,100/); assert.strictEqual(await m.inputValue('#ad-n'), ''); assert.strictEqual(await m.inputValue('#ad-c'), OS, 'הגובה נשאר');
    await m.fill('#ad-n', 'לקוח ידני דמה'); await m.fill('#ad-a', '700'); await m.fill('#ad-t', '08:00'); await m.click('#ad-save'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    await m.waitForFunction(() => /לקוח ידני דמה/.test(document.querySelector('section.cp-blk[data-c="אושר"]')?.innerText || ''));
    await m.waitForTimeout(400); const y1 = await m.evaluate(() => window.scrollY); assert.ok(y0 > 100 && Math.abs(y1 - y0) < 60, `לא חזר לראש הדף (${y0} → ${y1})`);
  });
  await step('אצל המנהל: סדר לפי שעה, ״ממתין״, מספר לקוחות וסכומים מעודכנים — הנאסף, ההוצאות והנטו לא השתנו', async () => {
    const keys = await blk(OS).locator('.cp-row').evaluateAll(rs => rs.map(r => r.querySelector('.cp-n b').textContent.trim()));
    assert.deepStrictEqual(keys, ['לקוח ידני דמה', 'דקל אלגריסי', 'נאסף דמה', 'רמי לוי דמה']);
    assert.match(await blk(OS).locator('.cp-bh').innerText(), /4 לקוחות · נאסף 1,000 ₪ מתוך 12,800 ₪ · נשאר 11,800 ₪/);
    const S1 = await sumOf(); assert.strictEqual(S1.got, S0.got); assert.strictEqual(S1.net, S0.net); assert.strictEqual(S1.xp, S0.xp); assert.strictEqual(S1.exp, '12,800 ₪');
    const r = blk(OS).locator('.cp-row', { hasText: 'דקל אלגריסי' }); assert.match(await r.innerText(), /📍 הרצל 10, חולון/); assert.match(await r.innerText(), /ממתין/);
    assert.match(await r.locator('.mn-t').innerText(), /להתקשר אליי לפני ההגעה ללקוח!/);
  });
  await step('אצל הגובה (אושר) מיד, בלי רענון: שתי השורות לפי שעה, כתובת והערת מנהל באדום; ״סה״כ לגבייה״ ו״נשאר״ מעודכנים', async () => {
    await g.waitForFunction(() => /לקוח ידני דמה/.test(document.body.innerText) && /דקל אלגריסי/.test(document.body.innerText), null, { timeout: 8000 });
    const names = await g.locator('.cp-list .cp-row .cp-n b').evaluateAll(x => x.map(b => b.textContent.trim())); assert.deepStrictEqual(names.slice(0, 2), ['לקוח ידני דמה', 'דקל אלגריסי']);
    assert.strictEqual(await g.innerText('#cp-s-exp'), '12,800 ₪'); assert.strictEqual(await g.innerText('#cp-s-left'), '11,800 ₪');
    const row = g.locator('.cp-row', { hasText: 'דקל אלגריסי' }); assert.match(await row.innerText(), /הרצל 10/);
    assert.strictEqual(await row.locator('.mn-t').evaluate(el => getComputedStyle(el).color), 'rgb(255, 0, 0)');
    assert.strictEqual(await g.locator('[data-addc],[data-addopen]').count(), 0, 'לגובה אין כפתור הוספה');
    await row.screenshot({ path: path.join(SHOTS, 'collector-new-row.png') });
  });
  await step('PDF, ״היסטוריה״ של השורה ויומן: ההוספה רשומה עם המשתמש, הסכום והגובה', async () => {
    const html = await m.evaluate(async (id) => { const D = await import('/js/features/work-day-pdf.js'); const a = await (await fetch('/api/accounts/' + id)).json(); return D.dayReportHTML({ kind: 'work', date: a.date, entries: a.entries, expenses: a.expenses || [] }); }, W);
    assert.ok(html.includes('דקל אלגריסי') && html.includes('לקוח ידני דמה')); assert.ok(!html.includes('להתקשר אליי'), 'הערת המנהל לא ב-PDF');
    const k = (await acc()).entries.find(e => e.n === 'דקל אלגריסי')._k;
    await m.locator(`.cp-row[data-k="${k}"] [data-eh]`).evaluate(el => el.click()); await m.waitForFunction((k) => /נוסף לאיסוף אצל אושר/.test(document.querySelector(`.cp-row[data-k="${k}"] .cp-hist`)?.innerText || ''), k, { timeout: 8000 });
    assert.match(await m.innerText(`.cp-row[data-k="${k}"] .cp-hist`), /9,100 ₪ · 09:30 · הוסיף: בעל התוכנה/);
    const A = await api('GET', '/api/audit?limit=50'); assert.ok(A.some(x => x.action === 'הוספת לקוח לאיסוף' && x.user_name === 'בעל התוכנה' && /אושר · 9100 ₪/.test(x.note || '') && x.at > 0));
  });
  await step('כפילות: אותו לקוח לשימרי → התראה עם הגובה והסכום; ״ביטול״ לא מוסיף; ״איחוד״ מגדיל את הגבייה הקיימת בלי שורה נוספת', async () => {
    const n0 = (await acc()).entries.length;
    await openFor(SH); await m.fill('#ad-n', 'רמי לוי דמה'); await m.fill('#ad-p', '052-111-2233'); await m.fill('#ad-a', '500'); await m.click('#ad-save');
    await m.waitForSelector('.ad-dup'); const t = await m.innerText('.ad-dup'); assert.match(t, /רמי לוי דמה כבר בגבייה של היום/); assert.match(t, /אצל אושר · 2,000 ₪/);
    await m.click('.ad-dup [data-dx]'); assert.strictEqual(await m.locator('.ad-dup').count(), 0); assert.strictEqual((await acc()).entries.length, n0, 'ביטול — לא נוסף');
    await m.click('#ad-save'); await m.waitForSelector('.ad-dup'); await m.click('.ad-dup [data-dm]'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    const A = await acc(); assert.strictEqual(A.entries.length, n0); assert.strictEqual(A.entries.find(e => e._k === 'k1').a, 2500); assert.strictEqual(A.entries.find(e => e._k === 'k1').c, OS);
  });
  await step('כפילות: ״העברה לגובה הנוכחי״ מעבירה את הגבייה הקיימת (בלי שורה חדשה), ו״גבייה נפרדת״ מוסיפה שורה', async () => {
    const n0 = (await acc()).entries.length;
    await openFor(SH); await m.fill('#ad-n', 'רמי לוי דמה'); await m.fill('#ad-p', '0521112233'); await m.fill('#ad-a', '300'); await m.click('#ad-save'); await m.waitForSelector('.ad-dup');
    await m.click('.ad-dup [data-dv]'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    let A = await acc(); assert.strictEqual(A.entries.length, n0); const k1 = A.entries.find(e => e._k === 'k1'); assert.deepStrictEqual([k1.c, k1.a], [SH, 2500]);
    await m.waitForSelector(`section.cp-blk[data-c="${SH}"] .cp-row[data-k="k1"]`);
    await g.waitForSelector('.cp-row[data-k="k1"]', { state: 'detached', timeout: 8000 }); // יצא מהדף של אושר
    await openFor(YA); await m.fill('#ad-n', 'רמי לוי דמה'); await m.fill('#ad-p', '0521112233'); await m.fill('#ad-a', '300'); await m.click('#ad-save'); await m.waitForSelector('.ad-dup');
    await m.click('.ad-dup [data-ds]'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    A = await acc(); assert.strictEqual(A.entries.length, n0 + 1); assert.ok(A.entries.some(e => e.n === 'רמי לוי דמה' && e.c === YA && e.a === 300 && !e.s));
  });
  await step('איחוד עם גבייה שכבר ״נאסף״: הנאסף נשאר 1,000 (רק המתוכנן גדל), וגבייה שכבר נאסף בה כסף לא מועברת', async () => {
    const S1 = await sumOf();
    await openFor(SH); await m.fill('#ad-n', 'נאסף דמה'); await m.fill('#ad-p', '0524445566'); await m.fill('#ad-a', '400'); await m.click('#ad-save'); await m.waitForSelector('.ad-dup');
    assert.ok(await m.locator('.ad-dup [data-dv]').isDisabled(), 'העברה חסומה — כבר נאסף כסף');
    await m.click('.ad-dup [data-dm]'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    const e = (await acc()).entries.find(x => x._k === 'k2'); assert.deepStrictEqual([e.a, e.ga, e.s], [1400, 1000, 'נאסף']);
    await m.waitForFunction(() => /1,400/.test(document.querySelector('.cp-row[data-k="k2"]')?.innerText || ''));
    const S2 = await sumOf(); assert.strictEqual(S2.got, S1.got); assert.strictEqual(S2.net, S1.net);
  });
  await step('גבייה מיוחדת: נכנסת ל״גבייה מיוחדת״ אצל הגובה, לא ל״סה״כ לגבייה״', async () => {
    const e0 = await m.innerText('#cp-s-exp');
    await openFor(YA); await m.fill('#ad-n', 'מיוחדת ידנית דמה'); await m.fill('#ad-a', '650'); await m.check('input[name=ad-sp][value="1"]'); await m.click('#ad-save'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    await m.waitForFunction(() => /מיוחדת ידנית דמה/.test(document.querySelector('#cp-sp')?.innerText || '')); assert.strictEqual(await m.innerText('#cp-s-exp'), e0);
    const e = (await acc()).entries.find(x => x.n === 'מיוחדת ידנית דמה'); assert.strictEqual(e.sp, 1); assert.strictEqual(e.c, YA);
  });
  await step('לחיצה כפולה מהירה — שורה אחת; בלי חיבור — הודעה והפרטים נשארים, ואחרי החזרה נשמר פעם אחת', async () => {
    const n0 = (await acc()).entries.length;
    await openFor(YA); await m.fill('#ad-n', 'כפול דמה'); await m.fill('#ad-a', '111'); await m.locator('#ad-save').evaluate(el => { el.click(); el.click(); }); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    assert.strictEqual((await acc()).entries.filter(e => e.n === 'כפול דמה').length, 1);
    await openFor(YA); await m.fill('#ad-n', 'ניתוק דמה'); await m.fill('#ad-a', '222');
    await mctx.setOffline(true); await m.click('#ad-save'); await m.waitForSelector('#ad-err:not([hidden])'); assert.match(await m.innerText('#ad-err'), /אין חיבור/); assert.strictEqual(await m.inputValue('#ad-n'), 'ניתוק דמה');
    await mctx.setOffline(false); await m.click('#ad-save'); await m.waitForSelector('.ad-dlg', { state: 'detached' });
    assert.strictEqual((await acc()).entries.length, n0 + 2); assert.strictEqual((await acc()).entries.filter(e => e.n === 'ניתוק דמה').length, 1);
  });
  await step('הרשאות: מנהל שאינו בעל התוכנה — בלי כפתורים, והשרת חוסם (403); בלי כניסה — 401; ״הוספה של לקוח״ בתוכנה רק לבעלים', async () => {
    await api('POST', '/api/users', { username: 'mgr1', name: 'מנהל דמה', role: 'manager', password: 'Manager-pass-1' });
    const x = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const p = await x.newPage(); p.on('pageerror', e => errs.push('מנהל: ' + e.message));
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'mgr1'); await p.fill('input[name=p]', 'Manager-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    const me = await call(x, 'GET', '/api/me'); assert.strictEqual(me.j.can.addEntry, false); assert.strictEqual(me.j.can.finance, true);
    await p.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await p.waitForSelector(`section.cp-blk[data-c="${OS}"]`); await p.waitForTimeout(800);
    assert.strictEqual(await p.locator('[data-addc],[data-addopen]').count(), 0);
    const r = await call(x, 'POST', '/api/accounts/' + W + '/add-entry', { n: 'פריצה', a: 100, c: OS, opId: 'h1' }); assert.strictEqual(r.status, 403);
    await p.goto(URL + '/#/acc/' + W); await p.waitForSelector('.band'); assert.strictEqual(await p.locator('#addcl').count(), 0);
    const anon = await b.newContext(); assert.strictEqual((await call(anon, 'POST', '/api/accounts/' + W + '/add-entry', { n: 'פריצה', a: 100, c: OS, opId: 'h2' })).status, 401);
    assert.ok(!(await acc()).entries.some(e => e.n === 'פריצה')); await x.close(); await anon.close();
    await m.goto(URL + '/#/acc/' + W); await m.waitForSelector('#addcl'); // לבעלים — נשאר
    assert.deepStrictEqual(errs, []);
  });
  console.log('   צילומים:', SHOTS);
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

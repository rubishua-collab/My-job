// בדיקת קבלה v115: ״ניהול גובים בדף היומי״ (איסוף כללי) — אילו גובים בדף, הוספה, הסרה להיום / קבועה, הסתרה והחזרה, סדר בגרירה,
// תפריט ⋮ בכרטיסייה, התראה והעברת לקוחות שטרם נגבו לפני הסרה, סכומים מדויקים, הרשאות (בעל התוכנה בלבד), סנכרון בין מכשירים.
// נתונים בדויים בלבד. אייפון: בעל התוכנה בשני מכשירים, מנהל רגיל וגובה.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8599, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cg-')), SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cg-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const OS = 'אושר', SH = 'שימרי', YA = 'יאיר', O2 = 'אושר 2', AT = 'אתר', OLD = 'ותיק דמה';
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', BACKUP_AUTO: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const login = async (u, p, tag) => { const c = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const pg = await c.newPage(); pg.on('pageerror', e => errs.push(tag + ': ' + e.message));
    await pg.goto(URL + '/#/login'); await pg.fill('input[name=u]', u); await pg.fill('input[name=p]', p); await pg.click('form button'); await pg.waitForTimeout(1200); return { c, pg }; };
  const { c: mctx, pg: m } = await login('owner', 'Owner-pass-1', 'בעלים');
  const call = async (c, meth, u, body) => { const r = await c.request.fetch(URL + u, { method: meth, data: body, headers: { 'Content-Type': 'application/json' } }); return { ok: r.ok(), status: r.status(), j: await r.json().catch(() => ({})) }; };
  const api = async (meth, u, body) => { const r = await call(mctx, meth, u, body); if (!r.ok) throw new Error(u + ': ' + JSON.stringify(r.j)); return r.j; };
  const put = async (id, fn) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: 'put' + Math.random() }); };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), dd = (n) => new Date(Date.parse(DATE + 'T12:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const mk = async (date, entries, expenses = []) => { const id = (await api('POST', '/api/accounts', { kind: 'work', date, opId: 'w' + date + Math.random() })).id; await put(id, d => { d.entries = entries; d.expenses = expenses; }); return id; };
  await mk(dd(40), [{ _k: 'o1', n: 'ישן דמה', a: 100, c: OLD, s: 'נאסף' }]); // גובה ותיק — במאגר, אבל לא עבד לאחרונה
  await mk(dd(1), [OS, SH, YA, O2, AT].map((c, i) => ({ _k: 'y' + i, n: 'אתמול דמה ' + i, a: 100, c, s: 'נאסף' })));
  const W = await mk(DATE, [
    { _k: 'k1', n: 'פתוח דמה', a: 2000, t: '10:00', c: OS, s: '' },
    { _k: 'k2', n: 'נאסף דמה', a: 1000, t: '11:00', c: OS, s: 'נאסף' },
    { _k: 'k3', n: 'חלקי דמה', a: 800, t: '12:00', c: YA, s: 'נאסף', ga: 300 },
    { _k: 'k4', n: 'פתוח יאיר דמה', a: 500, t: '13:00', c: YA, s: '' },
  ], [{ _k: 'x1', n: 'דלק', a: 50, c: OS }]);
  const acc = () => api('GET', '/api/accounts/' + W);
  const cards = (p) => p.locator('section.cp-blk').evaluateAll(xs => xs.map(x => x.dataset.c));
  const sums = async (p) => ({ exp: await p.innerText('#cp-s-exp'), got: await p.innerText('#cp-s-got'), left: await p.innerText('#cp-s-left'), xp: await p.innerText('#cp-s-xp'), net: await p.innerText('#cp-s-net') });
  const open = async (p) => { await p.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await p.waitForSelector(`section.cp-blk[data-c="${OS}"]`); await p.waitForTimeout(700); };
  let S0;

  await step('הדף נקי: ״אושר 2״ ו״אתר״ לא מופיעים, וגם לא גובה ותיק שלא עבד לאחרונה; הגובים של הדף מופיעים (גם בלי לקוחות היום); נשמר במסד', async () => {
    await open(m); const L = await cards(m);
    for (const c of [OS, SH, YA]) assert.ok(L.includes(c), c + ' ' + L); for (const c of [O2, AT, OLD]) assert.ok(!L.includes(c), c + ' ' + L);
    const cfg = await api('GET', '/api/coll-page/cfg?date=' + DATE); assert.deepStrictEqual(cfg.list.slice().sort(), [OS, SH, YA].sort()); assert.ok(cfg.all.includes(O2) && cfg.all.includes(OLD), 'נשארו במאגר');
    S0 = await sums(m); assert.ok(await m.locator('[data-cfgopen]').isVisible());
    await m.screenshot({ path: path.join(SHOTS, 'page-clean.png') });
  });
  await step('ניהול גובים: הוספת גובה קיים (ותיק) — מופיע בדף מיד, ובמכשיר השני בלי רענון', async () => {
    const { c: c2, pg: m2 } = await login('owner', 'Owner-pass-1', 'בעלים 2'); await open(m2);
    await m.click('[data-cfgopen]'); await m.waitForSelector('.cg-dlg'); await m.selectOption('#cg-add', OLD); await m.click('#cg-addb');
    await m.waitForSelector(`.cg-i[data-c="${OLD}"]`); await m.screenshot({ path: path.join(SHOTS, 'manage.png') });
    await m.click('#cg-close'); await m.waitForSelector(`section.cp-blk[data-c="${OLD}"]`);
    await m2.waitForSelector(`section.cp-blk[data-c="${OLD}"]`, { timeout: 8000 }); await c2.close();
  });
  await step('סדר בגרירה (☰): ״ותיק״ עובר לראש הרשימה — בדף, אחרי רענון, ובמסד; וחצים ▲▼', async () => {
    await m.click('[data-cfgopen]'); await m.waitForSelector('.cg-dlg');
    const h = m.locator(`.cg-i[data-c="${OLD}"] .cg-h`), first = m.locator('.cg-i').first();
    const hb = await h.boundingBox(), fb = await first.boundingBox();
    await m.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await m.mouse.down();
    for (let i = 1; i <= 8; i++) await m.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - i * ((hb.y - fb.y + 10) / 8));
    await m.mouse.up(); await m.waitForFunction((c) => document.querySelector('.cg-i')?.dataset.c === c, OLD);
    await m.waitForTimeout(600); assert.strictEqual((await api('GET', '/api/coll-page/cfg?date=' + DATE)).list[0], OLD);
    await m.locator(`.cg-i[data-c="${OLD}"] [data-mv="down"]`).click(); await m.waitForFunction((c) => document.querySelectorAll('.cg-i')[1]?.dataset.c === c, OLD);
    await m.click('#cg-close'); assert.strictEqual((await cards(m))[1], OLD);
    await open(m); assert.strictEqual((await cards(m))[1], OLD);
  });
  await step('⋮ בכרטיסייה ״הסתרה להיום בלבד״ (שימרי, בלי לקוחות) — נעלם בלי קפיצה לראש הדף, ונשאר בדף של מחר; ״החזר להיום״ מחזיר', async () => {
    await m.locator(`section.cp-blk[data-c="${SH}"] [data-cmenu]`).scrollIntoViewIfNeeded(); await m.evaluate(() => window.scrollBy(0, 100)); const y0 = await m.evaluate(() => scrollY);
    await m.locator(`section.cp-blk[data-c="${SH}"] [data-cmenu]`).evaluate(x => x.click()); await m.waitForSelector('.cp-cm');
    await m.locator(`section.cp-blk[data-c="${SH}"]`).screenshot({ path: path.join(SHOTS, 'card-menu.png') });
    await m.locator('.cp-cm [data-cm="hide"]').evaluate(x => x.click()); await m.waitForSelector('.cg-dlg'); assert.match(await m.innerText('.cg-dlg'), /אין לשימרי היום לקוחות/);
    await m.click('#cg-go'); await m.waitForSelector(`section.cp-blk[data-c="${SH}"]`, { state: 'detached' });
    assert.ok(Math.abs((await m.evaluate(() => scrollY)) - y0) < 400, 'לא קפץ לראש הדף');
    const tm = new Date(Date.parse(DATE + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
    const C = await api('GET', '/api/coll-page/cfg?date=' + DATE), T = await api('GET', '/api/coll-page/cfg?date=' + tm);
    assert.ok(C.list.includes(SH) && C.hidden.length === 1 && T.hidden.length === 0);
    await m.click('[data-cfgopen]'); await m.waitForSelector(`.cg-i.off[data-c="${SH}"]`); await m.locator(`.cg-i[data-c="${SH}"] [data-hide="0"]`).click();
    await m.waitForSelector(`.cg-i[data-c="${SH}"]:not(.off)`); await m.click('#cg-close'); await m.waitForSelector(`section.cp-blk[data-c="${SH}"]`);
  });
  await step('הסרה קבועה של גובה עם כסף (אושר): התראה עם הלקוחות, הגביות וההוצאות; העברת מי שטרם נגבה לשימרי; הנאסף וההוצאה נשארים אצל אושר; הסכומים לא השתנו', async () => {
    await m.locator(`section.cp-blk[data-c="${OS}"] [data-cmenu]`).evaluate(x => x.click()); await m.locator('.cp-cm [data-cm="remove"]').evaluate(x => x.click());
    await m.waitForSelector('.cg-warn'); const t = await m.innerText('.cg-warn');
    assert.match(t, /לקוח אחד שטרם נגבה \(2,000 ₪\)/); assert.match(t, /גבייה אחת שבוצעה \(1,000 ₪\)/); assert.match(t, /הוצאה אחת \(50 ₪\)/);
    await m.screenshot({ path: path.join(SHOTS, 'remove-warn.png') });
    await m.click('#cg-mvgo'); assert.match(await m.innerText('.cg-dlg .mn-err'), /בחר לאיזה גובה/);
    await m.selectOption('#cg-to', SH); await m.click('#cg-mvgo'); await m.waitForSelector('.cg-dlg', { state: 'detached' });
    const A = await acc(); assert.strictEqual(A.entries.find(e => e._k === 'k1').c, SH); assert.strictEqual(A.entries.find(e => e._k === 'k2').c, OS); assert.strictEqual(A.expenses[0].c, OS);
    await m.waitForSelector(`section.cp-blk[data-c="${SH}"] .cp-row[data-k="k1"]`);
    const tag = await m.locator(`section.cp-blk[data-c="${OS}"] .cp-cfgtag`).innerText(); assert.match(tag, /לא ברשימת הדף — מוצג כי יש לו היום/);
    assert.deepStrictEqual(await sums(m), S0);
    assert.ok(!(await api('GET', '/api/coll-page/cfg?date=' + DATE)).list.includes(OS));
  });
  await step('⋮ ״העברת כל הלקוחות לגובה אחר״ (יאיר): חלקי — 300 נשארים אצל יאיר כ״נאסף״, 500 עוברים; פתוח עובר; הסכומים לא השתנו', async () => {
    await m.locator(`section.cp-blk[data-c="${YA}"] [data-cmenu]`).evaluate(x => x.click()); await m.locator('.cp-cm [data-cm="moveall"]').evaluate(x => x.click());
    await m.waitForSelector('.cg-dlg'); assert.match(await m.innerText('.cg-dlg'), /2 לקוחות שטרם נגבו \(1,000 ₪\)/);
    await m.selectOption('#cg-to', OLD); await m.click('#cg-go'); await m.waitForSelector('.cg-dlg', { state: 'detached' });
    const A = await acc(); const k3 = A.entries.find(e => e._k === 'k3'), split = A.entries.find(e => e.n === 'חלקי דמה' && e.c === YA);
    assert.deepStrictEqual([k3.c, k3.a, k3.s || ''], [OLD, 500, '']); assert.deepStrictEqual([split.a, split.s], [300, 'נאסף']);
    assert.strictEqual(A.entries.find(e => e._k === 'k4').c, OLD);
    await m.waitForFunction(() => /הועברו|עברו מ/.test(document.body.innerText)); assert.deepStrictEqual(await sums(m), S0);
    const H = await api('GET', '/api/audit?limit=20'); assert.ok(H.some(x => x.action === 'העברת כל הלקוחות לגובה אחר'));
  });
  await step('קבוע: אחרי רענון, כניסה מחדש ויום אחר — אושר לא חוזר (חוץ מהיום, כי יש לו כסף); גובה חדש במאגר לא נוסף לדף אוטומטית', async () => {
    await open(m); assert.ok((await cards(m)).includes(OS));
    const tm = new Date(Date.parse(DATE + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10); assert.ok(!(await api('GET', '/api/coll-page/cfg?date=' + tm)).list.includes(OS));
    await mk(dd(2), [{ _k: 'n1', n: 'חדש דמה', a: 100, c: 'גובה חדש דמה', s: '' }]);
    assert.ok(!(await api('GET', '/api/coll-page/cfg?date=' + DATE)).list.includes('גובה חדש דמה')); await open(m); assert.ok(!(await cards(m)).includes('גובה חדש דמה'));
  });
  await step('הרשאות: מנהל רגיל — רואה את הסדר אבל בלי ⚙ ובלי ⋮; השרת חוסם שינוי (גם דרך הנתיב הכללי); בלי כניסה — 401; גובה — בלי ⋮', async () => {
    await api('POST', '/api/users', { username: 'mgr1', name: 'מנהל דמה', role: 'manager', password: 'Manager-pass-1' });
    await api('POST', '/api/users', { username: 'col1', name: 'שימרי משתמש', role: 'collector', collector_name: SH, password: 'Coll-pass-12' });
    const { c: x, pg: p } = await login('mgr1', 'Manager-pass-1', 'מנהל'); await open(p);
    assert.strictEqual(await p.locator('[data-cfgopen],[data-cmenu]').count(), 0);
    assert.strictEqual((await call(x, 'POST', '/api/coll-page/cfg', { op: 'add', c: O2, date: DATE, opId: 'h1' })).status, 403);
    assert.strictEqual((await call(x, 'PUT', '/api/docs/settings/coll_page', { data: { list: [O2] }, opId: 'h2' })).status, 403);
    assert.strictEqual((await call(x, 'POST', '/api/docs/settings', { id: 'coll_page', data: { list: [O2] }, opId: 'h3' })).status, 403);
    assert.strictEqual((await call(x, 'POST', '/api/accounts/' + W + '/move-all', { from: SH, to: YA, opId: 'h4' })).status, 403);
    const anon = await b.newContext(); assert.strictEqual((await call(anon, 'POST', '/api/coll-page/cfg', { op: 'add', c: O2, opId: 'h5' })).status, 401); await anon.close();
    assert.ok(!(await api('GET', '/api/coll-page/cfg?date=' + DATE)).list.includes(O2));
    const { c: g, pg: gp } = await login('col1', 'Coll-pass-12', 'גובה'); await gp.goto(URL + '/coll.html'); await gp.waitForTimeout(2500);
    assert.strictEqual(await gp.locator('[data-cfgopen],[data-cmenu]').count(), 0);
    await x.close(); await g.close();
  });
  await step('בלי שגיאות דף', async () => { assert.deepStrictEqual(errs, []); });
  console.log('   צילומים:', SHOTS);
  await b.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

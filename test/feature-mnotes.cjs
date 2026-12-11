// בדיקת קבלה: ״הערות מנהל״ בדף הגבייה — מנהל (מחובר) וגובים (קישור אישי, דפדפן נפרד), באייפון.
// הוספה / עריכה / מחיקה, עיצוב (אדום בוהק, 800, 18px), סנכרון מיידי בלי רענון, ״קראתי והבנתי״ ואיפוס בעריכה, העברה לגובה אחר,
// הרשאות בשרת, משך (היום / קבועה / עד תאריך), גבייה מיוחדת, ״נאסף״ בלי עמעום וקו, שגיאת שמירה ששומרת את הטקסט, ובלי דליפה ל-PDF.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8591, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-mn-')), SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-mn-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const GB = 'גבסו', OS = 'אושר', TXT = 'להתקשר אליי לפני ההגעה ללקוח!';
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const mctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); // מנהל
  const m = await mctx.newPage(); const errs = []; m.on('pageerror', e => errs.push('מנהל: ' + e.message)); m.on('dialog', d => d.accept());
  await m.goto(URL + '/#/login'); await m.fill('input[name=u]', 'owner'); await m.fill('input[name=p]', 'Owner-pass-1'); await m.click('form button'); await m.waitForSelector('.kpis');
  const call = async (c, meth, u, body) => { const r = await c.request.fetch(URL + u, { method: meth, data: body, headers: { 'Content-Type': 'application/json' } }); return { ok: r.ok(), status: r.status(), j: await r.json().catch(() => ({})) }; };
  const api = async (meth, u, body) => { const r = await call(mctx, meth, u, body); if (!r.ok) throw new Error(u + ': ' + JSON.stringify(r.j)); return r.j; };
  const put = async (id, fn) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: 'put' + Math.random() }); };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), TOM = new Date(Date.parse(DATE + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk' })).id;
  await put(W, d => { d.entries = [
    { _k: 'k1', n: 'דקל אלגריסי', p: '0521234567', a: 9100, t: '16:00', c: GB, s: '' },
    { _k: 'k2', n: 'לקוח דמה של אושר', p: '0527654321', a: 500, t: '18:00', c: OS, s: '' },
    { _k: 'k3', n: 'מיוחדת דמה', p: '0529998877', a: 700, t: '17:00', c: GB, s: '', sp: 1 },
    { _k: 'k4', n: 'לקוח דמה נוסף', a: 300, t: '19:00', c: GB, s: '' }]; d.expenses = []; });
  const tokOf = async (c) => { const u = (await api('POST', '/api/clinks', { c, perm: true })).url; return new globalThis.URL(u).searchParams.get('k'); };
  const TG = await tokOf(GB), TO = await tokOf(OS);
  const gctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }), octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); // גובים — בלי כניסה, דפדפן נפרד
  const g = await gctx.newPage(), o = await octx.newPage(); g.on('pageerror', e => errs.push('גבסו: ' + e.message)); o.on('pageerror', e => errs.push('אושר: ' + e.message));
  await g.goto(URL + '/coll.html?k=' + encodeURIComponent(TG)); await g.waitForSelector('.cp-row[data-k="k1"]');
  await o.goto(URL + '/coll.html?k=' + encodeURIComponent(TO)); await o.waitForSelector('.cp-row[data-k="k2"]');
  await m.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await m.waitForSelector('.cp-row[data-k="k1"] [data-mnadd]');
  const box = (p, k) => p.locator(`.cp-row[data-k="${k}"] .mn-box`);
  const style = async (p, k) => { for (let i = 0; ; i++) { const S = await style1(p, k).catch(() => null); if ((S && S.color) || i > 15) return S; await p.waitForTimeout(200); } };
  const style1 = (p, k) => box(p, k).first().locator('.mn-t').evaluate(el => { const s = getComputedStyle(el), bx = getComputedStyle(el.closest('.mn-box')), row = el.closest('.cp-row'); let op = 1; for (let x = el; x; x = x.parentElement) op *= +getComputedStyle(x).opacity; return { color: s.color, w: s.fontWeight, fs: parseFloat(s.fontSize), deco: s.textDecorationLine, ws: s.whiteSpace, bg: bx.backgroundColor, border: bx.borderTopColor, radius: parseFloat(bx.borderTopLeftRadius), dir: s.direction, op, text: el.textContent }; });
  const red = (S) => { assert.strictEqual(S.color, 'rgb(255, 0, 0)'); assert.strictEqual(S.w, '800'); assert.strictEqual(S.fs, 14, 'גודל כמו שורת ההערה ' + S.fs); assert.strictEqual(S.deco, 'none'); assert.strictEqual(S.bg, 'rgba(0, 0, 0, 0)', 'בלי רקע ורוד'); assert.notStrictEqual(S.border, 'rgb(255, 0, 0)', 'בלי מסגרת'); assert.strictEqual(S.dir, 'rtl'); assert.strictEqual(S.op, 1, 'בלי עמעום'); assert.strictEqual(S.ws, 'pre-wrap'); };
  // פעולות ההערה — בלחיצה על השורה (חלון קטן)
  const dlg = async (p, sel) => { for (let i = 0; i < 20 && !(await p.$('.mn-dlg')); i++) { await p.locator(sel).first().evaluate(el => el.click()).catch(() => {}); await p.waitForSelector('.mn-dlg', { timeout: 700 }).catch(() => {}); } await p.waitForSelector('.mn-dlg'); return p.innerText('.mn-dlg'); }; // הדף מתעדכן חי — לחיצה על שורה שהוחלפה באותו רגע חוזרת
  const shut = async (p) => { await p.click('#mn-cl'); await p.waitForSelector('.mn-dlg', { state: 'detached' }); };
  const act = async (p, sel, btn) => { await dlg(p, sel); await p.click('.mn-dlg ' + btn); };
  const info = async (p, sel) => { const t = await dlg(p, sel); await shut(p); return t; };
  let N1;

  await step('בלי הערה — אין שטח ריק; ״📝 הוסף הערה״ ליד ״ערוך גבייה״, ״היסטוריה״ ו״העבר לגובה אחר״ (מנהל בלבד)', async () => {
    assert.strictEqual(await m.locator('.mn-box').count(), 0); assert.strictEqual(await g.locator('.mn-box').count(), 0);
    const acts = await m.locator('.cp-row[data-k="k1"] .cp-acts').innerText(); assert.match(acts, /📝 הוסף הערה/); assert.match(acts, /ערוך גבייה/); assert.match(acts, /היסטוריה/); assert.match(acts, /העבר לגובה אחר/);
    assert.strictEqual(await g.locator('[data-mnadd]').count(), 0, 'לגובה אין כפתור הוספה');
  });
  await step('הוספה (חלון: שם הלקוח, כמה שורות, ״להיום בלבד״ כברירת מחדל) → מיד אצל המנהל, באותו מקום בדף, אדום בוהק ומודגש', async () => {
    await m.locator('.cp-row[data-k="k1"] [data-mnadd]').scrollIntoViewIfNeeded(); await m.evaluate(() => window.scrollBy(0, 60)); const y0 = await m.evaluate(() => window.scrollY);
    await m.locator('.cp-row[data-k="k1"] [data-mnadd]').evaluate(el => el.click()); // בלי גלילה אוטומטית של הבדיקה await m.waitForSelector('.mn-dlg');
    assert.match(await m.innerText('.mn-dlg .mn-sub'), /דקל אלגריסי/); assert.strictEqual(await m.isChecked('input[name=mn-dur][value=today]'), true);
    await m.click('#mn-save'); assert.match(await m.innerText('#mn-err'), /כתוב את ההערה/); // ריק — לא נשמר
    await m.fill('#mn-in', TXT + '\nשורה שנייה של ההערה'); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    await box(m, 'k1').waitFor(); const S = await style(m, 'k1'); red(S); assert.strictEqual(S.text, TXT + '\nשורה שנייה של ההערה', 'כל הטקסט, כולל שורה שנייה');
    assert.ok(!/⚠️|הערת מנהל/.test(await box(m, 'k1').innerText()), 'בלי סמל וכותרת'); assert.match(await info(m, '.cp-row[data-k="k1"] .mn-box'), /ממתין לקריאה של גבסו/);
    await m.waitForTimeout(600); const y1 = await m.evaluate(() => window.scrollY); assert.ok(y0 > 100 && Math.abs(y1 - y0) < 40, `לא חזר לראש הדף (${y0} → ${y1})`);
    // מתחת לפרטי הלקוח ומעל כפתורי הפעולות
    const pos = await m.locator('.cp-row[data-k="k1"]').evaluate(r => { const n = r.querySelector('.cp-n b').getBoundingClientRect(), x = r.querySelector('.mn-box').getBoundingClientRect(), ph = r.querySelector('.cp-n a').getBoundingClientRect().top; return [Math.abs(x.top - n.bottom) < 6, x.bottom <= ph + 1, Math.abs(x.right - n.right) < 2]; }); assert.deepStrictEqual(pos, [true, true, true], 'מתחת לשם, מעל הטלפון, מיושר לימין');
    N1 = (await api('GET', '/api/mnotes?date=' + DATE)).notes[0]; assert.strictEqual(N1.rk, 'k1'); assert.strictEqual(N1.dur, 'today'); assert.strictEqual(N1.ph, '972521234567');
    await m.locator('.cp-row[data-k="k1"]').screenshot({ path: path.join(SHOTS, 'manager-row.png') });
  });
  await step('סנכרון: מופיע מיד בדף של גבסו בלי רענון (אדום בוהק) — ולא אצל אושר', async () => {
    await box(g, 'k1').waitFor({ timeout: 8000 }); red(await style(g, 'k1'));
    assert.match(await box(g, 'k1').innerText(), /לחץ לאישור קריאה/);
    await o.waitForTimeout(800); assert.strictEqual(await o.locator('.mn-box').count(), 0, 'אושר לא רואה');
    await g.locator('.cp-row[data-k="k1"]').screenshot({ path: path.join(SHOTS, 'collector-row.png') });
  });
  await step('״✓ קראתי והבנתי״ אצל הגובה → אצל המנהל מיד: מי קרא ומתי; ההערה נשארת גלויה', async () => {
    await act(g, '.cp-row[data-k="k1"] .mn-box', '[data-mnack]'); await g.waitForSelector('.cp-row[data-k="k1"] .mn-mk.ok');
    assert.match(await info(g, '.cp-row[data-k="k1"] .mn-box'), /קראת ואישרת/); assert.ok(await box(g, 'k1').isVisible());
    await m.waitForSelector('.cp-row[data-k="k1"] .mn-mk.ok', { timeout: 8000 }); assert.match(await info(m, '.cp-row[data-k="k1"] .mn-box'), /נקרא ע״י גבסו/);
    const n = (await api('GET', '/api/mnotes?date=' + DATE)).notes[0]; assert.ok(n.acks['גבסו'] && n.acks['גבסו'].at > 0);
  });
  await step('״נאסף״, שינוי שעה וגבייה חלקית — ההערה נשארת, בלי קו ובלי עמעום, והסכומים לא השתנו בגלל ההערה', async () => {
    await g.click('.cp-row[data-k="k1"] [data-ck]'); await g.waitForSelector('.cp-row[data-k="k1"].got'); red(await style(g, 'k1'));
    await m.waitForSelector('.cp-row[data-k="k1"].got', { timeout: 8000 }); red(await style(m, 'k1'));
    await put(W, d => { const e = d.entries.find(x => x._k === 'k1'); e.t = '16:30'; e.ga = 5000; });
    await g.waitForFunction(() => /16:30/.test(document.querySelector('.cp-row[data-k="k1"]')?.innerText || ''), null, { timeout: 8000 });
    assert.ok(await box(g, 'k1').isVisible()); const a = await api('GET', '/api/accounts/' + W), e = a.entries.find(x => x._k === 'k1');
    assert.deepStrictEqual([e.a, e.ga, e.s], [9100, 5000, 'נאסף']); assert.ok(!JSON.stringify(a).includes(TXT), 'ההערה לא נשמרת בתוך רשימת הגבייה');
  });
  await step('עריכה של המנהל → הטקסט החדש אצל הגובה מיד, ואישור הקריאה מתאפס (״קראתי והבנתי״ שוב)', async () => {
    await act(m, '.cp-row[data-k="k1"] .mn-box', '[data-mnedit]'); await m.waitForSelector('#mn-in'); assert.strictEqual(await m.inputValue('#mn-in'), TXT + '\nשורה שנייה של ההערה');
    await m.fill('#mn-in', TXT + ' (עודכן)'); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    await m.waitForFunction(() => /\(עודכן\)/.test(document.querySelector('.cp-row[data-k="k1"] .mn-t')?.textContent || '') && !document.querySelector('.cp-row[data-k="k1"] .mn-mk.ok')); assert.match(await info(m, '.cp-row[data-k="k1"] .mn-box'), /ממתין לקריאה/);
    await g.waitForFunction(() => /\(עודכן\)/.test(document.querySelector('.cp-row[data-k="k1"] .mn-t')?.textContent || ''), null, { timeout: 8000 });
    await g.waitForFunction(() => /לחץ לאישור קריאה/.test(document.querySelector('.cp-row[data-k="k1"] .mn-box')?.innerText || ''), null, { timeout: 8000 }); assert.strictEqual(await g.locator('.cp-row[data-k="k1"] .mn-box').count(), 1, 'פעם אחת');
  });
  await step('הרשאות בשרת: בלי כניסה / מקישור גובה אי אפשר לכתוב, לערוך, למחוק או לראות את כל ההערות; אישור רק להערה של לקוח שלו', async () => {
    const anon = await b.newContext();
    assert.strictEqual((await call(anon, 'POST', '/api/mnotes', { text: 'x', row: { _k: 'k2', n: 'x' } })).status, 401);
    assert.strictEqual((await call(anon, 'GET', '/api/mnotes?date=' + DATE)).status, 401);
    assert.strictEqual((await call(anon, 'DELETE', '/api/mnotes/' + N1.id)).status, 401);
    assert.strictEqual((await call(anon, 'POST', '/api/public/coll/' + TO + '/mnote/' + N1.id + '/ack', {})).status, 403, 'אושר לא יכול לאשר הערה של לקוח של גבסו');
    assert.strictEqual((await call(anon, 'POST', '/api/docs/mnotes', { data: {} })).status, 401);
    await anon.close();
    const pubO = await call(octx, 'GET', '/api/public/coll/' + TO); assert.ok(!JSON.stringify(pubO.j).includes('עודכן'), 'בנתוני אושר אין את ההערה');
  });
  await step('העברת הלקוח לאושר: ההערה עוברת איתו (מופיעה אצל אושר), וגבסו כבר לא רואה אותה', async () => {
    await put(W, d => { d.entries.find(x => x._k === 'k1').c = OS; });
    await o.waitForSelector('.cp-row[data-k="k1"] .mn-box', { timeout: 8000 }); red(await style(o, 'k1'));
    await g.waitForSelector('.cp-row[data-k="k1"]', { state: 'detached', timeout: 8000 }); assert.ok(!(await g.content()).includes('עודכן'));
    await m.waitForFunction(() => document.querySelector('.cp-row[data-k="k1"] .mn-box')?.dataset.mnc === 'אושר', null, { timeout: 8000 }); assert.match(await info(m, '.cp-row[data-k="k1"] .mn-box'), /ממתין לקריאה של אושר/);
    await act(o, '.cp-row[data-k="k1"] .mn-box', '[data-mnack]'); await m.waitForSelector('.cp-row[data-k="k1"] .mn-mk.ok', { timeout: 8000 }); assert.match(await info(m, '.cp-row[data-k="k1"] .mn-box'), /נקרא ע״י אושר/);
  });
  await step('משך: ״קבועה״ (לפי הלקוח — מופיעה גם מחר), ״עד תאריך״, ו״להיום בלבד״ לא מופיעה מחר', async () => {
    await m.click('.cp-row[data-k="k2"] [data-mnadd]'); await m.waitForSelector('.mn-dlg'); await m.fill('#mn-in', 'הערה קבועה ללקוח'); await m.check('input[name=mn-dur][value=perm]'); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    await m.click('.cp-row[data-k="k4"] [data-mnadd]'); await m.waitForSelector('.mn-dlg'); await m.fill('#mn-in', 'עד מחר'); await m.check('input[name=mn-dur][value=until]'); await m.click('#mn-save');
    assert.match(await m.innerText('#mn-err'), /בחר תאריך סיום/); await m.fill('#mn-until', TOM); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    await o.waitForFunction(() => /הערה קבועה ללקוח/.test(document.querySelector('.cp-row[data-k="k2"] .mn-box')?.innerText || ''), null, { timeout: 8000 });
    const tom = (await api('GET', '/api/mnotes?date=' + TOM)).notes.map(n => n.text).sort();
    assert.deepStrictEqual(tom, ['הערה קבועה ללקוח', 'עד מחר']);
    // קבועה = לפי הלקוח: רשימה של מחר עם אותו לקוח (שורה חדשה, מזהה אחר) — ההערה מופיעה
    const W2 = (await api('POST', '/api/accounts', { kind: 'work', date: TOM, opId: 'mk2' })).id;
    await put(W2, d => { d.entries = [{ _k: 'z1', n: 'לקוח דמה של אושר', p: '052-765-4321', a: 500, t: '10:00', c: GB, s: '' }]; d.expenses = []; });
    const p2 = await mctx.newPage(); await p2.goto(URL + '/coll.html?all=' + encodeURIComponent(W2)); await p2.waitForSelector('.cp-row[data-k="z1"] .mn-box');
    assert.match(await p2.innerText('.cp-row[data-k="z1"] .mn-box'), /הערה קבועה ללקוח/); assert.match(await info(p2, '.cp-row[data-k="z1"] .mn-box'), /הערת מנהל\s*קבועה/); await p2.close();
  });
  await step('גבייה מיוחדת: הערה על שורה מיוחדת — אצל המנהל ואצל הגובה', async () => {
    await m.locator('.cp-row[data-k="k3"] [data-mnadd]').click(); await m.waitForSelector('.mn-dlg'); await m.fill('#mn-in', 'גבייה מיוחדת — לבקש קבלה'); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    await box(m, 'k3').waitFor(); await g.waitForSelector('#cp-sp .cp-row[data-k="k3"] .mn-box', { timeout: 8000 }); red(await style(g, 'k3'));
  });
  await step('שגיאה בשמירה (בלי חיבור): הודעה ברורה והטקסט נשאר בחלון; אחרי שהחיבור חוזר — נשמר פעם אחת', async () => {
    await m.click('.cp-row[data-k="k4"] [data-mnadd]'); await m.waitForSelector('.mn-dlg'); await m.fill('#mn-in', 'טקסט שלא יאבד');
    await mctx.setOffline(true); await m.click('#mn-save'); await m.waitForSelector('#mn-err:not([hidden])');
    assert.match(await m.innerText('#mn-err'), /אין חיבור/); assert.strictEqual(await m.inputValue('#mn-in'), 'טקסט שלא יאבד');
    await mctx.setOffline(false); await m.click('#mn-save'); await m.waitForSelector('.mn-dlg', { state: 'detached' });
    const L = (await api('GET', '/api/mnotes?date=' + DATE)).notes.filter(n => n.text === 'טקסט שלא יאבד'); assert.strictEqual(L.length, 1);
  });
  await step('מחיקה של המנהל → נעלמת מיד אצל המנהל ואצל הגובה', async () => {
    const before = await box(m, 'k1').count(); assert.strictEqual(before, 1);
    await act(m, '.cp-row[data-k="k1"] .mn-box', '[data-mndel]');
    await m.waitForSelector('.cp-row[data-k="k1"] .mn-box', { state: 'detached', timeout: 8000 });
    await o.waitForSelector('.cp-row[data-k="k1"] .mn-box', { state: 'detached', timeout: 8000 });
    assert.ok(!(await api('GET', '/api/mnotes?date=' + DATE)).notes.some(n => n.id === N1.id));
  });
  await step('מסך ״איסוף יום״ בתוכנה (מנהל): ההערות באדום, כפתור ״📝 הוסף הערה״, הוספה מתעדכנת מיד', async () => {
    await m.goto(URL + '/#/acc/' + W); await m.waitForSelector('[data-row="k2"] .mn-box');
    const S = await m.locator('[data-row="k2"] .mn-t').evaluate(el => { const s = getComputedStyle(el); return [s.color, s.fontWeight, parseFloat(s.fontSize)]; }); assert.deepStrictEqual(S.slice(0, 2), ['rgb(255, 0, 0)', '800']); assert.strictEqual(S[2], 14);
    assert.strictEqual(await m.locator('[data-row="k2"] .mnwrap').evaluate(el => getComputedStyle(el).gridColumnStart), '2', 'באותה עמודה כמו ״✎״');
    assert.match(await info(m, '[data-row="k2"] .mn-box'), /עריכה[\s\S]*מחיקה/);
    await m.click('[data-row="k4"] [data-mnadd]'); await m.waitForSelector('.mn-dlg'); await m.fill('#mn-in', 'מהמסך בתוכנה'); await m.click('#mn-save');
    await m.waitForFunction(() => /מהמסך בתוכנה/.test(document.querySelector('[data-row="k4"]')?.innerText || ''), null, { timeout: 8000 });
    await g.waitForFunction(() => /מהמסך בתוכנה/.test(document.querySelector('.cp-row[data-k="k4"]')?.innerText || ''), null, { timeout: 8000 });
  });
  await step('ההערות לא נכנסות לקובצי PDF / הודעות: לא בדוח איסוף היום ולא בנתוני רשימת הגבייה', async () => {
    const html = await m.evaluate(async (id) => { const D = await import('/js/features/work-day-pdf.js'); const a = await (await fetch('/api/accounts/' + id)).json(); return D.dayReportHTML({ kind: 'work', date: a.date, entries: a.entries, expenses: a.expenses || [] }); }, W);
    for (const t of ['הערה קבועה ללקוח', 'עד מחר', 'מהמסך בתוכנה', 'לבקש קבלה', 'הערת מנהל']) assert.ok(!html.includes(t), t);
    assert.deepStrictEqual(errs, []);
  });
  console.log('   צילומים:', SHOTS);
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

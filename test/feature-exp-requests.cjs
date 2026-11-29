// בדיקת קבלה: עריכה ומחיקה של הוצאות מ״ההוצאות שלי״ בדף הגובה — בקשה לאישור המנהל (״בדקתי״ = אישור סופי, ״דחה״),
// ועריכה / מחיקה ישירה של המנהל. הדוגמה: בן אסף 6,850 ₪, הוצאות 1,214 ₪, נטו 5,636 ₪; ״אוכל״ 354 → 254 ₪.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8597, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-xr-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const clean = (d) => { ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  const { id: C } = await api('POST', '/api/accounts', { kind: 'collectors', date: DATE, opId: 'c' }); // חשבון הגובים של היום — עותק משותף של כל הוצאה
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); await api('PUT', '/api/accounts/' + W, { data: clean({ ...a, entries: [
    { _k: 'B1', n: 'לקוח א', a: 4000, c: 'בן', t: '09:00', s: 'נאסף' }, { _k: 'B2', n: 'לקוח ב', a: 2850, c: 'בן', t: '11:00', s: 'נאסף' },
    { _k: 'T1', n: 'לקוח ג', a: 4000, c: 'טל', t: '09:00', s: 'נאסף' }, { _k: 'T2', n: 'לקוח ד', a: 2850, c: 'טל', t: '11:00', s: 'נאסף' }] }), baseVersion: a._version, opId: 'f' }); }
  const xs = {};
  for (const c of ['בן', 'טל']) for (const [n, a] of [['אוכל', 354], ['דלק', 500], ['חניה', 360]]) { const r = await api('POST', '/api/day-expense', { date: DATE, c, a, n, workId: W, opId: c + n }); xs[c + n] = r.expense._k; }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const { url: LINKT } = await api('POST', '/api/clinks', { workId: W, c: 'טל' });
  const wExp = async (c, n) => (await api('GET', '/api/accounts/' + W)).expenses.filter(x => x.c === c && x.n === n);
  const cExp = async (c) => (await api('GET', '/api/accounts/' + C)).entries.filter(e => e.k === 'e' && e.c === c);
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const savedC = (pg = c) => pg.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const cx = async (pg = c) => [numOf(await pg.innerText('#cp-s-got')), numOf(await pg.innerText('#cp-s-xp')), numOf(await pg.innerText('#cp-s-net'))];
  const item = (pg, k) => pg.locator(`.cp-xi[data-xk="${k}"]`);
  const cs = async (who) => (await o.locator('#cs-card tbody tr:not(.cs-old)', { hasText: who }).first().locator('td.a').allInnerTexts()).map(numOf).slice(0, 3); // נגבה, הוצאות, נטו
  const txt = async (loc) => (await loc.textContent()).replace(/\s+/g, ' ');

  await c.goto(LINK); await c.waitForSelector('.cp-xi');
  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cs-card'); await o.waitForTimeout(600);

  await step('דף בן: ״עריכת הוצאה״ ו״מחיקת הוצאה״ ליד כל הוצאה; אסף 6,850, הוצאות 1,214, נטו 5,636', async () => {
    assert.deepStrictEqual(await cx(), [6850, 1214, 5636]);
    for (const n of ['אוכל', 'דלק', 'חניה']) { const it = item(c, xs['בן' + n]); assert.strictEqual(await it.locator('[data-xre]').innerText(), 'עריכת הוצאה'); assert.strictEqual(await it.locator('[data-xrd]').innerText(), 'מחיקת הוצאה'); }
  });

  await step('בן מתקן ״אוכל״ 354 → 254 (סכום, תיאור ושעה נפתחים בשורה) ← ״שלח לאישור המנהל״: ״ממתין לאישור המנהל״; הסיכומים לא משתנים עד ״בדקתי״', async () => {
    await item(c, xs['בןאוכל']).locator('[data-xre]').click();
    assert.strictEqual(await c.inputValue('#cp-xr-a'), '354'); assert.strictEqual(await c.inputValue('#cp-xr-n'), 'אוכל'); assert.ok(/^\d{2}:\d{2}$/.test(await c.inputValue('#cp-xr-t')));
    await c.fill('#cp-xr-a', '254'); await c.click('[data-xrsend]'); await savedC();
    await c.waitForFunction((k) => /ממתין לאישור המנהל — תיקון לאוכל 254 ₪/.test(document.querySelector(`.cp-xi[data-xk="${k}"]`)?.textContent || ''), xs['בןאוכל'], { timeout: 8000 });
    assert.deepStrictEqual(await cx(), [6850, 1214, 5636]); assert.strictEqual((await wExp('בן', 'אוכל'))[0].a, 354);
    assert.deepStrictEqual(await cs('בן'), [6850, 1214, 5636]);
  });

  await step('אצל המנהל מיד (״עדכוני גובים״): מי ביקש, מתי, איזו הוצאה, 354 ו-254 זה לצד זה; ״בדקתי״ ו״דחה״', async () => {
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i')].some(x => /בן ביקש לתקן את הוצאת אוכל/.test(x.textContent)), null, { timeout: 10000 });
    const it = o.locator('#cev-card .cev-i', { hasText: 'ביקש לתקן את הוצאת אוכל' }).first(); const t = await txt(it);
    assert.match(t, /\d{2}:\d{2}/); assert.match(t, /בן ביקש לתקן את הוצאת אוכל: סכום: 354 ₪ ← 254 ₪/); assert.match(t, /קודם: אוכל 354 ₪.*מבוקש: אוכל 254 ₪/); assert.match(t, /ממתין לבדיקה/);
    assert.strictEqual(await it.locator('[data-cseen]').innerText(), 'בדקתי'); assert.strictEqual(await it.locator('[data-cno]').innerText(), 'דחה');
  });

  await step('לחיצה כפולה על ״בדקתי״: התיקון מבוצע פעם אחת — אצלי ואצל בן מיד 1,114 הוצאות ו-5,736 נטו; גם בחשבון הגובים', async () => {
    const it = o.locator('#cev-card .cev-i', { hasText: 'ביקש לתקן את הוצאת אוכל' }).first();
    await it.locator('[data-cseen]').dblclick();
    await c.waitForFunction(() => document.querySelector('#cp-s-xp')?.textContent.replace(/[^\d]/g, '') === '1114', null, { timeout: 10000 });
    assert.deepStrictEqual(await cx(), [6850, 1114, 5736]);
    assert.ok(!/ממתין לאישור המנהל/.test(await txt(item(c, xs['בןאוכל'])))); assert.match(await txt(item(c, xs['בןאוכל'])), /אוכל\s*254 ₪/);
    await o.waitForFunction(() => /1,114/.test(document.querySelector('#cs-card')?.textContent || ''), null, { timeout: 10000 });
    assert.deepStrictEqual(await cs('בן'), [6850, 1114, 5736]);
    const w = await wExp('בן', 'אוכל'); assert.strictEqual(w.length, 1); assert.strictEqual(w[0].a, 254);
    const cc = (await cExp('בן')).filter(e => e.n === 'אוכל'); assert.strictEqual(cc.length, 1); assert.strictEqual(cc[0].a, 254);
    const ev = await api('GET', '/api/cev?work=' + W + '&limit=100'); assert.strictEqual(ev.items.filter(x => x.kind === 'xok').length, 1, 'הוחל פעם אחת');
  });

  await step('בקשת מחיקה: ״בן מבקש למחוק את הוצאת חניה בסך 360 ₪״; ״דחה״ — ההוצאה נשארת והגובה רואה שהבקשה נדחתה', async () => {
    await item(c, xs['בןחניה']).locator('[data-xrd]').click();
    assert.match(await txt(item(c, xs['בןחניה']).locator('.cp-xrf')), /חניה[\s\S]*360 ₪/); await item(c, xs['בןחניה']).locator('[data-xrsend]').click(); await savedC();
    await c.waitForFunction((k) => /ממתין לאישור המנהל — בקשת מחיקה/.test(document.querySelector(`.cp-xi[data-xk="${k}"]`)?.textContent || ''), xs['בןחניה'], { timeout: 8000 });
    assert.deepStrictEqual(await cx(), [6850, 1114, 5736]);
    await o.waitForFunction(() => [...document.querySelectorAll('#cev-card .cev-i')].some(x => /בן מבקש למחוק את הוצאת חניה בסך 360 ₪/.test(x.textContent)), null, { timeout: 10000 });
    await o.locator('#cev-card .cev-i', { hasText: 'מבקש למחוק את הוצאת חניה' }).first().locator('[data-cno]').click();
    await c.waitForFunction((k) => /הבקשה נדחתה/.test(document.querySelector(`.cp-xi[data-xk="${k}"]`)?.textContent || ''), xs['בןחניה'], { timeout: 8000 });
    assert.strictEqual((await wExp('בן', 'חניה'))[0].a, 360); assert.deepStrictEqual(await cx(), [6850, 1114, 5736]);
  });

  await step('המנהל מתקן בעצמו (טל, ״אוכל״ 354 → 254) מהדף הכללי: נכנס לתוקף מיד — 1,114 / 5,736 אצל טל, בלי ״בדקתי״', async () => {
    const t = await cctx.newPage(); await t.goto(LINKT); await t.waitForSelector('.cp-xi'); assert.deepStrictEqual(await cx(t), [6850, 1214, 5636]);
    const g = await octx.newPage(); g.on('pageerror', e => errs.push('all: ' + e.message)); await g.goto(URL + '/coll.html?all=' + W); await g.waitForSelector('.cp-blk');
    await item(g, xs['טלאוכל']).locator('[data-xedit]').click(); await g.fill('#cp-xa', '254'); await g.click('[data-xsave]'); await savedC(g);
    await t.waitForFunction(() => document.querySelector('#cp-s-xp')?.textContent.replace(/[^\d]/g, '') === '1114', null, { timeout: 8000 });
    assert.deepStrictEqual(await cx(t), [6850, 1114, 5736]);
    assert.match(await txt(g.locator('.cp-blk[data-c="טל"] .cp-x')), /נטו למסירה\s*5,736 ₪/);
    const ev = await api('GET', '/api/cev?work=' + W + '&limit=100'); assert.ok(!ev.items.some(x => x.c === 'טל' && !x.seen), 'אין בדיקה לפעולת מנהל');
    await t.close();

    // בקשה פתוחה של בן לאותה הוצאה נסגרת כשהמנהל מעדכן בעצמו — לא דורסת
    await item(c, xs['בןדלק']).locator('[data-xre]').click(); await c.fill('#cp-xr-a', '450'); await c.click('[data-xrsend]'); await savedC();
    await g.waitForFunction((k) => !!document.querySelector(`.cp-xi[data-xk="${k}"] .cp-xpend`), xs['בןדלק'], { timeout: 8000 });
    assert.match(await txt(item(g, xs['בןדלק'])), /קודם: דלק 500 ₪.*מבוקש: דלק 450 ₪/);
    await item(g, xs['בןדלק']).locator('[data-xedit]').click(); await g.fill('#cp-xa', '400'); await g.click('[data-xsave]'); await savedC(g);
    await c.waitForFunction(() => document.querySelector('#cp-s-xp')?.textContent.replace(/[^\d]/g, '') === '1014', null, { timeout: 8000 });
    assert.deepStrictEqual(await cx(), [6850, 1014, 5836]); assert.ok(!/ממתין לאישור המנהל/.test(await txt(item(c, xs['בןדלק']))));
    const ev2 = await api('GET', '/api/cev?work=' + W + '&limit=100'); const rq = ev2.items.find(x => x.kind === 'xreq' && x.after.a === 450); assert.strictEqual(rq.status, 'replaced');
    assert.strictEqual((await wExp('בן', 'דלק'))[0].a, 400);

    // מחיקה ישירה של המנהל
    await item(g, xs['טלחניה']).locator('[data-xdel]').click(); assert.match(await txt(item(g, xs['טלחניה']).locator('.cp-xrf')), /חניה[\s\S]*360 ₪/);
    await item(g, xs['טלחניה']).locator('[data-xrsend]').click(); await savedC(g);
    assert.strictEqual((await wExp('טל', 'חניה')).length, 0); assert.strictEqual((await cExp('טל')).filter(e => e.n === 'חניה').length, 0);
    await g.close();
  });

  await step('היסטוריה: מי ביקש, מה השתנה ומי אישר / דחה / ביצע; PDF חדש — מהנתונים המעודכנים', async () => {
    const H = (await api('GET', `/api/accounts/${W}/history`)).map(h => JSON.parse(h.after || '{}')._t || '').join('\n');
    assert.match(H, /תיקון הוצאה של בן: אוכל 354 ₪ ← אוכל 254 ₪ · ביקש: בן \(\d{2}:\d{2}\) · אישר: בעל התוכנה/);
    assert.match(H, /בקשת המחיקה של הוצאת חניה \(360 ₪\) נדחתה · ביקש: בן .* · דחה: בעל התוכנה/);
    assert.match(H, /תיקון הוצאה של טל: אוכל 354 ₪ ← אוכל 254 ₪ · ביצע: בעל התוכנה/);
    await o.reload(); await o.waitForSelector('[data-wpdf-file]');
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-wpdf-file]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    const p = (await o.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(p, /הוצאות \(אוכל 254 · דלק 400 · חניה 360\) 1,014 ₪ נטו למסירה \(נגבה בפועל פחות הוצאות\) 5,836 ₪/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

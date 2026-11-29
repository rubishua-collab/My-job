// בדיקת קבלה: מחיקת שורה מהגבייה של היום — רק כשנגבו 0 ₪. בקשה מהגובה ואישור / דחייה של המנהל, או מחיקה ישירה של המנהל.
// שני מכשירים: הגובה (אייפון) והמנהל (מחשב נייד). נתוני בדיקה בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8591, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-del-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  let o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body, ok = true) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (ok && !r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return { ...j, _status: r.status() }; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }), DMY = DATE.split('-').reverse().join('.');
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
    { _k: 'I', n: 'איציק לחמני', a: 1650, c: 'בן', t: '19:00', p: '0509944666' },
    { _k: 'B', n: 'בן דבש', a: 2750, c: 'בן', t: '17:00', p: '0545700990' },
    { _k: 'M', n: 'מאיר טל', a: 500, c: 'בן', t: '18:00' },
    { _k: 'D1', n: 'דוד לביא', a: 1300, c: 'בן', t: '16:00', dg: 'g1', pp: '1/2' }, { _k: 'D2', n: 'דוד לביא', a: 1300, c: 'רובי', t: '16:00', dg: 'g1', pp: '2/2' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id', '_status'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const ents = async () => (await api('GET', '/api/accounts/' + W)).entries;
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const cRow = (k) => c.locator(`.cp-row[data-k="${k}"]`), oRow = (k) => o.locator(`.li[data-key="${k}"]`);
  const kpis = async () => (await o.locator('.kpis .kpi .v').allInnerTexts()).slice(0, 3).map(numOf);
  const cSum = async () => ({ exp: numOf(await c.innerText('#cp-s-exp')), left: numOf(await c.innerText('#cp-s-left')), n: await c.locator('.cp-row').count() });
  const ask = async (k) => { await cRow(k).locator('[data-ed]').click(); await cRow(k).locator('[data-eok]').click(); await saved(); };

  await c.goto(LINK); await c.waitForSelector('.cp-row');
  await c.click('[data-ep="B"]'); await c.fill('#cp-in', '400'); await c.click('[data-eok]'); await saved(); // בן דבש — נגבו 400 חלקית
  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card'); await o.waitForTimeout(600);
  const K0 = await kpis(), C0 = await cSum();

  await step('דף הגובה: ״בקש מחיקה מהיום״ ליד ״היסטוריה״; בלחיצה — שם הלקוח, התאריך והסכום המתוכנן; ״שלח בקשה למנהל״ → ״ממתין לאישור מחיקה״; השורה נשארת ובסיכומים', async () => {
    const acts = await cRow('I').locator('.cp-acts button').allInnerTexts(); assert.ok(acts.indexOf('בקש מחיקה מהיום') === acts.indexOf('היסטוריה') + 1, JSON.stringify(acts));
    await cRow('I').locator('[data-ed]').click();
    const f = (await cRow('I').locator('.cp-del').innerText()).replace(/\s+/g, ' '); assert.match(f, new RegExp(`לקוח: איציק לחמני · תאריך: ${DMY.replace(/\./g, '\\.')} · מתוכנן: 1,650 ₪`));
    await cRow('I').locator('[data-eok]').click(); await saved();
    assert.match(await cRow('I').innerText(), /ממתין לאישור מחיקה/);
    assert.deepStrictEqual(await cSum(), C0, 'עד ההחלטה — בסיכומים');
    assert.ok((await ents()).some(e => e._k === 'I'));
  });

  await step('המנהל בזמן אמת: שם הגובה, פרטי הגבייה ושעת הבקשה; ״אשר מחיקה״ ו״דחה בקשה״ (לא ״בדקתי״); הסיכומים לא השתנו', async () => {
    await oRow('I').locator('.cev-del').waitFor({ timeout: 10000 });
    const t = await oRow('I').locator('.cev-del').innerText();
    assert.match(t, /ממתין לאישור מחיקה/); assert.match(t, new RegExp(`\\d{2}:\\d{2} · בן ביקש למחוק מהגבייה של היום: איציק לחמני · ${DMY.replace(/\./g, '\\.')} · מתוכנן 1,650 ₪`));
    assert.strictEqual(await oRow('I').locator('.cev-del [data-rdel]').count(), 2); assert.strictEqual(await oRow('I').locator('.cev-del [data-rseen]').count(), 0);
    assert.deepStrictEqual(await kpis(), K0);
    assert.match(await o.locator('#cev-card .cev-i', { hasText: 'ביקש למחוק' }).first().innerText(), /אשר מחיקה[\s\S]*דחה בקשה/);
  });

  await step('״דחה בקשה״: הגובה רואה מיד ״בקשת המחיקה נדחתה״; השורה פעילה ואפשר לבקש שוב', async () => {
    await oRow('I').locator('[data-rdel][data-ok=""]').click();
    await c.waitForFunction(() => /בקשת המחיקה נדחתה/.test(document.querySelector('.cp-row[data-k="I"]')?.textContent || ''), null, { timeout: 8000 });
    assert.ok(!/ממתין לאישור מחיקה/.test(await cRow('I').innerText())); assert.strictEqual(await cRow('I').locator('[data-ed]').count(), 1);
    await o.waitForFunction(() => !document.querySelector('.li[data-key="I"] .cev-del'), null, { timeout: 8000 });
    assert.ok((await ents()).some(e => e._k === 'I'));
  });

  await step('בקשה שנייה; בינתיים נרשם תשלום (100 ₪) — ״אשר מחיקה״ נעצר ומציג למנהל כמה נגבה; השורה נשארת', async () => {
    await ask('I');
    await oRow('I').locator('.cev-del').waitFor({ timeout: 10000 });
    await c.click('[data-ep="I"]'); await c.fill('#cp-in', '100'); await c.click('[data-eok]'); await saved();
    await o.waitForTimeout(800);
    await oRow('I').locator('[data-rdel][data-ok="1"]').click();
    await o.waitForFunction(() => /בינתיים נרשם תשלום בשורה הזו: נגבו 100 ₪/.test(document.body.textContent), null, { timeout: 8000 });
    assert.ok((await ents()).some(e => e._k === 'I'), 'לא נמחקה');
  });

  await step('הגבייה בוטלה (שוב 0 ₪) → ״אשר מחיקה״: השורה נעלמת משני המסכים מיד וגם אחרי רענון; הנשאר לאיסוף קטן בדיוק ב-1,650 ₪', async () => {
    await c.click('[data-ck="I"]'); await saved(); // ביטול הגבייה — חוזר ל-0 ₪
    await o.waitForFunction(() => document.querySelector('.li[data-key="I"] [data-rdel][data-ok="1"]'), null, { timeout: 10000 }); await o.waitForTimeout(500);
    const k1 = await kpis();
    await oRow('I').locator('[data-rdel][data-ok="1"]').click();
    await o.waitForFunction(() => !document.querySelector('.li[data-key="I"]'), null, { timeout: 10000 });
    await c.waitForFunction(() => !document.querySelector('.cp-row[data-k="I"]'), null, { timeout: 8000 });
    const k2 = await kpis(); assert.deepStrictEqual([k1[0] - k2[0], k1[1] - k2[1], k1[2] - k2[2]], [1650, 0, 1650]);
    assert.deepStrictEqual(await cSum(), { exp: C0.exp - 1650, left: C0.left - 1650, n: C0.n - 1 });
    await c.reload(); await c.waitForSelector('.cp-row'); assert.strictEqual(await cRow('I').count(), 0);
    await o.reload(); await o.waitForSelector('.kpis'); assert.strictEqual(await oRow('I').count(), 0); assert.deepStrictEqual(await kpis(), k2);
    assert.ok(!(await ents()).some(e => e._k === 'I'));
  });

  await step('בן דבש (נגבו 400 חלקית): המחיקה חסומה — בדף הגובה, אצל המנהל ובשרת (עם הסכום שנגבה)', async () => {
    assert.ok(await cRow('B').locator('button', { hasText: 'בקש מחיקה מהיום' }).isDisabled());
    const tok = LINK.split('#')[1]; const r = await cctx.request.post(URL + '/api/public/coll/' + tok + '/op', { data: { key: 'B', op: 'delReq', opId: 'x1' } });
    assert.strictEqual(r.status(), 400); assert.match((await r.json()).error, /כבר נגבו בשורה הזו 400 ₪/);
    assert.ok(await oRow('B').locator('button', { hasText: 'מחק מהגבייה של היום' }).isDisabled());
    const d = await api('POST', `/api/accounts/${W}/del-entry`, { key: 'B', opId: 'd1' }, false); assert.strictEqual(d._status, 409); assert.match(d.error, /כבר נגבו 400 ₪/);
    assert.ok((await ents()).some(e => e._k === 'B'));
  });

  await step('המנהל יוזם ״מחק מהגבייה של היום״ (מאיר, 0 ₪): חלון אישור עם שם, תאריך וסכום; נמחק מיד גם מדף הגובה', async () => {
    await oRow('M').locator('[data-delent]').click(); await o.waitForSelector('#delok');
    const t = (await o.innerText('#sheet')).replace(/\s+/g, ' '); assert.match(t, new RegExp(`למחוק מהגבייה של ${DMY.replace(/\./g, '\\.')} את מאיר טל — 500 ₪`));
    await o.click('#delok');
    await o.waitForFunction(() => !document.querySelector('.li[data-key="M"]'), null, { timeout: 10000 });
    await c.waitForFunction(() => !document.querySelector('.cp-row[data-k="M"]'), null, { timeout: 8000 });
  });

  await step('פיצול בין שני גובים: מחיקת החלק של בן בלבד — החלק של רובי נשאר', async () => {
    await ask('D1'); await oRow('D1').locator('.cev-del').waitFor({ timeout: 10000 });
    await oRow('D1').locator('[data-rdel][data-ok="1"]').click();
    await o.waitForFunction(() => !document.querySelector('.li[data-key="D1"]'), null, { timeout: 10000 });
    const e = await ents(); assert.ok(!e.some(x => x._k === 'D1')); assert.ok(e.some(x => x._k === 'D2' && x.c === 'רובי' && x.a === 1300));
  });

  await step('היסטוריה: מי ביקש, מי אישר או דחה ומתי; PDF חדש — מהרשימה המעודכנת', async () => {
    await o.click('#hist'); await o.waitForSelector('#sheet:not([hidden]) .li');
    const H = (await o.locator('#sheet .li').allInnerTexts()).join('\n');
    assert.match(H, /איציק לחמני: נמחקה מהגבייה של .* · 1,650 ₪ · ביקש: בן \(\d{2}:\d{2}\) · אישר: בעל התוכנה \(\d{2}:\d{2}\)/);
    assert.match(H, /איציק לחמני: בקשת המחיקה נדחתה · ביקש: בן \(\d{2}:\d{2}\) · דחה: בעל התוכנה/);
    assert.match(H, /איציק לחמני: בקשת מחיקה מהגבייה של היום · 1,650 ₪ · ביקש: בן/);
    assert.match(H, /מאיר טל: נמחקה מהגבייה של .* · 500 ₪ · מחק: בעל התוכנה/);
    await o.click('#sheet [data-close]');
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-wpdf-file]'); await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    const txt = (await o.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.ok(!/איציק לחמני|מאיר טל/.test(txt)); assert.match(txt, /בן דבש/); assert.match(txt, /צפוי \(2 לקוחות\) 4,050 ₪/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

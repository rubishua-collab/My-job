// בדיקת קבלה: סנכרון בזמן אמת בשני הכיוונים (מנהל ↔ דף הגובה), ״בדקתי״ רק על גבייה / סכום, דוח ״PDF לוואטסאפ״ הכללי,
// היסטוריה ומניעת דריסה. שני מכשירים: מחשב נייד (המנהל) ואייפון (הגובה).
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8585, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-sync-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const login = async (pg) => { await pg.goto(URL + '/#/login'); await pg.fill('input[name=u]', 'owner'); await pg.fill('input[name=p]', 'Owner-pass-1'); await pg.click('form button'); await pg.waitForSelector('.kpis'); };
  let o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); await login(o);
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [{ _k: 'L', n: 'ליאור גושן', a: 600, c: 'בן', t: '16:00' }, { _k: 'M', n: 'מאיר טל', a: 300, c: 'בן', t: '18:00' }, { _k: 'X', n: 'רון בר', a: 700, c: 'רובי', t: '09:00', s: 'נאסף' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === k);
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const rowL = () => o.locator('.li[data-key="L"]');
  const kpis = async () => (await o.locator('.kpis .kpi .v').allInnerTexts()).slice(0, 3).map(numOf);
  const openW = async () => { await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card'); if (await o.locator('.chip[data-c="בן"]').count()) await o.click('.chip[data-c="בן"]'); await o.waitForTimeout(600); };

  await openW(); // המנהל מסונן לגובה בן
  await c.goto(LINK); await c.waitForSelector('.cp-row');

  await step('הגובה מדווח שגבה 400 מתוך 600 ומעדכן שעה 16:45: אצל המנהל מיד (בלי רענון) — 400 נגבו, 200 נותרו, ״ממתין לבדיקה״ עם ״בדקתי״', async () => {
    await c.click('[data-ep="L"]'); await c.fill('#cp-in', '400'); await c.click('[data-eok]'); await saved();
    await c.click('[data-et="L"]'); await c.fill('#cp-in', '16:45'); await c.click('[data-eok]'); await saved();
    await o.waitForFunction(() => /נגבה בפועל 400 ₪[\s\S]*נותר לגבייה 200 ₪/.test(document.querySelector('.li[data-key="L"]')?.textContent || ''), null, { timeout: 10000 }); 
    await o.waitForFunction(() => /16:45/.test(document.querySelector('.li[data-key="L"]')?.textContent || ''), null, { timeout: 10000 });
    await rowL().locator('.cev-rp').waitFor({ timeout: 10000 });
    const rp = await rowL().locator('.cev-rp').innerText();
    assert.match(rp, /ממתין לבדיקה/); assert.match(rp, /בן דיווח על גבייה חלקית — תוכנן 600 ₪, נגבה 400 ₪, נותרו 200 ₪/);
    assert.strictEqual(await rowL().locator('.cev-rpi').count(), 1, 'שינוי השעה לא ממתין לבדיקה');
    assert.ok(!/שינה את שעת האיסוף/.test(rp));
    assert.strictEqual(numOf(await o.innerText('#cev-card .cev-n')), 1);
    assert.deepStrictEqual(await kpis(), [1600, 1100, 500]); // כרטיסי היום — כל הגובים: 600+300+700; נגבה 400+700
  });

  await step('״בדקתי״ בשורה: הגבייה מסומנת כבדוקה (רק השינוי הזה)', async () => {
    await rowL().locator('[data-rseen]').click();
    await o.waitForFunction(() => !document.querySelector('.li[data-key="L"] .cev-rp'), null, { timeout: 10000 });
    await o.waitForFunction(() => document.querySelector('#cev-card .cev-n')?.textContent.trim() === '0', null, { timeout: 10000 });
  });

  await step('הגובה משנה רק את השעה ל-17:10: מתעדכן מיד אצל המנהל, נרשם בהיסטוריה, והגבייה נשארת בדוקה', async () => {
    await c.click('[data-et="L"]'); await c.fill('#cp-in', '17:10'); await c.click('[data-eok]'); await saved();
    await o.waitForFunction(() => /17:10/.test(document.querySelector('.li[data-key="L"]')?.textContent || ''), null, { timeout: 10000 });
    await o.waitForTimeout(1500);
    assert.strictEqual(await rowL().locator('.cev-rp').count(), 0, 'לא חזר ל״ממתין לבדיקה״');
    assert.strictEqual(numOf(await o.innerText('#cev-card .cev-n')), 0);
    assert.match(await o.locator('#cev-card .cev-i', { hasText: '17:10' }).first().innerText(), /נבדק · לא נדרשת בדיקה/);
  });

  await step('המנהל מתקן בשורה את הסכום שנגבה ל-450 (״ערוך גבייה״): נשמר בלי ״בדקתי״; הגובה רואה מיד בדף הפתוח — 450 נגבו, 150 נותרו', async () => {
    await rowL().locator('[data-edrow="L"]').click();
    await o.fill('[data-ied="L"] [data-ei="g"]', '450'); await o.click('[data-ied="L"] [data-esave]');
    await o.waitForFunction(() => /נגבה בפועל 450 ₪[\s\S]*נותר לגבייה 150 ₪/.test(document.querySelector('.li[data-key="L"]')?.textContent || ''), null, { timeout: 10000 });
    await c.waitForFunction(() => /מתוכנן 600 ₪ \| נגבה בפועל 450 ₪ \| נותר לגבייה 150 ₪/.test(document.querySelector('.cp-row[data-k="L"]')?.textContent || ''), null, { timeout: 8000 });
    assert.strictEqual(numOf(await c.innerText('#cp-s-got')), 450);
    await o.waitForTimeout(800); assert.strictEqual(await rowL().locator('.cev-rp').count(), 0, 'עריכת המנהל לא דורשת ״בדקתי״');
    const e = await ent('L'); assert.deepStrictEqual([e.s, e.a, e.ga, e.t], ['נאסף', 600, 450, '17:10']);
  });

  let pdf = '';
  await step('״PDF לוואטסאפ״ (המסך מסונן לבן): קובץ חדש לכל הגובים — 17:10, נגבה חלקית, צפוי 600, נגבה 450, יתרה 150; ✓ וקו דק; תאריך ושעת הפקה', async () => {
    await o.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await o.click('[data-wpdf-file]');
    await o.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    pdf = await o.evaluate(() => window.__pdf[window.__pdf.length - 1]);
    const txt = pdf.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(txt, /דוח איסוף יומי · כל הגובים/);
    assert.match(txt, new RegExp('תאריך הדוח: .*' + DATE.split('-').reverse().join('\\.') + ' · הופק: \\d{2}\\.\\d{2}\\.\\d{4},? \\d{2}:\\d{2}'));
    assert.match(txt, /17:10 ✓ ליאור גושן נגבה חלקית 600 ₪ 450 ₪/);
    assert.match(txt, /רובי/, 'גם גובים שלא בסינון'); assert.match(txt, /09:00 ✓ רון בר נאסף 700 ₪ 700 ₪/);
    assert.match(txt, /סה״כ בן \(2 לקוחות · 1 נגבו\) 900 ₪ 450 ₪ נשאר לגבייה 450 ₪/);
    assert.match(txt, /צפוי \(3 לקוחות\) 1,600 ₪ נגבה בפועל \(2 לקוחות, כולל גבייה חלקית\) 1,150 ₪ נשאר לגבייה 450 ₪/);
    assert.ok(/<tr class="done">[\s\S]*?ליאור גושן/.test(pdf), 'שורה שנגבתה מסומנת (✓ וקו דק)');
    const iL = txt.indexOf('ליאור גושן'), iM = txt.indexOf('מאיר טל'); assert.ok(iL > 0 && iL < iM, 'לפי השעה');
  });

  await step('עריכה במקביל: שדה אחר נשמר; אותו שדה — לא נדרס בשקט (הודעה, הערך של הגובה נשאר)', async () => {
    await rowL().locator('[data-edrow="L"]').click(); // המנהל פותח עריכה כשנגבו 450
    await c.click('[data-ep="L"]'); await c.fill('#cp-in', '500'); await c.click('[data-eok]'); await saved(); // הגובה מעדכן ל-500 בזמן שהעריכה פתוחה
    await o.fill('[data-ied="L"] [data-ei="g"]', '480'); await o.fill('[data-ied="L"] [data-ei="p"]', '050-1112233');
    await o.click('[data-ied="L"] [data-esave]');
    await o.waitForFunction(() => /הסכום שנגבה שונה בינתיים ל-500/.test(document.querySelector('[data-ied="L"]')?.textContent || ''), null, { timeout: 10000 });
    let e = await ent('L'); assert.strictEqual(e.ga, 500, 'הדיווח של הגובה לא נדרס'); assert.ok(!e.p, 'שום דבר לא נשמר בשקט');
    await o.fill('[data-ied="L"] [data-ei="g"]', '500'); await o.click('[data-ied="L"] [data-esave]'); // שדה אחר (טלפון) — נשמר
    await o.waitForFunction(() => !document.querySelector('[data-ied="L"]'), null, { timeout: 10000 });
    e = await ent('L'); assert.deepStrictEqual([e.ga, e.p], [500, '050-1112233']);
    // שדות שונים בבת אחת: הגובה משנה שעה, המנהל משנה שם — שניהם נשמרים
    await rowL().locator('[data-edrow="L"]').click();
    await c.click('[data-et="L"]'); await c.fill('#cp-in', '17:20'); await c.click('[data-eok]'); await saved();
    await o.fill('[data-ied="L"] [data-ei="n"]', 'ליאור גושן כהן'); await o.click('[data-ied="L"] [data-esave]');
    await o.waitForFunction(() => !document.querySelector('[data-ied="L"]'), null, { timeout: 10000 });
    e = await ent('L'); assert.deepStrictEqual([e.n, e.t], ['ליאור גושן כהן', '17:20']);
  });

  await step('״היסטוריית סימונים ותיקונים״: מי שינה, ערך קודם, ערך חדש ומתי — כולל שינוי שנשמר כשמסך המנהל היה סגור', async () => {
    await o.close();
    await c.click('[data-ck="L"]'); await saved(); // הגובה מבטל ״נאסף״ בזמן שהמסך סגור
    o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); await openW();
    await o.click('#hist'); await o.waitForSelector('#sheet:not([hidden]) .li');
    const H = await o.locator('#sheet .li').allInnerTexts(); const all = H.join('\n');
    assert.match(all, /סטטוס: נאסף ← ממתין[\s\S]*בן \(דף הגבייה\)/, 'הביטול כשהמסך היה סגור');
    assert.match(all, /נגבה בפועל: 400 ← 450[\s\S]*בעל התוכנה|נגבה בפועל: 400 ← 450/);
    assert.match(all, /שעה: 16:45 ← 17:10/); assert.match(all, /סטטוס: ממתין ← נאסף · נגבה בפועל: 0 ← 400/);
    assert.ok(H.every(t => /\d{1,2}[:.]\d{2}/.test(t)), 'מתי');
    await o.click('#sheet [data-close]');
    await rowL().locator('.cev-rp').waitFor({ timeout: 10000 }); assert.match(await rowL().locator('.cev-rp').innerText(), /ממתין לבדיקה[\s\S]*ביטל את סימון ״נאסף״/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

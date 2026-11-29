// בדיקת קבלה: ״חיפוש לפי גובה ושליח״ → שליחה לגובה בוואטסאפ (מחשב נייד + אייפון).
// הבאג: הכפתור ״שלח בוואטסאפ״ פתח wa.me/?text= בלי מספר — במחשב לא נפתחת שיחה עם אף אחד, ונשלחה כל רשימת היום (כל הגובים).
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8581, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-lgs-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
const TEST_BEN = '054-3899163', TEST_RUBI = '050-7776331'; // מספרי בדיקה שאושרו — לא נשלחת הודעה אמיתית (וואטסאפ מדומה בבדיקה)
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const mk = async (opts) => {
    const ctx = await b.newContext({ locale: 'he-IL', ...opts });
    const chats = []; // כל שיחת וואטסאפ שנפתחה (בלי לצאת לאינטרנט)
    await ctx.route(/(web\.whatsapp\.com|wa\.me)/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>wa</title>ok' }));
    ctx.on('page', pg => { pg.waitForLoadState('domcontentloaded').catch(() => {}).then(() => { if (/whatsapp|wa\.me/.test(pg.url())) { chats.push(pg.url()); pg.close().catch(() => {}); } }); });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    return { ctx, p, chats };
  };
  const L = await mk({ viewport: { width: 1366, height: 800 } }); // מחשב נייד
  const { p } = L;
  const api = async (m, u, body) => { const r = await L.ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = '2026-11-27'; // חשבון מתאריך קודם, כמו בצילום
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  const putEntries = async (entries) => { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' + Date.now() }); };
  const E = [{ _k: 'A', n: 'ליאור גושן', a: 500, c: 'בן', t: '10:00', s: 'נאסף' }, { _k: 'B', n: 'מאיר טל', a: 300, c: 'בן', t: '11:00', s: 'נאסף' }, { _k: 'C', n: 'אחר כהן', a: 700, c: 'רובי', t: '09:00', s: 'נאסף' }];
  await putEntries(E);
  // יום אחר (היום) — לא אמור להיכנס להודעה של 27.11
  { const { id: W2 } = await api('POST', '/api/accounts', { kind: 'work', date: '2026-11-28', opId: 'w2' }); const a = await api('GET', '/api/accounts/' + W2); const d = { ...a, entries: [{ _k: 'Z', n: 'יום אחר לוי', a: 900, c: 'בן', t: '10:00', s: 'נאסף' }] }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W2, { data: d, baseVersion: a._version, opId: 'f2' }); }
  const sec = (pg, rc) => pg.locator('section.lg-b', { has: pg.locator('.lg-bt b', { hasText: new RegExp('^' + rc + '$') }) });
  const row = (pg, rc) => sec(pg, rc).locator('.lg-send');
  const textOf = (u) => new (require('url').URL)(u).searchParams.get('text') || '';
  const openLedger = async (pg) => {
    await pg.goto(URL + '/#/acc/' + W); await pg.waitForSelector('.kpis');
    await pg.locator('button, a', { hasText: 'חיפוש לפי גובה ושליח' }).first().click();
    await pg.waitForSelector('section.lg-b .lg-send');
  };

  await step('שחזור הבאג: אין יותר כפתור ״שלח בוואטסאפ״ בלי נמען; לכל גובה שורה משלו עם המספר שלו', async () => {
    await openLedger(p);
    assert.strictEqual(await p.locator('[data-lg="wa"]').count(), 0, 'קישור wa.me/?text= בלי מספר');
    assert.strictEqual(await p.locator('a[href^="https://wa.me/?text="]').count(), 0);
    assert.match(await p.innerText('#lg-w'), /27\.11\.2026/);
    assert.match(await row(p, 'בן').innerText(), /אין מספר וואטסאפ/);
    assert.match(await row(p, 'רובי').innerText(), /אין מספר וואטסאפ/);
  });

  await step('מספר חסר: לחיצה על ״שלח לבן״ פותחת תיקון ליד השם; מספר שגוי נדחה; ״שמור והמשך״ ממשיך מאותה נקודה', async () => {
    await row(p, 'בן').locator('[data-lgs-send]').click();
    await row(p, 'בן').locator('[data-lgs-in]').fill('123');
    await row(p, 'בן').locator('[data-lgs-save]').click();
    assert.match(await row(p, 'בן').innerText(), /מספר לא תקין|לא מספר נייד/);
    assert.strictEqual(L.chats.length, 0);
    await row(p, 'בן').locator('[data-lgs-in]').fill(TEST_BEN);
    assert.match(await row(p, 'בן').locator('[data-lgs-save]').innerText(), /שמור והמשך לשליחה/);
    await row(p, 'בן').locator('[data-lgs-save]').click();
    await row(p, 'בן').locator('[data-lgs-ready]').waitFor();
    assert.match(await row(p, 'בן').innerText(), /המספר נשמר ✓/);
    const ph = await api('GET', '/api/collectors/phones'); assert.strictEqual(ph['בן'], '972543899163');
  });

  await step('ההודעה: למספר של בן (WhatsApp Web במחשב), רק הרשימה של בן ל-27.11 — בלי רובי ובלי יום אחר; ״נפתח בוואטסאפ״', async () => {
    const href = await row(p, 'בן').locator('[data-lgs-ready]').getAttribute('href');
    assert.ok(href.startsWith('https://web.whatsapp.com/send?phone=972543899163&text='), href.slice(0, 80));
    const t = textOf(href);
    assert.match(t, /בן/); assert.match(t, /27\.11\.2026/); assert.match(t, /ליאור גושן/); assert.match(t, /מאיר טל/);
    assert.ok(!/אחר כהן/.test(t), 'בלי הלקוחות של רובי'); assert.ok(!/יום אחר לוי/.test(t), 'בלי יום אחר'); assert.ok(!/━━ רובי/.test(t));
    await row(p, 'בן').locator('[data-lgs-ready]').click();
    await p.waitForTimeout(800); assert.strictEqual(L.chats.length, 1); assert.ok(L.chats[0].includes('phone=972543899163'));
    await row(p, 'בן').locator('.lgs-st').waitFor(); assert.match(await row(p, 'בן').innerText(), /נפתח בוואטסאפ · \d{2}:\d{2}/);
    assert.match(await row(p, 'בן').innerText(), /לא ידוע לתוכנה אם ההודעה נשלחה/);
  });

  await step('לחיצה כפולה אחרי שכבר נפתח: לא נפתחת שיחה שנייה; פתיחה נוספת רק בלחיצה מכוונת', async () => {
    await p.waitForTimeout(2200); await row(p, 'בן').locator('[data-lgs-send]').dblclick(); await p.waitForTimeout(900);
    assert.strictEqual(L.chats.length, 1, 'לחיצה כפולה');
    assert.match(await row(p, 'בן').locator('[data-lgs-send]').innerText(), /לחץ שוב לפתיחה נוספת/);
    await p.waitForTimeout(300); await row(p, 'בן').locator('[data-lgs-send]').click(); await p.waitForTimeout(800);
    assert.strictEqual(L.chats.length, 2, 'פתיחה מכוונת');
  });

  await step('לחיצה כפולה בשליחה ראשונה (רובי, עם מספר): נפתחת שיחה אחת בלבד', async () => {
    await api('POST', '/api/collectors/phone', { name: 'רובי', phone: TEST_RUBI, opId: 'pr' });
    await openLedger(p); const n0 = L.chats.length;
    await row(p, 'רובי').locator('[data-lgs-send]').dblclick(); await p.waitForTimeout(1000);
    assert.strictEqual(L.chats.length, n0 + 1);
    assert.ok(L.chats[n0].includes('phone=972507776331')); const t = textOf(L.chats[n0]); assert.match(t, /אחר כהן/); assert.ok(!/ליאור גושן/.test(t));
  });

  await step('רק העדכונים החיים מנותקים (״מושהים״): לפני השליחה הרשימה נטענת מהשרת — כולל שינוי שקרה בזמן הניתוק', async () => {
    await p.evaluate(async () => { const { App } = await import('/js/app.js'); App.live.close(); App.live.onerror && App.live.onerror(new Event('error')); });
    await putEntries(E.concat([{ _k: 'D', n: 'דנה חדשה', a: 200, c: 'בן', t: '12:00', s: 'נאסף' }])); // נוסף לבן בזמן הניתוק
    const n0 = L.chats.length;
    await p.waitForTimeout(1500); // החיבור מסומן כמנותק
    await row(p, 'בן').locator('[data-lgs-send]').click();
    await row(p, 'בן').locator('[data-lgs-send]', { hasText: 'לחץ שוב לפתיחה נוספת' }).waitFor({ timeout: 5000 });
    await p.waitForTimeout(1000); await row(p, 'בן').locator('[data-lgs-send]').click(); // ״כבר נפתח״ — לחיצה מכוונת
    // אם החיבור עוד מנותק — הרשימה נטענת ומוצג ״פתח בוואטסאפ״; אם כבר חזר לבד — הרשימה כבר הושלמה מהשרת והשיחה נפתחת
    await p.waitForFunction((n) => document.querySelector('[data-lgs-ready]') || window.__chats > n, n0, { timeout: 10000 }).catch(() => {});
    for (let i = 0; i < 40 && L.chats.length === n0 && !(await row(p, 'בן').locator('[data-lgs-ready]').count()); i++) await p.waitForTimeout(250);
    if (L.chats.length === n0) { assert.match(await row(p, 'בן').innerText(), /הרשימה נטענה מהשרת ועדכנית ✓/); await row(p, 'בן').locator('[data-lgs-ready]').click(); await p.waitForTimeout(800); }
    assert.strictEqual(L.chats.length, n0 + 1, 'נפתחה שיחה אחת');
    assert.match(textOf(L.chats[n0]), /דנה חדשה/, 'ההודעה כוללת את השינוי שקרה בזמן הניתוק');
  });

  await step('ניתוק וחיבור מחדש אוטומטי (בלי לחיצה): המסך משלים מהשרת את מה שפוספס', async () => {
    await p.waitForFunction(async () => { const { App } = await import('/js/app.js'); return App.live && App.live.readyState === 1; }, null, { timeout: 15000 });
    await p.evaluate(async () => { const { App } = await import('/js/app.js'); App.live.close(); App.live.onerror && App.live.onerror(new Event('error')); });
    await putEntries(E.concat([{ _k: 'D', n: 'דנה חדשה', a: 200, c: 'בן', t: '12:00', s: 'נאסף' }, { _k: 'F', n: 'פז שני', a: 150, c: 'בן', t: '13:00', s: 'נאסף' }]));
    await p.waitForFunction(() => /פז שני/.test(document.querySelector('#lg-w')?.textContent || ''), null, { timeout: 15000 });
    assert.match(await row(p, 'בן').innerText(), /4 לקוחות/);
  });

  await step('אין חיבור לאינטרנט: הבחירה וההודעה נשמרות, מוצג מה מעכב, ״נסה שוב״; כשהחיבור חוזר — ממשיכים בלי רענון ובלי פתיחה אוטומטית', async () => {
    await openLedger(p); const n0 = L.chats.length;
    await L.ctx.setOffline(true);
    await row(p, 'רובי').locator('[data-lgs-send]').click(); await p.waitForTimeout(1200); await row(p, 'רובי').locator('[data-lgs-send]').click();
    await row(p, 'רובי').locator('.lgs-st.wait').waitFor({ timeout: 10000 });
    assert.match(await row(p, 'רובי').innerText(), /אין חיבור לאינטרנט — וואטסאפ לא יוכל לשלוח עכשיו/);
    assert.ok(await row(p, 'רובי').locator('[data-lgs-retry]').isVisible());
    const url0 = p.url();
    await L.ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')));
    await row(p, 'רובי').locator('[data-lgs-ready]').waitFor({ timeout: 10000 });
    assert.strictEqual(p.url(), url0, 'אותו מסך'); await p.waitForTimeout(800); assert.strictEqual(L.chats.length, n0, 'לא נשלח שוב אוטומטית');
  });

  await step('תיקון מספר קיים (✎ תקן מספר) נשמר בשרת ומופיע ליד השם', async () => {
    await row(p, 'רובי').locator('[data-lgs-edit]').click(); await row(p, 'רובי').locator('[data-lgs-in]').fill('050-777-6331'); await row(p, 'רובי').locator('[data-lgs-save]').click();
    await p.waitForFunction(() => !document.querySelector('[data-lgs-in]'));
    assert.match(await row(p, 'רובי').innerText(), /050-7776331/);
  });

  await step('לשונית ״וואטסאפ״: ״שליחת רשימה לגובה״ לתאריך קודם → אותו מסך, אותה שליחה לגובה', async () => {
    await p.goto(URL + '/#/wa'); await p.waitForSelector('#wa-coll');
    await p.fill('#wa-cd', DATE); await p.click('#wa-cgo');
    await p.waitForSelector('section.lg-b .lg-send');
    assert.match(await p.innerText('#lg-w'), /27\.11\.2026/);
    assert.match(await row(p, 'בן').innerText(), /054-3899163/);
    assert.ok(!(await p.innerText('#lg-w')).includes('יום אחר לוי'));
  });

  const I = await mk({ ...devices['iPhone 13'] });
  await step('אייפון: נפתח wa.me עם המספר של בן; מעבר לוואטסאפ וחזרה — ״נפתח בוואטסאפ״ נשאר, ולא נפתחת שיחה נוספת', async () => {
    await I.p.evaluate(() => localStorage.removeItem('lgsend:v1'));
    await openLedger(I.p);
    await row(I.p, 'בן').locator('[data-lgs-send]').click(); await I.p.waitForTimeout(1000);
    assert.strictEqual(I.chats.length, 1); assert.ok(I.chats[0].startsWith('https://wa.me/972543899163?text='), I.chats[0].slice(0, 60));
    await I.p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    await I.p.waitForTimeout(500);
    await I.p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
    await I.p.waitForTimeout(1500);
    assert.match(await row(I.p, 'בן').innerText(), /נפתח בוואטסאפ/); assert.strictEqual(I.chats.length, 1);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

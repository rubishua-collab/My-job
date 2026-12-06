// בדיקת קבלה: ״חשבון חודשי עם שותף״ — תבנית אחת לכל השותפים (החשבון עם צחי), נתונים בדויים בלבד.
// אושר ונובמבר 2026 (100,000 · ריבית 6,450 · 60/40 → 103,870), צחי נובמבר 2026 (200,000 + 11,371 · ריבית 27,113.38 → 223,639.03),
// החזרי קרן לפירוט בלבד, תיקון חשבונות ישנים (מיגרציה + שרשרת), שמירה חוזרת זהה, הגדרות שותף (100%), ״מחק חשבון״.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const { DatabaseSync } = require('node:sqlite');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8651, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pl-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 1200)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
const ENV = { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' };
let srv = null;
const start = async () => { srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: ENV, stdio: ['ignore', 'pipe', 'pipe'] }); let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 80 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200)); if (!log.includes('פועל')) throw new Error('server: ' + log); };
const stop = async () => { if (!srv) return; const s = srv; srv = null; await new Promise(r => { s.on('exit', r); s.kill(); }); };
process.on('exit', () => { try { srv && srv.kill(); } catch { /* */ } });

// שורות גבייה בדויות: ריבית וקרן בנפרד (תשלום שכולל את שניהם — רק הריבית נכנסת לחלוקה)
const OSHER = [{ n: 'בדוי א', i: 2000, p: 5000 }, { n: 'בדוי ב', i: 1450, p: 0 }, { n: 'בדוי ג', i: 3000, p: 7400 }]; // 6,450 / 12,400
const TZACHI = [{ n: 'בדוי ד', i: 20000, p: 3000 }, { n: 'בדוי ה', i: 7113.38, p: 1500 }]; // 27,113.38

(async () => {
  await start();
  const b = await chromium.launch(); const errs = [];
  let ctx, p, api;
  const login = async () => {
    ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    api = async (m, u, body, ok = true) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (ok && !r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return ok ? j : { status: r.status(), ...j }; };
  };
  await login();

  // ---- ״נתונים ישנים״: חשבונות כפי שנשמרו לפני התיקון (אושר בלי הגדרות קו; צחי עם קרן פתיחה שאושרה ידנית) ----
  let OS, TZ, OSN, TZN;
  await step('הכנה: שני שותפים בדויים וחשבונות נובמבר 2026 כפי שנשמרו בגרסה הקודמת', async () => {
    OS = (await api('POST', '/api/partners', { name: 'אושר', rp: 40, opId: 'p1' })).id;
    TZ = (await api('POST', '/api/partners', { name: 'צחי', rp: 40, opId: 'p2' })).id;
    OSN = (await api('POST', '/api/pmonths', { pid: OS, month: '2026-11', rp: 40, rows: OSHER, file: 'osher.xlsx', opId: 'm1' })).id;
    TZN = (await api('POST', '/api/pmonths', { pid: TZ, month: '2026-11', rp: 40, rows: TZACHI, file: 'tz.xlsx', opId: 'm2' })).id;
    await stop();
    const db = new DatabaseSync(path.join(DATA, 'yoman.sqlite'));
    const upd = (col, id, f) => { const r = db.prepare('SELECT data FROM docs WHERE col=? AND id=?').get(col, id); const d = JSON.parse(r.data); f(d); db.prepare('UPDATE docs SET data=? WHERE col=? AND id=?').run(JSON.stringify(d), col, id); };
    // אושר: בלי הגדרות קו, ״קרן קיימת״ 100,000 וקרן סופית מנופחת (החזרי הקרן נספרו בקרן): 12,400 + 3,870 + 100,000 = 116,270
    upd('partners', OS, d => { delete d.inv; delete d.ss; });
    upd('accounts', OSN, d => { d.keren = 100000; d.finalKeren = 116270; delete d.ss; d.courier = 0; delete d.worker; });
    // צחי: השקעה 200,000, קרן פתיחה שאושרה 211,371 (בלי ״גידול קודם״ כשדה), משלוחים 4,000
    upd('partners', TZ, d => { d.inv = { amount: 200000, open: { month: '2026-11', amount: 211371, at: 1, by: 'בדיקה' } }; d.ss = 50; });
    upd('accounts', TZN, d => { d.keren = 211371; d.courier = 4000; d.ss = 50; delete d.worker; d.finalKeren = 999999; });
    db.close();
    await start(); await ctx.close(); await login();
  });

  const acc = (id) => api('GET', '/api/accounts/' + id);
  const calc = async (id) => p.evaluate(async (id) => { const { calcPLine } = await import('/js/calc.js'); const a = await (await fetch('/api/accounts/' + id)).json(); const c = calcPLine(a, a._line.open, a._line.inv, a._line.ssDef); return { ...c, stored: a.finalKeren, keren: a.keren, line: c.line, need: a._line.need, src: a._line.src, later: a._line.later }; }, id);

  await step('אושר, נובמבר 2026: קרן פתיחה 100,000 · ריבית 6,450 → 3,870 לקו, 2,580 למשכורות · הוצאות 0 · קרן סגירה 103,870 (תוקן מ־116,270)', async () => {
    const c = await calc(OSN);
    assert.strictEqual(c.open, 100000); assert.strictEqual(c.interest, 6450); assert.strictEqual(c.line, 3870); assert.strictEqual(c.robi, 2580);
    assert.strictEqual(c.expenses, 0); assert.strictEqual(c.growth, 3870); assert.strictEqual(c.close, 103870); assert.strictEqual(c.accAfter, 3870);
    assert.strictEqual(c.principal, 12400); assert.strictEqual(c.stored, 103870, 'הקרן השמורה תוקנה'); assert.strictEqual(c.keren, 100000);
    assert.strictEqual(c.pay.robiPay + c.pay.partnerPay, 2580); assert.strictEqual(c.pay.robiPay, 1290);
    assert.ok(c.src && c.src.month === '2026-11', 'מסומן שההשקעה נלקחה מ״קרן קיימת״');
    const a = await acc(OSN); assert.strictEqual(a.rows.length, 3, 'שורות הגבייה המקוריות נשמרו'); assert.strictEqual(a.rp, 40, 'האחוזים של החודש נשמרו');
  });

  await step('צחי, נובמבר 2026: 200,000 + 11,371 = 211,371 · קו 16,268.03 · משכורות 10,845.35 (רובי 5,422.68, צחי 5,422.67) · הוצאות 4,000 → גידול 12,268.03 → 223,639.03', async () => {
    const c = await calc(TZN);
    assert.strictEqual(c.invest, 200000); assert.strictEqual(c.accBefore, 11371); assert.strictEqual(c.open, 211371); assert.strictEqual(c.interest, 27113.38);
    assert.strictEqual(c.line, 16268.03); assert.strictEqual(c.robi, 10845.35); assert.strictEqual(c.pay.robiPay, 5422.68); assert.strictEqual(c.pay.partnerPay, 5422.67);
    assert.strictEqual(Math.round((c.pay.robiPay + c.pay.partnerPay) * 100), Math.round(c.robi * 100), 'שתי המשכורות = סכום המשכורות בדיוק');
    assert.strictEqual(c.expenses, 4000); assert.strictEqual(c.growth, 12268.03); assert.strictEqual(c.close, 223639.03); assert.strictEqual(c.accAfter, 23639.03);
    assert.strictEqual(c.stored, 223639.03, 'יתרה שגויה שנשמרה תוקנה');
    const P = (await api('GET', '/api/partners')).find(x => x.id === TZ); assert.strictEqual(P.inv.growth, 11371);
  });

  await step('אושר: שינוי רק בסכום החזרי הקרן — קרן הסגירה והמשכורות זהות', async () => {
    const before = await calc(OSN); const a = await acc(OSN);
    const data = { ...a, rows: a.rows.map((r, i) => i === 0 ? { ...r, p: r.p + 9000 } : r) }; ['_line', 'prev', '_version', '_updatedAt', '_updatedBy', '_times', 'id'].forEach(k => delete data[k]);
    await api('PUT', '/api/accounts/' + OSN, { data, baseVersion: a._version, opId: 'pp1' });
    const after = await calc(OSN);
    assert.strictEqual(after.principal, 21400); assert.strictEqual(after.close, before.close); assert.strictEqual(after.pay.robiPay, before.pay.robiPay); assert.strictEqual(after.pay.partnerPay, before.pay.partnerPay); assert.strictEqual(after.stored, 103870);
  });

  await step('שמירה חוזרת של אותו חשבון (פעמיים) מחזירה בדיוק את אותה תוצאה', async () => {
    for (const id of [TZN, OSN]) { const c0 = await calc(id);
      for (let k = 0; k < 2; k++) { const a = await acc(id); const data = { ...a }; ['_line', 'prev', '_version', '_updatedAt', '_updatedBy', '_times', 'id'].forEach(x => delete data[x]); await api('PUT', '/api/accounts/' + id, { data, baseVersion: a._version, opId: 'rs' + id + k }); }
      const c1 = await calc(id); assert.deepStrictEqual([c1.open, c1.close, c1.pay.robiPay, c1.pay.partnerPay, c1.stored], [c0.open, c0.close, c0.pay.robiPay, c0.pay.partnerPay, c0.stored]); }
  });

  let OSD;
  await step('חודש נוסף: קרן הפתיחה של דצמבר = קרן הסגירה של נובמבר; בסיכום — יתרת הקו היא הסגירה של החודש האחרון (לא סכום)', async () => {
    OSD = (await api('POST', '/api/pmonths', { pid: OS, month: '2026-12', rp: 40, rows: [{ n: 'בדוי א', i: 1000, p: 2000 }], file: 'osher-dec.xlsx', opId: 'm3' })).id;
    const c = await calc(OSD); assert.strictEqual(c.open, 103870); assert.strictEqual(c.close, 104470); assert.strictEqual(c.keren, 103870);
    const H = await api('GET', '/api/pmonths?p=' + OS);
    assert.strictEqual(H.total.line.close, 104470); assert.strictEqual(H.total.final, 104470); assert.strictEqual(H.total.line.acc, 4470);
    assert.strictEqual(H.total.line.robiPay + H.total.line.partnerPay, 2980);
  });

  await step('הגדרות שותף: זוג אחוזים שלא מסתכם ב־100% נדחה; שינוי גידול קודם מחשב מחדש את כל החודשים לפי הסדר', async () => {
    let r = await api('POST', '/api/partners', { id: OS, invest: 100000, growth: 0, rp: 40, lp: 50, ss: 50, ssP: 50, opId: 'bad1' }, false); assert.strictEqual(r.status, 400); assert.match(r.error || r.message || JSON.stringify(r), /100%/);
    r = await api('POST', '/api/partners', { id: OS, invest: 100000, growth: 0, rp: 40, lp: 60, ss: 70, ssP: 20, opId: 'bad2' }, false); assert.strictEqual(r.status, 400);
    await api('POST', '/api/partners', { id: OS, invest: 90000, growth: 10000, rp: 40, lp: 60, ss: 50, ssP: 50, worker: 0, courier: 0, opId: 'ok1' });
    const n = await calc(OSN), d = await calc(OSD); assert.strictEqual(n.open, 100000); assert.strictEqual(n.accBefore, 10000); assert.strictEqual(n.close, 103870); assert.strictEqual(n.accAfter, 13870); assert.strictEqual(d.open, 103870);
    assert.ok(!n.src, 'אחרי שמירת ההגדרות — אין יותר סימון ״נלקח מקרן קיימת״');
  });

  await step('שינוי אחוזים לחודש מסוים: נשמר בחודש בלבד; ברירת המחדל של השותף לא משתנה; החודש הבא מתעדכן', async () => {
    const a = await acc(OSN); const data = { ...a, rp: 50, ss: 60 }; ['_line', 'prev', '_version', '_updatedAt', '_updatedBy', '_times', 'id'].forEach(k => delete data[k]);
    await api('PUT', '/api/accounts/' + OSN, { data, baseVersion: a._version, opId: 'ov1' });
    const n = await calc(OSN), d = await calc(OSD); assert.strictEqual(n.line, 3225); assert.strictEqual(n.pay.robiPay, 1935); assert.strictEqual(n.pay.partnerPay, 1290); assert.strictEqual(d.open, 103225);
    const P = (await api('GET', '/api/partners')).find(x => x.id === OS); assert.strictEqual(P.rp, 40); assert.strictEqual(P.ss, 50);
    const a2 = await acc(OSN); const back = { ...a2, rp: 40, ss: 50 }; ['_line', 'prev', '_version', '_updatedAt', '_updatedBy', '_times', 'id'].forEach(k => delete back[k]);
    await api('PUT', '/api/accounts/' + OSN, { data: back, baseVersion: a2._version, opId: 'ov2' });
  });

  await step('תצוגה: שני כרטיסי משכורת עם שמות, סה״כ משכורות, קרן הקו בסוף החודש, וטבלת ״קרן הקו״ בסדר של צחי', async () => {
    await p.goto(URL + '/#/acc/' + TZN); await p.waitForSelector('.pl-break');
    const cards = await p.$$eval('.pm-band .pl-paycard', els => els.map(e => [e.querySelector('span').textContent.trim(), e.querySelector('b').textContent]));
    assert.deepStrictEqual(cards.map(c => c[0]), ['משכורת רובי', 'משכורת צחי']); assert.deepStrictEqual(cards.map(c => numOf(c[1])), [5422.68, 5422.67]);
    assert.match(await p.innerText('.pm-band .pl-paynote'), /10,845\.35/); assert.strictEqual(numOf(await p.innerText('.pm-band .pm-close b')), 223639.03);
    const labels = await p.$$eval('.pl-break tr td:first-child', els => els.map(e => e.textContent.trim()));
    const want = [/^השקעה מקורית/, /^גידול מצטבר עד תחילת החודש/, /^קרן הפתיחה/, /^ריבית שנגבתה החודש/, /^חלק הריבית שהופרש לקו/, /^יתרת הריבית למשכורות/, /משכורת רובי/, /משכורת צחי/, /^הוצאות הקו/, /^גידול נטו החודש/, /^קרן הקו בסוף החודש/, /^גידול מצטבר מאז ההשקעה המקורית/];
    assert.strictEqual(labels.length, want.length, labels.join(' | ')); want.forEach((rx, i) => assert.match(labels[i], rx));
    const vals = await p.$$eval('.pl-break tr td.a', els => els.map(e => e.textContent)); assert.deepStrictEqual(vals.map(numOf), [200000, 11371, 211371, 27113.38, 16268.03, 10845.35, 5422.68, 5422.67, -4000, 12268.03, 223639.03, 23639.03]);
    assert.match(await p.innerText('.pl-princ'), /החזרי קרן שנגבו מלקוחות: 4,500/);
    await p.screenshot({ path: path.join(DATA, 'tzachi.png'), fullPage: true });
  });

  await step('אושר באותה תצוגה: כרטיסים ״משכורת רובי״ / ״משכורת אושר״, החזרי קרן 12,400 בשורה נפרדת', async () => {
    await p.goto(URL + '/#/acc/' + OSN); await p.waitForSelector('.pl-break');
    const cards = await p.$$eval('.pm-band .pl-paycard > span', els => els.map(e => e.textContent.trim())); assert.deepStrictEqual(cards, ['משכורת רובי', 'משכורת אושר']);
    assert.strictEqual(numOf(await p.innerText('.pm-band .pm-close b')), 103870);
    assert.match(await p.innerText('.pl-princ'), /21,400/); // אחרי שינוי הקרן בבדיקה הקודמת — עדיין מופיע רק לפירוט
  });

  await step('לשונית השותף: הגדרות, יתרת הקו = הסגירה של החודש האחרון, משכורות לכל חודש; PDF באותו חישוב', async () => {
    await p.goto(URL + '/#/accounts'); await p.waitForSelector('.chip[data-k="pmonth"]'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('#pm-new');
    await p.selectOption('#pm-p', OS); await p.waitForSelector('#pm-hist .pm-row');
    assert.strictEqual(numOf(await p.innerText('#pm-tot-final')), 104470);
    assert.match(await p.innerText('#pm-pct'), /השקעה מקורית/); assert.match(await p.innerText('#pm-pct'), /רובי 50%/);
    const html = await p.evaluate(async (id) => { const { reportHTML } = await import('/js/features/reports-print.js'); const a = await (await fetch('/api/accounts/' + id)).json(); return reportHTML(a); }, TZN);
    for (const t of ['5,422.68', '5,422.67', '223,639.03', 'יתרת הריבית למשכורות', 'הוצאות הקו', 'החזרי קרן שנגבו מלקוחות']) assert.ok(html.includes(t), 'PDF: ' + t);
  });

  await step('הגדרות השותף בטופס: זוג אחוזים שלא מסתכם ב־100% — הודעה; שמירה תקינה', async () => {
    await p.click('#pm-pct-ed'); await p.waitForSelector('#pmpf');
    await p.fill('#pm-lp', '60'); assert.strictEqual(await p.inputValue('#pm-rp'), '40', 'השדה השני משלים ל־100%');
    await p.fill('#pmp-sr', '50'); await p.$eval('#pmp-sp', e => { e.value = '40'; }); // ערך שלא מסתכם (בלי השלמה אוטומטית)
    await p.click('#pmpf button[type=submit]'); await p.waitForSelector('#pmp-err .note'); assert.match(await p.innerText('#pmp-err'), /100%/);
    await p.fill('#pmp-sr', '50'); await p.fill('#pmp-w', '0'); await p.click('#pmpf button[type=submit]'); await p.waitForSelector('#pmpf', { state: 'detached' });
  });

  await step('״מחק חשבון״ מתוך רשימת החודשים: אישור עם שם השותף והחודש + חודשים מאוחרים; רק החשבון נמחק, דצמבר מחושב מחדש', async () => {
    let msg = ''; p.once('dialog', d => { msg = d.message(); d.accept(); });
    await p.click(`[data-pmdel="${OSN}"]`); await p.waitForFunction((id) => !document.querySelector(`[data-pmdel="${id}"]`), OSN);
    assert.match(msg, /^למחוק את החשבון של אושר לנובמבר 2026\?/); assert.match(msg, /חודש אחד מאוחר יותר/); assert.match(msg, /יחושב מחדש|תחושב מחדש/);
    const r = await api('GET', '/api/accounts/' + OSN, undefined, false); assert.ok(r.status === 404 || r.status === 410, 'החשבון נמחק');
    const d = await calc(OSD); assert.strictEqual(d.open, 100000, 'דצמבר הוא עכשיו החודש הראשון: השקעה + גידול קודם'); assert.strictEqual(d.stored, 100600);
    assert.ok((await api('GET', '/api/partners')).some(x => x.id === OS), 'השותף נשאר');
  });

  await step('״מחק חשבון״ מתוך החשבון (ביטול לא מוחק; אישור מוחק וחוזר לרשימה)', async () => {
    await p.goto(URL + '/#/acc/' + TZN); await p.waitForSelector('#pm-del');
    let msg = ''; p.once('dialog', d => { msg = d.message(); d.dismiss(); }); await p.click('#pm-del'); await p.waitForTimeout(300);
    assert.match(msg, /^למחוק את החשבון של צחי לנובמבר 2026\?/); assert.ok(!/מאוחר/.test(msg)); assert.ok((await acc(TZN)).id);
    p.once('dialog', d => d.accept()); await p.click('#pm-del'); await p.waitForFunction(() => location.hash === '#/accounts');
    const r = await api('GET', '/api/accounts/' + TZN, undefined, false); assert.ok(r.status >= 400);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); await stop();
  const ok = results.filter(r => r.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

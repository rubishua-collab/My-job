// בדיקת קבלה: ״תנאי ההלוואה ולוח הסילוקין״ — ״החזר קבוע״: מזינים ריבית + החזר קבוע, ומספר התשלומים מחושב לבד
// (ריבית על יתרת הקרן הפוחתת, התשלום האחרון סוגר בדיוק). ״מספר תשלומים״: ריבית + מספר → ההחזר מחושב. באייפון.
// כולל: 5 המקרים שנדרשו, ללא ריבית, החזר שלא מכסה את הריבית, ריבית ריקה ≠ 0, מעבר שבועי/חודשי ובין השיטות,
// שמירה ופתיחה מחדש, בדיקת השרת (אותה בדיקה), בקשה ישנה (החזר + מספר תשלומים) שנשמרת כמו שהיא, ו״הלוואות״.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8577, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-fp-'));
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-fp-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
const ag = (x) => Math.round(x * 100);
const F2 = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
(async () => {
  const C = await import(path.join(ROOT, 'public/js/calc.js'));
  const LR = await import(path.join(ROOT, 'public/js/loan-renew.js'));
  // בקשה ישנה (נשמרה בשיטה הקודמת: החזר 2,600 × 10, ריבית מחושבת) — נכתבת ישר למסד לפני הפעלת השרת
  const legT = { type: 'week', mode: 'pay', auto: 1, nIn: '10', n: '10', payAmt: '2600', first: '', date: DATE };
  { const L = LR.loanFromTerms(legT, { amount: 20000, date: DATE }); legT.rate = String(L.rate); }
  const legSched = LR.schedSnap(LR.loanFromTerms(legT, { amount: 20000, date: DATE }));
  execFileSync(process.execPath, ['--no-warnings', '--input-type=module', '-e', `import { putDoc } from './server/db.js'; putDoc('loan_requests', 'Qlegacy', ${JSON.stringify({ name: 'בקשה ישנה', amount: 20000, date: DATE, phone: '', note: '', chk: 10, lk: 'new', terms: legT, sched: legSched, created: new Date().toISOString() })}, { user: { name: 'seed' } });`], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA } });

  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const call = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); return { ok: r.ok(), status: r.status(), j: await r.json() }; };
  const api = async (m, u, body) => { const r = await call(m, u, body); if (!r.ok) throw new Error(u + ': ' + JSON.stringify(r.j)); return r.j; };
  const rowsOf = (sel) => p.locator(sel + ' tbody tr').evaluateAll(trs => trs.map(tr => [...tr.children].map(td => td.textContent.replace(/\s+/g, ' ').replace(/[‎‏]/g, '').trim())));
  const prev = () => p.innerText('#rq-t-prev');
  const nOut = () => p.innerText('#rq-t-nOut');
  const saved = () => p.waitForFunction(() => document.querySelector('#rq-form').hidden);
  const open = async () => { await p.goto(URL + '/#/requests-manage'); await p.waitForSelector('#rq-new'); await p.click('#rq-new'); await p.waitForSelector('#rq-form:not([hidden])'); };
  // אותו חישוב כמו המסך (מנוע הלוח הקיים) + בדיקת איזון עד האגורה
  const expect = (amount, type, rate, pay) => { const L = { amount, type, rate, payAmt: pay, mode: 'pay', date: DATE }; const s = C.lnSchedule(L); return { s, F: s && LR.schedFacts(L, s), err: s && LR.schedVerify(L, s) }; };
  const fillPay = async (amount, type, rate, pay) => {
    await p.fill('#rq-f-amount', String(amount)); await p.click(type === 'week' ? '#rq-t-segW' : '#rq-t-segM');
    await p.fill('#rq-t-rate', String(rate)); await p.fill('#rq-t-pay', String(pay));
  };
  const checkCase = async (amount, type, rate, pay) => {
    await fillPay(amount, type, rate, pay); await p.waitForSelector('#rq-t-sched tbody tr');
    const E = expect(amount, type, rate, pay); assert.ok(E.s, 'יש לוח'); assert.strictEqual(E.err, null, 'איזון: ' + E.err);
    const t = await prev(), R = await rowsOf('#rq-t-sched');
    assert.strictEqual(await nOut(), String(E.F.n), 'מספר התשלומים המחושב בשדה');
    assert.match(t, new RegExp('מספר תשלומים \\(מחושב\\)\\s*' + E.F.n + '\\b'));
    assert.match(t, new RegExp('תשלומים מלאים\\s*' + E.F.full + '\\b'));
    assert.ok(t.includes(F2(E.F.last)), 'התשלום האחרון ' + F2(E.F.last));
    assert.ok(t.includes(F2(E.s.totalInt)) && t.includes(F2(E.s.totalPay)), 'סה״כ ריבית / להחזר');
    assert.match(t, /סכום ההלוואה/); assert.match(t, /ריבית ל(שבוע|חודש)/); assert.match(t, /תשלום ראשון/); assert.match(t, /תאריך התשלום האחרון/); assert.match(t, new RegExp('משך ההלוואה\\s*' + E.F.n + ' ' + (type === 'week' ? 'שבועות' : 'חודשים')));
    assert.strictEqual(R.length, E.F.n); assert.strictEqual(R[R.length - 1][6], '0.00 ₪', 'יתרת סיום 0.00');
    // כל שורה בטבלה = הלוח המחושב, ואין תשלום גבוה מההחזר
    R.forEach((r, i) => { const x = E.s.rows[i]; assert.deepStrictEqual([r[2], r[3], r[4], r[5], r[6]], [x.open, x.payment, x.interest, x.principal, x.close].map(v => F2(v) + ' ₪'), 'שורה ' + (i + 1)); assert.ok(ag(x.payment) <= ag(pay)); });
    return E;
  };

  await step('״החזר קבוע״ (אייפון): אין שדה מספר תשלומים — יש ריבית והחזר; 20,000 · שבועי · 2.5% · 2,000 → בדיוק הדוגמה שלך', async () => {
    await open(); await p.fill('#rq-f-name', 'בדיקת החזר קבוע');
    await p.click('#rq-t-segP');
    assert.ok(await p.locator('#rq-t-n').isHidden(), 'שדה מספר התשלומים לא מוצג'); assert.ok(await p.locator('#rq-t-rate').isVisible(), 'שדה הריבית מוצג'); assert.ok(await p.locator('#rq-t-pay').isVisible());
    assert.strictEqual(await p.evaluate(() => document.querySelector('#rq-t-nOut').tagName), 'OUTPUT', 'מספר התשלומים — תוצאה לקריאה בלבד');
    const E = await checkCase(20000, 'week', 2.5, 2000);
    const R = await rowsOf('#rq-t-sched');
    assert.deepStrictEqual(R[0].slice(2), ['20,000.00 ₪', '2,000.00 ₪', '500.00 ₪', '1,500.00 ₪', '18,500.00 ₪']);
    assert.deepStrictEqual(R[1].slice(2), ['18,500.00 ₪', '2,000.00 ₪', '462.50 ₪', '1,537.50 ₪', '16,962.50 ₪']);
    assert.strictEqual(E.F.n, 12); assert.strictEqual(E.F.full, 11);
    await p.locator('#rq-terms').screenshot({ path: path.join(SHOTS, 'iphone-pay.png') });
    console.log('   20,000/2.5%/2,000 →', E.F.n, 'תשלומים,', E.F.full, 'מלאים, אחרון', E.F.last, ', ריבית', E.s.totalInt, ', סה״כ', E.s.totalPay);
  });
  await step('המקרים שנדרשו: 24,000·1.25%·2,000 · 50,000·0.875%·1,000 (שבועי) · 20,000·5%·2,000 · 15,000·10%·3,000 (חודשי) — חישוב מיידי, מאוזן עד האגורה', async () => {
    for (const [a, t, r, pay] of [[24000, 'week', 1.25, 2000], [50000, 'week', 0.875, 1000], [20000, 'month', 5, 2000], [15000, 'month', 10, 3000]]) {
      const E = await checkCase(a, t, r, pay); console.log('  ', a + '/' + r + '%/' + pay, t === 'week' ? 'שבועי' : 'חודשי', '→', E.F.n, 'תשלומים,', E.F.full, 'מלאים, אחרון', E.F.last, ', ריבית', E.s.totalInt, ', סה״כ', E.s.totalPay);
    }
  });
  await step('הלוואה ללא ריבית (0% שהוזן במפורש): 10,000 · 1,500 → 7 תשלומים, האחרון 1,000; ריבית ריקה ≠ 0%', async () => {
    const E = await checkCase(10000, 'week', 0, 1500); assert.strictEqual(E.F.n, 7); assert.strictEqual(E.F.last, 1000); assert.strictEqual(E.s.totalInt, 0);
    await p.fill('#rq-t-rate', ''); assert.match(await prev(), /הזן את אחוז הריבית השבועית \(ללא ריבית — הזן 0\)/); assert.ok(await p.locator('#rq-t-schedW').isHidden(), 'ריבית ריקה — אין לוח'); assert.strictEqual(await nOut(), '—');
    await p.click('#rq-save'); assert.match(await p.innerText('#rq-form-msg'), /הזן את אחוז הריבית השבועית/); // לא נשמר כ-0%
  });
  await step('החזר שלא מכסה את הריבית: 20,000 · 2.5% · 500 (שווה לריבית) ו-400 → עצירה והודעה ברורה, בלי לוח', async () => {
    for (const pay of [500, 400]) {
      await fillPay(20000, 'week', 2.5, pay);
      const t = await prev(); assert.match(t, /ההחזר אינו מספיק להקטנת הקרן: הריבית בתשלום הראשון היא 500 ₪/); assert.ok(await p.locator('#rq-t-schedW').isHidden());
    }
    await p.click('#rq-save'); assert.match(await p.innerText('#rq-form-msg'), /ההחזר אינו מספיק להקטנת הקרן/);
  });
  await step('מעבר שבועי ↔ חודשי ובין השיטות: חישוב מחדש מיידי, ובלי השפעה של נתוני השיטה השנייה', async () => {
    await fillPay(20000, 'week', 2.5, 2000); assert.strictEqual(await nOut(), '12');
    await p.click('#rq-t-segM'); assert.strictEqual(await p.innerText('#rq-t-rateL'), 'ריבית לחודש (%)'); assert.strictEqual((await p.innerText('#rq-t-payL')).trim(), 'החזר חודשי קבוע (₪)');
    assert.match(await prev(), /משך ההלוואה\s*12 חודשים/); await p.click('#rq-t-segW'); assert.match(await prev(), /משך ההלוואה\s*12 שבועות/);
    // ״מספר תשלומים״: 10 תשלומים → ההחזר מחושב; ההחזר הקבוע 2,000 לא משפיע
    await p.click('#rq-t-segN'); assert.ok(await p.locator('#rq-t-pay').isHidden() && await p.locator('#rq-t-nOut').isHidden()); assert.ok(await p.locator('#rq-t-n').isVisible());
    await p.fill('#rq-t-n', '10'); await p.waitForSelector('#rq-t-sched tbody tr');
    const sN = C.lnSchedule({ amount: 20000, rate: 2.5, n: 10, type: 'week', mode: 'n', date: DATE });
    assert.match(await prev(), new RegExp('תשלום שבועי קבוע\\s*' + F2(sN.pay).replace(/\./g, '\\.'))); assert.strictEqual((await rowsOf('#rq-t-sched')).length, 10);
    // חזרה ל״החזר קבוע״: 10 התשלומים לא משפיעים — שוב 12 תשלומים
    await p.click('#rq-t-segP'); assert.strictEqual(await nOut(), '12'); assert.strictEqual((await rowsOf('#rq-t-sched')).length, 12);
    await p.click('#rq-t-segN'); assert.strictEqual(await p.inputValue('#rq-t-n'), '10'); assert.strictEqual((await rowsOf('#rq-t-sched')).length, 10);
    await p.click('#rq-t-segP');
  });
  let Q;
  await step('שמירה ופתיחה מחדש: נשמר בלי מספר תשלומים (ריבית + החזר), הלוח בשרת = הלוח במסך, ואחרי פתיחה — אותו לוח', async () => {
    await fillPay(20000, 'week', 2.5, 2000); await p.waitForSelector('#rq-t-sched tbody tr');
    const tbl = await p.innerHTML('#rq-t-sched');
    await p.click('#rq-save'); await saved();
    Q = (await api('GET', '/api/docs/loan_requests')).find(x => x.name === 'בדיקת החזר קבוע');
    assert.strictEqual(Q.terms.mode, 'pay'); assert.strictEqual(Q.terms.rate, '2.5'); assert.strictEqual(Q.terms.payAmt, '2000'); assert.ok(!('n' in Q.terms), 'מספר תשלומים לא נשמר כקלט'); assert.ok(!Q.terms.auto);
    const E = expect(20000, 'week', 2.5, 2000);
    assert.strictEqual(Q.sched.n, 12); assert.strictEqual(Q.sched.totalPay, E.s.totalPay); assert.strictEqual(Q.sched.totalInt, E.s.totalInt); assert.strictEqual(Q.sched.rows[11].close, 0);
    await p.reload(); const card = p.locator('.rq-item', { hasText: 'בדיקת החזר קבוע' }); await card.waitFor();
    assert.match(await card.textContent(), /12 תשלומים/);
    await card.locator('[data-rq-edit]').click(); await p.waitForSelector('#rq-t-sched tbody tr');
    assert.strictEqual(await p.getAttribute('#rq-t-segP', 'aria-pressed'), 'true'); assert.strictEqual(await p.getAttribute('#rq-t-segW', 'aria-pressed'), 'true');
    assert.strictEqual(await p.inputValue('#rq-t-rate'), '2.5'); assert.strictEqual(await p.inputValue('#rq-t-pay'), '2000'); assert.strictEqual(await nOut(), '12');
    assert.strictEqual(await p.innerHTML('#rq-t-sched'), tbl, 'אותו לוח אחרי פתיחה מחדש');
    await p.click('#rq-save'); await saved(); // שמירה בלי שינוי — אותו לוח
    const Q2 = await api('GET', '/api/docs/loan_requests/' + Q.id); assert.deepStrictEqual(Q2.sched, Q.sched);
  });
  await step('השרת בודק בעצמו: ריבית ריקה, החזר שלא מכסה ריבית ושיטה ישנה נדחים; לוח שנשלח שגוי מוחלף בלוח הנכון', async () => {
    const base = await api('GET', '/api/docs/loan_requests/' + Q.id); const { id, _version, ...d } = base;
    let r = await call('PUT', '/api/docs/loan_requests/' + Q.id, { data: { ...d, terms: { ...d.terms, rate: '' } }, opId: 's1' }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /הזן את אחוז הריבית/);
    r = await call('PUT', '/api/docs/loan_requests/' + Q.id, { data: { ...d, terms: { ...d.terms, payAmt: '500' } }, opId: 's2' }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /ההחזר אינו מספיק להקטנת הקרן/);
    r = await call('POST', '/api/docs/loan_requests', { data: { ...d, name: 'ישן', terms: { ...legT } }, opId: 's3' }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /רענן את האפליקציה/);
    r = await call('PUT', '/api/docs/loan_requests/' + Q.id, { data: { ...d, terms: { ...d.terms, payAmt: '2500' }, sched: { ...d.sched, totalPay: 1 } }, opId: 's4' }); assert.ok(r.ok, JSON.stringify(r.j));
    const Q3 = await api('GET', '/api/docs/loan_requests/' + Q.id), E = expect(20000, 'week', 2.5, 2500);
    assert.strictEqual(Q3.sched.totalPay, E.s.totalPay); assert.strictEqual(Q3.sched.n, E.F.n);
    r = await call('POST', '/api/docs/loans', { data: { name: 'x', amount: 5000, rate: '', type: 'week', mode: 'pay', payAmt: 500, date: DATE, paid: {} }, opId: 's5' }); assert.strictEqual(r.status, 400);
    r = await call('POST', '/api/docs/loans', { data: { name: 'x', amount: 5000, rate: 2, type: 'week', mode: 'pay', payAmt: 100, date: DATE, paid: {} }, opId: 's6' }); assert.strictEqual(r.status, 400);
  });
  await step('בקשה ישנה (החזר 2,600 × 10, ריבית מחושבת): נפתחת עם אותו לוח בדיוק ונשמרת בלי שינוי; שינוי שדה — חישוב לפי ריבית והחזר', async () => {
    await p.goto(URL + '/#/requests-manage'); const card = p.locator('.rq-item', { hasText: 'בקשה ישנה' }); await card.waitFor();
    await card.locator('[data-rq-edit]').click(); await p.waitForSelector('#rq-t-sched tbody tr');
    assert.ok(await p.locator('#rq-t-legacy').isVisible(), 'הודעת השיטה הקודמת');
    const R = await rowsOf('#rq-t-sched'); assert.strictEqual(R.length, 10); assert.ok(R.every(r => r[3] === '2,600.00 ₪'));
    await p.click('#rq-save'); await saved();
    const L1 = await api('GET', '/api/docs/loan_requests/Qlegacy'); assert.strictEqual(L1.terms.auto, 1); assert.deepStrictEqual(L1.sched, legSched, 'הלוח הישן לא השתנה');
    await card.locator('[data-rq-edit]').click(); await p.waitForSelector('#rq-t-sched tbody tr');
    await p.fill('#rq-t-rate', '5'); assert.ok(await p.locator('#rq-t-legacy').isHidden());
    const E = expect(20000, 'week', 5, 2600); assert.strictEqual(await nOut(), String(E.F.n));
    await p.click('#rq-cancel');
    const L2 = await api('GET', '/api/docs/loan_requests/Qlegacy'); assert.deepStrictEqual(L2.sched, legSched, 'ביטול — בלי שינוי');
  });
  await step('״הלוואות״ (+ הלוואה חדשה): אותו רכיב — החזר קבוע בלי מספר תשלומים, ריבית ריקה נחסמת, שמירה לפי ריבית והחזר', async () => {
    await p.goto(URL + '/#/loans'); await p.waitForSelector('#ln-new'); await p.click('#ln-new'); await p.click('#ln-seg-p');
    assert.ok(await p.locator('#ln-f-rate').isVisible()); assert.ok(await p.locator('#ln-l-n').isHidden()); assert.ok(await p.locator('#ln-l-nout').isVisible());
    await p.fill('#ln-f-name', 'לווה בדיקה'); await p.fill('#ln-f-amount', '15000'); await p.click('#ln-seg-m'); await p.fill('#ln-f-pay', '3000');
    await p.click('#ln-save'); assert.match(await p.innerText('#ln-form-msg'), /הזן את אחוז הריבית החודשית/);
    await p.fill('#ln-f-rate', '10'); assert.strictEqual(await p.innerText('#ln-n-out'), '8');
    await p.click('#ln-save'); await p.waitForSelector('#ln-detail .ln-dh h2:text-is("לווה בדיקה")');
    const L = (await api('GET', '/api/docs/loans')).find(x => x.name === 'לווה בדיקה'); const s = C.lnSchedule(L);
    assert.strictEqual(L.mode, 'pay'); assert.strictEqual(s.rows.length, 8); assert.strictEqual(LR.schedVerify(L, s), null); assert.strictEqual(s.totalPay, expect(15000, 'month', 10, 3000).s.totalPay);
    assert.deepStrictEqual(errs, []);
  });
  console.log('   צילומים:', SHOTS);
  await b.close(); srv.kill();
  const bad = results.filter(r => !r.ok).length; console.log(`\n${results.length - bad}/${results.length} עברו`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

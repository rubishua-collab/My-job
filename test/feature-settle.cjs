// ״סיכום חשבון״ לכל גובה (דף האיסוף, דף הגבייה של הגובה ושל המנהל, PDF) — נתונים בדויים בלבד, מסד ריק, בלי וואטסאפ.
// המקרה המחייב: סנטה — 7 חייבים: 950/700, 600 מלא, 850 מלא, 1800/1500, 3100/1000, 1000 מלא, 750/700
//   → 3 שילמו במלואם, 4 חלקית, 0 לא שילמו, 4 עם יתרה פתוחה; 9,050 חובות, 6,350 נאסף, 2,700 נותר.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8652, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-stl-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 500)); } };
const SANTA = 'סנטה', BB = 'גובה דמה ב', CC = 'גובה דמה ג', DD = 'גובה דמה ד', MGR = 'רובי';
const T = (s) => String(s || '').replace(/\s+/g, ' ');

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', OWNER_NAME: MGR, COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  const shots = process.env.SHOTS;
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ' ' + JSON.stringify(j)); return j; };
  const put = async (id, fn, op) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: op || 'put' + Math.random() }); };
  const G = (n, a, ga, c = SANTA, x = {}) => ({ n, a, c, t: '', s: ga == null ? '' : 'נאסף', ...(ga != null && ga !== a ? { ga } : {}), ...x });
  try {
    await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    await api('GET', '/api/between/summary'); // תחילת ״החשבון בינינו״ — היום
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-stl' })).id;
    await put(W, d => {
      d.entries = [
        G('לקוח דמה 1', 950, 700), G('לקוח דמה 2', 600, 600), G('לקוח דמה 3', 850, 850), G('לקוח דמה 4', 1800, 1500),
        G('לקוח דמה 5', 3100, 1000), G('לקוח דמה 6', 1000, 1000), G('לקוח דמה 7', 750, 700),
        // גובה ב: לקוח עם שני תשלומים חלקיים (חוב אחד שפוצל פעמיים — אותו dg) + לקוח שלא שילם
        G('לקוח דמה 8', 200, 200, BB, { dg: 'D8', dgA: 1000, pp: '1' }), G('לקוח דמה 8', 300, 300, BB, { dg: 'D8', dgA: 1000, pp: '2' }), G('לקוח דמה 8', 500, null, BB, { dg: 'D8', dgA: 1000 }),
        G('לקוח דמה 9', 2000, 2000, BB), G('לקוח דמה 10', 400, null, BB),
        // גובה ג: לא נאסף כלום + הוצאה → יתרה שלילית (המנהל צריך להעביר לו)
        G('לקוח דמה 11', 300, null, CC),
        // גובה ד: נאסף 300 ומסר 300 → מאוזן
        G('לקוח דמה 12', 300, 300, DD),
      ];
      d.expenses = [
        { n: 'דלק', a: 100, c: BB }, { n: 'הלוואה ללקוח דמה', a: 1000, c: BB, lk: 'מתן הלוואה' },
        { n: 'חניה', a: 200, c: CC },
      ];
    }, 'put-stl');
    await api('POST', '/api/between/handover', { c: BB, a: 500, date: DATE, opId: 'h-bb' });
    await api('POST', '/api/between/handover', { c: DD, a: 300, date: DATE, opId: 'h-dd' });
    const stl = async () => (await api('GET', '/api/accounts/' + W))._stl;
    const S = (st, n) => st.list.find(x => x.c === n);

    await step('שרת: סנטה — נאסף 6,350, יתרה סופית 6,350 (אין הוצאות/מסירות), שם המנהל רובי', async () => {
      const st = await stl(); assert.strictEqual(st.mgr, MGR); const s = S(st, SANTA);
      assert.strictEqual(s.got, 6350); assert.strictEqual(s.exp, 0); assert.strictEqual(s.loan, 0); assert.strictEqual(s.hand, 0); assert.strictEqual(s.before, 0); assert.strictEqual(s.after, 6350); assert.strictEqual(s.pre, false);
    });
    await step('שרת: גובה ב — הוצאה 100, הלוואה 1,000, מסר 500 → 2,500−100−1,000−500 = 900 (בלי ניכוי כפול)', async () => {
      const s = S(await stl(), BB); assert.strictEqual(s.got, 2500); assert.strictEqual(s.exp, 100); assert.strictEqual(s.loan, 1000); assert.strictEqual(s.hand, 500); assert.strictEqual(s.after, 900);
    });
    await step('שרת: גובה ג שלילי (−200), גובה ד מאוזן (0); אין שיוך הוצאה לגובה אחר', async () => {
      const st = await stl(); assert.strictEqual(S(st, CC).after, -200); assert.strictEqual(S(st, CC).exp, 200); assert.strictEqual(S(st, DD).after, 0); assert.strictEqual(S(st, SANTA).exp, 0);
    });

    const box = async (p, name) => T(await p.locator(`.stl-box[data-stl="${name}"]`).first().innerText());
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.stl-box[data-stl="' + SANTA + '"]');
    await step('איסוף יום (המסך): ״סיכום חשבון – סנטה״ — 7 לקוחות, 3·4·0, 4 עם יתרה פתוחה, 9,050 / 6,350 / 2,700', async () => {
      const t = await box(o, SANTA);
      assert.ok(t.includes('(7 לקוחות)'), t); assert.ok(t.includes('3 · 4 · 0'), t); assert.ok(t.includes('(4 לקוחות עם יתרה פתוחה)'), t);
      assert.ok(/9,050/.test(t) && /6,350/.test(t) && /2,700/.test(t), t);
      assert.ok(t.includes('נותר אצל סנטה להעברה לרובי'), t); assert.ok(t.includes('סנטה צריך להעביר לרובי 6,350 ₪'), t);
      assert.ok(t.includes('יתרה קודמת'), t);
      if (shots) await o.locator('.stl-box[data-stl="' + SANTA + '"]').first().screenshot({ path: path.join(shots, 'settle-app-santa.png') });
    });
    await step('איסוף יום: גובה ב — לקוח עם שני חלקיים נספר פעם אחת כ״חלקית״; הוצאות מפורטות; הלוואה ומסירה בשורות נפרדות', async () => {
      const t = await box(o, BB);
      assert.ok(t.includes('(3 לקוחות)'), t); assert.ok(t.includes('1 · 1 · 1'), t); assert.ok(t.includes('(2 לקוחות עם יתרה פתוחה)'), t);
      assert.ok(t.includes('הוצאות (1)') && t.includes('דלק'), t); assert.ok(/הלוואות שחולקו מכספי הגבייה 1,000/.test(t), t); assert.ok(/הועבר למנהל 500/.test(t), t);
      assert.ok(t.includes('סנטה') === false, 'בלי ערבוב בין גובים');
      assert.ok(t.includes('גובה דמה ב צריך להעביר לרובי 900 ₪'), t);
    });
    await step('איסוף יום: שלילי — ״רובי צריך להעביר לגובה דמה ג 200 ₪״; מאוזן — ״החשבון סגור ומאוזן – 0 ₪״', async () => {
      assert.ok((await box(o, CC)).includes('רובי צריך להעביר לגובה דמה ג'), await box(o, CC));
      assert.ok((await box(o, DD)).includes('החשבון סגור ומאוזן – 0 ₪'), await box(o, DD));
    });
    await step('טבלה מרכזת בסוף: לכל גובה שורה + סה״כ נאסף / הוצאות / הלוואות / התקבל אצל המנהל / נשאר אצל הגובים / יתרות פתוחות / נטו', async () => {
      const t = T(await o.locator('.stl-sum').first().innerText());
      // נאסף: 6,350+2,500+0+300 = 9,150; הוצאות 100+200 = 300; הלוואות 1,000; התקבל 800; אצל הגובים 6,350+900 = 7,250; נטו 7,250−200 = 7,050
      assert.ok(/סה״כ נאסף מכל הגובים 9,150/.test(t), t); assert.ok(/סה״כ הוצאות 300/.test(t), t); assert.ok(/סה״כ הלוואות שחולקו מכספי הגבייה 1,000/.test(t), t);
      assert.ok(/סה״כ התקבל אצל המנהל 800/.test(t), t); assert.ok(/סה״כ כסף שעדיין נמצא אצל הגובים 7,250/.test(t), t); assert.ok(/צריך להעביר לגובים 200/.test(t), t);
      // יתרות פתוחות: סנטה 2,700 + ב 900 (500+400) + ג 300 = 3,900
      assert.ok(/סה״כ יתרות פתוחות לגבייה מלקוחות 3,900/.test(t), t); assert.ok(/סיכום התחשבנות סופי נטו 7,050/.test(t), t);
    });
    // הדוחות (PDF / הדפסה) — אותו HTML שנכנס לקובץ
    const html = (mod, fn, args) => o.evaluate(async ([m, f, W]) => { const M = await import(m); const a = await (await fetch('/api/accounts/' + W)).json(); const acc = { kind: 'work', date: a.date, entries: a.entries.filter(e => e && (e.n || e.a)), expenses: a.expenses || [], _stl: a._stl };
      const d = document.createElement('div'); d.innerHTML = f === 'workHTML' ? M.workHTML(acc) : M.dayReportHTML(acc, {}); document.body.appendChild(d); const t = d.innerText; d.remove(); return t; }, [mod, fn, W]);
    await step('PDF ״איסוף יומי״ (work-tools) — ״נותר לאסוף (4)״ במקום (0), וסיכום חשבון זהה למסך', async () => {
      const t = T(await html('/js/features/work-tools-lib.js', 'workHTML'));
      assert.ok(/נאסף \(7\) 6,350/.test(t), t.slice(t.indexOf('סנטה'), t.indexOf('סנטה') + 900)); assert.ok(/נותר לאסוף \(4\) 2,700/.test(t), t.slice(t.indexOf('סנטה'), t.indexOf('סנטה') + 900)); assert.ok(!/נותר לאסוף \(0\) 2,700/.test(t));
      assert.ok(t.includes('סנטה צריך להעביר לרובי 6,350 ₪') && t.includes('גובה דמה ב צריך להעביר לרובי 900 ₪') && t.includes('סיכום התחשבנות סופי נטו'), t.slice(-1500));
    });
    await step('PDF ״דוחות״ (reports-print) ו״דוח איסוף יומי — כל הגובים״ — אותם מספרים', async () => {
      const t1 = T(await html('/js/features/reports-print.js', 'workHTML')); assert.ok(/נותר לאסוף \(4\) 2,700/.test(t1)); assert.ok(t1.includes('סנטה צריך להעביר לרובי 6,350 ₪'));
      const t2 = T(await html('/js/features/work-day-pdf.js', 'dayReportHTML')); assert.ok(t2.includes('3 · 4 · 0') && t2.includes('סנטה צריך להעביר לרובי 6,350 ₪') && /סיכום התחשבנות סופי נטו 7,050/.test(t2), t2.slice(-1500));
    });
    await step('דף הגבייה של סנטה (הטלפון) — אותו סיכום', async () => {
      const tok = (await api('POST', '/api/clinks', { c: SANTA, perm: true })).url; const k = new globalThis.URL(tok).searchParams.get('k') || decodeURIComponent(new globalThis.URL(tok).hash.slice(1));
      const cx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const p = await cx.newPage(); p.on('pageerror', e => errs.push('santa: ' + e.message));
      await p.goto(URL + '/coll.html?k=' + encodeURIComponent(k)); await p.waitForSelector('.stl-box');
      const t = T(await p.locator('.stl-box').innerText()); assert.ok(t.includes('3 · 4 · 0') && t.includes('סנטה צריך להעביר לרובי 6,350 ₪'), t);
      assert.strictEqual(await p.locator('.stl-sum').count(), 0, 'הגובה רואה רק את החשבון שלו');
      const j = await (await cx.request.get(URL + '/api/public/coll/' + encodeURIComponent(k))).json(); assert.strictEqual(j.stl.list.length, 1); assert.strictEqual(j.stl.list[0].c, SANTA);
      if (shots) await p.locator('.stl-box').screenshot({ path: path.join(shots, 'settle-coll-santa.png') });
      const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(w <= 1, 'בלי גלילה לרוחב: ' + w);
      await cx.close();
    });
    await step('דף ״איסוף כללי״ של המנהל — סיכום לכל גובה וטבלה מרכזת', async () => {
      const p = await octx.newPage(); await p.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await p.waitForSelector('.stl-box[data-stl="' + SANTA + '"]');
      assert.ok((await box(p, SANTA)).includes('סנטה צריך להעביר לרובי 6,350 ₪')); assert.ok((await box(p, BB)).includes('1 · 1 · 1'));
      assert.ok(/סיכום התחשבנות סופי נטו 7,050/.test(T(await p.locator('.stl-sum').innerText()))); await p.close();
    });
    await step('עריכה וביטול גבייה: ביטול ״נאסף״ אצל לקוח 2 (600) → 2·4·1, נותר 3,300, יתרה 5,750; החזרה → חוזר ל-6,350', async () => {
      await put(W, d => { const e = d.entries.find(x => x.n === 'לקוח דמה 2'); e.s = ''; });
      assert.strictEqual(S(await stl(), SANTA).after, 5750);
      await o.reload(); await o.waitForSelector('.stl-box[data-stl="' + SANTA + '"]');
      let t = await box(o, SANTA); assert.ok(t.includes('2 · 4 · 1') && /3,300/.test(t) && t.includes('5,750'), t);
      await put(W, d => { const e = d.entries.find(x => x.n === 'לקוח דמה 7'); e.ga = 750; }); // תיקון סכום שנגבה (חלקי → מלא)
      assert.strictEqual(S(await stl(), SANTA).after, 5800);
      await put(W, d => { const e = d.entries.find(x => x.n === 'לקוח דמה 2'); e.s = 'נאסף'; const f = d.entries.find(x => x.n === 'לקוח דמה 7'); f.ga = 700; });
      assert.strictEqual(S(await stl(), SANTA).after, 6350);
    });
    await step('חשבון היסטורי (לפני תחילת ״החשבון בינינו״) — רק תנועות היום, יתרה קודמת ״לא נכללת״, בלי לשנות נתונים', async () => {
      const Y = new Date(Date.parse(DATE + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
      const H = (await api('POST', '/api/accounts', { kind: 'work', date: Y, opId: 'mk-hist' })).id;
      await put(H, d => { d.entries = [G('לקוח דמה 1', 950, 700), G('לקוח דמה 2', 600, 600)]; d.expenses = [{ n: 'משלוחים', a: 60, c: SANTA }]; });
      const s = (await api('GET', '/api/accounts/' + H))._stl.list.find(x => x.c === SANTA);
      assert.strictEqual(s.pre, true); assert.strictEqual(s.got, 1300); assert.strictEqual(s.exp, 60); assert.strictEqual(s.after, 1240);
      const v0 = (await api('GET', '/api/accounts/' + H))._version; await api('GET', '/api/accounts/' + H); assert.strictEqual((await api('GET', '/api/accounts/' + H))._version, v0, 'קריאה לא משנה גרסה');
      await o.goto(URL + '/#/acc/' + H); await o.waitForSelector('.stl-box[data-stl="' + SANTA + '"]');
      const t = await box(o, SANTA); assert.ok(t.includes('לא נכללת') && t.includes('1,240') && t.includes('משלוחים'), t);
    });
    await step('_stl לא נשמר במסמך (נבנה מחדש בכל טעינה)', async () => {
      const d = await api('GET', '/api/accounts/' + W); await put(W, x => { x.title = x.title || ''; });
      const raw = await api('GET', '/api/accounts/' + W); assert.ok(raw._stl); // מחושב
      const fsDb = require('node:sqlite'); const db = new fsDb.DatabaseSync(path.join(DATA, fs.readdirSync(DATA).find(f => f.endsWith('.db') || f.endsWith('.sqlite')) || 'data.db'));
      const row = db.prepare("SELECT data FROM docs WHERE id=?").get(W); assert.ok(row && !String(row.data).includes('_stl'), 'לא נשמר'); db.close(); void d;
    });
    if (shots) { await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.stl-sum'); await o.locator('.stl-sum').screenshot({ path: path.join(shots, 'settle-sum.png') }); }
    await step('הוצאה שנרשמת גם בחשבון הגובים (עותק מקושר) נוכה פעם אחת בלבד — גם כשבחשבון הגובים אין שורות גבייה', async () => {
      await api('POST', '/api/accounts', { kind: 'collectors', date: DATE, opId: 'mk-cl' });
      const r = await api('POST', '/api/day-expense', { date: DATE, c: BB, n: 'חניה דמה', a: 50, opId: 'dx-1' }); assert.ok(r.collId, 'נרשם עותק בחשבון הגובים');
      const s = S(await stl(), BB); assert.strictEqual(s.exp, 150); assert.strictEqual(s.loan, 1000); assert.strictEqual(s.after, 850);
    });
    await step('בלי שגיאות דף', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('FATAL', e); results.push({ n: 'fatal', ok: 0 }); }
  finally {
    await b.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
    const ok = results.filter(r => r.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
  }
})();

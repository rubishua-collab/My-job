// ״סיכום סוף יום״ לכל גובה — נתונים בדויים בלבד, מסד ריק, בלי וואטסאפ.
// המקרים המחייבים (מהדוח של 08.12.2026, בשמות בדויים): גבסו — 2,000 + 11,300 נאסף, הוצאה 60 → 13,240 בלבד;
// אושר — 19,000 נאסף, הוצאה 200 → 18,800 בלבד; סנטה — 7 חייבים, 3 מלא · 4 חלקי · 0 לא שילם, 9,050 / 6,350 / 2,700.
// ה-650 העודפים: שורה ב״חשבון גובים״ של אותו יום שרשומה על גבסו, בזמן שבטבלה הלקוח שייך לרובי ולא נאסף.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8652, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-stl-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 600)); } };
const GB = 'גבסו', OS = 'אושר', SANTA = 'סנטה', RB = 'רובי', BB = 'גובה דמה ב';
const T = (s) => String(s || '').replace(/\s+/g, ' ');

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', OWNER_NAME: RB, COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  const shots = process.env.SHOTS;
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw Object.assign(new Error(u + ' ' + r.status() + ' ' + JSON.stringify(j)), { status: r.status(), j }); return j; };
  const put = async (id, fn, op) => { const d = await api('GET', '/api/accounts/' + id); fn(d); const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev', '_stl', '_line', '_day', '_foreign', '_lreq'].forEach(k => delete data[k]); return api('PUT', '/api/accounts/' + id, { data, baseVersion: d._version, opId: op || 'put' + Math.random() }); };
  const G = (n, a, ga, c, x = {}) => ({ n, a, c, t: '18:00', s: ga == null ? '' : 'נאסף', ...(ga != null && ga !== a ? { ga } : {}), ...x });
  try {
    await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const Y = new Date(Date.parse(DATE + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    // יום קודם: יתרה אצל אושר וגבסו (כדי לוודא שהיא לא נכנסת לחשבון של היום)
    const WY = (await api('POST', '/api/accounts', { kind: 'work', date: Y, opId: 'mk-y' })).id;
    await put(WY, d => { d.entries = [G('לקוח דמה קודם 1', 1050, 1050, OS), G('לקוח דמה קודם 2', 29188, 29188, GB)]; d.expenses = []; });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-stl' })).id;
    await put(W, d => {
      d.entries = [
        G('נטלי דמה', 2000, 2000, GB), G('רפי דמה', 11300, 11300, GB),
        G('נאור דמה', 16800, 16800, OS), G('לקוח דמה א', 2200, 2200, OS),
        G('לקוח דמה 650', 650, null, RB, { s: 'לעבור' }), G('לקוח דמה רובי', 850, 850, RB),
        G('לקוח דמה 1', 950, 700, SANTA), G('לקוח דמה 2', 600, 600, SANTA), G('לקוח דמה 3', 850, 850, SANTA), G('לקוח דמה 4', 1800, 1500, SANTA),
        G('לקוח דמה 5', 3100, 1000, SANTA), G('לקוח דמה 6', 1000, 1000, SANTA), G('לקוח דמה 7', 750, 700, SANTA),
        // גובה ב: שני תשלומים חלקיים לאותו חוב, ״לא נאסף״, ״לא ענו״, גבייה מיוחדת שנגבתה ואחת שלא, ושורה שגובה אחר אסף בפועל
        G('לקוח דמה 8', 200, 200, BB, { dg: 'D8', pp: '1' }), G('לקוח דמה 8', 300, 300, BB, { dg: 'D8', pp: '2' }), G('לקוח דמה 8', 500, null, BB, { dg: 'D8' }),
        G('לקוח דמה 9', 400, null, BB, { s: 'לא נאסף' }), G('לקוח דמה 10', 300, null, BB, { s: 'לא ענו' }),
        G('מיוחדת דמה', 700, 250, BB, { sp: 1 }), G('מיוחדת דמה 2', 900, null, BB, { sp: 1 }),
        G('לקוח דמה 11', 1000, 1000, BB, { by: OS }),
      ];
      d.expenses = [{ n: '2 משלוחים', a: 60, c: GB }, { n: 'נסיעה לנאור', a: 200, c: OS }, { n: 'דלק', a: 100, c: BB }, { n: 'מתן הלוואה — לקוח דמה', a: 1000, c: BB, lk: 'מתן הלוואה' }];
    }, 'put-stl');
    // ״חשבון גובים״ של אותו יום: הלקוח של ה-650 רשום שם על גבסו (בטבלה הוא של רובי ו״לעבור״) — זה מה שהכניס 650 ל״החשבון בינינו״
    const CA = (await api('POST', '/api/accounts', { kind: 'collectors', date: DATE, opId: 'mk-c' })).id;
    await put(CA, d => { d.entries = [{ k: 'd', n: 'לקוח דמה 650', a: 650, c: GB }]; });
    const day = async () => (await api('GET', '/api/settle/day?date=' + DATE)).accounts.find(a => a.id === W);
    const S = (D, n) => D.list.find(x => x.c === n);

    await step('שרת (/api/settle/day): גבסו 13,300 − 60 = 13,240; אושר 19,000 − 200 = 18,800; בלי יתרות קודמות; בלי אי התאמות', async () => {
      const D = await day(); const g = S(D, GB), a = S(D, OS);
      assert.deepStrictEqual([g.got, g.exp, g.end], [13300, 60, 13240]); assert.deepStrictEqual([a.got, a.exp, a.end], [19000, 200, 18800]);
      assert.deepStrictEqual(D.verify, []); assert.ok(!('before' in g) && !('after' in g));
    });
    await step('שרת: סנטה 7 לקוחות — 3 מלא · 4 חלקי · 0 לא שילם · 4 פתוחים; 9,050 / 6,350 / 2,700', async () => {
      const s = S(await day(), SANTA); assert.deepStrictEqual([s.n, s.full, s.part, s.none, s.open, s.due, s.got, s.left], [7, 3, 4, 0, 4, 9050, 6350, 2700]);
    });
    await step('כל מצבי הגבייה (גובה ב): חלקי פעמיים = לקוח אחד; לא נאסף / לא ענו = 0; מיוחדת — רק מה שנגבה ומפורטת; הלוואה והוצאה מנוכות פעם אחת', async () => {
      const s = S(await day(), BB);
      // 200+300 (חלקיים) + 250 (מיוחדת שנגבתה) + 1,000 (אסף בפועל אושר — נשאר אצל גובה ב כמו בטבלה) = 1,750
      assert.strictEqual(s.got, 1750); assert.strictEqual(s.due, 2700); assert.strictEqual(s.n, 4); assert.deepStrictEqual([s.full, s.part, s.none], [1, 1, 2]);
      assert.deepStrictEqual(s.sp, [{ n: 'מיוחדת דמה', a: 250 }]); assert.strictEqual(s.exp, 1100); assert.strictEqual(s.end, 650);
      assert.deepStrictEqual(s.byOther, [{ n: 'לקוח דמה 11', a: 1000, by: OS }]);
    });
    await step('סריקה רטרואקטיבית: נמצא ההפרש של 650 ₪ אצל גבסו, עם המקור — שורה מ״חשבון גובים״ שאין לה שורה של גבסו בטבלה', async () => {
      const A = await api('GET', '/api/settle/audit'); const r = A.rows.find(x => x.c === GB && x.date === DATE);
      assert.ok(r, JSON.stringify(A.rows.map(x => [x.c, x.date, x.diff])));
      assert.strictEqual(r.shownGot, 13950); assert.strictEqual(r.got, 13300); assert.strictEqual(r.end, 13240); assert.strictEqual(r.diff, 650);
      assert.ok(r.causes.some(c => c.kind === 'extra-got' && c.a === 650 && c.text.includes('לקוח דמה 650') && c.text.includes('חשבון גובים')), JSON.stringify(r.causes));
      // אצל אושר: בתיבה הקודמת נספרו גם 1,000 ₪ שאסף עבור גובה ב (בטבלה השורה של גובה ב)
      const ro = A.rows.find(x => x.c === OS && x.date === DATE); assert.ok(ro && ro.diff === 1000 && ro.end === 18800 && ro.causes.some(c => c.text.includes('לקוח דמה 11')), JSON.stringify(ro));
    });

    const box = async (p, name) => T(await p.locator(`.stl-box[data-stl="${name}"]`).first().innerText());
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.stl-box[data-stl="' + GB + '"]');
    await step('איסוף יום (המסך): ״סיכום סוף יום | גבסו״ — צפוי 13,300, נאסף 13,300, נשאר לגבייה 0, ״2 משלוחים 60״, ובגדול 13,240 בלבד', async () => {
      const t = await box(o, GB);
      for (const w of ['סיכום סוף יום | גבסו', 'סה״כ צפוי לגבייה 13,300 ₪', 'סה״כ נאסף בפועל 13,300 ₪', 'נשאר לגבייה 0 ₪', 'פירוט הוצאות', '2 משלוחים 60 ₪', 'סה״כ הוצאות 60 ₪', 'נשאר אצל גבסו סוף יום 13,240 ₪']) assert.ok(t.includes(w), 'חסר: ' + w + ' · ' + t);
      assert.ok(!/13,950|13,890|29,188|43,078|קודמ|מצטבר|פתיחה/.test(t), 'בלי יתרות קודמות: ' + t);
      if (shots) await o.locator('.stl-box[data-stl="' + GB + '"]').first().screenshot({ path: path.join(shots, 'settle-gabso.png') });
    });
    await step('איסוף יום: אושר — 18,800 בלבד (בלי 1,050 מאתמול)', async () => {
      const t = await box(o, OS); assert.ok(t.includes('נשאר אצל אושר סוף יום 18,800 ₪') && t.includes('נסיעה לנאור 200 ₪'), t); assert.ok(!/19,850|1,050/.test(t), t);
    });
    await step('טבלה מרכזת בסוף: לכל גובה נאסף / הוצאות / נשאר, וסה״כ = סכום השורות', async () => {
      const t = T(await o.locator('.stl-sum').first().innerText());
      assert.ok(/גבסו 13,300 ₪ 60 ₪ 13,240 ₪/.test(t) && /אושר 19,000 ₪ 200 ₪ 18,800 ₪/.test(t), t);
      // סה״כ נאסף: 13,300 + 19,000 + 850 + 6,350 + 1,750 = 41,250; הוצאות 1,360; נשאר 39,890
      assert.ok(/סה״כ 41,250 ₪ 1,360 ₪ 39,890 ₪/.test(t), t);
    });
    // הדוחות (PDF / הדפסה) — אותו HTML שנכנס לקובץ
    const html = (mod, fn) => o.evaluate(async ([m, f, W]) => { const M = await import(m); const a = await (await fetch('/api/accounts/' + W)).json(); const acc = { kind: 'work', date: a.date, entries: a.entries.filter(e => e && (e.n || e.a)), expenses: a.expenses || [] };
      const d = document.createElement('div'); d.innerHTML = f === 'workHTML' ? M.workHTML(acc) : M.dayReportHTML(acc, {}); document.body.appendChild(d); const t = d.innerText; d.remove(); return t; }, [mod, fn, W]);
    await step('PDF ״דוח איסוף יומי — כל הגובים״: בטבלה ״נטו למסירה 13,240״ ובתיבה ״13,240״ — זהים; 18,800 לאושר', async () => {
      const t = T(await html('/js/features/work-day-pdf.js', 'dayReportHTML'));
      const gi = t.indexOf('סה״כ גבסו'), seg = t.slice(gi, gi + 900);
      assert.ok(/נטו למסירה \(נגבה בפועל פחות הוצאות\) 13,240 ₪/.test(seg) && seg.includes('נשאר אצל גבסו סוף יום 13,240 ₪'), seg);
      assert.ok(t.includes('נשאר אצל אושר סוף יום 18,800 ₪') && !/13,950|13,890/.test(t));
    });
    await step('PDF ״איסוף יומי״ ו״דוחות״: נותר לאסוף (4) אצל סנטה, ואותם סכומי סוף יום', async () => {
      const t1 = T(await html('/js/features/work-tools-lib.js', 'workHTML')), t2 = T(await html('/js/features/reports-print.js', 'workHTML'));
      for (const t of [t1, t2]) { assert.ok(/נותר לאסוף \(4\) 2,700/.test(t), 'סנטה'); assert.ok(t.includes('נשאר אצל גבסו סוף יום 13,240 ₪') && t.includes('נשאר אצל אושר סוף יום 18,800 ₪') && /סה״כ 41,250 ₪ 1,360 ₪ 39,890 ₪/.test(t), t.slice(-1200)); }
    });
    await step('הפקת PDF אמיתית (״PDF לוואטסאפ״) עוברת את הבקרה ומפיקה קובץ', async () => {
      await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('[data-wpdf-file]');
      const [dl] = await Promise.all([o.waitForEvent('download', { timeout: 60000 }), o.click('[data-wpdf-file]')]);
      const f = path.join(DATA, 'r.pdf'); await dl.saveAs(f); assert.strictEqual(fs.readFileSync(f).slice(0, 5).toString(), '%PDF-');
    });
    await step('בקרה חשבונאית: שורה כפולה או סיכום שלא תואם — הפקת ה-PDF נעצרת עם הודעה מפורטת (גובה, תאריך, סכומים, הפרש)', async () => {
      const r = await o.evaluate(async (W) => { const P = await import('/js/features/work-tools-pdf.js'), C = await import('/js/day-calc.js'); const a = await (await fetch('/api/accounts/' + W)).json();
        const acc = { kind: 'work', date: a.date, entries: a.entries.concat([a.entries[0]]), expenses: a.expenses };
        let m1 = ''; try { await P.buildPdf('<p>x</p>', acc); } catch (e) { m1 = e.message; }
        const D = C.dayCalc({ ...acc, entries: a.entries }); D.list.find(g => g.c === 'גבסו')._ag.got += 65000; // סיכום ״שגוי״ — 650 ₪ יותר מהשורות
        const E = C.verifyDay({ ...acc, entries: a.entries }, D); return { m1, m2: C.verifyMsg(E, a.date) }; }, W);
      assert.ok(r.m1.includes('שגיאה חשבונאית') && r.m1.includes('שורת גבייה כפולה') && r.m1.includes('גבסו'), r.m1);
      assert.ok(r.m2.includes('גובה – גבסו') && r.m2.includes('לפי השורות 13,300 ₪') && r.m2.includes('לפי הסיכום 13,950 ₪') && r.m2.includes('הפרש 650 ₪'), r.m2);
    });
    await step('דף הגבייה של גבסו (הטלפון): אותו סיכום, רק שלו', async () => {
      const u = (await api('POST', '/api/clinks', { c: GB, perm: true })).url; const k = new globalThis.URL(u).searchParams.get('k') || decodeURIComponent(new globalThis.URL(u).hash.slice(1));
      const cx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const p = await cx.newPage(); p.on('pageerror', e => errs.push('gb: ' + e.message));
      await p.goto(URL + '/coll.html?k=' + encodeURIComponent(k)); await p.waitForSelector('.stl-box');
      const t = T(await p.locator('.stl-box').innerText()); assert.ok(t.includes('נשאר אצל גבסו סוף יום 13,240 ₪') && t.includes('2 משלוחים 60 ₪'), t);
      assert.strictEqual(await p.locator('.stl-box').count(), 1); assert.strictEqual(await p.locator('.stl-sum').count(), 0);
      const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(w <= 1, 'בלי גלילה לרוחב: ' + w);
      if (shots) await p.locator('.stl-box').screenshot({ path: path.join(shots, 'settle-coll-gabso.png') });
      await cx.close();
    });
    await step('״איסוף כללי״ של המנהל: אותם סכומים לכל גובה וטבלה מרכזת', async () => {
      const p = await octx.newPage(); await p.goto(URL + '/coll.html?all=' + encodeURIComponent(W)); await p.waitForSelector('.stl-box[data-stl="' + GB + '"]');
      assert.ok((await box(p, GB)).includes('13,240 ₪') && (await box(p, OS)).includes('18,800 ₪'));
      assert.ok(/סה״כ 41,250 ₪ 1,360 ₪ 39,890 ₪/.test(T(await p.locator('.stl-sum').innerText()))); await p.close();
    });
    await step('עדכון מיידי בלי רענון: ביטול ״נאסף״ אצל נטלי (2,000) → 11,240; מחיקת הוצאה → 11,300; עריכת סכום → מתעדכן; החזרה → 13,240', async () => {
      await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.stl-box[data-stl="' + GB + '"]');
      const waitBox = (s) => o.waitForFunction(([n, s]) => { const el = document.querySelector(`.stl-box[data-stl="${n}"]`); return el && el.innerText.replace(/\s+/g, ' ').includes(s); }, [GB, s], { timeout: 15000 });
      await put(W, d => { d.entries.find(x => x.n === 'נטלי דמה').s = ''; }); await waitBox('נשאר אצל גבסו סוף יום 11,240 ₪');
      await put(W, d => { d.expenses = d.expenses.filter(x => x.n !== '2 משלוחים'); }); await waitBox('נשאר אצל גבסו סוף יום 11,300 ₪');
      await put(W, d => { const e = d.entries.find(x => x.n === 'רפי דמה'); e.ga = 11000; }); await waitBox('נשאר אצל גבסו סוף יום 11,000 ₪');
      await put(W, d => { d.entries.find(x => x.n === 'נטלי דמה').s = 'נאסף'; delete d.entries.find(x => x.n === 'רפי דמה').ga; d.expenses.push({ n: '2 משלוחים', a: 60, c: GB }); }); await waitBox('נשאר אצל גבסו סוף יום 13,240 ₪');
    });
    await step('שורה שנמחקה לא נספרת; העברת שורה לגובה אחר — נספרת רק אצל הגובה החדש', async () => {
      await put(W, d => { d.entries = d.entries.filter(x => x.n !== 'לקוח דמה א'); d.entries.find(x => x.n === 'נאור דמה').c = GB; });
      const D = await day(); assert.strictEqual(S(D, OS).got, 0); assert.strictEqual(S(D, OS).end, -200); assert.strictEqual(S(D, GB).got, 30100); assert.deepStrictEqual(D.verify, []);
      await o.reload(); await o.waitForSelector('.stl-box[data-stl="' + OS + '"]'); assert.ok((await box(o, OS)).includes('אושר צריך לקבל סוף יום 200 ₪'));
      await put(W, d => { d.entries.find(x => x.n === 'נאור דמה').c = OS; d.entries.push(G('לקוח דמה א', 2200, 2200, OS)); });
      const D2 = await day(); assert.strictEqual(S(D2, OS).end, 18800); assert.strictEqual(S(D2, GB).end, 13240);
    });
    await step('סגירת יום עוברת כשאין אי התאמה; ״הסכומים בדוח היסטורי״ — אותו חישוב לתאריך אחר', async () => {
      const D = (await api('GET', '/api/settle/day?date=' + Y)).accounts[0]; assert.strictEqual(S(D, GB).end, 29188); assert.strictEqual(S(D, OS).end, 1050);
      await o.goto(URL + '/#/acc/' + WY); await o.waitForSelector('.stl-box[data-stl="' + OS + '"]'); assert.ok((await box(o, OS)).includes('נשאר אצל אושר סוף יום 1,050 ₪'));
    });
    await step('מסך ״בדיקת התאמה — סיכום סוף יום״ מציג את ההפרש ואת מקורו', async () => {
      await o.goto(URL + '/#/settle-audit'); await o.waitForSelector('.sa-row');
      const t = T(await o.locator(`.sa-row[data-c="${GB}"]`).first().innerText()); assert.ok(t.includes('650') && t.includes('לקוח דמה 650') && t.includes('חשבון גובים'), t);
      if (shots) await o.screenshot({ path: path.join(shots, 'settle-audit.png'), fullPage: true });
    });
    await step('בלי שגיאות דף', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('FATAL', e); results.push({ n: 'fatal', ok: 0 }); }
  finally {
    await b.close(); srv.kill(); fs.rmSync(DATA, { recursive: true, force: true });
    const ok = results.filter(r => r.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
  }
})();

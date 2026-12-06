// בדיקת קבלה: ״שליחת PDF״ בחשבון חודשי עם שותף — מהכרטיס בהיסטוריה ומתוך החשבון (ליד ״שמור שינויים״).
// אבי · נובמבר 2026: 79 שורות, ריבית 27,113.38, קרן 70,736.62, סופי 294,375.65; 50% / 50% → 13,556.69 לכל צד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8625, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-pmp-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const mkCtx = async (share) => {
    const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem', acceptDownloads: true });
    await ctx.addInitScript((share) => {
      window.__pdfDebug = []; window.__stage = []; window.__shared = [];
      new MutationObserver(() => { const st = document.getElementById('pdf-stage'); if (st && st.innerHTML.length > 50) window.__stage.push(st.innerHTML); }).observe(document, { childList: true, subtree: true });
      navigator.canShare = () => share;
      navigator.share = async (d) => { const f = d.files[0]; const buf = new Uint8Array(await f.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]); window.__shared.push({ name: f.name, type: f.type, b64: btoa(bin) }); };
    }, share);
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    return { ctx, p };
  };
  const { ctx, p } = await mkCtx(true);
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const strip = (a) => { const d = { ...a }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); return d; };
  // 79 שורות: ריבית 27,113.38 · קרן 70,736.62 (בשקלים ובאגורות מדויקים)
  const rows = []; for (let i = 0; i < 79; i++) rows.push({ n: 'לקוח ' + (i + 1) + ' ' + ['כהן', 'לוי', 'מזרחי', 'פרץ'][i % 4], i: i < 78 ? 343.21 : 343.00, p: i < 78 ? 900 : 536.62 });
  const { id: PID } = await api('POST', '/api/partners', { name: 'אבי', rp: 50, opId: 'pz' });
  const { id: NOV } = await api('POST', '/api/pmonths', { pid: PID, month: '2026-11', rows, file: 'nov.xlsx', opId: 'nov' });
  { const a = await api('GET', '/api/accounts/' + NOV); await api('PUT', '/api/accounts/' + NOV, { data: { ...strip(a), keren: 210082.34 }, baseVersion: a._version, opId: 'k' }); }
  { const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.finalKeren, 223639.03); /* תבנית הקו: 210,082.34 + 13,556.69 — החזרי הקרן לא נוספים */ assert.strictEqual(a.rp, 50); }
  const NAME = 'חשבון חודשי עם אבי - נובמבר 2026.pdf';
  const lastStage = () => p.evaluate(() => window.__stage[window.__stage.length - 1] || '');
  const sendWa = async (pg = p) => { await pg.waitForFunction(() => { const b = document.getElementById('pwa'); return b && !b.disabled; }, null, { timeout: 60000 }); await pg.click('#pwa'); };
  const checkDoc = async (h) => {
    const d = await p.evaluate((h) => { const el = document.createElement('div'); el.innerHTML = h.replace(/<\/(td|th|div|span|b|h2|h3)>/g, ' </$1>'); const t = el.textContent.replace(/\s+/g, ' ');
      return { n: el.querySelectorAll('table.pm-rows tbody tr').length, head: el.querySelector('.rhead').textContent.replace(/\s+/g, ' '), hl: el.querySelector('.pm-hl').textContent.replace(/\s+/g, ' '), t, cols: [...el.querySelectorAll('table.pm-rows thead th')].map(x => x.textContent.trim()) }; }, h);
    assert.strictEqual(d.n, 79, 'שורות'); assert.deepStrictEqual(d.cols, ['#', 'לקוח', 'ריבית', 'החזר קרן']);
    assert.match(d.head, /חשבון חודשי עם אבי/); assert.match(d.head, /נובמבר 2026/);
    assert.match(d.hl, /אבי/); assert.match(d.hl, /נובמבר 2026/); assert.match(d.hl, /223,639\.03/);
    assert.match(d.t, /סה״כ \(79 שורות\) 27,113\.38 ₪ 70,736\.62 ₪/);
    assert.match(d.t, /חלק הריבית שהופרש לקו \(50%\) 13,556\.69 ₪/); assert.match(d.t, /יתרת הריבית למשכורות \(50%\) 13,556\.69 ₪/);
    assert.match(d.t, /קרן הקו בסוף החודש 223,639\.03 ₪/); assert.match(d.t, /החזרי קרן שנגבו מלקוחות: 70,736\.62/);
    return d;
  };

  await step('בלשונית השותף: ״שליחת PDF״ על הכרטיס ״נובמבר 2026״ ליד הסכום הסופי', async () => {
    await p.goto(URL + '/#/accounts'); await p.click('.chip[data-k="pmonth"]'); await p.waitForSelector('[data-pmacc="2026-11"] [data-pmpdf]');
    const card = p.locator('[data-pmacc="2026-11"]'); assert.match(await card.innerText(), /223,639\.03/);
    const bb = await card.locator('[data-pmpdf]').boundingBox(), fb = await card.locator('[data-pmfinal]').boundingBox(); assert.ok(bb && fb && Math.abs((bb.y + bb.height / 2) - (fb.y + fb.height / 2)) < 60, 'ליד הסכום');
  });

  await step('לחיצה בכרטיס: נוצר PDF של החודש ונפתח השיתוף עם הקובץ ״חשבון חודשי עם אבי - נובמבר 2026.pdf״ — בלי לעזוב את הרשימה', async () => {
    await p.click('[data-pmacc="2026-11"] [data-pmpdf]'); await sendWa();
    await p.waitForFunction(() => window.__shared.length === 1, null, { timeout: 20000 });
    const f = await p.evaluate(() => window.__shared[0]); assert.strictEqual(f.name, NAME); assert.strictEqual(f.type, 'application/pdf');
    const pdf = Buffer.from(f.b64, 'base64').toString('latin1'); assert.ok(pdf.startsWith('%PDF'));
    if (process.env.PDF_OUT) fs.writeFileSync(process.env.PDF_OUT, Buffer.from(f.b64, 'base64'));
    const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) || []).length; assert.ok(pages >= 2, 'כמה עמודים: ' + pages);
    assert.match(p.url(), /#\/accounts/);
    await checkDoc(await lastStage());
    // חשבון ארוך: כל עמוד שממשיך את הטבלה מתחיל בכותרות העמודות; החיתוך בין שורות שלמות
    const S = await p.evaluate(() => window.__pdfDebug[window.__pdfDebug.length - 1]); assert.ok(S.length >= 2); assert.ok(S.slice(1).some(x => x.head), 'כותרות חוזרות');
    await p.click('#sheet [data-close]');
  });

  await step('בתוך החשבון: ״שליחת PDF״ ליד ״שמור שינויים״', async () => {
    await p.click('#pm-hist .pm-row[data-month="2026-11"]'); await p.waitForSelector('[data-pmpdf-here]');
    assert.strictEqual((await p.innerText('[data-pmpdf-here]')).trim(), 'שליחת PDF');
    assert.ok(await p.evaluate(() => { const s = document.getElementById('hsave'), b = document.querySelector('[data-pmpdf-here]'); return s && b && s.parentElement === b.parentElement; }));
  });

  await step('שינוי שלא נשמר (60% לקרן): פעולה אחת ״שמור ושתף PDF״ — שומר, ורק אז משתף מהנתונים השמורים', async () => {
    await p.fill('[data-pmbar] [data-in="l"]', '60');
    await p.waitForFunction(() => document.querySelector('[data-pmpdf-here]').textContent.trim() === 'שמור ושתף PDF');
    await p.click('[data-pmpdf-here]'); await sendWa(); await p.waitForFunction(() => window.__shared.length === 2, null, { timeout: 20000 });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rp, 40);
    const t = await p.evaluate((h) => { const el = document.createElement('div'); el.innerHTML = h.replace(/<\/(td|th|div|span|b|h2|h3)>/g, ' </$1>'); return el.textContent.replace(/\s+/g, ' '); }, await lastStage());
    assert.match(t, /חלק הריבית שהופרש לקו \(60%\) 16,268\.03 ₪/); assert.match(t, /יתרת הריבית למשכורות \(40%\) 10,845\.35 ₪/);
    await p.click('#sheet [data-close]');
    assert.strictEqual((await p.innerText('[data-pmpdf-here]')).trim(), 'שליחת PDF');
    // חזרה ל־50/50 ושמירה
    await p.fill('[data-pmbar] [data-in="l"]', '50'); await p.click('#hsave'); await p.waitForFunction(() => /נשמר בשעה/.test(document.querySelector('[data-savest]')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual((await api('GET', '/api/accounts/' + NOV)).rp, 50);
  });

  await step('גם בעריכה: עריכת סכום → ״שמור ושתף PDF״; אם השמירה נכשלת — לא משתף', async () => {
    await p.click('a[href$="?edit=1"]'); await p.waitForSelector('[data-l="rows"][data-k="i"]'); assert.ok(await p.isVisible('[data-pmpdf-here]'));
    const inp = p.locator('[data-l="rows"][data-k="i"]').first(); await inp.fill('400'); await inp.dispatchEvent('change');
    await p.waitForFunction(() => document.querySelector('[data-pmpdf-here]').textContent.trim() === 'שמור ושתף PDF');
    await p.route('**/api/accounts/' + NOV, (r) => r.request().method() === 'PUT' ? r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'כשל לבדיקה' }) }) : r.continue());
    const n0 = await p.evaluate(() => window.__shared.length);
    await p.click('[data-pmpdf-here]'); await p.waitForTimeout(1500);
    assert.strictEqual(await p.locator('#pwa').count(), 0, 'לא נפתח שיתוף'); assert.strictEqual(await p.evaluate(() => window.__shared.length), n0);
    await p.unroute('**/api/accounts/' + NOV);
    await p.click('[data-pmpdf-here]'); await sendWa(); await p.waitForFunction((n) => window.__shared.length === n + 1, n0, { timeout: 20000 });
    const a = await api('GET', '/api/accounts/' + NOV); assert.strictEqual(a.rows[0].i, 400);
    const t = await p.evaluate((h) => { const el = document.createElement('div'); el.innerHTML = h.replace(/<\/(td|th|div|span|b|h2|h3)>/g, ' </$1>'); return el.textContent.replace(/\s+/g, ' '); }, await lastStage());
    assert.match(t, /27,170\.17/); // הריבית החדשה מהנתונים השמורים (27,113.38 + 56.79)
    await p.click('#sheet [data-close]');
    // מחזירים את הנתון המקורי
    const a2 = await api('GET', '/api/accounts/' + NOV); a2.rows[0].i = 343.21; await api('PUT', '/api/accounts/' + NOV, { data: strip(a2), baseVersion: a2._version, opId: 'back' });
  });

  await step('מכשיר בלי שיתוף קבצים: ״הורדת PDF״ עם שם הקובץ של השותף והחודש', async () => {
    const { ctx: c2, p: q } = await mkCtx(false);
    await q.goto(URL + '/#/accounts'); await q.click('.chip[data-k="pmonth"]'); await q.waitForSelector('[data-pmacc="2026-11"] [data-pmpdf]');
    await q.click('[data-pmacc="2026-11"] [data-pmpdf]'); await sendWa(q);
    await q.waitForSelector('#pman'); assert.ok(await q.isVisible('#pdl'));
    const [dl] = await Promise.all([q.waitForEvent('download'), q.click('#pdl')]); assert.strictEqual(dl.suggestedFilename(), NAME);
    await c2.close();
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

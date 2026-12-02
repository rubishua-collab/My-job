// בדיקת קבלה: ״הוספה של לקוח״ בראש איסוף יום (צמוד ל״הדפסה״, בלי ״עריכה״) — נשמר מיד אצל הגובה שנבחר. אייפון.
// הדוגמה: לאושר 4 לקוחות, צפוי 6,000 ₪, נגבה 0 ₪ → לקוח חדש 500 ₪ → 5 לקוחות, צפוי 6,500, נשאר 6,500, נגבה 0.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8605, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-addc-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
    { _k: 'A1', n: 'אושר שועה', a: 3250, c: 'אושר', t: '09:00', p: '0533283328' }, { _k: 'A2', n: 'אדיר לביא', a: 1200, c: 'אושר', t: '12:00' }, { _k: 'A3', n: 'זאזא באזוב', a: 900, c: 'אושר', t: '19:00' }, { _k: 'A4', n: 'דנה כהן', a: 650, c: 'אושר', t: '20:00' },
    { _k: 'R1', n: 'רון בר', a: 700, c: 'רובי', t: '10:00' }] }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  // לקוח קיים במאגר (מיום קודם) — לחיפוש לפי שם / טלפון
  { const { id } = await api('POST', '/api/accounts', { kind: 'work', date: '2026-11-20', opId: 'old' }); const a = await api('GET', '/api/accounts/' + id); const d = { ...a, entries: [{ _k: 'O1', n: 'מיכאל ברק', a: 400, c: 'אושר', p: '0547654321' }] }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + id, { data: d, baseVersion: a._version, opId: 'fo' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'אושר' }); // הקישור הקיים של אושר
  const cs = async (who) => { const row = p.locator('#cs-card tbody tr:not(.cs-old)', { hasText: who }).first(); return { sub: (await row.locator('.cs-sub').innerText()).replace(/\s+/g, ' '), v: (await row.locator('td.a').allInnerTexts()).map(numOf) }; }; // נגבה, הוצאות, נטו, נשאר
  const coll = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const c = await coll.newPage(); await c.goto(LINK); await c.waitForSelector('.cp-row');

  await p.goto(URL + '/#/acc/' + W); await p.waitForSelector('#addcl');

  await step('״＋ הוספה של לקוח״ בכותרת, צמוד ל״הדפסה״ (גם בנייד), זמין מיד בלי ״עריכה״', async () => {
    assert.strictEqual(await p.evaluate(() => document.querySelector('.band [data-act="print"]').nextElementSibling?.id), 'addcl', 'מיד אחרי ״הדפסה״');
    const bp = await p.locator('.band [data-act="print"]').boundingBox(), ba = await p.locator('#addcl').boundingBox();
    assert.ok(Math.abs(bp.y - ba.y) < 4 && Math.abs((bp.x) - (ba.x + ba.width)) < 30, 'צמוד בנייד'); assert.match(await p.innerText('#addcl'), /＋ הוספה של לקוח/);
    assert.ok(!p.url().includes('edit=1'));
  });

  await step('לפני: אצל אושר 4 לקוחות, צפוי 6,000, נגבה 0, נשאר 6,000', async () => {
    const x = await cs('אושר'); assert.match(x.sub, /4 לקוחות · צפוי 6,000 ₪/); assert.deepStrictEqual([x.v[0], x.v[3]], [0, 6000]);
  });

  await step('סינון לפי אושר → הטופס: אושר נבחר מראש (אפשר לשנות); חיפוש לקוח קיים לפי טלפון ממלא שם וטלפון; שם וסכום חובה', async () => {
    await p.click('.chip[data-c="אושר"]'); await p.waitForTimeout(400);
    await p.click('#addcl'); await p.waitForSelector('#ac-c');
    await p.waitForFunction(() => document.querySelector('#ac-c').value === 'אושר');
    assert.ok((await p.locator('#ac-c option').allInnerTexts()).includes('רובי'), 'אפשר לבחור גובה אחר');
    await p.fill('#ac-q', '0547'); await p.waitForSelector('[data-acpick]'); await p.click('[data-acpick]');
    assert.strictEqual(await p.inputValue('#ac-n'), 'מיכאל ברק'); assert.strictEqual(await p.inputValue('#ac-p'), '054-7654321');
    await p.click('#ac-ok'); assert.match(await p.innerText('#ac-err'), /כתוב סכום מתוכנן לאיסוף/);
  });

  await step('לקוח חדש בהקלדה ידנית, 500 ₪, 18:30 + הערה; לחיצה כפולה על ״הוסף לאיסוף היומי״ — שורה אחת, ״ממתין״, בלי ״שמור שינויים״', async () => {
    await p.fill('#ac-n', 'לקוח חדש לבדיקה'); await p.fill('#ac-p', ''); await p.fill('#ac-a', '500'); await p.fill('#ac-t', '18:30'); await p.fill('#ac-nt', 'לצלצל לפני');
    await p.dblclick('#ac-ok');
    await p.waitForFunction(() => /לקוח חדש לבדיקה נוסף לאיסוף של אושר ✓/.test(document.body.textContent), null, { timeout: 10000 });
    const es = (await api('GET', '/api/accounts/' + W)).entries.filter(e => e.n === 'לקוח חדש לבדיקה');
    assert.strictEqual(es.length, 1, 'שורה אחת'); assert.deepStrictEqual([es[0].c, es[0].a, es[0].t, es[0].s || '', es[0].nt], ['אושר', 500, '18:30', '', 'לצלצל לפני']);
    assert.strictEqual(await p.locator('#ed-savestay').count(), 0); assert.ok(!p.url().includes('edit=1'));
  });

  await step('הדף: 5 לקוחות, צפוי 6,500, נשאר 6,500, נגבה 0; השורה בכרטיס של אושר לפי שעות; הסינון נשמר', async () => {
    const x = await cs('אושר'); assert.match(x.sub, /5 לקוחות · צפוי 6,500 ₪/); assert.deepStrictEqual([x.v[0], x.v[3]], [0, 6500]);
    const keys = await p.evaluate(() => [...document.querySelectorAll('.li[data-key]')].filter(r => r.offsetParent).map(r => r.querySelector('.t')?.textContent.replace(/\s+/g, ' ').trim()));
    const i = keys.findIndex(t => /לקוח חדש לבדיקה/.test(t)); assert.ok(i > keys.findIndex(t => /אדיר לביא/.test(t)) && i < keys.findIndex(t => /זאזא באזוב/.test(t)), JSON.stringify(keys));
    assert.strictEqual(await p.getAttribute('.chip[data-c="אושר"]', 'aria-pressed'), 'true'); assert.ok(!keys.some(t => /רון בר/.test(t)), 'הסינון נשמר');
  });

  await step('הקישור הקיים של אושר (פתוח): השורה מופיעה מיד לפי השעה; ההתראה לגובה ״נוסף לך איסוף״', async () => {
    await c.waitForSelector('.cp-row:has-text("לקוח חדש לבדיקה")', { timeout: 10000 });
    const names = (await c.locator('.cp-row .cp-n b').allInnerTexts()).map(x => x.trim()); assert.ok(names.indexOf('לקוח חדש לבדיקה') === names.indexOf('אדיר לביא') + 1, JSON.stringify(names));
    assert.strictEqual(numOf(await c.innerText('#cp-s-exp')), 6500); assert.strictEqual(numOf(await c.innerText('#cp-s-got')), 0); assert.strictEqual(numOf(await c.innerText('#cp-s-left')), 6500);
    await c.waitForSelector('.cp-mev'); assert.match(await c.innerText('.cp-mev'), /נוסף לך איסוף: לקוח חדש לבדיקה — 500 ₪, 18:30/);
  });

  await step('פתיחה מחדש של הדף והדוח של היום — השורה נשמרה', async () => {
    await p.reload(); await p.waitForSelector('#cs-card'); const x = await cs('אושר'); assert.match(x.sub, /5 לקוחות · צפוי 6,500 ₪/);
    await p.evaluate(() => { window.__pdf = []; new MutationObserver(() => { const s = document.getElementById('wt-pdf-stage'); if (s && s.innerHTML) window.__pdf.push(s.innerHTML); }).observe(document.body, { childList: true, subtree: true }); });
    await p.click('[data-wpdf-file]'); await p.waitForFunction(() => window.__pdf.length > 0, null, { timeout: 20000 });
    const t = (await p.evaluate(() => window.__pdf[window.__pdf.length - 1])).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(t, /18:30 לקוח חדש לבדיקה ממתין 500 ₪/); assert.match(t, /סה״כ אושר \(5 לקוחות · 0 נגבו\) 6,500 ₪ 0 ₪/);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

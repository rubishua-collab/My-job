// בדיקת קבלה: חיפוש לקוח בקול ובהקלדה בראש ״איסוף כללי״ (המנהל, אייפון) — ״קובי זוקה״ אצל אושר, 750 ₪, 16:00;
// לחיצה אחת פותחת ״ערוך גבייה״; אחרי שמירה נשארים באותו חיפוש; ״×״ מחזיר לרשימה המלאה; הסיכומים — תמיד של כל היום.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8597, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-csearch-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  // זיהוי דיבור מדומה (כמו בספארי): ״מקשיב…״, תוצאת ביניים, ואז השם המלא
  await ctx.addInitScript(() => {
    window.__say = 'קובי זוקה'; window.__micErr = '';
    const Fake = class { constructor() { window.__rec = this; } start() { this.started = true; window.__lang = this.lang;
      setTimeout(() => { if (window.__micErr) { this.onerror && this.onerror({ error: window.__micErr }); this.onend && this.onend(); return; }
        const part = window.__say.split(' ')[0]; this.onresult && this.onresult({ results: [[{ transcript: part }]] }); }, 400);
      setTimeout(() => { if (window.__micErr) return; this.onresult && this.onresult({ results: [[{ transcript: window.__say + '.' }]] }); this.onend && this.onend(); }, 900); }
      stop() { this.onend && this.onend(); } abort() { this.onend && this.onend(); } };
    for (const k of ['SpeechRecognition', 'webkitSpeechRecognition']) Object.defineProperty(window, k, { value: Fake, configurable: true, writable: true });
  });
  const o = await ctx.newPage(); o.on('pageerror', e => errs.push(e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
      { _k: 'K', n: 'קובי זוקה', a: 750, c: 'אושר', t: '16:00' }, { _k: 'K2', n: 'קובי לוי', a: 300, c: 'בן', t: '10:00' },
      { _k: 'D1', n: 'דנה לוי', a: 200, c: 'בן', t: '19:00' }, { _k: 'D2', n: 'דנה לוי', a: 450, c: 'אושר', t: '12:30', s: 'נאסף' }, { _k: 'R', n: 'רון בר', a: 700, c: 'רובי', t: '09:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const sums = async () => ({ exp: numOf(await o.innerText('#cp-s-exp')), got: numOf(await o.innerText('#cp-s-got')), left: numOf(await o.innerText('#cp-s-left')) });
  const res = () => o.locator('.cp-sres, .cp-ssel');
  let S0;

  await step('שדה ״חפש לקוח לפי שם״ + מיקרופון — מיד מתחת לכותרת ״איסוף כללי״, מעל ״שתף קישור בוואטסאפ״ ו״PDF מעודכן״', async () => {
    await o.goto(URL + '/coll.html?all=' + W); await o.waitForSelector('.cp-blk');
    assert.strictEqual(await o.getAttribute('#cp-sq', 'placeholder'), 'חפש לקוח לפי שם');
    const pos = await o.evaluate(() => { const y = (s) => document.querySelector(s).getBoundingClientRect().top; return { hd: y('.cp-hd'), s: y('#cp-sq'), share: y('[data-allwa]'), pdf: y('[data-allpdf]') }; });
    assert.ok(pos.hd < pos.s && pos.s < pos.share && pos.s < pos.pdf, JSON.stringify(pos));
    const m = await o.locator('[data-smic]').boundingBox(); assert.ok(m.width >= 44 && m.height >= 44, 'כפתור מיקרופון נוח ללחיצה');
    S0 = await sums();
  });

  await step('מיקרופון → ״מקשיב…״ → ״קובי זוקה״ בשדה והתוצאה מיד: אושר · 750 ₪ · 16:00 · טרם נאסף; הסיכומים — של כל היום', async () => {
    await o.click('[data-smic]'); await o.waitForFunction(() => /מקשיב…/.test(document.getElementById('cp-smsg').textContent));
    assert.strictEqual(await o.evaluate(() => window.__lang), 'he-IL');
    await o.waitForFunction(() => document.getElementById('cp-sq').value === 'קובי זוקה' && !/מקשיב/.test(document.getElementById('cp-smsg').textContent), null, { timeout: 5000 });
    assert.strictEqual(await res().count(), 1); const t = (await res().first().innerText()).replace(/\s+/g, ' ');
    assert.match(t, /קובי זוקה/); assert.match(t, /אושר/); assert.match(t, /750 ₪/); assert.match(t, /16:00/); assert.match(t, /טרם נאסף/);
    assert.ok(await o.locator('#cp-groups').isHidden(), 'הרשימה המלאה מוסתרת בזמן חיפוש'); assert.ok(await o.isVisible('[data-sclr]'));
    assert.deepStrictEqual(await sums(), S0);
    if (process.env.SHOT) await o.screenshot({ path: process.env.SHOT });
  });

  await step('לחיצה אחת על התוצאה → ״עריכת גבייה · קובי זוקה״; שמירה → הכרטיס והסיכומים מתעדכנים, נשארים באותו חיפוש', async () => {
    await o.click('[data-sres="K"]'); await o.waitForSelector('.cp-ssel #cp-in-n');
    assert.match(await o.innerText('.cp-ssel .cp-ed'), /עריכת גבייה · קובי זוקה/); assert.strictEqual(await o.inputValue('#cp-in-n'), 'קובי זוקה');
    const y0 = await o.evaluate(() => window.scrollY);
    await o.fill('#cp-in-g', '750'); await o.click('.cp-ssel [data-eok]');
    await o.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    const e = (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === 'K'); assert.strictEqual(e.s, 'נאסף');
    assert.strictEqual(await o.inputValue('#cp-sq'), 'קובי זוקה'); assert.ok(await o.locator('#cp-groups').isHidden());
    assert.match(await o.innerText('.cp-ssel'), /נאסף/);
    assert.deepStrictEqual(await sums(), { exp: S0.exp, got: S0.got + 750, left: S0.left - 750 });
    assert.ok(Math.abs((await o.evaluate(() => window.scrollY)) - y0) < 200, 'אותו מיקום');
  });

  await step('הקלדה: חלק מהשם / שם משפחה; אותו שם אצל שני גובים — כל גבייה בנפרד', async () => {
    await o.fill('#cp-sq', 'לוי'); assert.strictEqual(await res().count(), 3);
    await o.fill('#cp-sq', 'דנה לו'); assert.strictEqual(await res().count(), 2);
    const T = (await res().allInnerTexts()).map(x => x.replace(/\s+/g, ' ')); assert.ok(T.some(x => /בן/.test(x) && /200 ₪/.test(x) && /19:00/.test(x) && /טרם נאסף/.test(x)), T.join('|'));
    assert.ok(T.some(x => /אושר/.test(x) && /450 ₪/.test(x) && /12:30/.test(x) && /נאסף/.test(x)), T.join('|'));
    await o.fill('#cp-sq', 'זוקה'); assert.strictEqual(await res().count(), 1);
    await o.fill('#cp-sq', 'אין כזה'); assert.match(await o.innerText('#cp-sresults'), /לא נמצא לקוח/);
  });

  await step('״×״ מנקה את החיפוש וחוזרים לרשימה המלאה', async () => {
    await o.click('[data-sclr]'); assert.strictEqual(await o.inputValue('#cp-sq'), ''); assert.ok(await o.locator('#cp-groups').isVisible()); assert.strictEqual(await res().count(), 0);
    assert.strictEqual(await o.locator('.cp-row[data-k="K"]').count(), 1);
  });

  await step('הרשאה נדחתה / אין מיקרופון — הודעה, ואפשר להקליד באותו שדה', async () => {
    await o.evaluate(() => { window.__micErr = 'not-allowed'; }); await o.click('[data-smic]');
    await o.waitForFunction(() => /אין הרשאה למיקרופון/.test(document.getElementById('cp-smsg').textContent));
    await o.evaluate(() => { delete window.webkitSpeechRecognition; delete window.SpeechRecognition; }); await o.click('[data-smic]');
    assert.match(await o.innerText('#cp-smsg'), /הקלד את השם/); await o.fill('#cp-sq', 'רון'); assert.strictEqual(await res().count(), 1);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

// בדיקת קבלה: התראות לגובה על שינויים של המנהל בדף הגבייה שלו — Push לטלפון + פס עדכון בולט בדף, ״ראיתי״ שמוצג למנהל.
// שני מכשירים: המנהל (מחשב נייד) והגובה (אייפון, הסמל במסך הבית). שירות ההתראות מדומה כאן (מפענח ומאמת כמו אפל / גוגל).
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const http = require('http'), crypto = require('crypto');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8603, URL = 'http://localhost:' + PORT, PPORT = PORT + 1;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-cn-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
// ״הטלפון של הגובה״: מפתחות מנוי + שירות התראות מדומה שמפענח את התוכן
const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const AUTH = crypto.randomBytes(16), UAPUB = ua.getPublicKey();
const SUB = { endpoint: `http://localhost:${PPORT}/push/collector-phone`, keys: { p256dh: b64u(UAPUB), auth: b64u(AUTH) } };
const inbox = [];
function decrypt(body) {
  const salt = body.subarray(0, 16), asPub = body.subarray(21, 86), ct = body.subarray(86), shared = ua.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, AUTH, Buffer.concat([Buffer.from('WebPush: info\0'), UAPUB, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16)); const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(pt.subarray(0, pt.length - 1).toString('utf8'));
}
const pushSrv = http.createServer((req, res) => { const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => { try { assert.ok(/^vapid t=/.test(req.headers.authorization || '')); inbox.push(decrypt(Buffer.concat(ch))); res.writeHead(201); res.end(); } catch (e) { res.writeHead(400); res.end(); } }); });
(async () => {
  await new Promise(f => pushSrv.listen(PPORT, f));
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', PUSH_ALLOW_ANY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  const es = [{ _k: 'O', n: 'אור פהר', a: 7850, c: 'בן', t: '16:00', p: '0546751763' }];
  for (let i = 0; i < 14; i++) es.push({ _k: 'b' + i, n: 'לקוח בן ' + (i + 1), a: 300 + i, c: 'בן', t: String(8 + Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00') });
  es.push({ _k: 'R1', n: 'רון בר', a: 700, c: 'רובי', t: '09:00' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: es }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: HOME } = await api('POST', '/api/clinks', { c: 'בן', perm: true }); // הסמל ״הגבייה שלי״ של בן
  const { url: HOMER } = await api('POST', '/api/clinks', { c: 'רובי', perm: true });
  // פרסום הרשימה עצמו כבר יצר לכל גובה עדכון ״נוסף לך איסוף״ (אחד לכל גובה) — מסמנים ״ראיתי״ לפני התרחיש
  { const M0 = await api('GET', '/api/mev?work=' + W); assert.strictEqual(M0.filter(x => x.c === 'בן').length, 1); assert.match(M0.find(x => x.c === 'בן').text, /^נוסף לך איסוף: אור פהר/);
    for (const x of M0) { const t = (x.c === 'בן' ? HOME : HOMER).split('k=')[1]; await octx.request.post(URL + '/api/public/coll/' + t + '/mev/' + x.id + '/seen'); } }
  // הטלפון של בן: פתוח מהמסך הבית, ההרשאה תינתן, וההרשמה מחזירה את המנוי של ״הטלפון״
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  await cctx.addInitScript((S) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true });
    if (window.Notification) { Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('perm') || 'default', configurable: true }); Notification.requestPermission = async () => { localStorage.setItem('perm', 'granted'); return 'granted'; }; }
    const fake = { endpoint: S.endpoint, toJSON: () => S, unsubscribe: async () => true };
    if (window.PushManager) { PushManager.prototype.getSubscription = async function () { return localStorage.getItem('fsub') ? fake : null; }; PushManager.prototype.subscribe = async function (o) { if (!o || !o.applicationServerKey || o.applicationServerKey.length !== 65) throw new Error('bad'); localStorage.setItem('fsub', '1'); return fake; }; }
  }, SUB);
  let c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const oRow = (k) => o.locator(`.li[data-key="${k}"]`);
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === k);
  const editRow = async (k, set) => { await oRow(k).locator(`[data-edrow="${k}"]`).click(); for (const [f, v] of Object.entries(set)) { const sel = `[data-ied="${k}"] [data-ei="${f}"]`; if (f === 'c') { await o.waitForFunction((s) => [...document.querySelectorAll(s + ' option')].some(x => x.textContent === 'רובי'), sel); await o.selectOption(sel, { label: v }); } else await o.fill(sel, v); } await o.click(`[data-ied="${k}"] [data-esave]`); await o.waitForFunction((k) => !document.querySelector(`[data-ied="${k}"]`), k, { timeout: 10000 }); };
  const waitInbox = async (n) => { for (let i = 0; i < 80 && inbox.length < n; i++) await new Promise(r => setTimeout(r, 100)); assert.strictEqual(inbox.length, n, 'מספר התראות Push'); };
  const MSG = 'המנהל עדכן את האיסוף של אור פהר. השעה השתנתה מ־16:00 ל־17:30 והסכום השתנה מ־7,850 ₪ ל־7,500 ₪.';

  await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.li[data-key="O"]'); await o.waitForTimeout(500);
  await c.goto(HOME); await c.waitForSelector('.cp-row');

  await step('דף בן: ״הפעל התראות בטלפון״ ליד ״הוסף את הגבייה שלי למסך הבית״ — הפעלה, ומצב ״התראות פעילות״', async () => {
    const b1 = c.locator('[data-npush]'); assert.ok(await b1.isVisible()); // ״הוסף למסך הבית״ מוסתר — הדף כבר נפתח מהסמל
    assert.match(await c.innerText('.cp-nps'), /נדרשת הרשאה/);
    await b1.click(); await c.waitForFunction(() => /התראות פעילות ✓/.test(document.querySelector('.cp-nps')?.textContent || ''), null, { timeout: 10000 });
    assert.ok(await c.isVisible('.cp-bell')); assert.strictEqual(await c.locator('.cp-bn').count(), 0);
  });

  await step('המנהל משנה שעה וסכום יחד ושומר: התראה אחת לטלפון; בדף בן — פס עם שני השינויים, בלי רענון ובלי קפיצת גלילה; הפעמון מונה 1', async () => {
    await c.evaluate(() => { const r = document.querySelector('.cp-row[data-k="b9"]'); window.scrollBy(0, r.getBoundingClientRect().top - 300); }); await c.waitForTimeout(300);
    const t0 = await c.evaluate(() => document.querySelector('.cp-row[data-k="b9"]').getBoundingClientRect().top);
    await c.evaluate(() => { window.__noReload = true; window.__mon = []; window.__on = true; const f = () => { const r = document.querySelector('.cp-row[data-k="b9"]'); if (r) window.__mon.push(r.getBoundingClientRect().top); if (window.__on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await editRow('O', { t: '17:30', a: '7500' });
    await waitInbox(1); assert.strictEqual(inbox[0].body, 'יש עדכון בדף הגבייה שלך'); assert.match(inbox[0].url, /^\/coll\.html\?k=[^&]+&mev=\d+$/);
    await c.waitForSelector('.cp-mev', { timeout: 10000 });
    assert.strictEqual((await c.innerText('.cp-mev .cp-mx')).trim(), MSG);
    assert.strictEqual((await c.innerText('.cp-bn')).trim(), '1');
    assert.ok(await c.evaluate(() => window.__noReload), 'בלי רענון');
    await c.waitForTimeout(800); const mon = await c.evaluate(() => { window.__on = false; return window.__mon; });
    assert.ok(Math.max(...mon.map(y => Math.abs(y - t0))) <= 2, 'בלי קפיצת גלילה');
    assert.match(await c.innerText('.cp-row[data-k="O"]'), /17:30[\s\S]*7,500/);
    await new Promise(r => setTimeout(r, 1000)); assert.strictEqual(inbox.length, 1, 'התראה אחת לשמירה');
  });

  await step('אצל המנהל: ״טרם סומן כנראה״; בן לוחץ ״הצג שינוי״ (השורה מודגשת) ו״ראיתי״ — אצל המנהל מיד ״הגובה ראה בשעה …״', async () => {
    await oRow('O').locator('.mev-st').waitFor({ timeout: 10000 }); assert.match(await oRow('O').locator('.mev-st').innerText(), /עדכון לבן · \d{2}:\d{2}[\s\S]*טרם סומן כנראה/);
    await c.click('[data-mshow]'); await c.waitForSelector('.cp-row[data-k="O"].cp-hl');
    await c.click('[data-mseen]'); await c.waitForFunction(() => !document.querySelector('.cp-mev'));
    await o.waitForFunction(() => /הגובה ראה בשעה \d{2}:\d{2}/.test(document.querySelector('.li[data-key="O"] .mev-st')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual(await o.locator('#cev-card [data-cseen]').count(), 0, '״ראיתי״ נפרד מ״בדקתי״ של המנהל');
  });

  await step('״ראיתי״ נשמר: אחרי רענון — אין פס; בפעמון כל העדכונים (״ראיתי · שעה״)', async () => {
    await c.reload(); await c.waitForSelector('.cp-row'); assert.strictEqual(await c.locator('.cp-mev').count(), 0);
    await c.click('[data-bell]'); assert.match(await c.innerText('.cp-bellp'), /אור פהר[\s\S]*ראיתי · \d{2}:\d{2}/);
  });

  await step('שמירה בלי שינוי — בלי התראה ובלי עדכון', async () => {
    const n0 = inbox.length; await editRow('O', { t: '17:30' }); await new Promise(r => setTimeout(r, 1500)); assert.strictEqual(inbox.length, n0);
    assert.strictEqual((await api('GET', '/api/mev?work=' + W)).length, 3); // פרסום (בן + רובי) + השינוי
  });

  await step('הדף של בן סגור: המנהל משנה טלפון — Push מגיע; פתיחה מההתראה מציגה את העדכון בדף, בולט גם אחרי פתיחה מחדש', async () => {
    await c.close(); const n0 = inbox.length;
    await editRow('O', { p: '0501234567' }); await waitInbox(n0 + 1);
    const m = inbox[inbox.length - 1]; c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
    await c.goto(URL + m.url); await c.waitForSelector('.cp-mev');
    assert.match(await c.innerText('.cp-mev'), /המנהל עדכן את האיסוף של אור פהר\. הטלפון השתנה מ־0546751763 ל־0501234567\./);
    assert.ok(await c.evaluate(() => !!document.querySelector('.cp-mev.cp-hl')), 'העדכון מההתראה מודגש');
    await c.reload(); await c.waitForSelector('.cp-mev'); // עד ״ראיתי״ — נשאר בולט
  });

  await step('העברת לקוח מבן לרובי: לבן ״האיסוף הוסר מהדף שלך״ (Push), לרובי ״נוסף לך איסוף״ — כל אחד רק את שלו', async () => {
    const n0 = inbox.length, idBefore = Math.max(0, ...(await api('GET', '/api/mev?work=' + W)).map(x => x.id));
    const r = await cctx.newPage(); await r.goto(HOMER); await r.waitForSelector('.cp-row');
    await editRow('O', { c: 'רובי' });
    await waitInbox(n0 + 1); // רק לטלפון של בן (רובי לא הפעיל התראות)
    await c.waitForFunction(() => /האיסוף של אור פהר הוסר מהדף שלך/.test(document.querySelector('#cp')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual(await c.locator('.cp-row[data-k="O"]').count(), 0);
    await r.waitForFunction(() => /נוסף לך איסוף: אור פהר/.test(document.querySelector('.cp-mev')?.textContent || ''), null, { timeout: 10000 });
    assert.strictEqual(await r.locator('.cp-row[data-k="O"]').count(), 1);
    const M = (await api('GET', '/api/mev?work=' + W)).filter(x => x.id > idBefore); // רק מה שנוצר בהעברה
    assert.strictEqual(M.length, 2, 'עדכון אחד לכל גובה');
    assert.ok(M.some(x => x.c === 'בן' && /הוסר מהדף שלך/.test(x.text)) && M.some(x => x.c === 'רובי' && /נוסף לך איסוף/.test(x.text)));
    assert.ok(!M.some(x => x.c === 'רובי' && /הוסר/.test(x.text)) && !M.some(x => x.c === 'בן' && /נוסף לך/.test(x.text)));
    await r.close();
  });

  await step('שינוי של הגובה עצמו לא יוצר לו התראה', async () => {
    const n0 = inbox.length, m0 = (await api('GET', '/api/mev?work=' + W)).length;
    await c.click('[data-ck="b0"]'); await c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
    await new Promise(r => setTimeout(r, 1200)); assert.strictEqual(inbox.length, n0); assert.strictEqual((await api('GET', '/api/mev?work=' + W)).length, m0);
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill(); pushSrv.close();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

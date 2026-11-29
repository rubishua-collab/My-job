// בדיקת קבלה: התראות דחיפה לטלפון של המנהל — גם כשהתוכנה סגורה — ושני מכשירים (המנהל והגובה), אייפון.
// שירות ההתראות מדומה כאן: שרת מקומי שמקבל את ההתראה, מאמת את חתימת VAPID ומפענח את התוכן (RFC 8291) — כמו שאפל / גוגל עושים.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const http = require('http'), crypto = require('crypto');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8579, URL = 'http://localhost:' + PORT, PPORT = PORT + 1;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-push-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 700)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

// ---- ״הטלפון של המנהל״: מפתחות המנוי + שירות התראות מדומה ----
const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
const AUTH = crypto.randomBytes(16), UAPUB = ua.getPublicKey();
const SUB = { endpoint: `http://localhost:${PPORT}/push/manager-iphone`, keys: { p256dh: b64u(UAPUB), auth: b64u(AUTH) } };
const inbox = []; let reject = 0;
function decrypt(body) {
  const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  assert.strictEqual(rs, 4096); assert.strictEqual(idlen, 65);
  const shared = ua.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, AUTH, Buffer.concat([Buffer.from('WebPush: info\0'), UAPUB, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.strictEqual(pt[pt.length - 1], 2); return JSON.parse(pt.subarray(0, pt.length - 1).toString('utf8'));
}
function verifyVapid(h) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h || ''); assert.ok(m, 'כותרת VAPID');
  const [hd, pl, sig] = m[1].split('.'); const k = unb64u(m[2]); assert.strictEqual(k.length, 65);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(k.subarray(1, 33)), y: b64u(k.subarray(33)) }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(hd + '.' + pl), { key, dsaEncoding: 'ieee-p1363' }, unb64u(sig)), 'חתימת VAPID תקינה');
  const c = JSON.parse(unb64u(pl)); assert.strictEqual(c.aud, `http://localhost:${PPORT}`); assert.ok(c.exp > Date.now() / 1000); assert.ok(/^(mailto:|https:)/.test(c.sub));
}
const pushSrv = http.createServer((req, res) => {
  const ch = []; req.on('data', d => ch.push(d)); req.on('end', () => {
    try {
      if (reject) { reject--; res.writeHead(503); return res.end(); } // תקלה זמנית בשירות — השרת אמור לנסות שוב
      assert.strictEqual(req.headers['content-encoding'], 'aes128gcm'); assert.strictEqual(req.headers.urgency, 'high'); assert.ok(+req.headers.ttl > 0);
      verifyVapid(req.headers.authorization);
      inbox.push({ at: Date.now(), m: decrypt(Buffer.concat(ch)) }); res.writeHead(201); res.end();
    } catch (e) { console.log('push error', e.message); res.writeHead(400); res.end(e.message); }
  });
});

(async () => {
  await new Promise(f => pushSrv.listen(PPORT, f));
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '', PUSH_ALLOW_ANY: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch();
  const errs = [];
  // מכשיר המנהל (אייפון, אפליקציה מהמסך הבית — ההרשאה ניתנה)
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', permissions: ['notifications'] });
  // ההרשמה בדפדפן הבדיקה מחזירה את המנוי של ״הטלפון״ (בדפדפן אמיתי — שירות ההתראות של אפל)
  await octx.addInitScript((S) => {
    Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true });
    // הרשאת ההתראות של האייפון: ״טרם אושרה״ עד שלוחצים ״אפשר״
    if (window.Notification) { Object.defineProperty(Notification, 'permission', { get: () => localStorage.getItem('perm') || 'default', configurable: true }); Notification.requestPermission = async () => { localStorage.setItem('perm', 'granted'); return 'granted'; }; }
    const fake = { endpoint: S.endpoint, options: { applicationServerKey: null }, toJSON: () => S, unsubscribe: async () => { localStorage.removeItem('fsub'); return true; } };
    if (window.PushManager) {
      PushManager.prototype.getSubscription = async function () { return localStorage.getItem('fsub') ? fake : null; };
      PushManager.prototype.subscribe = async function (o) { if (!o || !o.userVisibleOnly || !o.applicationServerKey || o.applicationServerKey.length !== 65) throw new Error('bad subscribe'); localStorage.setItem('fsub', '1'); return fake; };
    }
  }, SUB);
  let o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [{ _k: 'L', n: 'ליאור גושן', a: 500, c: 'בן', t: '10:00' }, { _k: 'M', n: 'מאיר טל', a: 300, c: 'בן', t: '11:00' }, { _k: 'X', n: 'אחר', a: 700, c: 'רובי', t: '09:00' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'בן' });
  const ent = async (k) => (await api('GET', '/api/accounts/' + W)).entries.find(x => x._k === k);
  const kpis = async (p) => (await p.locator('.kpis .kpi .v').allInnerTexts()).slice(0, 3).map(numOf);
  const waitInbox = async (n, ms = 10000) => { const t = Date.now(); while (inbox.length < n && Date.now() - t < ms) await new Promise(r => setTimeout(r, 100)); assert.strictEqual(inbox.length, n, 'מספר ההתראות שהתקבלו'); };

  await step('במסך המנהל: ״התראות גובים בטלפון״ — מצב ההרשאה בפועל, ״הפעל התראות גובים בטלפון״ ו״שלח התראת ניסיון״', async () => {
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-push [data-pexp]');
    await o.waitForFunction(() => /כבויות במכשיר הזה/.test(document.querySelector('#cev-push .cev-pst')?.textContent || ''));
    await o.click('#cev-push [data-pexp]'); await o.waitForSelector('#cev-push [data-pon]');
    const t0 = await o.innerText('#cev-push'); assert.match(t0, /כבויות במכשיר הזה/); assert.match(t0, /הרשאת התראות:\s*טרם אושרה/); assert.match(t0, /פתוח מהמסך הבית:\s*כן/); assert.match(t0, /המכשיר רשום בשרת:\s*לא/);
    assert.ok(await o.locator('#cev-push [data-ptest]').isDisabled(), 'ניסיון — רק אחרי הפעלה');
    await o.click('#cev-push [data-pon]'); await o.waitForFunction(() => /ההתראות הופעלו/.test(document.querySelector('#cev-push')?.textContent || ''));
    const t1 = await o.innerText('#cev-push'); assert.match(t1, /פועלות במכשיר הזה/); assert.match(t1, /הרשאת התראות:\s*אושרה/); assert.match(t1, /המכשיר רשום בשרת:\s*כן/);
    await o.click('#cev-push [data-ptest]'); await o.waitForFunction(() => /התראת ניסיון נשלחה ✓/.test(document.querySelector('#cev-push')?.textContent || ''));
    await waitInbox(1); assert.match(inbox[0].m.title, /התראת ניסיון/); assert.match(inbox[0].m.body, /ההתראות פועלות/);
    await o.waitForFunction(() => /נמסרה לשירות ההתראות ✓/.test(document.querySelector('#cev-push')?.textContent || ''));
    inbox.length = 0;
  });

  await step('אייפון שלא פתוח מהמסך הבית: מוצגים השלבים להפעלה, והכפתור לא פעיל', async () => {
    const x = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' }); const p = await x.newPage();
    await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
    await p.goto(URL + '/#/acc/' + W); await p.click('#cev-push [data-pexp]'); await p.waitForSelector('#cev-push [data-pon]');
    const t = await p.innerText('#cev-push'); assert.match(t, /הוסף למסך הבית/); assert.match(t, /iOS 16\.4/); assert.match(t, /פתוח מהמסך הבית:\s*לא/);
    assert.ok(await p.locator('#cev-push [data-pon]').isDisabled()); await x.close();
  });

  // ---- המנהל סוגר לגמרי את התוכנה (אין אף דף פתוח) ----
  await o.close();
  const cctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const c = await cctx.newPage(); c.on('pageerror', e => errs.push('coll: ' + e.message));
  const saved = () => c.waitForFunction(() => document.querySelector('#cp-st')?.textContent === 'נשמר ✓', null, { timeout: 10000 });
  const report = async (k, v) => { await c.click(`[data-ep="${k}"]`); await c.fill('#cp-in', String(v)); await c.click('[data-eok]'); await saved(); };
  await c.goto(LINK); await c.waitForSelector('.cp-row');

  let first;
  await step('התוכנה של המנהל סגורה: הגובה מדווח 400 מתוך 500 → ״נשמר ✓״ אצלו, והתראת דחיפה אחת מגיעה לטלפון של המנהל', async () => {
    await report('L', 400);
    await waitInbox(1); first = inbox[0].m;
    assert.strictEqual(first.title, 'ליאור גושן · בן');
    assert.match(first.body, /^\d{2}:\d{2} \| בן דיווח על גבייה חלקית — תוכנן 500 ₪, נגבה 400 ₪, נותרו 100 ₪/);
    assert.match(first.body, new RegExp('דף ' + DATE.split('-').reverse().join('\\.')));
    assert.ok(first.url.startsWith('/#/acc/' + encodeURIComponent(W) + '?hl=L&ev='), first.url);
    await new Promise(r => setTimeout(r, 1500)); assert.strictEqual(inbox.length, 1, 'התראה אחת בלבד');
    const e = await ent('L'); assert.deepStrictEqual([e.s, e.a, e.ga], ['נאסף', 500, 400]);
  });

  await step('פתיחה דרך ההתראה: העדכון המדויק מודגש, עדכון אחד שטרם נבדק, נגבו 400 ונותרו 100; ״צפוי״/״נגבה״/״נשאר״ מעודכנים', async () => {
    o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
    await o.goto(URL + first.url); await o.waitForSelector('#cev-card .cev-i');
    await o.waitForFunction(() => !!document.querySelector('#cev-card .cev-i.hl'));
    assert.strictEqual(numOf(await o.innerText('#cev-card .cev-n')), 1);
    const it = await o.innerText('#cev-card .cev-i.hl'); assert.match(it, /בן דיווח על גבייה חלקית — תוכנן 500 ₪, נגבה 400 ₪, נותרו 100 ₪/); assert.match(it, /ליאור גושן/);
    assert.strictEqual(await o.locator('#cev-card .cev-i.new').count(), 1);
    assert.deepStrictEqual(await kpis(o), [1500, 400, 1100]);
    assert.match(await o.innerText('[data-key="L"]'), /400/);
  });

  await step('תיקון ל-350 (המנהל סגר שוב): התראה נוספת ״מ־400 ₪ ל־350 ₪ … נותרו 150 ₪״', async () => {
    await o.close(); inbox.length = 0;
    await report('L', 350); await waitInbox(1);
    assert.match(inbox[0].m.body, /בן תיקן את הסכום שנגבה מ־400 ₪ ל־350 ₪ — תוכנן 500 ₪, נותרו 150 ₪/);
  });

  await step('תקלה זמנית בשירות ההתראות: השרת מנסה שוב — ההתראה מגיעה פעם אחת', async () => {
    inbox.length = 0; reject = 1;
    await c.click('[data-et="M"]'); await c.fill('#cp-in', '11:30'); await c.click('[data-eok]'); await saved();
    await waitInbox(1); assert.match(inbox[0].m.body, /בן שינה את שעת האיסוף מ־11:00 ל־11:30/);
    await new Promise(r => setTimeout(r, 2500)); assert.strictEqual(inbox.length, 1);
  });

  await step('הגובה בלי קליטה: ״ממתינה לסנכרון״, ובחיבור — נשמר פעם אחת, התראה אחת ואירוע אחד', async () => {
    inbox.length = 0;
    await cctx.setOffline(true);
    await c.click('[data-ck="M"]');
    await c.waitForFunction(() => /ממתינה לסנכרון/.test(document.querySelector('#cp-st')?.textContent || ''));
    assert.strictEqual(inbox.length, 0);
    await cctx.setOffline(false); await c.evaluate(() => window.dispatchEvent(new Event('online'))); await saved();
    await waitInbox(1); assert.match(inbox[0].m.body, /בן דיווח על גבייה מלאה — תוכנן 300 ₪, נגבה 300 ₪, נותרו 0 ₪/);
    await new Promise(r => setTimeout(r, 1500)); assert.strictEqual(inbox.length, 1);
    const evs = await api('GET', '/api/cev/row?work=' + W + '&key=M'); assert.strictEqual(evs.filter(x => x.kind === 'mark').length, 1);
  });

  await step('המנהל מנותק מהאינטרנט: פעולות הגובה נשמרות ונשלחות; בחיבור הבא כל הפעולות מופיעות פעם אחת והסכומים נכונים', async () => {
    o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
    await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('#cev-card .cev-i'); await o.waitForTimeout(800);
    const before = await o.locator('#cev-card .cev-i').count();
    await octx.setOffline(true); await o.evaluate(async () => { const { App } = await import('/js/app.js'); App.live.close(); App.live.onerror && App.live.onerror(new Event('error')); });
    inbox.length = 0;
    await report('L', 450); // 350 → 450
    await c.click('[data-ck="M"]'); await saved(); // ביטול ״נאסף״ של מאיר טל
    await waitInbox(2); // ההתראות נשלחות מהשרת גם כשמסך המנהל מנותק
    assert.match(inbox[0].m.body, /מ־350 ₪ ל־450 ₪ — תוכנן 500 ₪, נותרו 50 ₪/); assert.match(inbox[1].m.body, /בן ביטל את סימון ״נאסף״/);
    await o.waitForSelector('#cev-off', { timeout: 15000 }); assert.match(await o.innerText('#cev-off'), /העדכונים בזמן אמת מושהים/);
    await octx.setOffline(false); await o.evaluate(() => window.dispatchEvent(new Event('online')));
    await o.waitForFunction(() => !document.querySelector('#cev-off'), null, { timeout: 20000 });
    await o.waitForFunction((n) => document.querySelectorAll('#cev-card .cev-i').length >= n, before + 2, { timeout: 15000 });
    await o.waitForTimeout(2500);
    const ids = await o.locator('#cev-card .cev-i').evaluateAll(l => l.map(x => x.dataset.cev));
    assert.strictEqual(new Set(ids).size, ids.length, 'אין כפילויות'); assert.strictEqual(ids.length, before + 2);
    const all = await api('GET', '/api/cev?work=' + W + '&limit=200'); assert.strictEqual(all.items.length, 6); assert.strictEqual(all.unseen, 6); // 400, 350, שעה, סימון, 450, ביטול — אף אחד עוד לא סומן ״בדקתי״
    assert.deepStrictEqual(await kpis(o), [1500, 450, 1050]); // ליאור 450 מתוך 500; מאיר 300 חזר לגבייה; אחר 700
    const toasts = await o.locator('.cev-t').evaluateAll(l => l.map(x => x.dataset.ev)); assert.strictEqual(new Set(toasts).size, toasts.length);
  });

  await step('״שמור שינויים״ במסך עריכה שנשאר פתוח לא דורס דיווח חדש של גובה', async () => {
    await o.goto(URL + '/#/acc/' + W + '?edit=1'); await o.waitForSelector('#ed-savestay');
    await report('L', 420); // הגובה מדווח בזמן שהמסך פתוח בעריכה
    const inp = o.locator('[data-k="n"]').last(); await inp.fill('אחר בע״מ');
    await o.click('#ed-savestay');
    await o.waitForFunction(() => /עודכן ממכשיר אחר/.test(document.querySelector('#ed-err')?.textContent || ''), null, { timeout: 10000 });
    assert.match(await o.innerText('#ed-err'), /פתח את הגרסה העדכנית/);
    const e = await ent('L'); assert.deepStrictEqual([e.s, e.a, e.ga], ['נאסף', 500, 420], 'הדיווח של הגובה נשמר');
    assert.strictEqual((await ent('X')).n, 'אחר');
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill(); pushSrv.close();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

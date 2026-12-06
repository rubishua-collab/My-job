// ״מכשירים וכניסות״ — ״＋ הוסף גובה חדש״ (נתונים בדויים בלבד, בלי שליחה אמיתית): שם + טלפון → ״שמור ושלח הזמנה״ / ״שמור בלבד״,
// מניעת כפילות לפי מספר (05… / ‎+972…) ולפי שם, הכרטיס מוצג מיד, הזמנה מאוחרת מהכרטיס, הרשמה מהקישור בטלפון → משתמש אחד מקושר לכרטיס,
// אישור מכשיר לפי התהליך הקיים, ״חובה להיכנס״ נשאר בידי המנהל, הרשאה בשרת למנהל בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8655, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-dva-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 900)); } };
const N1 = 'גובה חדש דמה', N2 = 'גובה שני דמה', PW = 'Dummy-pass-9';

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  // המנהל — מהטלפון
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  const api = async (m, u, body) => { const r = await octx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const card = (n) => o.locator(`.dv-c[data-dv-c="${n}"]`);
  try {
    await o.goto(BASE + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    await api('POST', '/api/collectors/add', { name: 'גובה ותיק דמה', opId: 'old1' });

    await step('בראש ״מכשירים וכניסות״, מעל רשימת הגובים: ״＋ הוסף גובה חדש״ → טופס עם שם וטלפון בלבד ושתי אפשרויות', async () => {
      await o.goto(BASE + '/#/devices'); await o.waitForSelector('#dv-new');
      assert.strictEqual((await o.innerText('#dv-new')).trim(), '＋ הוסף גובה חדש');
      assert.ok(await o.evaluate(() => { const b = document.getElementById('dv-new'), c = document.querySelector('.dv-c'); return !!c && !!(b.compareDocumentPosition(c) & 4); }), 'הכפתור מעל הכרטיסים');
      await o.click('#dv-new'); await o.waitForSelector('#dvf');
      assert.strictEqual(await o.locator('#dvf input').count(), 2);
      assert.deepStrictEqual(await o.$$eval('#dvf .dv-fb button', els => els.map(e => e.textContent.trim())), ['שמור ושלח הזמנה', 'שמור בלבד']);
      await o.click('#dvf-inv'); await o.waitForSelector('#dvf-err .note'); assert.match(await o.innerText('#dvf-err'), /שם הגובה/);
      await o.fill('#dvf-n', N1); await o.fill('#dvf-p', '12'); await o.click('#dvf-inv'); await o.waitForFunction(() => /נייד/.test(document.getElementById('dvf-err').textContent));
    });

    let INV = '';
    await step('״שמור ושלח הזמנה״: הגובה נשמר ברשימה עם המספר, הכרטיס מוצג מיד עם קישור אישי — וואטסאפ למספר שהוזן + ״העתק קישור״', async () => {
      await o.fill('#dvf-p', '050-000-0201'); await o.click('#dvf-inv');
      await o.waitForSelector(`.dv-c[data-dv-c="${N1}"] [data-dv-url]`); assert.strictEqual(await o.locator('#dvf').count(), 0);
      INV = await card(N1).locator('[data-dv-url]').inputValue(); assert.match(INV, /\/join\.html#[\w-]{20,}$/);
      const href = await card(N1).locator('[data-dv-wa]').getAttribute('href');
      assert.ok(href.startsWith('https://wa.me/972500000201?text='), href); assert.ok(decodeURIComponent(href).includes(INV), 'ההודעה כוללת את הקישור');
      assert.match(await card(N1).locator('[data-dv-wa]').innerText(), /050-0000201/);
      assert.strictEqual((await card(N1).locator('[data-dv-copy]').innerText()).trim(), 'העתק קישור');
      assert.match(await card(N1).locator('[data-dv-st]').innerText(), /הוזמן — ממתין להרשמה/);
      assert.ok((await api('GET', '/api/collectors/all')).some(x => x.name === N1 && x.active), 'ברשימת הגובים הקיימת');
      assert.strictEqual((await api('GET', '/api/collectors/phones'))[N1.toLowerCase()] || Object.values(await api('GET', '/api/collectors/phones'))[0], '972500000201');
      await o.screenshot({ path: path.join(DATA, 'dv-add-invite.png') });
    });

    await step('אותו מספר בכתיב ‎+972 — בלי כפילות: מוצגת הודעה וכפתור לכרטיס הקיים; אותו שם עם מספר אחר — גם', async () => {
      await o.click('#dv-new'); await o.waitForSelector('#dvf');
      await o.fill('#dvf-n', 'שם אחר דמה'); await o.fill('#dvf-p', '+972 50-000-0201'); await o.click('#dvf-only');
      await o.waitForSelector('#dvf-show'); assert.match(await o.innerText('#dvf-err'), new RegExp('כבר שייך לגובה ' + N1));
      await o.click('#dvf-show'); await o.waitForSelector(`.dv-c.dv-hi[data-dv-c="${N1}"]`);
      await o.click('#dv-new'); await o.fill('#dvf-n', N1); await o.fill('#dvf-p', '0500000999'); await o.click('#dvf-only');
      await o.waitForSelector('#dvf-show'); assert.match(await o.innerText('#dvf-err'), /כבר קיים/); await o.click('#sheet [data-close]');
      assert.strictEqual(await o.locator(`.dv-c[data-dv-c="${N1}"]`).count(), 1);
      assert.ok(!(await api('GET', '/api/collectors/all')).some(x => x.name === 'שם אחר דמה'));
    });

    await step('״שמור בלבד״: נשמר והכרטיס מוצג מיד (״טרם הוזמן״); אחר כך ״שלח הזמנה להרשמה״ מהכרטיס — עם המספר שנשמר', async () => {
      await o.click('#dv-new'); await o.fill('#dvf-n', N2); await o.fill('#dvf-p', '0500000202'); await o.click('#dvf-only');
      await o.waitForSelector(`.dv-c.dv-hi[data-dv-c="${N2}"]`); assert.strictEqual(await card(N2).locator('[data-dv-url]').count(), 0);
      assert.match(await card(N2).locator('[data-dv-st]').innerText(), /טרם הוזמן/); assert.match(await card(N2).innerText(), /050-0000202/);
      await o.reload(); await o.waitForSelector(`.dv-c[data-dv-c="${N2}"]`);
      await card(N2).locator('[data-dv-inv]').click(); await card(N2).locator('[data-dv-url]').waitFor();
      assert.ok((await card(N2).locator('[data-dv-wa]').getAttribute('href')).startsWith('https://wa.me/972500000202?text='));
      // גם גובה ותיק שנשמר קודם (בלי מספר) — אפשר להזמין
      await card('גובה ותיק דמה').locator('[data-dv-inv]').click(); await card('גובה ותיק דמה').locator('[data-dv-url]').waitFor();
    });

    await step('הרשמה מהקישור בטלפון של הגובה → המשתמש מקושר לכרטיס, המצב מתעדכן; אחרי רענון — כרטיס אחד עם המשתמש הנכון', async () => {
      const c = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const p = await c.newPage(); p.on('pageerror', e => errs.push('coll: ' + e.message));
      await p.goto(INV); await p.waitForSelector('#jf');
      await p.fill('input[name=u]', 'new-dummy'); await p.fill('input[name=p]', PW); await p.fill('input[name=p2]', PW); await p.click('#jg'); await p.waitForSelector('#ca-wait');
      await o.reload(); await o.waitForSelector(`.dv-c[data-dv-c="${N1}"]`);
      assert.strictEqual(await o.locator(`.dv-c[data-dv-c="${N1}"]`).count(), 1);
      assert.match(await card(N1).locator('[data-dv-st]').innerText(), /נרשם \(משתמש new-dummy\) — המכשיר ממתין לאישור/);
      assert.match(await card(N1).innerText(), /משתמש: new-dummy/);
      // אישור המכשיר — לפי התהליך הקיים; הטלפון נכנס לבד
      await o.click('#dv-pend [data-dv-ok]'); await o.waitForFunction((n) => /רשום ומאושר/.test(document.querySelector(`.dv-c[data-dv-c="${n}"] [data-dv-st]`)?.textContent || ''), N1);
      await p.waitForURL(/coll\.html/, { timeout: 20000 });
      const me = (await req(c, 'GET', '/api/me')).j; assert.strictEqual(me.user.role, 'collector'); assert.strictEqual(me.user.collector_name, N1);
      // ״חובה להיכנס״ לא הופעל אוטומטית — ההחלטה של המנהל
      assert.strictEqual(await card(N1).locator('[data-dv-req]').isChecked(), false);
      // הרשאות גובה: לא יכול להוסיף גובה / להזמין
      assert.ok([401, 403].includes((await req(c, 'POST', '/api/collectors/create', { name: 'פורץ', phone: '0500000300', opId: 'x' })).s));
      assert.ok([401, 403].includes((await req(c, 'POST', '/api/cinvites', { c: N2, opId: 'y' })).s));
      await c.close();
    });

    await step('בלי חיבור (אורח) — השרת דוחה הוספה', async () => {
      const c = await b.newContext(); assert.strictEqual((await req(c, 'POST', '/api/collectors/create', { name: 'אורח', phone: '0500000301', opId: 'z' })).s, 401); await c.close();
    });
  } finally {
    console.log(errs.length ? 'שגיאות דף: ' + errs.join(' | ') : '');
    await b.close(); srv.kill();
    const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length && !errs.length ? 0 : 1);
  }
})();

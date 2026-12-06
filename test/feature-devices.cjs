// ״מכשירים וכניסות״ (שלב 2) — בדיקת קבלה על נתונים בדויים בלבד (מסד ריק, שני גובים בדויים, בלי וואטסאפ).
// הזמנה → הרשמה → מכשיר ממתין → אישור מנהל → כניסה אוטומטית; ״חובה להיכנס״ לגובה אחד בלבד; חסימה מנתקת מיד; ברירת מחדל ללא שינוי.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8641, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-dv-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const A1 = 'גובה דמה א', B1 = 'גובה דמה ב', PW = 'Dummy-pass-9';

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message)); o.on('dialog', d => d.accept());
  const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  const api = async (m, u, body) => { const r = await octx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const phone = async (tag) => { const c = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' }); const p = await c.newPage(); p.on('pageerror', e => errs.push(tag + ': ' + e.message)); return { c, p }; };
  try {
    await o.goto(BASE + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-dv' })).id;
    { const d = await api('GET', '/api/accounts/' + W); d.entries = [
      { n: 'לקוח דמה 1', p: '050-0000101', a: 600, c: A1, t: '10:00', s: '' },
      { n: 'לקוח דמה 2', p: '050-0000102', a: 700, c: B1, t: '13:00', s: '' },
    ]; const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-dv' }); }
    const tokOf = (u) => { const x = new globalThis.URL(u); return x.searchParams.get('k') || decodeURIComponent(x.hash.slice(1)); };
    const TA = tokOf((await api('POST', '/api/clinks', { c: A1, perm: true })).url), TB = tokOf((await api('POST', '/api/clinks', { c: B1, perm: true })).url);
    const DA = tokOf((await api('POST', '/api/clinks', { workId: W, c: A1 })).url); // קישור יומי שכבר נשלח
    const P1 = await phone('A-phone');

    await step('ברירת מחדל: הקישורים שכבר נשלחו (קבוע + יומי) נפתחים בלי כניסה, כמו קודם', async () => {
      const x = await phone('fresh0');
      assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 200);
      assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(DA))).s, 200);
      await x.p.goto(BASE + '/coll.html?k=' + encodeURIComponent(TA)); await x.p.waitForSelector('.cp-row');
      assert.strictEqual(await x.p.locator('#ca-ov').count(), 0, 'אין טופס כניסה');
      await x.c.close();
    });

    let INV = '';
    await step('המנהל שולח הזמנה מ״מכשירים וכניסות״ — קישור הרשמה + כפתור וואטסאפ', async () => {
      await o.goto(BASE + '/#/devices'); await o.waitForSelector(`[data-dv-c="${A1}"]`);
      await o.click(`[data-dv-inv="${A1}"]`); await o.waitForSelector('[data-dv-url]');
      INV = await o.inputValue('[data-dv-url]'); assert.ok(/\/join\.html#[\w-]{20,}$/.test(INV), INV);
      assert.ok(await o.locator('.dv-inv a[href^="https://wa.me/"]').count());
      await shot(o, 'dv-1-manager-invite');
    });

    await step('הגובה נרשם מהקישור (שם משתמש + סיסמה) → ״המכשיר ממתין לאישור״; הדף לא נפתח לפני אישור', async () => {
      await P1.p.goto(INV); await P1.p.waitForSelector('#jf');
      await P1.p.fill('input[name=u]', 'dummy-a'); await P1.p.fill('input[name=p]', PW); await P1.p.fill('input[name=p2]', PW);
      await P1.p.click('#jg'); await P1.p.waitForSelector('#ca-wait');
      await shot(P1.p, 'dv-2-collector-waiting');
      const st = await req(P1.c, 'GET', '/api/public/cdev'); assert.strictEqual(st.j.status, 'pending');
      assert.strictEqual((await req(P1.c, 'GET', '/api/me')).s, 401, 'אין חיבור לפני אישור');
    });

    await step('קישור ההזמנה לשימוש אחד: מכשיר אחר מקבל ״כבר נוצל״', async () => {
      const x = await phone('fresh1'); const t = decodeURIComponent(new globalThis.URL(INV).hash.slice(1));
      const r = await req(x.c, 'GET', '/api/public/cjoin/' + encodeURIComponent(t)); assert.strictEqual(r.s, 410);
      const r2 = await req(x.c, 'POST', '/api/public/cjoin/' + encodeURIComponent(t), { username: 'other', password: PW }); assert.strictEqual(r2.s, 410);
      await x.c.close();
    });

    await step('המכשיר מופיע אצל המנהל ב״ממתין לפעולה שלי״ (ניהול גבייה יומית) ובמסך המכשירים', async () => {
      const S = await api('GET', '/api/between/summary'); assert.strictEqual(S.pending.devices.length, 1); assert.strictEqual(S.pending.devices[0].username, 'dummy-a');
      await o.goto(BASE + '/#/daily-coll'); await o.waitForSelector('[data-dc-dv]');
      await o.goto(BASE + '/#/devices'); await o.waitForSelector('#dv-pend [data-dv-ok]');
      await shot(o, 'dv-3-manager-pending');
    });

    await step('המנהל מאשר → הטלפון של הגובה נכנס לבד ונפתח ״הגבייה שלי״ עם הלקוחות שלו', async () => {
      await o.click('#dv-pend [data-dv-ok]');
      await P1.p.waitForURL(/\/coll\.html\?k=/, { timeout: 15000 }); await P1.p.waitForSelector('.cp-row');
      const me = await req(P1.c, 'GET', '/api/me'); assert.strictEqual(me.j.user.role, 'collector'); assert.strictEqual(me.j.user.collector_name, A1);
    });

    await step('״חובה להיכנס״ לגובה א: מכשיר בלי כניסה מקבל טופס כניסה, ובלי נתונים (גם בקישור היומי)', async () => {
      await o.goto(BASE + '/#/devices'); await o.waitForSelector(`[data-dv-req="${A1}"]`);
      await o.check(`[data-dv-req="${A1}"]`); await o.waitForFunction((c) => document.querySelector(`[data-dv-req="${c}"]`)?.checked && !document.querySelector(`[data-dv-req="${c}"]`).disabled, A1);
      await shot(o, 'dv-4-manager-required');
      const x = await phone('fresh2');
      const r = await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA)); assert.strictEqual(r.s, 401); assert.ok(r.j.needLogin); assert.ok(!r.j.entries, 'אין נתונים');
      assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(DA))).s, 401);
      assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA) + '/between')).s, 401);
      await x.p.goto(BASE + '/coll.html?k=' + encodeURIComponent(TA)); await x.p.waitForSelector('#ca-login');
      await shot(x.p, 'dv-5-collector-login');
      await x.c.close();
    });

    await step('גובה ב (בלי ״חובה להיכנס״) לא מושפע', async () => {
      const x = await phone('fresh3'); assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(TB))).s, 200); await x.c.close();
    });

    await step('הטלפון המאושר ממשיך לפתוח את הקישור; המנהל פותח את אותו קישור בלי בעיה', async () => {
      await P1.p.reload(); await P1.p.waitForSelector('.cp-row'); assert.strictEqual(await P1.p.locator('#ca-ov').count(), 0);
      assert.strictEqual((await req(octx, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 200);
    });

    await step('סיסמה שגויה → הודעה, בלי חיבור ובלי מכשיר חדש', async () => {
      const x = await phone('fresh4');
      const r = await req(x.c, 'POST', '/api/login', { username: 'dummy-a', password: 'wrong-pass-1' }); assert.strictEqual(r.s, 401);
      assert.strictEqual((await api('GET', '/api/devices')).pending.length, 0); await x.c.close();
    });

    let P2;
    await step('כניסה נכונה ממכשיר חדש (בדף הגבייה) → ממתין לאישור; המנהל חוסם → ״נחסם״, בלי גישה', async () => {
      P2 = await phone('B-device');
      await P2.p.goto(BASE + '/coll.html?k=' + encodeURIComponent(TA)); await P2.p.waitForSelector('#ca-login');
      await P2.p.fill('#ca-login input[name=u]', 'dummy-a'); await P2.p.fill('#ca-login input[name=p]', PW); await P2.p.click('#ca-go');
      await P2.p.waitForSelector('#ca-wait');
      const D = await api('GET', '/api/devices'); assert.strictEqual(D.pending.length, 1);
      await api('POST', `/api/devices/${D.pending[0].id}/decide`, { approve: false });
      await P2.p.waitForSelector('text=נחסם', { timeout: 10000 });
      assert.strictEqual((await req(P2.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 401);
      assert.strictEqual((await req(P2.c, 'POST', '/api/login', { username: 'dummy-a', password: PW })).j.blocked, true);
    });

    await step('חסימת הטלפון שאושר מנתקת אותו מיד — גם מדף הגבייה וגם מהתוכנה', async () => {
      const D = await api('GET', '/api/devices'); const d = D.rows.find(r => r.c === A1).devices.find(x => x.status === 'approved');
      await api('POST', `/api/devices/${d.id}/decide`, { approve: false });
      assert.strictEqual((await req(P1.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 401);
      assert.strictEqual((await req(P1.c, 'GET', '/api/me')).s, 401);
      await api('POST', `/api/devices/${d.id}/decide`, { approve: true }); // מחזירים
      assert.strictEqual((await req(P1.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 200);
    });

    await step('כניסה דרך מסך הכניסה הרגיל של התוכנה ממכשיר חדש → ממתין לאישור (לא נכנס)', async () => {
      const x = await phone('fresh5'); await x.p.goto(BASE + '/#/login');
      await x.p.fill('input[name=u]', 'dummy-a'); await x.p.fill('input[name=p]', PW); await x.p.click('form button');
      await x.p.waitForSelector('#ca-wait'); assert.strictEqual((await req(x.c, 'GET', '/api/me')).s, 401);
      await x.c.close();
    });

    await step('ביטול ״חובה להיכנס״ → הקישור נפתח שוב בלי כניסה', async () => {
      await api('POST', '/api/coll-access', { c: A1, on: false });
      const x = await phone('fresh6'); assert.strictEqual((await req(x.c, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 200); await x.c.close();
    });

    await step('הזמנה לגובה שכבר רשום = סיסמה חדשה + המכשיר החדש ממתין; המכשיר המאושר נשאר מאושר', async () => {
      const inv = await api('POST', '/api/cinvites', { c: A1 }); assert.strictEqual(inv.existing, 'dummy-a');
      const x = await phone('fresh7'); await x.p.goto(inv.url); await x.p.waitForSelector('#jf');
      assert.ok(/dummy-a/.test(await x.p.locator('#jf').innerText()));
      await x.p.fill('input[name=p]', 'New-pass-77'); await x.p.fill('input[name=p2]', 'New-pass-77'); await x.p.click('#jg'); await x.p.waitForSelector('#ca-wait');
      assert.strictEqual((await req(P1.c, 'POST', '/api/login', { username: 'dummy-a', password: 'New-pass-77' })).s, 200, 'המכשיר המאושר נכנס עם הסיסמה החדשה');
      await x.c.close();
    });

    await step('הרשאות: גובה לא יכול לאשר מכשירים, להזמין או לשנות ״חובה להיכנס״', async () => {
      const D = await api('GET', '/api/devices'); const pend = D.pending[0];
      assert.strictEqual((await req(P1.c, 'POST', `/api/devices/${pend.id}/decide`, { approve: true })).s, 403);
      assert.strictEqual((await req(P1.c, 'POST', '/api/cinvites', { c: A1 })).s, 403);
      assert.strictEqual((await req(P1.c, 'POST', '/api/coll-access', { c: A1, on: false })).s, 403);
      assert.strictEqual((await req(P1.c, 'GET', '/api/devices')).s, 403);
    });

    await step('יומן כניסות ומכשירים + יומן שינויים', async () => {
      const D = await api('GET', '/api/devices'); const w = D.log.map(l => l.what).join('|');
      for (const t of ['הרשמה מהזמנה', 'המכשיר אושר', 'המכשיר נחסם', 'הופעלה חובת כניסה', 'בוטלה חובת כניסה', 'כניסה']) assert.ok(w.includes(t), t);
      await o.goto(BASE + '/#/devices'); await o.waitForSelector('.dv-log', { state: 'attached' }); await o.click('.dv-log >> xpath=ancestor::details/summary'); await shot(o, 'dv-6-manager-devices');
    });

    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('שגיאה:', e.message); results.push({ ok: 0 }); }
  await b.close(); srv.kill();
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})();

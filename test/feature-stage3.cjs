// שלב 3 — בקשות תיקון, סגירת יום, קוד אימות למנהל. נתונים בדויים בלבד (מסד ריק, גובים ולקוחות בדויים, בלי וואטסאפ).
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8642, BASE = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-s3-'));
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).split('\n')[0].slice(0, 400)); } };
const A1 = 'גובה דמה א', B1 = 'גובה דמה ב';
// TOTP לבדיקה (אותו תקן שהשרת מממש)
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32dec = (s) => { let bits = 0, v = 0; const out = []; for (const ch of s.replace(/\s/g, '').toUpperCase()) { v = (v << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
const totp = (sec, off = 0) => { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + off)); const h = crypto.createHmac('sha1', b32dec(sec)).update(c).digest(); const o = h[19] & 15; return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await sleep(200);
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ viewport: { width: 1300, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push('office: ' + e.message));
  let promptAns = null; o.on('dialog', d => d.type() === 'prompt' ? d.accept(promptAns ?? '') : d.accept());
  const shots = process.env.SHOTS; const shot = (p, n) => shots ? p.screenshot({ path: path.join(shots, n + '.png') }) : null;
  const req = async (ctx, m, u, body) => { const r = await ctx.request.fetch(BASE + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: BASE } }); return { s: r.status(), j: await r.json().catch(() => null) }; };
  const api = async (m, u, body) => { const x = await req(octx, m, u, body); if (x.s >= 400) throw new Error(u + ' ' + x.s + ': ' + JSON.stringify(x.j)); return x.j; };
  try {
    await o.goto(BASE + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
    const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const W = (await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'mk-s3' })).id;
    { const d = await api('GET', '/api/accounts/' + W); d.entries = [
      { n: 'לקוח דמה 1', p: '050-0000101', a: 400, c: A1, t: '10:00', s: '' },
      { n: 'לקוח דמה 2', p: '050-0000102', a: 250, c: A1, t: '11:00', s: '' },
      { n: 'לקוח דמה 3', p: '050-0000103', a: 700, c: B1, t: '13:00', s: '' },
    ]; const data = { ...d }; ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete data[k]);
      await api('PUT', '/api/accounts/' + W, { data, baseVersion: d._version, opId: 'put-s3' }); }
    const tokOf = (u) => { const x = new globalThis.URL(u); return x.searchParams.get('k') || decodeURIComponent(x.hash.slice(1)); };
    const TA = tokOf((await api('POST', '/api/clinks', { c: A1, perm: true })).url), TB = tokOf((await api('POST', '/api/clinks', { c: B1, perm: true })).url);
    const keys = Object.fromEntries((await api('GET', '/api/accounts/' + W)).entries.map(e => [e.n, e._k]));
    const cA = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
    const op = (ctx, tok, body) => req(ctx, 'POST', `/api/public/coll/${encodeURIComponent(tok)}/op`, { opId: 'op' + Math.random(), date: DATE, ...body });
    await op(cA, TA, { op: 'mark', key: keys['לקוח דמה 1'] }); await op(cA, TB, { op: 'mark', key: keys['לקוח דמה 3'] });
    const pA = await cA.newPage(); pA.on('pageerror', e => errs.push('A: ' + e.message));
    const openBetween = async () => { await pA.goto(BASE + '/coll.html?k=' + encodeURIComponent(TA)); await pA.waitForSelector('.cp-row'); await pA.evaluate(() => document.getElementById('cb-open').click()); await pA.waitForSelector('#bw-now'); };
    const accA = async () => (await req(cA, 'GET', `/api/public/coll/${encodeURIComponent(TA)}/between`)).j;

    await step('בקשת תיקון מהגובה על גבייה (״הלקוח שילם 300 ולא 400״) — לחיצה כפולה נשלחת פעם אחת; שום סכום לא משתנה', async () => {
      await openBetween();
      const before = (await accA()).now.toHand;
      await pA.locator('.bw-mv[data-kind="got"] [data-bw-fix]').first().click(); await pA.waitForSelector('.bw-fix');
      await pA.fill('.bw-fix textarea', 'הלקוח שילם 300 ולא 400'); await pA.fill('.bw-fix input[name=w]', '300');
      await pA.evaluate(() => { const f = document.querySelector('.bw-fix'); f.requestSubmit(); f.requestSubmit(); });
      await pA.waitForSelector('#bw-corr .bw-cr');
      await shot(pA, 's3-1-collector-correction');
      const A = await accA(); assert.strictEqual(A.corrections.length, 1); assert.strictEqual(A.corrections[0].want, 300); assert.strictEqual(A.corrections[0].refA, 400);
      assert.strictEqual(A.now.toHand, before, 'הסכום לא השתנה');
    });

    await step('הבקשה מופיעה אצל המנהל ב״ממתין לפעולה שלי״ ובחשבון של הגובה', async () => {
      await o.goto(BASE + '/#/daily-coll'); await o.waitForSelector('[data-cr]');
      assert.ok(/הלקוח שילם 300 ולא 400/.test(await o.locator('[data-cr]').innerText()));
    });

    await step('סגירת יום חסומה כל עוד יש בקשת תיקון פתוחה — עם הסבר', async () => {
      const r = await req(octx, 'POST', '/api/between/close', { c: A1, date: DATE }); assert.strictEqual(r.s, 409); assert.ok(/בקשות תיקון/.test(r.j.error), r.j.error);
      await o.waitForSelector(`[data-dc-close="${A1}"][disabled]`);
      await shot(o, 's3-2-manager-daily-blocked');
    });

    await step('המנהל מתקן בדף הגבייה ומסמן ״טופל״ — הגובה רואה ״טופלה״ עם ההערה', async () => {
      // התיקון עצמו נעשה במקום הקיים (כאן: גבייה חלקית של 300 מתוך 400)
      assert.strictEqual((await op(cA, TA, { op: 'partial', key: keys['לקוח דמה 1'], v: 300 })).s, 200);
      await o.goto(BASE + `/#/between/${encodeURIComponent(A1)}?from=${DATE}&to=${DATE}`); await o.waitForSelector('[data-bw-cdone]');
      promptAns = 'תוקן ל-300'; await o.click('[data-bw-cdone]'); await o.waitForSelector('[data-bw-cr] .bw-st.done');
      const A = await accA(); assert.strictEqual(A.corrections[0].status, 'done'); assert.strictEqual(A.corrections[0].decNote, 'תוקן ל-300');
    });

    await step('דחיית בקשה מחייבת הסבר לגובה', async () => {
      const r1 = await req(cA, 'POST', `/api/public/coll/${encodeURIComponent(TA)}/correction`, { ref: { date: DATE }, note: 'חסרה לי הוצאת חניה', opId: 'c2' }); assert.strictEqual(r1.s, 200);
      assert.strictEqual((await req(octx, 'POST', `/api/between/correction/${r1.j.id}/decide`, { done: false })).s, 400);
      await api('POST', `/api/between/correction/${r1.j.id}/decide`, { done: false, note: 'לא היה אישור מראש' });
      const x = (await accA()).corrections.find(c => c.id === r1.j.id); assert.strictEqual(x.status, 'rejected'); assert.strictEqual(x.decNote, 'לא היה אישור מראש');
    });

    await step('דיווח מסירה ממתין חוסם סגירה; אחרי אישור — ״סגור את היום לכל הגובים״ סוגר את כולם', async () => {
      assert.strictEqual((await req(cA, 'POST', `/api/public/coll/${encodeURIComponent(TA)}/handover`, { a: 200, opId: 'h1' })).s, 200);
      assert.strictEqual((await req(octx, 'POST', '/api/between/close', { c: A1, date: DATE })).s, 409);
      const S = await api('GET', '/api/between/summary'); await api('POST', `/api/between/handover/${S.pending.handovers[0].id}/decide`, { approve: true });
      await o.goto(BASE + '/#/daily-coll'); await o.waitForSelector('#dc-close-all');
      await o.click('#dc-close-all'); await o.waitForSelector(`[data-dc-closed="${A1}"]`); await o.waitForSelector(`[data-dc-closed="${B1}"]`);
      await shot(o, 's3-3-manager-daily-closed');
      const A = await accA(); const cl = A.closes.find(x => x.date === DATE); assert.strictEqual(cl.status, 'closed'); assert.strictEqual(cl.snap.after, 100); // 300 נגבה − 200 נמסר
    });

    await step('אחרי הסגירה: הגובה לא יכול לדווח מסירה ליום (גם המנהל לא), והטופס מוחלף בהודעה', async () => {
      const r = await req(cA, 'POST', `/api/public/coll/${encodeURIComponent(TA)}/handover`, { a: 50, opId: 'h2' }); assert.strictEqual(r.s, 409); assert.ok(/סגר/.test(r.j.error));
      assert.strictEqual((await req(octx, 'POST', '/api/between/handover', { c: A1, a: 50, opId: 'h3' })).s, 409);
      await openBetween(); assert.strictEqual(await pA.locator('#bw-form').count(), 0); assert.ok(/המשרד סגר את היום/.test(await pA.locator('.bw').innerText()));
    });

    await step('שינוי בנתונים אחרי הסגירה מסומן ״שונה אחרי הסגירה״ (בלי לחסום את דף הגבייה)', async () => {
      assert.strictEqual((await op(cA, TA, { op: 'mark', key: keys['לקוח דמה 2'] })).s, 200, 'דף הגבייה עובד כרגיל');
      const cl = (await accA()).closes.find(x => x.date === DATE); assert.ok(cl.changes.some(c => c.k === 'got' && c.was === 300 && c.now === 550), JSON.stringify(cl.changes));
      await o.goto(BASE + '/#/daily-coll'); await o.waitForSelector(`[data-dc-closed="${A1}"].w`);
      await o.goto(BASE + `/#/between/${encodeURIComponent(A1)}?from=${DATE}&to=${DATE}`); await o.waitForSelector(`[data-bw-closed="${DATE}"]`);
      await shot(o, 's3-4-manager-changed-after-close');
    });

    await step('פתיחה מחדש: רק בעל התוכנה, עם סיבה; מנהל רגיל מקבל סירוב', async () => {
      await api('POST', '/api/users', { username: 'mgr1', name: 'מנהל דמה', role: 'manager', password: 'Manager-pass-1' });
      const m = await b.newContext(); await req(m, 'POST', '/api/login', { username: 'mgr1', password: 'Manager-pass-1' });
      assert.strictEqual((await req(m, 'POST', '/api/between/reopen', { c: A1, date: DATE, note: 'בדיקה' })).s, 403);
      assert.strictEqual((await req(octx, 'POST', '/api/between/reopen', { c: A1, date: DATE, note: '' })).s, 400);
      promptAns = 'תיקון גבייה מאוחר'; await o.click(`[data-bw-reopen="${DATE}"]`); await o.waitForSelector(`[data-bw-reopened="${DATE}"]`);
      assert.strictEqual((await req(cA, 'POST', `/api/public/coll/${encodeURIComponent(TA)}/handover`, { a: 50, opId: 'h4' })).s, 200, 'אחרי פתיחה אפשר לדווח שוב');
      await m.close();
    });

    await step('הרשאות: גובה לא יכול לסגור יום, לטפל בבקשות או לפתוח יום', async () => {
      const x = await req(cA, 'POST', '/api/between/close', { c: A1, date: DATE }); assert.ok(x.s === 401 || x.s === 403);
      const y = await req(cA, 'POST', '/api/between/correction/whatever/decide', { done: true }); assert.ok(y.s === 401 || y.s === 403);
    });

    await step('אחרי ״בדקתי״ על גבייה: הגובה לא יכול לבטל או להקטין (קישור + תוכנה); הגדלה מותרת; שורה שלא נבדקה — כרגיל', async () => {
      const k2 = keys['לקוח דמה 2'];
      const ev = (await api('GET', '/api/cev?work=' + W)).items.find(x => x.key === k2 && x.kind === 'mark' && !x.seen);
      assert.ok(ev, 'יש סימון לא נבדק'); await api('POST', `/api/cev/${ev.id}/seen`, {});
      for (const [o2, v] of [['unmark'], ['partial', 100]]) { const r = await op(cA, TA, { op: o2, key: k2, v }); assert.strictEqual(r.s, 409, o2); assert.ok(/המשרד כבר בדק/.test(r.j.error)); }
      const E = (await req(cA, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).j.entries;
      assert.strictEqual(E.find(e => e._k === k2).chk, 1); assert.ok(!E.find(e => e._k === keys['לקוח דמה 1']).chk, 'שורה 1 לא נבדקה');
      await pA.goto(BASE + '/coll.html?k=' + encodeURIComponent(TA)); await pA.waitForSelector(`.cp-row[data-k="${k2}"] .cp-chk`);
      await pA.evaluate((k) => document.querySelector(`.cp-row[data-k="${k}"] .cp-ck`).click(), k2); await sleep(400);
      assert.strictEqual(await pA.getAttribute(`.cp-row[data-k="${k2}"] .cp-ck`, 'aria-checked'), 'true', 'הסימון לא בוטל');
      await pA.locator(`.cp-row[data-k="${k2}"]`).scrollIntoViewIfNeeded(); await shot(pA, 's3-7-collector-locked');
      await api('POST', '/api/users', { username: 'coll-a', name: A1, role: 'collector', collector_name: A1, password: 'Collector-pass-1' });
      const cu = await b.newContext(); await req(cu, 'POST', '/api/login', { username: 'coll-a', password: 'Collector-pass-1' });
      assert.strictEqual((await req(cu, 'POST', `/api/accounts/${W}/mark`, { key: k2, s: '', opId: 'u1' })).s, 409, 'גובה מחובר לתוכנה'); await cu.close();
      assert.strictEqual((await req(octx, 'POST', `/api/accounts/${W}/mark`, { key: k2, s: 'נאסף', ga: 240, opId: 'm1' })).s, 200, 'המנהל כן יכול לתקן');
      const ev2 = (await api('GET', '/api/cev?work=' + W)).items.find(x => x.key === k2 && !x.seen); if (ev2) await api('POST', `/api/cev/${ev2.id}/seen`, {});
      const up = await op(cA, TA, { op: 'over', key: k2, v: 300 }); assert.strictEqual(up.s, 200, 'הגדלה (הלקוח השלים / שילם יותר) מותרת');
      assert.ok((await api('GET', '/api/cev?work=' + W)).items.some(x => x.key === k2 && x.kind === 'over' && !x.seen), 'ההגדלה ממתינה ל״בדקתי״ חדש');
    });

    let SECRET = '', REC = [];
    await step('אבטחת כניסה: בעל התוכנה מפעיל קוד אימות — סריקת QR, אישור עם קוד, 8 קודי גיבוי', async () => {
      await o.goto(BASE + '/#/security'); await o.click('#sc-start'); await o.waitForSelector('#sc-qr svg');
      SECRET = (await o.locator('#sc-key').innerText()).trim();
      await shot(o, 's3-5-security-setup');
      await o.fill('#sc-c1', '000000'); await o.click('#sc-en'); await sleep(300); assert.strictEqual(await o.locator('#sc-recbox').count(), 0, 'קוד שגוי לא מפעיל');
      await o.fill('#sc-c1', totp(SECRET)); await o.click('#sc-en'); await o.waitForSelector('#sc-recbox');
      REC = await o.locator('.sc-rec code').allInnerTexts(); assert.strictEqual(REC.length, 8);
      await o.click('#sc-done'); await o.waitForSelector('.pill.ok');
    });

    await step('כניסה עם קוד: בלי קוד → מבקש קוד; קוד שגוי → שגיאה; קוד נכון → נכנס', async () => {
      const x = await b.newContext({ viewport: { width: 420, height: 800 }, locale: 'he-IL' }); const p = await x.newPage(); p.on('pageerror', e => errs.push('login: ' + e.message));
      await p.goto(BASE + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button');
      await p.waitForSelector('#l2:not([hidden])'); assert.strictEqual((await req(x, 'GET', '/api/me')).s, 401);
      await shot(p, 's3-6-login-code');
      await p.fill('input[name=c]', '111111'); await p.click('form button'); await p.waitForSelector('#lerr .note.err');
      await p.fill('input[name=c]', totp(SECRET, 1)); await p.click('form button'); await p.waitForSelector('.kpis');
      await x.close();
    });

    await step('אותו קוד לא עובד פעמיים; קוד גיבוי עובד פעם אחת בלבד', async () => {
      const x = await b.newContext();
      assert.strictEqual((await req(x, 'POST', '/api/login', { username: 'owner', password: 'Owner-pass-1', code: totp(SECRET, 1) })).s, 401, 'קוד שכבר שימש');
      assert.strictEqual((await req(x, 'POST', '/api/login', { username: 'owner', password: 'Owner-pass-1', code: REC[0].toLowerCase() })).s, 200, 'קוד גיבוי');
      const y = await b.newContext(); assert.strictEqual((await req(y, 'POST', '/api/login', { username: 'owner', password: 'Owner-pass-1', code: REC[0] })).s, 401, 'קוד גיבוי פעם שנייה');
      assert.strictEqual((await req(x, 'GET', '/api/totp')).j.recoveryLeft, 7);
      await x.close(); await y.close();
    });

    await step('מנהל בלי קוד אימות וגובים — הכניסה שלהם לא השתנתה', async () => {
      const m = await b.newContext(); assert.strictEqual((await req(m, 'POST', '/api/login', { username: 'mgr1', password: 'Manager-pass-1' })).s, 200);
      assert.strictEqual((await req(cA, 'GET', '/api/public/coll/' + encodeURIComponent(TA))).s, 200); await m.close();
    });

    await step('בעל התוכנה רואה מי הפעיל קוד; ביטול עצמי מחייב קוד נוכחי', async () => {
      const S = await api('GET', '/api/totp'); assert.ok(S.users.find(u => u.username === 'owner').enabled); assert.ok(!S.users.find(u => u.username === 'mgr1').enabled);
      assert.strictEqual((await req(octx, 'POST', '/api/totp/disable', { code: '' })).s, 400);
      await api('POST', '/api/totp/disable', { code: REC[1] });
      assert.strictEqual((await req(await b.newContext(), 'POST', '/api/login', { username: 'owner', password: 'Owner-pass-1' })).s, 200, 'אחרי ביטול — סיסמה בלבד');
    });

    await step('אין שגיאות בדפים', async () => { assert.deepStrictEqual(errs, []); });
  } catch (e) { console.log('שגיאה:', e.message); results.push({ ok: 0 }); }
  await b.close(); srv.kill();
  const ok = results.filter(r => r.ok).length; console.log(`${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})();

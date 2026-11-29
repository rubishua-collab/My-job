// בדיקת פריסה: כרטיסי הגבייה באיסוף יום (מסך המנהל, אייפון). הבאג: כשהיה לשורה ״ממתין לבדיקה״ (פס שנוסף לכרטיס בלי להתפרס
// על כל הרוחב), עמודת תיבת הסימון התרחבה לכל הכרטיס — השעה והשם נדחסו לעמודה ברוחב תו אחד והסכום חפף לשם.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8589, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-card-'));
const OUT = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-card-shots-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const octx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  const o = await octx.newPage(); o.on('pageerror', e => errs.push(e.message));
  await o.goto(URL + '/#/login'); await o.fill('input[name=u]', 'owner'); await o.fill('input[name=p]', 'Owner-pass-1'); await o.click('form button'); await o.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await octx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: [
    { _k: 'M', n: 'מרק פוקרישבסקי', a: 1000, c: 'שליח בן', t: '00:00', p: '0528380144', s: 'נאסף', by: '@' },
    { _k: 'I', n: 'איציק לחמני', a: 1650, c: 'שליח בן', t: '19:00', p: '0509944666' },
    { _k: 'D1', n: 'דוד לביא', a: 1300, c: 'שליח בן', t: '16:00', p: '0546762048', dg: 'g1', pp: '1/2' },
    { _k: 'D2', n: 'דוד לביא', a: 1300, c: 'רובי', t: '16:00', p: '0546762048', dg: 'g1', pp: '2/2' },
    { _k: 'L', n: 'שם לקוח ארוך מאוד עם הרבה מילים שצריך לרדת שורה', a: 12500, c: 'שליח בן', t: '08:15', p: '0501234567' }] };
    ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  // ״ממתין לבדיקה״ אצל איציק ודוד — כמו בצילום (דיווח מדף הגבייה של הגובה)
  const { url: LINK } = await api('POST', '/api/clinks', { workId: W, c: 'שליח בן' }); const tok = LINK.split('#')[1];
  const op = (body) => api('POST', '/api/public/coll/' + tok + '/op', { opId: 'x' + Math.random(), ...body });
  await op({ key: 'I', op: 'mark' }); await op({ key: 'I', op: 'unmark' }); await op({ key: 'D1', op: 'mark' }); await op({ key: 'D1', op: 'unmark' }); await op({ key: 'L', op: 'mark' }); await op({ key: 'L', op: 'unmark' });

  const card = (k) => o.locator(`.li[data-key="${k}"]`);
  // מדידות: הכותרת (שעה + שם) רחבה, בשורה אחת כשיש מקום; הסכום לא חופף; אין גלילה לצדדים; הטלפון קריא ולחיץ
  const geo = (k) => o.evaluate((k) => {
    const li = document.querySelector(`.li[data-key="${k}"]`), r = li.getBoundingClientRect();
    const t = li.querySelector(':scope > .t').getBoundingClientRect(), a = li.querySelector(':scope > .a').getBoundingClientRect(), ck = li.querySelector(':scope > .ck').getBoundingClientRect();
    const tel = li.querySelector('a[href^="tel:"]'), tr = tel && tel.getBoundingClientRect();
    const ov = (x, y) => !(x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top);
    const btns = [...li.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect());
    return { w: r.width, tW: t.width, tH: t.height, line: parseFloat(getComputedStyle(li.querySelector('.t')).lineHeight) || 22, overlap: ov(t, a), ckRight: ck.right > t.right && ck.right > a.right, aLeft: a.left < t.left,
      tel: tr ? { w: tr.width, h: tr.height, text: tel.textContent } : null, scroll: document.documentElement.scrollWidth - innerWidth, btnOut: btns.filter(x => x.left < -1 || x.right > innerWidth + 1).length };
  }, k);
  const check = async (k, title, amount) => {
    const g = await geo(k);
    assert.ok(g.tW > g.w * 0.45, `${k}: עמודת השם רחבה (${Math.round(g.tW)} מתוך ${Math.round(g.w)})`);
    assert.ok(!g.overlap, `${k}: הסכום לא חופף לשם`); assert.ok(g.ckRight, `${k}: תיבת הסימון מימין`); assert.ok(g.aLeft, `${k}: הסכום משמאל`);
    assert.ok(g.scroll <= 0, 'אין גלילה לצדדים'); assert.strictEqual(g.btnOut, 0, 'כל הכפתורים בתוך המסך');
    const t = (await card(k).locator(':scope > .t').innerText()).replace(/\s+/g, ' ');
    assert.ok(t.includes(title), `${k}: ״${title}״ במלואו — היה: ${t}`);
    assert.ok((await card(k).locator(':scope > .a').innerText()).replace(/\s+/g, ' ').includes(amount), `${k}: ״${amount}״`);
    assert.ok(g.tel && g.tel.h >= 18 && g.tel.w > 60 && /^\d{3}-\d{7}$/.test(g.tel.text.trim()), `${k}: הטלפון קריא ולחיץ ${JSON.stringify(g.tel)}`);
    return g;
  };
  const openW = async () => { await o.goto(URL + '/#/acc/' + W); await o.waitForSelector('.li[data-key="I"] .cev-rp', { timeout: 15000 }); await o.waitForTimeout(400); };

  await step('לפני סימון גבייה: ״19:00 · איציק לחמני״ ו״1,650 ₪״ במלואם, הכותרת בשורה אחת, ״ממתין לבדיקה״ מתחת לכותרת', async () => {
    await openW();
    const g = await check('I', '19:00 · איציק לחמני', '1,650 ₪');
    assert.ok(g.tH < g.line * 2.2, 'הכותרת לא נשברת לאותיות (גובה ' + Math.round(g.tH) + ')');
    const rp = await card('I').locator('.cev-rp').boundingBox(), t = await card('I').locator(':scope > .t').boundingBox();
    assert.ok(rp.y >= t.y + t.height - 1, 'פס הבדיקה מתחת לכותרת'); const st = await card('I').locator('.st').boundingBox(); assert.ok(rp.y < st.y, 'לפני שורות הכפתורים'); assert.ok(rp.width > (await card('I').boundingBox()).width * 0.8, 'פס הבדיקה ברוחב הכרטיס');
    await card('I').screenshot({ path: path.join(OUT, 'before-I.png') }); await card('D1').screenshot({ path: path.join(OUT, 'before-D.png') });
  });
  await step('דוד לביא (פיצול ״חלק 1/2״ + ״ממתין לבדיקה״): ״16:00 · דוד לביא״ ו״1,300 ₪״ במלואם', async () => {
    await check('D1', '16:00 · דוד לביא', '1,300 ₪');
  });
  await step('מרק (הכרטיס התקין) נשאר אותו דבר; שם ארוך יורד שורה בין מילים בלבד', async () => {
    await check('M', '00:00 · מרק פוקרישבסקי', '1,000 ₪');
    const words = await card('L').locator(':scope > .t').evaluate(el => { const rg = document.createRange(), out = []; const tn = [...el.querySelectorAll('*')].concat([el]).flatMap(n => [...n.childNodes].filter(c => c.nodeType === 3)); tn.forEach(n => { const s = n.textContent; let i = 0; for (const w of s.split(' ')) { if (w.length > 1) { rg.setStart(n, i); rg.setEnd(n, i + w.length); const rs = rg.getClientRects(); out.push(rs.length); } i += w.length + 1; } }); return out; });
    assert.ok(words.every(n => n === 1), 'אף מילה לא נשברת באמצע: ' + JSON.stringify(words));
  });
  await step('אחרי סימון גבייה (נאסף / נגבה חלקית / נגבה יותר): הכותרת והסכום במלואם; פירוט הסכומים מתחת לכותרת', async () => {
    await op({ key: 'I', op: 'partial', v: 1200 }); await op({ key: 'D1', op: 'over', v: 1500 });
    await o.waitForFunction(() => /נותר לגבייה/.test(document.querySelector('.li[data-key="I"]')?.textContent || '') && /שולם מעבר למתוכנן/.test(document.querySelector('.li[data-key="D1"]')?.textContent || ''), null, { timeout: 10000 });
    await o.waitForTimeout(500);
    for (const [k, t, a] of [['I', '19:00 · איציק לחמני', '1,650 ₪'], ['D1', '16:00 · דוד לביא', '1,300 ₪']]) {
      await check(k, t, a);
      const gl = await card(k).locator('.galine').boundingBox(), tb = await card(k).locator(':scope > .t').boundingBox();
      assert.ok(gl.y >= tb.y + tb.height - 1 && gl.width > (await card(k).boundingBox()).width * 0.8, k + ': פירוט הסכומים מתחת לכותרת, לרוחב הכרטיס');
    }
    await o.locator('.li[data-key="I"] [data-mark$="|נאסף"]').first().click().catch(() => {});
    await o.waitForTimeout(800); await check('I', '19:00 · איציק לחמני', '1,650 ₪');
    await card('I').screenshot({ path: path.join(OUT, 'after-I.png') }); await card('D1').screenshot({ path: path.join(OUT, 'after-D.png') });
  });
  await step('הטלפון לחיץ (tel:) וכל כפתורי הפעולה בשורה משלהם, בלי גלילה לצדדים', async () => {
    assert.strictEqual(await card('I').locator('a[href="tel:0509944666"]').count(), 1);
    const del = await card('I').locator('.delent').boundingBox(), st = await card('I').locator('.st').boundingBox();
    assert.ok(del.width > 300 && st.width > 300, 'שורות כפתורים ברוחב הכרטיס');
    assert.ok(await o.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו · צילומים: ${OUT}`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

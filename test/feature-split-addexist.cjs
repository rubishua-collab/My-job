// מסך ״פיצול״: ״＋ הוספת לקוח לפיצול היומי״ — לקוח קיים (כרטיס לקוח) → שורה חדשה ברשימה הממוספרת של הגובה. נתונים בדויים בלבד.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8659, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-sxa-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 1200)); } };
const numOf = (t) => +String(t).replace(/[^\d.-]/g, '');
const DX = '2026-11-24', DY = '2026-11-25';

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem', viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json', Origin: URL } }); const j = await r.json().catch(() => null); if (!r.ok()) throw new Error(u + ' ' + r.status() + ': ' + JSON.stringify(j)); return j; };
  const mkSplit = async (date, records) => { const { id } = await api('POST', '/api/accounts', { kind: 'split', date, opId: 'mk' + date }); const a = await api('GET', '/api/accounts/' + id), d = { ...a };
    ['_version', '_updatedAt', '_updatedBy', '_times', 'id', 'prev'].forEach(k => delete d[k]); d.records = records; await api('PUT', '/api/accounts/' + id, { data: d, baseVersion: a._version, opId: 'pu' + date }); return id; };
  const collTotal = async (c) => { const t = await p.locator(`.card:has(h2:text-is("${c}"))`).first().innerText().catch(() => ''); return t; };
  const sumOf = (a, c) => (a.records || []).filter(r => r.c === c).reduce((s, r) => s + r.a, 0);
  let SID, OTHER, CID;

  await step('הכנה: כרטיס לקוח קיים במאגר; פיצול לתאריך עם רובי וטל; פיצול ביום אחר', async () => {
    CID = 'Ctest' + Date.now().toString(36);
    await api('POST', '/api/docs/clients', { id: CID, data: { name: 'מירב קיימת', phone: '050-777-8899', coll: 'טל', hard: '', note: 'לקוחה ותיקה' }, opId: 'cl1' });
    SID = await mkSplit(DX, [{ n: 'אבי רובי', a: 1000, c: 'רובי' }, { n: 'בני רובי', a: 300, c: 'רובי' }, { n: 'גדי טל', a: 700, c: 'טל' }]);
    OTHER = await mkSplit(DY, [{ n: 'דני אחר', a: 400, c: 'רובי' }]);
  });

  await step('הכפתור ״＋ הוספת לקוח לפיצול היומי״ ליד ״הקמת לקוח חדש״; בלשונית רובי — רובי נבחר מראש', async () => {
    await p.goto(URL + '/#/acc/' + SID); await p.waitForSelector('[data-xact]');
    const labels = await p.$$eval('[data-xact]', x => x.map(b => b.textContent.trim())); const i = labels.indexOf('הקמת לקוח חדש');
    assert.ok(i >= 0); assert.strictEqual(labels[i + 1], '＋ הוספת לקוח לפיצול היומי');
    await p.click('[data-c="רובי"]');
    await p.click('[data-xact]:has-text("הוספת לקוח לפיצול היומי")'); await p.waitForSelector('#sxq');
    await p.fill('#sxq', 'מירב'); await p.waitForSelector('.sx-hit'); assert.match(await p.innerText('.sx-hit'), /מירב קיימת[\s\S]*כרטיס לקוח[\s\S]*050-7778899/);
    assert.doesNotMatch(await p.innerText('.sx-hit'), /כבר בפיצול/);
    await p.click('[data-sx="0"]'); await p.waitForSelector('#sxf-a');
    assert.strictEqual(await p.inputValue('#sxf-c'), 'רובי', 'הגובה של הלשונית נבחר מראש');
  });

  await step('500 ₪ לרובי + שעה והערה; לחיצה כפולה על ״הוסף לפיצול״ → שורה אחת; מופיעה מיד ברשימה של רובי והסכום גדל ב־500 בדיוק', async () => {
    const before = await api('GET', '/api/accounts/' + SID); const r0 = sumOf(before, 'רובי'), all0 = before.records.reduce((s, r) => s + r.a, 0);
    await p.fill('#sxf-a', '500'); await p.fill('#sxf-t', '1030'); await p.fill('#sxf-note', 'נוסף ידנית');
    await p.dblclick('#sxf-ok'); await p.waitForSelector('#sxf-ok', { state: 'detached' }); await p.waitForFunction(() => /מירב קיימת/.test(document.querySelector('main, #view, body').innerText));
    await p.click('#sxf-ok').catch(() => {});
    const after = await api('GET', '/api/accounts/' + SID); const rows = after.records.filter(r => r.n === 'מירב קיימת');
    assert.strictEqual(rows.length, 1, 'הוספה אחת בלבד'); assert.strictEqual(sumOf(after, 'רובי'), r0 + 500); assert.strictEqual(after.records.reduce((s, r) => s + r.a, 0), all0 + 500);
    assert.deepStrictEqual({ a: rows[0].a, c: rows[0].c, t: rows[0].t, note: rows[0].note, cid: rows[0].cid, ph: rows[0].ph }, { a: 500, c: 'רובי', t: '10:30', note: 'נוסף ידנית', cid: CID, ph: '050-7778899' });
    assert.ok(rows[0]._k, 'שורת פיצול רגילה עם מזהה שורה');
    const T = await p.innerText('body'); assert.match(T, /מירב קיימת/); assert.match(T, /1,800/);
  });

  await step('אחרי רענון: השורה ברשימה הממוספרת של רובי; רק בתאריך שנבחר; כרטיס הלקוח לא שוכפל', async () => {
    await p.reload(); await p.waitForSelector('[data-xact]'); await p.click('[data-c="רובי"]');
    const T = await p.innerText('body'); assert.match(T, /מירב קיימת/); assert.match(T, /1,800/);
    assert.strictEqual((await api('GET', '/api/accounts/' + OTHER)).records.some(r => /מירב/.test(r.n)), false);
    const cl = await api('GET', '/api/docs/clients'); assert.strictEqual(cl.filter(c => /מירב/.test((c.data || c).name)).length, 1);
    await p.screenshot({ path: path.join(DATA, 'split-added.png'), fullPage: false });
  });

  await step('״כל הגובים״: הגובה נבחר מהרשימה (חובה); לקוח שכבר בפיצול מסומן; השורה ניתנת לעריכה ולהעברה לאיסוף', async () => {
    await p.click('[data-c=""]'); await p.click('[data-xact]:has-text("הוספת לקוח לפיצול היומי")'); await p.fill('#sxq', '0507778899');
    await p.waitForSelector('.sx-hit'); assert.match(await p.innerText('.sx-hit'), /כבר בפיצול היום/); await p.click('[data-sx="0"]');
    assert.strictEqual(await p.inputValue('#sxf-c'), ''); await p.fill('#sxf-a', '200'); await p.click('#sxf-ok'); assert.match(await p.innerText('#sxf-err'), /בחר גובה/);
    await p.click('#sheet [data-close] >> nth=0');
    // עריכה: אותה שורה בעורך הפיצול
    await p.goto(URL + '/#/acc/' + SID + '?edit=1'); await p.waitForSelector('[data-l="records"][data-k="n"]');
    assert.ok(await p.$$eval('[data-l="records"][data-k="n"]', x => x.some(i => i.value === 'מירב קיימת')));
    // העברה לאיסוף יומי (המנגנון הקיים)
    const a = await api('GET', '/api/accounts/' + SID), r = a.records.find(x => x.n === 'מירב קיימת');
    const out = await api('POST', '/api/split-tools/xfer', { splitId: SID, baseVersion: a._version, date: DX, workId: null, names: ['רובי'], opId: 'xf', entries: [{ sid: r._k, id: r._k, man: false, n: r.n, a: r.a, t: r.t, s: '', p: r.ph, c: r.c, h: '' }] });
    const w = await api('GET', '/api/accounts/' + out.workId); assert.ok(w.entries.some(e => e.n === 'מירב קיימת' && e.a === 500 && e.c === 'רובי'));
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו · צילומים: ${DATA}`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

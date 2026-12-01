// בדיקת קבלה: אין קפיצת גלילה ברשימת הגביות (איסוף יום, אייפון) אחרי ״נאסף״, עריכת סכום, ביטול מחיקה ואישור מחיקה —
// ב״כל הגובים״ ובסינון לפי גובה. העיגון האוטומטי של Chromium מכובה כדי להתנהג כמו Safari באייפון (שאין בו עיגון כזה).
// המיקום נמדד בכל פריים מצויר — לא רק בסוף — כדי לוודא שאין קפיצה אפילו לרגע.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'), PORT = +process.env.PORT_T || 8601, URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yoman-anchor-'));
const results = []; const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.message).slice(0, 900)); } };
(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), OWNER_USERNAME: 'owner', OWNER_PASSWORD: 'Owner-pass-1', COOKIE_SECURE: '0', IMPORT_ON_START: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d); process.on('exit', () => { try { srv.kill(); } catch { /* */ } });
  for (let i = 0; i < 60 && !log.includes('פועל'); i++) await new Promise(r => setTimeout(r, 200));
  const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ ...devices['iPhone 13'], locale: 'he-IL' });
  await ctx.addInitScript(() => { const add = () => { const st = document.createElement('style'); st.textContent = 'html,body,*{overflow-anchor:none!important}'; (document.head || document.documentElement).appendChild(st); }; if (document.documentElement) add(); else document.addEventListener('DOMContentLoaded', add); }); // כמו Safari
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '/#/login'); await p.fill('input[name=u]', 'owner'); await p.fill('input[name=p]', 'Owner-pass-1'); await p.click('form button'); await p.waitForSelector('.kpis');
  const api = async (m, u, body) => { const r = await ctx.request.fetch(URL + u, { method: m, data: body, headers: { 'Content-Type': 'application/json' } }); const j = await r.json(); if (!r.ok()) throw new Error(u + ': ' + JSON.stringify(j)); return j; };
  const DATE = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
  const { id: W } = await api('POST', '/api/accounts', { kind: 'work', date: DATE, opId: 'w' });
  const C = ['בן', 'רובי', 'סנטה'], es = [];
  for (let i = 0; i < 45; i++) es.push({ _k: 'k' + i, n: 'לקוח ' + (i + 1), a: 500 + i * 10, c: C[i % 3], t: String(8 + Math.floor(i / 4)).padStart(2, '0') + ':' + (i % 4 ? '30' : '00'), p: '050' + String(1000000 + i) });
  { const a = await api('GET', '/api/accounts/' + W); const d = { ...a, entries: es }; ['prev', '_version', '_updatedAt', '_updatedBy', '_times', '_day', '_foreign', '_lreq', 'id'].forEach(k => delete d[k]); await api('PUT', '/api/accounts/' + W, { data: d, baseVersion: a._version, opId: 'f' }); }
  // ״עדכוני גובים״ לא ריק (לוח שנטען מעל הרשימה בכל ציור) — כמו בשימוש אמיתי
  const { url } = await api('POST', '/api/clinks', { workId: W, c: 'בן' }); const tok = url.split('#')[1];
  for (const k of ['k0', 'k3', 'k6']) await api('POST', '/api/public/coll/' + tok + '/op', { key: k, op: 'partial', v: 200, opId: 'x' + k });

  const keysInView = () => p.evaluate(() => [...document.querySelectorAll('.li[data-key]')].filter(r => r.offsetParent && r.getClientRects().length).map(r => r.dataset.key));
  const topOf = (k) => p.evaluate((k) => { const r = [...document.querySelectorAll(`.li[data-key="${k}"]`)].find(x => x.offsetParent); return r ? r.getBoundingClientRect().top : null; }, k);
  // מעמידים שורה באמצע המסך
  const place = async (k) => { await p.evaluate((k) => { const r = document.querySelector(`.li[data-key="${k}"]`); window.scrollBy(0, r.getBoundingClientRect().top - 330); }, k); await p.waitForTimeout(400); return topOf(k); };
  // מדידה בכל פריים: הגובה של השורה (או של הבאה / הקודמת אם נמחקה), לאורך כל הפעולה
  const watch = (keys) => p.evaluate((keys) => { window.__on = false; window.__gen = (window.__gen || 0) + 1; const g = window.__gen; window.__mon = []; window.__on = true; const mc = new MessageChannel(); const f0 = () => { if (window.__gen !== g) return; mc.port2.postMessage(0); if (window.__on) requestAnimationFrame(f0); }; mc.port1.onmessage = () => f(); const f = () => { let y = null; for (const [k, edge] of keys) { const r = [...document.querySelectorAll(`.li[data-key="${k}"]`)].find(x => x.offsetParent); if (r) { const rc = r.getBoundingClientRect(); y = edge === 'bottom' ? rc.bottom : rc.top; break; } } window.__mon.push(y); }; requestAnimationFrame(f0); }, keys);
  // מעמידים את השורה כך שהכפתור גלוי באמצע המסך, ואז הקשה בנקודה שלו — כמו אצבע
  const placeFor = async (k, sel) => { await p.evaluate(([k, sel]) => { const b = [...document.querySelectorAll(`.li[data-key="${k}"] ${sel}`)].find(x => x.offsetParent); window.dispatchEvent(new WheelEvent('wheel')); window.scrollBy(0, b.getBoundingClientRect().top - 250); }, [k, sel]); await p.waitForTimeout(350); return topOf(k); };
  const tap = async (css) => { const bx = await p.locator(css).locator('visible=true').first().boundingBox(); const x = bx.x + bx.width / 2, y = bx.y + bx.height / 2;
    if (process.env.DBG) console.log('TAP', css, Math.round(x), Math.round(y), await p.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.outerHTML.slice(0, 160) : null; }, [x, y]), await p.evaluate(() => [innerWidth, innerHeight, scrollY]));
    await p.mouse.click(x, y); };
  const stop = async () => { await p.waitForTimeout(2500); return p.evaluate(() => { window.__on = false; return window.__mon.filter(v => v != null); }); };
  const steady = (ys, y0, what) => { const dev = Math.max(...ys.map(y => Math.abs(y - y0))); assert.ok(ys.length > 20, 'נמדדו פריימים'); assert.ok(dev <= 2, `${what}: זז ${Math.round(dev)}px (${ys.slice(0, 6).map(Math.round)}…${ys.slice(-3).map(Math.round)})`); };

  const run = async (label) => {
    let ks = await keysInView(); const mid = ks[Math.floor(ks.length / 2)];
    await step(`${label}: ״נאסף״ בשורה באמצע המסך — הכרטיס מתעדכן ונשאר באותו גובה בכל פריים`, async () => {
      const sel = '.st button[data-s="נאסף"]'; const y0 = await placeFor(mid, sel); await watch([[mid]]);
      await tap(`.li[data-key="${mid}"] ${sel}`);
      await p.waitForFunction((k) => document.querySelector(`.li[data-key="${k}"]`)?.classList.contains('got'), mid, { timeout: 10000 });
      steady(await stop(), y0, 'נאסף');
    });
    ks = await keysInView(); const e2 = ks[Math.floor(ks.length / 2) + 1];
    await step(`${label}: עריכת סכום בשורה — הכרטיס נשאר במקום`, async () => {
      const y0 = await placeFor(e2, '[data-ef="a"]'); await watch([[e2]]);
      await tap(`.li[data-key="${e2}"] [data-ef="a"]`); await p.waitForSelector(`[data-ied="${e2}"] [data-ei="a"]`); await p.waitForTimeout(300);
      const y1 = await topOf(e2); // השדה נפתח (ואם היה מוסתר מתחת לפס התחתון — הוזז כדי שייראה)
      await p.locator(`[data-ied="${e2}"] [data-ei="a"]`).fill('777'); await tap(`[data-ied="${e2}"] [data-esave]`);
      await p.waitForFunction((k) => !document.querySelector(`[data-ied="${k}"]`) && /777/.test(document.querySelector(`.li[data-key="${k}"]`)?.textContent || ''), e2, { timeout: 10000 });
      const ys = await stop(); const yEnd = ys[ys.length - 1]; assert.ok(Math.abs(yEnd - y1) <= 2, `אחרי השמירה — באותו גובה (${Math.round(y1)} → ${Math.round(yEnd)})`);
    });
    ks = await keysInView(); const d = ks[Math.floor(ks.length / 2) - 1], dn = ks[ks.indexOf(d) + 1];
    await step(`${label}: ביטול מחיקה — חוזרים בדיוק לכרטיס שממנו נפתח החלון`, async () => {
      const y0 = await placeFor(d, '[data-delent]'); await watch([[d]]); await tap(`.li[data-key="${d}"] [data-delent]`); await p.waitForSelector('#delno');
      await tap('#delno'); steady(await stop(), y0, 'פתיחת החלון וביטול');
    });
    await step(`${label}: אישור מחיקה — הלקוח הבא תופס את מקומו, בלי קפיצה; הסיכומים מתעדכנים`, async () => {
      const kp0 = await p.locator('.kpis .kpi .v').first().innerText();
      const y0 = await placeFor(d, '[data-delent]'); await watch([[d], [dn]]); await tap(`.li[data-key="${d}"] [data-delent]`); await p.waitForSelector('#delok');
      await tap('#delok');
      await p.waitForFunction((k) => !document.querySelector(`.li[data-key="${k}"]`), d, { timeout: 10000 });
      const ys = (await stop());
      const yN = await topOf(dn); assert.ok(Math.abs(yN - y0) <= 2, `הבא (${dn}) במקום של הנמחק: ${Math.round(yN)} מול ${Math.round(y0)}`);
      steady(ys, y0, 'מחיקה');
      assert.notStrictEqual(await p.locator('.kpis .kpi .v').first().innerText(), kp0, 'הצפוי עודכן');
    });
  };

  await p.goto(URL + '/#/acc/' + W); await p.waitForSelector('#cev-card .cev-i'); await p.waitForTimeout(800);
  await run('כל הגובים');

  await step('השורה האחרונה ברשימה נמחקת — הלקוח הקודם נשאר גלוי', async () => {
    const ks = await keysInView(); const last = ks[ks.length - 1], prev = ks[ks.length - 2];
    await p.evaluate(() => { const m = document.querySelector('#wamin'); if (m && m.getAttribute('aria-expanded') === 'true') m.click(); }); // ״וואטסאפ פרטי״ ממוזער, כמו אצלך
    await placeFor(last, '[data-delent]');
    await tap(`.li[data-key="${last}"] [data-delent]`); await p.waitForSelector('#delok'); await tap('#delok');
    await p.waitForFunction((k) => !document.querySelector(`.li[data-key="${k}"]`), last, { timeout: 10000 }); await p.waitForTimeout(1500);
    const r = await p.evaluate((k) => { const rc = document.querySelector(`.li[data-key="${k}"]`).getBoundingClientRect(); return [rc.top, rc.bottom, innerHeight]; }, prev);
    assert.ok(r[1] > 0 && r[0] < r[2], 'הקודם גלוי');
  });

  await p.click('.chip[data-c="רובי"]'); await p.waitForTimeout(800);
  await run('סינון לפי גובה (רובי)');

  await step('גלילה של המשתמש בזמן השמירה — המיקום החדש שבחר נשמר', async () => {
    await p.route('**/api/accounts/*/mark', async (r) => { await new Promise(f => setTimeout(f, 1500)); await r.continue(); });
    const ks = await keysInView(); const k = ks[2]; await placeFor(k, '.st button[data-s="לעבור"]');
    await tap(`.li[data-key="${k}"] .st button[data-s="לעבור"]`);
    await p.mouse.wheel(0, 260); await p.waitForTimeout(700); // הגלילה שלי בזמן שהשמירה עוד רצה
    const seen = await p.evaluate((k) => { const sb = document.querySelector('.search').getBoundingClientRect().bottom; const r = [...document.querySelectorAll('.li[data-key]')].find(r => r.dataset.key !== k && r.getBoundingClientRect().top > sb); return [r.dataset.key, r.getBoundingClientRect().top]; }, k);
    await p.waitForFunction((k) => /לעבור/.test(document.querySelector(`.li[data-key="${k}"] .pill`)?.textContent || ''), k, { timeout: 10000 }); await p.waitForTimeout(1500);
    const t2 = await topOf(seen[0]); assert.ok(Math.abs(t2 - seen[1]) <= 2, `מה שראיתי אחרי הגלילה נשאר במקום (${Math.round(seen[1])} → ${Math.round(t2)})`);
    await p.unroute('**/api/accounts/*/mark');
  });

  assert.deepStrictEqual(errs, []);
  await b.close(); srv.kill();
  const ok = results.filter(x => x.ok).length; console.log(`\n${ok}/${results.length} עברו`); process.exit(ok === results.length ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });

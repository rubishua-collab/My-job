// בדיקות: שחזור תוכנית והיסטוריה לחשבון, פתיחה מחדש/רענון/טעינה איטית/כשל זמני, ומאמן AI באמצע אימון.
// ״החשבון״ מדומה כאן במקום יכולות Claude (db/user/sample): הנתונים שלו נשמרים בנפרד מ-IndexedDB,
// כך שאפשר למחוק את האחסון במכשיר (כמו שקורה באייפון) ולבדוק שהכול חוזר מהחשבון.
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const { H, btn, onboard, logSet } = require('./helpers.cjs');
const ROOT = path.resolve(__dirname, '..'); const PORT = +process.env.PORT_T || 8473; const URL = 'http://localhost:' + PORT; H.URL = URL;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-acc-'));
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'apex-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 1200)); } };
const SUN = '2026-11-29', NEXT_SUN = '2026-12-06';

// ״חשבון Claude״ מדומה: db + user + sample, עם השהיה, כשל ראשון ותשובות מוזרמות
function fakeClaude(cfg) {
  const KEY = '__fakeCloud';
  const load = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const store = (m) => localStorage.setItem(KEY, JSON.stringify(m));
  window.__fake = Object.assign({ getCalls: 0, samples: [] }, cfg);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const col = (path) => ({
    path,
    async get() {
      window.__fake.getCalls++;
      await sleep(window.__fake.delayMs || 0);
      if (window.__fake.failGets > 0) { window.__fake.failGets--; throw { code: 'unavailable', message: 'unavailable' }; }
      const m = load(); const docs = Object.entries(m).filter(([k]) => k.startsWith(path + '/')).map(([k, v]) => ({ id: k.slice(path.length + 1), exists: true, data: () => v }));
      return { docs, size: docs.length, empty: !docs.length };
    },
    doc(id) { const k = path + '/' + id; return { id, path: k, async set(v) { const m = load(); m[k] = JSON.parse(JSON.stringify(v)); store(m); }, async delete() { const m = load(); delete m[k]; store(m); }, async get() { const m = load(); return { id, exists: !!m[k], data: () => m[k] }; } }; },
  });
  const sample = async (input, opts = {}) => {
    window.__fake.samples.push(input);
    if (window.__fake.failNextSample) { window.__fake.failNextSample = false; await sleep(200); throw { code: 'upstream_error', message: 'x' }; }
    const ctx = JSON.parse(input[0].content.split('JSON):\n')[1]);
    const q = input[input.length - 1].content; const ow = ctx.activeWorkout && ctx.activeWorkout.openExercise;
    let text;
    if (ow && /פעם הקודמת/.test(q)) {
      const last = typeof ow.lastTime === 'string' ? ow.lastTime : `${ow.lastTime.date}: ${ow.lastTime.sets.join(' · ')}`;
      text = `24 ק"ג × 10 בסט הקרוב.\nבפעם הקודמת ב${ow.name}: ${last}. היום נרשם: ${ow.loggedToday.join(' · ')}, ואתה ב${ow.currentSet}. רוצה פירוט?\n[[שינוי: {"type":"weight","load":24,"reps":10}]]`;
    } else text = ow ? `${ow.name}: מנוחה של 2–3 דקות לפני הסט הבא.` : `המטרה שלך: ${ctx.profile.goal}.`;
    await sleep(600);
    let acc = ''; for (const part of text.match(/[\s\S]{1,25}/g)) { acc += part; opts.onText && opts.onText({ text: acc, delta: part }); await sleep(60); }
    return { text: acc, truncated: false };
  };
  window.claude = { use: async (name) => (name === 'db' ? { collection: col, doc: (p) => col(p.split('/').slice(0, -1).join('/')).doc(p.split('/').pop()) } : name === 'user' ? { id: async () => 'viewer_1', isOwner: async () => true } : name === 'sample' ? sample : null) };
}
async function newPage(ctx, date, cfg) {
  const p = await ctx.newPage(); p.errs = []; p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => p.errs.push(e.message));
  await p.addInitScript((d) => { window.__TODAY__ = d; }, date);
  if (cfg) await p.addInitScript(fakeClaude, cfg);
  return p;
}
const cloud = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('__fakeCloud') || '{}'));
const wipeDevice = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.deleteDatabase('apex-coach'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
const sched = { goal: 'עלייה במסת שריר', age: 34, exp: 'יותר משנתיים', days: 4, toggleRest: [5], minutes: 60, where: 'חדר כושר' };

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 50 && !log.includes('פועל'); i++) await new Promise((r) => setTimeout(r, 100));
  const b = await chromium.launch(); const phone = { ...devices['iPhone 13'], locale: 'he-IL' };
  const c = await b.newContext(phone);

  await step('תיקון 1: אימון ששמור רק במכשיר משוחזר לחשבון בפתיחה הבאה — עם גיבוי, בלי שאלון', async () => {
    // גרסה קודמת: הכול נשמר רק במכשיר (אין חשבון)
    const p0 = await newPage(c, SUN); await onboard(p0, sched); await p0.locator('[data-act=obFinish]').click();
    await p0.locator('[data-act=startWorkout]').click(); await logSet(p0, 20, 10); await logSet(p0, 20, 9);
    await p0.locator('[data-act=finishOpen]').click(); await p0.locator('[data-act=fat][data-v="3"]').click(); await p0.locator('[data-act=finDo]').click();
    await p0.waitForSelector('text=מה כדאי לעשות בפעם הבאה'); await p0.close();
    // הגרסה המתוקנת נפתחת עם חשבון, וטעינה איטית (2.5 שנ׳)
    const p = await newPage(c, SUN, { delayMs: 2500 }); await p.goto(URL + '/');
    await p.waitForSelector('.spinner'); assert.match(await p.innerText('#app'), /טוען|מזהה|פותח/);
    assert.equal(await p.locator('text=מה המטרה העיקרית שלך?').count(), 0, 'no questionnaire while loading');
    await p.waitForSelector('#lastDone'); await p.screenshot({ path: path.join(SHOTS, 'acc-1-home.png'), fullPage: true });
    const last = await p.innerText('#lastDone'); assert.match(last, /האימון האחרון שהושלם/); assert.match(last, /ראשון 29\.11/); assert.match(last, /2 סטים/); assert.match(last, /הושלם/);
    await p.waitForFunction(() => /נשמר בחשבון/.test(document.getElementById('syncDot')?.innerText || ''), null, { timeout: 15000 });
    const cl = await cloud(p); const keys = Object.keys(cl);
    assert.ok(keys.some((k) => k.endsWith('/kv~profiles')), 'profile in account'); assert.ok(keys.some((k) => k.includes('/session~')), 'session in account');
    const setsDoc = keys.find((k) => k.includes('/sets~')); assert.equal(Object.keys(cl[setsDoc].sets).length, 2, 'two sets once each');
    assert.ok(keys.some((k) => k.includes('/backup~')), 'backup of the device data in the account');
    assert.ok(keys.every((k) => k.startsWith('data/users/viewer_1/')), 'private user subtree');
    const backups = await p.evaluate(async () => (await import('/js/db.js')).listBackups()); assert.ok(backups.length >= 1 && backups[0].count > 0, 'local backup before changes');
    await p.locator('[data-act=sesView]').first().click(); const v = await p.innerText('.sheet'); assert.match(v, /20 ק״ג × 10/); assert.match(v, /20 ק״ג × 9/); await p.locator('.sheet [data-act=closeSheet]').first().click();
    assert.deepEqual(p.errs, []); await p.close();
  });

  await step('אחסון המכשיר נמחק (כמו באייפון): פתיחה מחדש מחזירה תוכנית והיסטוריה מהחשבון, האימון מופיע פעם אחת', async () => {
    const p = await newPage(c, SUN, {}); await p.goto(URL + '/'); await p.waitForSelector('#lastDone');
    await wipeDevice(p); await p.reload();
    await p.waitForSelector('#lastDone'); assert.equal(await p.locator('text=מה המטרה העיקרית שלך?').count(), 0);
    await p.locator('nav [data-tab=progress]').click();
    const hist = await p.locator('#history .opt').allInnerTexts(); assert.equal(hist.length, 1, hist.join('|')); assert.match(hist[0], /29\.11/);
    await p.locator('nav [data-tab=plan]').click(); assert.match(await p.innerText('#app'), /עלייה במסת שריר/);
    assert.deepEqual(p.errs, []); await p.close();
  });

  await step('כשל זמני בטעינה: ״נסה שוב״ בלי לכתוב נתוני ברירת מחדל, ואז מסך הבית', async () => {
    const p = await newPage(c, SUN, { failGets: 1 }); await p.goto(URL + '/'); await wipeDevice(p); await p.reload();
    await p.waitForSelector('#bootRetry'); assert.match(await p.innerText('#app'), /לא הצלחנו לטעון/);
    assert.equal(await p.locator('text=מה המטרה העיקרית שלך?').count(), 0);
    await p.locator('#bootRetry').click(); await p.waitForSelector('#lastDone');
    await p.close();
  });

  await step('עצירה באמצע השאלון: חוזרים לאותה שאלה עם התשובות, גם אחרי מחיקת המכשיר', async () => {
    const c2 = await b.newContext(phone); const p = await newPage(c2, SUN, {});
    await p.goto(URL + '/'); await p.waitForSelector('text=מה המטרה העיקרית שלך?');
    await btn(p, 'שיפור כוח').click(); await p.locator('[data-act=obNext]').click(); await p.locator('[data-act=obNext]').click();
    await p.locator('[data-k=age]').fill('41'); await p.locator('[data-k=age]').press('Tab');
    await p.waitForTimeout(1500); await wipeDevice(p); await p.reload();
    await p.waitForSelector('text=קצת עליך'); assert.equal(await p.locator('[data-k=age]').inputValue(), '41');
    await p.locator('[data-act=obBack]').click(); await p.locator('[data-act=obBack]').click();
    assert.equal(await p.locator('.opt.on').innerText().then((t) => t.split('\n')[0]), 'שיפור כוח');
    await c2.close();
  });

  await step('מאמן באמצע אימון: הקשר התרגיל והסט, ״המאמן מקליד…״, תשובה מוזרמת, החזרות והטיימר נשמרים, שינוי רק אחרי אישור', async () => {
    const p = await newPage(c, NEXT_SUN, {}); await p.goto(URL + '/'); await p.waitForSelector('[data-act=startWorkout]');
    await p.locator('[data-act=startWorkout]').click(); await p.waitForSelector('[data-act=saveSet]');
    const exName = await p.locator('.exCard.focus .hd b').innerText();
    await logSet(p, 20, 10); // סט 1 → הטיימר רץ
    await p.locator('#inW').fill('22'); await p.locator('#inW').press('Tab'); await p.locator('#inR').fill('9'); await p.locator('#inR').press('Tab'); // הוקלד, לא נשמר
    // הכפתור לא מסתיר טיימר, שדות או ״שמור סט״
    const fab = await p.locator('#coachFab').boundingBox();
    for (const sel of ['#timerBox', '.logger']) { const r = await p.locator(sel).boundingBox(); assert.ok(fab.y + fab.height <= r.y || fab.y >= r.y + r.height, 'fab overlaps ' + sel); }
    await p.locator('#coachFab').click(); await p.waitForSelector('#chatIn');
    assert.match(await p.innerText('#chatCtx'), new RegExp(`${exName}.*סט 2`));
    await p.locator('#chatIn').fill('כמה עשיתי בפעם הקודמת וכמה לשים עכשיו?'); await p.locator('[data-act=chatSend]').click();
    await p.waitForSelector('text=המאמן מקליד…');
    await p.waitForFunction(() => /רוצה פירוט/.test(document.querySelector('#chatLog .msg.bot:last-child .txt')?.innerText || ''));
    await p.waitForSelector('text=מה ישתנה'); // ההצעה מוצגת כשהתשובה מסתיימת
    const ans = await p.locator('#chatLog .msg.bot').last().innerText();
    assert.match(ans, new RegExp(exName)); assert.match(ans, /2026-11-29: 20 ק"ג × 10/); assert.match(ans, /סט 2 מתוך/); assert.doesNotMatch(ans, /\[\[/);
    const input = await p.evaluate(() => window.__fake.samples[window.__fake.samples.length - 1]);
    const ctx = JSON.parse(input[0].content.split('JSON):\n')[1]);
    assert.equal(ctx.activeWorkout.openExercise.name, exName); assert.equal(ctx.activeWorkout.openExercise.loggedToday.length, 1);
    assert.equal(ctx.activeWorkout.openExercise.typedButNotSaved.weight, 22); assert.equal(ctx.activeWorkout.openExercise.typedButNotSaved.reps, 9);
    assert.ok(ctx.activeWorkout.restTimer.secondsLeft > 0);
    assert.match(await p.locator('#chatLog').innerText(), /מה ישתנה/);
    await p.screenshot({ path: path.join(SHOTS, 'acc-coach.png') });
    // סגירת הצ׳אט: אותו תרגיל וסט, הערכים שהוקלדו, הטיימר — בלי שינוי
    await p.locator('.sheet [data-act=closeSheet]').first().click();
    assert.equal(await p.locator('.exCard.focus .hd b').innerText(), exName);
    assert.equal(await p.locator('#inW').inputValue(), '22'); assert.equal(await p.locator('#inR').inputValue(), '9');
    assert.equal(await p.locator('.exCard.focus .setRow').count(), 1);
    const shown = await p.locator('#clock').innerText(); const endAt = await p.evaluate(() => JSON.parse(localStorage.getItem('apexTimer')).endAt);
    const [mm, ss] = shown.split(':').map(Number); assert.ok(Math.abs(mm * 60 + ss - (endAt - Date.now()) / 1000) < 3, 'timer correct');
    // אישור השינוי רק בלחיצה
    await p.locator('#coachFab').click(); await p.locator('[data-act=propApply]').click(); await p.waitForSelector('text=השינוי אושר ובוצע');
    await p.locator('.sheet [data-act=closeSheet]').first().click();
    assert.equal(await p.locator('#inW').inputValue(), '24'); assert.equal(await p.locator('#inR').inputValue(), '10'); assert.equal(await p.locator('.exCard.focus .setRow').count(), 1, 'no set logged by the coach');
    assert.deepEqual(p.errs, []); await p.close();
  });

  await step('כשל חיבור למאמן: השאלה נשמרת, ״נסה שוב״ מביא תשובה; השיחה נשמרת אחרי סגירה ובחשבון', async () => {
    const p = await newPage(c, NEXT_SUN, { failNextSample: true }); await p.goto(URL + '/');
    await p.locator('[data-act=resumeWorkout]').click(); await p.waitForSelector('[data-act=saveSet]');
    await p.locator('#coachFab').click(); assert.match(await p.innerText('#chatLog'), /כמה עשיתי בפעם הקודמת/); // השיחה הקודמת
    await p.locator('#chatIn').fill('כמה מנוחה לפני הסט הבא?'); await p.locator('[data-act=chatSend]').click();
    await p.waitForSelector('[data-act=chatRetry]'); assert.match(await p.innerText('#chatLog'), /כמה מנוחה לפני הסט הבא\?/);
    await p.locator('[data-act=chatRetry]').click(); await p.waitForFunction(() => /מנוחה של 2–3 דקות/.test(document.getElementById('chatLog').innerText));
    await p.waitForFunction(() => { const m = JSON.parse(localStorage.getItem('__fakeCloud') || '{}'); const c = Object.entries(m).find(([k]) => k.includes('/chat~')); return c && c[1].data.messages.length >= 4 && c[1].data.messages.every((x) => x.status !== 'error'); }, null, { timeout: 15000 });
    await p.close();
  });

  await step('פתיחה מחדש באמצע אימון: ״המשך אימון״ מחזיר לאותו תרגיל וסט; האימון הקודם נשאר מסומן כהושלם', async () => {
    const p = await newPage(c, NEXT_SUN, {}); await p.goto(URL + '/'); await p.waitForSelector('[data-act=resumeWorkout]');
    const home = await p.innerText('#app'); assert.match(home, /האימון האחרון שהושלם/); assert.match(home, /29\.11/); assert.match(home, /סט 2 מתוך/);
    await p.screenshot({ path: path.join(SHOTS, 'acc-resume.png'), fullPage: true });
    await p.locator('[data-act=resumeWorkout]').click();
    assert.equal(await p.locator('.exCard.focus .setRow').count(), 1); assert.equal(await p.locator('#inW').inputValue(), '24');
    await p.locator('nav [data-tab=progress]').click(); assert.equal(await p.locator('#history .opt').count(), 1);
    assert.deepEqual(p.errs, []); await p.close();
  });

  await b.close(); srv.kill();
  const ok = results.filter((r) => r.ok).length; console.log(`\n${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

// בדיקות קבלה (Playwright, טלפון): חמשת התרחישים מהאפיון + מסלול מלא מהשאלון ועד ההמלצה.
// הרצה: node test/e2e.cjs
process.env.LC_ALL = process.env.LC_ALL || 'C.UTF-8';
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert');
const ROOT = path.resolve(__dirname, '..'); const PORT = +process.env.PORT_T || 8472; const URL = 'http://localhost:' + PORT;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-e2e-'));
const SHOTS = process.env.SHOTS || path.join(os.tmpdir(), 'apex-shots'); fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const step = async (n, f) => { try { await f(); results.push({ n, ok: 1 }); console.log('✓', n); } catch (e) { results.push({ n, ok: 0 }); console.log('✗', n, '\n   ', String(e.stack || e.message).slice(0, 900)); } };
const SUNDAY = '2026-11-29', MONDAY = '2026-11-30';

async function newPage(ctx, date) {
  const p = await ctx.newPage(); p.errs = []; p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => p.errs.push(e.message));
  await p.addInitScript((d) => { window.__TODAY__ = d; }, date);
  return p;
}
const btn = (p, text) => p.locator('button', { hasText: text }).first();
async function next(p) { await p.locator('[data-act=obNext]').click(); }
async function onboard(p, o) {
  await p.goto(URL + '/'); await p.waitForSelector('text=מה המטרה העיקרית שלך?');
  await btn(p, o.goal).click(); await next(p);
  await next(p); // מטרה משנית — דילוג
  await p.locator('[data-k=age]').fill(String(o.age)); await p.locator('[data-k=age]').press('Tab');
  await btn(p, o.exp).click(); await next(p);
  if (o.exp !== 'אין ניסיון') { await p.locator('[data-k=recentFreq][data-v="4"]').click(); await btn(p, 'בשבוע האחרון').click(); await next(p); await next(p); }
  await next(p); // גוף — לבחירה
  await p.locator(`[data-k=daysPerWeek][data-v="${o.days}"]`).click();
  for (const d of o.toggleRest || []) await p.locator(`[data-k=restDays][data-v="${d}"]`).click();
  await next(p);
  const dec = o.minutes < 45; const clicks = Math.abs(o.minutes - 45) / 5;
  const n = await p.locator(`[data-act=obStep][data-k=dur][data-s="${dec ? -5 : 5}"]`).count();
  for (let i = 0; i < n; i++) for (let c = 0; c < clicks; c++) await p.locator(`[data-act=obStep][data-k=dur][data-s="${dec ? -5 : 5}"]`).nth(i).click();
  if (o.cardio) { await btn(p, 'כן, חלק מהזמן הוא אירובי').click(); for (let c = 0; c < (o.cardio - 10) / 5; c++) await p.locator('[data-act=obStep][data-k=cardioMin][data-s="5"]').click(); }
  await next(p);
  await btn(p, o.where).click(); await next(p);
  if (o.where === 'בית') {
    await p.locator('[data-k=homeEq][data-v=dumbbells]').click(); await btn(p, 'מתכווננות').click();
    await p.locator('[data-k=dbMax]').fill('24'); await p.locator('[data-k=dbMax]').press('Tab'); await next(p);
  } else await next(p); // ציוד בחדר הכושר
  await next(p); await next(p); // העדפות, מגבלות
  const no = p.locator('[data-v=no][data-k^="health:"]'); const cnt = await no.count();
  for (let i = 0; i < cnt; i++) await no.nth(i).click();
  await btn(p, 'אף אחד מאלה').click(); await next(p);
  await p.waitForSelector('text=זו התוכנית שבנינו עבורך');
}
async function api(ctx, page, method, u, body) {
  const acc = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('apex-coach'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('account'); g.onsuccess = () => res(g.result.value); }; }));
  const r = await ctx.request.fetch(URL + u, { method, data: body, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${acc.userId}.${acc.token}` } });
  return r.json();
}
async function logSet(p, weight, reps) {
  if (weight != null) { await p.locator('#inW').fill(String(weight)); await p.locator('#inW').press('Tab'); }
  await p.locator('#inR').fill(String(reps)); await p.locator('#inR').press('Tab');
  const before = await p.locator('.exCard.focus .setRow').count();
  await p.locator('[data-act=saveSet]').click();
  await p.waitForFunction((n) => document.querySelectorAll('.exCard.focus .setRow').length > n || !document.querySelector('.exCard.focus'), before);
  await p.waitForTimeout(450); // מנוחה בין סטים (מתחת לזה נחשב לחיצה כפולה)
}

(async () => {
  const srv = spawn(process.execPath, ['--no-warnings', 'server/index.js'], { cwd: ROOT, env: { ...process.env, DATA_DIR: DATA, PORT: String(PORT), ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 50 && !log.includes('פועל'); i++) await new Promise((r) => setTimeout(r, 100));
  const b = await chromium.launch();
  const phone = { ...devices['iPhone 13'], locale: 'he-IL' };

  // ---------- תרחיש 1 ----------
  const c1 = await b.newContext(phone); const p1 = await newPage(c1, SUNDAY);
  await step('1. מתחילה, חיטוב, 2×35 דק׳ בבית עם משקולות: התוכנית נכנסת בזמן ומוסברת', async () => {
    await onboard(p1, { goal: 'חיטוב ושימור שריר', age: 30, exp: 'אין ניסיון', days: 2, minutes: 35, where: 'בית' });
    const txt = await p1.innerText('#app');
    assert.match(txt, /בחרת שני אימונים בשבוע של 35 דקות בבית ויש לך משקולות מתכווננות עד 24 ק״ג/);
    assert.match(txt, /שני האימונים עובדים על כל הגוף ומשתמשים רק בציוד שסימנת/);
    const mins = [...txt.matchAll(/· כ־(\d+) דק׳/g)].map((m) => +m[1]); assert.equal(mins.length, 2, txt); mins.forEach((m) => assert.ok(m <= 35, 'minutes ' + m));
    assert.match(txt, /איך בוחרים משקל ראשון/); assert.doesNotMatch(txt, /RIR/);
    for (const gym of ['פולי עליון', 'בכבל', 'במכונה', 'במוט']) assert.ok(!txt.includes(gym), 'gym exercise in home plan: ' + gym);
    await p1.screenshot({ path: path.join(SHOTS, '1-result.png'), fullPage: true });
    await p1.locator('[data-act=obFinish]').click(); await p1.waitForSelector('text=התחל אימון');
    const t = await p1.innerText('#app'); assert.doesNotMatch(t, /RIR/); assert.match(t, /פעם ראשונה/);
    await p1.screenshot({ path: path.join(SHOTS, '1-today.png'), fullPage: true });
  });
  await step('שאלון: שמירה והמשך מאוחר יותר + עריכת תשובה מציגה מה השתנה', async () => {
    const p = await newPage(c1, SUNDAY); // אותו חשבון, כבר יש פרופיל
    await p.goto(URL + '/'); await p.waitForSelector('text=התחל אימון');
    await p.locator('nav [data-tab=plan]').click(); await btn(p, 'עריכת תשובות השאלון').click();
    await p.waitForSelector('text=זו התוכנית שבנינו עבורך'); await p.locator('[data-act=obJump][data-to=dur]').click();
    const n = await p.locator('[data-act=obStep][data-k=dur][data-s="5"]').count();
    for (let i = 0; i < n; i++) for (let c = 0; c < 5; c++) await p.locator('[data-act=obStep][data-k=dur][data-s="5"]').nth(i).click();
    await p.locator('[data-act=obToResult]').click(); await p.waitForSelector('text=זו התוכנית שבנינו עבורך');
    const txt = await p.innerText('#app'); assert.match(txt, /מה השתנה/); assert.match(txt, /זמן זמין: 35 ← 60/);
    await btn(p, 'ביטול עריכה').click(); await p.close();
  });
  await step('3. קצה הטווח עם כאב חדש — ההמלצה לעלות נעצרת (ובלי כאב — מוצעת העלאה)', async () => {
    const p = p1; await p.locator('nav [data-tab=today]').click(); await p.locator('[data-act=startWorkout]').click();
    await p.waitForSelector('[data-act=saveSet]');
    const sets1 = Number((await p.locator('.logger .muted').innerText()).match(/מתוך (\d+)/)[1]);
    for (let i = 0; i < sets1; i++) { await logSet(p, 10, 12); await p.locator('[data-act=rirSet][data-v="3"]').click(); }
    await p.locator('[data-act=flagSet][data-k=pain]').click();
    await p.waitForSelector('text=לא ממשיכים דרך כאב'); const n1 = await p.locator('.exCard.focus .hd b').innerText(); await btn(p, 'לעבור לתרגיל הבא').click();
    await p.waitForFunction((o) => document.querySelector('.exCard.focus .hd b').innerText !== o, n1);
    const sets2 = Number((await p.locator('.logger .muted').innerText()).match(/מתוך (\d+)/)[1]);
    for (let i = 0; i < sets2; i++) { await logSet(p, 10, 12); await p.locator('[data-act=rirSet][data-v="3"]').click(); }
    await p.screenshot({ path: path.join(SHOTS, '3-workout.png') });
    await p.locator('[data-act=finishOpen]').click(); await p.locator('[data-act=fat][data-v="3"]').click();
    await p.locator('[data-act=finDo]').click();
    await p.waitForSelector('text=מה כדאי לעשות בפעם הבאה');
    const cards = p.locator('.sheet .card');
    const first = await cards.nth(0).innerText(); const second = await cards.nth(1).innerText();
    assert.match(first, /עצרנו את ההמלצה/); assert.doesNotMatch(first, /היעד המוצע/);
    assert.ok(await cards.nth(0).locator('[data-act=recAcc]').count() === 0, 'no accept on pain');
    assert.match(second, /עולים במשקל|הקפיצה הבאה גדולה/); assert.match(second, /ק״ג לכל יד|ק״ג/);
    await p.screenshot({ path: path.join(SHOTS, '3-summary.png'), fullPage: true });
    await cards.nth(1).locator('[data-act=recAcc]').click(); await p.waitForSelector('.pill.ok');
  });
  await c1.close();

  // ---------- תרחיש 2 ----------
  const c2 = await b.newContext(phone); const p2 = await newPage(c2, SUNDAY);
  await step('2. מנוסה, מסה, 4 אימונים, שלישי מנוחה, 20 דק׳ אירובי בתוך שעה', async () => {
    await onboard(p2, { goal: 'עלייה במסת שריר', age: 29, exp: 'יותר משנתיים', days: 4, toggleRest: [2, 6], minutes: 60, cardio: 20, where: 'חדר כושר' });
    const txt = await p2.innerText('#app');
    assert.match(txt, /ימי המנוחה הקבועים \(שלישי\) נשארו פנויים/); assert.match(txt, /האירובי \(20 דקות\) נכלל בתוך זמן האימון, ולכן נשארו 40 דקות לכוח/);
    const week = await p2.locator('.week .d').nth(2).innerText(); assert.match(week, /מנוחה קבועה/);
    const mins = [...txt.matchAll(/· כ־(\d+) דק׳ \(כולל 20 דק׳ אירובי\)/g)].map((m) => +m[1]); assert.equal(mins.length, 4); mins.forEach((m) => assert.ok(m <= 60));
    await p2.locator('[data-act=obFinish]').click(); await p2.waitForSelector('text=התחל אימון');
    await p2.locator('nav [data-tab=plan]').click(); const pt = await p2.innerText('#app');
    assert.match(pt, /סטים שבועיים לכל שריר/); assert.match(pt, /ישיר/); assert.match(pt, /עקיף/);
    await p2.screenshot({ path: path.join(SHOTS, '2-plan.png'), fullPage: true });
  });

  // ---------- תרחיש 4 ----------
  await step('4. מכשיר תפוס → חלופה, 2 סטים בלי אינטרנט, סגירה ופתיחה: אותו תרגיל עם 2 הסטים; סנכרון שומר כל סט פעם אחת', async () => {
    const p = p2; await p.evaluate(() => navigator.serviceWorker.ready); await p.reload(); await p.waitForSelector('nav');
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.locator('nav [data-tab=today]').click(); await p.locator('[data-act=startWorkout]').click(); await p.waitForSelector('[data-act=saveSet]');
    const orig = await p.locator('.exCard.focus .hd b').innerText();
    await p.locator('.exCard.focus [data-act=swapOpen]').click(); await p.locator('[data-act=swapPick]').first().click();
    await p.locator('[data-act=swapDo][data-scope=today]').click();
    await p.waitForFunction((o) => document.querySelector('.exCard.focus .hd b').innerText !== o, orig);
    const swapped = await p.locator('.exCard.focus .hd b').innerText(); assert.notEqual(swapped, orig);
    await c2.setOffline(true);
    await logSet(p, 40, 10);
    await p.waitForTimeout(1000); // מנוחה בין סטים
    await p.locator('[data-act=saveSet]').dblclick(); // לחיצה כפולה על אותו סט — נשמר פעם אחת
    await p.waitForTimeout(300);
    let rows = await p.locator('.exCard.focus .setRow').count(); assert.equal(rows, 2, 'two sets after double tap');
    assert.match(await p.innerText('#syncDot'), /בלי חיבור/);
    await p.close();
    const p3 = await newPage(c2, SUNDAY); await p3.goto(URL + '/'); await p3.locator('[data-act=resumeWorkout]').click(); await p3.waitForSelector('[data-act=saveSet]');
    assert.equal(await p3.locator('.exCard.focus .hd b').innerText(), swapped);
    rows = await p3.locator('.exCard.focus .setRow').count(); assert.equal(rows, 2);
    await p3.screenshot({ path: path.join(SHOTS, '4-offline-reopen.png') });
    await c2.setOffline(false); await p3.evaluate(() => window.dispatchEvent(new Event('online')));
    await p3.waitForFunction(() => /מסונכרן/.test(document.getElementById('syncDot').innerText), null, { timeout: 15000 });
    let st = await api(c2, p3, 'GET', '/api/stats'); assert.equal(st.liveSets, 2, JSON.stringify(st)); assert.equal(st.counts.set, 2);
    // סנכרון חוזר של אותם סטים (כמו ניסיון חוזר אחרי ניתוק) — לא יוצר כפילויות
    const sets = await p3.evaluate(() => new Promise((res) => { const r = indexedDB.open('apex-coach'); r.onsuccess = () => { const g = r.result.transaction('sets').objectStore('sets').getAll(); g.onsuccess = () => res(g.result); }; }));
    const ops = sets.map((s) => ({ kind: 'set', id: s.id, data: s, u: s._u }));
    await api(c2, p3, 'POST', '/api/sync', { ops }); await api(c2, p3, 'POST', '/api/sync', { ops });
    st = await api(c2, p3, 'GET', '/api/stats'); assert.equal(st.liveSets, 2); assert.equal(st.counts.set, 2);
    // סגירה כאימון חלקי: מה שבוצע נשמר, מה שדולג לא נספר
    await p3.locator('[data-act=finishOpen]').click(); assert.match(await p3.innerText('.sheet'), /לא בוצעו/);
    await p3.locator('[data-act=finDo][data-st=partial]').click(); await p3.waitForSelector('text=מה כדאי לעשות בפעם הבאה');
    await p3.locator('.sheet [data-act=closeSheet]').first().click();
    assert.match(await p3.innerText('#lastDone'), /הושלם חלקית/);
    await p3.close();
  });

  // ---------- תרחיש 5 ----------
  await step('5. מעבר ממסה לחיטוב + דילוג על אימון: השבוע הבא מתעדכן, העבר נשמר, הדילוג לא נספר', async () => {
    const p = await newPage(c2, MONDAY); await p.goto(URL + '/'); await p.waitForSelector('text=התחל אימון');
    await p.locator('nav [data-tab=plan]').click(); await btn(p, 'שינוי מטרה').click();
    await p.locator('[data-act=goalPick][data-g=cut]').click();
    const conf = await p.innerText('.sheet'); assert.match(conf, /מה ישתנה בשבוע הבא/); assert.match(conf, /מטרה: עלייה במסת שריר ← חיטוב ושימור שריר/); assert.match(conf, /היסטוריית הביצועים נשמרת/);
    await p.locator('[data-act=cfmOk]').click(); await p.waitForSelector('text=מתחילת השבוע הבא');
    assert.match(await p.innerText('#app'), /מתחילת השבוע הבא.*חיטוב/s);
    assert.match(await p.innerText('#app'), /עלייה במסת שריר/); // השבוע הנוכחי עוד במסה
    await p.locator('nav [data-tab=today]').click(); await p.locator('[data-act=moveToday]').click(); await p.locator('[data-act=doSkip]').click(); await p.waitForSelector('text=היום יום מנוחה');
    const t = await p.innerText('#app'); assert.match(t, /היום יום מנוחה/); assert.match(t, /סומן כדילוג/); assert.match(t, /1 מתוך 4 אימונים · 1 דולגו/);
    await p.locator('nav [data-tab=progress]').click(); const pr = await p.innerText('#app');
    assert.match(pr, /1\/4/); assert.match(pr, /שיאים אישיים/);
    await p.screenshot({ path: path.join(SHOTS, '5-progress.png'), fullPage: true });
    // השבוע הבא בחיטוב
    const nextWeekGoal = await p.evaluate(async () => { const m = await import('/js/store.js'); return m.planAt('2026-12-06').goal; }); assert.equal(nextWeekGoal, 'cut');
    const thisWeekGoal = await p.evaluate(async () => { const m = await import('/js/store.js'); return m.planAt('2026-11-30').goal; }); assert.equal(thisWeekGoal, 'mass');
    assert.deepEqual(p.errs, []);
  });
  await step('ספרייה: 50+ תרגילים, חיפוש בעברית ובאנגלית, הדגמה עם עצירה/האטה/גרירה', async () => {
    const p = await newPage(c2, MONDAY); await p.goto(URL + '/'); await p.waitForSelector('nav');
    await p.locator('nav [data-tab=library]').click();
    const n = Number((await p.innerText('#app')).match(/(\d+) תרגילים/)[1]); assert.ok(n >= 50, 'count ' + n);
    await p.locator('[data-chg=libQ]').fill('squat'); await p.waitForTimeout(100); assert.match(await p.innerText('#app'), /סקוואט/);
    await p.locator('[data-chg=libQ]').fill('חתירה'); await p.waitForTimeout(100); assert.match(await p.innerText('#app'), /חתירה/);
    await p.locator('.opt[data-act=exInfo]').first().click(); await p.waitForSelector('.demo svg .head');
    await p.locator('[data-dact=speed]').click(); assert.equal(await p.locator('[data-dact=speed]').innerText(), '0.5×');
    await p.locator('[data-dact=scrub]').fill('50'); assert.equal(await p.locator('[data-dact=play]').innerText(), '▶');
    assert.ok(await p.locator('.demo .mHi').count() > 0, 'primary muscle highlighted');
    await p.screenshot({ path: path.join(SHOTS, 'library-demo.png') });
    assert.deepEqual(p.errs, []);
  });
  await step('מאמן בלי חיבור ל-AI: חלון השיחה נפתח מכל מסך ועונה בתשובה בסיסית מהנתונים', async () => {
    const p = await newPage(c2, '2026-12-02'); await p.goto(URL + '/'); await p.waitForSelector('nav');
    for (const tab of ['today', 'plan', 'progress']) { await p.locator(`nav [data-tab=${tab}]`).click(); assert.ok(await p.locator('#coachFab').isVisible(), tab); }
    await p.locator('#coachFab').click(); await p.locator('#chatIn').fill('איך אספיק היום בחצי שעה?'); await p.locator('[data-act=chatSend]').click();
    await p.waitForFunction(() => /30 דקות|אין אימון/.test(document.querySelector('#chatLog .msg.bot:last-child')?.innerText || ''));
    assert.match(await p.locator('#chatLog').innerText(), /תשובה בסיסית/);
  });
  await c2.close();

  // ---------- טיימר אחרי נעילת מסך ----------
  await step('טיימר מנוחה מחושב לפי שעון — נכון גם אחרי ״נעילה״ (קפיצה בזמן)', async () => {
    const c = await b.newContext(phone); const p = await newPage(c, SUNDAY);
    await onboard(p, { goal: 'כושר כללי', age: 40, exp: 'חצי שנה עד שנתיים', days: 3, minutes: 45, where: 'חדר כושר' });
    await p.locator('[data-act=obFinish]').click(); await p.locator('[data-act=startWorkout]').click();
    await logSet(p, 20, 10);
    const lbl = await p.locator('#clock').innerText(); assert.match(lbl, /^\d+:\d\d$/);
    await p.evaluate(() => { const t = JSON.parse(localStorage.getItem('apexTimer')); t.endAt -= 10 * 60e3; localStorage.setItem('apexTimer', JSON.stringify(t)); });
    await p.waitForTimeout(400); assert.match(await p.locator('#clock').innerText(), /^\+/);
    await btn(p, '+30 שנ׳').click(); await p.waitForTimeout(300);
    assert.match(await p.locator('#clock').innerText(), /^0:(2\d|30)$/);
    await c.close();
  });

  // ---------- עריכת ימי אימון: חמישי → רביעי ----------
  const WED = '2026-12-02', THU = '2026-12-03', TUE = '2026-12-01';
  const sched = { goal: 'עלייה במסת שריר', age: 34, exp: 'יותר משנתיים', days: 4, toggleRest: [5], minutes: 60, where: 'חדר כושר' };
  const dayBtn = (p, date) => p.locator(`#weekGrid [data-date="${date}"]`);
  const exNames = async (p, date) => { await dayBtn(p, date).click(); await p.waitForSelector('.sheet .exRow'); const n = await p.locator('.sheet .exRow b').allInnerTexts(); await p.locator('.sheet [data-act=closeSheet]').first().click(); return n; };
  const planned = (p, date) => p.evaluate(async (d) => { const m = await import('/js/store.js'); const x = m.plannedFor(d); return x && ['planned', 'movedIn'].includes(x.status) ? x.template.name : null; }, date);
  async function moveThuToWed(p, scope) {
    await btn(p, 'עריכת ימי אימון').click();
    await p.locator(`[data-act=edFrom][data-date="${THU}"]`).click();
    assert.match(await p.locator(`[data-act=edTo][data-date="${WED}"]`).innerText(), /פנוי/);
    assert.match(await p.locator(`[data-act=edTo][data-date="${TUE}"]`).innerText(), /משובץ: פלג גוף עליון B/);
    await p.locator(`[data-act=edTo][data-date="${WED}"]`).click();
    assert.equal(await p.locator('[data-act=edScope][data-v=week]').getAttribute('class'), 'opt on'); // ברירת מחדל: רק השבוע
    if (scope === 'always') await p.locator('[data-act=edScope][data-v=always]').click();
    await p.locator('[data-act=edSave]').click(); await p.waitForSelector('.sheetBg', { state: 'detached' });
  }
  for (const scope of ['week', 'always']) {
    await step(`עריכת ימי אימון (${scope === 'week' ? 'רק השבוע' : 'מהשבוע הזה והלאה'}): חמישי → רביעי`, async () => {
      const c = await b.newContext(phone); const p = await newPage(c, MONDAY);
      await onboard(p, sched); await p.locator('[data-act=obFinish]').click(); await p.waitForSelector('#weekGrid');
      assert.match(await dayBtn(p, THU).innerText(), /תחתון B/); assert.match(await p.innerText('#weekCount'), /מתוך 4/);
      // היסטוריה: אימון של היום שבוצע לפני השינוי
      await p.locator('[data-act=startWorkout]').click(); await logSet(p, 50, 8);
      await p.locator('[data-act=finishOpen]').click(); await p.locator('[data-act=finDo]').click(); await p.waitForSelector('text=מה כדאי לעשות בפעם הבאה'); await p.locator('.sheet [data-act=closeSheet]').first().click();
      const before = await exNames(p, THU);
      await moveThuToWed(p, scope);
      assert.match(await dayBtn(p, WED).innerText(), /תחתון B/); assert.doesNotMatch(await dayBtn(p, THU).innerText(), /תחתון|עליון/); assert.match(await dayBtn(p, THU).innerText(), /פנוי/);
      assert.match(await p.innerText('#weekCount'), /1 מתוך 4/);
      assert.deepEqual(await exNames(p, WED), before, 'same workout on Wednesday');
      await p.locator('nav [data-tab=plan]').click(); assert.match(await dayBtn(p, WED).innerText(), /תחתון B/);
      await p.reload(); await p.waitForSelector('#weekGrid'); await p.locator('nav [data-tab=today]').click();
      assert.match(await dayBtn(p, WED).innerText(), /תחתון B/); assert.match(await p.innerText('#app'), /האימון האחרון שהושלם/);
      assert.equal(await planned(p, WED), 'פלג גוף תחתון B'); assert.equal(await planned(p, THU), null);
      if (scope === 'week') { assert.equal(await planned(p, '2026-12-10'), 'פלג גוף תחתון B'); assert.equal(await planned(p, '2026-12-09'), null); }
      else { assert.equal(await planned(p, '2026-12-09'), 'פלג גוף תחתון B'); assert.equal(await planned(p, '2026-12-10'), null); assert.match(await p.locator('nav [data-tab=plan]').click().then(() => p.innerText('#app')), /הימים הקבועים: .*רביעי \(פלג גוף תחתון B\)/); await p.locator('nav [data-tab=today]').click(); }
      await p.screenshot({ path: path.join(SHOTS, `sched-${scope}.png`), fullPage: true });
      if (scope === 'week') {
        // יום יעד תפוס: מוצגים שני האימונים, ״בחר יום אחר״ לא משנה כלום, החלפה רק אחרי אישור
        await btn(p, 'עריכת ימי אימון').click(); await p.locator(`[data-act=edFrom][data-date="${TUE}"]`).click();
        await p.locator(`[data-act=edTo][data-date="${WED}"]`).click();
        const conf = await p.innerText('.sheet'); assert.match(conf, /כבר מתוכנן/); assert.match(conf, /פלג גוף עליון B/); assert.match(conf, /פלג גוף תחתון B/);
        await p.locator('[data-act=edOther]').click(); assert.equal(await planned(p, WED), 'פלג גוף תחתון B');
        await p.locator(`[data-act=edTo][data-date="${WED}"]`).click(); await p.locator('[data-act=edSwap]').click();
        assert.equal(await planned(p, WED), 'פלג גוף תחתון B'); // עדיין לא נשמר
        await p.locator('[data-act=edSave]').click(); await p.waitForSelector('.sheetBg', { state: 'detached' });
        assert.equal(await planned(p, WED), 'פלג גוף עליון B'); assert.equal(await planned(p, TUE), 'פלג גוף תחתון B'); assert.match(await p.innerText('#weekCount'), /מתוך 4/);
      }
      assert.deepEqual(p.errs, []); await c.close();
    });
  }

  // ---------- מספר אימונים בשבוע: 3 → 4 כשאימון אחד כבר הושלם ----------
  await step('3 → 4 אימונים בשבוע מתוך התוכנית: האימון שהושלם נספר, הרביעי נפתח עם התרגילים, הבחירה נשמרת וחוזרים ל־3', async () => {
    const c = await b.newContext(phone); const p = await newPage(c, SUNDAY);
    await onboard(p, { goal: 'כושר כללי', age: 38, exp: 'חצי שנה עד שנתיים', days: 3, minutes: 50, where: 'חדר כושר' });
    await p.locator('[data-act=obFinish]').click(); await p.waitForSelector('#weekGrid');
    await p.locator('[data-act=startWorkout]').click(); await logSet(p, 30, 10);
    await p.locator('[data-act=finishOpen]').click(); await p.locator('[data-act=finDo]').click(); await p.waitForSelector('text=מה כדאי לעשות בפעם הבאה'); await p.locator('.sheet [data-act=closeSheet]').first().click();
    const doneName = (await p.innerText('#lastDone')).split('\n')[1];
    assert.equal(await p.locator('.daysBtn').first().innerText(), '3 אימונים בשבוע ▾');
    assert.match(await p.innerText('#weekCount'), /1 מתוך 3/);
    const before = await p.evaluate(async () => (await import('/js/store.js')).planAt('2026-11-29').trainingDays);
    await p.locator('.daysBtn').first().click(); await p.locator('[data-act=dcN][data-n="4"]').click();
    const opts = p.locator('[data-act=dcDay]');
    for (const wd of before) assert.equal(await opts.nth(wd).getAttribute('aria-pressed'), 'true', 'existing day kept ' + wd);
    assert.match(await opts.nth(0).innerText(), /בוצע השבוע/); assert.ok(await opts.nth(0).isDisabled()); assert.ok(await opts.nth(6).isDisabled(), 'fixed rest day');
    const added = []; for (let wd = 0; wd < 7; wd++) if ((await opts.nth(wd).innerText()).includes('חדש')) added.push(wd);
    assert.equal(added.length, 1);
    // שינוי היום המוצע בלחיצה
    const alt = [0, 1, 2, 3, 4, 5].find((wd) => !before.includes(wd) && wd !== added[0]);
    await opts.nth(added[0]).click(); assert.match(await p.innerText('#dcStatus'), /עוד 1 יום/); await opts.nth(alt).click();
    assert.match(await p.innerText('#dcPreview'), /תרגילים/);
    await p.screenshot({ path: path.join(SHOTS, 'days-sheet.png') });
    await p.locator('[data-act=dcSave]').click(); await p.waitForSelector('.sheetBg', { state: 'detached' });
    assert.equal(await p.locator('.daysBtn').first().innerText(), '4 אימונים בשבוע ▾'); assert.match(await p.innerText('#weekCount'), /1 מתוך 4/);
    const newDate = `2026-11-${29 + alt}`.replace('2026-11-3', '2026-11-3').replace(/2026-11-(\d+)/, (m, d) => (Number(d) > 30 ? `2026-12-0${Number(d) - 30}` : m));
    // סגירה ופתיחה מחדש: ישר לתוכנית, לא לשאלון
    await p.close(); const q = await newPage(c, SUNDAY); await q.goto(URL + '/'); await q.waitForSelector('#weekGrid');
    assert.equal(await q.locator('text=מה המטרה העיקרית שלך?').count(), 0);
    assert.match(await q.innerText('#weekCount'), /1 מתוך 4/); assert.equal(await q.locator('#weekGrid .d.t').count(), 4);
    assert.match(await q.locator('#weekGrid [data-date="2026-11-29"]').innerText(), /✓ בוצע|◐ חלקי/);
    assert.match(await q.innerText('#lastDone'), new RegExp(doneName.replace(/[()]/g, '.')));
    await q.locator(`#weekGrid [data-date="${newDate}"]`).click(); await q.waitForSelector('.sheet .exRow');
    assert.ok(await q.locator('.sheet .exRow').count() >= 3, 'fourth workout has exercises'); await q.locator('.sheet [data-act=closeSheet]').first().click();
    assert.equal(await q.evaluate(async () => (await import('/js/store.js')).planAt('2026-12-06').trainingDays.length), 4);
    await q.screenshot({ path: path.join(SHOTS, 'days-4.png'), fullPage: true }); await q.close();
    // ביום של האימון הרביעי — מתחילים אותו כמו כל אימון
    const r = await newPage(c, newDate); await r.goto(URL + '/'); await r.locator('[data-act=startWorkout]').click(); await r.waitForSelector('[data-act=saveSet]');
    assert.ok(await r.locator('.exCard').count() >= 3); await r.locator('[data-act=leaveWorkout]').click();
    // חזרה ל־3 מאותו כפתור, מהתוכנית
    await r.locator('nav [data-tab=plan]').click(); await r.locator('.daysBtn').first().click(); await r.locator('[data-act=dcN][data-n="3"]').click();
    await r.locator('[data-act=dcSave]').click(); await r.waitForSelector('.sheetBg', { state: 'detached' });
    assert.equal(await r.locator('.daysBtn').first().innerText(), '3 אימונים בשבוע ▾');
    assert.equal(await r.evaluate(async () => (await import('/js/store.js')).planAt('2026-12-06').trainingDays.length), 3);
    assert.equal(await r.evaluate(async () => (await import('/js/store.js')).doneSessions().length), 1, 'history kept');
    assert.deepEqual([...p.errs, ...q.errs, ...r.errs], []); await c.close();
  });

  // ---------- הפסקה מאימונים ----------
  await step('הפסקה מאימונים: עליון A היום, מנוחה עד שבת כולל → האימון הבא תחתון A ביום ראשון; האימון נשאר ״הושלם״', async () => {
    const WEDD = '2026-12-02';
    const c = await b.newContext(phone); const p = await newPage(c, WEDD);
    await onboard(p, { goal: 'עלייה במסת שריר', age: 34, exp: 'יותר משנתיים', days: 4, toggleRest: [5], minutes: 60, where: 'חדר כושר' });
    await p.locator('[data-act=obFinish]').click(); await p.waitForSelector('#weekGrid');
    await p.locator('[data-act=trainAnyway]').click(); await p.locator('.opt', { hasText: 'פלג גוף עליון A' }).click(); await p.waitForSelector('[data-act=saveSet]');
    await logSet(p, 60, 8); await logSet(p, 60, 8);
    await p.locator('[data-act=finishOpen]').click(); await p.locator('[data-act=finDo]').click(); await p.waitForSelector('text=מה כדאי לעשות בפעם הבאה'); await p.locator('.sheet [data-act=closeSheet]').first().click();
    await p.locator('.daysBtn').first().click(); await p.locator('[data-act=dcPause]').click();
    // שבוע מנוחה מלא: תצוגה מקדימה (7 ימים רצופים, גם מאמצע השבוע)
    await p.locator('[data-act=psMode][data-v=week]').click(); assert.match(await p.innerText('#psPreview'), /יום המנוחה האחרון: שלישי 8\.12/);
    // מנוחה מהאימון האחרון
    await p.locator('[data-act=psMode][data-v=afterLast]').click();
    assert.match(await p.innerText('#psLast'), /פלג גוף עליון A.*רביעי 2\.12/);
    await p.locator('#psEnd').fill('2026-12-05'); await p.locator('#psEnd').dispatchEvent('change');
    const pv = await p.innerText('#psPreview'); assert.match(pv, /יום המנוחה האחרון: שבת 5\.12/); assert.match(pv, /האימון הבא: פלג גוף תחתון A ביום ראשון 6\.12/);
    await p.locator('[data-act=psReason][data-v="מחלה"]').click();
    await p.screenshot({ path: path.join(SHOTS, 'rest-sheet.png') });
    await p.locator('[data-act=psSave]').click(); await p.waitForSelector('#restCard');
    const check = async (q) => {
      const rc = await q.innerText('#restCard'); assert.match(rc, /במנוחה עד שבת 5\.12 כולל/); assert.match(rc, /האימון הבא: פלג גוף תחתון A ביום ראשון 6\.12/); assert.match(rc, /מחלה/);
      assert.match(await q.locator('#weekGrid [data-date="2026-12-03"]').innerText(), /מנוחה מתוכננת/);
      { const ld = await q.innerText('#lastDone'); assert.match(ld, /פלג גוף עליון A/); assert.match(ld, /הושלם/); assert.match(ld, /רביעי 2\.12/); }
      const seq = await q.evaluate(async () => { const m = await import('/js/store.js'); return ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-10'].map((d) => m.plannedFor(d).template.name); });
      assert.deepEqual(seq, ['פלג גוף תחתון A', 'פלג גוף עליון B', 'פלג גוף תחתון B', 'פלג גוף עליון A'], 'plan order continues, no catch-up');
    };
    await check(p); await p.screenshot({ path: path.join(SHOTS, 'rest-home.png'), fullPage: true });
    await p.close(); const q = await newPage(c, WEDD); await q.goto(URL + '/'); await q.waitForSelector('#restCard'); await check(q);
    await q.locator('nav [data-tab=progress]').click(); const hist = await q.locator('#history .opt').allInnerTexts(); assert.equal(hist.length, 1); assert.match(hist[0], /הושלם/); assert.match(hist[0], /2 סטים/);
    await q.locator('nav [data-tab=today]').click();
    // שינוי תאריך סיום
    await q.locator('[data-act=restEnd]').click(); await q.locator('#reEnd').fill('2026-12-07'); await q.locator('#reEnd').dispatchEvent('change');
    assert.match(await q.innerText('#rePrev'), /האימון הבא: פלג גוף תחתון A ביום שלישי 8\.12/);
    await q.locator('[data-act=reSave]').click(); await q.waitForSelector('text=במנוחה עד שני 7.12 כולל');
    // סיום מוקדם: ממשיכים מהאימון הבא שטרם בוצע, ביום האימון הקבוע הקרוב
    await q.locator('[data-act=restStop]').click(); assert.match(await q.innerText('.sheet'), /פלג גוף תחתון A ביום חמישי 3\.12/); await q.locator('[data-act=cfmOk]').click();
    await q.waitForSelector('#restCard', { state: 'detached' });
    assert.equal(await q.evaluate(async () => (await import('/js/store.js')).plannedFor('2026-12-03').template.name), 'פלג גוף תחתון A');
    assert.deepEqual([...p.errs, ...q.errs], []); await c.close();
  });

  await b.close(); srv.kill();
  const ok = results.filter((r) => r.ok).length; console.log(`\n${ok}/${results.length} עברו`);
  process.exit(ok === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

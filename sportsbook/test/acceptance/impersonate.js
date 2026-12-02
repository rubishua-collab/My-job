// בדיקות קבלה — כניסה לחשבון משתמש מתוך הניהול (חץ ליד ״פרטים״): הרשאות לפי העץ, אכיפה בשרת, פס ״אתה פועל כעת״,
// חזרה לאותה שורה, ריענון, מעבר מקונן, ביטול הרשאה, התנתקות, עבודה מקבילה ויומן ביקורת. כולל דפדפן אייפון.
// הרצה: node test/acceptance/impersonate.js [תיקיית צילומים]   (מאפס את orbet_test)
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import pg from 'pg';
import { totp } from '../../src/lib/crypto.js';
import { Client, adminLogin, playerLogin, startServices, waitFor, sleep, PORT, DB } from './helpers.js';

const shots = process.argv[2] || null;
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const db = new pg.Pool({ connectionString: DB });
pg.types.setTypeParser(20, Number);
const one = async (s, p) => (await db.query(s, p)).rows[0];
const results = [];
const check = (label, ok, detail = '') => ({ label, ok: !!ok, detail: String(detail ?? '') });
function record(id, name, checks) {
  const passed = checks.every((c) => c.ok);
  results.push({ id, name, passed, checks });
  console.log(`\n${passed ? '✅' : '❌'} ${id}: ${name}`);
  for (const c of checks) console.log(`   ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}
const tokenOf = (redirect) => (String(redirect || '').match(/#imp=([\w-]+)/) || [])[1];

let svc;
try {
  const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') }); await admin.connect();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='orbet_test' AND pid <> pg_backend_pid()`);
  await admin.query('DROP DATABASE IF EXISTS orbet_test'); await admin.query('CREATE DATABASE orbet_test'); await admin.end();
  execFileSync(process.execPath, ['src/db/seed.js'], { env: { ...process.env, DATABASE_URL: DB, SEED_DEMO_USERS: '0' }, stdio: 'ignore' });
  svc = startServices();
  const owner = await waitFor(async () => { try { return await adminLogin('owner', 'Owner!2345'); } catch { return null; } }, { timeout: 20000, label: 'api' });

  // עץ: owner → subA → (Rb2 → Rb2p1, Rb3 → p3, עוד סוכנים לגלילה) ; owner → subB → agB → pB
  const mk = async (actor, body) => { const r = await actor.post('/admin-api/users', body); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body; };
  const AP = { create_agents: true, max_agents: 50, create_players: true, adjust_balance: true, max_adjust_day: 9999999 };
  const subA = await mk(owner, { role: 'admin', username: 'subA', password: 'SubA!23456', perms: AP });
  const subB = await mk(owner, { role: 'admin', username: 'subB', password: 'SubB!23456', perms: AP });
  const A = await adminLogin('subA', 'SubA!23456'), B = await adminLogin('subB', 'SubB!23456');
  const GP = { create_players: true, adjust_balance: true, max_adjust_day: 9999999 };
  for (let i = 10; i < 24; i++) await mk(A, { role: 'agent', username: `Rb${i}`, password: 'Agent!23456', perms: GP });
  const rb2 = await mk(A, { role: 'agent', username: 'Rb2', password: 'Rb2!234567', perms: GP });
  const rb3 = await mk(A, { role: 'agent', username: 'Rb3', password: 'Rb3!234567', perms: GP });
  const agB = await mk(B, { role: 'agent', username: 'agB', password: 'AgB!234567', perms: GP });
  const G2 = await adminLogin('Rb2', 'Rb2!234567'), G3 = await adminLogin('Rb3', 'Rb3!234567'), GB = await adminLogin('agB', 'AgB!234567');
  const p1 = await mk(G2, { role: 'player', username: 'Rb2p1', password: 'Player!2345' });
  const p3 = await mk(G3, { role: 'player', username: 'pl3', password: 'Player!2345' });
  const pB = await mk(GB, { role: 'player', username: 'plB', password: 'Player!2345' });
  await G2.post(`/admin-api/users/${p1.id}/balance`, { amount: 500 });

  // ---------- 1. מי רשאי להיכנס למי — נאכף בשרת ----------
  {
    const st = async (c, id) => (await c.post('/admin-api/impersonate', { user_id: id })).status;
    const exit = (c) => c.post('/admin-api/impersonate/exit');
    const ownerAgent = await st(owner, rb2.id); await exit(owner);
    const ownerPlayerB = await st(owner, pB.id);
    const aDeep = await A.post('/admin-api/impersonate', { user_id: p1.id });
    const aOther = await st(A, pB.id), aPeer = await st(A, subB.id), aUp = await st(A, 1), aOtherAgent = await st(A, agB.id);
    const gOwn = await st(G2, p1.id), gOtherPlayer = await st(G2, p3.id), gPeer = await st(G2, rb3.id), gUp = await st(G2, subA.id), gSelf = await st(G2, rb2.id);
    const pl = await playerLogin('Rb2p1', 'Player!2345');
    const fromPlayer = (await pl.post('/admin-api/impersonate', { user_id: p3.id })).status;
    record('1', 'הרשאות לפי עץ המשתמשים — נבדק בשרת', [
      check('אדמין ראשי → סוכן / שחקן בענף אחר', ownerAgent === 200 && ownerPlayerB === 200),
      check('אדמין משני → שחקן תחת הסוכן שלו (שתי רמות למטה)', aDeep.status === 200 && tokenOf(aDeep.body.redirect)),
      check('אדמין משני → שחקן / סוכן / אדמין של ענף אחר — נדחה', aOther === 403 && aOtherAgent === 403 && aPeer === 403, `${aOther}/${aOtherAgent}/${aPeer}`),
      check('אדמין משני → האדמין הראשי (ממונה) — נדחה', aUp === 403),
      check('סוכן → השחקן שלו', gOwn === 200),
      check('סוכן → שחקן של סוכן אחר / סוכן מקביל / הממונה / עצמו — נדחה', gOtherPlayer === 403 && gPeer === 403 && gUp === 403 && gSelf === 400, `${gOtherPlayer}/${gPeer}/${gUp}/${gSelf}`),
      check('שחקן — אין לו מעבר (ה-API של הניהול לא זמין באתר השחקנים)', fromPlayer === 404),
    ]);
  }

  // ---------- 2. גישה ישירה ל-API בזמן שפועלים בחשבון ----------
  {
    await owner.post('/admin-api/impersonate', { user_id: rb2.id });
    const me = (await owner.get('/admin-api/me')).body;
    const tree = (await owner.get(`/admin-api/tree?parent_id=${rb2.id}`)).body;
    const foreign = await owner.get(`/admin-api/users/${pB.id}`);
    const sibling = await owner.get(`/admin-api/tree?parent_id=${rb3.id}`);
    const selfEdit = await owner.patch(`/admin-api/users/${rb2.id}`, { display_name: 'x' });
    const act = await owner.post(`/admin-api/users/${p1.id}/balance`, { amount: 10, note: 'בדיקה' });
    const log = await one(`SELECT actor_name, acting_as_name FROM audit_log WHERE action LIKE 'טעינ%' OR action LIKE '%יתרה%' ORDER BY id DESC LIMIT 1`);
    await owner.post('/admin-api/impersonate/exit');
    const back = (await owner.get('/admin-api/me')).body;
    record('2', 'בזמן פעולה בחשבון Rb2 — הנתונים וההרשאות הם של Rb2, והשרת אוכף', [
      check('השרת מחזיר את Rb2 כחשבון הפעיל, והמנהל המקורי נשמר בנפרד', me.user.username === 'Rb2' && me.impersonation?.real.username === 'owner'),
      check('רואים את השחקנים של Rb2', tree.rows?.some((r) => r.username === 'Rb2p1')),
      check('פנייה ישירה למשתמש מענף אחר — 403, גם לאדמין הראשי כשהוא בחשבון Rb2', foreign.status === 403 && sibling.status === 403, `${foreign.status}/${sibling.status}`),
      check('שינוי פרטי החשבון של Rb2 עצמו — חסום', selfEdit.status === 403),
      check('פעולה מותרת בשם Rb2 נרשמת עם המבצע האמיתי', act.status === 200 && log?.actor_name === 'owner' && log?.acting_as_name === 'Rb2', `${log?.actor_name} בשם ${log?.acting_as_name}`),
      check('״חזרה לחשבון שלי״ — חוזר לבעלים', back.user.username === 'owner' && !back.impersonation),
    ]);
  }

  // ---------- 3. שחקן: מעבר לדומיין השחקנים, קוד חד־פעמי, עבודה מקבילה, פעולות אישיות חסומות ----------
  {
    const own = await playerLogin('Rb2p1', 'Player!2345'); // השחקן עצמו, במכשיר שלו
    const r = await A.post('/admin-api/impersonate', { user_id: p1.id });
    const t = tokenOf(r.body.redirect);
    const asP = new Client('player');
    const red = await asP.post('/api/impersonate', { token: t });
    const reuse = await new Client('player').post('/api/impersonate', { token: t });
    const me = (await asP.get('/api/me')).body;
    const rg = await asP.post('/api/rg/restrict', { kind: 'timeout', days: 1 });
    const exit = await asP.post('/api/impersonate/exit');
    const after = await asP.get('/api/me');
    const ownStill = await own.get('/api/me');
    record('3', 'כניסה לחשבון שחקן (דומיין השחקנים)', [
      check('הכתובת מפנה לאתר השחקנים עם קוד בחלק ה-# (לא נשלח בכתובת לשרת)', /^http:\/\/localhost:\d+\/#imp=/.test(r.body.redirect), r.body.redirect?.replace(/#imp=.*/, '#imp=…')),
      check('הקוד מתממש פעם אחת בלבד', red.status === 200 && reuse.status === 401),
      check('אתר השחקנים מציג את Rb2p1 ואת המנהל המקורי', me.user?.username === 'Rb2p1' && me.impersonation?.real.username === 'subA'),
      check('הגבלה עצמית (משחק אחראי) — לא מבוצעת בשם השחקן', rg.status === 403),
      check('״חזרה לחשבון שלי״ — מחזיר לפאנל', exit.status === 200 && /\/#\/back$/.test(exit.body.redirect) && after.status === 401, exit.body.redirect),
      check('השחקן עצמו ממשיך לעבוד במקביל בחשבון שלו', ownStill.status === 200),
    ]);
  }

  // ---------- 4. מעבר מקונן: אדמין ראשי → אדמין משני → סוכן → שחקן, וחזרה ישירה לחשבון המקורי ----------
  {
    await owner.post('/admin-api/impersonate', { user_id: subA.id });
    await owner.post('/admin-api/impersonate', { user_id: rb2.id });
    const mid = (await owner.get('/admin-api/me')).body;
    const r = await owner.post('/admin-api/impersonate', { user_id: p1.id });
    const P = new Client('player'); await P.post('/api/impersonate', { token: tokenOf(r.body.redirect) });
    const pme = (await P.get('/api/me')).body;
    await P.post('/api/impersonate/exit');
    const fin = (await owner.get('/admin-api/me')).body;
    const imps = (await db.query(`SELECT target_id, via_id, end_reason FROM impersonations WHERE real_user_id=1 ORDER BY id DESC LIMIT 3`)).rows;
    record('4', 'מעבר מקונן וחזרה ישירה לחשבון המקורי', [
      check('בשלב הביניים: פועלים כ-Rb2, המקורי owner', mid.user.username === 'Rb2' && mid.impersonation.real.username === 'owner'),
      check('בחשבון השחקן: המנהל המקורי עדיין owner', pme.impersonation?.real.username === 'owner'),
      check('״חזרה לחשבון שלי״ מהשחקן — ישר ל-owner (לא ל-Rb2)', fin.user.username === 'owner' && !fin.impersonation),
      check('כל שלב נשמר עם החשבון שממנו עבר', imps.length === 3 && imps.every((x) => x.end_reason), imps.map((x) => x.end_reason).join(' | ')),
    ]);
  }

  // ---------- 5. ביטול הרשאה והתנתקות מסיימים את הגישה הזמנית ----------
  {
    await A.post('/admin-api/impersonate', { user_id: rb2.id });
    const r = await A.post('/admin-api/impersonate', { user_id: p1.id });
    const P = new Client('player'); await P.post('/api/impersonate', { token: tokenOf(r.body.redirect) });
    const before = (await P.get('/api/me')).status;
    await owner.patch(`/admin-api/users/${subA.id}`, { perms: { login_as: false } });
    const aMe = (await A.get('/admin-api/me')).body;
    const pAfter = (await P.get('/api/me')).status;
    const blocked = (await A.post('/admin-api/impersonate', { user_id: rb2.id })).status;
    await owner.patch(`/admin-api/users/${subA.id}`, { perms: { login_as: true } });
    // התנתקות
    const r2 = await A.post('/admin-api/impersonate', { user_id: p1.id });
    const P2 = new Client('player'); await P2.post('/api/impersonate', { token: tokenOf(r2.body.redirect) });
    const ok2 = (await P2.get('/api/me')).status;
    await A.post('/admin-api/logout');
    const gone = (await P2.get('/api/me')).status;
    const reasons = (await db.query(`SELECT DISTINCT end_reason FROM impersonations WHERE real_user_id=$1 AND end_reason IS NOT NULL`, [subA.id])).rows.map((x) => x.end_reason);
    record('5', 'ביטול ההרשאה או התנתקות המנהל — הגישה הזמנית נגמרת מיד', [
      check('ביטול ״כניסה לחשבונות״ → הבקשה הבאה חוזרת לחשבון המקורי עם הודעה', before === 200 && aMe.user.username === 'subA' && !aMe.impersonation && aMe.imp_ended, aMe.imp_ended),
      check('ההפעלה בחשבון השחקן שנפתחה ממנו — נסגרה', pAfter === 401),
      check('ניסיון כניסה חדש בלי ההרשאה — 403', blocked === 403),
      check('התנתקות המנהל → החשבון הזמני באתר השחקנים נסגר', ok2 === 200 && gone === 401),
      check('הסיבות נשמרו', reasons.length >= 2, reasons.join(' | ')),
    ]);
  }

  // ---------- 6. יומן ניהול ----------
  {
    const rows = (await db.query(`SELECT action, actor_name, acting_as_name, target_name FROM audit_log WHERE action IN ('כניסה לחשבון','כניסה לחשבון שחקן','יציאה מחשבון','יציאה מחשבון שחקן') OR acting_as_name IS NOT NULL ORDER BY id`)).rows;
    // גישות שהתחילו בפועל (בפאנל, או שקוד הכניסה לאתר השחקנים מומש)
    const imps = await one(`SELECT count(*)::int n, count(*) FILTER (WHERE ended_at IS NOT NULL)::int ended, sum(actions)::int actions FROM impersonations
      WHERE surface='admin' OR id IN (SELECT imp_id FROM impersonation_tokens WHERE used_at IS NOT NULL)`);
    record('6', 'יומן הניהול: מי נכנס לאיזה חשבון, מתי נכנס ויצא, ומה עשה בשמו', [
      check('כניסות ויציאות נרשמו עם המנהל והיעד', rows.some((r) => r.action === 'כניסה לחשבון' && r.actor_name === 'owner' && r.target_name === 'Rb2') && rows.some((r) => r.action.startsWith('יציאה')), `${rows.length} רשומות`),
      check('פעולות בשם החשבון נרשמו עם שתי הזהויות', rows.some((r) => r.acting_as_name === 'Rb2' && r.actor_name === 'owner')),
      check('לכל גישה זמנית יש זמן התחלה וסיום, ומונה פעולות', imps.n > 0 && imps.ended === imps.n && imps.actions >= 1, `${imps.ended}/${imps.n} הסתיימו · ${imps.actions} פעולות`),
    ]);
  }

  // ---------- 7. אייפון: לחיצה אחת על החץ ליד Rb2, ריענון, וחזרה לאותה שורה ----------
  {
    const b = await chromium.launch();
    const ctx = await b.newContext({ ...devices['iPhone 13'] });
    const pg2 = await ctx.newPage();
    const errs = []; pg2.on('pageerror', (e) => errs.push(e.message));
    await pg2.goto(`http://admin.localhost:${PORT}/`);
    await pg2.fill('#u', 'owner'); await pg2.fill('#p', 'Owner!2345'); await pg2.click('button');
    await pg2.waitForSelector('#c'); await sleep(1100);
    const sec = (await db.query(`SELECT totp_secret FROM users WHERE username='owner'`)).rows[0].totp_secret;
    await pg2.fill('#c', totp(sec)); await pg2.click('button'); await pg2.waitForSelector('#nav', { state: 'attached' });
    const listHash = `#/tree?parent_id=${subA.id}&from=2026-11-01&to=2026-11-30`;
    await pg2.goto(`http://admin.localhost:${PORT}/${listHash}`); await pg2.waitForSelector(`tr[data-uid="${rb2.id}"]`);
    await pg2.evaluate(() => scrollTo(0, 400)); await sleep(300);
    const sy0 = await pg2.evaluate(() => scrollY);
    const btn = pg2.locator(`[data-enter="${rb2.id}"]`);
    const label = await btn.getAttribute('aria-label');
    await btn.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest' })); await sleep(200); const box = await btn.boundingBox();
    const sy1 = await pg2.evaluate(() => scrollY);
    if (shots) await pg2.screenshot({ path: `${shots}/imp-1-list-mobile.png` });
    await btn.tap();
    await pg2.waitForSelector('.imp-bar'); await pg2.waitForSelector('main table');
    const bar = await pg2.textContent('.imp-bar');
    const heading = await pg2.textContent('.page-h h1');
    if (shots) await pg2.screenshot({ path: `${shots}/imp-2-in-rb2-mobile.png` });
    await pg2.reload(); await pg2.waitForSelector('.imp-bar');
    const barReload = await pg2.textContent('.imp-bar');
    await pg2.tap('#impBack');
    await pg2.waitForSelector(`tr[data-uid="${rb2.id}"].row-flash`, { timeout: 8000 });
    await sleep(400);
    const hashBack = await pg2.evaluate(() => location.hash);
    const syBack = await pg2.evaluate(() => scrollY);
    const noBar = await pg2.$('.imp-bar');
    const period = await pg2.inputValue('#pf');
    if (shots) await pg2.screenshot({ path: `${shots}/imp-3-back-mobile.png` });
    // אותו דבר דרך שחקן (דומיין אחר) מתוך החשבון של Rb2
    const tapC = async (sel) => { const l = pg2.locator(sel); await l.evaluate((e) => e.scrollIntoView({ block: 'center', inline: 'nearest' })); await sleep(200); await l.tap(); };
    await tapC(`[data-enter="${rb2.id}"]`); await pg2.waitForSelector('.imp-bar');
    await tapC(`[data-enter="${p1.id}"]`);
    await pg2.waitForURL(/^http:\/\/localhost:\d+\/#\//, { timeout: 8000 }); await pg2.waitForSelector(".topbar .imp-bar"); await sleep(500);
    const playerBar = await pg2.textContent('.imp-bar');
    if (shots) await pg2.screenshot({ path: `${shots}/imp-4-in-player-mobile.png` });
    await pg2.reload(); await pg2.waitForSelector('.imp-bar');
    const playerReload = await pg2.textContent('.imp-bar');
    await pg2.tap('#impBack');
    await pg2.waitForURL(/admin\.localhost/, { timeout: 8000 });
    await pg2.waitForSelector(`tr[data-uid="${rb2.id}"].row-flash`, { timeout: 8000 });
    const hashBack2 = await pg2.evaluate(() => location.hash);
    await b.close();
    record('7', 'אייפון: חץ ליד Rb2 → החשבון של Rb2; ריענון שומר; חזרה לאותה שורה', [
      check('כפתור נפרד עם התווית ״כניסה לחשבון Rb2״', label === 'כניסה לחשבון Rb2'),
      check('גודל מתאים לאצבע (לפחות 44×44)', box && box.width >= 44 && box.height >= 44, box ? `${Math.round(box.width)}×${Math.round(box.height)}` : ''),
      check('לחיצה אחת → מסך הבית של Rb2 (השחקנים שלו), עם פס ״אתה פועל כעת בחשבון Rb2״', bar.includes('אתה פועל כעת בחשבון Rb2') && heading.includes('Rb2'), heading.trim()),
      check('ריענון הדף — עדיין בחשבון Rb2', barReload.includes('Rb2')),
      check('״חזרה לחשבון שלי״ → אותה רשימה עם אותו טווח תאריכים', hashBack === listHash && period === '2026-11-01' && !noBar, hashBack),
      check('אותה שורה מודגשת ואותו מיקום גלילה', Math.abs(syBack - sy1) < 80, `גלילה לפני ${sy1} (${sy0}) · אחרי ${syBack}`),
      check('מעבר מקונן לשחקן (דומיין השחקנים) עם פס, ונשמר בריענון', playerBar.includes('Rb2p1') && playerReload.includes('Rb2p1')),
      check('חזרה מהשחקן → ישר לחשבון המקורי, לאותה רשימה ושורה', hashBack2 === listHash),
      check('בלי שגיאות בדפדפן', !errs.length, errs.join(' | ')),
    ]);
  }
} catch (e) {
  console.error('\nשגיאה בהרצה:', e);
  console.error(svc?.logs.slice(-30).join(''));
  results.push({ id: 'X', name: 'הרצה', passed: false, checks: [check(e.message, false)] });
} finally {
  svc?.stop(); await db.end();
  console.log('\n=== סיכום ===');
  for (const r of results) console.log(`${r.passed ? 'עבר ' : 'נכשל'} | ${r.id} | ${r.name} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length}`);
  process.exitCode = results.every((r) => r.passed) ? 0 : 1;
  setTimeout(() => process.exit(process.exitCode), 500);
}

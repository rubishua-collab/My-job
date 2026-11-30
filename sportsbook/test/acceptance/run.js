// בדיקות קבלה 1–7 (סעיף 8 באפיון). מריץ שירותים אמיתיים (קליטה + API) מול PostgreSQL, דפדפן אייפון ודפדפן מחשב.
// הרצה: npm run acceptance   (מאפס את מסד הבדיקות orbet_test)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import pg from 'pg';
import { Client, adminLogin, playerLogin, startServices, sleep, waitFor, pct, PORT, DB } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const db = new pg.Pool({ connectionString: DB });
pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, Number);
const q = async (s, p) => (await db.query(s, p)).rows;

const results = [];
function record(id, name, checks, measured, dependsOnCommercial) {
  const passed = checks.every((c) => c.ok);
  results.push({ id, name, passed, checks, measured, dependsOnCommercial });
  console.log(`\n${passed ? '✅' : '❌'} בדיקה ${id}: ${name}`);
  for (const c of checks) console.log(`   ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}
const check = (label, ok, detail = '') => ({ label, ok: !!ok, detail: String(detail) });

// ---------- הכנה ----------
async function resetDb() {
  const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await admin.connect();
  const name = DB.split('/').pop();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [name]);
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['src/db/seed.js'], { env: { ...process.env, DATABASE_URL: DB, SEED_DEMO_USERS: '0', APP_MODE: 'demo' }, stdio: 'inherit' });
}

async function demo(owner, cmd, args = {}) {
  const r = await owner.post(`/admin-api/demo/${cmd}`, args);
  if (r.status !== 200 || r.body.result?.error || r.body.result?.pending) throw new Error(`demo ${cmd}: ${JSON.stringify(r.body)}`);
  return r.body.result;
}
async function barca(player) {
  const live = (await player.get('/api/live')).body;
  const m = live.filter((x) => x.home_he === 'ברצלונה' && x.status === 'live').sort((a, b) => b.id - a.id)[0];
  return (await player.get(`/api/match/${m.id}`)).body;
}
async function outcome(player, matchId, mkKey = '1x2', oKey = '1') {
  const m = (await player.get(`/api/match/${matchId}`)).body;
  const mk = m.markets.find((x) => x.key === mkKey);
  const o = mk.outcomes.find((x) => x.key === oKey);
  return { m, mk, o };
}
const place = (player, sel, stake = 1000, idem = `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`, kind = 'single', opts) =>
  player.post('/api/tickets', { idem_key: idem, stake, kind, selections: Array.isArray(sel) ? sel : [sel] }, opts);
const selOf = (o) => ({ outcome_id: o.id, odds: o.odds, v: o.v });
async function marketStatus(matchId, key = '1x2') { return (await q(`SELECT status, hold_bet_stop, hold_score, hold_feed, hold_provider FROM markets WHERE match_id=$1 AND key=$2`, [matchId, key]))[0]; }

async function freshBarca(owner, player) {
  const r = await demo(owner, 'reset_barca');
  return waitFor(async () => {
    const row = (await q('SELECT id FROM matches WHERE ld_id=$1', [r.ld_id]))[0];
    if (!row) return null;
    const b = (await player.get(`/api/match/${row.id}`)).body;
    const mk = b?.markets?.find((x) => x.key === '1x2');
    return mk?.status === 'active' ? b : null;
  }, { label: 'barca active', timeout: 8000 });
}

// ---------- ריצה ----------
async function main() {
  console.log('איפוס מסד הבדיקות ו־הפעלת שירות קליטה + שרת API…');
  await resetDb();
  const svc = startServices();
  const browser = await chromium.launch();
  try {
    await waitFor(async () => (await new Client().get('/healthz').catch(() => ({}))).status === 200, { timeout: 20000, label: 'api' });
    await waitFor(async () => (await q(`SELECT count(*)::int n FROM feed_status WHERE state='up'`))[0].n === 2, { timeout: 20000, label: 'feeds up' });
    const owner = await adminLogin('owner', 'Owner!2345');

    // ===================== בדיקה 1: הרשאות =====================
    {
      const C = [];
      const mk = async (actor, body) => { const r = await actor.post('/admin-api/users', body); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body; };
      const aA = await mk(owner, { role: 'admin', username: 'adminA', password: 'AdminA!2345', display_name: 'אדמין א', perms: { create_agents: true, create_players: true, adjust_balance: true, max_adjust_day: 10000000, suspend_users: true, export_reports: true } });
      const aB = await mk(owner, { role: 'admin', username: 'adminB', password: 'AdminB!2345', display_name: 'אדמין ב', perms: { create_agents: true, create_players: true, adjust_balance: true, max_adjust_day: 10000000, suspend_users: true, export_reports: true } });
      const adminA = await adminLogin('adminA', 'AdminA!2345'); const adminB = await adminLogin('adminB', 'AdminB!2345');
      const gA = await mk(adminA, { role: 'agent', username: 'agentA', password: 'AgentA!2345', perms: { create_players: true, adjust_balance: true, max_adjust_day: 5000000, export_reports: false } });
      const gB = await mk(adminB, { role: 'agent', username: 'agentB', password: 'AgentB!2345', perms: { create_players: true, adjust_balance: true, max_adjust_day: 5000000 } });
      const agentA = await adminLogin('agentA', 'AgentA!2345'); const agentB = await adminLogin('agentB', 'AgentB!2345');
      const pA = await mk(agentA, { role: 'player', username: 'playerA', password: 'PlayerA!2345', profile: { full_name: 'ישראל ישראלי', id_number: '012345678' } });
      const pB = await mk(agentB, { role: 'player', username: 'playerB', password: 'PlayerB!2345', profile: { full_name: 'משה כהן', id_number: '087654321' } });
      await agentA.post(`/admin-api/users/${pA.id}/balance`, { amount: 5000, note: 'בדיקה' });
      await agentB.post(`/admin-api/users/${pB.id}/balance`, { amount: 5000, note: 'בדיקה' });
      const playerA = await playerLogin('playerA', 'PlayerA!2345'); const playerB = await playerLogin('playerB', 'PlayerB!2345');
      Object.assign(globalThis, { adminA, adminB, agentA, agentB, playerA, playerB, ids: { aA, aB, gA, gB, pA, pB } });

      // טופס לכל שחקן — כדי לבדוק קישור ישיר לטופס
      const b0 = await barca(playerA);
      const o0 = b0.markets.find((x) => x.key === '1x2').outcomes.find((x) => x.key === 'X');
      const tA = (await place(playerA, selOf(o0), 1000)).body.ticket; const tB = (await place(playerB, selOf(o0), 1000)).body.ticket;

      const ownerTree = (await owner.get('/admin-api/tree')).body.rows.map((r) => r.username);
      C.push(check('האדמין הראשי רואה את שני האדמינים המשניים', ownerTree.includes('adminA') && ownerTree.includes('adminB'), ownerTree.join(', ')));
      const ownerA = (await owner.get(`/admin-api/tree?parent_id=${aA.id}`)).body.rows.map((r) => r.username);
      const ownerGB = (await owner.get(`/admin-api/tree?parent_id=${gB.id}`)).body.rows.map((r) => r.username);
      C.push(check('לחיצה על אדמין מציגה את הסוכן שלו; לחיצה על סוכן — את השחקן שלו', ownerA.includes('agentA') && ownerGB.includes('playerB'), `${ownerA} | ${ownerGB}`));
      const ownerRep = (await owner.get('/admin-api/reports?group=player')).body.rows.map((r) => r.name);
      C.push(check('האדמין הראשי רואה בדוח את שני השחקנים', ownerRep.includes('playerA') && ownerRep.includes('playerB'), ownerRep.join(', ')));
      const agTree = (await agentA.get('/admin-api/tree')).body.rows.map((r) => r.username);
      C.push(check('סוכן א׳ רואה רק את השחקן שלו', agTree.length === 1 && agTree[0] === 'playerA', agTree.join(', ')));
      const agBTree = (await agentB.get('/admin-api/tree')).body.rows.map((r) => r.username);
      C.push(check('סוכן ב׳ רואה רק את השחקן שלו', agBTree.length === 1 && agBTree[0] === 'playerB', agBTree.join(', ')));
      const direct = await Promise.all([agentA.get(`/admin-api/users/${pB.id}`), agentA.get(`/admin-api/users/${pB.id}/tickets`), agentA.get(`/admin-api/users/${pB.id}/transactions`), agentA.get(`/admin-api/tickets/${tB.id}`), agentA.get(`/admin-api/tree?parent_id=${gB.id}`), adminA.get(`/admin-api/users/${gB.id}`), adminA.get(`/admin-api/tickets/${tB.id}`)]);
      C.push(check('קישור ישיר לשחקן/טופס/תנועות של סוכן אחר — נחסם (403)', direct.every((r) => r.status === 403), direct.map((r) => r.status).join(',')));
      const own = await agentA.get(`/admin-api/tickets/${tA.id}`);
      C.push(check('קישור ישיר לטופס של השחקן שלו — מותר', own.status === 200));
      const csvDenied = await agentA.get('/admin-api/reports.csv?group=player');
      C.push(check('ייצוא דוח בלי הרשאה — נחסם', csvDenied.status === 403, csvDenied.status));
      await adminA.patch(`/admin-api/users/${gA.id}`, { perms: { export_reports: true } });
      const csv = await agentA.get('/admin-api/reports.csv?group=player');
      C.push(check('דוח להורדה של סוכן א׳ כולל רק את playerA', csv.status === 200 && String(csv.body).includes('playerA') && !String(csv.body).includes('playerB'), `status ${csv.status}`));
      const det = await agentA.get(`/admin-api/reports/detail?metric=stakes&under=${pB.id}`);
      C.push(check('פירוט דוח עבור שחקן של סוכן אחר — נחסם', det.status === 403, det.status));
      const pii = (await agentA.get(`/admin-api/users/${pA.id}`)).body.profile;
      const piiOwner = (await owner.get(`/admin-api/users/${pA.id}`)).body.profile;
      C.push(check('פרטי זיהוי מוסתרים לסוכן בלי הרשאה, גלויים לאדמין הראשי', pii.pii_masked && !String(pii.id_number).includes('012345') && piiOwner.id_number === '012345678', `${pii.id_number} / ${piiOwner.id_number}`));
      // עדכונים חיים
      const wsAgentA = await agentA.ws(); const wsPlayerA = await playerA.ws(); const wsOwner = await owner.ws();
      let anonRejected = false; try { await new Client('player').ws(); } catch (e) { anonRejected = e.status === 401; }
      let playerOnAdmin = false; try { const pc = new Client('admin'); pc.cookies = playerA.cookies; await pc.ws(); } catch (e) { playerOnAdmin = e.status === 401; }
      await agentB.post(`/admin-api/users/${pB.id}/balance`, { amount: 1, note: 'ws-b' });
      await agentA.post(`/admin-api/users/${pA.id}/balance`, { amount: 1, note: 'ws-a' });
      await sleep(600);
      const balA = (ws) => ws.msgs.filter((m) => m.t === 'balance').map((m) => m.user_id);
      C.push(check('חיבור חי של סוכן א׳ מקבל עדכון של playerA ולא של playerB', balA(wsAgentA).includes(pA.id) && !balA(wsAgentA).includes(pB.id), balA(wsAgentA).join(',')));
      C.push(check('חיבור חי של playerA לא מקבל עדכוני יתרה של שחקן אחר', !balA(wsPlayerA).includes(pB.id) && balA(wsPlayerA).includes(pA.id)));
      C.push(check('האדמין הראשי מקבל עדכונים של שני השחקנים', balA(wsOwner).includes(pA.id) && balA(wsOwner).includes(pB.id)));
      C.push(check('חיבור חי בלי התחברות / עם עוגיית שחקן בדומיין הניהול — נדחה (401)', anonRejected && playerOnAdmin));
      const plOnAdmin = await new Client('admin').post('/admin-api/login', { username: 'playerA', password: 'PlayerA!2345' });
      const adminApiOnPlayer = await playerA.get('/admin-api/tree');
      C.push(check('שחקן לא נכנס לפאנל, וממשק הניהול לא נגיש מהדומיין הראשי', plOnAdmin.status === 401 && adminApiOnPlayer.status === 404, `${plOnAdmin.status}/${adminApiOnPlayer.status}`));
      const noMfa = new Client('admin'); await noMfa.post('/admin-api/login', { username: 'adminA', password: 'AdminA!2345' });
      const noMfaTree = await noMfa.get('/admin-api/tree');
      C.push(check('בלי אימות דו־שלבי אין גישה לנתונים', noMfaTree.status === 401 && noMfaTree.body.error.code === 'MFA_REQUIRED'));
      const aud = await q(`SELECT count(*)::int n FROM audit_log WHERE action LIKE 'פתיחת%' OR action LIKE 'טעינת%' OR action='עדכון משתמש'`);
      const audRow = (await q(`SELECT * FROM audit_log WHERE action='עדכון משתמש' ORDER BY id DESC LIMIT 1`))[0];
      C.push(check('יומן ביקורת: מבצע, שעה, חשבון מושפע, לפני ואחרי', aud[0].n >= 8 && audRow?.actor_name === 'adminA' && audRow?.target_name === 'agentA' && audRow.before && audRow.after, `${aud[0].n} רשומות`));
      for (const w of [wsAgentA, wsPlayerA, wsOwner]) w.close();
      record(1, 'הרשאות', C, `2 אדמינים, 2 סוכנים, 2 שחקנים; ${C.filter((c) => c.ok).length}/${C.length} בדיקות`, false);
    }

    const { owner: _o } = { owner };
    const { adminA, agentA, playerA, playerB, ids } = globalThis;

    // ===================== בדיקה 2: מהירות הלייב =====================
    let iphone, desktop;
    {
      const C = [];
      await freshBarca(owner, playerA);
      const b = await barca(playerA);
      // שני מכשירים: אייפון ברשימת הלייב, מחשב בעמוד המשחק
      iphone = await browser.newContext({ ...devices['iPhone 14'] });
      desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const login = async (ctx, url) => { const p = await ctx.newPage(); await p.goto(`http://localhost:${PORT}/`); await p.fill('#u', 'playerA'); await p.fill('#p', 'PlayerA!2345'); await p.click('button[type=submit]'); await p.waitForSelector('.sport-tabs'); await p.goto(url); return p; };
      const pi = await login(iphone, `http://localhost:${PORT}/#/live`);
      const pd = await login(desktop, `http://localhost:${PORT}/#/match/${b.id}`);
      await pi.waitForSelector(`.match[data-mid="${b.id}"]`); await pd.waitForSelector('.sb-score');
      await sleep(1500);
      // עומס בדיקה: 300 חיבורים חיים במקביל
      const LOAD = Number(process.env.LOAD_CLIENTS || 300);
      const sessions = await Promise.all(Array.from({ length: 10 }, () => playerLogin('playerB', 'PlayerB!2345')));
      const loadWs = [];
      for (let i = 0; i < LOAD; i++) { const w = await sessions[i % 10].ws(); w.send(JSON.stringify({ op: 'sub', topics: ['live'] })); loadWs.push(w); }
      await sleep(500);
      await pi.evaluate(() => { window.__lat.length = 0; }); await pd.evaluate(() => { window.__lat.length = 0; });
      const t0 = Date.now();
      const N = Number(process.env.GOALS || 20);
      let goals = 0;
      for (let i = 0; i < N; i++) {
        await demo(owner, 'goal', { team: i % 2 ? 'away' : 'home', order: 'goal_first', reopen_ms: 700, stale_odds: true });
        goals++;
        await sleep(1200);
        if (i % 2 === 1) { await demo(owner, 'disallow'); await sleep(900); }
      }
      await sleep(1500);
      const latI = await pi.evaluate(() => window.__lat.slice());
      const latD = await pd.evaluate(() => window.__lat.slice());
      const goalI = latI.filter((x) => x.topic === 'goal' && x.id === b.id).map((x) => x.ms);
      const goalD = latD.filter((x) => x.topic === 'goal' && x.id === b.id).map((x) => x.ms);
      const allI = latI.map((x) => x.ms), allD = latD.map((x) => x.ms);
      // זמן קבלה בחיבורי העומס (מהשרת עד קבלת ההודעה בלקוח, אותו שעון)
      const loadLat = loadWs.flatMap((w) => w.msgs.filter((m) => m.t_recv && m._at > t0).map((m) => m._at - m.t_recv));
      const prov = await q(`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) p50, percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) p95, count(*)::int n FROM latency_samples WHERE kind='provider_to_server' AND at > to_timestamp($1/1000.0)`, [t0]);
      // התצוגה: ״שער לברצלונה, דקה N״ מופיע בלי רענון, והתוצאה ליד הקבוצה הנכונה
      await demo(owner, 'goal', { team: 'home', order: 'goal_first', reopen_ms: 700 });
      const txtI = await pi.waitForSelector('.toast.goal', { timeout: 3000 }).then((e) => e.textContent()).catch(() => '');
      const txtD = await pd.waitForSelector('.toast.goal', { timeout: 3000 }).then((e) => e.textContent()).catch(() => '');
      await sleep(400);
      const dbm = (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score;
      const homeCellI = await pi.$eval(`.match[data-mid="${b.id}"] .m-team:first-child .sc`, (e) => e.textContent.trim()).catch(() => '?');
      const sbD = await pd.$eval('.sb-score', (e) => e.textContent.trim());
      const p95I = pct(goalI.length >= 5 ? goalI : allI, 95), p95D = pct(goalD.length >= 5 ? goalD : allD, 95);
      C.push(check('ההודעה ״שער לברצלונה, דקה …״ הופיעה בלי רענון באייפון ובמחשב', /(שער לברצלונה|השער \S+ של ברצלונה|שער מס׳ \d+ של ברצלונה), דקה \d+/.test(txtI) && /(שער לברצלונה|השער \S+ של ברצלונה|שער מס׳ \d+ של ברצלונה), דקה \d+/.test(txtD), `${txtI.slice(0, 30)} | ${txtD.slice(0, 30)}`));
      C.push(check('התוצאה עודכנה ליד הקבוצה הנכונה (אייפון: רשימת לייב; מחשב: עמוד משחק)', String(homeCellI) === String(dbm.home) && sbD.replace(/\s/g, '') === `${dbm.home}–${dbm.away}`, `DB ${dbm.home}-${dbm.away}, iPhone ${homeCellI}, desktop ${sbD}`));
      C.push(check(`אייפון: 95% מעדכוני השער מוצגים תוך שנייה (p95=${Math.round(p95I)}ms, n=${goalI.length})`, p95I <= 1000));
      C.push(check(`מחשב: 95% מעדכוני השער מוצגים תוך שנייה (p95=${Math.round(p95D)}ms, n=${goalD.length})`, p95D <= 1000));
      C.push(check(`כל עדכוני הלייב (שער, יחסים, השהיה) — אייפון p95=${Math.round(pct(allI, 95))}ms (n=${allI.length}), מחשב p95=${Math.round(pct(allD, 95))}ms (n=${allD.length})`, pct(allI, 95) <= 1000 && pct(allD, 95) <= 1000));
      C.push(check(`עומס: ${LOAD} חיבורים חיים נוספים — p95 קבלה ${Math.round(pct(loadLat, 95))}ms (n=${loadLat.length})`, pct(loadLat, 95) <= 1000));
      record(2, 'מהירות הלייב', C, {
        load_clients: LOAD, goals_sent: goals,
        iphone: { goal_p50: pct(goalI, 50), goal_p95: p95I, all_p95: pct(allI, 95), n: allI.length },
        desktop: { goal_p50: pct(goalD, 50), goal_p95: p95D, all_p95: pct(allD, 95), n: allD.length },
        load_ws_p95: pct(loadLat, 95), load_ws_n: loadLat.length,
        provider_to_server_demo: prov[0],
      }, true);
      for (const w of loadWs) w.close();
      globalThis.pages = { pi, pd };
    }

    // ===================== בדיקה 3: עצירת שוק =====================
    {
      const C = [];
      const { pd } = globalThis.pages;
      let b = await freshBarca(owner, playerA);
      const before = async () => (await q(`SELECT (SELECT count(*)::int FROM tickets WHERE user_id=$1) t, (SELECT count(*)::int FROM transactions WHERE user_id=$1 AND type='stake') s, (SELECT balance FROM users WHERE id=$1) bal`, [ids.pA.id]))[0];
      // בחירה בטופס פתוח (במחשב)
      await pd.goto(`http://localhost:${PORT}/#/match/${b.id}`); await pd.waitForSelector('.sb-score');
      const { o } = await outcome(playerA, b.id);
      await pd.click(`.odd[data-o="${o.id}"]`); await pd.fill('#slipCol #stake', '10');
      const s0 = await before();
      // (א) עצירת שוק בלבד
      await demo(owner, 'bet_stop', {});
      const stopAt = Date.now();
      await waitFor(async () => (await marketStatus(b.id)).status === 'suspended', { label: 'stop' });
      const stopEffective = Date.now();
      await pd.waitForSelector('#slipCol .sel-item.blocked', { timeout: 3000 });
      const btnDisabled = await pd.$eval('#slipCol #placeBtn', (e) => e.disabled);
      const tries = await Promise.all(Array.from({ length: 20 }, () => place(playerA, selOf(o), 1000)));
      const s1 = await before();
      C.push(check('אחרי עצירה: הבחירה בטופס הפתוח מסומנת מושהית וכפתור השליחה חסום', btnDisabled));
      C.push(check(`20 ניסיונות שליחה ישירים לשרת אחרי העצירה — 0 טפסים, 0 חיובים`, tries.every((r) => r.status === 409 && r.body.error.code === 'SELECTION_BLOCKED') && s1.t === s0.t && s1.s === s0.s && s1.bal === s0.bal, `נדחו ${tries.filter((r) => r.status === 409).length}/20 · עצירה בתוקף תוך ${stopEffective - stopAt}ms`));
      await demo(owner, 'reopen');
      await waitFor(async () => (await marketStatus(b.id)).status === 'active', { label: 'reopen' });
      // (ב) שער לפני הוראת העצירה: היחסים הישנים לא פותחים את השוק
      b = await freshBarca(owner, playerA);
      let { o: o2 } = await outcome(playerA, b.id);
      const s2 = await before();
      const g = demo(owner, 'goal', { team: 'home', order: 'goal_first', reopen_ms: null, stale_odds: true });
      await waitFor(async () => (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score.home === 1, { label: 'goal applied', every: 5 });
      const rGoal = await place(playerA, selOf(o2), 1000);
      await g; await sleep(150); // יחסים ישנים (לפי 0–0) הגיעו אחרי השער
      const stale = await marketStatus(b.id);
      const rStale = await place(playerA, selOf(o2), 1000);
      await sleep(300); // הוראת העצירה הגיעה
      const rStop = await place(playerA, selOf(o2), 1000);
      const s3 = await before();
      C.push(check('שער לפני העצירה: השוק מושהה מרגע קבלת השער', rGoal.status === 409, rGoal.body?.error?.message));
      C.push(check('יחסים ישנים (לפי התוצאה הקודמת) לא פותחים את השוק', stale.status === 'suspended' && stale.hold_score && rStale.status === 409, JSON.stringify(stale)));
      C.push(check('אחרי הוראת העצירה — עדיין חסום; 0 טפסים ו־0 חיובים בכל החלון', rStop.status === 409 && s3.t === s2.t && s3.s === s2.s));
      await demo(owner, 'reopen');
      await waitFor(async () => (await marketStatus(b.id)).status === 'active', { label: 'reopen synced' });
      ({ o: o2 } = await outcome(playerA, b.id));
      const rOk = await place(playerA, selOf(o2), 1000);
      C.push(check('פתיחה מחדש רק אחרי יחסים מסונכרנים מהספק — ואז טופס מתקבל', rOk.status === 200, rOk.status));
      // (ג) סדר הפוך: עצירה לפני השער
      b = await freshBarca(owner, playerA);
      let { o: o3 } = await outcome(playerA, b.id);
      const s4 = await before();
      const g2 = demo(owner, 'goal', { team: 'home', order: 'stop_first', reopen_ms: null });
      await waitFor(async () => (await marketStatus(b.id)).hold_bet_stop, { label: 'stop first', every: 5 });
      const rA = await place(playerA, selOf(o3), 1000);
      await g2; await waitFor(async () => (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score.home === 1, { label: 'goal after stop' });
      const rB = await place(playerA, selOf(o3), 1000);
      const s5 = await before();
      C.push(check('עצירה לפני השער: חסום לפני השער ואחריו; 0 טפסים ו־0 חיובים', rA.status === 409 && rB.status === 409 && s5.t === s4.t && s5.s === s4.s));
      await demo(owner, 'reopen');
      await waitFor(async () => (await marketStatus(b.id)).status === 'active', { label: 'reopen 2' });
      // (ד) מרוץ: 40 טפסים במקביל לעצירה — אף טופס לא התקבל אחרי שהעצירה נכנסה לתוקף
      ({ o: o3 } = await outcome(playerA, b.id));
      await adminA.post(`/admin-api/users/${ids.pA.id}/balance`, { amount: 2000 });
      const race = Array.from({ length: 40 }, (_, i) => sleep(i * 5).then(() => place(playerA, selOf(o3), 100)));
      await sleep(60);
      await demo(owner, 'bet_stop', {});
      const raceRes = await Promise.all(race);
      const stopRow = (await q(`SELECT updated_at FROM markets WHERE match_id=$1 AND key='1x2'`, [b.id]))[0];
      const acceptedAfter = await q(`SELECT t.created_at FROM tickets t JOIN ticket_selections s ON s.ticket_id=t.id WHERE s.market_id=(SELECT id FROM markets WHERE match_id=$1 AND key='1x2') AND t.created_at > $2`, [b.id, stopRow.updated_at]);
      C.push(check(`מרוץ: ${raceRes.filter((r) => r.status === 200).length} התקבלו לפני העצירה, ${raceRes.filter((r) => r.status === 409).length} נדחו; 0 התקבלו אחרי שהעצירה נרשמה בשרת`, acceptedAfter.length === 0));
      await pd.evaluate(() => localStorage.removeItem('ob_slip'));
      record(3, 'עצירת שוק', C, 'אפס טפסים ואפס חיובים אחרי עצירה, בשני סדרי ההגעה', false);
    }

    // ===================== בדיקה 4: תיקון וניתוק =====================
    {
      const C = [];
      const { pi, pd } = globalThis.pages;
      const b = await freshBarca(owner, playerA);
      await pi.goto(`http://localhost:${PORT}/#/match/${b.id}`); await pd.goto(`http://localhost:${PORT}/#/match/${b.id}`);
      await pi.waitForSelector('.sb-score'); await pd.waitForSelector('.sb-score');
      const statsBefore = (await q(`SELECT value FROM settings WHERE key='ingest_heartbeat'`))[0].value.stats;
      await demo(owner, 'goal', { team: 'home', order: 'goal_first', reopen_ms: 600, stale_odds: false });
      await waitFor(async () => (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score.home === 1, { label: 'goal' });
      await demo(owner, 'duplicate'); await demo(owner, 'duplicate');
      await sleep(800);
      const sc1 = (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score;
      const goalsN = (await q(`SELECT count(*)::int n FROM match_events WHERE match_id=$1 AND type='goal'`, [b.id]))[0].n;
      const sI1 = await pi.$eval('.sb-score', (e) => e.textContent.trim()); const sD1 = await pd.$eval('.sb-score', (e) => e.textContent.trim());
      C.push(check('אותו אירוע שער נשלח 3 פעמים — נספר פעם אחת', sc1.home === 1 && goalsN === 1 && sI1 === '1–0' && sD1 === '1–0', `DB ${sc1.home}-${sc1.away}, אירועים ${goalsN}, אייפון ${sI1}, מחשב ${sD1}`));
      await demo(owner, 'disallow');
      await waitFor(async () => (await pi.$eval('.sb-score', (e) => e.textContent.trim())) === '0–0' && (await pd.$eval('.sb-score', (e) => e.textContent.trim())) === '0–0', { label: 'disallow on devices', timeout: 4000 });
      await pd.click('[data-tab="events"]'); await pi.click('[data-tab="events"]');
      const tlD = await pd.waitForSelector('.timeline li.annul').then((e) => e.textContent());
      const tlI = await pi.waitForSelector('.timeline li.cancelled').then((e) => e.textContent());
      C.push(check('ביטול שער: התוצאה תוקנה בשני המכשירים, והציר מציג שהשער נפסל', /נפסל/.test(tlD) && /נפסל/.test(tlI), tlD.trim().slice(0, 50)));
      await sleep(2700); // יחסים מסונכרנים אחרי הפסילה
      // ניתוק הפיד
      await demo(owner, 'disconnect', { feed: 'both' });
      const dcAt = Date.now();
      await waitFor(async () => (await q(`SELECT count(*)::int n FROM feed_status WHERE state IN ('delayed','down')`))[0].n === 2, { label: 'feeds delayed', timeout: 6000 });
      const detectMs = Date.now() - dcAt;
      const banI = await pi.waitForSelector('.feed-banner', { timeout: 3000 }).then((e) => e.textContent()).catch(() => '');
      const banD = await pd.waitForSelector('.feed-banner', { timeout: 3000 }).then((e) => e.textContent()).catch(() => '');
      const mkDown = await marketStatus(b.id);
      const { o } = await outcome(playerA, b.id);
      const rDown = await place(playerA, selOf(o), 1000);
      C.push(check(`ניתוק זוהה תוך ${detectMs}ms: ״העדכון מתעכב״ ושעת עדכון אחרון בשני המכשירים`, /העדכון מתעכב/.test(banI) && /העדכון מתעכב/.test(banD) && /עדכון אחרון/.test(banD), banD.trim()));
      C.push(check('בזמן הניתוק השווקים המושפעים חסומים בשרת', mkDown.status === 'suspended' && mkDown.hold_feed && rDown.status === 409));
      const feeds = (await owner.get('/admin-api/feeds')).body;
      C.push(check('בפאנל מוצג איזה חיבור נפגע ואילו משחקים הושפעו', feeds.feeds.every((f) => f.state !== 'up') && feeds.feeds.some((f) => (f.affected || []).includes(b.id))));
      // שער שנכבש בזמן הניתוק — יושלם בשחזור
      await demo(owner, 'goal', { team: 'away', order: 'goal_first', reopen_ms: 400, stale_odds: false });
      await sleep(800);
      // מעקב: מתי השווקים נפתחים ביחס לסיום הסנכרון
      let reopenedAt = null, upAt = null;
      const watch = (async () => { const t = Date.now(); while (Date.now() - t < 15000) { const st = await marketStatus(b.id); const f = await q(`SELECT bool_and(state='up') up FROM feed_status`); if (f[0].up && !upAt) upAt = Date.now(); if (st.status === 'active' && !reopenedAt) { reopenedAt = Date.now(); break; } await sleep(10); } })();
      await demo(owner, 'reconnect', { feed: 'both' });
      await watch;
      await sleep(500);
      const sc2 = (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score;
      const inc = (await q(`SELECT * FROM feed_incidents WHERE feed='live_data' ORDER BY id DESC LIMIT 1`))[0];
      const sI2 = await pi.$eval('.sb-score', (e) => e.textContent.trim()); const sD2 = await pd.$eval('.sb-score', (e) => e.textContent.trim());
      C.push(check('בחזרת החיבור: השער שהוחמץ הושלם, והתוצאה תואמת בשני המכשירים', sc2.away === 1 && sI2 === '0–1' && sD2 === '0–1', `DB ${sc2.home}-${sc2.away}, אייפון ${sI2}, מחשב ${sD2}, הושלמו ${inc.recovered_msgs}`));
      C.push(check('השווקים נשארו חסומים עד סיום הסנכרון (נפתחו רק אחרי ששני החיבורים חזרו לתקין)', reopenedAt && upAt && reopenedAt >= upAt, `תקין ב־${upAt ? upAt - dcAt : '?'}ms, נפתח ב־${reopenedAt ? reopenedAt - dcAt : '?'}ms`));
      const statsAfter = (await q(`SELECT value FROM settings WHERE key='ingest_heartbeat'`))[0].value.stats;
      record(4, 'תיקון וניתוק', C, { detect_ms: detectMs, duplicates_filtered: statsAfter.duplicates - statsBefore.duplicates, recovered_msgs: inc.recovered_msgs }, false);
    }

    // ===================== בדיקה 5: יתרה וטפסים =====================
    {
      const C = [];
      let b = await freshBarca(owner, playerA);
      const P = ids.pA.id;
      const snap = async () => (await q(`SELECT (SELECT count(*)::int FROM tickets WHERE user_id=$1) t, (SELECT count(DISTINCT ref)::int FROM tickets WHERE user_id=$1) refs, (SELECT count(*)::int FROM transactions WHERE user_id=$1 AND type='stake') s, (SELECT balance FROM users WHERE id=$1) bal`, [P]))[0];
      let { o } = await outcome(playerA, b.id);
      const s0 = await snap();
      const key = `idem-${Date.now()}`;
      // אותה בקשה פעמיים במקביל + ניסיון חוזר אחרי ״ניתוק״ (הלקוח מבטל לפני תשובה ושולח שוב)
      const ac = new AbortController();
      const cut = place(playerA, selOf(o), 1500, key, 'single', { signal: ac.signal }).catch(() => 'aborted');
      setTimeout(() => ac.abort(), 2);
      const [r1, r2] = await Promise.all([place(playerA, selOf(o), 1500, key), place(playerA, selOf(o), 1500, key)]);
      await cut;
      const r3 = await place(playerA, selOf(o), 1500, key);
      const s1 = await snap();
      C.push(check('אותה בקשה ×2 במקביל + ניסיון חוזר אחרי ניתוק → טופס אחד, אסמכתה אחת, חיוב אחד', s1.t - s0.t === 1 && s1.refs - s0.refs === 1 && s1.s - s0.s === 1 && s1.bal === s0.bal - 1500 && r1.body.ticket.ref === r2.body.ticket.ref && r2.body.ticket.ref === r3.body.ticket.ref, `טפסים +${s1.t - s0.t}, חיובים +${s1.s - s0.s}, אסמכתה ${r3.body.ticket?.ref}`));
      // שני חלונות עם מפתחות שונים — היתרה מספיקה רק לאחד
      const bal = s1.bal;
      const two = await Promise.all([place(playerA, selOf(o), bal - 100), place(playerA, selOf(o), bal - 100)]);
      const s2 = await snap();
      C.push(check('שני חלונות במקביל, יתרה לטופס אחד בלבד → טופס אחד, ללא חריגה מהיתרה', two.filter((r) => r.status === 200).length === 1 && two.some((r) => r.body?.error?.code === 'INSUFFICIENT_FUNDS') && s2.bal === 100, `יתרה ${s2.bal / 100} ₪`));
      // הכרעה ותיקון הכרעה
      await adminA.post(`/admin-api/users/${P}/balance`, { amount: 500 });
      await demo(owner, 'goal', { team: 'home', reopen_ms: 500, stale_odds: false });
      await waitFor(async () => (await marketStatus(b.id)).status === 'active' && (await q('SELECT score FROM matches WHERE id=$1', [b.id]))[0].score.home === 1, { label: 'after goal reopen' });
      ({ o } = await outcome(playerA, b.id, '1x2', '1'));
      const { o: oX } = await outcome(playerA, b.id, '1x2', 'X');
      const tWin = (await place(playerA, selOf(o), 10000)).body.ticket;
      const tX = (await place(playerA, selOf(oX), 5000)).body.ticket;
      await demo(owner, 'end');
      await waitFor(async () => (await q(`SELECT status FROM tickets WHERE id=$1`, [tWin.id]))[0].status === 'won', { label: 'settled' });
      const afterSettle = (await q(`SELECT id, status, payout FROM tickets WHERE id = ANY($1) ORDER BY id`, [[tWin.id, tX.id]]));
      C.push(check(`הכרעת זכייה: ״ברצלונה״ זכה (החזר ${afterSettle[0].payout / 100} ₪), ״תיקו״ הפסיד`, afterSettle[0].status === 'won' && afterSettle[0].payout === Math.floor(10000 * tWin.total_odds) && afterSettle[1].status === 'lost'));
      await demo(owner, 'correct_settlement', { score: { home: 1, away: 1 } });
      await waitFor(async () => (await q(`SELECT status FROM tickets WHERE id=$1`, [tX.id]))[0].status === 'won', { label: 'corrected' });
      await sleep(300);
      const tx = await q(`SELECT type, amount, ticket_id, settlement_id FROM transactions WHERE ticket_id = ANY($1) ORDER BY id`, [[tWin.id, tX.id]]);
      const winTx = tx.filter((x) => x.ticket_id === tWin.id).map((x) => x.type);
      const xTx = tx.filter((x) => x.ticket_id === tX.id).map((x) => x.type);
      const origPayout = await q(`SELECT count(*)::int n FROM settlements s JOIN markets m ON m.id=s.market_id WHERE m.match_id=$1 AND m.key='1x2'`, [b.id]);
      C.push(check('תיקון הכרעה: הזכייה המקורית נשמרה + תנועת תיקון נפרדת; ״תיקו״ זוכה', winTx.join() === 'stake,payout,correction' && xTx.join() === 'stake,payout' && origPayout[0].n >= 3, `ברצלונה: ${winTx.join(' → ')} · תיקו: ${xTx.join(' → ')} · הכרעות שמורות: ${origPayout[0].n}`));
      const ledger = (await q(`SELECT coalesce(sum(amount),0)::bigint s FROM transactions WHERE user_id=$1`, [P]))[0].s;
      const balNow = (await q('SELECT balance FROM users WHERE id=$1', [P]))[0].balance;
      const rep = (await owner.get(`/admin-api/reports?group=player&under=${P}`)).body;
      const sums = (await q(`SELECT type, sum(amount)::bigint s FROM transactions WHERE user_id=$1 GROUP BY type`, [P])).reduce((a, r) => ({ ...a, [r.type]: r.s }), {});
      const row = rep.rows[0];
      C.push(check(`היתרה (${balNow / 100} ₪) = סכום כל התנועות (${ledger / 100} ₪)`, ledger === balNow));
      C.push(check('הדוח תואם לתנועות: הימורים, החזרים, ביטולים ותיקונים', row.stakes === -sums.stake && row.payouts === (sums.payout || 0) && row.refunds === (sums.refund || 0) && row.corrections === (sums.correction || 0), `דוח ${row.stakes / 100}/${row.payouts / 100}/${row.corrections / 100} · תנועות ${-sums.stake / 100}/${(sums.payout || 0) / 100}/${(sums.correction || 0) / 100}`));
      const drill = (await owner.get(`/admin-api/reports/detail?metric=corrections&under=${P}`)).body;
      C.push(check('מעבר מסכום בדוח לתנועות שמהן חושב', drill.rows.reduce((a, r) => a + Number(r.amount), 0) === row.corrections && drill.rows.every((r) => r.ticket_ref)));
      record(5, 'יתרה וטפסים', C, { balance: balNow, ledger_sum: ledger }, false);
    }

    // ===================== בדיקה 6: הגנת שחקן =====================
    {
      const C = [];
      const { pi, pd } = globalThis.pages;
      const b = await freshBarca(owner, playerA);
      const { o } = await outcome(playerA, b.id);
      const dev2 = await playerLogin('playerA', 'PlayerA!2345'); // מכשיר שני (סשן נפרד)
      for (const p of [pi, pd]) { await p.goto(`http://localhost:${PORT}/#/match/${b.id}`); await p.waitForSelector(`.odd[data-o="${o.id}"]`); await p.click(`.odd[data-o="${o.id}"]`); }
      const t0 = (await q(`SELECT count(*)::int n FROM tickets WHERE user_id=$1`, [ids.pA.id]))[0].n;
      const rr = await playerA.post('/api/rg/restrict', { kind: 'self_exclusion', option: '6m' });
      const ovI = await pi.waitForSelector('.restricted', { timeout: 4000 }).then((e) => e.textContent()).catch(() => '');
      const ovD = await pd.waitForSelector('.restricted', { timeout: 4000 }).then((e) => e.textContent()).catch(() => '');
      C.push(check('הרחקה עצמית ננעלת מיד בשני המכשירים, עם סיבה, משך ותמיכה', /הרחקה עצמית/.test(ovI) && /הרחקה עצמית/.test(ovD) && /תמיכה/.test(ovD) && /עד/.test(ovD), ovD.trim().slice(0, 60)));
      const openSlip = await Promise.all([place(playerA, selOf(o), 1000), place(dev2, selOf(o), 1000)]);
      const fresh = await Promise.all([place(playerA, selOf(o), 500), place(dev2, selOf(o), 500)]);
      const t1 = (await q(`SELECT count(*)::int n FROM tickets WHERE user_id=$1`, [ids.pA.id]))[0].n;
      C.push(check('טופס שהיה פתוח לפני החסימה וטופס חדש — נדחים בשני המכשירים', [...openSlip, ...fresh].every((r) => r.status === 403 && r.body.error.code === 'RESTRICTED') && t1 === t0, [...openSlip, ...fresh].map((r) => r.status).join(',')));
      const rid = (await q(`SELECT id FROM restrictions WHERE user_id=$1 AND kind='self_exclusion' ORDER BY id DESC LIMIT 1`, [ids.pA.id]))[0].id;
      const lifts = await Promise.all([agentA.post(`/admin-api/restrictions/${rid}/lift`), adminA.post(`/admin-api/restrictions/${rid}/lift`), owner.post(`/admin-api/restrictions/${rid}/lift`)]);
      const dep = await agentA.post(`/admin-api/users/${ids.pA.id}/balance`, { amount: 100 });
      const unsusp = await agentA.patch(`/admin-api/users/${ids.pA.id}`, { status: 'active' });
      const still = (await q(`SELECT lifted_at FROM restrictions WHERE id=$1`, [rid]))[0];
      C.push(check('סוכן, אדמין משני ואדמין ראשי לא יכולים להסיר את ההרחקה', lifts.every((r) => r.status === 403) && !still.lifted_at, lifts.map((r) => r.status).join(',')));
      C.push(check('סוכן לא יכול לעקוף: טעינת יתרה לשחקן המורחק נחסמת', dep.status === 403, `${dep.status} ${dep.body?.error?.code}`));
      const auditTry = (await q(`SELECT count(*)::int n FROM audit_log WHERE action LIKE 'ניסיון הסרת הגבלה%' AND target_id=$1`, [ids.pA.id]))[0].n;
      C.push(check('ניסיונות ההסרה נרשמו ביומן הביקורת', auditTry >= 3, auditTry));
      record(6, 'הגנת שחקן', C, `ניסיון שינוי סטטוס על ידי הסוכן: ${unsusp.status}`, false);
    }
    await iphone?.close(); await desktop?.close();
  } catch (e) {
    console.error('שגיאה בהרצת הבדיקות:', e);
    console.error(svc.logs.slice(-40).join(''));
    results.push({ id: 'x', name: 'שגיאת הרצה', passed: false, checks: [check(String(e.message), false)] });
  } finally {
    await browser.close();
    svc.stop();
    await db.end();
  }

  // ===================== בדיקה 7: טבלת מסירה =====================
  const outDir = path.resolve('test-results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'acceptance.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  console.log('\n=== סיכום ===');
  for (const r of results) console.log(`${r.passed ? 'עבר ' : 'נכשל'} | ${r.id} | ${r.name} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length}`);
  process.exit(results.every((r) => r.passed) ? 0 : 1);
}

main();

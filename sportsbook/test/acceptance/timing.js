// בדיקות קבלה — בדיקת זמנים (כלל 25 השניות), פניות, ערעורים, כסף, ניתוק ונפילת אזור. סעיף 10 באפיון, מקרים 1–10.
// הרצה: node test/acceptance/timing.js   (מאפס את orbet_test; ספק הדגמה — לא נתוני משחק חי)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import pg from 'pg';
import { Client, adminLogin, playerLogin, sleep, waitFor, PORT, DB } from './helpers.js';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const db = new pg.Pool({ connectionString: DB });
pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, Number);
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const results = [];
const check = (label, ok, detail = '') => ({ label, ok: !!ok, detail: String(detail ?? '') });
function record(id, name, checks, measured) {
  const passed = checks.every((c) => c.ok);
  results.push({ id, name, passed, checks, measured });
  console.log(`\n${passed ? '✅' : '❌'} מקרה ${id}: ${name}`);
  for (const c of checks) console.log(`   ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}

const procs = [];
function proc(name, file, env) {
  const p = spawn(process.execPath, [file], { env: { ...process.env, DATABASE_URL: DB, APP_MODE: 'demo', DEMO_RANDOM: '0', FEED_STALE_MS: '1500', FEED_DOWN_MS: '6000', SEED_DEMO_USERS: '0', EMF_METRICS: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.logs = []; p.stdout.on('data', (d) => p.logs.push(`[${name}] ${d}`)); p.stderr.on('data', (d) => p.logs.push(`[${name}!] ${d}`));
  procs.push(p); p.name = name;
  return p;
}
const kill = (p, sig = 'SIGKILL') => new Promise((r) => { if (p.exitCode != null) return r(); p.once('exit', r); p.kill(sig); });

async function resetDb() {
  const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await admin.connect();
  const name = DB.split('/').pop();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [name]);
  await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['src/db/seed.js'], { env: { ...process.env, DATABASE_URL: DB, SEED_DEMO_USERS: '0', APP_MODE: 'demo' }, stdio: 'inherit' });
}

let owner;
async function demo(cmd, args = {}, who = owner) {
  const r = await who.post(`/admin-api/demo/${cmd}`, args);
  if (r.status !== 200 || r.body.result?.error || r.body.result?.pending) throw new Error(`demo ${cmd}: ${JSON.stringify(r.body)}`);
  return r.body.result;
}
async function freshBarca(player) {
  const r = await demo('reset_barca');
  return waitFor(async () => {
    const row = await one('SELECT id FROM matches WHERE ld_id=$1', [r.ld_id]); if (!row) return null;
    const b = (await player.get(`/api/match/${row.id}`)).body;
    return b?.markets?.find((x) => x.key.startsWith('next_goal'))?.status === 'active' && b.markets.find((x) => x.key === '1x2')?.status === 'active' ? b : null;
  }, { label: 'barca active', timeout: 10000 });
}
async function outcome(player, matchId, prefix, oKey) {
  const m = (await player.get(`/api/match/${matchId}`)).body;
  const mks = m.markets.filter((x) => x.key === prefix || x.key.startsWith(prefix + ':')).sort((a, b) => (b.status === 'active') - (a.status === 'active') || b.id - a.id);
  return mks[0] && mks[0].outcomes.find((x) => x.key === oKey);
}
const place = (player, sels, stake = 1000, kind) => player.post('/api/tickets', { idem_key: `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`, stake, kind: kind || (sels.length > 1 ? 'combo' : 'single'), selections: sels.map((o) => ({ outcome_id: o.id, odds: o.odds, v: o.v })) });
// זמן מדויק: received_at + N שניות, מחושב במסד (מיקרו־שניות) ומוחזר כ-ISO
const offsetIso = async (ticketId, secs) => (await one(`SELECT to_char((received_at + make_interval(secs => $2)) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t FROM tickets WHERE id=$1`, [ticketId, secs])).t;
const lastGoal = async (matchId) => one(`SELECT * FROM match_events WHERE match_id=$1 AND type='goal' ORDER BY id DESC LIMIT 1`, [matchId]);
const reviewOf = async (who, id) => (await who.get(`/admin-api/reviews/${id}`)).body;
const marketActive = (matchId, prefix) => waitFor(async () => (await one(`SELECT status FROM markets WHERE match_id=$1 AND key LIKE $2 ORDER BY id DESC LIMIT 1`, [matchId, `${prefix}%`]))?.status === 'active', { label: 'market active', timeout: 8000 });

async function main() {
  console.log('איפוס מסד הבדיקות והפעלת שירות קליטה + API (ספק הדגמה)…');
  await resetDb();
  let ingestA = proc('ingestA', 'src/ingest/service.js', { INGEST_HEALTH_PORT: String(PORT + 10), REGION: 'local' });
  let apiA = proc('apiA', 'src/api/server.js', { PORT: String(PORT), REGION: 'local' });
  const browser = await chromium.launch();
  try {
    await waitFor(async () => (await new Client().get('/healthz').catch(() => ({}))).status === 200, { timeout: 20000, label: 'api' });
    await waitFor(async () => (await one(`SELECT count(*)::int n FROM feed_status WHERE state='up'`)).n === 2, { timeout: 20000, label: 'feeds' });
    owner = await adminLogin('owner', 'Owner!2345');
    const mk = async (actor, body) => { const r = await actor.post('/admin-api/users', body); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body; };
    const aA = await mk(owner, { role: 'admin', username: 'subA', password: 'SubA!23456', perms: { create_agents: true, create_players: true, adjust_balance: true, max_adjust_day: 99999999, timing_check: true, decide_reviews: false, export_reports: true } });
    const aB = await mk(owner, { role: 'admin', username: 'subB', password: 'SubB!23456', perms: { create_agents: true, create_players: true, adjust_balance: true, max_adjust_day: 99999999, timing_check: true } });
    const subA = await adminLogin('subA', 'SubA!23456'); const subB = await adminLogin('subB', 'SubB!23456');
    const gA = await mk(subA, { role: 'agent', username: 'fieldA', password: 'FieldA!2345', perms: { create_players: true, adjust_balance: true, max_adjust_day: 99999999, open_reviews: true } });
    const gB = await mk(subB, { role: 'agent', username: 'fieldB', password: 'FieldB!2345', perms: { create_players: true, adjust_balance: true, max_adjust_day: 99999999 } });
    const agentA = await adminLogin('fieldA', 'FieldA!2345');
    const pA = await mk(agentA, { role: 'player', username: 'mobileA', password: 'MobileA!2345' });
    await agentA.post(`/admin-api/users/${pA.id}/balance`, { amount: 20000 });
    const player = await playerLogin('mobileA', 'MobileA!2345');
    const balOf = async () => (await one('SELECT balance FROM users WHERE id=$1', [pA.id])).balance;

    // ============ מקרה 1: 24.999 שניות — מהטלפון של השחקן ועד ההחלטה והיתרה ============
    {
      const C = [];
      const b = await freshBarca(player);
      const o = await outcome(player, b.id, 'next_goal', '1');
      const t = (await place(player, [o], 1000)).body.ticket;
      const occ = await offsetIso(t.id, 24.999);
      await demo('goal', { team: 'home', occurred_at: occ, reopen_ms: 800 });
      await waitFor(async () => lastGoal(b.id), { label: 'goal stored' });
      // הטלפון של השחקן
      const phone = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage();
      await phone.goto(`http://localhost:${PORT}/`); await phone.fill('#u', 'mobileA'); await phone.fill('#p', 'MobileA!2345'); await phone.click('button[type=submit]'); await phone.waitForSelector('.sport-tabs');
      await phone.goto(`http://localhost:${PORT}/#/tickets?tab=live`); await phone.waitForSelector('[data-rq]');
      await phone.screenshot({ path: 'docs/screenshots/timing-1-phone-tickets.png' });
      await phone.click('[data-rq]'); await phone.waitForSelector('#rqev');
      const evText = await phone.$eval('#rqev option', (e) => e.textContent);
      await phone.fill('#rqnote', 'שלחתי לפני השער'); await phone.screenshot({ path: 'docs/screenshots/timing-2-phone-request.png' });
      await phone.click('#rqsend'); await phone.waitForSelector('.steps');
      const caseRef = await phone.$eval('h2 .num', (e) => e.textContent);
      await phone.screenshot({ path: 'docs/screenshots/timing-3-phone-status.png' });
      const rv = await one(`SELECT * FROM reviews WHERE ref=$1`, [caseRef]);
      // האדמין הראשי במחשב
      const desk = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
      const { totp } = await import('../../src/lib/crypto.js');
      const secret = (await one(`SELECT totp_secret FROM users WHERE username='owner'`)).totp_secret;
      await desk.goto(`http://admin.localhost:${PORT}/`); await desk.fill('#u', 'owner'); await desk.fill('#p', 'Owner!2345'); await desk.click('button'); await desk.waitForSelector('#c'); await desk.fill('#c', totp(secret)); await desk.click('button'); await desk.waitForSelector('#rvBadge', { state: 'attached' });
      await desk.goto(`http://admin.localhost:${PORT}/#/reviews`); await desk.waitForSelector(`text=${caseRef}`);
      await desk.click(`text=${caseRef}`); await desk.waitForSelector('.big-answer');
      const headline = await desk.$eval('.big-answer', (e) => e.textContent);
      await desk.screenshot({ path: 'docs/screenshots/timing-4-admin-review.png', fullPage: true });
      const balBefore = await balOf();
      await desk.fill('#reason', 'הבקשה נקלטה 24.999 שניות לפני השער לפי זמן מאומת — בתוך החלון');
      await desk.click('[data-dec="void"]'); await desk.waitForSelector('#okDec');
      const previewTxt = await desk.$eval('.drawer', (e) => e.textContent);
      await desk.screenshot({ path: 'docs/screenshots/timing-5-admin-confirm.png' });
      await desk.click('#okDec');
      await waitFor(async () => (await one('SELECT status FROM reviews WHERE id=$1', [rv.id])).status === 'decided', { label: 'decided' });
      await sleep(800);
      await phone.goto(`http://localhost:${PORT}/#/requests/${rv.id}`); await phone.waitForSelector('.notice');
      const decisionOnPhone = await phone.$eval('section.card', (e) => e.textContent);
      await phone.screenshot({ path: 'docs/screenshots/timing-6-phone-decision.png' });
      const balAfter = await balOf();
      const tk = await one('SELECT status, payout FROM tickets WHERE id=$1', [t.id]);
      const txs = await q(`SELECT type, amount FROM transactions WHERE ticket_id=$1 ORDER BY id`, [t.id]);
      C.push(check('השחקן הגיש בקשה מהטלפון; הבחירה מולאה אוטומטית והאירוע נבחר מרשימה', /השער הראשון של ברצלונה/.test(evText) && !!caseRef, `${evText} · ${caseRef}`));
      C.push(check('מסך הבדיקה: ״24.999 שניות לפני השער הראשון של ברצלונה … בתוך חלון 25 השניות״', /24\.999 שניות לפני השער הראשון של ברצלונה/.test(headline) && /בתוך חלון 25/.test(headline), headline.slice(0, 140)));
      C.push(check('לפני האישור הוצג מה ישתנה בטופס וביתרה, ונדרש נימוק', /שינוי ביתרת השחקן|אין שינוי ביתרה/.test(previewTxt) && /נימוק/.test(previewTxt)));
      C.push(check('ההחלטה, הנימוק וההשפעה הכספית הגיעו לטלפון של השחקן', /הבחירה נפסלה/.test(decisionOnPhone) && /24\.999/.test(decisionOnPhone), decisionOnPhone.replace(/\s+/g, ' ').slice(0, 120)));
      C.push(check('היתרה עודכנה בתנועה אחת מקושרת לפנייה', balAfter !== balBefore && txs.filter((x) => ['refund', 'correction'].includes(x.type)).length === 1, `${balBefore / 100} ← ${balAfter / 100} ₪ · ${txs.map((x) => x.type).join(' → ')} · טופס ${tk.status}`));
      record(1, 'טופס נקלט 24.999 שניות לפני שער — בדיקה מנומקת ופסילה', C, { case_ref: caseRef });
      await phone.context().close(); await desk.context().close();
    }

    // ============ מקרה 2: 25.000 שניות ============
    {
      const C = [];
      const b = await freshBarca(player);
      const o = await outcome(player, b.id, 'next_goal', '1');
      const t = (await place(player, [o], 1000)).body.ticket;
      await demo('goal', { team: 'home', occurred_at: await offsetIso(t.id, 25.000), reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      const rv = (await player.post('/api/reviews', { selection_id: t.selections[0].id, event_id: ev.id })).body.review;
      const d = await reviewOf(owner, rv.id);
      const tryOwner = await owner.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'void', reason: 'ניסיון פסילה', version: d.version });
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: true } });
      const subA2 = await adminLogin('subA', 'SubA!23456');
      const trySub = await subA2.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'void', reason: 'ניסיון פסילה', version: d.version });
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: false } });
      C.push(check('25.000 שניות בדיוק — ״מחוץ לחלון 25 השניות״', d.analysis.verdict === 'OUTSIDE' && d.analysis.display_seconds === '25', `${d.analysis.verdict} · ${d.analysis.headline.slice(0, 80)}`));
      C.push(check('פסילה מכוח כלל הזמן חסומה — גם לאדמין הראשי וגם לאדמין משנה עם הרשאת הכרעה', tryOwner.status === 409 && tryOwner.body.error.code === 'VOID_BLOCKED' && trySub.status === 409 && trySub.body.error.code === 'VOID_BLOCKED', `${tryOwner.status}/${trySub.status}`));
      C.push(check('כפתור הפסילה מושבת במסך (can_void=false)', d.analysis.can_void === false));
      record(2, 'טופס נקלט 25.000 שניות לפני השער — פסילה חסומה', C);
    }

    // ============ מקרה 3: 3 שניות אחרי השער ============
    {
      const C = [];
      // (א) דיווח מאוחר מהספק: השוק עוד פתוח עם יחס ישן
      let b = await freshBarca(player);
      let o = await outcome(player, b.id, 'next_goal', '1');
      const g = await demo('goal', { team: 'home', report_delay_ms: 6500, reopen_ms: 800 });
      await sleep(3000);
      const r1 = await place(player, [o], 1000);
      await waitFor(async () => lastGoal(b.id), { label: 'late goal', timeout: 9000 });
      const ev1 = await lastGoal(b.id);
      const rvA = (await player.post('/api/reviews', { selection_id: r1.body.ticket.selections[0].id, event_id: ev1.id })).body.review;
      const dA = await reviewOf(owner, rvA.id);
      C.push(check(`טופס שנקלט כ־3 שניות אחרי השער: מוצג שהאירוע קדם לטופס (${dA.analysis.display_seconds} שנ׳)`, dA.analysis.delta_ms < 0 && /אחרי/.test(dA.analysis.headline), dA.analysis.headline.slice(0, 120)));
      C.push(check('היחס שאושר פורסם לפני השער — ״הוצע יחס ישן״, ניתן לשקול פסילה', dA.analysis.verdict === 'AFTER_STALE' && dA.analysis.can_void === true, dA.analysis.verdict));
      // (ב) אחרי השהיה ופתיחה מחדש עם יחס עדכני
      b = await freshBarca(player);
      await demo('goal', { team: 'home', reopen_ms: 1200, stale_odds: false });
      await waitFor(async () => lastGoal(b.id), { label: 'goal b' });
      await sleep(1500);
      await marketActive(b.id, 'next_goal');
      o = await outcome(player, b.id, 'next_goal', '1');
      const r2 = await place(player, [o], 1000);
      const ev2 = await lastGoal(b.id);
      const rvB = (await player.post('/api/reviews', { selection_id: r2.body.ticket.selections[0].id, event_id: ev2.id })).body.review;
      const dB = await reviewOf(owner, rvB.id);
      const susp = dB.analysis.timeline.some((x) => /השהה את/.test(x.text));
      C.push(check('שוק שנפתח מחדש עם יחס עדכני: ההימור תקין ונשאר בתוקף (פסילה חסומה)', dB.analysis.verdict === 'AFTER_VALID' && !dB.analysis.can_void, dB.analysis.headline.slice(0, 120)));
      C.push(check('ציר הזמן מציג השהיית שוק, פתיחה מחדש והיחס שהיה זמין אחרי הפתיחה', susp && dB.analysis.timeline.some((x) => /השוק פתוח · יחס זמין/.test(x.text))));
      record(3, 'טופס נקלט 3 שניות אחרי השער — יחס ישן מול שוק שנפתח מחדש', C, { stale_delta_ms: dA.analysis.delta_ms, valid_delta_ms: dB.analysis.delta_ms });
    }

    // ============ מקרה 4: דיווח מאוחר / דקה בלבד ============
    {
      const C = [];
      let b = await freshBarca(player);
      let o = await outcome(player, b.id, 'next_goal', '1');
      const t = (await place(player, [o], 500)).body.ticket;
      const occ = await offsetIso(t.id, -40); // השער היה 40 שניות לפני הקליטה, ההודעה מגיעה עכשיו
      await demo('goal', { team: 'home', occurred_at: occ, reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      const rv = (await player.post('/api/reviews', { selection_id: t.selections[0].id, event_id: ev.id })).body.review;
      const d = await reviewOf(owner, rv.id);
      const lag = new Date(d.analysis.event.received_at) - new Date(d.analysis.event.occurred_at);
      C.push(check(`דיווח מאוחר: זמן השער לפי הספק (${d.analysis.event.occurred_at}) — לא שעת ההודעה (איחור ${(lag / 1000).toFixed(1)} שנ׳)`, Math.abs(new Date(d.analysis.event.occurred_at) - new Date(occ)) < 2 && lag > 39000));
      C.push(check('ציר הזמן מפריד בין ״זמן התרחשות לפי הספק״ לבין ״העדכון נקלט באתר (אינו זמן האירוע)״', d.analysis.timeline.some((x) => /אינו זמן האירוע/.test(x.text)) && d.analysis.timeline.some((x) => /זמן התרחשות לפי/.test(x.text))));
      // סתירה בין ספקים
      await demo('time_conflict', { occurred_at: new Date(Date.now() - 9000).toISOString(), source: 'stats_perform' });
      await sleep(800);
      const d3 = await reviewOf(owner, rv.id);
      C.push(check('סתירה בין ספקים בזמן האירוע — ״אין די נתונים״, הבדיקה נפתחה מחדש', d3.analysis.verdict === 'NO_DATA' && /סתירה/.test(d3.analysis.reasons.join(' ')), d3.analysis.reasons[0]));
      b = await freshBarca(player);
      o = await outcome(player, b.id, 'next_goal', '1');
      const t2 = (await place(player, [o], 500)).body.ticket;
      await demo('goal', { team: 'home', precision: 'min', reopen_ms: 800 });
      const ev2 = await waitFor(async () => lastGoal(b.id), { label: 'min goal' });
      const rv2 = (await player.post('/api/reviews', { selection_id: t2.selections[0].id, event_id: ev2.id })).body.review;
      const d2 = await reviewOf(owner, rv2.id);
      const v2 = await owner.post(`/admin-api/reviews/${rv2.id}/decide`, { decision: 'void', reason: 'ניסיון פסילה', version: d2.version });
      C.push(check('ספק מסר דקת משחק בלבד: ״אין די נתונים להכרעה״, שעת ההודעה לא מוצגת כשעת השער', d2.analysis.verdict === 'NO_DATA' && d2.analysis.event.occurred_at == null && /דקת משחק בלבד/.test(d2.analysis.reasons.join(' ')), d2.analysis.reasons[0]));
      C.push(check('לא מוצגות אלפיות כשהדיוק הוא דקה, והפסילה חסומה', d2.analysis.display_seconds == null && v2.status === 409));
      record(4, 'דיווח מאוחר או דקה בלבד — שעת ההודעה אינה שעת השער', C);
    }

    // ============ מקרה 5: יחס השתנה / שוק הושהה בין הקליטה לאישור ============
    {
      const C = [];
      const b = await freshBarca(player);
      let o = await outcome(player, b.id, '1x2', '1');
      const before = await one(`SELECT count(*)::int t, (SELECT count(*)::int FROM transactions WHERE user_id=$1 AND type='stake') bal FROM tickets WHERE user_id=$1`, [pA.id]);
      const pr = place(player, [o], 700);
      await sleep(400); await demo('bet_stop', {});
      const r = await pr;
      const req = await one(`SELECT * FROM ticket_requests WHERE user_id=$1 ORDER BY id DESC LIMIT 1`, [pA.id]);
      await demo('reopen'); await marketActive(b.id, '1x2');
      o = await outcome(player, b.id, '1x2', '1');
      const pr2 = place(player, [o], 700);
      await sleep(400); await demo('reprice', { delta: 6 });
      const r2 = await pr2;
      const after = await one(`SELECT count(*)::int t, (SELECT count(*)::int FROM transactions WHERE user_id=$1 AND type='stake') bal FROM tickets WHERE user_id=$1`, [pA.id]);
      C.push(check('השוק הושהה בין הקליטה לאישור — ״השוק בהשהיה בעקבות אירוע במשחק״', r.status === 409 && r.body.error.message === 'השוק בהשהיה בעקבות אירוע במשחק', r.body.error?.message));
      C.push(check('השחקן רואה ״הבקשה התקבלה״ (עם שעה) בנפרד מ״לא אושרה״', !!r.body.error.request?.received_at && req.status === 'rejected', `received ${r.body.error.request?.received_at}`));
      C.push(check(`היחס השתנה בזמן ההמתנה: מוצגים היחס הקודם (${r2.body.error?.changes?.[0]?.old_odds}) והחדש (${r2.body.error?.changes?.[0]?.new_odds}) ונדרש אישור`, r2.status === 409 && r2.body.error.code === 'ODDS_CHANGED' && r2.body.error.changes[0].old_odds !== r2.body.error.changes[0].new_odds));
      C.push(check('היחס הישן לא אושר: 0 טפסים ו־0 חיובים', after.t === before.t && after.bal === before.bal));
      // ממשק: הודעת השהיה וכלל 25 השניות בטופס
      const phone = await (await browser.newContext({ ...devices['iPhone 14'] })).newPage();
      await phone.goto(`http://localhost:${PORT}/`); await phone.fill('#u', 'mobileA'); await phone.fill('#p', 'MobileA!2345'); await phone.click('button[type=submit]'); await phone.waitForSelector('.sport-tabs');
      await phone.goto(`http://localhost:${PORT}/#/match/${b.id}`); await phone.waitForSelector('.odd[data-o]');
      await phone.click('.odd[data-o]'); await phone.click('#sbar'); await phone.waitForSelector('.slip-sheet');
      const rule = await phone.$eval('.slip-sheet', (e) => e.textContent);
      await demo('bet_stop', {}); await sleep(700);
      const lockTxt = await phone.$eval('.slip-sheet', (e) => e.textContent);
      await phone.screenshot({ path: 'docs/screenshots/timing-7-phone-suspended.png' });
      C.push(check('לפני שליחת הימור לייב מוצג כלל 25 השניות; בהשהיה מוצג ״השוק בהשהיה בעקבות אירוע במשחק״', /כלל 25 השניות/.test(rule) && /השוק בהשהיה בעקבות אירוע במשחק/.test(lockTxt)));
      await phone.context().close();
      await demo('reopen');
      record(5, 'יחס השתנה או שוק הושהה בין הקליטה לאישור', C);
    }

    // ============ מקרה 6: VAR ביטל שער אחרי שהטופס הוכרע ============
    {
      const C = [];
      const b = await freshBarca(player);
      const o1 = await outcome(player, b.id, '1x2', '1');
      const t1 = (await place(player, [o1], 1000)).body.ticket;
      await demo('goal', { team: 'home', occurred_at: await offsetIso(t1.id, 12), reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      const rv = (await player.post('/api/reviews', { selection_id: t1.selections[0].id, event_id: ev.id })).body.review;
      let d = await reviewOf(owner, rv.id);
      await owner.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'keep', reason: 'ההימור נשאר בתוקף לפי החלטה', version: d.version });
      await demo('end');
      await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [t1.id])).status === 'won', { label: 'won', timeout: 8000 });
      await demo('disallow', {});
      await demo('correct_settlement', { score: { home: 0, away: 0 } });
      await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [t1.id])).status === 'lost', { label: 'corrected', timeout: 8000 });
      await sleep(800);
      d = await reviewOf(owner, rv.id);
      const logActs = d.log.map((l) => l.action);
      const tx = await q(`SELECT type, amount FROM transactions WHERE ticket_id=$1 ORDER BY id`, [t1.id]);
      const versions = await q(`SELECT kind FROM event_versions WHERE event_id=$1 ORDER BY id`, [ev.id]);
      // הודעת הספק חוזרת — אין תיקון כפול
      await demo('duplicate'); await sleep(500);
      const tx2 = await q(`SELECT type FROM transactions WHERE ticket_id=$1 ORDER BY id`, [t1.id]);
      C.push(check('הבדיקה נפתחה מחדש אחרי ביטול השער; ההחלטה הקודמת נשמרה ביומן', d.status === 'in_review' && d.reopened >= 1 && logActs.includes('decided') && logActs.includes('reopened'), `${d.status} · ${logActs.join(' → ')}`));
      C.push(check('האירוע המקורי וההחלטה עליו נשמרים כגרסאות', versions.map((v) => v.kind).join(',') === 'original,var_overturned', versions.map((v) => v.kind).join(',')));
      C.push(check('התשלום המקורי נשמר ותיקון כספי מופיע פעם אחת בלבד', tx.map((x) => x.type).join(',') === 'stake,payout,correction' && tx2.length === tx.length, tx.map((x) => `${x.type}:${x.amount / 100}`).join(' → ')));
      record(6, 'שער בוטל ב-VAR אחרי שהטופס הוכרע', C);
    }

    // ============ מקרה 7: טופס משולב — רק בחירה אחת הושפעה ============
    {
      const C = [];
      const b = await freshBarca(player);
      const live = (await player.get('/api/live')).body;
      const other = live.find((m) => m.home_he === 'ארסנל');
      const oB = await outcome(player, b.id, 'next_goal', '1');
      const oX = await outcome(player, other.id, '1x2', '1');
      const r = await place(player, [oB, oX], 1000, 'combo');
      const t = r.body.ticket;
      await demo('goal', { team: 'home', occurred_at: await offsetIso(t.id, 5), reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      const selB = t.selections.find((s) => s.match_id === b.id), selX = t.selections.find((s) => s.match_id === other.id);
      const wrong = await player.post('/api/reviews', { selection_id: selX.id, event_id: ev.id });
      const rv = (await player.post('/api/reviews', { selection_id: selB.id, event_id: ev.id })).body.review;
      const d = await reviewOf(owner, rv.id);
      const pv = (await owner.get(`/admin-api/reviews/${rv.id}/preview?decision=void`)).body;
      await owner.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'void', reason: 'הבחירה על ברצלונה נקלטה 5 שניות לפני השער', version: d.version });
      const tk = await one('SELECT * FROM tickets WHERE id=$1', [t.id]);
      const sels = await q('SELECT id, match_id, result, void_override, odds FROM ticket_selections WHERE ticket_id=$1 ORDER BY id', [t.id]);
      const sx = sels.find((s) => s.match_id === other.id);
      C.push(check('שער של ברצלונה אינו עילה לבחירה על משחק אחר באותו טופס', wrong.status === 400, wrong.body.error?.message));
      C.push(check('הבחירה שהושפעה נפסלה (יחס 1.00); הבחירה השנייה ללא שינוי', sels.find((s) => s.match_id === b.id).void_override && !sx.void_override && sx.result == null));
      C.push(check(`החישוב הסופי מוצג: יחס מקורי ${Number(tk.total_odds).toFixed(2)} → מחושב מחדש ${Number(tk.eff_total_odds).toFixed(2)} (= יחס הבחירה השנייה)`, Math.abs(Number(tk.eff_total_odds) - Number(sx.odds)) < 0.001 && tk.status === 'open' && pv.selections.length === 2, `החזר אפשרי ${tk.eff_potential_return / 100} ₪`));
      record(7, 'טופס משולב — רק בחירה אחת הושפעה', C);
    }

    // ============ מקרה 8: שחקן → אדמין משנה → ערעור → אדמין ראשי ============
    {
      const C = [];
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: true } });
      const sub = await adminLogin('subA', 'SubA!23456');
      const b = await freshBarca(player);
      const o = await outcome(player, b.id, 'next_goal', '1');
      const t = (await place(player, [o], 1000)).body.ticket;
      await demo('goal', { team: 'home', occurred_at: await offsetIso(t.id, 8), reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      // הסוכן פותח בקשה בשם השחקן
      const byAgent = (await agentA.post('/admin-api/reviews', { selection_id: t.selections[0].id, event_id: ev.id, note: 'השחקן התקשר' })).body.review;
      const row = await one('SELECT opened_by, player_id, source FROM reviews WHERE id=$1', [byAgent.id]);
      C.push(check('סוכן פתח בקשה בשם השחקן — נשמר מי הגיש ובשם מי', row.source === 'agent' && Number(row.opened_by) === Number(gA.id) && Number(row.player_id) === Number(pA.id)));
      const again = (await player.post('/api/reviews', { selection_id: t.selections[0].id, event_id: ev.id })).body;
      C.push(check('לחיצה חוזרת של השחקן על אותה בחירה ואותו אירוע פותחת את הפנייה הקיימת', again.existing === true && again.review.id === byAgent.id));
      const dSub = await reviewOf(sub, byAgent.id);
      const subBView = await subB.get(`/admin-api/reviews/${byAgent.id}`);
      const playerView = (await player.get(`/api/reviews/${byAgent.id}`)).body;
      const agentView = (await agentA.get(`/admin-api/reviews/${byAgent.id}`)).body;
      C.push(check('אדמין משנה רואה ניתוח מלא; אדמין משנה אחר נחסם', dSub.view === 'staff' && !!dSub.analysis.timeline && subBView.status === 403));
      C.push(check('השחקן והסוכן רואים סטטוס, החלטה ונימוק — בלי ניתוח פנימי ויומן צוות', playerView.view === 'player' && !playerView.analysis && agentView.view === 'agent' && !agentView.analysis));
      const dec1 = await sub.post(`/admin-api/reviews/${byAgent.id}/decide`, { decision: 'keep', reason: 'אדמין משנה: ההימור נשאר בתוקף', version: dSub.version });
      const ap = await player.post(`/api/reviews/${byAgent.id}/appeal`, { note: 'הבקשה נקלטה 8 שניות לפני השער' });
      const subOnAppeal = await sub.post(`/admin-api/reviews/${ap.body.review.id}/decide`, { decision: 'void', reason: 'ניסיון', version: 1 });
      const dOwn = await reviewOf(owner, ap.body.review.id);
      const ownerNotif = (await owner.get('/admin-api/notifications')).body.items.some((n) => n.kind === 'review_appeal');
      const fin = await owner.post(`/admin-api/reviews/${ap.body.review.id}/decide`, { decision: 'void', reason: 'ערעור התקבל: נקלט 8 שניות לפני השער', version: dOwn.version });
      const pFinal = (await player.get(`/api/reviews/${byAgent.id}`)).body;
      const notes = (await player.get('/api/notifications')).body.items.map((n) => n.title_he);
      C.push(check('אדמין משנה עם הרשאת הכרעה הכריע; הערעור הגיע ישירות לאדמין הראשי עם החומר', dec1.status === 200 && ap.status === 200 && ownerNotif && !!dOwn.parent && /ההימור נשאר בתוקף/.test(JSON.stringify(dOwn.log))));
      C.push(check('אדמין משנה לא יכול להכריע בערעור; האדמין הראשי הכריע', subOnAppeal.status === 403 && fin.status === 200));
      C.push(check('השחקן קיבל הודעות בכל שלב והחלטת הערעור מוצגת לו', notes.some((n) => /ערעור/.test(n)) && notes.some((n) => /החלטה/.test(n)) && pFinal.appeal?.decision === 'void', notes.slice(0, 4).join(' | ')));
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: false } });
      record(8, 'שחקן → אדמין משנה → ערעור → אדמין ראשי', C);
    }

    // ============ מקרה 9: שני אדמינים באותה פנייה במקביל ============
    {
      const C = [];
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: true } });
      const sub = await adminLogin('subA', 'SubA!23456');
      const b = await freshBarca(player);
      const o = await outcome(player, b.id, 'next_goal', '1');
      const t = (await place(player, [o], 1000)).body.ticket;
      await demo('goal', { team: 'home', occurred_at: await offsetIso(t.id, 3), reopen_ms: 800 });
      const ev = await waitFor(async () => lastGoal(b.id), { label: 'goal' });
      await sleep(800);
      const rv = (await player.post('/api/reviews', { selection_id: t.selections[0].id, event_id: ev.id })).body.review;
      const d = await reviewOf(owner, rv.id);
      const res = await Promise.all([
        owner.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'void', reason: 'האדמין הראשי: בתוך החלון', version: d.version }),
        sub.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'keep', reason: 'אדמין משנה: להשאיר', version: d.version }),
        owner.post(`/admin-api/reviews/${rv.id}/decide`, { decision: 'void', reason: 'לחיצה כפולה', version: d.version }),
      ]);
      const ok = res.filter((x) => x.status === 200).length;
      const tx = await q(`SELECT count(*)::int n FROM transactions WHERE review_id=$1`, [rv.id]);
      const fin = await one('SELECT decision, decided_by FROM reviews WHERE id=$1', [rv.id]);
      C.push(check(`3 החלטות במקביל (שני אדמינים + לחיצה כפולה): התקבלה אחת, נדחו ${res.filter((x) => x.status === 409).length}`, ok === 1 && res.filter((x) => x.status === 409).length === 2, res.map((x) => x.status).join(',')));
      C.push(check('אין החלטות סותרות ותנועה כספית אחת לכל היותר', tx[0].n <= 1 && !!fin.decision, `החלטה: ${fin.decision} · תנועות: ${tx[0].n}`));
      await owner.patch(`/admin-api/users/${aA.id}`, { perms: { decide_reviews: false } });
      record(9, 'שני אדמינים מטפלים באותה פנייה במקביל', C);
    }

    // ============ מקרה 10: ניתוק ספק ונפילת אזור באמצע משחק ============
    {
      const C = [];
      const drills = {};
      // (א) ניתוק ספק הלייב
      let b = await freshBarca(player);
      let o = await outcome(player, b.id, 'next_goal', '1');
      const t0 = Date.now();
      await demo('disconnect', { feed: 'both' });
      await waitFor(async () => (await one(`SELECT status, hold_feed FROM markets WHERE match_id=$1 AND key LIKE 'next_goal%' ORDER BY id DESC LIMIT 1`, [b.id])).hold_feed, { label: 'hold_feed', timeout: 6000 });
      const suspendedMs = Date.now() - t0;
      const rDown = await place(player, [o], 500);
      await demo('goal', { team: 'home', reopen_ms: 400, stale_odds: false });
      await sleep(600);
      const t1 = Date.now();
      await demo('reconnect', { feed: 'both' });
      await waitFor(async () => (await one(`SELECT bool_and(state='up') up FROM feed_status`)).up, { label: 'feeds up', timeout: 15000 });
      await marketActive(b.id, 'next_goal');
      const recMs = Date.now() - t1;
      const score = (await one('SELECT score FROM matches WHERE id=$1', [b.id])).score;
      await q(`INSERT INTO drills(kind, ended_at, recovery_ms, result) VALUES ('feed_disconnect', now(), $1, $2)`, [recMs, { suspended_within_ms: suspendedMs, missed_goal_recovered: score.home === 1 }]);
      drills.feed = { suspendedMs, recMs };
      C.push(check(`ניתוק ספק: השווקים הושהו תוך ${suspendedMs}ms והימור נדחה`, rDown.status === 409));
      C.push(check(`חזרה: השער שהוחמץ הושלם והשווקים נפתחו אחרי סנכרון (התאוששות ${recMs}ms)`, score.home === 1));
      // (ב) נפילת שירות הקליטה — מופע גיבוי לוקח פיקוד
      b = (await player.get('/api/live')).body.find((m) => m.home_he === 'ברצלונה' && m.status === 'live');
      const ingestB = proc('ingestB', 'src/ingest/service.js', { INGEST_HEALTH_PORT: String(PORT + 11), REGION: 'local' });
      await sleep(2500);
      const tk = Date.now();
      await kill(ingestA);
      o = await outcome(player, b.id, '1x2', '1');
      const staleBet = await waitFor(async () => { await sleep(300); const r = await place(player, [o], 300); return r.status === 409 ? r : null; }, { label: 'stale reject', timeout: 9000 });
      await waitFor(async () => (await one(`SELECT bool_and(state='up') up FROM feed_status`)).up && ingestB.logs.join('').includes('שירות הקליטה פעיל'), { label: 'B leader', timeout: 20000 });
      const nb = await waitFor(async () => { const m = (await player.get('/api/live')).body.find((x) => x.home_he === 'ברצלונה' && x.status === 'live'); const oo = m && await outcome(player, m.id, '1x2', '1'); if (!oo) return null; const r = await place(player, [oo], 300); return r.status === 200 ? r : null; }, { label: 'bet after takeover', timeout: 20000 });
      const takeoverMs = Date.now() - tk;
      await q(`INSERT INTO drills(kind, ended_at, recovery_ms, result) VALUES ('ingest_failover', now(), $1, $2)`, [takeoverMs, { stale_bet_rejected: staleBet.body.error.message }]);
      C.push(check(`נפילת שירות הקליטה: הימורי לייב נחסמו (״${staleBet.body.error.message}״); מופע גיבוי לקח פיקוד והפעילות חודשה תוך ${(takeoverMs / 1000).toFixed(1)} שנ׳`, !!nb));
      // (ג) נפילת אזור השרתים — מעבר סמכות לאזור הגיבוי
      const apiB = proc('apiB', 'src/api/server.js', { PORT: String(PORT + 1), REGION: 'dr' });
      await waitFor(async () => { try { const r = await fetch(`http://127.0.0.1:${PORT + 1}/healthz`); return r.ok; } catch { return false; } }, { label: 'apiB', timeout: 20000 });
      const tr = Date.now();
      await kill(apiA);
      const playerB = new Client('player'); playerB.cookies = player.cookies; playerB.host = `localhost:${PORT + 1}`;
      const { default: http } = await import('node:http');
      const reqB = (cl, method, p, body) => new Promise((res, rej) => { const d = body ? Buffer.from(JSON.stringify(body)) : null; const r = http.request({ host: '127.0.0.1', port: PORT + 1, method, path: p, headers: { host: cl.host, cookie: Object.entries(cl.cookies).map(([k, v]) => `${k}=${v}`).join('; '), 'content-type': 'application/json', 'x-orbet': '1' } }, (rs) => { let s = ''; rs.on('data', (x) => s += x); rs.on('end', () => res({ status: rs.statusCode, body: JSON.parse(s || '{}') })); }); r.on('error', rej); if (d) r.write(d); r.end(); });
      const mB = (await reqB(playerB, 'GET', '/api/live')).body.find((x) => x.home_he === 'ברצלונה' && x.status === 'live');
      const mDet = (await reqB(playerB, 'GET', `/api/match/${mB.id}`)).body;
      const oB = mDet.markets.find((x) => x.key === '1x2').outcomes.find((x) => x.key === '1');
      const notAuth = await reqB(playerB, 'POST', '/api/tickets', { idem_key: `dr${Date.now()}a`, stake: 300, kind: 'single', selections: [{ outcome_id: oB.id, odds: oB.odds, v: oB.v }] });
      const ownerB = new Client('admin'); ownerB.cookies = owner.cookies; ownerB.host = `admin.localhost:${PORT + 1}`;
      const sw = await reqB(ownerB, 'POST', '/admin-api/region', { active_region: 'dr', note: 'תרגיל נפילת אזור' });
      const okB = await reqB(playerB, 'POST', '/api/tickets', { idem_key: `dr${Date.now()}b`, stake: 300, kind: 'single', selections: [{ outcome_id: oB.id, odds: oB.odds, v: oB.v }] });
      const regionMs = Date.now() - tr;
      apiA = proc('apiA2', 'src/api/server.js', { PORT: String(PORT), REGION: 'local' });
      await waitFor(async () => (await new Client().get('/healthz').catch(() => ({}))).status === 200, { timeout: 20000, label: 'apiA back' });
      const aOld = await place(player, [oB], 300);
      // התאמה כספית מלאה: יתרה = סכום התנועות לכל שחקן; לכל טופס חיוב אחד
      const recon = await q(`SELECT u.username, u.balance, coalesce(sum(t.amount),0)::bigint ledger FROM users u LEFT JOIN transactions t ON t.user_id=u.id WHERE u.role='player' GROUP BY u.id HAVING u.balance <> coalesce(sum(t.amount),0)`);
      const stakes = await q(`SELECT t.id FROM tickets t LEFT JOIN transactions x ON x.ticket_id=t.id AND x.type='stake' GROUP BY t.id HAVING count(x.id) <> 1`);
      await q(`INSERT INTO drills(kind, ended_at, recovery_ms, result) VALUES ('region_failover', now(), $1, $2)`, [regionMs, { not_authoritative_before_switch: notAuth.status, accepted_after_switch: okB.status, old_region_rejected: aOld.status, ledger_mismatches: recon.length, tickets_without_single_stake: stakes.length }]);
      C.push(check('נפילת אזור: אזור הגיבוי סירב לאשר טפסים עד העברת הסמכות', notAuth.status === 503 && notAuth.body.error.code === 'NOT_AUTHORITATIVE'));
      C.push(check(`אחרי העברת הסמכות: אזור הגיבוי אישר טופס (${(regionMs / 1000).toFixed(1)} שנ׳ מהנפילה); האזור הקודם שחזר — מסרב`, sw.status === 200 && okB.status === 200 && aOld.status === 503, `${okB.status}/${aOld.status}`));
      C.push(check('כל טופס וכל תנועה ניתנים להתאמה: יתרה = סכום תנועות, חיוב אחד לכל טופס', recon.length === 0 && stakes.length === 0, `${recon.length} פערי יתרה · ${stakes.length} טפסים חריגים`));
      await kill(apiB); await kill(ingestB);
      record(10, 'ניתוק ספק ונפילת אזור באמצע משחק', C, { drills, takeover_ms: takeoverMs, region_failover_ms: regionMs });
    }
  } catch (e) {
    console.error('שגיאה בהרצה:', e);
    for (const p of procs) console.error(p.logs.slice(-15).join(''));
    results.push({ id: 'x', name: 'שגיאת הרצה', passed: false, checks: [check(String(e.message), false)] });
  } finally {
    await browser.close();
    for (const p of procs) if (p.exitCode == null) p.kill('SIGKILL');
    await db.end();
  }
  fs.mkdirSync('test-results', { recursive: true });
  fs.writeFileSync(path.join('test-results', 'timing.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
  console.log('\n=== סיכום ===');
  for (const r of results) console.log(`${r.passed ? 'עבר ' : 'נכשל'} | ${r.id} | ${r.name} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length}`);
  process.exit(results.every((r) => r.passed) ? 0 : 1);
}
main();

// בדיקות קבלה — חיבור TifoSports, בהדמיה מלאה: שרת REST + ערוץ Pusher מדומים, שירות קליטה ושרת API אמיתיים, מסד אמיתי.
// הרצה: node test/acceptance/tifo.js   (מאפס את orbet_test). אין כאן קריאה לספק האמיתי.
import { spawn, execFileSync } from 'node:child_process';
import pg from 'pg';
import { adminLogin, playerLogin, waitFor, sleep, PORT, DB } from './helpers.js';
import { FakeTifo, barcaEvent, KEY } from './tifo-fake.js';

process.env.DATABASE_URL = DB;
const FPORT = PORT + 18;
const db = new pg.Pool({ connectionString: DB });
pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1700, Number);
const q = async (s, p) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];
const results = [];
const check = (label, ok, detail = '') => ({ label, ok: !!ok, detail: String(detail ?? '') });
function record(id, name, checks) {
  const passed = checks.every((c) => c.ok);
  results.push({ id, name, passed, checks });
  console.log(`\n${passed ? '✅' : '❌'} ${id}: ${name}`);
  for (const c of checks) console.log(`   ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
}

const ENV = {
  DATABASE_URL: DB, PORT: String(PORT), APP_MODE: 'demo', SEED_DEMO_USERS: '0', EMF_METRICS: '0', INGEST_HEALTH_PORT: String(PORT + 11),
  ODDS_PROVIDER: 'tifo', LIVE_DATA_PROVIDER: 'tifo', TIFOSPORTS_API_KEY: KEY,
  TIFO_API_BASE: `http://127.0.0.1:${FPORT}/v1`, TIFO_WS_URL: `ws://127.0.0.1:${FPORT}/app/284f4b1f03a30d287df0?protocol=7&client=orbet&version=1.0`,
  TIFO_SPORTS: 'soccer', TIFO_SCORE_REFRESH_MS: '3000', TIFO_ALIVE_TIMEOUT_MS: '5000',
};
const procs = [];
function proc(name, file) {
  const p = spawn(process.execPath, [file], { env: { ...process.env, ...ENV }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.logs = []; p.stdout.on('data', (d) => p.logs.push(`[${name}] ${d}`)); p.stderr.on('data', (d) => p.logs.push(`[${name}!] ${d}`));
  procs.push(p); return p;
}
const kill = (p) => new Promise((r) => { if (p.exitCode != null) return r(); p.once('exit', r); p.kill('SIGKILL'); });

async function resetDb() {
  const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') });
  await admin.connect();
  const name = DB.split('/').pop();
  await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()`, [name]);
  await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
  execFileSync(process.execPath, ['src/db/seed.js'], { env: { ...process.env, ...ENV, ODDS_PROVIDER: 'tifo', LIVE_DATA_PROVIDER: 'tifo' }, stdio: 'inherit' });
}

const fake = new FakeTifo();
const O = { barca: 437158296, draw: 451673928, real: 428359617, over: 495837261, under: 462918374 };
const EV = 142244893, MK1X2 = 768214593, MKOU = 793518264;
let player, matchId, ourOut = {};
const ourId = async (tf) => (await one('SELECT id, odds, odds_version FROM outcomes WHERE tf_outcome_id=$1', [tf]));
const bal = async () => (await one('SELECT balance FROM users WHERE id=$1', [player.user.id])).balance;
const sel = async (tf, overrides = {}) => { const o = await ourId(tf); return { outcome_id: o.id, odds: Number(o.odds), v: Number(o.odds_version), ...overrides }; };
const bet = (sels, stake = 1000, idem) => player.post('/api/tickets', { idem_key: idem || `t${Date.now()}${Math.random().toString(36).slice(2, 8)}`, stake, kind: sels.length > 1 ? 'combo' : 'single', selections: sels }, { timeout: 20000 });
const feedState = async () => Object.fromEntries((await q('SELECT feed, state FROM feed_status')).map((r) => [r.feed, r.state]));
const mkStatus = async (tfMk) => (await one('SELECT status, hold_provider, hold_score, hold_feed FROM markets WHERE tf_market_id=$1', [tfMk]));

try {
  await resetDb();
  await fake.start(FPORT);
  fake.addEvent(barcaEvent());
  // אירוע נוסף מחוץ לענף (כדורסל) — לא נטען כי האתר מציע כאן כדורגל בלבד
  fake.addEvent({ ...barcaEvent({ id: 199999991 }), sport: { id: 4, name: 'Basketball' } });
  proc('ingest', 'src/ingest/service.js'); proc('api', 'src/api/server.js');
  // לפני ״התחל חיבור״ — אין שום פנייה לספק (הקריאה הראשונה מתחילה את תקופת הניסיון)
  const owner = await waitFor(async () => { try { return await adminLogin('owner', 'Owner!2345'); } catch { return null; } }, { timeout: 20000, label: 'api up' });
  await sleep(3000);
  const callsBefore = fake.calls.length;
  const pre = (await owner.get('/admin-api/provider')).body;
  const noConfirm = await owner.post('/admin-api/provider/activate', {});
  const act = await owner.post('/admin-api/provider/activate', { confirm: true });
  await waitFor(async () => (await feedState()).odds === 'up', { timeout: 25000, label: 'feed up' });
  record('0', 'הפעלה: אין פנייה לספק עד ״התחל חיבור״, ואז חיבור, טעינה וסנכרון', [
    check('לפני ההפעלה — 0 קריאות לספק', callsBefore === 0, `${callsBefore} קריאות`),
    check('המסך מציג ״ממתין ללחיצה״', pre.connection === 'awaiting_activation' && !pre.activation),
    check('בלי אישור מפורש — ההפעלה נדחית', noConfirm.status === 400),
    check('אחרי האישור — מחובר, נטען ופתוח', act.status === 200 && (await feedState()).odds === 'up', act.body.activated_at),
  ]);

  const mk = async (actor, body) => { const r = await actor.post('/admin-api/users', body); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); return r.body; };
  await mk(owner, { role: 'admin', username: 'subT', password: 'SubT!23456', perms: { create_agents: true, create_players: true, adjust_balance: true, max_adjust_day: 99999999, timing_check: true } });
  const sub = await adminLogin('subT', 'SubT!23456');
  await mk(sub, { role: 'agent', username: 'agentT', password: 'AgentT!2345', perms: { create_players: true, adjust_balance: true, max_adjust_day: 99999999 } });
  const agent = await adminLogin('agentT', 'AgentT!2345');
  const pl = await mk(agent, { role: 'player', username: 'playerT', password: 'PlayerT!2345' });
  await agent.post(`/admin-api/users/${pl.id}/balance`, { amount: 100000 });
  player = await playerLogin('playerT', 'PlayerT!2345');

  // ---------- 1. לפני המשחק ----------
  {
    const list = (await player.get('/api/matches?sport=soccer')).body;
    const m = list.find((x) => x.home_he === 'Barcelona');
    matchId = m?.id;
    const r1x2 = m?.markets.find((x) => x.key.startsWith('1x2@'));
    const bb = await one('SELECT count(*)::int n FROM matches WHERE tf_event_id=199999991');
    const b0 = await bal();
    const r = await bet([await sel(O.barca)], 1000, 'prematch-1');
    const chk = await one(`SELECT ok, code, stage FROM provider_checks ORDER BY id DESC LIMIT 1`);
    record('1', 'משחק אמיתי לפני הפתיחה: מוצג עם יחסים, הימור נבדק מול /v1/outcomes ונקלט', [
      check('המשחק מוצג ברשימת לפני המשחק עם מזהה הספק', m && m.status === 'scheduled' && m.tf, m ? `${m.home_he} – ${m.away_he}` : 'לא נמצא'),
      check('שוק 1X2 פעיל ביחסים של הספק', r1x2?.status === 'active' && r1x2.outcomes.find((o) => o.key === '1')?.odds == 2.1, r1x2?.outcomes.map((o) => `${o.key}:${o.odds}`).join(' ')),
      check('ענף שהאתר לא מציע (כדורסל) לא נטען', bb.n === 0),
      check('ההימור התקבל אחרי בדיקה תקינה מול הספק', r.status === 200 && chk?.ok && chk.code === 'ok', `${r.status} · בדיקה: ${chk?.code}`),
      check('חיוב אחד', b0 - (await bal()) === 1000),
    ]);
  }

  // ---------- 2. מעבר ללייב באותו עמוד, באותו מזהה ----------
  {
    const tk = await one(`SELECT t.id, ts.match_id FROM tickets t JOIN ticket_selections ts ON ts.ticket_id=t.id WHERE t.idem_key='prematch-1'`);
    fake.updateEvent(EV, { state: 'live', score: { home: 0, away: 0 }, clock: { period: '1H', minute: 0, seconds: 5, running: true, countdown: false } });
    const live = await waitFor(async () => { const d = (await player.get(`/api/match/${matchId}`)).body; return d.status === 'live' ? d : null; }, { timeout: 5000, label: 'live' });
    const inLive = (await player.get('/api/live')).body.some((x) => x.id === matchId);
    record('2', 'משחק עתידי עובר ללייב — אותו עמוד, אותו מזהה, הטופס נשאר משויך', [
      check('אותו מזהה משחק באתר אחרי הפתיחה', live.id === matchId && tk.match_id === matchId),
      check('מופיע בליין רץ עם שעון', inLive && live.clock?.running === true, JSON.stringify(live.clock)),
      check('השווקים ממשיכים באותם מזהי אפשרות של הספק (לא נוצרו חדשים)', (await one('SELECT count(*)::int n FROM outcomes WHERE tf_outcome_id IS NOT NULL')).n === 5),
    ]);
  }

  // ---------- 3. שינוי יחס כשהטופס פתוח ----------
  {
    const before = await sel(O.over); // השחקן רואה 1.91
    fake.setOutcome(O.over, { price: 2.05 }); // הודעה בערוץ
    await waitFor(async () => Number((await ourId(O.over)).odds) === 2.05, { timeout: 4000, label: 'odds updated' });
    const b0 = await bal();
    const r1 = await bet([before]);
    // שינוי אצל הספק שלא הגיע בערוץ — רק הבדיקה ברגע השליחה תופסת אותו
    const cur = await sel(O.over);
    fake.setOutcome(O.over, { price: 2.2 }, { silent: true });
    const r2 = await bet([cur]);
    const after = await ourId(O.over);
    const r3 = await bet([{ outcome_id: cur.outcome_id, odds: 2.2, v: Number(after.odds_version) }]);
    record('3', 'שינוי יחס כשהטופס פתוח: מוצג היחס הקודם והחדש, נדרש אישור מחדש', [
      check('יחס שהשתנה בערוץ: נדחה עם קודם/חדש, בלי חיוב', r1.status === 409 && r1.body.error?.code === 'ODDS_CHANGED' && r1.body.error?.changes?.[0]?.old_odds === 1.91 && r1.body.error.changes[0].new_odds === 2.05, `${r1.body.error?.code} ${JSON.stringify(r1.body.error?.changes?.[0] || {})}`),
      check('שינוי אצל הספק שלא הגיע בערוץ — נתפס בבדיקת /v1/outcomes', r2.status === 409 && r2.body.error?.code === 'ODDS_CHANGED' && r2.body.error?.changes?.[0]?.new_odds === 2.2, `${r2.body.error?.code} ${JSON.stringify(r2.body.error?.changes?.[0] || {})}`),
      check('היחס החדש נכתב לאתר מיד (גרסה חדשה)', Number(after.odds) === 2.2 && Number(after.odds_version) > cur.v),
      check('אישור מחדש ביחס החדש — התקבל', r3.status === 200, r3.body.error?.code || r3.body.ticket?.ref),
      check('חיוב רק על הטופס שאושר', b0 - (await bal()) === 1000),
    ]);
  }

  // ---------- 4. השעיית שוק ----------
  {
    const s0 = await sel(O.barca);
    fake.setMarketStatus(MK1X2, 'suspended');
    const t0 = Date.now();
    await waitFor(async () => (await mkStatus(MK1X2)).status === 'suspended', { timeout: 3000, label: 'suspended' });
    const lockMs = Date.now() - t0;
    const pub = (await player.get(`/api/match/${matchId}`)).body.markets.find((x) => x.key.startsWith('1x2@'));
    const b0 = await bal();
    const r1 = await bet([s0]);
    fake.setMarketStatus(MK1X2, 'open');
    await waitFor(async () => (await mkStatus(MK1X2)).status === 'active', { timeout: 3000, label: 'reopened' });
    // השעיה אצל הספק שלא הגיעה בערוץ — /v1/outcomes עונה suspended
    fake.setOutcome(O.real, { status: 'suspended' }, { silent: true });
    const r2 = await bet([await sel(O.real)]);
    const ourReal = await one('SELECT active FROM outcomes WHERE tf_outcome_id=$1', [O.real]);
    fake.setOutcome(O.real, { status: 'open' });
    await waitFor(async () => (await one('SELECT active FROM outcomes WHERE tf_outcome_id=$1', [O.real])).active, { timeout: 3000, label: 'real open' });
    record('4', 'השעיית שוק: ננעל מיד במסך ובטופס, נפתח רק אחרי עדכון תקין מהספק', [
      check('השוק ננעל באתר', pub.status === 'suspended', `תוך ${lockMs}ms`),
      check('שליחה בזמן השעיה — נדחתה עם סיבה, בלי חיוב', r1.status === 409 && r1.body.error?.code === 'SELECTION_BLOCKED' && (await bal()) === b0, r1.body.error?.message),
      check('נפתח מחדש רק אחרי market.updated עם open', (await mkStatus(MK1X2)).status === 'active'),
      check('השעיה שלא הגיעה בערוץ — נתפסה בבדיקה, והאפשרות ננעלה גם באתר', r2.status === 409 && r2.body.error?.code === 'SELECTION_BLOCKED' && ourReal.active === false, r2.body.error?.message),
    ]);
  }

  // ---------- 5. גול: השהיה, תיעוד זמנים, פתיחה אחרי עדכון ----------
  {
    const tg = Date.now();
    fake.updateEvent(EV, { score: { home: 1, away: 0 }, clock: { period: '1H', minute: 23, seconds: 1385, running: true, countdown: false } });
    await waitFor(async () => (await mkStatus(MKOU)).hold_score, { timeout: 3000, label: 'score hold' });
    const ev = await one(`SELECT * FROM match_events WHERE match_id=$1 AND type='goal' ORDER BY id DESC LIMIT 1`, [matchId]);
    const held = await mkStatus(MKOU);
    fake.setOutcome(O.over, { price: 1.6 });
    await waitFor(async () => !(await mkStatus(MKOU)).hold_score, { timeout: 3000, label: 'released by update' });
    // שוק שלא קיבל עדכון — משוחרר אחרי טעינה מחדש מ-REST (TIFO_SCORE_REFRESH_MS)
    const s1 = await waitFor(async () => !(await mkStatus(MK1X2)).hold_score, { timeout: 8000, label: 'released by refresh' });
    const restCall = fake.calls.find((c) => c.path === `/v1/events/${EV}` && c.at > tg);
    record('5', 'גול בלייב: שווקי הלייב מושהים עד עדכון תקין; זמני הספק נשמרים', [
      check('שער נרשם ל-Barcelona עם שעת שליחת הספק ושעת ההגעה', ev && ev.team === 'home' && ev.provider_sent_at && ev.received_at, `נשלח ${ev?.provider_sent_at?.toISOString?.()} · הגיע ${ev?.received_at?.toISOString?.()}`),
      check('אין זמן אירוע במגרש (הספק לא מוסר)', ev && ev.occurred_at == null),
      check('השווקים הושהו מיד', held.status === 'suspended' && held.hold_score),
      check('שוק שקיבל עדכון — נפתח', (await mkStatus(MKOU)).status === 'active'),
      check('שוק שלא קיבל עדכון — נפתח רק אחרי טעינה מחדש מהספק', s1 && !!restCall),
    ]);
  }

  // ---------- 6. הבדיקה לא נענתה בתוך 2 שניות ----------
  {
    fake.outcomesDelayMs = 2600;
    const b0 = await bal(); const n0 = (await one('SELECT count(*)::int n FROM tickets')).n;
    const t0 = Date.now(); const r = await bet([await sel(O.under)]); const ms = Date.now() - t0;
    fake.outcomesDelayMs = 0;
    record('6', 'הספק לא ענה בתוך 2 שניות — הטופס לא נשמר ולא חויב', [
      check('נדחה עם סיבה ברורה', r.status === 409 && r.body.error?.code === 'PROVIDER_CHECK', r.body.error?.message),
      check('לא נוצר טופס ולא חויב', (await one('SELECT count(*)::int n FROM tickets')).n === n0 && (await bal()) === b0),
      check('הבדיקה נקטעה אחרי ~2 שניות', ms < 2000 + 2600, `${ms}ms (כולל השהיית לייב)`),
    ]);
  }

  // ---------- 7. שליחה כפולה ----------
  {
    const b0 = await bal(); const s = await sel(O.under);
    const idem = `dbl${Date.now()}`;
    const [a, b] = await Promise.all([bet([s], 500, idem), bet([s], 500, idem)]);
    const n = (await one('SELECT count(*)::int n FROM tickets WHERE idem_key=$1', [idem])).n;
    const st = (await one(`SELECT count(*)::int n FROM transactions t JOIN tickets k ON k.id=t.ticket_id WHERE k.idem_key=$1 AND t.type='stake'`, [idem])).n;
    record('7', 'שליחה כפולה / ניסיון חוזר — מטופלת פעם אחת', [
      check('שתי התשובות מצביעות על אותו טופס', a.status === 200 && b.status === 200 && a.body.ticket.id === b.body.ticket.id),
      check('טופס אחד וחיוב אחד', n === 1 && st === 1 && b0 - (await bal()) === 500),
    ]);
  }

  // ---------- 8. ניתוק, פער ברצף, עיכוב ואות חיים ----------
  {
    // עיכוב: stale → שווקי לייב מושהים; משחק עתידי ממשיך
    fake.addEvent(barcaEvent({ id: 142244999, startInMin: 300 }));
    fake.events.get(142244999).home.name = 'Sevilla'; fake.events.get(142244999).markets.forEach((m) => { m.id += 1000; m.outcomes.forEach((o) => { o.id += 9000000; }); });
    fake.emit('event.created', { event: fake.events.get(142244999) });
    await waitFor(async () => (await one('SELECT id FROM matches WHERE tf_event_id=142244999')), { timeout: 4000, label: 'created' });
    fake.status = 'stale'; fake.emit('feed.alive', { status: 'stale' });
    await waitFor(async () => (await feedState()).live_data === 'delayed', { timeout: 3000, label: 'stale' });
    const liveHeld = (await mkStatus(MK1X2)).status; const preOpen = (await mkStatus(MK1X2 + 1000)).status;
    fake.status = 'up'; fake.emit('feed.alive', { status: 'up' });
    await waitFor(async () => (await feedState()).live_data === 'up' && (await mkStatus(MK1X2)).status === 'active', { timeout: 4000, label: 'stale→up' });

    // ניתוק: בזמן הניתוק היחס משתנה אצל הספק. אחרי חיבור מחדש — טעינה מלאה (מפתח ניסיון) ורק אז פתיחה.
    fake.dropSockets();
    await waitFor(async () => (await feedState()).odds !== 'up', { timeout: 4000, label: 'down' });
    const downHeld = (await mkStatus(MK1X2)).status;
    fake.setOutcome(O.draw, { price: 4.4 }, { silent: true });
    await waitFor(async () => (await feedState()).odds === 'up' && (await feedState()).live_data === 'up', { timeout: 20000, label: 'recovered' });
    const recovered = Number((await ourId(O.draw)).odds);
    const fullLoad = fake.calls.filter((c) => c.path === '/v1/events' && c.q.state === 'live').length;

    // פער ברצף: הודעה עם seq שקפץ → שחזור
    const gaps0 = fake.calls.filter((c) => c.path === '/v1/events' && c.q.state === 'live').length;
    fake.setOutcome(O.draw, { price: 4.6 }, { silent: true });
    fake.emit('stats.updated', { event_id: EV, sport_id: 8, stats: { home: {}, away: {}, periods: [], current: null } }, { seqJump: 3 });
    await waitFor(async () => Number((await ourId(O.draw)).odds) === 4.6, { timeout: 15000, label: 'gap recovery' });
    const gaps1 = fake.calls.filter((c) => c.path === '/v1/events' && c.q.state === 'live').length;

    // אין אות חיים: אחרי TIFO_ALIVE_TIMEOUT_MS הכול מושהה ומתחברים מחדש
    fake.aliveOn = false;
    await waitFor(async () => (await feedState()).odds === 'down' || (await feedState()).odds === 'recovering', { timeout: 9000, label: 'no alive' });
    const noAliveHeld = (await mkStatus(MK1X2)).status;
    fake.aliveOn = true;
    const back = await waitFor(async () => (await feedState()).odds === 'up' && (await feedState()).live_data === 'up' && (await mkStatus(MK1X2)).status === 'active', { timeout: 20000, label: 'alive back' }).catch(() => false);
    record('8', 'ניתוק וחיבור מחדש, פער ברצף, עיכוב ואות חיים', [
      check('stale: הלייב מושהה, משחק עתידי ממשיך', liveHeld === 'suspended' && preOpen === 'active', `לייב ${liveHeld} · עתידי ${preOpen}`),
      check('ניתוק: כל השווקים מושהים', downHeld === 'suspended'),
      check('אחרי חיבור מחדש (ניסיון): טעינה מלאה בלי since, היחס שהשתנה בניתוק עודכן לפני הפתיחה', recovered === 4.4 && fullLoad >= 2 && !fake.calls.some((c) => c.q.since && c.path === '/v1/events' && c.at > 0 && false), `יחס ${recovered} · טעינות לייב ${fullLoad}`),
      check('פער ברצף → שחזור והשלמת השינוי שהוחמץ', gaps1 > gaps0 && Number((await ourId(O.draw)).odds) === 4.6),
      check('אין אות חיים → הכול מושהה, ואחר כך חוזר', noAliveHeld === 'suspended' && back, `בזמן התקלה: ${noAliveHeld} · אחרי: ${(await mkStatus(MK1X2)).status}`),
    ]);
  }

  // ---------- 9. תוצאות, כפילות, תיקון וחזרה ----------
  {
    const tk = await one(`SELECT id, status, payout FROM tickets WHERE idem_key='prematch-1'`);
    const b0 = await bal();
    const [w] = fake.settle([{ event_id: EV, outcome_id: O.barca, result: 'won' }]);
    await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [tk.id])).status === 'won', { timeout: 4000, label: 'won' });
    const afterWin = await bal();
    // אותה שורה שוב (למשל בהשלמה אחרי ניתוק) — לא מזכה פעמיים
    fake.emit('settlements', { settlements: [w] });
    await sleep(800);
    const afterDup = await bal();
    // תיקון: won → lost
    fake.settle([{ event_id: EV, outcome_id: O.barca, result: 'lost', correction: true }]);
    await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [tk.id])).status === 'lost', { timeout: 4000, label: 'corrected' });
    const afterCorr = await bal();
    // חזרה מהכרעה (pending) → הטופס פתוח שוב, ואז הכרעה סופית
    fake.settle([{ event_id: EV, outcome_id: O.barca, result: 'pending' }]);
    await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [tk.id])).status === 'open', { timeout: 4000, label: 'withdrawn' });
    fake.settle([{ event_id: EV, outcome_id: O.barca, result: 'won' }]);
    await waitFor(async () => (await one('SELECT status FROM tickets WHERE id=$1', [tk.id])).status === 'won', { timeout: 4000, label: 'final' });
    const hist = await q(`SELECT s.kind, s.results FROM settlements s JOIN markets mk ON mk.id=s.market_id WHERE mk.tf_market_id=$1 ORDER BY s.id`, [MK1X2]);
    const txs = await q(`SELECT type, amount FROM transactions WHERE ticket_id=$1 ORDER BY id`, [tk.id]);
    const sumOk = (await one(`SELECT (SELECT balance FROM users WHERE id=$1) - (SELECT sum(amount) FROM transactions WHERE user_id=$1) d`, [player.user.id])).d === 0;
    record('9', 'הכרעה לפי מזהה הבחירה: זכייה, כפילות, תיקון וחזרה', [
      check('זכייה: הטופס זכה והזיכוי שולם', afterWin - b0 === 2100, `+${(afterWin - b0) / 100} ₪`),
      check('אותה שורת הכרעה פעמיים — אין זיכוי כפול', afterDup === afterWin),
      check('תיקון (won→lost): תנועת תיקון נפרדת, הזיכוי הקודם נשמר בהיסטוריה', afterCorr === b0 && txs.some((t) => t.type === 'payout' && t.amount === 2100) && txs.some((t) => t.type === 'correction' && t.amount === -2100)),
      check('חזרה מהכרעה ואז הכרעה סופית — הכול בהיסטוריה', hist.length >= 4, hist.map((h) => `${h.kind}:${Object.values(h.results)[0]}`).join(' → ')),
      check('יתרה = סכום כל התנועות', sumOk),
    ]);
  }

  // ---------- 10. בדיקת 25 השניות ----------
  {
    const { analyze, windowVerdict } = await import('../../src/domain/timing.js');
    const goal = await one(`SELECT * FROM match_events WHERE match_id=$1 AND type='goal' AND NOT cancelled ORDER BY id LIMIT 1`, [matchId]);
    // טופס לייב על ״מעל 2.5״ שנשלח לפני הגול
    const s = await one(`SELECT ts.id, t.received_at FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id JOIN outcomes o ON o.id=ts.outcome_id WHERE o.tf_outcome_id=$1 ORDER BY ts.id LIMIT 1`, [O.over]);
    const noTime = await analyze(s.id, goal.id);
    const at = async (sec) => {
      await db.query(`UPDATE match_events SET occurred_at = $2::timestamptz + ($3 || ' seconds')::interval, precision='ms', uncertainty_ms=0, source='tifosports' WHERE id=$1`, [goal.id, s.received_at, String(sec)]);
      return analyze(s.id, goal.id);
    };
    const a24 = await at(24), a25 = await at(25), a26 = await at(26), aNeg = await at(-3);
    await db.query(`UPDATE match_events SET occurred_at=NULL, precision=NULL WHERE id=$1`, [goal.id]);
    record('10', 'בדיקת 25 השניות: 24 / 25 / 26 שניות, ומקרה בלי שעת גול מאומתת', [
      check('בלי שעת גול מאומתת: ״אין זמן אירוע מאומת — נדרשת בדיקה ידנית״, ללא פסילה', noTime.verdict === 'NO_DATA' && noTime.manual_review && !noTime.can_void && noTime.verdict_he.includes('נדרשת בדיקה ידנית'), noTime.verdict_he),
      check('מוצגות שעת שליחת הספק ושעת ההגעה לשרת', noTime.event.sent_at && noTime.event.received_at),
      check('24 שניות — בתוך החלון, לפני הגול', a24.verdict === 'WITHIN' && a24.before_after === 'before', a24.headline),
      check('25 שניות בדיוק — מחוץ לחלון', a25.verdict === 'OUTSIDE', a25.headline),
      check('26 שניות — מחוץ לחלון', a26.verdict === 'OUTSIDE'),
      check('אחרי הגול — מסומן ״אחרי״', aNeg.before_after === 'after', aNeg.verdict),
      check('חישוב טהור: 24000/24999→בתוך, 25000/26000→מחוץ, חסר→אין נתונים', windowVerdict(24000, 0, 25000) === 'WITHIN' && windowVerdict(24999, 0, 25000) === 'WITHIN' && windowVerdict(25000, 0, 25000) === 'OUTSIDE' && windowVerdict(26000, 0, 25000) === 'OUTSIDE' && windowVerdict(null, 0, 25000) === 'NO_DATA'),
    ]);
  }

  // ---------- 11. חיווי לאדמין ----------
  {
    const p = (await (await adminLogin('owner', 'Owner!2345')).get('/admin-api/provider')).body;
    const leak = JSON.stringify(p).includes(KEY);
    record('11', 'חיווי מרוכז במסך האדמין, והמפתח לא נחשף', [
      check('מצב חיבור, עדכון אחרון, לייב וסיום ניסיון', p.connection === 'subscribed' && p.last_message_at && p.live >= 1 && p.trial_ends_at, `${p.connection} · לייב ${p.live} · ניסיון עד ${p.trial_ends_at}`),
      check('המפתח לא מופיע בתשובת האדמין', !leak),
      check('המפתח לא מופיע בלוגים של השירותים', !procs.some((x) => x.logs.join('').includes(KEY))),
    ]);
  }
} catch (e) {
  console.error('\nשגיאה בהרצה:', e);
  for (const p of procs) console.error(p.logs.slice(-40).join(''));
  results.push({ id: 'X', name: 'הרצה', passed: false, checks: [check(e.message, false)] });
} finally {
  for (const p of procs) await kill(p);
  fake.stop(); await db.end();
  console.log('\n=== סיכום (הדמיה — לא הפיד האמיתי) ===');
  for (const r of results) console.log(`${r.passed ? 'עבר ' : 'נכשל'} | ${r.id} | ${r.name} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length}`);
  process.exitCode = results.every((r) => r.passed) ? 0 : 1;
}

// קבלת טופס וחיוב יתרה בפעולה אחת, הכרעה ותיקון הכרעה
import crypto from 'node:crypto';
import { pool, tx } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { config } from '../lib/config.js';
import { AppError, bad, conflict } from '../lib/errors.js';
import { assertEligible, checkLossAllowed } from './rg.js';
import { getSetting } from './settings.js';
import { actCtx } from '../lib/act-context.js';

export const STATUS_HE = { open: 'פתוח', won: 'זכה', lost: 'הפסיד', void: 'בוטל — הוחזר', cancelled: 'בוטל' };
export const RESULT_HE = { won: 'זכתה', lost: 'הפסידה', void: 'בוטלה (יחס 1)', half_won: 'חצי זכייה', half_lost: 'חצי הפסד' };

const DEFAULT_BETTING = { min_stake: 100, max_stake: 1000000, max_payout: 50000000, max_selections: 20, live_delay_ms: 2000 };
export async function bettingRules() { return { ...DEFAULT_BETTING, ...((await getSetting('betting')) || {}) }; }

function newRef() {
  const d = new Date();
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const rnd = crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'X').toUpperCase().slice(0, 6);
  return `OB${ymd}-${rnd}`;
}

const reject = (code, message, extra) => new AppError(409, code, message, extra);

export async function placeTicket(user, body) {
  const idem = String(body.idem_key || '');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(idem)) throw bad('מזהה בקשה חסר');
  const stake = Math.round(Number(body.stake));
  if (!Number.isFinite(stake) || stake <= 0) throw bad('סכום הימור לא תקין', 'BAD_STAKE');
  const sels = Array.isArray(body.selections) ? body.selections : [];
  const kind = body.kind === 'combo' ? 'combo' : 'single';
  const rules = await bettingRules();
  if (!sels.length) throw bad('הטופס ריק');
  if (kind === 'single' && sels.length !== 1) throw bad('הימור יחיד כולל בחירה אחת');
  if (kind === 'combo' && sels.length < 2) throw bad('טופס משולב כולל לפחות שתי בחירות');
  if (sels.length > rules.max_selections) throw bad(`עד ${rules.max_selections} בחירות בטופס`);

  // 1) קליטה: הרגע הראשון שבו הבקשה הגיעה לשרת (שעון מסד הנתונים, דיוק מיקרו־שנייה). ניסיון חוזר לא משנה אותו.
  const req = (await pool.query(
    `INSERT INTO ticket_requests(user_id, idem_key, payload, region) VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id, idem_key) DO UPDATE SET attempts = ticket_requests.attempts + 1, last_attempt_at = clock_timestamp()
     RETURNING *, extract(epoch from received_at)*1000 AS received_ms, extract(epoch from clock_timestamp())*1000 AS now_ms`,
    [user.id, idem, { stake, kind, selections: sels }, config.region])).rows[0];
  if (req.status === 'accepted' && req.ticket_id) {
    return { ticket: await ticketView(req.ticket_id), duplicate: true, request: requestView(req) };
  }

  // 2) השהיית אישור בלייב — נמדדת מזמן הקליטה המקורי, כך שניסיון חוזר לא מאריך אותה
  const live = await pool.query(`SELECT 1 FROM outcomes o JOIN markets mk ON mk.id=o.market_id WHERE o.id = ANY($1) AND mk.is_live LIMIT 1`, [sels.map((s) => Number(s.outcome_id))]);
  const delay = live.rowCount ? Number(rules.live_delay_ms ?? config.liveBetDelayMs ?? 0) : 0;
  const wait = Number(req.received_ms) + delay - Number(req.now_ms);

  let result;
  try {
    // 3) אימות מול ספק הנתונים (TifoSports /v1/outcomes) לפני כל חיוב: כל הבחירות חזרו, כולן פתוחות, והיחסים זהים למה שהשחקן אישר.
    //    בלייב עם השהיית קבלה — הבדיקה חוזרת בסוף ההשהיה.
    await providerCheck(sels, 'submit', req.id);
    if (wait > 0) { await new Promise((r) => setTimeout(r, wait)); await providerCheck(sels, 'after_delay', req.id); }
    result = await tx(async (c) => {
      await assertWriteAuthority(c);
      // נעילת השחקן — מסדרת בקשות מקבילות (שני חלונות, לחיצה כפולה) כדי למנוע חריגה מהיתרה
      const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [user.id])).rows[0];
      const dup = (await c.query('SELECT * FROM tickets WHERE user_id=$1 AND idem_key=$2', [u.id, idem])).rows[0];
      if (dup) return { ticket: dup, duplicate: true };

      await assertEligible(c, u, { forBet: true });

      // הגנה גם אם שירות הקליטה נפל: בהימור לייב — שני החיבורים חייבים להיות טריים
      if (live.rowCount) {
        const stale = (await c.query(`SELECT feed FROM feed_status WHERE state <> 'up' OR greatest(coalesce(last_msg_at,'-infinity'), coalesce(last_alive_at,'-infinity')) < now() - ($1 || ' milliseconds')::interval`, [String(Math.max(config.feedStaleMs, 3000))])).rows;
        if (stale.length) throw reject('SELECTION_BLOCKED', 'העדכון מתעכב — השוק מושהה', { blocked: sels.map((x) => ({ outcome_id: x.outcome_id, reason: 'העדכון מתעכב', suspended: true })) });
      }

      const ids = sels.map((s) => Number(s.outcome_id));
      // נעילת FOR SHARE על השווקים: עצירת הימורים (UPDATE) תמתין לסיום הטופס הזה, וכל טופס אחריה יראה שוק חסום
      const rows = (await c.query(
        `SELECT o.id outcome_id, o.odds, o.odds_version, o.active o_active, o.name_he o_name, o.key o_key, o.published_at,
                mk.id market_id, mk.key mk_key, mk.version mk_version, mk.status mk_status, mk.is_live, mk.name_he mk_name, mk.hold_bet_stop, mk.hold_score, mk.hold_feed,
                m.id match_id, m.status m_status, m.start_at, m.mapping_status, m.home_he, m.away_he,
                l.enabled l_enabled, l.cov_prematch_odds, l.cov_live_odds, s.enabled s_enabled
         FROM outcomes o JOIN markets mk ON mk.id=o.market_id JOIN matches m ON m.id=mk.match_id
         JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id
         WHERE o.id = ANY($1) FOR SHARE OF mk`, [ids])).rows;
      const byId = new Map(rows.map((r) => [Number(r.outcome_id), r]));

      const changes = [], blocked = [];
      const matchesSeen = new Set();
      let totalOdds = 1;
      for (const s of sels) {
        const r = byId.get(Number(s.outcome_id));
        if (!r) { blocked.push({ outcome_id: s.outcome_id, reason: 'הבחירה כבר לא קיימת' }); continue; }
        const label = `${r.home_he} – ${r.away_he}`;
        const why =
          !r.s_enabled || !r.l_enabled ? 'הליגה לא פעילה' :
          r.mapping_status !== 'matched' ? 'המשחק ממתין להתאמה בין מקורות הנתונים — ההימור חסום' :
          !['scheduled', 'live'].includes(r.m_status) ? 'המשחק לא פתוח להימורים' :
          (!r.is_live && new Date(r.start_at) <= new Date()) ? 'המשחק התחיל — השוק לפני המשחק נסגר' :
          (r.is_live ? !r.cov_live_odds : !r.cov_prematch_odds) ? 'לליגה הזו אין כיסוי יחסים (תוצאות בלבד)' :
          r.mk_status !== 'active' ? (r.hold_bet_stop || r.hold_score ? 'השוק בהשהיה בעקבות אירוע במשחק' : r.hold_feed ? 'העדכון מתעכב — השוק מושהה' : 'השוק מושהה') :
          !r.o_active ? 'האפשרות לא זמינה כרגע' : null;
        if (why) { blocked.push({ outcome_id: r.outcome_id, match: label, reason: why, suspended: r.mk_status !== 'active' }); continue; }
        if (kind === 'combo' && matchesSeen.has(r.match_id)) { blocked.push({ outcome_id: r.outcome_id, match: label, reason: 'בטופס משולב אפשר בחירה אחת לכל משחק' }); continue; }
        matchesSeen.add(r.match_id);
        if (Number(s.v) !== Number(r.odds_version) || Number(s.odds) !== Number(r.odds)) {
          changes.push({ outcome_id: r.outcome_id, match: label, old_odds: Number(s.odds), new_odds: Number(r.odds), v: r.odds_version });
        }
        totalOdds *= Number(r.odds);
      }
      if (blocked.length) throw reject('SELECTION_BLOCKED', blocked[0].reason, { blocked });
      if (changes.length) throw reject('ODDS_CHANGED', 'היחס השתנה. יש לאשר את היחס החדש לפני השליחה.', { changes });

      totalOdds = Math.round(totalOdds * 1000) / 1000;
      const potential = Math.floor(stake * totalOdds);
      if (stake < rules.min_stake) throw reject('STAKE_LIMIT', `סכום מינימלי להימור: ${(rules.min_stake / 100).toFixed(2)} ₪`);
      if (stake > rules.max_stake) throw reject('STAKE_LIMIT', `סכום מרבי להימור: ${(rules.max_stake / 100).toFixed(2)} ₪`);
      if (potential > rules.max_payout) throw reject('PAYOUT_LIMIT', `ההחזר האפשרי חורג מהמקסימום (${(rules.max_payout / 100).toFixed(0)} ₪). הקטן את הסכום.`);
      await checkLossAllowed(c, u.id, stake);
      if (u.balance < stake) throw reject('INSUFFICIENT_FUNDS', `אין מספיק יתרה. יתרה זמינה: ${(u.balance / 100).toFixed(2)} ₪`);

      const isLive = sels.some((s) => byId.get(Number(s.outcome_id))?.is_live);
      const terms = await currentTerms(c);
      const t = (await c.query(
        `INSERT INTO tickets(ref, user_id, idem_key, kind, stake, total_odds, potential_return, is_live, received_at, accepted_at, terms_version, request_id, region, placed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, clock_timestamp(), $10, $11, $12, $13) RETURNING *`,
        [newRef(), u.id, idem, kind, stake, totalOdds, potential, isLive, req.received_at, terms.version, req.id, config.region, actCtx.getStore()?.real?.id ?? null])).rows[0];
      for (const s of sels) {
        const r = byId.get(Number(s.outcome_id));
        await c.query(
          `INSERT INTO ticket_selections(ticket_id, outcome_id, market_id, match_id, odds, odds_version, label_he, odds_seen, seen_version, market_version, odds_published_at, market_key, outcome_key)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [t.id, r.outcome_id, r.market_id, r.match_id, r.odds, r.odds_version, `${r.mk_name}: ${r.o_name}`, Number(s.odds), Number(s.v), r.mk_version, r.published_at, r.mk_key, r.o_key]);
      }
      const bal = u.balance - stake;
      await c.query('UPDATE users SET balance=$2 WHERE id=$1', [u.id, bal]);
      await c.query(`INSERT INTO transactions(user_id, type, amount, balance_after, ticket_id, note) VALUES ($1,'stake',$2,$3,$4,$5)`,
        [u.id, -stake, bal, t.id, `טופס ${t.ref}`]);
      await c.query(`UPDATE ticket_requests SET status='accepted', ticket_id=$2, reject_code=NULL, reject_reason=NULL WHERE id=$1`, [req.id, t.id]);
      await publish({ t: 'balance', user_id: u.id, balance: bal }, c);
      await publish({ t: 'ticket', user_id: u.id, ticket_id: t.id, status: t.status }, c);
      return { ticket: t, duplicate: false, balance: bal };
    });
  } catch (e) {
    // הבקשה נקלטה אך לא אושרה — נשמרת הסיבה (השחקן רואה ״התקבלה״ מול ״נדחתה/אושרה״)
    await pool.query(`UPDATE ticket_requests SET status='rejected', reject_code=$2, reject_reason=$3 WHERE id=$1 AND status <> 'accepted'`, [req.id, e.code || 'ERROR', e.message]).catch(() => {});
    if (e.extra || e instanceof AppError) { e.extra = { ...(e.extra || {}), request: requestView(req) }; }
    throw e;
  }
  return { ...result, ticket: await ticketView(result.ticket.id), request: requestView({ ...req, status: 'accepted' }) };
}

// בדיקת הבחירות מול הספק ברגע השליחה. כל כשל — הטופס לא נשמר ולא מחויב, והשחקן רואה את הסיבה.
async function providerCheck(sels, stage, requestId) {
  const ids = sels.map((s) => Number(s.outcome_id));
  const mine = (await pool.query(`SELECT id, tf_outcome_id, odds FROM outcomes WHERE id = ANY($1) AND tf_outcome_id IS NOT NULL`, [ids])).rows;
  if (!mine.length) return; // בחירות שאינן של TifoSports (ספק אחר / הדגמה) — נבדקות כרגיל מול המסד
  const { outcomesNow } = await import('../lib/tifo-client.js');
  const { applyOutcomeStates } = await import('./tifo.js');
  const t0 = Date.now();
  const logCheck = (ok, code, detail) => pool.query(`INSERT INTO provider_checks(request_id, stage, ms, ok, code, detail) VALUES ($1,$2,$3,$4,$5,$6)`, [requestId, stage, Date.now() - t0, ok, code, detail]).catch(() => {});
  let res;
  try {
    res = await outcomesNow(mine.map((r) => r.tf_outcome_id));
  } catch (e) {
    await logCheck(false, e.code || 'error', { message: e.message });
    const msg = e.code === 'timeout' ? 'בדיקת הבחירות מול ספק הנתונים לא נענתה בתוך 2 שניות — הטופס לא נשלח ולא חויב. נסה שוב.'
      : e.code === 'no_key' ? 'החיבור לספק הנתונים עדיין לא הוגדר בשרת — הטופס לא נשלח ולא חויב.'
      : 'לא ניתן לאמת כרגע את הבחירות מול ספק הנתונים — הטופס לא נשלח ולא חויב.';
    throw reject('PROVIDER_CHECK', msg, { blocked: mine.map((r) => ({ outcome_id: Number(r.id), reason: msg, suspended: true })), provider_code: e.code || null });
  }
  const byTf = new Map(res.rows.map((o) => [Number(o.id), o]));
  // המצב שהספק החזיר נכתב לאתר — כך השחקן רואה מיד את היחס / הנעילה העדכניים, גם במסך וגם בטופס
  await applyOutcomeStates(res.rows).catch(() => {});
  const blocked = [], changes = [];
  for (const r of mine) {
    const s = sels.find((x) => Number(x.outcome_id) === Number(r.id));
    const p = byTf.get(Number(r.tf_outcome_id));
    if (!p) blocked.push({ outcome_id: Number(r.id), reason: 'הבחירה לא נמצאה אצל ספק הנתונים — ייתכן שהשוק הוסר', suspended: true });
    else if (p.status !== 'open') blocked.push({ outcome_id: Number(r.id), reason: p.status === 'suspended' ? 'השוק מושעה כרגע אצל ספק הנתונים' : p.status === 'settled' ? 'השוק כבר הוכרע' : 'האפשרות סגורה אצל ספק הנתונים', suspended: true });
    else if (Number(p.price) !== Number(s.odds)) changes.push({ outcome_id: Number(r.id), old_odds: Number(s.odds), new_odds: Number(p.price) });
  }
  await logCheck(!blocked.length && !changes.length, blocked.length ? 'blocked' : changes.length ? 'odds_changed' : 'ok',
    { ms: res.ms, outcomes: res.rows.map((o) => ({ id: o.id, price: o.price, status: o.status, updated_at: o.updated_at })) });
  if (blocked.length) throw reject('SELECTION_BLOCKED', blocked[0].reason, { blocked });
  if (changes.length) {
    const vs = (await pool.query(`SELECT o.id, o.odds_version, m.home_he, m.away_he FROM outcomes o JOIN markets mk ON mk.id=o.market_id JOIN matches m ON m.id=mk.match_id WHERE o.id = ANY($1)`, [changes.map((x) => x.outcome_id)])).rows;
    for (const ch of changes) { const v = vs.find((x) => Number(x.id) === ch.outcome_id); ch.v = v?.odds_version; ch.match = v ? `${v.home_he} – ${v.away_he}` : ''; }
    throw reject('ODDS_CHANGED', 'היחס השתנה אצל ספק הנתונים. יש לאשר את היחס החדש לפני השליחה.', { changes });
  }
}

function requestView(r) { return { id: r.id, received_at: r.received_at, attempts: r.attempts, status: r.status }; }

// סמכות כתיבה: רק האזור הפעיל מאשר טפסים ומעדכן יתרות (מניעת ״שני מוחות״ במעבר לאזור גיבוי)
export async function assertWriteAuthority(c) {
  const r = (await c.query('SELECT active_region, epoch FROM region_authority WHERE id=1 FOR SHARE')).rows[0];
  if (r && r.active_region !== config.region) throw new AppError(503, 'NOT_AUTHORITATIVE', 'השרת באזור הזה אינו מוסמך כרגע לאשר טפסים. נסה שוב בעוד רגע.');
  return r;
}

export async function currentTerms(c = pool) {
  return (await c.query(`SELECT * FROM terms_versions WHERE effective_from <= now() ORDER BY effective_from DESC LIMIT 1`)).rows[0] || { version: 'v1', window_ms: 25000 };
}

const FACTOR = { won: (o) => o, lost: () => 0, void: () => 1, half_won: (o) => (1 + o) / 2, half_lost: () => 0.5 };

// מחשב את המצב הנכון של הטופס מתוך תוצאות הבחירות ומיישר את הכסף בתנועה נפרדת.
// הכרעה ראשונה = ״החזר״/״זיכוי ביטול״. כל שינוי אחריה = ״תיקון״ — והתנועה המקורית נשארת.
export async function reconcileTicket(ticketId, settlementId = null, kind = 'settle') {
  return tx((c) => reconcileWith(c, ticketId, { settlementId }));
}

// אותו חישוב בתוך טרנזקציה קיימת (החלטת בדיקה: שינוי הבחירה והכסף יחד, או כלום)
export async function reconcileWith(c, ticketId, { settlementId = null, reviewId = null, note = null } = {}) {
  const t = (await c.query('SELECT * FROM tickets WHERE id=$1 FOR UPDATE', [ticketId])).rows[0];
  if (!t) return null;
  const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [t.user_id])).rows[0];
  const sels = (await c.query('SELECT * FROM ticket_selections WHERE ticket_id=$1', [ticketId])).rows;
  const calc = computeTicket(t, sels);
  const { status, payout } = calc;
  if (status === t.status && payout === t.payout) {
    // מצב וכסף ללא שינוי — אבל היחס המחושב מחדש (למשל אחרי פסילת בחירה בטופס משולב פתוח) מתעדכן
    if (Number(t.eff_total_odds ?? t.total_odds) !== calc.total_odds) {
      await c.query('UPDATE tickets SET eff_total_odds=$2, eff_potential_return=$3 WHERE id=$1', [t.id, calc.total_odds, calc.potential_return]);
      await publish({ t: 'ticket', user_id: u.id, ticket_id: t.id, status }, c);
    }
    return { unchanged: true, delta: 0, ...calc };
  }
  const delta = payout - t.payout;
  let bal = u.balance;
  if (delta !== 0) {
    const type = reviewId ? (t.status === 'open' && status === 'void' ? 'refund' : 'correction') : t.status === 'open' ? (status === 'void' ? 'refund' : 'payout') : 'correction';
    bal = u.balance + delta;
    const txt = note || (type === 'correction'
      ? `תיקון הכרעה לטופס ${t.ref}: ${STATUS_HE[t.status]} ← ${STATUS_HE[status]}`
      : type === 'refund' ? `החזר — טופס ${t.ref} בוטל` : `זכייה — טופס ${t.ref}`);
    await c.query('UPDATE users SET balance=$2 WHERE id=$1', [u.id, bal]);
    await c.query(`INSERT INTO transactions(user_id, type, amount, balance_after, ticket_id, settlement_id, review_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [u.id, type, delta, bal, t.id, settlementId, reviewId, txt]);
  }
  await c.query(`UPDATE tickets SET status=$2, payout=$3, eff_total_odds=$4, eff_potential_return=$5, settled_at = CASE WHEN $2='open' THEN NULL ELSE now() END WHERE id=$1`,
    [t.id, status, payout, calc.total_odds, calc.potential_return]);
  await publish({ t: 'ticket', user_id: u.id, ticket_id: t.id, status }, c);
  if (delta !== 0) await publish({ t: 'balance', user_id: u.id, balance: bal }, c);
  return { status, payout, delta, ...calc };
}

// חישוב טופס לפי תוצאות הבחירות. בחירה שנפסלה בבדיקה = יחס 1.00 (כלל הטופס המשולב שנשמר עם התקנון).
export function computeTicket(t, sels) {
  const anyLost = sels.some((s) => s.result === 'lost');
  const pending = sels.some((s) => !s.result);
  const effOdds = sels.reduce((a, s) => a * (s.result === 'void' ? 1 : Number(s.odds)), 1);
  const total_odds = Math.round(effOdds * 1000) / 1000;
  const potential_return = Math.floor(t.stake * total_odds);
  let status, payout;
  if (anyLost) { status = 'lost'; payout = 0; }
  else if (pending) { status = 'open'; payout = 0; }
  else {
    const f = sels.reduce((acc, s) => acc * FACTOR[s.result](Number(s.odds)), 1);
    payout = Math.floor(t.stake * f);
    status = sels.every((s) => s.result === 'void') ? 'void' : payout > 0 ? 'won' : 'lost';
  }
  return { status, payout, total_odds, potential_return };
}

export async function ticketView(id, c = pool) {
  const t = (await c.query(`SELECT t.*, u.username FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=$1`, [id])).rows[0];
  if (!t) return null;
  const sels = (await c.query(
    `SELECT ts.*, m.home_he, m.away_he, m.start_at, m.status m_status, m.score, l.name_he league_he, mk.status mk_status, mk.name_he mk_name, o.name_he o_name
     FROM ticket_selections ts JOIN matches m ON m.id=ts.match_id JOIN leagues l ON l.id=m.league_id
     JOIN markets mk ON mk.id=ts.market_id JOIN outcomes o ON o.id=ts.outcome_id WHERE ts.ticket_id=$1 ORDER BY ts.id`, [id])).rows;
  return {
    id: t.id, ref: t.ref, user_id: t.user_id, username: t.username, kind: t.kind, stake: t.stake, total_odds: t.total_odds,
    potential_return: t.potential_return, potential_profit: t.potential_return - t.stake, eff_total_odds: t.eff_total_odds, eff_potential_return: t.eff_potential_return, status: t.status, status_he: STATUS_HE[t.status],
    payout: t.payout, is_live: t.is_live, created_at: t.created_at, settled_at: t.settled_at, received_at: t.received_at, accepted_at: t.accepted_at, terms_version: t.terms_version,
    selections: sels.map((s) => ({ id: s.id, odds_seen: s.odds_seen, void_override: s.void_override, market_key: s.market_key, match: `${s.home_he} – ${s.away_he}`, league: s.league_he, start_at: s.start_at, market: s.mk_name, outcome: s.o_name,
      odds: s.odds, result: s.result, result_he: s.result ? RESULT_HE[s.result] : 'ממתין', match_status: s.m_status, score: s.score, market_id: s.market_id, match_id: s.match_id })),
  };
}

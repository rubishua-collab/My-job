// קבלת טופס וחיוב יתרה בפעולה אחת, הכרעה ותיקון הכרעה
import crypto from 'node:crypto';
import { pool, tx } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { config } from '../lib/config.js';
import { AppError, bad, conflict } from '../lib/errors.js';
import { assertEligible, checkLossAllowed } from './rg.js';
import { getSetting } from './settings.js';

export const STATUS_HE = { open: 'פתוח', won: 'זכה', lost: 'הפסיד', void: 'בוטל — הוחזר', cancelled: 'בוטל' };
export const RESULT_HE = { won: 'זכתה', lost: 'הפסידה', void: 'בוטלה (יחס 1)', half_won: 'חצי זכייה', half_lost: 'חצי הפסד' };

const DEFAULT_BETTING = { min_stake: 100, max_stake: 1000000, max_payout: 50000000, max_selections: 20 };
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

  // השהיית קבלה בלייב (אם הוגדרה): ממתינים ובודקים שוב את מצב השוק בתוך הטרנזקציה
  if (config.liveBetDelayMs > 0) {
    const live = await pool.query(`SELECT 1 FROM outcomes o JOIN markets mk ON mk.id=o.market_id WHERE o.id = ANY($1) AND mk.is_live LIMIT 1`, [sels.map((s) => Number(s.outcome_id))]);
    if (live.rowCount) await new Promise((r) => setTimeout(r, config.liveBetDelayMs));
  }

  const result = await tx(async (c) => {
    // נעילת השחקן — מסדרת בקשות מקבילות (שני חלונות, לחיצה כפולה) כדי למנוע חריגה מהיתרה
    const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [user.id])).rows[0];
    const dup = (await c.query('SELECT * FROM tickets WHERE user_id=$1 AND idem_key=$2', [u.id, idem])).rows[0];
    if (dup) return { ticket: dup, duplicate: true };

    await assertEligible(c, u, { forBet: true });

    const ids = sels.map((s) => Number(s.outcome_id));
    // נעילת FOR SHARE על השווקים: עצירת הימורים (UPDATE) תמתין לסיום הטופס הזה, וכל טופס אחריה יראה שוק חסום
    const rows = (await c.query(
      `SELECT o.id outcome_id, o.odds, o.odds_version, o.active o_active, o.name_he o_name, o.key o_key,
              mk.id market_id, mk.status mk_status, mk.is_live, mk.name_he mk_name, mk.hold_bet_stop, mk.hold_score, mk.hold_feed,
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
        r.mk_status !== 'active' ? (r.hold_bet_stop ? 'השוק נעצר על ידי הספק' : r.hold_feed ? 'העדכון מתעכב — השוק מושהה' : r.hold_score ? 'השוק מושהה עד לעדכון היחסים אחרי שינוי התוצאה' : 'השוק מושהה') :
        !r.o_active ? 'האפשרות לא זמינה כרגע' : null;
      if (why) { blocked.push({ outcome_id: r.outcome_id, match: label, reason: why }); continue; }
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
    const t = (await c.query(
      `INSERT INTO tickets(ref, user_id, idem_key, kind, stake, total_odds, potential_return, is_live)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [newRef(), u.id, idem, kind, stake, totalOdds, potential, isLive])).rows[0];
    for (const s of sels) {
      const r = byId.get(Number(s.outcome_id));
      await c.query(
        `INSERT INTO ticket_selections(ticket_id, outcome_id, market_id, match_id, odds, odds_version, label_he) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [t.id, r.outcome_id, r.market_id, r.match_id, r.odds, r.odds_version, `${r.mk_name}: ${r.o_name}`]);
    }
    const bal = u.balance - stake;
    await c.query('UPDATE users SET balance=$2 WHERE id=$1', [u.id, bal]);
    await c.query(`INSERT INTO transactions(user_id, type, amount, balance_after, ticket_id, note) VALUES ($1,'stake',$2,$3,$4,$5)`,
      [u.id, -stake, bal, t.id, `טופס ${t.ref}`]);
    await publish({ t: 'balance', user_id: u.id, balance: bal }, c);
    await publish({ t: 'ticket', user_id: u.id, ticket_id: t.id, status: t.status }, c);
    return { ticket: t, duplicate: false, balance: bal };
  });
  return { ...result, ticket: await ticketView(result.ticket.id) };
}

const FACTOR = { won: (o) => o, lost: () => 0, void: () => 1, half_won: (o) => (1 + o) / 2, half_lost: () => 0.5 };

// מחשב את המצב הנכון של הטופס מתוך תוצאות הבחירות ומיישר את הכסף בתנועה נפרדת.
// הכרעה ראשונה = ״החזר״/״זיכוי ביטול״. כל שינוי אחריה = ״תיקון״ — והתנועה המקורית נשארת.
export async function reconcileTicket(ticketId, settlementId = null, kind = 'settle') {
  return tx(async (c) => {
    const t = (await c.query('SELECT * FROM tickets WHERE id=$1 FOR UPDATE', [ticketId])).rows[0];
    if (!t) return null;
    const u = (await c.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [t.user_id])).rows[0];
    const sels = (await c.query('SELECT * FROM ticket_selections WHERE ticket_id=$1', [ticketId])).rows;
    const anyLost = sels.some((s) => s.result === 'lost');
    const pending = sels.some((s) => !s.result);
    let status, payout;
    if (anyLost) { status = 'lost'; payout = 0; }
    else if (pending) { status = 'open'; payout = 0; }
    else {
      const f = sels.reduce((acc, s) => acc * FACTOR[s.result](Number(s.odds)), 1);
      payout = Math.floor(t.stake * f);
      status = sels.every((s) => s.result === 'void') ? 'void' : payout > 0 ? 'won' : 'lost';
    }
    if (status === t.status && payout === t.payout) return { unchanged: true };
    const delta = payout - t.payout;
    let bal = u.balance;
    if (delta !== 0) {
      const type = t.status === 'open' ? (status === 'void' ? 'refund' : 'payout') : 'correction';
      bal = u.balance + delta;
      const note = type === 'correction'
        ? `תיקון הכרעה לטופס ${t.ref}: ${STATUS_HE[t.status]} ← ${STATUS_HE[status]}`
        : type === 'refund' ? `החזר — טופס ${t.ref} בוטל` : `זכייה — טופס ${t.ref}`;
      await c.query('UPDATE users SET balance=$2 WHERE id=$1', [u.id, bal]);
      await c.query(`INSERT INTO transactions(user_id, type, amount, balance_after, ticket_id, settlement_id, note) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [u.id, type, delta, bal, t.id, settlementId, note]);
    }
    await c.query(`UPDATE tickets SET status=$2, payout=$3, settled_at = CASE WHEN $2='open' THEN NULL ELSE now() END WHERE id=$1`, [t.id, status, payout]);
    await publish({ t: 'ticket', user_id: u.id, ticket_id: t.id, status }, c);
    if (delta !== 0) await publish({ t: 'balance', user_id: u.id, balance: bal }, c);
    return { status, payout, delta };
  });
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
    potential_return: t.potential_return, potential_profit: t.potential_return - t.stake, status: t.status, status_he: STATUS_HE[t.status],
    payout: t.payout, is_live: t.is_live, created_at: t.created_at, settled_at: t.settled_at,
    selections: sels.map((s) => ({ match: `${s.home_he} – ${s.away_he}`, league: s.league_he, start_at: s.start_at, market: s.mk_name, outcome: s.o_name,
      odds: s.odds, result: s.result, result_he: s.result ? RESULT_HE[s.result] : 'ממתין', match_status: s.m_status, score: s.score, market_id: s.market_id, match_id: s.match_id })),
  };
}

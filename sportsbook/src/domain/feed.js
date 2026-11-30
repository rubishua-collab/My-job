// ליבת עיבוד הפיד — עצמאית מהספק. ספק ההדגמה ומתאמי Sportradar מתרגמים להודעות האלה.
//
// חיבור ״נתוני משחק״ (live_data): תוצאה, שעון, שערים, כרטיסים, שלבים, תיקוני תוצאה.
// חיבור ״יחסים״ (odds): יחסים, מצב שוק, עצירה/פתיחה, הכרעה, ביטול ותיקון.
//
// כללי בטיחות:
//  1. עצירת הימורים (bet_stop) — חוסמת מיד את השווקים בשרת.
//  2. שער שהגיע לפני היחסים — השווקים המושפעים מושהים (hold_score) עד שמגיעים יחסים שחושבו לפי התוצאה החדשה.
//  3. פתיחה מחדש — רק כשהספק שולח שהשוק פעיל, והיחסים מסונכרנים לתוצאה, ושני החיבורים תקינים.
//  4. כפילויות — לפי מספר רצף ומזהה אירוע; פער ברצף מפעיל השלמת אירועים.
import { pool, tx } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { reconcileTicket } from './tickets.js';

// ענפים שבהם כל שינוי תוצאה משהה את שווקי הלייב (בכדורסל השינוי תכוף מדי — שם נשענים על השהיית קבלה ועצירות הספק)
const SCORE_HOLD_SPORTS = new Set(['soccer', 'ice_hockey', 'american_football', 'tennis', 'handball', 'baseball']);

export function scoreKey(sport, s) {
  if (!s) return '';
  if (sport === 'tennis') return `${s.home}:${s.away}|${(s.games || []).join(':')}`;
  return `${s.home}:${s.away}`;
}

export const GOAL_TYPES = new Set(['goal', 'penalty_goal', 'own_goal', 'touchdown', 'field_goal']);
// אירועים מהותיים — כאלה שעשויים להשפיע על יחסים ועל בחירות
export const MATERIAL = new Set(['goal', 'penalty_goal', 'own_goal', 'penalty_awarded', 'red_card', 'yellow_red_card', 'touchdown', 'field_goal', 'score', 'point', 'game', 'set', 'goal_cancelled', 'var_check', 'var_decision']);
const HOLDS = ['hold_bet_stop', 'hold_score', 'hold_feed', 'hold_provider', 'hold_manual'];
// מצב השוק (active/suspended) מחושב בטריגר markets_status_trg מתוך סיבות ההשהיה החדשות
const STATUS_SQL = `status = status`;

async function feedsHealthy(c) {
  const r = await c.query(`SELECT count(*)::int n FROM feed_status WHERE state <> 'up'`);
  return r.rows[0].n === 0;
}

function marketView(m, outs) {
  return {
    id: m.id, key: m.key, status: m.status, is_live: m.is_live, version: m.version,
    holds: HOLDS.filter((h) => m[h]).map((h) => h.slice(5)),
    outcomes: (outs || []).map((o) => ({ id: o.id, key: o.key, name_he: o.name_he, odds: o.odds, prev: o.prev_odds, v: o.odds_version, active: o.active, result: o.result })),
  };
}

export async function marketsSnapshot(c, matchId, ids = null) {
  const ms = (await c.query(`SELECT * FROM markets WHERE match_id=$1 ${ids ? 'AND id = ANY($2)' : ''} ORDER BY sort, id`, ids ? [matchId, ids] : [matchId])).rows;
  if (!ms.length) return [];
  const outs = (await c.query('SELECT * FROM outcomes WHERE market_id = ANY($1) ORDER BY id', [ms.map((m) => m.id)])).rows;
  return ms.map((m) => marketView(m, outs.filter((o) => o.market_id === m.id)));
}

function matchView(m) {
  return { id: m.id, status: m.status, score: m.score, clock: m.clock, ld_updated_at: m.ld_updated_at, odds_updated_at: m.odds_updated_at, sync_state: m.sync_state, version: m.version };
}

const ORD = { 2: 'שני', 3: 'שלישי', 4: 'רביעי', 5: 'חמישי' };
function eventText(type, teamHe, minute, data = {}) {
  const min = minute != null ? `, דקה ${minute}` : '';
  switch (type) {
    case 'goal': return `${data.ordinal && data.ordinal > 1 ? (ORD[data.ordinal] ? `השער ה${ORD[data.ordinal]} של ${teamHe}` : `שער מס׳ ${data.ordinal} של ${teamHe}`) : `שער ל${teamHe}`}${min}`;
    case 'penalty_goal': return `שער מפנדל ל${teamHe}${min}`;
    case 'penalty_awarded': return `פנדל ל${teamHe}${min}`;
    case 'var_check': return `בדיקת VAR${min}`;
    case 'var_decision': return data.outcome === 'overturned' ? `החלטת VAR: השער של ${teamHe} נפסל${min}` : `החלטת VAR: השער של ${teamHe} אושר${min}`;
    case 'time_correction': return 'תיקון זמן אירוע על ידי הספק';
    case 'time_conflict': return `סתירה בזמן האירוע (${data.source || 'ספק נוסף'})`;
    case 'goal_cancelled': return `השער של ${teamHe} נפסל${data.reason ? ` (${data.reason})` : ''}${min}`;
    case 'yellow_card': return `כרטיס צהוב ל${teamHe}${min}`;
    case 'red_card': return `כרטיס אדום ל${teamHe}${min}`;
    case 'period_start': return data.label_he ? `התחלה: ${data.label_he}` : 'תחילת שלב';
    case 'period_end': return data.label_he ? `סיום: ${data.label_he}` : 'סיום שלב';
    case 'match_end': return 'סיום המשחק';
    case 'score_correction': return `תיקון תוצאה: ${data.from || ''} ← ${data.to || ''}`;
    case 'point': return `נקודה ל${teamHe}`;
    case 'game': return `משחקון ל${teamHe}`;
    case 'set': return `מערכה ל${teamHe}`;
    case 'touchdown': return `טאצ׳דאון ל${teamHe}${min}`;
    case 'field_goal': return `פילד גול ל${teamHe}${min}`;
    default: return data.text_he || type;
  }
}

// ---------------- חיבור נתוני משחק ----------------
// מחזיר { applied | duplicate | gap | unknown }
export async function applyLiveData(msg, meta = {}) {
  const tRecv = meta.t_recv || Date.now();
  return tx(async (c) => {
    const m = (await c.query('SELECT m.*, s.key sport FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.ld_id=$1 FOR UPDATE OF m', [msg.ld_id])).rows[0];
    if (!m) return { unknown: true };
    const seq = Number(msg.seq || 0);
    let eventRow = null;

    // כפילות: אותו רצף או ישן יותר — לא משנים מצב. אירוע עם אותו מזהה לא נרשם פעמיים.
    if (seq && seq <= m.ld_seq) {
      if (msg.event_id) await c.query(`INSERT INTO match_events(match_id, provider_event_id, seq, type, team, minute, data) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`, [m.id, msg.event_id, seq, msg.type || 'state', msg.team || null, msg.minute ?? null, msg.data || {}]);
      return { duplicate: true, match_id: m.id };
    }
    // פער ברצף — לא מחילים; מבקשים השלמה מהספק ובינתיים משהים
    if (seq && m.ld_seq && seq > m.ld_seq + 1 && !meta.recovery) {
      await c.query(`UPDATE matches SET sync_state='recovering' WHERE id=$1`, [m.id]);
      await c.query(`UPDATE markets SET hold_feed=true, ${STATUS_SQL}, version=version+1, updated_at=now() WHERE match_id=$1 AND is_live`, [m.id]);
      await publish({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id), t_recv: tRecv }, c);
      return { gap: true, match_id: m.id, from_seq: m.ld_seq, ld_id: m.ld_id };
    }

    const touchedEvents = [];
    if (msg.kind === 'event' && msg.event_id) {
      const teamHe = msg.team === 'home' ? m.home_he : msg.team === 'away' ? m.away_he : '';
      const data = { ...(msg.data || {}) };
      if (msg.type === 'score_correction') { data.from = `${m.score.home}–${m.score.away}`; data.to = `${msg.score?.home}–${msg.score?.away}`; }
      // זמן ההתרחשות במגרש לפי המקור המוסמך — לא שעת קבלת ההודעה. ספק שמוסר דקה בלבד → אין זמן מדויק.
      const precision = msg.precision || (msg.occurred_at ? 's' : null);
      const occurred = msg.occurred_at && precision !== 'min' ? String(msg.occurred_at) : null; // מחרוזת ISO — נשמר הדיוק המלא (מיקרו־שניות)
      let ordinal = null;
      if (GOAL_TYPES.has(msg.type) && msg.team) {
        ordinal = (await c.query(`SELECT count(*)::int n FROM match_events WHERE match_id=$1 AND team=$2 AND type = ANY($3) AND NOT cancelled`, [m.id, msg.team, [...GOAL_TYPES]])).rows[0].n + 1;
        data.ordinal = ordinal;
      }
      const text = eventText(msg.type, teamHe, msg.minute, data);
      const ins = await c.query(
        `INSERT INTO match_events(match_id, provider_event_id, seq, type, team, minute, text_he, data, provider_ts, occurred_at, precision, uncertainty_ms, source, time_field, provider_entered_at, provider_sent_at, ordinal, ref_event_id, received_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, to_timestamp($19/1000.0)) ON CONFLICT (match_id, provider_event_id) DO NOTHING RETURNING *`,
        [m.id, msg.event_id, seq || null, msg.type, msg.team || null, msg.minute ?? null, text, data, msg.provider_ts ? new Date(msg.provider_ts) : null,
         occurred, precision, msg.uncertainty_ms ?? (precision === 'ms' ? 0 : precision === 's' ? 500 : null), msg.source || null, msg.time_field || null,
         msg.entered_at ? new Date(msg.entered_at) : null, msg.provider_ts ? new Date(msg.provider_ts) : null, ordinal, msg.ref_event_id || null, tRecv]);
      if (!ins.rowCount) return { duplicate: true, match_id: m.id };
      eventRow = ins.rows[0];
      await c.query(`INSERT INTO event_versions(event_id, kind, occurred_at, precision, source, data) VALUES ($1,'original',$2,$3,$4,$5)`,
        [eventRow.id, occurred, precision, msg.source || null, { minute: msg.minute ?? null, received_at: new Date(tRecv).toISOString() }]);
      // מדד ספק: עיכוב מהתרחשות עד קליטה + האם הזמן מאומת
      if (MATERIAL.has(msg.type)) {
        await c.query(`INSERT INTO provider_samples(provider, league_id, match_id, kind, ms, verified) VALUES ($1,$2,$3,'event_latency',$4,$5)`,
          [msg.source || 'unknown', m.league_id, m.id, occurred ? tRecv - new Date(occurred).getTime() : null, !!occurred]);
      }
      const refRow = msg.ref_event_id ? (await c.query(`SELECT * FROM match_events WHERE match_id=$1 AND provider_event_id=$2`, [m.id, msg.ref_event_id])).rows[0] : null;
      if (refRow) {
        if (msg.type === 'goal_cancelled' || (msg.type === 'var_decision' && data.outcome === 'overturned')) {
          await c.query(`UPDATE match_events SET cancelled=true, var_state='overturned', text_he = text_he || ' — נפסל' WHERE id=$1`, [refRow.id]);
          await c.query(`INSERT INTO event_versions(event_id, kind, data) VALUES ($1,'var_overturned',$2)`, [refRow.id, { by_event: eventRow.id, reason: data.reason || 'VAR' }]);
          touchedEvents.push({ id: refRow.id, reason: `האירוע בוטל (${data.reason || 'VAR'})` });
        } else if (msg.type === 'var_check') {
          await c.query(`UPDATE match_events SET var_state='checking' WHERE id=$1`, [refRow.id]);
          await c.query(`INSERT INTO event_versions(event_id, kind, data) VALUES ($1,'var_check',$2)`, [refRow.id, { by_event: eventRow.id }]);
        } else if (msg.type === 'var_decision') {
          await c.query(`UPDATE match_events SET var_state='confirmed' WHERE id=$1`, [refRow.id]);
          await c.query(`INSERT INTO event_versions(event_id, kind, data) VALUES ($1,'var_confirmed',$2)`, [refRow.id, { by_event: eventRow.id }]);
        } else if (msg.type === 'time_correction') {
          const np = msg.precision || 's';
          const no = msg.occurred_at && np !== 'min' ? String(msg.occurred_at) : null;
          await c.query(`UPDATE match_events SET occurred_at=$2, precision=$3, uncertainty_ms=$4, source=coalesce($5, source) WHERE id=$1`, [refRow.id, no, np, msg.uncertainty_ms ?? (np === 'ms' ? 0 : 500), msg.source || null]);
          await c.query(`INSERT INTO event_versions(event_id, kind, occurred_at, precision, source, data) VALUES ($1,'time_correction',$2,$3,$4,$5)`, [refRow.id, no, np, msg.source || null, { previous: refRow.occurred_at, by_event: eventRow.id }]);
          await c.query(`INSERT INTO provider_samples(provider, league_id, match_id, kind) VALUES ($1,$2,$3,'correction')`, [msg.source || refRow.source || 'unknown', m.league_id, m.id]);
          touchedEvents.push({ id: refRow.id, reason: 'הספק תיקן את זמן האירוע' });
        } else if (msg.type === 'time_conflict') {
          const conflict = { source: msg.source, occurred_at: msg.occurred_at, precision: msg.precision, at: new Date(tRecv).toISOString() };
          await c.query(`UPDATE match_events SET conflict=$2 WHERE id=$1`, [refRow.id, conflict]);
          await c.query(`INSERT INTO event_versions(event_id, kind, occurred_at, precision, source, data) VALUES ($1,'conflict',$2,$3,$4,$5)`, [refRow.id, msg.occurred_at ? new Date(msg.occurred_at) : null, msg.precision, msg.source, conflict]);
          await c.query(`INSERT INTO provider_samples(provider, league_id, match_id, kind) VALUES ($1,$2,$3,'conflict')`, [msg.source || 'unknown', m.league_id, m.id]);
          touchedEvents.push({ id: refRow.id, reason: 'סתירה בין ספקים בזמן האירוע' });
        }
      }
    }

    const newScore = msg.score ? { ...m.score, ...msg.score } : m.score;
    const newClock = msg.clock ? { ...m.clock, ...msg.clock } : m.clock;
    const newStatus = msg.status || (m.status === 'scheduled' && msg.clock ? 'live' : m.status);
    const scoreChanged = scoreKey(m.sport, newScore) !== scoreKey(m.sport, m.score);

    const upd = (await c.query(
      `UPDATE matches SET score=$2, clock=$3, status=$4, ld_seq=GREATEST(ld_seq,$5), ld_updated_at=now(), version=version+1,
         sync_state = CASE WHEN $6 THEN 'score_pending' ELSE sync_state END
       WHERE id=$1 RETURNING *`, [m.id, newScore, newClock, newStatus, seq, scoreChanged && SCORE_HOLD_SPORTS.has(m.sport) && newStatus === 'live'])).rows[0];

    let marketsOut = null;
    if (scoreChanged && SCORE_HOLD_SPORTS.has(m.sport) && newStatus === 'live') {
      // האם היחסים האחרונים מהספק כבר חושבו לפי התוצאה החדשה? (יחסים שהקדימו את אירוע התוצאה)
      const oddsSynced = m.odds_score && scoreKey(m.sport, m.odds_score) === scoreKey(m.sport, newScore);
      // אחרת: השער הגיע והיחסים עדיין לפי התוצאה הקודמת — משהים עד שיגיעו יחסים מסונכרנים
      const r = await c.query(`UPDATE markets SET hold_score=$2, ${STATUS_SQL}, version=version+1, updated_at=now() WHERE match_id=$1 AND is_live AND status IN ('active','suspended') RETURNING id`, [m.id, !oddsSynced]);
      if (oddsSynced) await c.query(`UPDATE matches SET sync_state = CASE WHEN sync_state='score_pending' THEN 'ok' ELSE sync_state END WHERE id=$1`, [m.id]);
      if (r.rowCount) marketsOut = await marketsSnapshot(c, m.id);
    }
    if (newStatus !== m.status && ['ended', 'abandoned', 'cancelled', 'postponed', 'interrupted'].includes(newStatus)) {
      await c.query(`UPDATE markets SET hold_manual=true, ${STATUS_SQL}, version=version+1, updated_at=now() WHERE match_id=$1 AND status IN ('active','suspended')`, [m.id]);
      marketsOut = await marketsSnapshot(c, m.id);
    }

    const out = { t: 'match', ...matchView(upd), t_recv: tRecv, t_prov: msg.provider_ts || null };
    if (eventRow) out.event = { id: eventRow.id, type: eventRow.type, team: eventRow.team, minute: eventRow.minute, text_he: eventRow.text_he, ref: msg.ref_event_id || null };
    await publish(out, c);
    if (marketsOut) await publish({ t: 'markets', match_id: m.id, markets: marketsOut, t_recv: tRecv }, c);
    return { applied: true, match_id: m.id, score_changed: scoreChanged, touchedEvents };
  });
}

// ---------------- חיבור יחסים ----------------
export async function applyOddsChange(msg, meta = {}) {
  const tRecv = meta.t_recv || Date.now();
  return tx(async (c) => {
    const m = (await c.query('SELECT m.*, s.key sport FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.uof_id=$1 FOR UPDATE OF m', [msg.uof_id])).rows[0];
    if (!m) return { unknown: true };
    const isLive = !!msg.is_live;
    // האם היחסים חושבו לפי התוצאה הנוכחית?
    const synced = !isLive || !msg.score || !SCORE_HOLD_SPORTS.has(m.sport) || scoreKey(m.sport, msg.score) === scoreKey(m.sport, m.score);
    const healthy = await feedsHealthy(c);
    await c.query(`SELECT set_config('orbet.score_ctx', $1, true)`, [JSON.stringify(msg.score || null)]);
    const changedIds = [];
    let sort = 0;
    for (const mk of msg.markets || []) {
      sort++;
      const provActive = mk.status === 'active';
      const r = (await c.query(
        `INSERT INTO markets(match_id, key, name_he, grp, is_live, status, hold_provider, sort, specifier)
         VALUES ($1,$2,$3,$4,$5,'suspended',$6,$7,$8)
         ON CONFLICT (match_id, key) DO UPDATE SET is_live=$5, name_he=coalesce(EXCLUDED.name_he, markets.name_he)
         RETURNING *`,
        [m.id, mk.key, mk.name_he || mk.key, mk.grp || 'main', isLive, !provActive, mk.sort ?? sort, mk.specifier || null])).rows[0];
      if (['settled', 'cancelled'].includes(r.status)) continue;
      // עדכון יחסים: כל שינוי מעלה את גרסת היחס (נבדקת בשליחת טופס)
      for (const o of mk.outcomes || []) {
        await c.query(
          `INSERT INTO outcomes(market_id, key, name_he, odds, active, published_at) VALUES ($1,$2,$3,$4,$5, clock_timestamp())
           ON CONFLICT (market_id, key) DO UPDATE SET
             prev_odds = CASE WHEN outcomes.odds <> EXCLUDED.odds THEN outcomes.odds ELSE outcomes.prev_odds END,
             odds_version = CASE WHEN outcomes.odds <> EXCLUDED.odds OR outcomes.active <> EXCLUDED.active THEN outcomes.odds_version + 1 ELSE outcomes.odds_version END,
             published_at = CASE WHEN outcomes.odds <> EXCLUDED.odds OR outcomes.active <> EXCLUDED.active OR outcomes.published_at IS NULL THEN clock_timestamp() ELSE outcomes.published_at END,
             odds = EXCLUDED.odds, active = EXCLUDED.active, name_he = coalesce(EXCLUDED.name_he, outcomes.name_he)`,
          [r.id, o.key, o.name_he || o.key, o.odds, o.active !== false]);
      }
      if (mk.status === 'deactivated') {
        await c.query(`UPDATE markets SET status='deactivated', version=version+1, updated_at=now() WHERE id=$1`, [r.id]);
      } else {
        // פתיחה מחדש: הספק מאשר שהשוק פעיל (מנקה עצירה), היחסים מסונכרנים לתוצאה, ושני החיבורים תקינים
        await c.query(
          `UPDATE markets SET hold_provider=$2,
             hold_bet_stop = CASE WHEN $2 THEN hold_bet_stop ELSE false END,
             hold_score = CASE WHEN is_live AND NOT $3 THEN true WHEN $3 THEN false ELSE hold_score END,
             hold_feed = CASE WHEN $4 THEN false ELSE hold_feed END,
             status = CASE WHEN status='deactivated' THEN 'suspended' ELSE status END, version=version+1, updated_at=now() WHERE id=$1`,
          [r.id, !provActive, synced, healthy && m.sync_state !== 'recovering']);
      }
      changedIds.push(r.id);
    }
    const stillPending = (await c.query(`SELECT count(*)::int n FROM markets WHERE match_id=$1 AND hold_score`, [m.id])).rows[0].n > 0;
    const um = (await c.query(
      `UPDATE matches SET odds_updated_at=now(), odds_score=$2, version=version+1,
         sync_state = CASE WHEN sync_state='score_pending' AND NOT $3 THEN 'ok' ELSE sync_state END
       WHERE id=$1 RETURNING *`, [m.id, msg.score || null, stillPending])).rows[0];
    await publish({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id, changedIds), t_recv: tRecv, odds_updated_at: um.odds_updated_at, sync_state: um.sync_state }, c);
    return { applied: true, match_id: m.id, synced };
  });
}

export async function applyBetStop(msg, meta = {}) {
  const tRecv = meta.t_recv || Date.now();
  return tx(async (c) => {
    const m = (await c.query('SELECT id FROM matches WHERE uof_id=$1', [msg.uof_id])).rows[0];
    if (!m) return { unknown: true };
    const keys = msg.markets && msg.markets.length ? msg.markets : null;
    // UPDATE ממתין לטפסים שנמצאים באמצע קבלה (נעילת FOR SHARE) — וכל טופס אחריו רואה שוק מושהה
    const r = await c.query(
      `UPDATE markets SET hold_bet_stop=true, ${STATUS_SQL}, version=version+1, updated_at=now()
       WHERE match_id=$1 AND status IN ('active','suspended') ${keys ? 'AND key = ANY($2)' : ''} RETURNING id`,
      keys ? [m.id, keys] : [m.id]);
    await publish({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id, r.rows.map((x) => x.id)), t_recv: tRecv, reason: 'bet_stop' }, c);
    return { applied: true, match_id: m.id, stopped: r.rowCount, stopped_at: Date.now() };
  });
}

// ---------------- הכרעות, ביטולים ותיקונים ----------------
async function settlementCore(msg, kind) {
  const touched = [];
  const res = await tx(async (c) => {
    const m = (await c.query('SELECT id FROM matches WHERE uof_id=$1', [msg.uof_id])).rows[0];
    if (!m) return { unknown: true };
    const all = !msg.markets || msg.markets === 'all';
    const list = all ? (await c.query('SELECT key FROM markets WHERE match_id=$1', [m.id])).rows.map((r) => ({ key: r.key })) : msg.markets.map((x) => (typeof x === 'string' ? { key: x } : x));
    for (const mk of list) {
      const market = (await c.query('SELECT * FROM markets WHERE match_id=$1 AND key=$2 FOR UPDATE', [m.id, mk.key])).rows[0];
      if (!market) continue;
      const ins = await c.query(
        `INSERT INTO settlements(market_id, kind, results, provider_msg_id, void_reason) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (market_id, kind, provider_msg_id) DO NOTHING RETURNING id`,
        [market.id, kind, mk.results || null, String(msg.msg_id || ''), msg.reason || null]);
      if (!ins.rowCount) continue; // הודעה כפולה
      const sid = ins.rows[0].id;
      if (kind === 'settle') {
        for (const [okey, result] of Object.entries(mk.results || {})) {
          await c.query('UPDATE outcomes SET result=$3 WHERE market_id=$1 AND key=$2', [market.id, okey, result]);
          await c.query(`UPDATE ticket_selections ts SET result=$2 FROM outcomes o WHERE o.id=ts.outcome_id AND o.market_id=$1 AND o.key=$3 AND NOT ts.void_override`, [market.id, result, okey]);
        }
        await c.query(`UPDATE markets SET status='settled', version=version+1, updated_at=now() WHERE id=$1`, [market.id]);
      } else if (kind === 'cancel') {
        if (msg.start_time || msg.end_time) {
          // ביטול בחלון זמן (למשל יחס שגוי בטווח מסוים): רק טפסים שהתקבלו בחלון מבוטלים; השוק ממשיך
          await c.query(`UPDATE ticket_selections ts SET result='void' FROM tickets t WHERE t.id=ts.ticket_id AND ts.market_id=$1
            AND t.created_at >= coalesce(to_timestamp($2::bigint/1000.0), '-infinity') AND t.created_at < coalesce(to_timestamp($3::bigint/1000.0), 'infinity')`,
            [market.id, msg.start_time || null, msg.end_time || null]);
        } else {
          await c.query(`UPDATE outcomes SET result='void' WHERE market_id=$1`, [market.id]);
          await c.query(`UPDATE ticket_selections SET result='void' WHERE market_id=$1`, [market.id]);
          await c.query(`UPDATE markets SET status='cancelled', version=version+1, updated_at=now() WHERE id=$1`, [market.id]);
        }
      } else {
        // rollback / rollback_cancel — ההכרעה המקורית נשמרת בטבלת settlements, כאן מחזירים למצב פתוח
        await c.query(`UPDATE outcomes SET result=NULL WHERE market_id=$1`, [market.id]);
        await c.query(`UPDATE ticket_selections SET result=NULL WHERE market_id=$1 AND NOT void_override`, [market.id]);
        await c.query(`UPDATE markets SET status='suspended', hold_provider=true, version=version+1, updated_at=now() WHERE id=$1`, [market.id]);
      }
      const tks = (await c.query(`SELECT DISTINCT ticket_id FROM ticket_selections WHERE market_id=$1`, [market.id])).rows;
      for (const t of tks) touched.push({ ticket_id: t.ticket_id, settlement_id: sid });
    }
    await publish({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id) }, c);
    return { applied: true, match_id: m.id };
  });
  // כל טופס מטופל בטרנזקציה משלו (נעילת טופס ← שחקן), כדי לא להתנגש בקבלת טפסים
  for (const t of touched) await reconcileTicket(t.ticket_id, t.settlement_id, kind);
  return { ...res, tickets: touched.length };
}

export const applySettlement = (msg) => settlementCore(msg, 'settle');
export const applyRollbackSettlement = (msg) => settlementCore(msg, 'rollback');
export const applyBetCancel = (msg) => settlementCore(msg, 'cancel');
export const applyRollbackCancel = (msg) => settlementCore(msg, 'rollback_cancel');

// ---------------- מצב החיבורים ----------------
export async function setFeedState(feed, state, note = null) {
  return tx(async (c) => {
    const cur = (await c.query('SELECT * FROM feed_status WHERE feed=$1 FOR UPDATE', [feed])).rows[0];
    if (cur && cur.state === state) return cur;
    let affected = [];
    if (state === 'delayed' || state === 'down') {
      // חיבור היחסים: כל השווקים הפתוחים. חיבור נתוני המשחק: שווקי הלייב של משחקים חיים.
      const cond = feed === 'odds'
        ? `match_id IN (SELECT id FROM matches WHERE status IN ('scheduled','live'))`
        : `is_live AND match_id IN (SELECT id FROM matches WHERE status = 'live')`;
      const r = await c.query(
        `UPDATE markets SET hold_feed=true, ${STATUS_SQL}, version=version+1, updated_at=now()
         WHERE ${cond} AND status IN ('active','suspended') RETURNING match_id`);
      affected = [...new Set(r.rows.map((x) => Number(x.match_id)))];
      await c.query(`INSERT INTO feed_incidents(feed, kind, affected) VALUES ($1,$2,$3)`, [feed, state, JSON.stringify(affected)]);
    }
    if (state === 'up') {
      await c.query(`UPDATE feed_incidents SET ended_at=now() WHERE feed=$1 AND ended_at IS NULL`, [feed]);
    }
    const row = (await c.query(
      `INSERT INTO feed_status(feed, state, since, note, affected) VALUES ($1,$2,now(),$3,$4)
       ON CONFLICT (feed) DO UPDATE SET state=$2, since=now(), note=$3, affected = CASE WHEN $2 IN ('delayed','down') THEN $4 ELSE feed_status.affected END RETURNING *`,
      [feed, state, note, JSON.stringify(affected)])).rows[0];
    await publish({ t: 'feed', feed, state, since: row.since, last_msg_at: row.last_msg_at, note, affected: row.affected }, c);
    for (const mid of affected) await publish({ t: 'markets', match_id: mid, markets: await marketsSnapshot(c, mid) }, c);
    return row;
  });
}

// אחרי שני החיבורים חזרו והסנכרון הושלם: מסירים את השהיית החיבור. השווקים נפתחים רק אם אין סיבת השהיה אחרת.
export async function releaseFeedHolds() {
  return tx(async (c) => {
    if (!(await feedsHealthy(c))) return { released: 0 };
    await c.query(`UPDATE matches SET sync_state='ok' WHERE sync_state IN ('recovering','feed_down')`);
    const r = await c.query(`UPDATE markets SET hold_feed=false, ${STATUS_SQL}, version=version+1, updated_at=now() WHERE hold_feed RETURNING match_id`);
    const ids = [...new Set(r.rows.map((x) => Number(x.match_id)))];
    for (const mid of ids) await publish({ t: 'markets', match_id: mid, markets: await marketsSnapshot(c, mid) }, c);
    return { released: r.rowCount, matches: ids };
  });
}

// אחרי השלמת פער ברצף של משחק אחד
export async function releaseMatchRecovery(matchId) {
  return tx(async (c) => {
    await c.query(`UPDATE matches SET sync_state = CASE WHEN sync_state='recovering' THEN 'ok' ELSE sync_state END WHERE id=$1`, [matchId]);
    if (!(await feedsHealthy(c))) return { released: 0 };
    const r = await c.query(`UPDATE markets SET hold_feed=false, ${STATUS_SQL}, version=version+1, updated_at=now() WHERE match_id=$1 AND hold_feed RETURNING id`, [matchId]);
    if (r.rowCount) await publish({ t: 'markets', match_id: matchId, markets: await marketsSnapshot(c, matchId) }, c);
    return { released: r.rowCount };
  });
}

export async function touchFeed(feed, { alive = false } = {}) {
  await pool.query(`UPDATE feed_status SET ${alive ? 'last_alive_at' : 'last_msg_at'}=now() WHERE feed=$1`, [feed]);
}

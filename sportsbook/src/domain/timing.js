// בדיקת זמנים — כלל 25 השניות.
// משווה בין הרגע שבו בקשת ההימור נקלטה לראשונה בשרת לבין זמן ההתרחשות המאומת של האירוע במגרש, לפי המקור המוסמך לתחרות.
// החישוב נעשה בדיוק המקורי (מיקרו־שניות במסד), והעיגול רק לתצוגה ולפי רמת הדיוק של המקור.
import { pool } from '../db/pool.js';
import { config } from '../lib/config.js';
import { GOAL_TYPES } from './feed.js';

const SCORING = new Set([...GOAL_TYPES, 'score', 'point', 'game', 'set']);
const DISRUPTIVE = new Set(['red_card', 'yellow_red_card', 'penalty_awarded']);
export const PROVIDER_HE = { tifosports: 'TifoSports', demo: 'ספק הדגמה (לא נתון חי)', sportradar_ld: 'Sportradar Live Data', sportradar_uof: 'Sportradar UOF', stats_perform: 'Stats Perform (Opta)', genius_sports: 'Genius Sports' };
const PRECISION_HE = { ms: 'אלפית שנייה', s: 'שנייה', min: 'דקת משחק בלבד' };
const EV_HE = { goal: 'שער', penalty_goal: 'שער מפנדל', own_goal: 'שער עצמי', touchdown: 'טאצ׳דאון', field_goal: 'פילד גול', score: 'סל', point: 'נקודה', game: 'משחקון', set: 'מערכה', red_card: 'כרטיס אדום', yellow_red_card: 'צהוב שני', penalty_awarded: 'פנדל' };
const ORD_HE = { 1: 'הראשון', 2: 'השני', 3: 'השלישי', 4: 'הרביעי', 5: 'החמישי' };

// האם האירוע משפיע על הבחירה? רק באותו משחק, ורק בשוק שהאירוע יכול לשנות.
export function isRelevant(ev, sel) {
  if (Number(ev.match_id) !== Number(sel.match_id)) return { relevant: false, why: 'האירוע במשחק אחר — אינו עילה לפסילת בחירה זו' };
  const k = String(sel.market_key || '').split('@')[0]; // מפתח שוק של ספק: <סוג>[:<קו>]@<מזהה>
  if (SCORING.has(ev.type)) {
    if (k === 'ht_1x2' && ev.minute != null && ev.minute > 45) return { relevant: false, why: 'שוק המחצית הראשונה הוכרע לפני האירוע' };
    if (k === 'set1' && ev.data?.set_index > 1) return { relevant: false, why: 'שוק המערכה הראשונה אינו מושפע מאירוע במערכה אחרת' };
    return { relevant: true, why: 'אירוע תוצאה משפיע ישירות על השוק' };
  }
  if (DISRUPTIVE.has(ev.type)) {
    if (['1x2', 'dc', 'btts', 'ml_ot', 'next_goal'].includes(k) || k.startsWith('ou:')) return { relevant: true, why: 'אירוע מהותי שמשנה את הסיכויים בשוק' };
    return { relevant: false, why: 'האירוע אינו משפיע על שוק זה' };
  }
  return { relevant: false, why: 'סוג האירוע אינו מהותי לשוק זה' };
}

export function eventLabel(ev, teams) {
  const team = ev.team === 'home' ? teams.home : ev.team === 'away' ? teams.away : '';
  const base = EV_HE[ev.type] || ev.type;
  if (GOAL_TYPES.has(ev.type) && ev.ordinal) return `${base === 'שער' ? 'השער' : base} ${ORD_HE[ev.ordinal] || `מס׳ ${ev.ordinal}`} של ${team}`;
  return team ? `${base} ל${team}` : base;
}

// החלון: ההפרש בין קליטת הבקשה בשרת לבין זמן האירוע המאומת. חיובי = הטופס נקלט לפני האירוע.
// פחות מ־W (לא כולל) — בתוך החלון. W בדיוק או יותר — מחוץ לחלון. טווח אי־ודאות שחוצה את הסף — אין די נתונים.
export function windowVerdict(deltaMs, uncertaintyMs, W) {
  if (deltaMs == null || !Number.isFinite(Number(deltaMs))) return 'NO_DATA';
  const d = Number(deltaMs), u = Number(uncertaintyMs || 0);
  if (u > 0 && d - u < W && d + u >= W) return 'NO_DATA';
  if (d >= W) return 'OUTSIDE';
  if (d >= 0) return 'WITHIN';
  return 'AFTER';
}

// תצוגת הפרש לפי דיוק המקור — בלי אלפיות כשהמקור מדויק לשנייה או לדקה
export function fmtSeconds(ms, precision) {
  const a = Math.abs(ms) / 1000;
  if (precision === 'ms') return String(Number(a.toFixed(3)));
  if (precision === 's') return String(Math.floor(a));
  return null;
}

async function loadContext(selectionId, eventId, c = pool) {
  const sel = (await c.query(
    `SELECT ts.*, t.ref, t.stake, t.kind, t.status t_status, t.received_at, t.accepted_at, t.terms_version, t.user_id, t.request_id, t.potential_return, t.payout, t.total_odds,
       extract(epoch from t.accepted_at - t.received_at)*1000 AS queue_ms,
       m.home_he, m.away_he, m.league_id, m.status m_status, l.name_he league_he, s.key sport, o.name_he o_name, mk.name_he mk_name,
       r.attempts, r.last_attempt_at
     FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id JOIN matches m ON m.id=ts.match_id JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id
     JOIN outcomes o ON o.id=ts.outcome_id JOIN markets mk ON mk.id=ts.market_id LEFT JOIN ticket_requests r ON r.id=t.request_id WHERE ts.id=$1`, [selectionId])).rows[0];
  if (!sel) return null;
  const ev = eventId ? (await c.query(
    `SELECT e.*, extract(epoch from e.occurred_at - $2::timestamptz)*1000 AS delta_ms FROM match_events e WHERE e.id=$1`, [eventId, sel.received_at])).rows[0] : null;
  const terms = (await c.query('SELECT * FROM terms_versions WHERE version=$1', [sel.terms_version || 'v1'])).rows[0] || { version: 'v1', window_ms: 25000 };
  const cs = (await c.query('SELECT * FROM competition_sources WHERE league_id=$1', [sel.league_id])).rows[0];
  return { sel, ev, terms, cs };
}

// אירועים רלוונטיים לבחירה (לבחירה של השחקן: ״השער הראשון של ברצלונה״ / ״השער השני…״)
export async function relevantEvents(selectionId, c = pool) {
  const sel = (await c.query(`SELECT ts.*, m.home_he, m.away_he FROM ticket_selections ts JOIN matches m ON m.id=ts.match_id WHERE ts.id=$1`, [selectionId])).rows[0];
  if (!sel) return [];
  const evs = (await c.query(`SELECT * FROM match_events WHERE match_id=$1 AND type = ANY($2) ORDER BY coalesce(occurred_at, received_at), id`, [sel.match_id, [...SCORING, ...DISRUPTIVE]])).rows;
  return evs.filter((e) => isRelevant(e, sel).relevant).map((e) => ({ id: e.id, type: e.type, team: e.team, minute: e.minute, ordinal: e.ordinal, cancelled: e.cancelled,
    label: eventLabel(e, { home: sel.home_he, away: sel.away_he }) + (e.minute != null ? `, דקה ${e.minute}` : '') + (e.cancelled ? ' (נפסל)' : ''), occurred_at: e.occurred_at }));
}

const HOLD_TXT = { bet_stop: 'עצירת ספק', score: 'אירוע במשחק / שינוי תוצאה', feed: 'עיכוב בעדכונים', provider: 'השהיית ספק', manual: 'סגירה' };
const tsMs = (d) => (d ? new Date(d).getTime() : null);

export async function analyze(selectionId, eventId, c = pool) {
  const ctx = await loadContext(selectionId, eventId, c);
  if (!ctx) return null;
  const { sel, ev, terms, cs } = ctx;
  const W = Number(terms.window_ms || 25000);
  const teams = { home: sel.home_he, away: sel.away_he };
  const selLabel = `${sel.mk_name}: ${sel.o_name}`;
  const out = {
    window_ms: W, terms_version: terms.version, selection: { id: sel.id, label: selLabel, market_key: sel.market_key, odds_seen: sel.odds_seen, odds_accepted: sel.odds, odds_version: sel.odds_version, market_version: sel.market_version, odds_published_at: sel.odds_published_at, void_override: sel.void_override, result: sel.result },
    ticket: { id: sel.ticket_id, ref: sel.ref, kind: sel.kind, stake: sel.stake, status: sel.t_status, received_at: sel.received_at, accepted_at: sel.accepted_at, queue_ms: sel.queue_ms != null ? Number(sel.queue_ms) : null, attempts: sel.attempts, user_id: sel.user_id, total_odds: sel.total_odds, payout: sel.payout, potential_return: sel.potential_return },
    match: { id: sel.match_id, home: sel.home_he, away: sel.away_he, league: sel.league_he, sport: sel.sport },
    authority: cs ? { odds: cs.odds_provider, event: cs.event_provider, time_field: cs.time_field, official: cs.official_data, rights_verified: cs.rights_verified } : null,
    demo: config.providers.liveData === 'demo',
  };
  if (!ev) return { ...out, verdict: 'NO_EVENT', can_void: false, headline: 'לא נבחר אירוע לבדיקה.', reasons: [] };

  const evLabel = eventLabel(ev, teams);
  const rel = isRelevant(ev, sel);
  const precision = ev.precision;
  const u = Number(ev.uncertainty_ms || 0);
  const delta = ev.delta_ms != null ? Number(ev.delta_ms) : null; // חיובי = הטופס נקלט לפני האירוע
  out.event = { id: ev.id, label: evLabel, type: ev.type, minute: ev.minute, occurred_at: ev.occurred_at, precision, precision_he: PRECISION_HE[precision] || 'לא ידוע', uncertainty_ms: u,
    source: ev.source, source_he: PROVIDER_HE[ev.source] || ev.source || 'לא ידוע', time_field: ev.time_field, entered_at: ev.provider_entered_at, sent_at: ev.provider_sent_at, received_at: ev.received_at,
    cancelled: ev.cancelled, var_state: ev.var_state, conflict: ev.conflict };
  out.delta_ms = delta;
  out.relevance = rel;
  const reasons = [];

  // סדר הבדיקות: רלוונטיות → ביטול → זמינות ואמינות הזמן → החלון
  const authorized = !cs || ev.source === cs.event_provider || (ev.source === 'demo' && out.demo);
  let verdict;
  if (!rel.relevant) { verdict = 'NOT_RELEVANT'; reasons.push(rel.why); }
  else if (ev.cancelled) { verdict = 'EVENT_CANCELLED'; reasons.push('האירוע בוטל (VAR/תיקון ספק) — לא נחשב כאירוע שקדם להימור; ההכרעה לפי התוצאה הרשמית'); }
  else if (!ev.occurred_at || precision === 'min') {
    verdict = 'NO_DATA'; out.manual_review = true;
    reasons.push('אין זמן אירוע מאומת — נדרשת בדיקה ידנית');
    reasons.push(precision === 'min' ? `הספק מסר דקת משחק בלבד (דקה ${ev.minute ?? '?'}) — אין זמן התרחשות מדויק.` : `הספק (${PROVIDER_HE[ev.source] || ev.source || 'לא ידוע'}) לא מוסר את שעת האירוע במגרש — רק את שעת שליחת ההודעה ואת שעת הגעתה לשרת.`);
    // מידע בלבד: ההודעה על האירוע ביחס לקליטת הטופס. זו לא ראיה לזמן האירוע ולא עילה לפסילה אוטומטית.
    const rcv = tsMs(sel.received_at);
    for (const [label, t] of [['נשלחה מהספק', ev.provider_sent_at], ['הגיעה לשרת', ev.received_at]]) {
      if (!t) continue;
      const d = tsMs(t) - rcv;
      reasons.push(`ההודעה על האירוע ${label} ${(Math.abs(d) / 1000).toFixed(3)} שניות ${d >= 0 ? 'אחרי' : 'לפני'} שהטופס נקלט (מידע בלבד — אינו זמן האירוע)`);
    }
  }
  else if (!authorized) { verdict = 'NO_DATA'; reasons.push(`הזמן נמסר על ידי ${PROVIDER_HE[ev.source] || ev.source}, אך המקור המוסמך לתחרות הוא ${PROVIDER_HE[cs.event_provider] || cs.event_provider}`); }
  else if (ev.conflict && Math.abs(tsMs(ev.conflict.occurred_at) - tsMs(ev.occurred_at)) > Math.max(1000, u)) {
    verdict = 'NO_DATA'; reasons.push(`סתירה בין ספקים: ${PROVIDER_HE[ev.source] || ev.source} לעומת ${PROVIDER_HE[ev.conflict.source] || ev.conflict.source} — הפרש ${((tsMs(ev.conflict.occurred_at) - tsMs(ev.occurred_at)) / 1000).toFixed(1)} שניות`);
  } else if (windowVerdict(delta, u, W) === 'NO_DATA') {
    verdict = 'NO_DATA'; out.threshold_crossing = true;
    reasons.push(`טווח אי־הוודאות (±${u / 1000} שנ׳) חוצה את סף ה־${W / 1000} שניות — אין די דיוק להכרעה לפי כלל הזמן`);
  } else if (windowVerdict(delta, u, W) === 'OUTSIDE') { verdict = 'OUTSIDE'; reasons.push(`הטופס נקלט ${fmtSeconds(delta, precision)} שניות לפני האירוע — ${W / 1000} שניות או יותר`); }
  else if (windowVerdict(delta, u, W) === 'WITHIN') {
    verdict = 'WITHIN'; reasons.push(`הטופס נקלט ${fmtSeconds(delta, precision)} שניות לפני האירוע — פחות מ־${W / 1000} שניות`);
    if (delta - u < 0) reasons.push('טווח אי־הוודאות חוצה את רגע האירוע — ייתכן שהאירוע קדם לטופס');
  } else {
    // האירוע קדם לטופס: האם הוצע יחס ישן? האם השוק הושהה? האם נפתח מחדש עם יחס עדכני?
    const occ = tsMs(ev.occurred_at), pub = tsMs(sel.odds_published_at);
    const susp = (await c.query(`SELECT at, status, holds FROM market_log WHERE market_id=$1 AND at >= $2::timestamptz ORDER BY at LIMIT 1`, [sel.market_id, ev.occurred_at])).rows[0];
    const stateAtReceive = (await c.query(`SELECT status, holds, at FROM market_log WHERE market_id=$1 AND at <= $2::timestamptz ORDER BY at DESC, id DESC LIMIT 1`, [sel.market_id, sel.received_at])).rows[0];
    out.after = { stale_odds: pub != null && pub < occ, suspended_at_receive: stateAtReceive?.status === 'suspended', state_at_receive: stateAtReceive };
    if (pub != null && pub < occ) {
      verdict = 'AFTER_STALE';
      reasons.push(`האירוע קדם לטופס ב־${fmtSeconds(delta, precision)} שניות, והיחס שאושר (${Number(sel.odds).toFixed(2)}) פורסם לפני האירוע — הוצע יחס ישן. ניתן לשקול פסילה.`);
    } else {
      verdict = 'AFTER_VALID';
      reasons.push(`האירוע קדם לטופס ב־${fmtSeconds(delta, precision)} שניות, אבל היחס שאושר פורסם אחרי האירוע${susp?.status === 'suspended' ? ' ואחרי השהיית השוק — השוק נפתח מחדש עם יחס עדכני' : ''}. הימור תקין — נשאר בתוקף.`);
    }
  }
  const can_void = verdict === 'WITHIN' || verdict === 'AFTER_STALE';
  const secs = delta != null ? fmtSeconds(delta, precision) : null;
  const H = {
    WITHIN: `הטופס התקבל ${secs} שניות לפני ${evLabel}. הבחירה שנבדקת היא ‘${selLabel}’. הבקשה נמצאת בתוך חלון ${W / 1000} השניות — עומד בתנאי הזמן, ניתן לשקול פסילה.`,
    OUTSIDE: `הטופס התקבל ${secs} שניות לפני ${evLabel}. הבחירה שנבדקת היא ‘${selLabel}’. מחוץ לחלון ${W / 1000} השניות — פסילה מכוח כלל זה חסומה.`,
    AFTER_STALE: `הטופס התקבל ${secs} שניות אחרי ${evLabel}, ביחס שפורסם לפני האירוע. הבחירה: ‘${selLabel}’. הוצע יחס ישן — ניתן לשקול פסילה.`,
    AFTER_VALID: `הטופס התקבל ${secs} שניות אחרי ${evLabel}, ביחס עדכני שפורסם אחרי האירוע. הבחירה: ‘${selLabel}’. ההימור תקין ונשאר בתוקף.`,
    NO_DATA: out.manual_review ? `אין זמן אירוע מאומת — נדרשת בדיקה ידנית. האירוע: ${evLabel}; הבחירה: ‘${selLabel}’. ההימור לא נפסל אוטומטית; ההחלטה והבודק יתועדו.` : `אין די נתונים להכרעה לגבי ${evLabel}. הבחירה: ‘${selLabel}’. פסילה מכוח כלל הזמן חסומה עד לקבלת ראיה מספקת.`,
    NOT_RELEVANT: `${evLabel} אינו משפיע על הבחירה ‘${selLabel}’ — כלל הזמן לא חל.`,
    EVENT_CANCELLED: `${evLabel} בוטל — כלל הזמן לא חל על אירוע שבוטל. הבחירה: ‘${selLabel}’.`,
  };
  const verdictHe = { WITHIN: 'עומד בתנאי הזמן — ניתן לשקול פסילה', OUTSIDE: 'מחוץ לחלון 25 השניות', AFTER_STALE: 'האירוע קדם לטופס — יחס ישן', AFTER_VALID: 'האירוע קדם לטופס — שוק נפתח מחדש, ההימור תקין', NO_DATA: 'אין די נתונים להכרעה', NOT_RELEVANT: 'האירוע אינו משפיע על הבחירה', EVENT_CANCELLED: 'האירוע בוטל' };
  if (out.manual_review) verdictHe.NO_DATA = 'אין זמן אירוע מאומת — נדרשת בדיקה ידנית';
  out.before_after = delta == null ? null : delta >= 0 ? 'before' : 'after';
  out.verdict = verdict; out.verdict_he = verdictHe[verdict]; out.can_void = can_void; out.headline = H[verdict].replace('25 השניות', `${W / 1000} השניות`); out.reasons = reasons;
  out.display_seconds = secs;
  out.timeline = await buildTimeline(sel, ev, c);
  return out;
}

// ציר זמן אחד — כל הזמנים ב-UTC (התצוגה ממירה לאזור הזמן של המשתמש עם סימון)
async function buildTimeline(sel, ev, c) {
  const T = [];
  const add = (at, kind, text, extra = {}) => { if (at) T.push({ at: new Date(at).toISOString(), kind, text, ...extra }); };
  add(sel.received_at, 'request', 'בקשת ההימור נקלטה לראשונה בשרת האתר', { attempts: sel.attempts });
  if (sel.attempts > 1) add(sel.last_attempt_at, 'retry', `ניסיון שליחה חוזר (${sel.attempts} ניסיונות) — זמן הקליטה המקורי נשמר`);
  add(sel.accepted_at, 'accepted', `הטופס אושר · יחס שנבחר ${Number(sel.odds_seen ?? sel.odds).toFixed(2)} · יחס שאושר ${Number(sel.odds).toFixed(2)} · גרסת יחס ${sel.odds_version} · גרסת שוק ${sel.market_version ?? '—'}`);
  add(sel.odds_published_at, 'odds', `היחס שאושר (${Number(sel.odds).toFixed(2)}) נקלט באתר`);
  if (ev) {
    const src = PROVIDER_HE[ev.source] || ev.source || 'ספק';
    if (ev.occurred_at) add(ev.occurred_at, 'event', `${ev.text_he} — זמן התרחשות לפי ${src} (דיוק: ${PRECISION_HE[ev.precision] || '—'}${ev.uncertainty_ms ? `, ±${ev.uncertainty_ms / 1000} שנ׳` : ''})`, { authoritative: true });
    else T.push({ at: null, kind: 'event', text: `${ev.text_he} — אין זמן התרחשות מדויק (${ev.precision === 'min' ? `דקה ${ev.minute}` : 'חסר'})`, authoritative: true });
    add(ev.provider_entered_at, 'provider', `האירוע הוזן אצל ${src}`);
    add(ev.provider_sent_at, 'provider', `העדכון נשלח מ-${src}`);
    add(ev.received_at, 'ingest', 'העדכון נקלט באתר (אינו זמן האירוע)');
    for (const v of (await c.query(`SELECT * FROM event_versions WHERE event_id=$1 AND kind <> 'original' ORDER BY at`, [ev.id])).rows) {
      const K = { var_check: 'נפתחה בדיקת VAR', var_confirmed: 'החלטת VAR: האירוע אושר', var_overturned: 'החלטת VAR: האירוע נפסל', time_correction: `תיקון חותמת זמן: ${v.occurred_at ? new Date(v.occurred_at).toISOString() : 'ללא זמן מדויק'} (קודם: ${v.data?.previous ? new Date(v.data.previous).toISOString() : '—'})`, conflict: `סתירה: ${PROVIDER_HE[v.source] || v.source} מוסר ${v.occurred_at ? new Date(v.occurred_at).toISOString() : 'ללא זמן'}`, cancelled: 'האירוע בוטל' };
      add(v.at, 'correction', K[v.kind] || v.kind);
    }
  }
  const lo = Math.min(...[sel.received_at, ev?.occurred_at, ev?.received_at].filter(Boolean).map(tsMs)) - 60000;
  const hi = Math.max(...[sel.accepted_at, ev?.received_at].filter(Boolean).map(tsMs)) + 60000;
  // השוק של הבחירה + שוק התוצאה של המשחק (שוק ״השער הבא״ חדש נפתח רק אחרי האירוע — ההשהיה נראית בשוק התוצאה)
  const mkIds = (await c.query(`SELECT id, split_part(key,'@',1) AS key FROM markets WHERE match_id=$1 AND (id=$2 OR split_part(key,'@',1) IN ('1x2','ml'))`, [sel.match_id, sel.market_id])).rows;
  const ml = (await c.query(`SELECT * FROM market_log WHERE market_id = ANY($1) AND at BETWEEN to_timestamp($2/1000.0) AND to_timestamp($3/1000.0) ORDER BY at, id`, [mkIds.map((x) => x.id), lo, hi])).rows;
  const prevBy = new Map();
  for (const r of ml) {
    if (prevBy.get(r.market_id) === r.status) continue;
    prevBy.set(r.market_id, r.status);
    const other = Number(r.market_id) !== Number(sel.market_id);
    const sfx = other ? ` · שוק ${mkIds.find((x) => Number(x.id) === Number(r.market_id))?.key === 'ml' ? 'המנצחת' : 'התוצאה (1X2)'} במשחק` : '';
    if (other && r.status === 'active') { add(r.at, 'market', `שוק התוצאה במשחק נפתח מחדש${sfx ? '' : ''}`); continue; }
    if (other) { if (r.status === 'suspended') add(r.at, 'market', `האתר השהה את שווקי המשחק (${(r.holds || []).map((h) => HOLD_TXT[h] || h).join(', ')})${sfx}`); continue; }
    const HH = { bet_stop: 'עצירת ספק', score: 'אירוע במשחק / שינוי תוצאה', feed: 'עיכוב בעדכונים', provider: 'השהיית ספק', manual: 'סגירה' };
    if (r.status === 'suspended') add(r.at, 'market', `האתר השהה את השוק (${(r.holds || []).map((h) => HH[h] || h).join(', ') || 'השהיה'})`);
    else if (r.status === 'active') {
      const o = (await c.query(`SELECT odds FROM odds_log WHERE outcome_id=$1 AND at <= $2::timestamptz + interval '1 second' ORDER BY at DESC LIMIT 1`, [sel.outcome_id, r.at])).rows[0];
      add(r.at, 'market', `השוק פתוח${o ? ` · יחס זמין לבחירה: ${Number(o.odds).toFixed(2)}` : ''}`);
    } else add(r.at, 'market', { settled: 'השוק הוכרע', cancelled: 'השוק בוטל', deactivated: 'השוק הוסר' }[r.status] || `מצב שוק: ${r.status}`);
  }
  for (const t of (await c.query(`SELECT * FROM transactions WHERE ticket_id=$1 AND type <> 'stake' ORDER BY at`, [sel.ticket_id])).rows) {
    add(t.at, 'money', `${{ payout: 'תשלום זכייה', refund: 'החזר', correction: 'תנועת תיקון' }[t.type] || t.type}: ${(t.amount / 100).toFixed(2)} ₪${t.note ? ` — ${t.note}` : ''}`);
  }
  return T.sort((a, b) => (a.at && b.at ? a.at.localeCompare(b.at) : a.at ? -1 : 1));
}

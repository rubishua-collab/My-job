// TifoSports → מסד הנתונים של האתר.
// כל אירוע, שוק ואפשרות הימור נשמרים עם המזהה של הספק (tf_event_id / tf_market_id / tf_outcome_id).
// משחק נשאר אותה שורה מלפני המשחק, דרך הלייב ועד ההכרעה — הטפסים שנשלחו נשארים משויכים אליו.
//
// כללים:
//  • אפשרות שאינה open — ננעלת מיד (באתר ובטופס). נפתחת רק אחרי עדכון מהספק שאומר open.
//  • שינוי תוצאה בלייב — שווקי הלייב של המשחק מושהים עד עדכון שווקים תקין מהספק (או טעינה מחדש מ-REST).
//  • אירוע שנסגר / הוסר לפני המשחק — כל השווקים שלו נעולים; אם חוזר — נפתחים לפי מצב האפשרויות.
//  • הכרעה: כל שורה פעם אחת לפי המזהה שלה; חזרה מהכרעה ותיקון נשמרים בהיסטוריה ומיושרים בתנועת תיקון.
import { pool, tx } from '../db/pool.js';
import { publish } from '../db/bus.js';
import { config } from '../lib/config.js';
import { marketsSnapshot } from './feed.js';
import { reconcileTicket } from './tickets.js';
import { getSetting, setSetting } from './settings.js';

const SPORT_BY_NAME = { football: 'soccer', soccer: 'soccer', basketball: 'basketball', tennis: 'tennis', 'ice hockey': 'ice_hockey', 'american football': 'american_football', baseball: 'baseball', handball: 'handball', boxing: 'boxing' };
// ענפים שבהם שינוי תוצאה משהה את שווקי הלייב (כמו בשאר המערכת; בכדורסל השינוי תכוף מדי)
const SCORE_HOLD = new Set(['soccer', 'ice_hockey', 'american_football', 'tennis', 'handball', 'baseball']);
const GOAL_TYPE = { soccer: 'goal', ice_hockey: 'goal', handball: 'goal', tennis: 'set' };

const COUNTRY_HE = {
  England: 'אנגליה', Spain: 'ספרד', Italy: 'איטליה', Germany: 'גרמניה', France: 'צרפת', Netherlands: 'הולנד', Portugal: 'פורטוגל', Belgium: 'בלגיה',
  Scotland: 'סקוטלנד', Turkey: 'טורקיה', Greece: 'יוון', Cyprus: 'קפריסין', Israel: 'ישראל', Austria: 'אוסטריה', Switzerland: 'שווייץ', Denmark: 'דנמרק',
  Sweden: 'שוודיה', Norway: 'נורווגיה', Poland: 'פולין', Czechia: 'צ׳כיה', 'Czech Republic': 'צ׳כיה', Croatia: 'קרואטיה', Serbia: 'סרביה', Romania: 'רומניה',
  Ukraine: 'אוקראינה', Russia: 'רוסיה', Brazil: 'ברזיל', Argentina: 'ארגנטינה', USA: 'ארה״ב', 'United States': 'ארה״ב', Mexico: 'מקסיקו', Japan: 'יפן',
  'Korea (South)': 'דרום קוריאה', 'South Korea': 'דרום קוריאה', China: 'סין', Australia: 'אוסטרליה', World: 'עולמי', Europe: 'אירופה', International: 'בינלאומי',
  'Saudi Arabia': 'ערב הסעודית', Egypt: 'מצרים', Finland: 'פינלנד', Hungary: 'הונגריה', Slovakia: 'סלובקיה', Slovenia: 'סלובניה', Bulgaria: 'בולגריה', Ireland: 'אירלנד', Wales: 'ויילס',
};
const MARKET_HE = {
  'Match Result': 'תוצאת סיום (1X2)', '1X2': 'תוצאת סיום (1X2)', 'Money Line': 'מנצחת', Moneyline: 'מנצחת', Winner: 'מנצח', 'Match Winner': 'מנצח המשחק',
  'Total Goals': 'מעל/מתחת שערים', Totals: 'סה״כ', Total: 'סה״כ', 'Total Points': 'סה״כ נקודות', 'Asian Handicap': 'הנדיקפ אסייתי', Handicap: 'הנדיקפ', Spread: 'הנדיקפ',
  'Both Teams To Score': 'שתי הקבוצות יבקיעו', 'Double Chance': 'סיכוי כפול', 'Draw No Bet': 'ללא תיקו', 'Correct Score': 'תוצאה מדויקת',
  '1st Half - Match Result': 'מחצית ראשונה (1X2)', '1st Half Result': 'מחצית ראשונה (1X2)', 'First Half Result': 'מחצית ראשונה (1X2)', 'Next Goal': 'השער הבא',
};
// ליגות מובילות — מוצגות ראשונות בדף הבית
const FEATURED = [/^premier league$/i, /^laliga$|^la liga$|^primera division$/i, /^serie a$/i, /^bundesliga$/i, /^ligue 1$/i, /champions league/i, /europa league/i, /conference league/i, /^nba$/i, /euroleague/i, /^ligat ha'?al$|^israeli premier league$/i, /^first division$/i];
const FEATURED_COUNTRY = { 'premier league': ['England', 'Israel'], 'serie a': ['Italy'], bundesliga: ['Germany'], 'ligue 1': ['France'], 'first division': ['Cyprus'] };
function isFeatured(name, country) {
  if (!FEATURED.some((r) => r.test(name || ''))) return false;
  const need = FEATURED_COUNTRY[String(name || '').toLowerCase()];
  return !need || need.includes(country);
}
const GROUP_GRP = { result: 'more', totals: 'goals', handicap: 'more', scoring: 'goals', periods: 'half', players: 'more', corners: 'more', cards: 'more', score: 'more', combos: 'more', minutes: 'more', rest_of_match: 'more', other: 'more' };

let sportMap = null; // tf sport id → { sport_id, key, enabled }
let countries = new Map(); // tf country id → { name, code }
export function setCountries(list) { countries = new Map((list || []).map((c) => [Number(c.id), c])); }

export async function syncSports(tfSports) {
  for (const s of tfSports || []) {
    const key = SPORT_BY_NAME[String(s.name || '').toLowerCase()];
    if (key) await pool.query(`UPDATE sports SET tf_sport_id=$2 WHERE key=$1 AND (tf_sport_id IS DISTINCT FROM $2)`, [key, Number(s.id)]);
  }
  sportMap = null;
  return loadSportMap();
}
export async function loadSportMap() {
  if (sportMap) return sportMap;
  sportMap = new Map((await pool.query('SELECT id, key, enabled, tf_sport_id FROM sports WHERE tf_sport_id IS NOT NULL')).rows.map((r) => [Number(r.tf_sport_id), { sport_id: r.id, key: r.key, enabled: r.enabled }]));
  return sportMap;
}
// הענפים שהאתר מציע (TIFO_SPORTS) — מזהי הספק
export async function offeredSportIds() {
  const m = await loadSportMap();
  return [...m.entries()].filter(([, v]) => config.tifo.sports.includes(v.key)).map(([id]) => id);
}

export function statusOf(ev) {
  switch (ev.state) {
    case 'upcoming': return 'scheduled';
    case 'live': return 'live';
    case 'suspended': return 'postponed';
    case 'closed': return { finished: 'ended', interrupted: 'interrupted', abandoned: 'abandoned', not_live: 'ended', withdrawn: 'cancelled' }[ev.close_reason] || 'ended';
    default: return 'postponed'; // מצב לא מוכר — לא פתוח להימורים
  }
}

const PHASE = { '1H': '1H', '2H': '2H', ET1: 'ET', ET2: 'ET', HT: 'HT', Q1: 'Q1', Q2: 'Q2', Q3: 'Q3', Q4: 'Q4', OT: 'OT', P1: 'P1', P2: 'P2', P3: 'P3' };
export function clockOf(clock, atMs) {
  if (!clock) return {};
  const p = String(clock.period || '');
  const phase = PHASE[p] || (/half ?time|break/i.test(p) ? 'HT' : /penalt/i.test(p) ? 'PEN' : /overtime/i.test(p) ? 'OT' : p);
  return { phase, period: p || null, minute: clock.minute ?? (clock.seconds != null && !clock.countdown ? Math.floor(clock.seconds / 60) : null), seconds: clock.seconds ?? null,
    remaining_sec: clock.countdown ? clock.seconds ?? null : null, running: clock.running ?? null, countdown: !!clock.countdown, at: new Date(atMs || Date.now()).toISOString() };
}

// טניס וענפי מערכות: המערכות והמשחקונים מתוך stats
function tennisScore(stats, base) {
  if (!stats?.periods?.length) return base;
  const ps = stats.periods.filter((x) => /^S\d+$/.test(x.period));
  if (!ps.length) return base;
  const cur = ps[ps.length - 1];
  return { ...base, sets: ps.slice(0, -1).map((x) => [x.home?.score ?? 0, x.away?.score ?? 0]), games: [cur.home?.score ?? 0, cur.away?.score ?? 0],
    points: stats.current ? [stats.current.home ?? '', stats.current.away ?? ''] : base.points, server: stats.current?.serve || base.server };
}

function slotFor(mk, sportKey) {
  if (!mk.main) return null;
  const n = (mk.outcomes || []).length, g = mk.group, name = String(mk.name || '');
  if (g === 'result' && n === 3) return '1x2';
  if (g === 'result' && n === 2) return 'ml';
  if (g === 'totals' && !/corner|card|booking/i.test(name)) return ['soccer', 'ice_hockey', 'handball'].includes(sportKey) ? 'ou' : 'total';
  if (g === 'handicap' && !/corner|card/i.test(name)) return 'spread';
  if (g === 'periods' && /1st half|first half/i.test(name) && /result|1x2/i.test(name) && n === 3) return 'ht_1x2';
  return null;
}
function marketKey(slot, mk) {
  if (!slot) return `tf@${mk.id}`;
  const line = ['ou', 'total', 'spread'].includes(slot) && mk.line != null ? `:${Number(mk.line)}` : '';
  return `${slot}${line}@${mk.id}`;
}
function marketNameHe(mk) {
  const base = MARKET_HE[mk.name] || mk.name || 'שוק';
  return mk.line != null && !String(base).includes(String(mk.line)) ? `${base} ${mk.line}` : base;
}
function outcomeKey(o, home, away, used) {
  const n = String(o.name || '').trim();
  let k = null;
  if (n === 'X' || /^draw$/i.test(n)) k = 'X';
  else if (/^over\b/i.test(n)) k = 'over';
  else if (/^under\b/i.test(n)) k = 'under';
  else if (/^yes$/i.test(n)) k = 'yes';
  else if (/^no$/i.test(n)) k = 'no';
  else if (home && (n === home || n.startsWith(home + ' '))) k = '1';
  else if (away && (n === away || n.startsWith(away + ' '))) k = '2';
  if (!k || used.has(k)) k = `o${o.id}`;
  used.add(k);
  return k;
}
function outcomeNameHe(n) {
  const s = String(n || '');
  if (s === 'X' || /^draw$/i.test(s)) return 'תיקו';
  return s.replace(/^Over\b/i, 'מעל').replace(/^Under\b/i, 'מתחת').replace(/^Yes$/i, 'כן').replace(/^No$/i, 'לא');
}
const isOpen = (status) => status === 'open';

// ---------- ליגה ----------
async function ensureLeague(c, ev, sport) {
  const id = Number(ev.league?.id);
  const hit = (await c.query('SELECT * FROM leagues WHERE tf_league_id=$1', [id])).rows[0];
  if (hit) return hit;
  const ctry = countries.get(Number(ev.country?.id)) || {};
  const cname = ev.country?.name || ctry.name || '';
  const code = String(ctry.code || 'xx').toLowerCase().replace(/^gb-.*/, 'gb');
  const l = (await c.query(
    `INSERT INTO leagues(sport_id, country_code, country_he, country_en, name_he, name_en, enabled, featured, tf_league_id, sort, cov_live_score, cov_events, cov_prematch_odds, cov_live_odds)
     VALUES ($1,$2,$3,$4,$5,$5,true,$8,$6,$7,true,true,true,true)
     ON CONFLICT (tf_league_id) DO UPDATE SET name_en=EXCLUDED.name_en RETURNING *`,
    [sport.sport_id, code, COUNTRY_HE[cname] || cname, cname, ev.league?.name || `ליגה ${id}`, id, 1000 + (ctry.order || 0), isFeatured(ev.league?.name, cname)])).rows[0];
  // המקור לתחרות: TifoSports. אין לו זמן אירוע במגרש — לכן כל בדיקת זמנים תסומן ״נדרשת בדיקה ידנית״ עד שיוגדר מקור אחר
  await c.query(`INSERT INTO competition_sources(league_id, odds_provider, event_provider, time_field, expected_precision, candidates, notes)
    VALUES ($1,'tifosports','tifosports','at — שעת שליחת ההודעה (לא זמן במגרש)','none',ARRAY['tifosports'],'TifoSports אינו מוסר זמן אירוע במגרש — בדיקת זמנים דורשת בדיקה ידנית') ON CONFLICT (league_id) DO NOTHING`, [l.id]);
  return l;
}

// ---------- אירוע שלם (REST או event.created) ----------
export async function upsertEvent(ev, { tRecv = Date.now(), via = 'rest', refresh = false } = {}) {
  const sports = await loadSportMap();
  const sport = sports.get(Number(ev.sport?.id));
  if (!sport || !config.tifo.sports.includes(sport.key)) return { skipped: 'sport' };
  const out = { pubs: [] };
  const res = await tx(async (c) => {
    const league = await ensureLeague(c, ev, sport);
    let m = (await c.query('SELECT m.*, $2::text sport FROM matches m WHERE tf_event_id=$1 FOR UPDATE', [ev.id, sport.key])).rows[0];
    const status = statusOf(ev);
    if (!m) {
      const score = sport.key === 'tennis' ? tennisScore(ev.stats, { home: ev.score?.home ?? 0, away: ev.score?.away ?? 0 }) : { home: ev.score?.home ?? 0, away: ev.score?.away ?? 0 };
      m = (await c.query(
        `INSERT INTO matches(league_id, home_he, home_en, away_he, away_en, start_at, status, ld_id, uof_id, mapping_status, mapping_note, score, clock, stats,
           tf_event_id, tf_updated_at, close_reason, live_coverage, sport_key, ld_updated_at, odds_updated_at)
         VALUES ($1,$2,$2,$3,$3,$4,$5,$6,$6,'matched','TifoSports — מזהה אחד לאירוע',$7,$8,$9,$10,$11,$12,$13,$14, now(), now()) RETURNING *, $14::text sport`,
        [league.id, ev.home?.name || '—', ev.away?.name || '—', ev.start_time, status, `tf:${ev.id}`, score, clockOf(ev.clock, tRecv), ev.stats || null,
         ev.id, ev.updated_at || null, ev.close_reason || null, ev.state === 'live' ? true : ev.close_reason === 'not_live' ? false : null, sport.key])).rows[0];
      out.created = true;
    } else if (!m.tf_updated_at || !ev.updated_at || new Date(ev.updated_at) >= new Date(m.tf_updated_at)) {
      const r = await applyEventState(c, m, ev, { tRecv, at: ev.updated_at, via });
      out.pubs.push(...r.pubs); m = r.m;
      if (ev.home?.name && ev.home.name !== m.home_en) await c.query('UPDATE matches SET home_en=$2, home_he=CASE WHEN home_he=home_en THEN $2 ELSE home_he END, away_en=$3, away_he=CASE WHEN away_he=away_en THEN $3 ELSE away_he END WHERE id=$1', [m.id, ev.home.name, ev.away?.name || m.away_en]);
      if (ev.stats !== undefined) await c.query('UPDATE matches SET stats=$2 WHERE id=$1', [m.id, ev.stats]);
    }
    await c.query(`SELECT set_config('orbet.score_ctx', $1, true)`, [JSON.stringify(m.score || null)]);
    const ids = [];
    for (const mk of ev.markets || []) { const id = await upsertMarket(c, m, sport.key, mk, ev); if (id) ids.push(id); }
    // טעינה מ-REST היא מצב אמת: השהיית ״שינוי תוצאה״ מוסרת אחרי שהשווקים נטענו מחדש
    if (refresh && ids.length) {
      await c.query(`UPDATE markets SET hold_score=false, version=version+1, updated_at=now() WHERE match_id=$1 AND hold_score`, [m.id]);
      await c.query(`UPDATE matches SET sync_state = CASE WHEN sync_state='score_pending' THEN 'ok' ELSE sync_state END WHERE id=$1`, [m.id]);
    }
    if (ids.length) await c.query('UPDATE matches SET odds_updated_at=now() WHERE id=$1', [m.id]);
    out.match_id = m.id;
    out.pubs.push({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id, ids.length ? null : []), t_recv: tRecv });
    return out;
  });
  for (const p of res.pubs || []) await publish(p);
  return res;
}

// מצב האירוע: התחלה, סטטוס, תוצאה ושעון. מחזיר הודעות לפרסום.
async function applyEventState(c, m, ev, { tRecv, at, via }) {
  const pubs = [];
  const status = ev.state ? statusOf(ev) : m.status;
  const sportKey = m.sport || m.sport_key;
  const oldScore = m.score || { home: 0, away: 0 };
  let newScore = ev.score ? { ...oldScore, home: ev.score.home ?? 0, away: ev.score.away ?? 0 } : oldScore;
  if (sportKey === 'tennis' && ev.stats) newScore = tennisScore(ev.stats, newScore);
  const clock = ev.clock !== undefined ? (ev.clock ? clockOf(ev.clock, tRecv) : {}) : m.clock;
  const scoreChanged = Number(newScore.home) !== Number(oldScore.home) || Number(newScore.away) !== Number(oldScore.away);
  const touchedEvents = [];
  const sentAt = at ? new Date(at) : null;

  if (scoreChanged && (status === 'live' || m.status === 'live')) {
    for (const side of ['home', 'away']) {
      const d = Number(newScore[side] ?? 0) - Number(oldScore[side] ?? 0);
      const team = side === 'home' ? m.home_he : m.away_he;
      const type = GOAL_TYPE[sportKey] || 'score';
      for (let i = 1; i <= d; i++) {
        const nth = Number(oldScore[side] ?? 0) + i;
        const ordinal = sportKey === 'tennis' ? null : (await c.query(`SELECT count(*)::int n FROM match_events WHERE match_id=$1 AND team=$2 AND type=$3 AND NOT cancelled`, [m.id, side, type])).rows[0].n + 1;
        const minute = clock?.minute ?? null;
        const text = type === 'set' ? `מערכה ל${team}` : `${type === 'goal' ? 'שער' : 'נקודות'} ל${team}${minute != null ? `, דקה ${minute}` : ''} (תוצאה ${newScore.home}–${newScore.away})`;
        // זמן הגול במגרש לא נמסר על ידי הספק: נשמרים רק שעת שליחת ההודעה (at) ושעת הגעתה לשרת. occurred_at נשאר ריק.
        const ins = await c.query(
          `INSERT INTO match_events(match_id, provider_event_id, type, team, minute, text_he, data, provider_ts, provider_sent_at, received_at, occurred_at, precision, source, time_field, ordinal)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8, to_timestamp($9/1000.0), NULL, NULL, 'tifosports', 'at (שעת שליחת ההודעה מהספק — אינה שעת האירוע במגרש)', $10)
           ON CONFLICT (match_id, provider_event_id) DO NOTHING RETURNING *`,
          [m.id, `tf:${side}:${nth}:${at || tRecv}`, type, side, minute, text, { score: newScore, via, nth }, sentAt, tRecv, ordinal]);
        if (ins.rowCount) {
          await c.query(`INSERT INTO event_versions(event_id, kind, occurred_at, precision, source, data) VALUES ($1,'original',NULL,NULL,'tifosports',$2)`,
            [ins.rows[0].id, { minute, provider_sent_at: sentAt?.toISOString() || null, received_at: new Date(tRecv).toISOString() }]);
          await c.query(`INSERT INTO provider_samples(provider, league_id, match_id, kind, ms, verified) VALUES ('tifosports',$1,$2,'event_latency',$3,false)`,
            [m.league_id, m.id, sentAt ? Math.max(0, tRecv - sentAt.getTime()) : null]).catch(() => {});
          pubs.push({ evt: { id: ins.rows[0].id, type, team: side, minute, text_he: text } });
        }
      }
      // תוצאה ירדה — השער האחרון של הקבוצה בוטל (VAR / תיקון). הגרסה המקורית נשמרת.
      for (let i = 0; i < -d; i++) {
        const last = (await c.query(`SELECT * FROM match_events WHERE match_id=$1 AND team=$2 AND NOT cancelled AND type IN ('goal','score','set') ORDER BY id DESC LIMIT 1`, [m.id, side])).rows[0];
        if (!last) break;
        await c.query(`UPDATE match_events SET cancelled=true, var_state='overturned', text_he = text_he || ' — בוטל' WHERE id=$1`, [last.id]);
        await c.query(`INSERT INTO event_versions(event_id, kind, data) VALUES ($1,'cancelled',$2)`, [last.id, { reason: 'הספק הוריד את התוצאה', at: at || null }]);
        touchedEvents.push({ id: last.id, reason: 'הספק תיקן את התוצאה — השער בוטל' });
        await c.query(`INSERT INTO match_events(match_id, provider_event_id, type, team, text_he, data, provider_ts, provider_sent_at, received_at, source)
           VALUES ($1,$2,'goal_cancelled',$3,$4,$5,$6,$6,to_timestamp($7/1000.0),'tifosports') ON CONFLICT DO NOTHING`,
          [m.id, `tf:cancel:${last.id}`, side, `תיקון תוצאה: ${oldScore.home}–${oldScore.away} ← ${newScore.home}–${newScore.away}`, { ref: last.id }, sentAt, tRecv]);
        pubs.push({ evt: { id: last.id, type: 'goal_cancelled', team: side, text_he: `תיקון תוצאה — השער של ${side === 'home' ? m.home_he : m.away_he} בוטל` } });
      }
    }
    if (SCORE_HOLD.has(sportKey)) {
      await c.query(`UPDATE markets SET hold_score=true, version=version+1, updated_at=now() WHERE match_id=$1 AND is_live AND status IN ('active','suspended')`, [m.id]);
    }
  }

  // מעברי סטטוס
  const wasOpen = ['scheduled', 'live'].includes(m.status), nowOpen = ['scheduled', 'live'].includes(status);
  if (status === 'live' && m.status !== 'live') await c.query(`UPDATE markets SET is_live=true WHERE match_id=$1 AND status IN ('active','suspended')`, [m.id]);
  if (wasOpen && !nowOpen) {
    await c.query(`UPDATE markets SET hold_provider=true, version=version+1, updated_at=now() WHERE match_id=$1 AND status IN ('active','suspended')`, [m.id]);
  } else if (!wasOpen && nowOpen) {
    // חזרה (משחק שחודש / הוחזר ללוח): כל שוק נפתח לפי מצב האפשרויות שלו אצל הספק
    await c.query(`UPDATE markets mk SET hold_provider = NOT EXISTS (SELECT 1 FROM outcomes o WHERE o.market_id=mk.id AND o.tf_status='open'), version=version+1, updated_at=now()
      WHERE match_id=$1 AND status IN ('active','suspended')`, [m.id]);
  }
  const liveCov = status === 'live' ? true : ev.close_reason === 'not_live' ? false : m.live_coverage;
  const upd = (await c.query(
    `UPDATE matches SET score=$2, clock=$3, status=$4, start_at=coalesce($5, start_at), close_reason=$6, live_coverage=$7, tf_updated_at=GREATEST(coalesce(tf_updated_at,'-infinity'), coalesce($8::timestamptz,'-infinity')),
       ld_updated_at=now(), version=version+1, sync_state = CASE WHEN $9 THEN 'score_pending' ELSE sync_state END
     WHERE id=$1 RETURNING *`,
    [m.id, newScore, clock || {}, status, ev.start_time || null, ev.state ? (ev.close_reason ?? null) : m.close_reason, liveCov, at || null, scoreChanged && SCORE_HOLD.has(sportKey) && status === 'live'])).rows[0];
  upd.sport = sportKey;
  const evt = pubs.find((p) => p.evt)?.evt || null;
  const out = [{ t: 'match', id: upd.id, status: upd.status, score: upd.score, clock: upd.clock, ld_updated_at: upd.ld_updated_at, sync_state: upd.sync_state, version: upd.version, close_reason: upd.close_reason, live_coverage: upd.live_coverage,
    t_recv: tRecv, t_prov: at || null, ...(evt ? { event: evt } : {}) }];
  if (scoreChanged || wasOpen !== nowOpen || (status === 'live') !== (m.status === 'live')) out.push({ t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id), t_recv: tRecv });
  return { pubs: out, m: upd, scoreChanged, touchedEvents };
}

// ---------- שוק ----------
async function upsertMarket(c, m, sportKey, mk, ev) {
  const exists = (await c.query('SELECT id FROM markets WHERE tf_market_id=$1', [mk.id])).rows[0];
  if (!exists && !config.tifo.marketGroups.includes('all') && !config.tifo.marketGroups.includes(mk.group) && !mk.main) return null;
  const slot = slotFor(mk, sportKey);
  const grp = slot ? (slot === 'ht_1x2' ? 'half' : 'main') : GROUP_GRP[mk.group] || 'more';
  const live = m.status === 'live';
  const row = (await c.query(
    `INSERT INTO markets(match_id, key, name_he, grp, is_live, status, hold_provider, sort, specifier, tf_market_id, tf_dict_id, line)
     VALUES ($1,$2,$3,$4,$5,'suspended',true,$6,$7,$8,$9,$10)
     ON CONFLICT (tf_market_id) DO UPDATE SET name_he=EXCLUDED.name_he, grp=EXCLUDED.grp, sort=EXCLUDED.sort, line=EXCLUDED.line, tf_dict_id=EXCLUDED.tf_dict_id,
       is_live = markets.is_live OR EXCLUDED.is_live
     RETURNING *`,
    [m.id, marketKey(slot, mk), marketNameHe(mk), grp, live, (mk.order ?? 100) * 10 + (mk.main ? 0 : 5), mk.line != null ? String(mk.line) : null, mk.id, mk.market_id || null, mk.line ?? null])).rows[0];
  if (['settled', 'cancelled'].includes(row.status)) return row.id;
  const used = new Set((await c.query('SELECT key FROM outcomes WHERE market_id=$1', [row.id])).rows.map((r) => r.key));
  for (const o of mk.outcomes || []) await upsertOutcome(c, row.id, o, ev?.home?.name || m.home_en, ev?.away?.name || m.away_en, used);
  await recomputeMarket(c, row.id, m.status);
  return row.id;
}

async function upsertOutcome(c, marketId, o, home, away, used) {
  const cur = (await c.query('SELECT * FROM outcomes WHERE tf_outcome_id=$1', [o.id])).rows[0];
  const status = ['open', 'suspended', 'closed', 'settled'].includes(o.status) ? o.status : 'suspended';
  const price = o.price != null ? Number(o.price) : cur ? Number(cur.odds) : 1.01;
  if (!cur) {
    await c.query(`INSERT INTO outcomes(market_id, key, name_he, odds, active, published_at, tf_outcome_id, tf_status, tf_updated_at)
      VALUES ($1,$2,$3,$4,$5, clock_timestamp(), $6,$7,$8) ON CONFLICT (tf_outcome_id) DO NOTHING`,
      [marketId, outcomeKey(o, home, away, used), outcomeNameHe(o.name), price, isOpen(status), o.id, status, o.updated_at || null]);
    return;
  }
  // הנתון החדש גובר: מתעלמים מעדכון ישן יותר ממה שכבר נשמר
  if (o.updated_at && cur.tf_updated_at && new Date(o.updated_at) < new Date(cur.tf_updated_at)) return;
  await setOutcome(c, cur, price, status, o.updated_at || null, o.name ? outcomeNameHe(o.name) : null);
}

async function setOutcome(c, cur, price, status, updatedAt, nameHe = null) {
  const priceChanged = Number(cur.odds) !== Number(price);
  const activeChanged = cur.active !== isOpen(status);
  if (!priceChanged && !activeChanged && cur.tf_status === status && !nameHe) return false;
  await c.query(
    `UPDATE outcomes SET prev_odds = CASE WHEN $2 THEN odds ELSE prev_odds END, odds=$3, active=$4, tf_status=$5,
       odds_version = CASE WHEN $2 OR $6 THEN odds_version + 1 ELSE odds_version END,
       published_at = CASE WHEN $2 OR $6 THEN clock_timestamp() ELSE published_at END,
       tf_updated_at = GREATEST(coalesce(tf_updated_at,'-infinity'), coalesce($7::timestamptz,'-infinity')), name_he = coalesce($8, name_he)
     WHERE id=$1`, [cur.id, priceChanged, price, isOpen(status), status, activeChanged, updatedAt, nameHe]);
  return priceChanged || activeChanged;
}

// שוק פתוח רק אם יש בו לפחות אפשרות פתוחה אצל הספק, והמשחק עצמו פתוח להימורים
async function recomputeMarket(c, marketId, matchStatus, { clearScoreHold = false } = {}) {
  await c.query(
    `UPDATE markets mk SET hold_provider = (NOT EXISTS (SELECT 1 FROM outcomes o WHERE o.market_id=mk.id AND o.tf_status='open')) OR NOT ($2 = ANY(ARRAY['scheduled','live'])),
       hold_score = CASE WHEN $3 THEN false ELSE hold_score END,
       is_live = is_live OR $2 = 'live', version=version+1, updated_at=now()
     WHERE id=$1 AND status IN ('active','suspended')`, [marketId, matchStatus, clearScoreHold]);
}

// ---------- הודעות ערוץ ----------
export async function applyEventUpdated(msg, tRecv = Date.now()) {
  const r = await tx(async (c) => {
    const m = (await c.query('SELECT m.*, s.key sport FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.tf_event_id=$1 FOR UPDATE OF m', [msg.event_id])).rows[0];
    if (!m) return { unknown: true };
    const res = await applyEventState(c, m, { start_time: msg.start_time, state: msg.state, close_reason: msg.close_reason, score: msg.score, clock: msg.clock }, { tRecv, at: msg.at, via: 'socket' });
    return { match_id: m.id, scoreChanged: res.scoreChanged, live: res.m.status === 'live', touchedEvents: res.touchedEvents, pubs: res.pubs };
  });
  if (r.pubs) for (const p of r.pubs) await publish(p);
  return r;
}

export async function applyMarketCreated(msg, tRecv = Date.now()) {
  const sports = await loadSportMap();
  const r = await tx(async (c) => {
    const m = (await c.query('SELECT m.*, s.key sport FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.tf_event_id=$1 FOR UPDATE OF m', [msg.event_id])).rows[0];
    if (!m) return { unknown: true };
    await c.query(`SELECT set_config('orbet.score_ctx', $1, true)`, [JSON.stringify(m.score || null)]);
    const id = await upsertMarket(c, m, m.sport || sports.get(Number(msg.sport_id))?.key, msg.market, null);
    if (!id) return { skipped: true };
    await c.query('UPDATE matches SET odds_updated_at=now() WHERE id=$1', [m.id]);
    return { match_id: m.id, pub: { t: 'markets', match_id: m.id, markets: await marketsSnapshot(c, m.id, [id]), t_recv: tRecv, odds_updated_at: new Date().toISOString() } };
  });
  if (r.pub) await publish(r.pub);
  return r;
}

export async function applyMarketUpdated(msg, tRecv = Date.now()) {
  const r = await tx(async (c) => {
    const mk = (await c.query(`SELECT mk.id, mk.match_id, m.status m_status FROM markets mk JOIN matches m ON m.id=mk.match_id WHERE mk.tf_market_id=$1 FOR UPDATE OF mk`, [msg.event_market_id])).rows[0];
    if (!mk) return { unknown: true };
    await c.query(`SELECT set_config('orbet.score_ctx', (SELECT score::text FROM matches WHERE id=$1), true)`, [mk.match_id]);
    for (const o of msg.outcomes || []) {
      const cur = (await c.query('SELECT * FROM outcomes WHERE tf_outcome_id=$1', [o.id])).rows[0];
      if (!cur) continue;
      const status = ['open', 'suspended', 'closed', 'settled'].includes(o.status) ? o.status : 'suspended';
      await setOutcome(c, cur, o.price != null ? Number(o.price) : Number(cur.odds), status, msg.at || null);
    }
    // עדכון תקין מהספק לשוק הזה — מסיר את השהיית ״שינוי תוצאה״ של השוק
    await recomputeMarket(c, mk.id, mk.m_status, { clearScoreHold: true });
    const still = (await c.query(`SELECT count(*)::int n FROM markets WHERE match_id=$1 AND hold_score`, [mk.match_id])).rows[0].n;
    const um = (await c.query(`UPDATE matches SET odds_updated_at=now(), sync_state = CASE WHEN sync_state='score_pending' AND $2 = 0 THEN 'ok' ELSE sync_state END WHERE id=$1 RETURNING odds_updated_at, sync_state`, [mk.match_id, still])).rows[0];
    return { match_id: mk.match_id, pub: { t: 'markets', match_id: mk.match_id, markets: await marketsSnapshot(c, mk.match_id, [mk.id]), t_recv: tRecv, odds_updated_at: um.odds_updated_at, sync_state: um.sync_state } };
  });
  if (r.pub) await publish(r.pub);
  return r;
}

export async function applyStats(msg, tRecv = Date.now()) {
  const r = await tx(async (c) => {
    const m = (await c.query('SELECT m.*, s.key sport FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.tf_event_id=$1 FOR UPDATE OF m', [msg.event_id])).rows[0];
    if (!m) return { unknown: true };
    const score = m.sport === 'tennis' ? tennisScore(msg.stats, m.score) : m.score;
    const u = (await c.query('UPDATE matches SET stats=$2, score=$3, ld_updated_at=now(), version=version+1 WHERE id=$1 RETURNING *', [m.id, msg.stats, score])).rows[0];
    return { pub: { t: 'match', id: u.id, status: u.status, score: u.score, clock: u.clock, ld_updated_at: u.ld_updated_at, sync_state: u.sync_state, version: u.version, t_recv: tRecv } };
  });
  if (r.pub) await publish(r.pub);
  return r;
}

// ---------- הכרעות ----------
// שורה אחת = תוצאה של אפשרות אחת. כל מזהה מוחל פעם אחת בלבד.
export async function applySettlementRow(row, via = 'socket') {
  const result = ['won', 'lost', 'void'].includes(row.result) ? row.result : null; // pending (או ערך לא מוכר) = חזרה מהכרעה
  const touched = [];
  const r = await tx(async (c) => {
    const ins = await c.query(`INSERT INTO tf_settlements(id, event_id, outcome_id, result, correction, via) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [row.id, row.event_id, row.outcome_id, String(row.result || 'pending'), !!row.correction, via]);
    if (!ins.rowCount) return { duplicate: true };
    const o = (await c.query(`SELECT o.*, mk.match_id FROM outcomes o JOIN markets mk ON mk.id=o.market_id WHERE o.tf_outcome_id=$1 FOR UPDATE OF o`, [row.outcome_id])).rows[0];
    if (!o) return { unknown: true };
    await c.query('UPDATE tf_settlements SET previous=$2, applied=true WHERE id=$1', [row.id, o.result]);
    if ((o.result || null) === result) return { unchanged: true, match_id: o.match_id };
    const kind = result ? 'settle' : 'rollback';
    const s = (await c.query(`INSERT INTO settlements(market_id, kind, results, provider_msg_id, void_reason) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [o.market_id, kind, { [o.key]: result || 'pending', correction: !!row.correction, previous: o.result, tf_settlement_id: row.id, tf_outcome_id: row.outcome_id }, `tf:${row.id}`,
        row.correction ? 'תיקון תוצאה מהספק' : !result ? 'הספק חזר מהכרעה' : null])).rows[0];
    await c.query(`UPDATE outcomes SET result=$2, tf_status = CASE WHEN $2::text IS NULL THEN 'suspended' ELSE 'settled' END, active = false WHERE id=$1`, [o.id, result]);
    await c.query(`UPDATE ticket_selections SET result=$2 WHERE outcome_id=$1 AND NOT void_override`, [o.id, result]);
    // השוק מוכרע כשלכל האפשרויות יש תוצאה; חזרה מהכרעה מחזירה אותו למצב מושהה
    await c.query(`UPDATE markets mk SET status = CASE WHEN NOT EXISTS (SELECT 1 FROM outcomes x WHERE x.market_id=mk.id AND x.result IS NULL AND x.tf_status <> 'closed') THEN 'settled'
        WHEN mk.status='settled' THEN 'suspended' ELSE mk.status END, hold_provider=true, version=version+1, updated_at=now() WHERE id=$1`, [o.market_id]);
    for (const t of (await c.query(`SELECT DISTINCT ticket_id FROM ticket_selections WHERE outcome_id=$1`, [o.id])).rows) touched.push({ ticket_id: t.ticket_id, settlement_id: s.id });
    return { applied: true, match_id: o.match_id, pub: { t: 'markets', match_id: o.match_id, markets: await marketsSnapshot(c, o.match_id, [o.market_id]) } };
  });
  if (r.pub) await publish(r.pub);
  for (const t of touched) await reconcileTicket(t.ticket_id, t.settlement_id);
  return { ...r, tickets: touched.length };
}

// ---------- בדיקת טופס: מצב עדכני מהספק נכתב לאתר ----------
export async function applyOutcomeStates(rows) {
  const changed = new Map();
  await tx(async (c) => {
    for (const o of rows) {
      const cur = (await c.query('SELECT o.*, mk.match_id, m.status m_status FROM outcomes o JOIN markets mk ON mk.id=o.market_id JOIN matches m ON m.id=mk.match_id WHERE o.tf_outcome_id=$1 FOR UPDATE OF o', [o.id])).rows[0];
      if (!cur) continue;
      if (o.updated_at && cur.tf_updated_at && new Date(o.updated_at) < new Date(cur.tf_updated_at)) continue;
      const status = ['open', 'suspended', 'closed', 'settled'].includes(o.status) ? o.status : 'suspended';
      if (await setOutcome(c, cur, Number(o.price ?? cur.odds), status, o.updated_at || null)) {
        await recomputeMarket(c, cur.market_id, cur.m_status);
        if (!changed.has(cur.match_id)) changed.set(cur.match_id, new Set());
        changed.get(cur.match_id).add(cur.market_id);
      }
    }
    for (const [mid, mks] of changed) await publish({ t: 'markets', match_id: mid, markets: await marketsSnapshot(c, mid, [...mks]) }, c);
  });
  return changed.size;
}

// ---------- מצב הקליטה (נשמר במסד) ----------
export async function getCursor() { return (await pool.query(`SELECT value FROM settings WHERE key='tifo_cursor'`)).rows[0]?.value || {}; }
export async function saveCursor(v) { await setSetting('tifo_cursor', v); }
export async function saveProviderStatus(patch) {
  const cur = (await getSetting('tifo_status')) || {};
  await setSetting('tifo_status', { ...cur, ...patch, at: new Date().toISOString() });
}

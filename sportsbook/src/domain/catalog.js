// שאילתות לתצוגת השחקן: ענפים, ליגות, משחקים, ליין רץ, עמוד משחק, חיפוש
import { pool } from '../db/pool.js';
import { marketsSnapshot } from './feed.js';
import { config } from '../lib/config.js';

export async function sportsTree({ admin = false } = {}) {
  const sports = (await pool.query(`SELECT * FROM sports ${admin ? '' : 'WHERE enabled'} ORDER BY sort, id`)).rows;
  const leagues = (await pool.query(
    `SELECT l.*, (SELECT count(*)::int FROM matches m WHERE m.league_id=l.id AND m.status IN ('scheduled','live') AND m.start_at < now() + interval '5 days') upcoming
     FROM leagues l ${admin ? '' : 'WHERE l.enabled'} ORDER BY l.featured DESC, l.sort, l.country_he, l.name_he`)).rows;
  // עם ספק אמיתי: השחקן רואה רק ליגות של הספק שיש בהן משחקים (בלי ליגות ההדגמה הריקות)
  const tifo = config.providers.odds === 'tifo';
  const visible = (l) => admin || !tifo || (l.tf_league_id && l.upcoming > 0);
  return sports.map((s) => ({ ...s, leagues: leagues.filter((l) => l.sport_id === s.id && visible(l)).map(leagueView) }));
}

function leagueView(l) {
  const oddsAny = l.cov_prematch_odds || l.cov_live_odds;
  return { id: l.id, sport_id: l.sport_id, country_code: l.country_code, country_he: l.country_he, country_en: l.country_en,
    name_he: l.name_he, name_en: l.name_en, featured: l.featured, enabled: l.enabled, in_package: l.in_package, upcoming: l.upcoming,
    coverage: { live_score: l.cov_live_score, events: l.cov_events, prematch_odds: l.cov_prematch_odds, live_odds: l.cov_live_odds },
    results_only: !oddsAny && (l.cov_live_score || l.cov_events), sr_tournament_id: l.sr_tournament_id };
}

const MATCH_COLS = `m.id, m.league_id, m.home_he, m.home_en, m.away_he, m.away_en, m.start_at, m.status, m.score, m.clock,
  m.ld_updated_at, m.odds_updated_at, m.sync_state, m.mapping_status, m.version, l.name_he league_he, l.name_en league_en,
  l.country_code, l.country_he, s.key sport, s.name_he sport_he, l.cov_prematch_odds, l.cov_live_odds, l.cov_live_score, m.live_coverage, m.close_reason, m.tf_event_id IS NOT NULL AS tf`;

async function attachMain(rows) {
  if (!rows.length) return rows;
  const ids = rows.map((r) => r.id);
  const mk = (await pool.query(
    `SELECT mk.* FROM markets mk WHERE mk.match_id = ANY($1) AND mk.grp IN ('main','half') AND mk.status <> 'deactivated' ORDER BY mk.sort, mk.id`, [ids])).rows;
  const outs = mk.length ? (await pool.query('SELECT * FROM outcomes WHERE market_id = ANY($1) ORDER BY id', [mk.map((m) => m.id)])).rows : [];
  const counts = (await pool.query(`SELECT match_id, count(*)::int n FROM markets WHERE match_id = ANY($1) AND status IN ('active','suspended') GROUP BY match_id`, [ids])).rows;
  for (const r of rows) {
    const bettable = r.mapping_status === 'matched';
    r.markets = mk.filter((m) => m.match_id === r.id).map((m) => ({
      id: m.id, key: m.key, name_he: m.name_he, grp: m.grp, status: bettable ? m.status : 'suspended', is_live: m.is_live,
      holds: ['bet_stop', 'score', 'feed', 'provider', 'manual'].filter((h) => m['hold_' + h]).concat(bettable ? [] : ['mapping']),
      outcomes: outs.filter((o) => o.market_id === m.id).map((o) => ({ id: o.id, key: o.key, name_he: o.name_he, odds: o.odds, prev: o.prev_odds, v: o.odds_version, active: o.active })),
    }));
    r.market_count = counts.find((c) => c.match_id === r.id)?.n || 0;
    r.results_only = !r.cov_prematch_odds && !r.cov_live_odds;
  }
  return rows;
}

export async function matchesList({ leagueIds = [], date = null, sportKey = null, today = false, favoritesOf = null, live = false, q = null, limit = 300 }) {
  const where = [`l.enabled`, `s.enabled`];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (live) where.push(`m.status = 'live'`);
  else where.push(`m.status IN ('scheduled','live')`);
  if (leagueIds.length) where.push(`m.league_id = ANY(${p(leagueIds.map(Number))})`);
  if (sportKey) where.push(`s.key = ${p(sportKey)}`);
  if (today) where.push(`(m.start_at AT TIME ZONE 'Asia/Jerusalem')::date = (now() AT TIME ZONE 'Asia/Jerusalem')::date`);
  if (date) where.push(`(m.start_at AT TIME ZONE 'Asia/Jerusalem')::date = ${p(date)}::date`);
  if (favoritesOf) where.push(`(m.id IN (SELECT ref_id FROM favorites WHERE user_id=${p(favoritesOf)} AND kind='match') OR m.league_id IN (SELECT ref_id FROM favorites WHERE user_id=${p(favoritesOf)} AND kind='league'))`);
  if (q) {
    const like = p(`%${q}%`);
    where.push(`(m.home_he ILIKE ${like} OR m.away_he ILIKE ${like} OR m.home_en ILIKE ${like} OR m.away_en ILIKE ${like} OR l.name_he ILIKE ${like} OR l.name_en ILIKE ${like} OR l.country_he ILIKE ${like} OR l.country_en ILIKE ${like})`);
  }
  const rows = (await pool.query(
    `SELECT ${MATCH_COLS} FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id
     WHERE ${where.join(' AND ')} AND (m.uof_id IS NOT NULL OR l.cov_live_score)
     ORDER BY s.sort, m.status='live' DESC, m.start_at, l.name_he LIMIT ${Number(limit)}`, params)).rows;
  return attachMain(rows);
}

export async function matchDetail(id) {
  const m = (await pool.query(`SELECT ${MATCH_COLS} FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id WHERE m.id=$1`, [id])).rows[0];
  if (!m) return null;
  const markets = await marketsSnapshot(pool, m.id);
  const meta = (await pool.query('SELECT id, name_he, grp FROM markets WHERE match_id=$1', [m.id])).rows;
  const bettable = m.mapping_status === 'matched';
  m.markets = markets.filter((x) => x.status !== 'deactivated').map((x) => {
    const mm = meta.find((y) => y.id === x.id) || {};
    return { ...x, name_he: mm.name_he, grp: mm.grp, status: bettable ? x.status : 'suspended', holds: bettable ? x.holds : [...x.holds, 'mapping'] };
  });
  m.events = (await pool.query(`SELECT id, type, team, minute, text_he, cancelled, received_at FROM match_events WHERE match_id=$1 ORDER BY coalesce(seq, 0) DESC, id DESC LIMIT 200`, [m.id])).rows;
  m.results_only = !m.cov_prematch_odds && !m.cov_live_odds;
  return m;
}

// חיפוש בעברית ובאנגלית: קבוצות, משחקים וליגות
export async function search(q) {
  const s = String(q || '').trim();
  if (s.length < 2) return { leagues: [], matches: [] };
  const like = `%${s}%`;
  const leagues = (await pool.query(
    `SELECT l.*, s.name_he sport_he, s.key sport FROM leagues l JOIN sports s ON s.id=l.sport_id WHERE l.enabled AND s.enabled AND
     (l.name_he ILIKE $1 OR l.name_en ILIKE $1 OR l.country_he ILIKE $1 OR l.country_en ILIKE $1) ORDER BY l.featured DESC, l.name_he LIMIT 30`, [like])).rows.map((l) => ({ ...leagueView(l), sport_he: l.sport_he, sport: l.sport }));
  const matches = await matchesList({ q: s, limit: 40 });
  return { leagues, matches };
}

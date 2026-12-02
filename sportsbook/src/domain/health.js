// מצב נתוני לייב: לכל ספק וליגה — חיבור, עדכון אחרון, עיכוב נמדד (חציון/95%/99%), זמן מאומת, חסרים, סתירות ותיקונים.
// וגם: ניטור סטיית שעון של כל שרת מול שעון מסד הנתונים (מקור הזמן של קליטת הטפסים).
import os from 'node:os';
import { pool } from '../db/pool.js';
import { config } from '../lib/config.js';
import { PROVIDER_HE } from './timing.js';

export async function liveHealth() {
  const feeds = (await pool.query('SELECT * FROM feed_status ORDER BY feed')).rows;
  const perLeague = (await pool.query(
    `SELECT ps.provider, ps.league_id, l.name_he league, l.country_he,
       count(*) FILTER (WHERE kind='event_latency')::int events,
       count(*) FILTER (WHERE kind='event_latency' AND verified)::int verified,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY ms) FILTER (WHERE kind='event_latency' AND ms IS NOT NULL) p50,
       percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) FILTER (WHERE kind='event_latency' AND ms IS NOT NULL) p95,
       percentile_cont(0.99) WITHIN GROUP (ORDER BY ms) FILTER (WHERE kind='event_latency' AND ms IS NOT NULL) p99,
       count(*) FILTER (WHERE kind='correction')::int corrections, count(*) FILTER (WHERE kind='conflict')::int conflicts,
       count(*) FILTER (WHERE kind='gap')::int gaps, max(ms) FILTER (WHERE kind='recovery') recovery_max_ms,
       max(at) last_at
     FROM provider_samples ps LEFT JOIN leagues l ON l.id=ps.league_id WHERE ps.at > now() - interval '24 hours'
     GROUP BY ps.provider, ps.league_id, l.name_he, l.country_he ORDER BY events DESC`)).rows;
  const lastUpd = (await pool.query(
    `SELECT l.id league_id, max(m.ld_updated_at) last_ld, max(m.odds_updated_at) last_odds, count(*) FILTER (WHERE m.status='live')::int live,
       count(*) FILTER (WHERE m.status='live' AND m.sync_state <> 'ok')::int unsynced
     FROM matches m JOIN leagues l ON l.id=m.league_id WHERE m.status IN ('live','scheduled') GROUP BY l.id`)).rows;
  const lu = new Map(lastUpd.map((x) => [x.league_id, x]));
  const sources = (await pool.query(`SELECT cs.*, l.name_he league, l.country_he, s.name_he sport FROM competition_sources cs JOIN leagues l ON l.id=cs.league_id JOIN sports s ON s.id=l.sport_id WHERE l.enabled ORDER BY s.sort, l.featured DESC, l.sort`)).rows;
  const liveMatches = (await pool.query(
    `SELECT m.id, m.home_he, m.away_he, m.score, m.clock, m.sync_state, m.ld_updated_at, m.odds_updated_at, l.name_he league,
       count(mk.id) FILTER (WHERE mk.status='suspended')::int suspended, count(mk.id)::int markets
     FROM matches m JOIN leagues l ON l.id=m.league_id LEFT JOIN markets mk ON mk.match_id=m.id WHERE m.status='live' GROUP BY m.id, l.name_he ORDER BY l.name_he`)).rows;
  const clocks = (await pool.query(`SELECT DISTINCT ON (host) host, skew_ms, at FROM clock_samples WHERE at > now() - interval '10 minutes' ORDER BY host, at DESC`)).rows;
  const incidents = (await pool.query(`SELECT feed, kind, started_at, ended_at, extract(epoch from coalesce(ended_at, now()) - started_at)*1000 AS duration_ms, recovered_msgs, duplicates, jsonb_array_length(affected) affected FROM feed_incidents ORDER BY id DESC LIMIT 20`)).rows;
  return {
    mode: config.mode, providers: config.providers, demo: config.providers.liveData === 'demo',
    feeds, incidents, clocks, liveMatches,
    leagues: perLeague.map((r) => ({ ...r, provider_he: PROVIDER_HE[r.provider] || r.provider, verified_rate: r.events ? r.verified / r.events : null, ...(lu.get(r.league_id) || {}) })),
    sources: sources.map((s) => ({ ...s, odds_he: PROVIDER_HE[s.odds_provider] || s.odds_provider, event_he: PROVIDER_HE[s.event_provider] || s.event_provider })),
  };
}

export async function matchHealth(matchId) {
  const m = (await pool.query(`SELECT m.*, l.name_he league FROM matches m JOIN leagues l ON l.id=m.league_id WHERE m.id=$1`, [matchId])).rows[0];
  if (!m) return null;
  const markets = (await pool.query(`SELECT id, key, name_he, status, hold_bet_stop, hold_score, hold_feed, hold_provider, hold_manual, updated_at FROM markets WHERE match_id=$1 ORDER BY sort, id`, [matchId])).rows;
  const log = (await pool.query(`SELECT ml.*, mk.key FROM market_log ml JOIN markets mk ON mk.id=ml.market_id WHERE ml.match_id=$1 ORDER BY ml.at DESC LIMIT 200`, [matchId])).rows;
  const events = (await pool.query(`SELECT id, type, team, minute, text_he, occurred_at, precision, source, provider_sent_at, received_at, cancelled, var_state, conflict FROM match_events WHERE match_id=$1 ORDER BY id DESC LIMIT 100`, [matchId])).rows;
  return { match: m, markets, log, events };
}

// סטיית שעון: שעון השרת מול שעון מסד הנתונים. אם הסטייה גדלה — בדיקות הזמנים עלולות להיפגע, ולכן מנוטר ומתריע.
export function startClockMonitor(role) {
  const host = `${role}@${os.hostname()}`;
  const tick = async () => {
    try {
      const t0 = Date.now();
      const r = (await pool.query(`SELECT extract(epoch from clock_timestamp())*1000 AS ms`)).rows[0];
      const t1 = Date.now();
      const skew = Number(r.ms) - (t0 + t1) / 2;
      await pool.query(`INSERT INTO clock_samples(host, skew_ms) VALUES ($1,$2)`, [host, skew.toFixed(2)]);
      if (process.env.EMF_METRICS !== '0' && role === 'ingest') process.stdout.write(JSON.stringify({ _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'Orbet/Clock', Dimensions: [['Host']], Metrics: [{ Name: 'ClockSkewMs', Unit: 'Milliseconds' }] }] }, Host: role, ClockSkewMs: Math.abs(skew) }) + '\n');
    } catch { /* המסד לא זמין — ינוסה שוב */ }
  };
  tick();
  return setInterval(tick, 30000);
}

// חיווי מרוכז לספק TifoSports: מצב החיבור, עדכון אחרון, משחקים בלייב, סיום תקופת הניסיון, בדיקות טופס אחרונות
export async function providerPanel() {
  const st = (await pool.query(`SELECT value, updated_at FROM settings WHERE key='tifo_status'`)).rows[0];
  const feeds = (await pool.query('SELECT feed, state, since, note, last_msg_at, last_alive_at FROM feed_status ORDER BY feed')).rows;
  const counts = (await pool.query(`SELECT count(*) FILTER (WHERE status='live')::int live, count(*) FILTER (WHERE status='scheduled')::int upcoming,
      count(*) FILTER (WHERE status='live' AND live_coverage IS FALSE)::int no_cov, max(ld_updated_at) last_ld, max(odds_updated_at) last_odds
    FROM matches WHERE tf_event_id IS NOT NULL`)).rows[0];
  const checks = (await pool.query(`SELECT count(*)::int n, count(*) FILTER (WHERE ok)::int ok, count(*) FILTER (WHERE code='timeout')::int timeouts,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY ms) p95 FROM provider_checks WHERE at > now() - interval '24 hours'`)).rows[0];
  const settles = (await pool.query(`SELECT count(*)::int n, count(*) FILTER (WHERE correction)::int corrections, count(*) FILTER (WHERE result='pending')::int withdrawn
    FROM tf_settlements WHERE received_at > now() - interval '24 hours'`)).rows[0];
  const v = st?.value || {};
  const act = (await pool.query(`SELECT value FROM settings WHERE key='tifo_activation'`)).rows[0]?.value || null;
  const trialEnd = v.trial_ends_at ? new Date(v.trial_ends_at) : null;
  return {
    active: config.providers.odds === 'tifo' || config.providers.liveData === 'tifo',
    key_set: !!config.tifo.apiKey, gateway: !!config.tifo.proxyUrl, activation: act,
    connection: v.connection || 'not_started', socket: v.socket || null, feed_status: v.feed_status || null, recovering: !!v.recovering,
    last_message_at: [v.last_message_at, ...feeds.map((f) => f.last_msg_at)].filter(Boolean).map((x) => new Date(x).toISOString()).sort().pop() || null, last_update: counts.last_odds || counts.last_ld || null, status_at: st?.updated_at || null,
    live: counts.live, upcoming: counts.upcoming, live_no_coverage: counts.no_cov,
    account_state: v.account_state || null, trial_ends_at: v.trial_ends_at || null, trial_days_left: trialEnd ? Math.max(0, Math.ceil((trialEnd - Date.now()) / 86400e3)) : null,
    ends_at: v.ends_at || null, renew_url: v.renew_url || null, allowed_ips: v.allowed_ips || [], last_error: v.last_error || null,
    stats: v.stats || null, checks, settlements: settles, feeds,
  };
}

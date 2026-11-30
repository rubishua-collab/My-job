// התאמת מזהי משחקים בין חיבור נתוני המשחק (Live Data) לחיבור היחסים (UOF).
// משחק שלא הותאם בוודאות עובר לבדיקה בפאנל, וקבלת הימורים עליו חסומה עד אישור.
import { pool, tx } from '../db/pool.js';
import { config } from '../lib/config.js';
import { audit } from './audit.js';
import { bad, notFound } from '../lib/errors.js';
import { publish } from '../db/bus.js';

const STOP = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'cd', 'club', 'de', 'the', 'fk', 'sk', 'if', 'bk', 'ud', 'sd', 'calcio', 'football', 'team']);
export function normTeam(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9֐-׿ ]+/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ')
    .replace(/\butd\b/g, 'united').replace(/\bman\b/g, 'manchester').trim();
}
function bigrams(s) { const out = new Map(); for (let i = 0; i < s.length - 1; i++) { const b = s.slice(i, i + 2); out.set(b, (out.get(b) || 0) + 1); } return out; }
export function similarity(a, b) {
  a = normTeam(a); b = normTeam(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a), B = bigrams(b); let inter = 0;
  for (const [k, n] of A) inter += Math.min(n, B.get(k) || 0);
  const tot = [...A.values()].reduce((x, y) => x + y, 0) + [...B.values()].reduce((x, y) => x + y, 0);
  return tot ? (2 * inter) / tot : 0;
}
const numId = (s) => String(s || '').replace(/^.*:/, '');

export function mappingScore(a, b) {
  const names = (similarity(a.home_en, b.home_en) + similarity(a.away_en, b.away_en)) / 2;
  const dtMin = Math.abs(new Date(a.start_at) - new Date(b.start_at)) / 60000;
  const timePenalty = dtMin <= 5 ? 0 : dtMin <= 30 ? 0.05 : dtMin <= 120 ? 0.2 : 0.5;
  return Math.max(0, Math.round((names - timePenalty) * 1000) / 1000);
}

async function ensureLeague(c, fx) {
  let l = (await c.query('SELECT * FROM leagues WHERE sr_tournament_id=$1', [fx.tournament_ref])).rows[0];
  if (l) return l;
  const sport = (await c.query('SELECT * FROM sports WHERE key=$1', [fx.sport_key])).rows[0];
  if (!sport) return null;
  // ליגה חדשה מהספק נוצרת כבויה — האדמין הראשי מפעיל אותה מהניהול
  l = (await c.query(
    `INSERT INTO leagues(sport_id, country_code, country_he, country_en, name_he, name_en, enabled, sr_tournament_id)
     VALUES ($1,$2,$3,$4,$5,$6,false,$7) ON CONFLICT (sr_tournament_id) DO UPDATE SET name_en=EXCLUDED.name_en RETURNING *`,
    [sport.id, fx.country_code || 'xx', fx.country_he || fx.country_en || '', fx.country_en || '', fx.tournament_he || fx.tournament_en || fx.tournament_ref, fx.tournament_en || fx.tournament_ref, fx.tournament_ref])).rows[0];
  return l;
}

export async function upsertFixture(feed, fx) {
  const col = feed === 'live_data' ? 'ld_id' : 'uof_id';
  const other = feed === 'live_data' ? 'uof_id' : 'ld_id';
  return tx(async (c) => {
    // התאמה בין חיבורים — אחת בכל פעם, כדי ששני ״משחקים״ מקבילים לא ייווצרו במקביל
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('orbet_fixtures'))`);
    const league = await ensureLeague(c, fx);
    if (!league) return { skipped: 'unknown_sport' };
    const existing = (await c.query(`SELECT * FROM matches WHERE ${col}=$1`, [fx.ext_id])).rows[0];
    if (existing) {
      await c.query('UPDATE matches SET start_at=$2 WHERE id=$1', [existing.id, fx.start_at]);
      return { match_id: existing.id, existing: true };
    }
    // 1) אותו מזהה Sportradar בשני החיבורים — התאמה ודאית
    const exact = (await c.query(`SELECT * FROM matches WHERE ${col} IS NULL AND ${other} IS NOT NULL AND regexp_replace(${other}, '^.*:', '') = $1`, [numId(fx.ext_id)])).rows[0];
    if (exact) {
      await c.query(`UPDATE matches SET ${col}=$2, mapping_status='matched', mapping_score=1, mapping_note='מזהה זהה בשני החיבורים' WHERE id=$1`, [exact.id, fx.ext_id]);
      return { match_id: exact.id, mapping: 'matched', score: 1 };
    }
    // 2) התאמה לפי שמות קבוצות ושעת פתיחה
    const cands = (await c.query(
      `SELECT * FROM matches WHERE ${col} IS NULL AND ${other} IS NOT NULL AND league_id IN (SELECT id FROM leagues WHERE sport_id=$1)
       AND abs(extract(epoch FROM start_at - $2::timestamptz)) < 6*3600`, [league.sport_id, fx.start_at])).rows;
    let best = null, bestScore = 0;
    for (const m of cands) {
      let s = mappingScore(m, fx);
      if (m.league_id !== league.id) s = Math.max(0, s - 0.1);
      if (s > bestScore) { best = m; bestScore = s; }
    }
    if (best && bestScore >= config.matchAutoThreshold) {
      await c.query(`UPDATE matches SET ${col}=$2, mapping_status='matched', mapping_score=$3, mapping_note='התאמה אוטומטית לפי שמות ושעה' WHERE id=$1`, [best.id, fx.ext_id, bestScore]);
      return { match_id: best.id, mapping: 'matched', score: bestScore };
    }
    // ליגה בלי כיסוי נתוני משחק — אין מה להתאים; משחק מהיחסים בלבד פתוח להימורים לפני המשחק בלבד
    const noLd = !league.cov_live_score && !league.cov_events;
    const noOdds = !league.cov_prematch_odds && !league.cov_live_odds;
    const single = (feed === 'odds' && noLd) || (feed === 'live_data' && noOdds);
    const status = single ? 'matched' : best && bestScore >= 0.5 ? 'review' : 'unmatched';
    const note = status === 'review' ? `התאמה לא ודאית (${Math.round(bestScore * 100)}%) — נדרש אישור`
      : single ? (noLd ? 'ליגה ללא נתוני משחק — יחסים לפני משחק בלבד' : 'ליגה ללא יחסים — תוצאות בלבד') : 'אין משחק מקביל בחיבור השני';
    const ins = (await c.query(
      `INSERT INTO matches(league_id, home_he, home_en, away_he, away_en, start_at, ${col}, mapping_status, mapping_score, mapping_candidate, mapping_note, sport_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [league.id, fx.home_he || fx.home_en, fx.home_en, fx.away_he || fx.away_en, fx.away_en, fx.start_at, fx.ext_id, status,
       best ? bestScore : null, status === 'review' ? best.id : null, note, fx.sport_key])).rows[0];
    if (status === 'review') await publish({ t: 'mapping_review', match_id: ins.id }, c);
    return { match_id: ins.id, mapping: status, score: bestScore };
  });
}

// אישור / דחייה של התאמה בפאנל
export async function resolveMapping(actor, matchId, { accept, target_id }, ip) {
  return tx(async (c) => {
    const m = (await c.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [matchId])).rows[0];
    if (!m) throw notFound();
    const targetId = Number(target_id || m.mapping_candidate);
    if (!accept) {
      await c.query(`UPDATE matches SET mapping_status='rejected', mapping_candidate=NULL, mapping_note='נדחה בבדיקה ידנית' WHERE id=$1`, [m.id]);
      await audit(c, { actor, action: 'דחיית התאמת משחק', target: { id: null, name: `${m.home_he} – ${m.away_he}` }, before: { mapping: m.mapping_status }, after: { mapping: 'rejected' }, ip });
      return { ok: true };
    }
    const t = (await c.query('SELECT * FROM matches WHERE id=$1 FOR UPDATE', [targetId])).rows[0];
    if (!t || t.id === m.id) throw bad('לא נבחר משחק מקביל');
    const col = m.uof_id ? 'uof_id' : 'ld_id';
    if (t[col]) throw bad('למשחק המקביל כבר יש מזהה בחיבור הזה');
    const val = m[col];
    await c.query(`UPDATE matches SET ${col}=NULL WHERE id=$1`, [m.id]);
    await c.query(`UPDATE markets SET match_id=$2 WHERE match_id=$1`, [m.id, t.id]);
    await c.query(`UPDATE match_events SET match_id=$2 WHERE match_id=$1`, [m.id, t.id]);
    await c.query(`UPDATE matches SET ${col}=$2, mapping_status='matched', mapping_score=$3, mapping_note='אושר ידנית', ld_seq=GREATEST(ld_seq,$4) WHERE id=$1`, [t.id, val, m.mapping_score, m.ld_seq]);
    await c.query(`DELETE FROM favorites WHERE kind='match' AND ref_id=$1`, [m.id]);
    await c.query(`DELETE FROM matches WHERE id=$1`, [m.id]);
    await audit(c, { actor, action: 'אישור התאמת משחק', target: { id: null, name: `${t.home_he} – ${t.away_he}` }, before: { [col]: null, review_id: m.id }, after: { [col]: val, match_id: t.id }, ip });
    return { ok: true, match_id: t.id };
  });
}

export async function mappingQueue() {
  return (await pool.query(
    `SELECT m.*, l.name_he league_he, s.name_he sport_he,
       c.id cand_id, c.home_he cand_home, c.away_he cand_away, c.start_at cand_start, c.ld_id cand_ld, c.uof_id cand_uof
     FROM matches m JOIN leagues l ON l.id=m.league_id JOIN sports s ON s.id=l.sport_id LEFT JOIN matches c ON c.id=m.mapping_candidate
     WHERE m.mapping_status IN ('review','unmatched') AND m.status IN ('scheduled','live') ORDER BY m.mapping_status DESC, m.start_at LIMIT 200`)).rows;
}

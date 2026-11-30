// ספק הדגמה — מדמה שני חיבורים נפרדים (נתוני משחק + יחסים) עד שיהיו מפתחות Sportradar.
// כל הודעה עוברת דרך אותו צינור עיבוד שישמש את הפיד המסחרי.
import { TEAMS } from '../../db/seed-data.js';
import { buildMarkets, settleResults } from '../models.js';

const SPORT_OF = {
  'sr:tournament:8': 'soccer', 'sr:tournament:17': 'soccer', 'sr:tournament:23': 'soccer', 'sr:tournament:35': 'soccer', 'sr:tournament:34': 'soccer',
  'sr:tournament:266': 'soccer', 'sr:tournament:7': 'soccer', 'sr:tournament:937': 'soccer', 'sr:tournament:226': 'soccer',
  'sr:tournament:132': 'basketball', 'sr:tournament:138': 'basketball', 'sr:tournament:2066': 'basketball',
  'sr:tournament:2555': 'tennis', 'sr:tournament:2569': 'tennis', 'sr:tournament:31': 'american_football', 'sr:tournament:234': 'ice_hockey',
};
// ליגות שלפי טבלת הכיסוי אין להן נתוני משחק / יחסים בהדגמה
const NO_LIVE_DATA = new Set(['sr:tournament:937']);
const NO_ODDS = new Set(['sr:tournament:226']);

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export class DemoWorld {
  constructor({ deliver, random = true, log = () => {} }) {
    this.deliver = deliver; // (feed, msg) => void
    this.random = random;
    this.log = log;
    this.connected = { live_data: true, odds: true };
    this.matches = new Map();
    this.nextId = 70000000 + Math.floor(Math.random() * 1000000);
    this.lastLd = new Map(); // ld_id -> last message (for ״כפילות״)
    this.timers = [];
    this.oddsSeq = 0;
  }

  // ---------- מחזור חיים ----------
  start() {
    this.buildFixtures();
    for (const m of this.matches.values()) this.sendFixture(m);
    for (const m of this.matches.values()) this.sendOdds(m);
    this.timers.push(setInterval(() => this.alive(), 1000));
    this.timers.push(setInterval(() => this.tick(), 1000));
    if (this.random) {
      this.timers.push(setInterval(() => this.drift(), 3500));
      this.timers.push(setInterval(() => this.randomEvents(), 5000));
    }
  }
  stop() { for (const t of this.timers) clearInterval(t); this.timers = []; }

  emit(feed, msg) {
    msg.provider_ts = Date.now();
    if (feed === 'live_data' && msg.ld_id && msg.seq) this.matchByLd(msg.ld_id)?.history.push(msg);
    if (!this.connected[feed]) return; // בזמן ניתוק ההודעה לא מגיעה — תושלם בשחזור
    setImmediate(() => this.deliver(feed, structuredClone(msg)));
  }
  alive() {
    for (const f of ['live_data', 'odds']) if (this.connected[f]) this.deliver(f, { kind: 'alive', provider_ts: Date.now() });
  }

  matchByLd(ld) { for (const m of this.matches.values()) if (m.ld_id === ld) return m; return null; }
  matchByUof(u) { for (const m of this.matches.values()) if (m.uof_id === u) return m; return null; }

  // ---------- בניית משחקים ----------
  newMatch(t, home, away, startAt, opts = {}) {
    const id = this.nextId++;
    const sport = SPORT_OF[t];
    const m = {
      n: id, sport, t, home_he: home[0], home_en: home[1], rh: home[2], away_he: away[0], away_en: away[1], ra: away[2],
      start_at: new Date(startAt).toISOString(), status: 'scheduled', score: { home: 0, away: 0 }, clock: {}, seq: 0,
      ld_id: NO_LIVE_DATA.has(t) ? null : `sr:match:${id}`, uof_id: NO_ODDS.has(t) ? null : `sr:match:${id}`,
      history: [], goals: [], stopped: false, marketKeys: [], ...opts,
    };
    if (sport === 'tennis') m.score = { home: 0, away: 0, sets: [], games: [0, 0], points: ['0', '0'], server: 'home' };
    this.matches.set(id, m);
    return m;
  }

  buildFixtures() {
    const now = Date.now();
    const day = 864e5;
    for (const [t, teams] of Object.entries(TEAMS)) {
      const sport = SPORT_OF[t];
      if (!sport) continue;
      // חמישה ימים: היום ועוד ארבעה
      for (let d = 0; d < 5; d++) {
        const sh = [...teams].sort(() => Math.random() - 0.5);
        const games = Math.min(d === 0 ? 2 : 3, Math.floor(sh.length / 2));
        for (let g = 0; g < games; g++) {
          const base = new Date(now + d * day); base.setUTCHours(d === 0 ? Math.max(new Date().getUTCHours() + 2 + g, 0) % 24 : 12 + g * 3, [0, 15, 30, 45][g % 4], 0, 0);
          if (d === 0 && base.getTime() < now) base.setTime(now + (g + 2) * 3600e3);
          this.newMatch(t, sh[g * 2], sh[g * 2 + 1], base);
        }
      }
    }
    // משחקי לייב פעילים
    const T = (t, he) => TEAMS[t].find((x) => x[0] === he);
    this.barca = this.spawnBarca();
    const liveSoccer = [
      ['sr:tournament:17', 'ארסנל', 'צ׳לסי', 34, { home: 1, away: 0 }],
      ['sr:tournament:23', 'אינטר', 'מילאן', 71, { home: 1, away: 1 }],
      ['sr:tournament:266', 'מכבי חיפה', 'הפועל באר שבע', 12, { home: 0, away: 0 }],
    ];
    for (const [t, h, a, min, sc] of liveSoccer) {
      const m = this.newMatch(t, T(t, h), T(t, a), now - min * 60e3);
      Object.assign(m, { status: 'live', score: { ...sc, ht: min > 45 ? { ...sc } : undefined }, clock: { phase: min > 45 ? '2H' : '1H', minute: min, running: true } });
    }
    const nba = this.newMatch('sr:tournament:132', T('sr:tournament:132', 'בוסטון סלטיקס'), T('sr:tournament:132', 'לוס אנג׳לס לייקרס'), now - 80 * 60e3, { total_line_fixed: 220.5, spread_line: -6.5 });
    Object.assign(nba, { status: 'live', score: { home: 71, away: 66, periods: [[28, 24], [27, 25], [16, 17]] }, clock: { phase: 'Q3', remaining_sec: 312, running: true } });
    const el = this.newMatch('sr:tournament:138', T('sr:tournament:138', 'מכבי תל אביב'), T('sr:tournament:138', 'פנאתינייקוס'), now - 40 * 60e3, { total_line_fixed: 160.5, spread_line: 3.5 });
    Object.assign(el, { status: 'live', score: { home: 38, away: 41, periods: [[20, 22], [18, 19]] }, clock: { phase: 'Q2', remaining_sec: 95, running: true } });
    const ten = this.newMatch('sr:tournament:2555', T('sr:tournament:2555', 'יאניק סינר'), T('sr:tournament:2555', 'קרלוס אלקרס'), now - 70 * 60e3);
    Object.assign(ten, { status: 'live', score: { home: 1, away: 0, sets: [[6, 4]], games: [3, 2], points: ['30', '15'], server: 'home' }, clock: { phase: 'S2' } });
    const nhl = this.newMatch('sr:tournament:234', T('sr:tournament:234', 'אדמונטון אוילרס'), T('sr:tournament:234', 'פלורידה פנתרס'), now - 50 * 60e3);
    Object.assign(nhl, { status: 'live', score: { home: 2, away: 1, periods: [[1, 1], [1, 0]] }, clock: { phase: 'P2', remaining_sec: 640, running: true } });
    const nfl = this.newMatch('sr:tournament:31', T('sr:tournament:31', 'קנזס סיטי צ׳יפס'), T('sr:tournament:31', 'באפלו בילס'), now - 45 * 60e3, { total_line_fixed: 47.5, spread_line: -2.5 });
    Object.assign(nfl, { status: 'live', score: { home: 10, away: 7, periods: [[7, 7], [3, 0]] }, clock: { phase: 'Q2', remaining_sec: 404, running: true } });

    // מקרה התאמה לא ודאית: בחיבור היחסים השמות מקוצרים והשעה שונה — יופיע לבדיקה בפאנל
    const pl = TEAMS['sr:tournament:17'];
    const rv = this.newMatch('sr:tournament:17', pl[4], pl[9], now + 2 * day + 3600e3);
    rv.uof_id = `sr:match:${rv.n + 500000000}`;
    rv.uof_names = { home_en: 'Man Utd', away_en: 'West Ham Utd', delay_min: 40 };
  }

  spawnBarca() {
    const t = 'sr:tournament:8';
    const T = (he) => TEAMS[t].find((x) => x[0] === he);
    const m = this.newMatch(t, T('ברצלונה'), T('ריאל סוסיאדד'), Date.now() - 63 * 60e3, { scenario: 'barca' });
    Object.assign(m, { status: 'live', score: { home: 0, away: 0, ht: { home: 0, away: 0 } }, clock: { phase: '2H', minute: 63, running: true }, minuteMs: 60000 });
    return m;
  }

  sendFixture(m) {
    const base = { sport_key: m.sport, tournament_ref: m.t, home_he: m.home_he, home_en: m.home_en, away_he: m.away_he, away_en: m.away_en, start_at: m.start_at };
    if (m.ld_id) this.emit('live_data', { kind: 'fixture', ext_id: m.ld_id, ...base });
    if (m.uof_id) {
      const u = m.uof_names ? { home_en: m.uof_names.home_en, away_en: m.uof_names.away_en, start_at: new Date(new Date(m.start_at).getTime() + m.uof_names.delay_min * 60e3).toISOString() } : {};
      this.emit('odds', { kind: 'fixture', ext_id: m.uof_id, ...base, ...u });
    }
    if (m.ld_id && m.status === 'live') this.ldState(m);
  }

  ldState(m, extra = {}) {
    if (!m.ld_id) return;
    m.seq++;
    const msg = { kind: 'match_state', ld_id: m.ld_id, seq: m.seq, status: m.status, score: structuredClone(m.score), clock: { ...m.clock }, ...extra };
    this.lastLd.set(m.ld_id, msg);
    this.emit('live_data', msg);
  }
  ldEvent(m, ev) {
    if (!m.ld_id) return null;
    m.seq++;
    const msg = { kind: 'event', ld_id: m.ld_id, seq: m.seq, event_id: `${m.ld_id}:e${m.seq}`, status: m.status, score: structuredClone(m.score), clock: { ...m.clock }, source: 'demo', ...ev };
    this.lastLd.set(m.ld_id, msg);
    this.emit('live_data', msg);
    return msg;
  }

  sendOdds(m, { staleScore = null, forceActive = false } = {}) {
    if (!m.uof_id || ['ended', 'cancelled'].includes(m.status)) return;
    if (m.stopped && !forceActive) return;
    const view = { ...m, score: staleScore || m.score };
    const markets = buildMarkets(view, () => (this.random ? rnd(-0.015, 0.015) : 0));
    m.marketKeys = [...new Set([...m.marketKeys, ...markets.map((x) => x.key)])];
    this.emit('odds', { kind: 'odds_change', uof_id: m.uof_id, msg_id: `oc${++this.oddsSeq}`, is_live: m.status === 'live', score: m.status === 'live' ? { home: view.score.home, away: view.score.away, ...(m.sport === 'tennis' ? { games: view.score.games } : {}) } : null, markets });
  }

  // ---------- זרימה רציפה ----------
  tick() {
    const now = Date.now();
    for (const m of this.matches.values()) {
      if (m.status === 'scheduled' && new Date(m.start_at).getTime() <= now && this.random) {
        m.status = 'live';
        if (m.sport === 'soccer') m.clock = { phase: '1H', minute: 1, running: true };
        else if (m.sport === 'basketball') m.clock = { phase: 'Q1', remaining_sec: 600, running: true };
        else if (m.sport === 'ice_hockey') m.clock = { phase: 'P1', remaining_sec: 1200, running: true };
        else if (m.sport === 'american_football') m.clock = { phase: 'Q1', remaining_sec: 900, running: true };
        else m.clock = { phase: 'S1' };
        this.ldEvent(m, { type: 'period_start', data: { label_he: 'פתיחת המשחק' } });
        this.sendOdds(m);
        continue;
      }
      if (m.status !== 'live' || !m.clock.running) continue;
      if (m.sport === 'soccer') {
        m._acc = (m._acc || 0) + 1000;
        const per = m.minuteMs || 30000;
        if (m._acc >= per) {
          m._acc = 0;
          m.clock.minute++;
          if (m.clock.minute === 46 && m.clock.phase === '1H') { m.clock.phase = 'HT'; m.clock.running = false; m.score.ht = { home: m.score.home, away: m.score.away }; this.ldEvent(m, { type: 'period_end', data: { label_he: 'מחצית ראשונה' } }); setTimeout(() => { m.clock.phase = '2H'; m.clock.running = true; this.ldEvent(m, { type: 'period_start', data: { label_he: 'מחצית שנייה' } }); }, 20000); continue; }
          if (m.clock.minute > 93 && m.scenario !== 'barca' && this.random) { this.endMatch(m); continue; }
          if (m.scenario === 'barca' && m.clock.minute > 89) m.clock.minute = 89; // משחק ההדגמה נשאר פעיל
          this.ldState(m);
        }
      } else if (m.clock.remaining_sec != null) {
        m.clock.remaining_sec = Math.max(0, m.clock.remaining_sec - 1);
        if (m.clock.remaining_sec % 5 === 0) this.ldState(m);
        if (m.clock.remaining_sec === 0) {
          const order = m.sport === 'ice_hockey' ? ['P1', 'P2', 'P3'] : ['Q1', 'Q2', 'Q3', 'Q4'];
          const i = order.indexOf(m.clock.phase);
          if (i < order.length - 1) { m.clock.phase = order[i + 1]; m.clock.remaining_sec = m.sport === 'ice_hockey' ? 1200 : m.sport === 'basketball' ? 600 : 900; this.ldEvent(m, { type: 'period_start', data: { label_he: m.clock.phase } }); }
          else if (this.random) this.endMatch(m);
        }
      }
    }
  }

  drift() {
    const live = [...this.matches.values()].filter((m) => m.status === 'live' && !m.stopped && m.uof_id);
    for (const m of live) if (Math.random() < 0.5) this.sendOdds(m);
    const pre = [...this.matches.values()].filter((m) => m.status === 'scheduled' && m.uof_id);
    for (let i = 0; i < 3 && pre.length; i++) this.sendOdds(pick(pre));
  }

  randomEvents() {
    for (const m of this.matches.values()) {
      if (m.status !== 'live' || m.scenario === 'barca') continue;
      if (m.sport === 'basketball' && m.clock.running) {
        const side = Math.random() < 0.5 ? 'home' : 'away'; const pts = pick([2, 2, 3, 1]);
        m.score[side] += pts; const per = m.score.periods[m.score.periods.length - 1] || [0, 0]; per[side === 'home' ? 0 : 1] += pts;
        this.ldEvent(m, { type: 'score', team: side, data: { points: pts, text_he: `${pts} נק׳ ל${side === 'home' ? m.home_he : m.away_he}` } });
      } else if (m.sport === 'tennis') this.tennisPoint(m, Math.random() < 0.52 ? 'home' : 'away');
      else if ((m.sport === 'soccer' && Math.random() < 0.02) || (m.sport === 'ice_hockey' && Math.random() < 0.04)) this.goal(m, Math.random() < 0.55 ? 'home' : 'away', { order: 'goal_first', reopenMs: 2500 });
    }
  }

  tennisPoint(m, side) {
    const seq = ['0', '15', '30', '40', 'AD'];
    const i = side === 'home' ? 0 : 1, j = 1 - i;
    const p = m.score.points; const a = seq.indexOf(p[i]), b = seq.indexOf(p[j]);
    let game = false;
    if (a === 3 && b < 3) game = true; else if (a === 4) game = true;
    else if (a === 3 && b === 4) { p[j] = '40'; }
    else p[i] = seq[a + 1];
    if (!game) { this.ldEvent(m, { type: 'point', team: side }); return; }
    m.score.points = ['0', '0'];
    m.score.games[i]++;
    m.score.server = m.score.server === 'home' ? 'away' : 'home';
    const g = m.score.games;
    if (g[i] >= 6 && g[i] - g[j] >= 2 || g[i] === 7) {
      m.score.sets.push([...g]); m.score[side]++; m.score.games = [0, 0];
      m.clock.phase = `S${m.score.sets.length + 1}`;
      if (m.score[side] === 2) { this.ldEvent(m, { type: 'set', team: side }); if (this.random) this.endMatch(m); return; }
      this.stopAndReprice(m, () => this.ldEvent(m, { type: 'set', team: side }));
      return;
    }
    this.stopAndReprice(m, () => this.ldEvent(m, { type: 'game', team: side }));
  }

  stopAndReprice(m, fn, reopenMs = 1500) {
    this.betStop(m); fn();
    setTimeout(() => { m.stopped = false; this.sendOdds(m); }, reopenMs);
  }

  betStop(m, markets = null) {
    if (!m.uof_id) return;
    m.stopped = true;
    this.emit('odds', { kind: 'bet_stop', uof_id: m.uof_id, msg_id: `bs${++this.oddsSeq}`, markets });
  }

  // שער: סדר ההודעות ניתן לשליטה כדי לבדוק את שני המקרים.
  // occurred_at = זמן ההתרחשות במגרש (ברירת מחדל: עכשיו). report_delay_ms = דיווח מאוחר מהספק. precision: ms | s | min.
  goal(m, team, { order = 'goal_first', reopenMs = 2500, staleOdds = true, occurred_at = null, report_delay_ms = 0, precision = 'ms', type = 'goal', source = 'demo', uncertainty_ms } = {}) {
    if (m.status !== 'live') return { error: 'המשחק לא בלייב' };
    const occurred = occurred_at || new Date().toISOString();
    const before = { home: m.score.home, away: m.score.away };
    const doGoal = () => {
      m.score[team]++;
      const ev = this.ldEvent(m, { type: m.sport === 'american_football' ? 'touchdown' : type, team, minute: m.clock.minute,
        occurred_at: precision === 'min' ? null : occurred, precision, uncertainty_ms, source, time_field: 'event.occurred_at',
        entered_at: new Date(new Date(occurred).getTime() + 800).toISOString() });
      m.goals.push({ event_id: ev?.event_id, team });
      // שוק ״השער הבא״ של השער הזה מוכרע מיד
      const n = m.score.home + m.score.away;
      if (m.sport === 'soccer' && m.uof_id) setTimeout(() => this.emit('odds', { kind: 'bet_settlement', uof_id: m.uof_id, msg_id: `ng${++this.oddsSeq}`, markets: [{ key: `next_goal:${n}`, results: { 1: team === 'home' ? 'won' : 'lost', none: 'lost', 2: team === 'away' ? 'won' : 'lost' } }] }), 400);
      return ev;
    };
    const run = () => {
      if (order === 'stop_first') {
        this.betStop(m);
        setTimeout(() => { doGoal(); }, 300);
      } else {
        doGoal();
        // יחסים ישנים שנשלחו לפני שהספק עדכן — חייבים להישאר מושהים
        if (staleOdds) setTimeout(() => this.sendOdds(m, { staleScore: before, forceActive: true }), 80);
        setTimeout(() => this.betStop(m), 250);
      }
      if (reopenMs != null) setTimeout(() => { m.stopped = false; this.sendOdds(m); }, reopenMs);
    };
    if (report_delay_ms > 0) setTimeout(run, report_delay_ms); else run();
    return { ok: true, order, minute: m.clock.minute, occurred_at: occurred };
  }

  // אירוע מהותי שאינו שער (פנדל, כרטיס אדום) — עצירה, אירוע, ופתיחה עם יחסים חדשים
  incident(m, type, team, { reopenMs = 2000, occurred_at = null, precision = 'ms' } = {}) {
    const occurred = occurred_at || new Date().toISOString();
    this.betStop(m);
    const ev = this.ldEvent(m, { type, team, minute: m.clock.minute, occurred_at: precision === 'min' ? null : occurred, precision, source: 'demo', time_field: 'event.occurred_at' });
    if (type === 'red_card') { if (team === 'home') m.rh -= 6; else m.ra -= 6; }
    if (reopenMs != null) setTimeout(() => { m.stopped = false; this.sendOdds(m); }, reopenMs);
    return { ok: true, event_id: ev?.event_id };
  }

  // VAR: פתיחת בדיקה ואז החלטה — כל שלב נשמר בנפרד
  varFlow(m, { outcome = 'overturned', decide_after_ms = 1500 } = {}) {
    const g = m.goals[m.goals.length - 1];
    if (!g) return { error: 'אין שער לבדוק' };
    this.betStop(m);
    this.ldEvent(m, { type: 'var_check', team: g.team, minute: m.clock.minute, ref_event_id: g.event_id, occurred_at: new Date().toISOString(), precision: 'ms', source: 'demo' });
    setTimeout(() => {
      if (outcome === 'overturned') {
        m.goals.pop(); m.score[g.team] = Math.max(0, m.score[g.team] - 1);
        if (m.sport === 'soccer' && m.uof_id) this.emit('odds', { kind: 'rollback_bet_settlement', uof_id: m.uof_id, msg_id: `rbng${++this.oddsSeq}`, markets: [`next_goal:${m.score.home + m.score.away + 1}`] });
      }
      this.ldEvent(m, { type: 'var_decision', team: g.team, minute: m.clock.minute, ref_event_id: g.event_id, data: { outcome }, occurred_at: new Date().toISOString(), precision: 'ms', source: 'demo' });
      setTimeout(() => { m.stopped = false; this.sendOdds(m); }, 1000);
    }, decide_after_ms);
    return { ok: true, ref: g.event_id };
  }

  // הספק מתקן את זמן האירוע / ספק שני מוסר זמן סותר
  timeCorrection(m, { occurred_at, precision = 'ms', event_id } = {}) {
    const ref = event_id || m.goals[m.goals.length - 1]?.event_id;
    if (!ref) return { error: 'אין אירוע לתיקון' };
    this.ldEvent(m, { type: 'time_correction', ref_event_id: ref, occurred_at, precision, source: 'demo' });
    return { ok: true, ref };
  }
  timeConflict(m, { occurred_at, source = 'stats_perform', precision = 's', event_id } = {}) {
    const ref = event_id || m.goals[m.goals.length - 1]?.event_id;
    if (!ref) return { error: 'אין אירוע' };
    this.ldEvent(m, { type: 'time_conflict', ref_event_id: ref, occurred_at, precision, source, data: { source } });
    return { ok: true, ref };
  }

  disallowLast(m, reason = 'VAR') {
    const g = m.goals.pop();
    if (!g) return { error: 'אין שער לפסול' };
    this.betStop(m);
    m.score[g.team] = Math.max(0, m.score[g.team] - 1);
    const n = m.score.home + m.score.away + 1;
    this.ldEvent(m, { type: 'goal_cancelled', team: g.team, minute: m.clock.minute, ref_event_id: g.event_id, data: { reason } });
    // הספק מבטל את הכרעת ״השער הבא״ של השער שנפסל
    if (m.sport === 'soccer' && m.uof_id) this.emit('odds', { kind: 'rollback_bet_settlement', uof_id: m.uof_id, msg_id: `rbng${++this.oddsSeq}`, markets: [`next_goal:${n}`] });
    setTimeout(() => { m.stopped = false; this.sendOdds(m); }, 2500);
    return { ok: true };
  }

  endMatch(m) {
    m.status = 'ended'; m.clock.running = false; m.clock.phase = 'FT';
    this.ldEvent(m, { type: 'match_end', status: 'ended' });
    setTimeout(() => this.settle(m), 600);
  }

  settle(m, msgPrefix = 'st') {
    if (!m.uof_id) return;
    const res = settleResults(m);
    this.emit('odds', { kind: 'bet_settlement', uof_id: m.uof_id, msg_id: `${msgPrefix}${++this.oddsSeq}`, markets: Object.entries(res).map(([key, results]) => ({ key, results })) });
  }

  // תיקון הכרעה: הספק מבטל את ההכרעה הקודמת ומכריע מחדש לפי תוצאה מתוקנת
  correctSettlement(m, score) {
    this.emit('odds', { kind: 'rollback_bet_settlement', uof_id: m.uof_id, msg_id: `rb${++this.oddsSeq}`, markets: m.marketKeys });
    m.score = { ...m.score, ...score };
    this.ldEvent(m, { type: 'score_correction', data: {} });
    setTimeout(() => this.settle(m, 'cs'), 300);
  }

  // ---------- שחזור אחרי ניתוק ----------
  recoverLive(ldId, fromSeq) {
    const m = this.matchByLd(ldId);
    if (!m) return [];
    const missing = m.history.filter((x) => x.seq > fromSeq).map((x) => structuredClone(x));
    // אימות מצב מול הספק: הודעת מצב מלאה בסוף
    m.seq++;
    const verify = { kind: 'match_state', ld_id: m.ld_id, seq: m.seq, status: m.status, score: structuredClone(m.score), clock: { ...m.clock }, provider_ts: Date.now(), verify: true };
    m.history.push(verify);
    return [...missing, verify];
  }
  liveMatchIds() { return [...this.matches.values()].filter((m) => m.ld_id && ['live', 'ended'].includes(m.status)).map((m) => m.ld_id); }

  recoverOdds(requestId) {
    if (!this.connected.odds) return false;
    for (const m of this.matches.values()) {
      if (!m.uof_id || ['ended', 'cancelled'].includes(m.status)) continue;
      if (m.stopped) this.emit('odds', { kind: 'bet_stop', uof_id: m.uof_id, msg_id: `bs${++this.oddsSeq}` });
      else this.sendOdds(m);
    }
    setTimeout(() => this.emit('odds', { kind: 'snapshot_complete', request_id: requestId }), 50);
    return true;
  }

  // ---------- פקודות מהפאנל ----------
  command(cmd, args = {}) {
    const m = args.match_ld ? this.matchByLd(args.match_ld) : this.barca;
    switch (cmd) {
      case 'goal': return this.goal(m, args.team || 'home', { order: args.order || 'goal_first', reopenMs: args.reopen_ms === null ? null : Number(args.reopen_ms ?? 2500), staleOdds: args.stale_odds !== false,
        occurred_at: args.occurred_at || null, report_delay_ms: Number(args.report_delay_ms || 0), precision: args.precision || 'ms', type: args.type || 'goal', uncertainty_ms: args.uncertainty_ms });
      case 'penalty': return this.incident(m, 'penalty_awarded', args.team || 'home', { reopenMs: args.reopen_ms ?? 2000 });
      case 'red_card': return this.incident(m, 'red_card', args.team || 'away', { reopenMs: args.reopen_ms ?? 2000 });
      case 'var': return this.varFlow(m, { outcome: args.outcome || 'overturned', decide_after_ms: Number(args.decide_after_ms ?? 1500) });
      case 'time_correction': return this.timeCorrection(m, args);
      case 'time_conflict': return this.timeConflict(m, args);
      case 'disallow': return this.disallowLast(m, args.reason || 'VAR');
      case 'bet_stop': this.betStop(m); if (args.reopen_ms) setTimeout(() => this.command('reopen', args), Number(args.reopen_ms)); return { ok: true };
      case 'reopen': m.stopped = false; this.sendOdds(m); return { ok: true };
      case 'reprice': m.rh += Number(args.delta ?? 4); this.sendOdds(m); return { ok: true };
      case 'duplicate': { const last = this.lastLd.get(m.ld_id); if (!last) return { error: 'אין הודעה' }; if (this.connected.live_data) setImmediate(() => this.deliver('live_data', structuredClone(last))); return { ok: true, seq: last.seq }; }
      case 'disconnect': for (const f of args.feed === 'both' || !args.feed ? ['live_data', 'odds'] : [args.feed]) this.connected[f] = false; return { ok: true };
      case 'reconnect': for (const f of args.feed === 'both' || !args.feed ? ['live_data', 'odds'] : [args.feed]) this.connected[f] = true; this.alive(); return { ok: true };
      case 'end': this.endMatch(m); return { ok: true };
      case 'correct_settlement': this.correctSettlement(m, args.score || { home: m.score.home, away: m.score.away + 1 }); return { ok: true };
      case 'reset_barca': {
        if (this.barca && this.barca.status === 'live') { this.barca.status = 'cancelled'; this.ldEvent(this.barca, { type: 'match_end', status: 'cancelled' }); this.emit('odds', { kind: 'bet_cancel', uof_id: this.barca.uof_id, msg_id: `bc${++this.oddsSeq}`, markets: null, reason: 'משחק הדגמה אופס' }); }
        this.barca = this.spawnBarca(); this.sendFixture(this.barca); this.sendOdds(this.barca);
        return { ok: true, ld_id: this.barca.ld_id, uof_id: this.barca.uof_id };
      }
      case 'status': return { connected: this.connected, barca: { ld_id: this.barca.ld_id, uof_id: this.barca.uof_id, score: this.barca.score, clock: this.barca.clock, stopped: this.barca.stopped } };
      default: return { error: 'פקודה לא מוכרת' };
    }
  }
}

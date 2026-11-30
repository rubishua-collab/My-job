// צינור הקליטה: מקבל הודעות משני החיבורים, מסדר לפי משחק, מזהה ניתוק/עיכוב ומשלים חוסרים
import { pool } from '../db/pool.js';
import { config } from '../lib/config.js';
import * as feed from '../domain/feed.js';
import { upsertFixture } from '../domain/mapping.js';

export class Pipeline {
  constructor(provider, { log = console.log } = {}) {
    this.provider = provider;
    this.log = log;
    this.lastSeen = { live_data: 0, odds: 0 };
    this.state = { live_data: 'down', odds: 'down' };
    this.recovering = { live_data: false, odds: false };
    this.queues = new Map();
    this.touchAt = { live_data: 0, odds: 0 };
    this.snapshotWait = null;
    this.stats = { messages: 0, duplicates: 0, gaps: 0, recovered: 0 };
  }

  async init() {
    for (const r of (await pool.query('SELECT feed, state FROM feed_status')).rows) this.state[r.feed] = r.state;
    // בהפעלה: החיבורים נחשבים מנותקים עד שהתקבלה הודעה והושלם שחזור
    // אחרי הפעלה (או השתלטות של מופע גיבוי): כל חיבור עובר השלמה ואימות לפני שהשווקים חוזרים לפעול
    for (const f of ['live_data', 'odds']) {
      if (this.state[f] !== 'down') await feed.setFeedState(f, 'recovering', 'הפעלת שירות הקליטה — ממתין להשלמה ואימות');
      this.state[f] = 'down';
    }
    this.watchdog = setInterval(() => this.checkStale().catch((e) => this.log('watchdog', e.message)), 250);
  }

  stop() { clearInterval(this.watchdog); }
  providerName(f) { const p = f === 'odds' ? config.providers.odds : config.providers.liveData; return p === 'demo' ? 'demo' : f === 'odds' ? 'sportradar_uof' : 'sportradar_ld'; }

  // סדר עיבוד: לפי משחק (הודעות של אותו משחק — בסדר הגעה; משחקים שונים — במקביל)
  enqueue(key, fn) {
    const prev = this.queues.get(key) || Promise.resolve();
    const next = prev.then(fn).catch((e) => this.log('[pipeline]', key, e.message));
    this.queues.set(key, next);
    next.finally(() => { if (this.queues.get(key) === next) this.queues.delete(key); });
    return next;
  }

  onMessage(feedName, msg) {
    const tRecv = Date.now();
    this.lastSeen[feedName] = tRecv;
    this.stats.messages++;
    if (tRecv - this.touchAt[feedName] > 500) { this.touchAt[feedName] = tRecv; feed.touchFeed(feedName, { alive: msg.kind === 'alive' }).catch(() => {}); }
    if ((this.state[feedName] === 'delayed' || this.state[feedName] === 'down') && !this.recovering[feedName]) this.recover(feedName);
    if (msg.kind === 'alive') return;
    // מפתח התור: מזהה המשחק המספרי — הודעות של אותו משחק משני החיבורים מעובדות לפי סדר ההגעה
    const key = String(msg.ld_id || msg.uof_id || msg.ext_id || feedName).replace(/^.*:/, '');
    return this.enqueue(`m:${key}`, () => this.handle(feedName, msg, { t_recv: tRecv }));
  }

  async sampleLatency(msg, tRecv, topic) {
    if (!msg.provider_ts) return;
    const ms = tRecv - new Date(msg.provider_ts).getTime();
    await pool.query(`INSERT INTO latency_samples(kind, ms, topic) VALUES ('provider_to_server',$1,$2)`, [Math.max(0, ms), topic]).catch(() => {});
  }

  async handle(feedName, msg, meta) {
    if (feedName === 'live_data') {
      if (msg.kind === 'fixture') return upsertFixture('live_data', msg);
      if (msg.kind === 'event' || msg.kind === 'match_state') {
        const r = await feed.applyLiveData(msg, meta);
        if (r.duplicate) this.stats.duplicates++;
        if (msg.kind === 'event') this.sampleLatency(msg, meta.t_recv, `ld:${msg.type}`);
        if (r.gap) { this.stats.gaps++; await pool.query(`INSERT INTO provider_samples(provider, league_id, match_id, kind) SELECT $1, league_id, id, 'gap' FROM matches WHERE id=$2`, [this.providerName('live_data'), r.match_id]).catch(() => {}); await this.recoverMatch(r.ld_id, r.from_seq, r.match_id); }
        // ביטול שער / תיקון זמן / סתירה — פותחים מחדש את הבדיקות שהושפעו (הגרסה המקורית נשמרת)
        if (r.touchedEvents?.length) { const { reopenForEvents } = await import('../domain/reviews.js'); await reopenForEvents(r.touchedEvents); }
        return r;
      }
      return null;
    }
    switch (msg.kind) {
      case 'fixture': return upsertFixture('odds', msg);
      case 'odds_change': return feed.applyOddsChange(msg, meta);
      case 'bet_stop': this.sampleLatency(msg, meta.t_recv, 'uof:bet_stop'); return feed.applyBetStop(msg, meta);
      case 'bet_settlement': return feed.applySettlement(msg);
      case 'rollback_bet_settlement': return feed.applyRollbackSettlement(msg);
      case 'bet_cancel': return feed.applyBetCancel(msg);
      case 'rollback_bet_cancel': return feed.applyRollbackCancel(msg);
      case 'snapshot_complete': if (this.snapshotWait && this.snapshotWait.id === msg.request_id) this.snapshotWait.resolve(); return null;
      default: return null;
    }
  }

  async checkStale() {
    const now = Date.now();
    for (const f of ['live_data', 'odds']) {
      const age = now - (this.lastSeen[f] || 0);
      if (this.recovering[f]) continue;
      if (this.state[f] === 'up' && age > config.feedStaleMs) {
        this.state[f] = 'delayed';
        this.log(`[watchdog] ${f} מתעכב (${age}ms)`);
        await feed.setFeedState(f, 'delayed', `לא התקבלו הודעות ${Math.round(age / 1000)} שניות`);
      } else if (this.state[f] === 'delayed' && age > config.feedDownMs) {
        this.state[f] = 'down';
        await feed.setFeedState(f, 'down', 'החיבור נותק');
      }
    }
  }

  // בחזרת החיבור: משלימים אירועים חסרים, מסננים כפילויות, מאמתים מול הספק — ורק אז מחדשים פעילות
  async recover(f) {
    this.recovering[f] = true;
    try {
      this.state[f] = 'recovering';
      await feed.setFeedState(f, 'recovering', 'משלים אירועים חסרים ומאמת מול הספק');
      let recovered = 0, dups = 0;
      if (f === 'live_data') {
        const rows = (await pool.query(`SELECT id, ld_id, ld_seq FROM matches WHERE ld_id IS NOT NULL AND (status='live' OR (status IN ('ended','scheduled') AND start_at > now() - interval '6 hours' AND start_at < now() + interval '5 minutes'))`)).rows;
        for (const r of rows) {
          const msgs = await this.provider.recoverLive(r.ld_id, r.ld_seq);
          for (const m of msgs) {
            const res = await this.enqueue(`m:${String(m.ld_id).replace(/^.*:/, '')}`, () => feed.applyLiveData(m, { t_recv: Date.now(), recovery: true }));
            if (res?.duplicate) dups++; else if (res?.applied) recovered++;
          }
        }
      } else {
        const id = `rq${Date.now()}`;
        const done = new Promise((resolve, reject) => { this.snapshotWait = { id, resolve }; setTimeout(() => reject(new Error('תם הזמן לשחזור היחסים')), 15000); });
        await this.provider.recoverOdds(id, this.lastSeen.odds);
        await done;
        // ממתינים שכל הודעות השחזור שבתור יעובדו
        await Promise.all([...this.queues.values()]);
      }
      this.stats.recovered += recovered; this.stats.duplicates += dups;
      // זמן התאוששות: מתחילת התקלה עד סיום השחזור
      await pool.query(`INSERT INTO provider_samples(provider, kind, ms) SELECT $1, 'recovery', extract(epoch from now() - started_at)*1000 FROM feed_incidents WHERE feed=$2 AND ended_at IS NULL ORDER BY id LIMIT 1`, [this.providerName(f), f]).catch(() => {});
      await pool.query(`UPDATE feed_incidents SET recovered_msgs=recovered_msgs+$2, duplicates=duplicates+$3 WHERE feed=$1 AND ended_at IS NULL`, [f, recovered, dups]);
      this.state[f] = 'up';
      await feed.setFeedState(f, 'up', recovered || dups ? `הושלמו ${recovered} הודעות, סוננו ${dups} כפילויות` : null);
      const rel = await feed.releaseFeedHolds();
      this.log(`[recovery] ${f} הושלם: ${recovered} הודעות, ${dups} כפילויות; שווקים שוחררו: ${rel.released}`);
    } catch (e) {
      this.log(`[recovery] ${f} נכשל: ${e.message}`);
      this.state[f] = 'down';
      await feed.setFeedState(f, 'down', `השחזור נכשל: ${e.message}`).catch(() => {});
    } finally {
      this.recovering[f] = false;
    }
  }

  async recoverMatch(ldId, fromSeq, matchId) {
    const msgs = await this.provider.recoverLive(ldId, fromSeq);
    for (const m of msgs) await feed.applyLiveData(m, { t_recv: Date.now(), recovery: true });
    await feed.releaseMatchRecovery(matchId);
  }
}

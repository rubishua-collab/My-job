// חיבור קבוע ל-TifoSports: טעינה ראשונה ב-REST, ערוץ WebSocket אחד (פרוטוקול Pusher), בדיקת רצף, אות חיים ושחזור.
// שירות הקליטה מקבל את הפיד במרוכז, כותב למסד ומפיץ לגולשים דרך ה-API — הדפדפן לא מתחבר לספק ולא רואה את המפתח.
import WebSocket from 'ws';
import { pool } from '../../db/pool.js';
import { config } from '../../lib/config.js';
import { tifoAgent, tifoAll, tifoRequest, wsAuth, account, feedStatus, TifoError } from '../../lib/tifo-client.js';
import * as T from '../../domain/tifo.js';
import { setFeedState, releaseFeedHolds, touchFeed } from '../../domain/feed.js';

const ALIVE_TIMEOUT_MS = Number(process.env.TIFO_ALIVE_TIMEOUT_MS || 30000); // אין אות חיים 30 שניות — הפיד נחשב מנותק
const chunk = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

export class TifoFeed {
  constructor({ log = console.log } = {}) {
    this.log = log;
    this.ws = null; this.subscribed = false; this.socketId = null;
    this.lastSeq = null; this.lastAt = null; this.lastSettlementId = null;
    this.lastAlive = 0; this.providerStatus = null; // up | stale | down (כפי שהספק מדווח)
    this.recovering = false; this.held = [];
    this.queues = new Map();
    this.backoff = 1000; this.stopped = false;
    this.trialKey = null; // null = לא ידוע; true = since חסום (403) → טעינה מלאה אחרי ניתוק
    this.offered = new Set();
    this.pendingFetch = new Set();
    this.scoreTimers = new Map();
    this.stats = { messages: 0, applied: 0, duplicates: 0, gaps: 0, recoveries: 0, reconnects: 0, last_message_at: null };
    this.state = { live_data: 'down', odds: 'down' };
    this.lastSeen = { live_data: 0, odds: 0 };
  }

  // ---------- הפעלה ----------
  async start() {
    const cur = await T.getCursor();
    this.lastSettlementId = cur.lastSettlementId ?? null;
    this.lastAt = cur.lastAt ?? null;
    // הקריאה הראשונה לספק מתחילה את 14 ימי הניסיון — לכן לא פונים לספק עד שהאדמין הראשי לחץ ״התחל חיבור״ בפאנל
    for (let first = true; !this.stopped; first = false) {
      const act = (await pool.query(`SELECT value FROM settings WHERE key='tifo_activation'`)).rows[0]?.value;
      if (act?.activated_at) break;
      if (first) { this.log('[tifo] ממתין להפעלה בפאנל הניהול (״התחל חיבור״) — עד אז אין פנייה לספק'); await T.saveProviderStatus({ connection: 'awaiting_activation' }); for (const f of ['live_data', 'odds']) await setFeedState(f, 'down', 'ממתין להפעלת החיבור לספק בפאנל הניהול'); }
      await sleep(5000);
    }
    await T.saveProviderStatus({ connection: 'starting', last_error: null });
    for (const f of ['live_data', 'odds']) await setFeedState(f, 'down', 'מתחבר לספק הנתונים TifoSports');
    await this.bootstrap();
    this.connect();
    this.watchdog = setInterval(() => this.checkAlive().catch((e) => this.log('[tifo] watchdog', e.message)), 1000);
    this.cursorTimer = setInterval(() => this.persist().catch(() => {}), 5000);
    this.accountTimer = setInterval(() => this.refreshAccount().catch(() => {}), 10 * 60 * 1000);
    this.cleanTimer = setInterval(() => this.cleanup().catch((e) => this.log('[tifo] ניקוי', e.message)), 60 * 60 * 1000);
    setTimeout(() => this.cleanup().catch(() => {}), 60000);
  }

  // הפיד גדול: היסטוריית יחסים ומצב שווקים נשמרת 14 יום, חוץ ממשחקים שיש עליהם טפסים (נדרשת לבדיקת זמנים).
  async cleanup() {
    const keep = `NOT EXISTS (SELECT 1 FROM ticket_selections ts WHERE ts.match_id = mk.match_id)`;
    const a = await pool.query(`DELETE FROM odds_log ol USING markets mk WHERE mk.id=ol.market_id AND ol.at < now() - interval '14 days' AND ${keep}`);
    const b = await pool.query(`DELETE FROM market_log ml USING markets mk WHERE mk.id=ml.market_id AND ml.at < now() - interval '14 days' AND ${keep}`);
    await pool.query(`DELETE FROM bus_payloads WHERE id < (SELECT coalesce(max(id),0) - 50000 FROM bus_payloads)`).catch(() => {});
    await pool.query(`DELETE FROM provider_samples WHERE at < now() - interval '30 days'`).catch(() => {});
    await pool.query(`DELETE FROM feed_raw WHERE received_at < now() - interval '2 days'`).catch(() => {});
    if (a.rowCount || b.rowCount) this.log(`[tifo] ניקוי היסטוריה ישנה: ${a.rowCount} יחסים, ${b.rowCount} מצבי שוק`);
  }

  stop() { this.stopped = true; clearInterval(this.watchdog); clearInterval(this.cursorTimer); clearInterval(this.accountTimer); clearInterval(this.cleanTimer); try { this.ws?.close(); } catch { /* */ } }

  // קטלוג, מצב הפיד ומצב החשבון. ממשיך לנסות עד שהמפתח וכתובת ה-IP מאושרים.
  async bootstrap() {
    for (let attempt = 0; !this.stopped; attempt++) {
      try {
        const st = await feedStatus();
        await T.saveProviderStatus({ feed_status: st.data?.status, server_time: st.data?.server_time, plan: st.data?.plan });
        await this.refreshAccount();
        const sports = await tifoRequest('/sports');
        await T.syncSports(sports.data);
        T.setCountries((await tifoRequest('/countries')).data);
        this.offered = new Set(await T.offeredSportIds());
        this.log(`[tifo] מחובר ל-REST · ענפים: ${[...this.offered].join(',') || '—'}`);
        return;
      } catch (e) {
        await this.fail(e, 'bootstrap');
        await sleep(Math.min(60000, 5000 * (attempt + 1)));
      }
    }
  }

  async refreshAccount() {
    const a = (await account()).data || {};
    this.trialKey = a.state === 'trial' ? true : this.trialKey;
    await T.saveProviderStatus({ account_state: a.state, trial_ends_at: a.trial_ends_at, ends_at: a.ends_at, grace_until: a.grace_until, allowed_ips: a.allowed_ips, sockets: a.sockets, requests: a.requests, renew_url: a.renew_url });
  }

  async fail(e, where) {
    const code = e instanceof TifoError ? e.code : 'error';
    // הודעת השגיאה של הספק כוללת את הכתובת שממנה יצאה הבקשה (ב-ip_not_allowed) — זה מידע שימושי, לא סוד. המפתח לא מופיע בה.
    this.log(`[tifo] ${where}: ${code} — ${e.message}`);
    await T.saveProviderStatus({ last_error: { where, code, message: e.message, at: new Date().toISOString() } }).catch(() => {});
  }

  // ---------- WebSocket (Pusher) ----------
  connect() {
    if (this.stopped) return;
    this.subscribed = false;
    const url = config.tifo.wsUrl;
    const ws = new WebSocket(url, { agent: url.startsWith('wss:') ? tifoAgent() : undefined, handshakeTimeout: 10000 });
    this.ws = ws;
    ws.on('message', (buf) => this.onFrame(ws, buf).catch((e) => this.log('[tifo] frame', e.message)));
    ws.on('close', (code) => this.onClose(ws, code));
    ws.on('error', (e) => this.log('[tifo] socket error:', e.message));
  }

  async onFrame(ws, buf) {
    let f; try { f = JSON.parse(String(buf)); } catch { return; }
    const ev = f.event;
    const data = typeof f.data === 'string' ? safeJson(f.data) : f.data;
    if (ev === 'pusher:connection_established') {
      this.socketId = data?.socket_id;
      try {
        const auth = await wsAuth(this.socketId);
        ws.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel: config.tifo.channel, auth: auth.auth, channel_data: auth.channel_data } }));
      } catch (e) { await this.fail(e, 'socket login'); ws.close(); }
      return;
    }
    if (ev === 'pusher:ping') { ws.send(JSON.stringify({ event: 'pusher:pong', data: {} })); return; }
    if (ev === 'pusher_internal:subscription_succeeded') {
      this.subscribed = true; this.backoff = 1000; this.lastAlive = Date.now();
      await T.saveProviderStatus({ connection: 'subscribed', connected_at: new Date().toISOString(), last_error: null });
      this.log('[tifo] מחובר לערוץ — טעינה וסנכרון');
      this.recover('התחברות לערוץ');
      return;
    }
    if (ev === 'pusher:error' || ev === 'pusher:subscription_error') { await this.fail(new TifoError(0, 'socket_error', JSON.stringify(data).slice(0, 300)), 'socket'); ws.close(); return; }
    if (ev?.startsWith('pusher')) return;
    this.onFeed(ev, data || {});
  }

  onClose(ws, code) {
    if (ws !== this.ws) return;
    this.subscribed = false;
    this.stats.reconnects++;
    this.log(`[tifo] הערוץ נסגר (${code}) — חיבור מחדש בעוד ${this.backoff / 1000} שנ׳`);
    this.markDown('החיבור לספק נותק').catch(() => {});
    T.saveProviderStatus({ connection: 'disconnected' }).catch(() => {});
    if (!this.stopped) setTimeout(() => this.connect(), this.backoff);
    this.backoff = Math.min(30000, this.backoff * 2);
  }

  // ---------- הודעות הפיד ----------
  onFeed(name, d) {
    const tRecv = Date.now();
    this.stats.messages++; this.stats.last_message_at = new Date(tRecv).toISOString();
    this.lastSeen.odds = this.lastSeen.live_data = tRecv;
    if (name !== 'feed.alive' && tRecv - (this.touchAt || 0) > 1000) { this.touchAt = tRecv; touchFeed('odds').catch(() => {}); touchFeed('live_data').catch(() => {}); }
    const seq = Number(d.seq);
    if (name === 'feed.alive') this.lastAlive = tRecv;
    if (this.recovering) { this.held.push({ name, d, tRecv }); if (name === 'feed.alive') this.onAlive(d).catch(() => {}); return; }
    if (this.lastSeq !== null && Number.isFinite(seq)) {
      if (seq <= this.lastSeq) {
        if (this.lastSeq - seq > 1000) { this.log('[tifo] המונה של הספק התחיל מחדש — שחזור'); this.held.push({ name, d, tRecv }); this.recover('המונה התחיל מחדש'); return; }
        this.stats.duplicates++; return; // כבר הוחל
      }
      if (seq !== this.lastSeq + 1) {
        this.stats.gaps++;
        this.log(`[tifo] פער ברצף: ${this.lastSeq} → ${seq} — שחזור`);
        this.held.push({ name, d, tRecv });
        this.recover(`פער ברצף ${this.lastSeq}→${seq}`);
        return;
      }
    }
    if (Number.isFinite(seq)) this.lastSeq = seq;
    if (d.at) this.lastAt = d.at;
    this.dispatch(name, d, tRecv);
  }

  dispatch(name, d, tRecv) {
    if (name === 'feed.alive') return this.onAlive(d).catch((e) => this.log('[tifo] alive', e.message));
    if (name === 'settlements') return this.enqueue('settlements', () => this.applySettlements(d.settlements || [], 'socket'));
    const evId = d.event_id ?? d.event?.id;
    const sportId = Number(d.sport_id ?? d.event?.sport?.id);
    if (Number.isFinite(sportId) && this.offered.size && !this.offered.has(sportId)) return; // ענף שהאתר לא מציע
    return this.enqueue(`e:${evId}`, () => this.apply(name, d, tRecv));
  }

  // הודעות של אותו אירוע — לפי סדר ההגעה; אירועים שונים — במקביל
  enqueue(key, fn) {
    const prev = this.queues.get(key) || Promise.resolve();
    const next = prev.then(fn).catch((e) => this.log('[tifo]', key, e.message));
    this.queues.set(key, next);
    next.finally(() => { if (this.queues.get(key) === next) this.queues.delete(key); });
    return next;
  }

  async apply(name, d, tRecv) {
    let r = null;
    switch (name) {
      case 'event.created': r = await T.upsertEvent(d.event, { tRecv, via: 'socket' }); break;
      case 'event.updated':
        r = await T.applyEventUpdated(d, tRecv);
        if (r.unknown && ['upcoming', 'live'].includes(d.state)) this.fetchEvent(d.event_id);
        if (r.touchedEvents?.length) { const { reopenForEvents } = await import('../../domain/reviews.js'); await reopenForEvents(r.touchedEvents); }
        if (r.scoreChanged && r.live) this.scheduleScoreRefresh(d.event_id);
        break;
      case 'market.created': r = await T.applyMarketCreated(d, tRecv); if (r.unknown) this.fetchEvent(d.event_id); break;
      case 'market.updated': r = await T.applyMarketUpdated(d, tRecv); break;
      case 'stats.updated': r = await T.applyStats(d, tRecv); break;
      default: return null;
    }
    if (r && !r.unknown && !r.skipped) this.stats.applied++;
    return r;
  }

  async applySettlements(rows, via) {
    for (const row of rows) {
      const r = await T.applySettlementRow(row, via);
      if (r.duplicate) this.stats.duplicates++;
      this.lastSettlementId = row.id;
    }
  }

  // אירוע שהגיע עדכון עליו ואין לנו אותו (למשל מחוץ לחלון הטעינה) — נטען פעם אחת מ-REST
  fetchEvent(id) {
    if (!id || this.pendingFetch.has(id)) return;
    this.pendingFetch.add(id);
    this.enqueue(`e:${id}`, async () => {
      try { const r = await tifoRequest(`/events/${id}`); await T.upsertEvent(r.data, { via: 'rest', refresh: true }); }
      catch (e) { if (!(e instanceof TifoError && e.status === 404)) await this.fail(e, `event ${id}`); }
      finally { setTimeout(() => this.pendingFetch.delete(id), 60000); }
    });
  }

  // אחרי שינוי תוצאה: אם תוך כמה שניות לא הגיע עדכון שווקים תקין — טוענים את המשחק מ-REST (מצב אמת) ורק אז נפתח
  scheduleScoreRefresh(eventId) {
    clearTimeout(this.scoreTimers.get(eventId));
    this.scoreTimers.set(eventId, setTimeout(() => {
      this.scoreTimers.delete(eventId);
      this.enqueue(`e:${eventId}`, async () => {
        const held = (await pool.query(`SELECT count(*)::int n FROM markets mk JOIN matches m ON m.id=mk.match_id WHERE m.tf_event_id=$1 AND mk.hold_score`, [eventId])).rows[0].n;
        if (!held) return;
        try { const r = await tifoRequest(`/events/${eventId}`); await T.upsertEvent(r.data, { via: 'rest', refresh: true }); }
        catch (e) { await this.fail(e, `refresh ${eventId}`); }
      });
    }, config.tifo.scoreRefreshMs));
  }

  // ---------- אות חיים ומצב הפיד ----------
  async onAlive(d) {
    const st = ['up', 'stale', 'down'].includes(d.status) ? d.status : 'down';
    await touchFeed('live_data', { alive: true }); await touchFeed('odds', { alive: true });
    const prev = this.providerStatus;
    this.providerStatus = st;
    if (prev !== st) await T.saveProviderStatus({ feed_status: st, feed_status_at: new Date().toISOString() });
    if (this.recovering || prev === st) return;
    if (st === 'stale') {
      // נתוני הלייב באיחור: משהים את שווקי הלייב בלבד; לפני המשחק ממשיכים
      this.state.live_data = 'delayed';
      await setFeedState('live_data', 'delayed', 'הספק מדווח: נתוני הלייב מתעכבים');
    } else if (st === 'down') {
      await this.markDown('הספק מדווח: הפיד למטה');
    } else if (st === 'up') {
      if (this.state.odds !== 'up') return this.recover('הספק חזר לפעול');
      this.state.live_data = 'up';
      await setFeedState('live_data', 'up', null);
      await releaseFeedHolds();
    }
  }

  async markDown(note) {
    this.state.live_data = 'down'; this.state.odds = 'down';
    await setFeedState('odds', 'down', note);
    await setFeedState('live_data', 'down', note);
  }

  async checkAlive() {
    if (!this.subscribed || this.recovering) return;
    if (Date.now() - this.lastAlive > ALIVE_TIMEOUT_MS) {
      this.log('[tifo] אין אות חיים 30 שניות — משהים הכול ומתחברים מחדש');
      await this.markDown('אין אות חיים מהספק 30 שניות');
      try { this.ws?.terminate(); } catch { /* */ }
    }
  }

  async persist() {
    await T.saveCursor({ lastSeq: this.lastSeq, lastAt: this.lastAt, lastSettlementId: this.lastSettlementId });
    await T.saveProviderStatus({ stats: this.stats, last_seq: this.lastSeq, last_message_at: this.stats.last_message_at, recovering: this.recovering, socket: this.subscribed ? 'open' : 'closed', trial_key: this.trialKey });
  }

  // ---------- שחזור: עוצרים הודעות, טוענים מצב מ-REST, משלימים הכרעות, ממשיכים מה-meta.seq ----------
  async recover(reason) {
    if (this.recovering) return;
    this.recovering = true; this.stats.recoveries++;
    const t0 = Date.now();
    try {
      this.log(`[tifo] שחזור: ${reason}`);
      // השחזור יכול לקחת יותר מכמה שניות (בתקופת ניסיון — טעינה מלאה): כל השווקים מושהים עד סיומו
      await this.markDown(`משלים נתונים מהספק (${reason})`);
      await setFeedState('odds', 'recovering', 'משלים אירועים ויחסים מהספק');
      await setFeedState('live_data', 'recovering', 'משלים אירועים ויחסים מהספק');
      if (!this.offered.size) this.offered = new Set(await T.offeredSportIds());
      let coverSeq = null;
      const seen = new Set();
      const take = async (rows, meta) => {
        if (meta?.seq != null) coverSeq = coverSeq == null ? Number(meta.seq) : Math.min(coverSeq, Number(meta.seq));
        for (const ev of rows) { seen.add(Number(ev.id)); await this.enqueue(`e:${ev.id}`, () => T.upsertEvent(ev, { via: 'rest', refresh: true })); }
      };
      let usedSince = false;
      // מפתח בתשלום: רק מה שהשתנה (עד 24 שעות). בתקופת ניסיון since חסום (403) — טוענים מחדש את הכול.
      if (this.trialKey !== true && this.lastAt && Date.now() - new Date(this.lastAt).getTime() < 23 * 3600e3) {
        try {
          for (const sport of this.offered) { const { rows, meta } = await tifoAll('/events', { sport, markets: true, per_page: 20, since: this.lastAt }); await take(rows, meta); }
          usedSince = true;
        } catch (e) {
          if (e instanceof TifoError && e.status === 403 && e.code === 'forbidden') { this.trialKey = true; this.log('[tifo] מפתח ניסיון — since חסום, טעינה מלאה'); }
          else throw e;
        }
      }
      if (!usedSince) {
        const from = new Date(Date.now() - 3 * 3600e3).toISOString();
        const to = new Date(Date.now() + config.tifo.upcomingDays * 86400e3).toISOString();
        for (const sport of this.offered) {
          { const { rows, meta } = await tifoAll('/events', { sport, state: 'live', markets: true, per_page: 20 }); await take(rows, meta); }
          { const { rows, meta } = await tifoAll('/events', { sport, state: 'upcoming', markets: true, per_page: 20, from, to }); await take(rows, meta); }
        }
        // משחקים שאצלנו פתוחים ולא חזרו בטעינה (נסגרו / הוסרו בינתיים) — מעדכנים לפי המזהה
        const mine = (await pool.query(`SELECT tf_event_id FROM matches WHERE tf_event_id IS NOT NULL AND status IN ('scheduled','live','postponed','interrupted')`)).rows.map((r) => Number(r.tf_event_id)).filter((id) => !seen.has(id));
        for (const ids of chunk(mine, 50)) { const { rows, meta } = await tifoAll('/events', { ids: ids.join(','), markets: true, per_page: 20 }); await take(rows, meta); }
      }
      // הכרעות: ממשיכים מהמזהה האחרון שהוחל; בהפעלה ראשונה — לפי האירועים שיש עליהם טפסים פתוחים
      if (this.lastSettlementId != null) {
        const { rows } = await tifoAll('/settlements', { since: this.lastSettlementId, per_page: 500 });
        await this.enqueue('settlements', () => this.applySettlements(rows, 'rest'));
      } else {
        const evs = (await pool.query(`SELECT DISTINCT m.tf_event_id FROM ticket_selections ts JOIN tickets t ON t.id=ts.ticket_id JOIN matches m ON m.id=ts.match_id WHERE t.status='open' AND m.tf_event_id IS NOT NULL`)).rows.map((r) => r.tf_event_id);
        for (const ids of chunk(evs, 50)) { const { rows } = await tifoAll('/settlements', { event_ids: ids.join(','), per_page: 500 }); await this.enqueue('settlements', () => this.applySettlements(rows, 'rest')); }
      }
      await Promise.all([...this.queues.values()]);
      // ההודעות שהוחזקו: מוחלות רק אלה שאחרי מה שהטעינה כבר כללה
      const held = this.held.splice(0).sort((a, b) => Number(a.d.seq) - Number(b.d.seq));
      this.lastSeq = coverSeq ?? this.lastSeq;
      this.recovering = false;
      for (const h of held) {
        const s = Number(h.d.seq);
        if (this.lastSeq != null && Number.isFinite(s) && s <= this.lastSeq) continue;
        if (Number.isFinite(s)) this.lastSeq = s;
        if (h.d.at) this.lastAt = h.d.at;
        this.dispatch(h.name, h.d, h.tRecv);
      }
      await Promise.all([...this.queues.values()]);
      // פותחים רק אם הספק עצמו במצב תקין
      if (this.providerStatus === 'down') { await this.markDown('הספק מדווח: הפיד למטה'); }
      else {
        this.state.odds = 'up'; await setFeedState('odds', 'up', `הושלם: ${seen.size} אירועים נטענו (${((Date.now() - t0) / 1000).toFixed(1)} שנ׳)`);
        if (this.providerStatus === 'stale') { this.state.live_data = 'delayed'; await setFeedState('live_data', 'delayed', 'הספק מדווח: נתוני הלייב מתעכבים'); }
        else { this.state.live_data = 'up'; await setFeedState('live_data', 'up', null); }
        const rel = await releaseFeedHolds();
        this.log(`[tifo] שחזור הושלם: ${seen.size} אירועים, ${((Date.now() - t0) / 1000).toFixed(1)} שנ׳, שווקים שוחררו: ${rel.released}`);
      }
      await pool.query(`INSERT INTO provider_samples(provider, kind, ms) VALUES ('tifosports','recovery',$1)`, [Date.now() - t0]).catch(() => {});
      await this.persist();
    } catch (e) {
      this.recovering = false;
      await this.fail(e, 'recovery');
      await this.markDown(`השחזור נכשל: ${e.message}`).catch(() => {});
      if (!this.stopped) setTimeout(() => { if (this.subscribed) this.recover('ניסיון חוזר אחרי כשל בשחזור'); }, 15000);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function safeJson(s) { try { return JSON.parse(s); } catch { return null; } }

// מתאם Sportradar Unified Odds Feed — חיבור היחסים וניהול השווקים.
// AMQP over TLS (‏mq.betradar.com:5671), vhost ‎/unifiedfeed/<bookmaker_id>, שם משתמש = טוקן הגישה.
// הודעות: odds_change, bet_stop, bet_settlement, rollback_bet_settlement, bet_cancel, rollback_bet_cancel, alive, snapshot_complete, fixture_change.
// ⚠ לאמת מול סביבת האינטגרציה של Sportradar (stgmq / stgapi) לפני העלייה לאוויר — כולל הסמכת UOF שהספק דורש.
import { XMLParser } from 'fast-xml-parser';
import { config } from '../../lib/config.js';

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (name) => ['market', 'outcome', 'sport_event'].includes(name), parseAttributeValue: false });
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
const PRODUCT = { 1: 'liveodds', 3: 'pre' };
// מצבי שוק ב-UOF
const MARKET_STATUS = { 1: 'active', '-1': 'suspended', 0: 'deactivated', '-2': 'suspended' /* handed over */, '-3': 'settled', '-4': 'cancelled' };
const SPORT_KEY = { 'sr:sport:1': 'soccer', 'sr:sport:2': 'basketball', 'sr:sport:5': 'tennis', 'sr:sport:16': 'american_football', 'sr:sport:4': 'ice_hockey', 'sr:sport:3': 'baseball', 'sr:sport:6': 'handball', 'sr:sport:10': 'boxing' };

export function marketKey(m) { return m.specifiers ? `${m.id}|${m.specifiers}` : String(m.id); }

// תוצאת הכרעה → result פנימי
export function settleResult(o) {
  const vf = Number(o.void_factor || 0), won = String(o.result) === '1';
  if (vf === 1) return 'void';
  if (vf === 0.5) return won ? 'half_won' : 'half_lost';
  return won ? 'won' : 'lost';
}

export function translate(raw, describe = (m) => ({ name_he: null, outcome: () => null })) {
  const doc = xml.parse(raw);
  const type = Object.keys(doc).find((k) => k !== '?xml');
  const b = doc[type];
  const base = { uof_id: b.event_id, msg_id: `${type}:${b.event_id || ''}:${b.timestamp || ''}:${b.request_id || ''}`, provider_ts: Number(b.timestamp) || Date.now(), product: Number(b.product) };
  switch (type) {
    case 'odds_change': {
      const ses = b.sport_event_status || {};
      const markets = arr(b.odds?.market).map((m) => {
        const d = describe(m);
        return { key: marketKey(m), name_he: d.name_he, specifier: m.specifiers || null, status: MARKET_STATUS[m.status] || 'suspended',
          outcomes: arr(m.outcome).map((o) => ({ key: String(o.id), name_he: d.outcome(o.id), odds: Number(o.odds || 1), active: String(o.active ?? '1') === '1' })) };
      });
      const live = base.product === 1;
      return { kind: 'odds_change', ...base, is_live: live, markets, score: live && ses.home_score != null ? { home: Number(ses.home_score), away: Number(ses.away_score) } : null };
    }
    case 'bet_stop':
      return { kind: 'bet_stop', ...base, markets: null, groups: b.groups };
    case 'bet_settlement':
      return { kind: 'bet_settlement', ...base, certainty: Number(b.certainty || 2), markets: arr(b.outcomes?.market).map((m) => ({ key: marketKey(m), results: Object.fromEntries(arr(m.outcome).map((o) => [String(o.id), settleResult(o)])) })) };
    case 'rollback_bet_settlement':
      return { kind: 'rollback_bet_settlement', ...base, markets: arr(b.market).map(marketKey) };
    case 'bet_cancel':
      return { kind: 'bet_cancel', ...base, markets: arr(b.market).map(marketKey), start_time: b.start_time ? Number(b.start_time) : null, end_time: b.end_time ? Number(b.end_time) : null, reason: arr(b.market)[0]?.void_reason || null };
    case 'rollback_bet_cancel':
      return { kind: 'rollback_bet_cancel', ...base, markets: arr(b.market).map(marketKey), start_time: b.start_time ? Number(b.start_time) : null, end_time: b.end_time ? Number(b.end_time) : null };
    case 'alive':
      return { kind: 'alive', product: base.product, subscribed: String(b.subscribed) === '1', provider_ts: base.provider_ts };
    case 'snapshot_complete':
      return { kind: 'snapshot_complete', request_id: String(b.request_id), product: base.product };
    case 'fixture_change':
      return { kind: 'fixture_change', uof_id: b.event_id, provider_ts: base.provider_ts };
    default:
      return null;
  }
}

export class SportradarUOF {
  constructor({ deliver, log }) {
    this.deliver = deliver; this.log = log; this.cfg = config.sportradar;
    this.descriptions = new Map(); // market id → { name, outcomes }
    if (!this.cfg.uofToken || !this.cfg.uofBookmakerId) throw new Error('חסרים SR_UOF_TOKEN / SR_UOF_BOOKMAKER_ID — המפתחות נשמרים רק בשרת (Secrets Manager)');
  }
  api(path, init = {}) {
    return fetch(`https://${this.cfg.uofApiHost}${path}`, { ...init, headers: { 'x-access-token': this.cfg.uofToken, ...(init.headers || {}) } });
  }
  async loadDescriptions() {
    // שמות שווקים ואפשרויות בעברית (אם קיימים בחבילה), אחרת באנגלית
    for (const lang of ['he', 'en']) {
      const r = await this.api(`/v1/descriptions/${lang}/markets.xml`);
      if (!r.ok) continue;
      const doc = xml.parse(await r.text());
      for (const m of arr(doc.market_descriptions?.market)) {
        if (this.descriptions.has(String(m.id))) continue;
        this.descriptions.set(String(m.id), { name: m.name, outcomes: Object.fromEntries(arr(m.outcomes?.outcome).map((o) => [String(o.id), o.name])) });
      }
    }
  }
  describe = (m) => {
    const d = this.descriptions.get(String(m.id));
    const spec = Object.fromEntries(String(m.specifiers || '').split('|').filter(Boolean).map((kv) => kv.split('=')));
    const fill = (s) => String(s || '').replace(/\{([+-]?)(\w+)\}/g, (_, sign, k) => (spec[k] != null ? `${sign === '-' ? -Number(spec[k]) : spec[k]}` : _));
    return { name_he: d ? fill(d.name) : `שוק ${m.id}`, outcome: (id) => (d?.outcomes?.[String(id)] ? fill(d.outcomes[String(id)]) : String(id)) };
  };

  async start() {
    const amqp = (await import('amqplib')).default;
    await this.loadDescriptions().catch((e) => this.log('[uof] descriptions', e.message));
    const url = `amqps://${encodeURIComponent(this.cfg.uofToken)}:@${this.cfg.uofHost}:5671/unifiedfeed/${this.cfg.uofBookmakerId}`;
    const connect = async () => {
      try {
        this.conn = await amqp.connect(url, { servername: this.cfg.uofHost, heartbeat: 20 });
        this.conn.on('close', () => { this.log('[uof] החיבור נסגר — מתחבר מחדש'); setTimeout(connect, 3000); });
        this.conn.on('error', (e) => this.log('[uof] error', e.message));
        const ch = await this.conn.createChannel();
        const q = await ch.assertQueue('', { exclusive: true, autoDelete: true });
        // כל ההודעות של כל המוצרים (אפשר לצמצם לפי ענפים/מוצרים מהחבילה)
        await ch.bindQueue(q.queue, 'unifiedfeed', '#');
        await ch.consume(q.queue, (m) => {
          if (!m) return;
          try {
            const msg = translate(m.content.toString('utf8'), this.describe);
            if (!msg) return;
            if (msg.kind === 'bet_settlement' && msg.certainty < Number(process.env.SR_SETTLE_CERTAINTY || 2)) return; // הכרעה רק אחרי אישור סופי
            if (msg.kind === 'fixture_change') { this.fetchFixture(msg.uof_id).catch(() => {}); return; }
            if (msg.kind === 'alive' && !msg.subscribed) this.log(`[uof] מוצר ${msg.product} לא מנוי — נדרש שחזור`);
            this.deliver(msg);
          } catch (e) { this.log('[uof] parse', e.message); }
        }, { noAck: true });
        this.log('[uof] מחובר');
        await this.loadSchedule().catch((e) => this.log('[uof] schedule', e.message));
      } catch (e) { this.log('[uof] connect', e.message); setTimeout(connect, 5000); }
    };
    await connect();
  }

  async fetchFixture(eventId) {
    const r = await this.api(`/v1/sports/he/sport_events/${eventId}/fixture.xml`);
    if (!r.ok) return;
    const fx = xml.parse(await r.text()).fixtures_fixture?.fixture;
    if (fx) this.deliver(this.toFixture(fx));
  }
  toFixture(e) {
    const comps = arr(e.competitors?.competitor);
    const home = comps.find((c) => c.qualifier === 'home') || comps[0] || {}, away = comps.find((c) => c.qualifier === 'away') || comps[1] || {};
    return { kind: 'fixture', ext_id: e.id, sport_key: SPORT_KEY[e.tournament?.sport?.id] || 'soccer', tournament_ref: e.tournament?.id,
      tournament_he: e.tournament?.name, tournament_en: e.tournament?.name, country_code: (e.tournament?.category?.country_code || 'xx').toLowerCase().slice(0, 2),
      country_he: e.tournament?.category?.name, country_en: e.tournament?.category?.name,
      home_he: home.name, home_en: home.name, away_he: away.name, away_en: away.name, start_at: e.scheduled || e.start_time };
  }
  async loadSchedule() {
    for (let d = 0; d < 5; d++) {
      const day = new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
      const r = await this.api(`/v1/sports/he/schedules/${day}/schedule.xml`);
      if (!r.ok) continue;
      for (const e of arr(xml.parse(await r.text()).schedule?.sport_event)) this.deliver(this.toFixture(e));
    }
  }

  // שחזור: בקשת תמונת מצב מכל מוצר מאז ההודעה האחרונה שהתקבלה
  async recover(requestId, afterTs) {
    const after = Math.max(Date.now() - 9 * 3600e3, Number(afterTs || 0) - 60000);
    for (const p of ['liveodds', 'pre']) {
      const r = await this.api(`/v1/${p}/recovery/initiate_request?after=${after}&request_id=${encodeURIComponent(requestId)}&node_id=${this.cfg.uofNodeId}`, { method: 'POST' });
      if (!r.ok) throw new Error(`recovery ${p}: HTTP ${r.status}`);
    }
  }
}

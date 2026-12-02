// שרת מדומה של TifoSports לבדיקות: REST (/v1/...) וערוץ WebSocket בפרוטוקול Pusher, לפי התיעוד הרשמי.
// אינו מחליף בדיקה מול הפיד האמיתי — הוא מאפשר להריץ את כל התרחישים (גול, השעיה, ניתוק, תיקון) בצורה חוזרת.
import http from 'node:http';
import { WebSocketServer } from 'ws';

export const KEY = 'test_key_not_real';
const clone = (x) => JSON.parse(JSON.stringify(x));

export class FakeTifo {
  constructor() {
    this.events = new Map(); this.seq = 1000; this.settlements = []; this.sockets = new Set();
    this.outcomesDelayMs = 0; this.status = 'up'; this.aliveEvery = 1000; this.aliveOn = true; this.trial = true;
    this.calls = []; this.nextId = 7000;
  }
  async start(port) {
    this.server = http.createServer((req, res) => this.rest(req, res));
    this.wss = new WebSocketServer({ noServer: true });
    this.server.on('upgrade', (req, sock, head) => this.wss.handleUpgrade(req, sock, head, (ws) => this.onWs(ws)));
    await new Promise((r) => this.server.listen(port, '127.0.0.1', r));
    this.port = port;
    this.aliveTimer = setInterval(() => { if (this.aliveOn) this.emit('feed.alive', { status: this.status }); }, this.aliveEvery);
    return this;
  }
  stop() { clearInterval(this.aliveTimer); for (const ws of this.sockets) ws.terminate(); this.server?.close(); }

  // ---------- נתונים ----------
  addEvent(ev) { this.events.set(ev.id, ev); return ev; }
  outcome(id) { for (const ev of this.events.values()) for (const mk of ev.markets || []) for (const o of mk.outcomes) if (o.id === id) return { ev, mk, o }; return null; }

  // ---------- ערוץ ----------
  emit(name, payload, { seqJump = 0 } = {}) {
    this.seq += 1 + seqJump;
    const data = JSON.stringify({ seq: this.seq, at: new Date().toISOString(), ...payload });
    for (const ws of this.sockets) if (ws.subscribed) ws.send(JSON.stringify({ event: name, channel: 'private-feed.pro', data }));
  }
  dropSockets() { for (const ws of this.sockets) ws.terminate(); this.sockets.clear(); }
  onWs(ws) {
    this.sockets.add(ws);
    ws.on('close', () => this.sockets.delete(ws));
    ws.send(JSON.stringify({ event: 'pusher:connection_established', data: JSON.stringify({ socket_id: `${Date.now()}.1`, activity_timeout: 120 }) }));
    ws.on('message', (b) => {
      const m = JSON.parse(String(b));
      if (m.event === 'pusher:subscribe') {
        if (!m.data?.auth?.startsWith('284f4b1f03a30d287df0:')) { ws.send(JSON.stringify({ event: 'pusher:subscription_error', data: '{}' })); return; }
        ws.subscribed = true;
        ws.send(JSON.stringify({ event: 'pusher_internal:subscription_succeeded', channel: 'private-feed.pro', data: '{}' }));
      }
    });
  }

  // שינויים "אצל הספק" — עם הודעה בערוץ או בלי (silent = הודעה שלא הגיעה)
  setOutcome(id, { price, status }, { silent = false } = {}) {
    const hit = this.outcome(id); if (!hit) throw new Error('no outcome ' + id);
    if (price != null) hit.o.price = price; if (status) hit.o.status = status;
    hit.o.updated_at = new Date().toISOString(); hit.ev.updated_at = hit.o.updated_at;
    if (!silent) this.emit('market.updated', { event_id: hit.ev.id, sport_id: hit.ev.sport.id, event_market_id: hit.mk.id, outcomes: [{ id, price: hit.o.price, status: hit.o.status }] });
  }
  setMarketStatus(marketId, status, { silent = false } = {}) {
    for (const ev of this.events.values()) for (const mk of ev.markets) if (mk.id === marketId) {
      for (const o of mk.outcomes) { o.status = status; o.updated_at = new Date().toISOString(); }
      if (!silent) this.emit('market.updated', { event_id: ev.id, sport_id: ev.sport.id, event_market_id: mk.id, outcomes: mk.outcomes.map((o) => ({ id: o.id, price: o.price, status })) });
    }
  }
  updateEvent(id, patch, { silent = false } = {}) {
    const ev = this.events.get(id); Object.assign(ev, patch); ev.updated_at = new Date().toISOString();
    if (!silent) this.emit('event.updated', { event_id: id, sport_id: ev.sport.id, start_time: ev.start_time, state: ev.state, close_reason: ev.close_reason ?? null, score: ev.score, clock: ev.clock });
  }
  settle(rows, { silent = false } = {}) {
    const out = rows.map((r) => ({ id: r.id ?? ++this.nextId * 1000 + 6, event_id: r.event_id, outcome_id: r.outcome_id, result: r.result, ...(r.correction ? { correction: true } : {}) }));
    this.settlements.push(...out);
    for (const r of out) { const hit = this.outcome(r.outcome_id); if (hit) { hit.o.result = r.result; hit.o.status = r.result === 'pending' ? 'suspended' : 'settled'; } }
    if (!silent) this.emit('settlements', { settlements: out });
    return out;
  }

  // ---------- REST ----------
  rest(req, res) {
    const url = new URL(req.url, 'http://x');
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    this.calls.push({ path: url.pathname, q: Object.fromEntries(url.searchParams), at: Date.now() });
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: { code: 'unauthorized', message: 'Missing, unknown or revoked API key.' } });
    const p = url.pathname.replace(/^\/v1/, ''); const q = url.searchParams;
    const page = (rows, per) => { const off = Number(q.get('cursor') || 0); const slice = rows.slice(off, off + per); return { data: slice, meta: { per_page: per, next_cursor: off + per < rows.length ? String(off + per) : null, seq: this.seq } }; };
    if (p === '/status') return send(200, { data: { status: this.status, updated_at: new Date().toISOString(), server_time: new Date().toISOString(), plan: 'pro' } });
    if (p === '/account') return send(200, { data: { plan: 'pro', state: this.trial ? 'trial' : 'pro', trial_ends_at: new Date(Date.now() + 14 * 86400e3).toISOString(), interval: null, ends_at: null, grace_until: null, confirming: false, renew_url: 'https://www.tifosports.com/dashboard/billing', allowed_ips: ['127.0.0.1'], key: { prefix: 'lof_test' }, requests: {}, sockets: { open: this.sockets.size, limit: 2 } } });
    if (p === '/sports') return send(200, { data: [{ id: 8, name: 'Football', events: { upcoming: 1, live: 0 } }, { id: 4, name: 'Basketball', events: { upcoming: 0, live: 0 } }] });
    if (p === '/countries') return send(200, { data: [{ id: 39, name: 'Spain', code: 'es', order: 6 }, { id: 28, name: 'England', code: 'gb-eng', order: 3 }] });
    if (p === '/ws/auth' && req.method === 'POST') return send(200, { auth: '284f4b1f03a30d287df0:sig', channel_data: '{"user_id":"t"}' });
    if (p === '/events') {
      if (q.get('since') && this.trial) return send(403, { error: { code: 'forbidden', message: 'Asking for changes since a time is for paid keys.' } });
      let rows = [...this.events.values()];
      if (q.get('ids')) { const ids = q.get('ids').split(',').map(Number); rows = rows.filter((e) => ids.includes(e.id)); }
      if (q.get('sport')) rows = rows.filter((e) => e.sport.id === Number(q.get('sport')));
      if (q.get('state')) rows = rows.filter((e) => e.state === q.get('state'));
      const withM = q.get('markets') === 'true';
      rows = rows.map((e) => { const c = clone(e); if (!withM) delete c.markets; return c; });
      return send(200, page(rows, Math.min(20, Number(q.get('per_page') || 10))));
    }
    const m = p.match(/^\/events\/(\d+)$/);
    if (m) { const ev = this.events.get(Number(m[1])); return ev ? send(200, { data: clone(ev) }) : send(404, { error: { code: 'not_found', message: 'No such object' } }); }
    if (p === '/outcomes') {
      const ids = (q.get('ids') || '').split(',').map(Number);
      const rows = ids.map((id) => this.outcome(id)).filter(Boolean).map(({ ev, mk, o }) => ({ id: o.id, event_id: ev.id, event_market_id: mk.id, market_id: mk.market_id, market_name: mk.name, line: mk.line, name: o.name, price: o.price, status: o.status, result: o.result || 'pending', updated_at: o.updated_at }));
      const done = () => send(200, { data: rows, meta: { per_page: 100, next_cursor: null } });
      return this.outcomesDelayMs ? setTimeout(done, this.outcomesDelayMs) : done();
    }
    if (p === '/settlements') {
      let rows = this.settlements;
      if (q.get('event_ids')) { const ids = q.get('event_ids').split(',').map(Number); rows = rows.filter((r) => ids.includes(r.event_id)); }
      if (q.get('since') && q.get('since') !== '0') { const i = rows.findIndex((r) => String(r.id) === q.get('since')); rows = i >= 0 ? rows.slice(i + 1) : rows; }
      return send(200, page(rows, 500));
    }
    return send(404, { error: { code: 'not_found', message: 'No such object' } });
  }
}

// משחק לדוגמה: ברצלונה – ריאל מדריד, לה ליגה, לפני המשחק
export function barcaEvent({ id = 142244893, startInMin = 60 } = {}) {
  const now = new Date().toISOString();
  return {
    id, sport: { id: 8, name: 'Football' }, country: { id: 39, name: 'Spain' }, league: { id: 271538470, name: 'LaLiga' },
    home: { id: 583716001, name: 'Barcelona' }, away: { id: 583716002, name: 'Real Madrid' },
    start_time: new Date(Date.now() + startInMin * 60000).toISOString(), state: 'upcoming', close_reason: null, score: null, clock: null, stats: null,
    has_tracker: false, tracker_url: null, settlement: { settled: 0, pending: 5 }, updated_at: now,
    markets: [
      { id: 768214593, market_id: 312695847, name: 'Match Result', line: null, group: 'result', order: 1, columns: 3, main: true, outcomes: [
        { id: 437158296, name: 'Barcelona', price: 2.1, status: 'open', result: 'pending', updated_at: now },
        { id: 451673928, name: 'X', price: 3.6, status: 'open', result: 'pending', updated_at: now },
        { id: 428359617, name: 'Real Madrid', price: 3.4, status: 'open', result: 'pending', updated_at: now }] },
      { id: 793518264, market_id: 318462975, name: 'Total Goals', line: 2.5, group: 'totals', order: 4, columns: 2, main: true, outcomes: [
        { id: 495837261, name: 'Over 2.5', price: 1.91, status: 'open', result: 'pending', updated_at: now },
        { id: 462918374, name: 'Under 2.5', price: 1.95, status: 'open', result: 'pending', updated_at: now }] },
    ],
  };
}

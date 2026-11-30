// הפצת עדכונים חיים דרך WebSocket — עם אימות והרשאות בשרת לכל חיבור
import { WebSocketServer } from 'ws';
import { pool } from '../db/pool.js';
import { subscribe } from '../db/bus.js';
import { parseCookies } from './http.js';
import { sessionFromToken } from '../domain/sessions.js';
import { subtreeIds } from '../domain/users.js';
import { tickPlayTime } from '../domain/rg.js';
import { config } from '../lib/config.js';

export function attachWs(server, { surfaceOf, cookieName }) {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: { threshold: 512 } });
  const clients = new Set();
  const stats = { sent: 0 };

  server.on('upgrade', async (req, socket, head) => {
    try {
      const surface = surfaceOf(req);
      if (!surface || new URL(req.url, 'http://x').pathname !== '/ws') { socket.destroy(); return; }
      // הגנה מחיבור מאתר זר
      const origin = req.headers.origin;
      if (origin && new URL(origin).hostname !== String(req.headers.host || '').split(':')[0]) { socket.destroy(); return; }
      const token = parseCookies(req.headers.cookie)[cookieName(surface)];
      const s = await sessionFromToken(surface, token);
      if (!s || (surface === 'admin' && !s.session.mfa_ok)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.surface = surface; ws.user = s.user; ws.topics = new Set(); ws.tokenHash = s.session.token_hash;
        ws.device = /iPhone|iPad|Android|Mobile/i.test(req.headers['user-agent'] || '') ? 'mobile' : 'desktop';
        wss.emit('connection', ws, req);
      });
    } catch { socket.destroy(); }
  });

  async function refreshScope(ws) {
    if (ws.surface !== 'admin') return;
    const ids = await subtreeIds(ws.user);
    ws.scope = ids ? new Set(ids) : null; // null = הכול (אדמין ראשי)
  }

  wss.on('connection', async (ws) => {
    clients.add(ws);
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    await refreshScope(ws);
    ws.scopeTimer = setInterval(() => refreshScope(ws).catch(() => {}), 20000);
    ws.send(JSON.stringify({ op: 'hello', server_time: Date.now(), mode: config.mode, user_id: ws.user.id }));
    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.op === 'sub' && Array.isArray(m.topics)) ws.topics = new Set(m.topics.slice(0, 500).map(String));
      else if (m.op === 'ping') ws.send(JSON.stringify({ op: 'pong', t: m.t, server: Date.now() }));
      else if (m.op === 'lat' && Array.isArray(m.samples)) {
        const rows = m.samples.slice(0, 50).filter((x) => Number.isFinite(x.ms) && x.ms >= -500 && x.ms < 600000);
        if (rows.length) {
          const vals = [], params = [];
          rows.forEach((x, i) => { vals.push(`('server_to_screen',$${i * 3 + 1},$${i * 3 + 2},$${i * 3 + 3})`); params.push(Math.max(0, x.ms), String(m.device || ws.device).slice(0, 20), String(x.topic || '').slice(0, 40)); });
          pool.query(`INSERT INTO latency_samples(kind, ms, device, topic) VALUES ${vals.join(',')}`, params).catch(() => {});
        }
      } else if (m.op === 'active' && ws.surface === 'player') tickPlayTime(ws.user.id).catch(() => {});
    });
    ws.on('close', () => { clients.delete(ws); clearInterval(ws.scopeTimer); });
  });

  // ניתוק חיבורים מתים
  setInterval(() => { for (const ws of clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); } }, 30000);
  // אימות הפעלה מחדש — הפעלה שבוטלה (התנתקות, החלפת סיסמה, השעיה) מנתקת את החיבור החי
  setInterval(async () => {
    const hashes = [...new Set([...clients].map((c) => c.tokenHash))];
    if (!hashes.length) return;
    const alive = new Set((await pool.query(`SELECT s.token_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash = ANY($1) AND s.expires_at > now() AND (s.surface='player' OR u.status='active')`, [hashes]).catch(() => ({ rows: [] }))).rows.map((r) => r.token_hash));
    for (const c of clients) if (!alive.has(c.tokenHash)) c.close(4401, 'session');
  }, 15000);

  const sendTo = (ws, text) => { if (ws.readyState === 1) { ws.send(text); stats.sent++; } };

  function route(msg) {
    const text = JSON.stringify(msg);
    switch (msg.t) {
      case 'match': case 'markets': {
        const id = msg.t === 'match' ? msg.id : msg.match_id;
        for (const ws of clients) if (ws.topics.has('all') || ws.topics.has(`m:${id}`) || (ws.topics.has('live') && (msg.t === 'markets' || msg.status === 'live' || msg.status === 'ended'))) sendTo(ws, text);
        break;
      }
      case 'feed':
        for (const ws of clients) sendTo(ws, text);
        break;
      case 'balance': case 'ticket': case 'user_restricted': {
        for (const ws of clients) {
          if (ws.surface === 'player' && Number(ws.user.id) === Number(msg.user_id)) sendTo(ws, text);
          // פאנל: רק מי שהשחקן בתחום הניהול שלו
          else if (ws.surface === 'admin' && (ws.scope === null || ws.scope?.has(Number(msg.user_id)))) sendTo(ws, text);
        }
        break;
      }
      case 'notify':
        for (const ws of clients) if (Number(ws.user.id) === Number(msg.user_id)) sendTo(ws, text);
        break;
      case 'review':
        // התראה בזמן אמת לצוות — רק למי שהשחקן בתחום הניהול שלו
        for (const ws of clients) if (ws.surface === 'admin' && (ws.scope === null || ws.scope?.has(Number(msg.player_id)))) sendTo(ws, text);
        break;
      case 'mapping_review':
        for (const ws of clients) if (ws.surface === 'admin' && ws.user.role === 'owner') sendTo(ws, text);
        break;
      default: break;
    }
  }

  subscribe(route);
  return { wss, clients, stats };
}

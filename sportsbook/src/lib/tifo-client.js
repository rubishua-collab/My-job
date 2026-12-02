// לקוח TifoSports לצד השרת: REST עם מגבלת קצב, ויציאה דרך שער עם כתובת IP קבועה כשמוגדר.
// המפתח נשלח רק בכותרת Authorization, אף פעם לא בכתובת, ולא נכתב ללוג. שגיאות מוחזרות עם קוד בלבד.
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import zlib from 'node:zlib';
import { config } from './config.js';

export class TifoError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; Object.assign(this, extra); }
}

// ---------- יציאה דרך שער (HTTP CONNECT) ----------
// השער רואה רק חיבור מוצפן אל api.tifosports.com / ws.tifosports.com — לא את המפתח ולא את התוכן.
class ConnectAgent extends https.Agent {
  constructor(proxyUrl, opts = {}) { super({ keepAlive: true, maxSockets: 16, ...opts }); this.proxy = new URL(proxyUrl); }
  createConnection(options, cb) {
    const p = this.proxy;
    const target = `${options.host}:${options.port || 443}`;
    const headers = { host: target };
    if (p.username) headers['proxy-authorization'] = 'Basic ' + Buffer.from(`${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`).toString('base64');
    const req = http.request({ host: p.hostname, port: Number(p.port || 8080), method: 'CONNECT', path: target, headers, timeout: 5000 });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) { socket.destroy(); return cb(new TifoError(502, 'gateway_refused', `שער היציאה סירב (${res.statusCode})`)); }
      cb(null, tls.connect({ socket, servername: options.servername || options.host, ALPNProtocols: ['http/1.1'] }));
    });
    req.once('timeout', () => req.destroy(new TifoError(504, 'gateway_timeout', 'שער היציאה לא ענה')));
    req.once('error', (e) => cb(e.code ? new TifoError(502, 'gateway_unreachable', `שער היציאה לא זמין (${e.code})`) : e));
    req.end();
  }
}

let agentCache = null;
export function tifoAgent() {
  if (agentCache) return agentCache;
  agentCache = config.tifo.proxyUrl ? new ConnectAgent(config.tifo.proxyUrl) : new https.Agent({ keepAlive: true, maxSockets: 16 });
  return agentCache;
}

// ---------- מגבלת קצב (דלי אסימונים) ----------
class Bucket {
  constructor(perMinute) { this.cap = Math.max(1, perMinute); this.tokens = this.cap; this.at = Date.now(); this.blockedUntil = 0; }
  async take() {
    for (;;) {
      const now = Date.now();
      if (now < this.blockedUntil) { await sleep(this.blockedUntil - now); continue; }
      this.tokens = Math.min(this.cap, this.tokens + ((now - this.at) / 60000) * this.cap); this.at = now;
      if (this.tokens >= 1) { this.tokens -= 1; return; }
      await sleep(Math.ceil(((1 - this.tokens) / this.cap) * 60000));
    }
  }
  tryTake() { const now = Date.now(); this.tokens = Math.min(this.cap, this.tokens + ((now - this.at) / 60000) * this.cap); this.at = now; if (now < this.blockedUntil || this.tokens < 1) return false; this.tokens -= 1; return true; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const buckets = { rest: null, checks: null };
const bucket = (k) => (buckets[k] ||= new Bucket(k === 'checks' ? config.tifo.checksPerMinute : config.tifo.restPerMinute));

export function hasKey() { return !!config.tifo.apiKey; }

// בקשה אחת. timeoutMs — לבדיקת טופס (2 שניות); שאר הבקשות — 20 שניות.
export async function tifoRequest(path, { method = 'GET', query = null, form = null, timeoutMs = 20000, kind = 'rest', retry429 = true } = {}) {
  if (!config.tifo.apiKey) throw new TifoError(0, 'no_key', 'מפתח TIFOSPORTS_API_KEY לא הוגדר בשרת');
  const url = new URL(config.tifo.apiBase + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const b = bucket(kind);
  if (kind === 'checks') { if (!b.tryTake()) throw new TifoError(429, 'rate_limited', 'יותר מדי בדיקות טופס בדקה'); }
  else await b.take();
  const body = form ? new URLSearchParams(form).toString() : null;
  const isHttps = url.protocol === 'https:';
  const started = Date.now();
  const res = await new Promise((resolve, reject) => {
    const req = (isHttps ? https : http).request(url, {
      method, agent: isHttps ? tifoAgent() : undefined, timeout: timeoutMs,
      headers: { Authorization: `Bearer ${config.tifo.apiKey}`, 'Accept-Encoding': 'gzip', Accept: 'application/json', ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } : {}) },
    }, (r) => {
      const chunks = [];
      const stream = r.headers['content-encoding'] === 'gzip' ? r.pipe(zlib.createGunzip()) : r;
      stream.on('data', (d) => chunks.push(d));
      stream.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text: Buffer.concat(chunks).toString('utf8') }));
      stream.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new TifoError(504, 'timeout', `הספק לא ענה בתוך ${timeoutMs / 1000} שניות`)), timeoutMs);
    req.on('close', () => clearTimeout(timer));
    req.on('timeout', () => req.destroy(new TifoError(504, 'timeout', `הספק לא ענה בתוך ${timeoutMs / 1000} שניות`)));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  }).catch((e) => { throw e instanceof TifoError ? e : new TifoError(0, 'network', `אין חיבור לספק (${e.code || e.message})`); });
  let json = null;
  try { json = res.text ? JSON.parse(res.text) : null; } catch { /* לא JSON */ }
  if (res.status === 429) {
    const wait = Number(res.headers['retry-after'] || 5) * 1000;
    b.blockedUntil = Date.now() + wait;
    if (retry429 && kind !== 'checks') { await sleep(wait); return tifoRequest(path, { method, query, form, timeoutMs, kind, retry429: false }); }
  }
  if (res.status >= 400 || !json) {
    const err = json?.error || {};
    throw new TifoError(res.status, err.code || `http_${res.status}`, err.message || `שגיאת ספק ${res.status}`, { ms: Date.now() - started });
  }
  json.__ms = Date.now() - started;
  return json;
}

// כל העמודים (meta.next_cursor) — מחזיר את כל הרשומות ואת meta של העמוד הראשון
export async function tifoAll(path, query = {}, { maxPages = 500 } = {}) {
  const rows = []; let cursor = null, firstMeta = null, pages = 0;
  do {
    const r = await tifoRequest(path, { query: { ...query, cursor } });
    if (!firstMeta) firstMeta = r.meta || {};
    rows.push(...(Array.isArray(r.data) ? r.data : []));
    cursor = r.meta?.next_cursor || null;
  } while (cursor && ++pages < maxPages);
  return { rows, meta: firstMeta || {} };
}

// מצב אפשרויות ההימור עכשיו — לבדיקת טופס. עד 50 מזהים, 2 שניות לכל היותר.
export async function outcomesNow(ids, { timeoutMs = config.tifo.checkTimeoutMs } = {}) {
  const r = await tifoRequest('/outcomes', { query: { ids: ids.join(','), per_page: 100 }, timeoutMs, kind: 'checks' });
  return { rows: r.data || [], ms: r.__ms };
}

// הבקשה מגיעה מהשרת: מצב הפיד, החשבון (סיום תקופת הניסיון), התחברות לערוץ
export const feedStatus = () => tifoRequest('/status');
export const account = () => tifoRequest('/account');
export const wsAuth = (socketId) => tifoRequest('/ws/auth', { method: 'POST', form: { socket_id: socketId, channel_name: config.tifo.channel } });

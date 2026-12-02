// שרת APEX Coach: קבצים סטטיים + API לסנכרון. SQLite מובנה ב-Node, בלי תלויות חובה.
// כל מסמך נשמר לפי (משתמש, סוג, מזהה) — שליחה חוזרת של אותו סט מעדכנת ולא מכפילה.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.resolve(here, '..', 'public');
const DATA_DIR = process.env.DATA_DIR || path.resolve(here, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'apex.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs(user_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
  u INTEGER NOT NULL, server_at INTEGER NOT NULL, PRIMARY KEY(user_id, kind, id));
CREATE INDEX IF NOT EXISTS docs_pull ON docs(user_id, server_at);`);

const KINDS = new Set(['kv', 'session', 'set', 'body']);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' data:" };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ics': 'text/calendar' };

function send(res, code, body, extra = {}) {
  const b = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...HEAD, ...extra });
  res.end(b);
}
async function readJSON(req, limit = 2e6) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('too large'), { code: 413 }); chunks.push(c); }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
function auth(req) {
  const h = req.headers.authorization || ''; const m = h.match(/^Bearer ([\w-]+)\.([\w-]+)$/);
  if (!m) return null;
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(m[1]);
  if (!u) return null;
  const a = Buffer.from(u.token_hash), b = Buffer.from(sha(m[2]));
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? u.id : null;
}

const upsert = db.prepare(`INSERT INTO docs(user_id,kind,id,data,u,server_at) VALUES(?,?,?,?,?,?)
  ON CONFLICT(user_id,kind,id) DO UPDATE SET data=excluded.data, u=excluded.u, server_at=excluded.server_at WHERE excluded.u >= docs.u`);

// מגבלת קצב פשוטה למאמן המורחב
const coachHits = new Map();
function coachAllowed(uid) { const now = Date.now(); const a = (coachHits.get(uid) || []).filter((t) => now - t < 3600e3); if (a.length >= 30) return false; a.push(now); coachHits.set(uid, a); return true; }
const coachEnabled = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
let anthropic = null;
async function claudeAnswer(question, context, turns) {
  if (!anthropic) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); anthropic = new Anthropic(); }
  const system = `אתה המאמן בתוך אפליקציית אימוני כוח בשם APEX Coach. ענה בעברית פשוטה, בקצרה (עד 120 מילים), בלשון ניטרלית מגדרית.
השתמש רק בנתונים שבהקשר (פרופיל, תוכנית, יומן ביצועים). אם חסר מידע — אמור זאת. אל תמציא ביצועים.
אינך רופא: על כאב, פציעה, היריון או מצב רפואי — הפנה לאיש מקצוע מוסמך ואל תיתן הנחיות טיפול.
אינך יכול לשנות את התוכנית בעצמך. אם שינוי יכול לעזור, תאר אותו וכתוב שאפשר לבצע אותו מהמסך המתאים (״התוכנית״ או ״היום״), שם הוא מוצג לאישור.`;
  const resp = await anthropic.beta.messages.create({
    model: 'claude-opus-5-5', max_tokens: 4000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: { effort: 'low' }, system,
    messages: Array.isArray(turns) && turns.length
      ? turns.slice(-24).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 80000) }))
      : [{ role: 'user', content: `הקשר (JSON):\n${JSON.stringify(context).slice(0, 60000)}\n\nשאלה: ${String(question).slice(0, 1000)}` }],
  });
  if (resp.stop_reason === 'refusal') return null;
  return resp.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  if (p === '/api/health') return send(res, 200, { ok: true });
  if (p === '/api/register' && req.method === 'POST') {
    const { userId, token } = await readJSON(req);
    if (!/^u_[\w-]{10,80}$/.test(userId || '') || !/^[\w-]{20,200}$/.test(token || '')) return send(res, 400, { error: 'bad id' });
    const ex = db.prepare('SELECT token_hash FROM users WHERE id=?').get(userId);
    if (ex) return ex.token_hash === sha(token) ? send(res, 200, { ok: true }) : send(res, 409, { error: 'exists' });
    db.prepare('INSERT INTO users(id,token_hash,created_at) VALUES(?,?,?)').run(userId, sha(token), Date.now());
    return send(res, 200, { ok: true, created: true });
  }
  const uid = auth(req);
  if (!uid) return send(res, 401, { error: 'unauthorized' });
  if (p === '/api/sync' && req.method === 'POST') {
    const { ops } = await readJSON(req);
    if (!Array.isArray(ops) || ops.length > 500) return send(res, 400, { error: 'bad ops' });
    const acked = []; const now = Date.now();
    db.exec('BEGIN');
    try {
      for (const o of ops) {
        if (!KINDS.has(o.kind) || typeof o.id !== 'string' || o.id.length > 200 || typeof o.u !== 'number') continue;
        if (o.kind === 'kv' && o.id === 'account') continue;
        const data = JSON.stringify(o.data); if (data.length > 1e6) continue;
        upsert.run(uid, o.kind, o.id, data, o.u, now);
        acked.push(`${o.kind}:${o.id}`);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return send(res, 200, { acked });
  }
  if (p === '/api/pull' && req.method === 'GET') {
    const since = Number(url.searchParams.get('since')) || 0; const now = Date.now();
    const rows = db.prepare('SELECT kind,data FROM docs WHERE user_id=? AND server_at>? ORDER BY server_at').all(uid, since);
    return send(res, 200, { now, docs: rows.map((r) => ({ kind: r.kind, data: JSON.parse(r.data) })) });
  }
  if (p === '/api/stats' && req.method === 'GET') { // לבדיקות: כמה סטים שמורים בשרת
    const rows = db.prepare("SELECT kind, count(*) n FROM docs WHERE user_id=? GROUP BY kind").all(uid);
    const sets = db.prepare("SELECT data FROM docs WHERE user_id=? AND kind='set'").all(uid).map((r) => JSON.parse(r.data));
    return send(res, 200, { counts: Object.fromEntries(rows.map((r) => [r.kind, r.n])), liveSets: sets.filter((s) => !s._del).length });
  }
  if (p === '/api/account' && req.method === 'DELETE') {
    db.prepare('DELETE FROM docs WHERE user_id=?').run(uid); db.prepare('DELETE FROM users WHERE id=?').run(uid);
    return send(res, 200, { ok: true, deleted: true });
  }
  if (p === '/api/coach/status') return send(res, 200, { available: coachEnabled() });
  if (p === '/api/coach' && req.method === 'POST') {
    if (!coachEnabled()) return send(res, 503, { available: false });
    if (!coachAllowed(uid)) return send(res, 429, { error: 'rate' });
    const { question, context, messages } = await readJSON(req, 3e5);
    try { const answer = await claudeAnswer(question, context, messages); return send(res, 200, { answer }); }
    catch (e) { console.error('coach', e.status || '', e.message); return send(res, 502, { error: 'coach failed' }); }
  }
  return send(res, 404, { error: 'not found' });
}

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html';
  const file = path.resolve(PUBLIC, '.' + p);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (!path.extname(p)) return serveStatic(req, res, new URL('/index.html', url));
    res.writeHead(404, HEAD); return res.end('not found');
  }
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || p === '/sw.js' ? 'no-cache' : 'public, max-age=300', ...HEAD });
  fs.createReadStream(file).pipe(res);
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (e) {
    if (e.code === 413) return send(res, 413, { error: 'too large' });
    if (e instanceof SyntaxError) return send(res, 400, { error: 'bad json' });
    console.error(e); return send(res, 500, { error: 'server error' });
  }
});
const PORT = Number(process.env.PORT) || 8080;
server.listen(PORT, () => console.log(`APEX Coach פועל: http://localhost:${PORT}${coachEnabled() ? ' (מאמן מורחב פעיל)' : ''}`));

// כלי עזר לבדיקות הקבלה: הפעלת שירותים, לקוח HTTP עם עוגיות לכל ״מכשיר״, התחברות מנהל עם אימות דו־שלבי
import http from 'node:http';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { totp } from '../../src/lib/crypto.js';

export const PORT = Number(process.env.TEST_PORT || 8181);
export const DB = process.env.TEST_DATABASE_URL || 'postgres://orbet:orbet@localhost:5432/orbet_test';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function startServices(extraEnv = {}) {
  const env = { ...process.env, DATABASE_URL: DB, PORT: String(PORT), APP_MODE: 'demo', DEMO_RANDOM: '0', FEED_STALE_MS: '1500', FEED_DOWN_MS: '6000', INGEST_HEALTH_PORT: String(PORT + 10), SEED_DEMO_USERS: '0', ...extraEnv };
  const procs = [];
  const logs = [];
  for (const [name, file] of [['ingest', 'src/ingest/service.js'], ['api', 'src/api/server.js']]) {
    const p = spawn(process.execPath, [file], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', (d) => logs.push(`[${name}] ${d}`)); p.stderr.on('data', (d) => logs.push(`[${name}!] ${d}`));
    procs.push(p);
  }
  return { procs, logs, stop: () => procs.forEach((p) => p.kill('SIGTERM')) };
}

// ״מכשיר״ = צנצנת עוגיות נפרדת
export class Client {
  constructor(surface = 'player') { this.surface = surface; this.cookies = {}; this.host = surface === 'admin' ? `admin.localhost:${PORT}` : `localhost:${PORT}`; }
  cookieHeader() { return Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; '); }
  req(method, path, body, { timeout = 15000, signal } = {}) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const r = http.request({ host: '127.0.0.1', port: PORT, method, path, signal, headers: { host: this.host, 'content-type': 'application/json', 'x-orbet': '1', cookie: this.cookieHeader(), ...(data ? { 'content-length': data.length } : {}) } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          for (const sc of res.headers['set-cookie'] || []) { const [kv] = sc.split(';'); const i = kv.indexOf('='); this.cookies[kv.slice(0, i)] = kv.slice(i + 1); }
          const txt = Buffer.concat(chunks).toString();
          let json; try { json = JSON.parse(txt); } catch { json = txt; }
          resolve({ status: res.statusCode, body: json, headers: res.headers });
        });
      });
      r.on('error', reject);
      r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
      if (data) r.write(data);
      r.end();
    });
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}, o) { return this.req('POST', p, b, o); }
  patch(p, b) { return this.req('PATCH', p, b); }
  ws() {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { host: this.host, cookie: this.cookieHeader() } });
    ws.msgs = [];
    ws.on('message', (d) => { const m = JSON.parse(d); m._at = Date.now(); ws.msgs.push(m); });
    return new Promise((resolve, reject) => { ws.on('open', () => resolve(ws)); ws.on('error', reject); ws.on('unexpected-response', (_, res) => reject(Object.assign(new Error('ws rejected'), { status: res.statusCode }))); });
  }
}

const secrets = {};
export async function adminLogin(username, password) {
  const c = new Client('admin');
  const r = await c.post('/admin-api/login', { username, password });
  if (r.status !== 200) throw new Error(`admin login ${username}: ${JSON.stringify(r.body)}`);
  if (r.body.totp.need === 'setup') secrets[username] = r.body.totp.secret;
  const t = await c.post('/admin-api/totp', { code: totp(secrets[username]) });
  if (t.status !== 200) throw new Error(`totp ${username}: ${JSON.stringify(t.body)}`);
  c.username = username;
  return c;
}
export async function playerLogin(username, password) {
  const c = new Client('player');
  const r = await c.post('/api/login', { username, password });
  if (r.status !== 200) throw new Error(`player login ${username}: ${JSON.stringify(r.body)}`);
  c.username = username; c.user = r.body.user;
  return c;
}

export async function waitFor(fn, { timeout = 10000, every = 50, label = 'condition' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`timeout waiting for ${label}`);
    await sleep(every);
  }
}

export const pct = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

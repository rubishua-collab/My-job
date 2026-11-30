import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { AppError } from '../lib/errors.js';

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

export function parseCookies(h) {
  const out = {};
  for (const part of String(h || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

export async function readBody(req, limit = 256 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new AppError(413, 'TOO_LARGE', 'הבקשה גדולה מדי'); chunks.push(c); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new AppError(400, 'BAD_JSON', 'בקשה לא תקינה'); }
}

export function send(req, res, status, body, headers = {}) {
  let data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const h = { 'Content-Type': typeof body === 'string' && headers['Content-Type'] ? headers['Content-Type'] : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers };
  if (data.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { data = zlib.gzipSync(data); h['Content-Encoding'] = 'gzip'; }
  res.writeHead(status, h);
  res.end(data);
}

export class Router {
  constructor() { this.routes = []; }
  add(method, pattern, fn) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    this.routes.push({ method, re, keys, fn });
  }
  get(p, f) { this.add('GET', p, f); } post(p, f) { this.add('POST', p, f); } patch(p, f) { this.add('PATCH', p, f); } put(p, f) { this.add('PUT', p, f); } del(p, f) { this.add('DELETE', p, f); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = r.re.exec(pathname);
      if (m) return { fn: r.fn, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const cache = new Map();

export function serveStatic(req, res, roots, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  for (const root of roots) {
    const file = path.join(root, rel);
    if (!file.startsWith(root)) continue;
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile()) continue;
    const ext = path.extname(file);
    const key = file + st.mtimeMs;
    let entry = cache.get(key);
    if (!entry) { const raw = fs.readFileSync(file); entry = { raw, gz: /\.(html|js|css|svg|json)$/.test(ext) ? zlib.gzipSync(raw) : null }; cache.set(key, entry); }
    const gz = entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300', ...(gz ? { 'Content-Encoding': 'gzip' } : {}), ...SECURITY_HEADERS });
    res.end(gz ? entry.gz : entry.raw);
    return true;
  }
  return false;
}

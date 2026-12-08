// עזרים לבדיקות: הפעלת שרת על תיקייה זמנית, לקוח עם עוגיות, קודי אימות, ומקבל התראות Push מדומה שמפענח את התוכן.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { totpNow } from '../server/util.js';

export async function startServer() {
  process.env.PUSH_ALLOW_ANY = '1';
  process.env.SETUP_CODE = 'test-setup-1234';
  process.env.PUSH_RETRY_MS = '300';
  process.env.REAUTH_SECONDS = '2';
  const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-'));
  const { createApp } = await import('../server/index.js?' + Date.now());
  const app = createApp({ dataDir });
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise(f => server.listen(0, f));
  return { app, server, base: `http://localhost:${server.address().port}`, dataDir };
}

export function client(base) {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Req': '1', ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0].startsWith('sid=;') ? '' : sc.split(';')[0];
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };
  return {
    get: (u) => call('GET', u), post: (u, b, h) => call('POST', u, b, h),
    ok: async (method, u, b, h) => { const r = await call(method, u, b, h); if (r.status !== 200) throw new Error(`${u} → ${r.status} ${JSON.stringify(r.data)}`); return r.data; },
    get cookie() { return cookie; },
  };
}

export const secretOf = (s) => s.replace(/\s/g, '');
let step = 0;
// קוד אימות עתידי (חלון +30 שניות) כדי שכניסות רצופות בבדיקה לא ייחסמו כ"קוד שכבר שומש"
export const code = (secret, ahead = 0) => totpNow(secret, Date.now() + ahead * 30000);
export const nextCode = (secret) => { step = (step + 1) % 2; return totpNow(secret, Date.now() + 30000); };

// מכשיר Push מדומה: מפתחות ECDH אמיתיים, ושרת שמקבל את ההתראות ומפענח אותן (RFC 8291)
export async function fakePushDevice() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const authSecret = crypto.randomBytes(16);
  const received = [];
  let fail = 0;
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    if (fail > 0) { fail--; res.writeHead(503); return res.end('busy'); }
    const body = Buffer.concat(chunks);
    received.push({ headers: req.headers, payload: JSON.parse(decrypt(body)) });
    res.writeHead(201); res.end();
  });
  await new Promise(f => srv.listen(0, f));
  function decrypt(buf) {
    const salt = buf.subarray(0, 16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
    const shared = ecdh.computeSecret(asPub), uaPub = ecdh.getPublicKey();
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
    const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    return pt.subarray(0, pt.lastIndexOf(2)).toString('utf8');
  }
  return {
    received, failNext: (n) => { fail = n; }, close: () => srv.close(),
    sub: { endpoint: `http://localhost:${srv.address().port}/push/${crypto.randomBytes(6).toString('hex')}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: authSecret.toString('base64url') } },
  };
}
export const wait = (ms) => new Promise(f => setTimeout(f, ms));

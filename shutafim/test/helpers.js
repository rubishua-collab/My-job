// עזרים לבדיקות: הפעלת שרת על תיקייה זמנית, לקוח עם עוגיות, קודי אימות, ומקבל התראות Push מדומה שמפענח את התוכן.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export async function startServer() {
  process.env.PUSH_ALLOW_ANY = '1';
  process.env.SETUP_CODE = 'test-setup-1234';
  process.env.PUSH_RETRY_MS = '300';
  process.env.REAUTH_SECONDS = '2';
  const mail = await fakeMailbox();
  process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';
  const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-'));
  const { createApp } = await import('../server/index.js?' + Date.now());
  const app = createApp({ dataDir });
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise(f => server.listen(0, f));
  return { app, server, base: `http://localhost:${server.address().port}`, dataDir, mail };
}

export function client(base, { ip } = {}) {
  let cookie = '';
  const call = async (method, url, body, extra = {}) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Req': '1', ...(ip ? { 'X-Forwarded-For': ip } : {}), ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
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

// כניסה כמו בדפדפן: שם משתמש + סיסמה → הקוד מהדוא״ל שהגיע לתיבת הבדיקה → חיבור
export async function codeLogin(S, c, login, password, headers) {
  const n = S.mail.inbox.length;
  const r = await c.ok('POST', '/api/auth/login', { login, password }, headers);
  const m = S.mail.inbox.slice(n).reverse().find(x => x.subject === 'קוד האימות שלך – חשבון שותפים');
  if (!m) throw new Error('קוד הכניסה לא הגיע לתיבת הבדיקה');
  return c.ok('POST', '/api/auth/login/verify', { challenge: r.challenge, code: S.mail.codeOf(m) }, headers);
}
// הקמה ראשונית ואז כניסה עם קוד בדוא״ל
export async function setupOwner(S, c, body) {
  await c.ok('POST', '/api/setup', body);
  return codeLogin(S, c, body.email, body.password);
}
// אימות חוזר לפני פעולה רגישה: קוד לדוא״ל של המשתמש המחובר
export async function reauthBy(S, c) {
  const n = S.mail.inbox.length;
  const r = await c.ok('POST', '/api/auth/reauth/send', {});
  const m = S.mail.inbox.slice(n).reverse().find(x => x.subject === 'קוד האימות שלך – חשבון שותפים');
  return c.ok('POST', '/api/auth/reauth', { challenge: r.challenge, code: S.mail.codeOf(m) });
}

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

// ספק דוא״ל מדומה בממשק של Resend: תיבת בדיקה ייעודית שקולטת כל הודעה. אין שליחה לכתובות אמיתיות.
// GET /emails/:id מחזיר last_event לפי events[id] (ברירת מחדל: sent — אין אישור מסירה עד שהבדיקה קובעת אחרת).
export async function fakeMailbox() {
  const inbox = [], events = {};
  let failNext = null;
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const send = (st, o) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer re_test_dummy') return send(401, { name: 'invalid_api_key', message: 'API key is invalid' });
    if (req.method === 'POST' && req.url === '/emails') {
      if (failNext) { const f = failNext; failNext = null; return send(f.status, f.body); }
      const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const id = 'em_' + crypto.randomBytes(6).toString('hex');
      inbox.push({ id, to: m.to[0], from: m.from, subject: m.subject, text: m.text, html: m.html, at: Date.now() });
      return send(200, { id });
    }
    const g = /^\/emails\/([\w-]+)$/.exec(req.url);
    if (req.method === 'GET' && g) return inbox.some(m => m.id === g[1]) ? send(200, { id: g[1], last_event: events[g[1]] || 'sent' }) : send(404, { name: 'not_found' });
    send(404, {});
  });
  await new Promise(f => srv.listen(0, f));
  srv.unref();
  return {
    url: `http://localhost:${srv.address().port}`, inbox, events, close: () => srv.close(),
    fail: (status, body) => { failNext = { status, body }; },
    last: (to) => [...inbox].reverse().find(m => !to || m.to === to.toLowerCase()),
    codeOf: (m) => /קוד האימות(?: האישי)? שלך(?: הוא)?:\s*(\d{6})/.exec(m.text)[1],
    tokenOf: (m) => /\/join\/([A-Za-z0-9_-]+)/.exec(m.text)[1],
  };
}

// הזמנה מלאה מהמנהל: שליחה → קריאת ההודעה בתיבת הבדיקה → קוד + שם משתמש + סיסמה. מחזיר את ההזמנה והאסימון.
export async function inviteAndActivate(S, owner, who, { email, name, partnerId, role = 'viewer', username, password }) {
  const inv = await owner.ok('POST', '/api/invites', { email, name, partnerId, role });
  const m = S.mail.last(email);
  const token = S.mail.tokenOf(m);
  await who.ok('POST', `/api/join/${token}/complete`, { code: S.mail.codeOf(m), username, password, name });
  return { inv, token };
}

// התראות דחיפה (Web Push) לטלפון של המנהל — גם כשהתוכנה סגורה או האייפון נעול.
// אחרי שהשרת שמר פעולה של גובה (דף הגבייה), נשלחת מיד התראה לכל המכשירים שהפעילו ״התראות גובים״ (בעלים / מנהל).
// מימוש לפי התקן בלי ספריות חיצוניות: הצפנת התוכן RFC 8291 (aes128gcm) וזיהוי השרת VAPID (RFC 8292, ES256).
// מפתחות VAPID נוצרים פעם אחת ונשמרים במסד (kv 'vapid'). מכשיר שהמנוי שלו בוטל (404/410) נמחק אוטומטית.
import crypto from 'node:crypto';
import { collKey as collKeyOf } from '../../public/js/calc.js';

const b64u = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const unb64u = (s) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hhIL = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' });
const dmy = (d) => String(d || '').split('-').reverse().join('.');
// שירותי הדחיפה של הדפדפנים (אפל, גוגל, מוזילה, מיקרוסופט) — לא שולחים לכתובות אחרות
const PUSH_HOSTS = [/^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^android\.googleapis\.com$/];
const okEndpoint = (u) => {
  let x; try { x = new URL(u); } catch { return false; }
  if (process.env.PUSH_ALLOW_ANY === '1') return x.protocol === 'https:' || x.protocol === 'http:'; // לבדיקות בלבד
  return x.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(x.hostname));
};

// הצפנת התוכן לפי RFC 8291
export function encryptPayload(payload, p256dh, auth) {
  const uaPub = unb64u(p256dh), secret = unb64u(auth);
  if (uaPub.length !== 65 || secret.length < 16) throw new Error('מפתחות המנוי לא תקינים');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), shared = ecdh.computeSecret(uaPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = 65;
  return Buffer.concat([head, asPub, ct]);
}

export async function register(ctx) {
  const { r, err, need, can, db, kvGet, kvSet, bus } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS push_subs(endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ua TEXT, origin TEXT, at INTEGER, last_at INTEGER, last_ok INTEGER, last_status INTEGER, last_err TEXT)`);

  // ---- מפתחות VAPID (נוצרים פעם אחת) ----
  let V = kvGet('vapid');
  if (!V || !V.d) {
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const j = privateKey.export({ format: 'jwk' }); V = { d: j.d, x: j.x, y: j.y, at: Date.now() }; kvSet('vapid', V);
  }
  const vKey = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: V.d, x: V.x, y: V.y }, format: 'jwk' });
  const vPub = b64u(Buffer.concat([Buffer.from([4]), unb64u(V.x), unb64u(V.y)]));
  const subject = (origin) => {
    if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
    const u = (process.env.PUBLIC_URL || '').replace(/\/$/, '') || origin || '';
    return /^https:\/\/[^/]+\.[^/]+/.test(u) && !/localhost|127\.0\.0\.1/.test(u) ? u : 'mailto:push@hesbon-boker.app';
  };
  const jwt = (aud, sub) => {
    const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }));
    const sig = crypto.sign('sha256', Buffer.from(h + '.' + p), { key: vKey, dsaEncoding: 'ieee-p1363' });
    return h + '.' + p + '.' + b64u(sig);
  };

  const mark = db.prepare('UPDATE push_subs SET last_at=?, last_ok=?, last_status=?, last_err=? WHERE endpoint=?');
  // שליחה למכשיר אחד; ניסיון חוזר על תקלת רשת / עומס (עד 3 פעמים)
  async function sendOne(s, msg, tries = 3) {
    let status = 0, error = '';
    for (let i = 0; i < tries; i++) {
      try {
        const body = encryptPayload(JSON.stringify(msg), s.p256dh, s.auth);
        const res = await fetch(s.endpoint, {
          method: 'POST', body, signal: AbortSignal.timeout(15000),
          headers: { Authorization: `vapid t=${jwt(new URL(s.endpoint).origin, subject(s.origin))}, k=${vPub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high', ...(msg.tag ? { Topic: String(msg.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}) },
        });
        status = res.status; error = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 200);
        if (res.ok) break;
        if (status === 404 || status === 410) { db.prepare(`DELETE FROM ${s._t === 'cpush' ? 'cpush' : 'push_subs'} WHERE endpoint=?`).run(s.endpoint); return { ok: false, status, error: 'המנוי בוטל במכשיר — יש להפעיל שוב את ההתראות', gone: true }; }
        if (status !== 429 && status < 500) break; // שגיאה קבועה (למשל מפתח לא תקין) — לא מנסים שוב
      } catch (e) { status = 0; error = e.name === 'TimeoutError' ? 'אין תשובה משירות ההתראות' : String(e.message || e).slice(0, 200); }
      await new Promise(f => setTimeout(f, 1500 * (i + 1)));
    }
    const ok = status >= 200 && status < 300;
    try { if (s._t === 'cpush') db.prepare('UPDATE cpush SET last_at=?, last_ok=?, last_status=?, last_err=? WHERE endpoint=?').run(Date.now(), ok ? 1 : 0, status, error, s.endpoint); else mark.run(Date.now(), ok ? 1 : 0, status, error, s.endpoint); } catch { /* */ }
    return { ok, status, error };
  }
  const financeSubs = () => db.prepare(`SELECT p.* FROM push_subs p JOIN users u ON u.id = p.user_id WHERE (u.disabled IS NULL OR u.disabled = 0) AND u.role IN ('owner','manager')`).all();
  const sendAll = (msg, list = financeSubs()) => Promise.all(list.map(s => sendOne(s, msg)));

  // ---- פעולה של גובה נשמרה (אחרי COMMIT) → התראה מיידית ----
  let evQ = null; // טבלת cev נוצרת ב-coll-link.js
  const evMsg = (x) => ({
    title: `${x.n || 'לקוח'} · ${x.c}`, body: `${hhIL(x.at)} | ${x.text}${x.date ? ` (דף ${dmy(x.date)})` : ''}`,
    url: `/#/acc/${encodeURIComponent(x.work)}?hl=${encodeURIComponent(x.key)}&ev=${x.id}`, tag: 'cev' + x.id, ev: x.id, kind: x.kind,
  });
  bus.on('change', (e) => {
    if (!e || e.col !== 'cev') return;
    let x; try { x = (evQ || (evQ = db.prepare('SELECT * FROM cev WHERE id=?'))).get(+e.id); } catch { return; }
    if (!x || (x.seen && x.kind !== 'time') || x.kind === 'approve' || x.kind === 'reject') return; // רק פעולות של גובים (לא האישורים שלי)
    const list = financeSubs(); if (!list.length) return;
    sendAll(evMsg(x), list).catch(() => { /* */ });
  });

  // ---- התראות לגובים (מהקישור האישי שלהם, בלי כניסה) ----
  db.exec(`CREATE TABLE IF NOT EXISTS cpush(endpoint TEXT PRIMARY KEY, ck TEXT NOT NULL, c TEXT, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ua TEXT, at INTEGER, last_at INTEGER, last_ok INTEGER, last_status INTEGER, last_err TEXT)`);
  ctx.pushToCollector = (ck, msg) => { const list = db.prepare('SELECT * FROM cpush WHERE ck=?').all(ck).map(x => ({ ...x, _t: 'cpush' })); return list.length ? sendAll(msg, list) : Promise.resolve([]); };
  const collOfTok = (tok) => { const L = ctx.getDoc('clinks', String(tok || '')); if (!L || L.deleted || !L.data || L.data.off) throw err(404, 'הקישור לא תקף'); return { c: L.data.c, ck: collKeyOf(L.data.c) }; };
  r.get('/api/public/push/key', () => ({ key: vPub }));
  r.post('/api/public/coll/:token/push/sub', (req, res, { params, body }) => {
    const { c, ck } = collOfTok(params.token); const s = body.sub || {}, k = s.keys || {};
    if (!okEndpoint(s.endpoint)) throw err(400, 'כתובת ההתראות של המכשיר לא מוכרת');
    if (unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length < 16) throw err(400, 'מפתחות ההתראות של המכשיר לא תקינים');
    db.prepare(`INSERT INTO cpush(endpoint,ck,c,p256dh,auth,ua,at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET ck=excluded.ck, c=excluded.c, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, at=excluded.at`).run(s.endpoint, ck, c, k.p256dh, k.auth, String(body.ua || '').slice(0, 200), Date.now());
    return { ok: true };
  });
  r.get('/api/public/coll/:token/push/status', (req, res, { params, q }) => { const { ck } = collOfTok(params.token); const me = db.prepare('SELECT * FROM cpush WHERE endpoint=? AND ck=?').get(q.get('endpoint') || '', ck); return { key: vPub, here: !!me, last: me && me.last_at ? { ok: !!me.last_ok, status: me.last_status } : null }; });
  r.post('/api/public/coll/:token/push/test', async (req, res, { params, body }) => {
    const { ck } = collOfTok(params.token); const list = db.prepare('SELECT * FROM cpush WHERE ck=? AND endpoint=?').all(ck, String(body.endpoint || '')).map(x => ({ ...x, _t: 'cpush' }));
    if (!list.length) throw err(400, 'ההתראות לא מופעלות במכשיר הזה');
    const out = await sendAll({ title: 'חשבון בוקר', body: 'ההתראות פועלות — כל עדכון בדף הגבייה שלך יגיע לכאן', url: '/coll.html?k=' + encodeURIComponent(params.token), tag: 'ctest' + Date.now() }, list);
    return { sent: out.filter(x => x.ok).length };
  });

  // ---- API למסך המנהל ----
  r.get('/api/push/key', (req, res, { user }) => { need(can.finance(user)); return { key: vPub }; });
  r.post('/api/push/sub', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לקבל התראות גובים');
    const s = body.sub || {}, k = s.keys || {};
    if (!okEndpoint(s.endpoint)) throw err(400, 'כתובת ההתראות של המכשיר לא מוכרת');
    if (unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length < 16) throw err(400, 'מפתחות ההתראות של המכשיר לא תקינים');
    const origin = (process.env.PUBLIC_URL || '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
    db.prepare(`INSERT INTO push_subs(endpoint,user_id,user_name,p256dh,auth,ua,origin,at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, user_name=excluded.user_name, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, origin=excluded.origin, at=excluded.at`)
      .run(s.endpoint, user.id, user.name || '', k.p256dh, k.auth, String(body.ua || '').slice(0, 200), origin, Date.now());
    return { ok: true };
  });
  r.post('/api/push/unsub', (req, res, { user, body }) => { need(can.finance(user)); db.prepare('DELETE FROM push_subs WHERE endpoint=? AND user_id=?').run(String(body.endpoint || ''), user.id); return { ok: true }; });
  r.get('/api/push/status', (req, res, { user, q }) => {
    need(can.finance(user));
    const ep = q.get('endpoint') || '';
    const me = ep ? db.prepare('SELECT * FROM push_subs WHERE endpoint=?').get(ep) : null;
    const n = db.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id=?').get(user.id).n;
    return { key: vPub, here: !!me, devices: n, last: me && me.last_at ? { at: me.last_at, hh: hhIL(me.last_at), ok: !!me.last_ok, status: me.last_status, error: me.last_err || '' } : null };
  });
  r.post('/api/push/test', async (req, res, { user, body }) => {
    need(can.finance(user));
    const ep = String(body.endpoint || '');
    const list = db.prepare('SELECT * FROM push_subs WHERE user_id=?' + (ep ? ' AND endpoint=?' : '')).all(...(ep ? [user.id, ep] : [user.id]));
    if (!list.length) throw err(400, 'ההתראות לא מופעלות במכשיר הזה — לחץ קודם ״הפעל התראות גובים בטלפון״');
    const t = Date.now();
    const out = await sendAll({ title: 'התראת ניסיון · חשבון בוקר', body: `${hhIL(t)} | ההתראות פועלות. כל דיווח של גובה יופיע כאן גם כשהתוכנה סגורה.`, url: '/#/today', tag: 'test' + t, test: true }, list);
    return { sent: out.filter(x => x.ok).length, total: out.length, results: out };
  });
}

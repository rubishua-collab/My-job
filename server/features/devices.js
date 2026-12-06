// ״מכשירים וכניסות״ (שלב 2): כניסה אישית לגובים — הזמנה בקישור, אישור מכשיר על ידי המנהל, ו״חובה להיכנס״ לפי גובה.
// ברירת המחדל לא משנה כלום: הקישורים שכבר נשלחו לגובים ממשיכים לעבוד בדיוק כמו קודם. רק כשהמנהל מסמן לגובה
// ״חובה להיכנס״ — דף הגבייה שלו נפתח רק אחרי כניסה עם שם משתמש וסיסמה, ממכשיר שהמנהל אישר.
// גובה שנרשם דרך הזמנה (dev_req) נכנס לתוכנה רק ממכשיר מאושר. מכשיר = עוגייה אקראית (cdev) בדפדפן של הגובה.
import crypto from 'node:crypto';
import { cleanColl, collKey } from '../../public/js/calc.js';
import { parseCookies } from '../http.js';
import { sha256 } from '../db.js';
import { createUser, hashPassword } from '../auth.js';
import { normPhone, phoneProblem, fmtPhone } from '../../public/js/phone.js';

const INVITE_H = 72;          // הזמנה תקפה 72 שעות
const TICKET_H = 24;          // כניסה אוטומטית אחרי אישור המכשיר — עד 24 שעות מהבקשה
const COOKIE_DAYS = 400;

export async function register(ctx) {
  const { r, err, need, can, db, now, logAudit, kvGet, kvSet, bus, SECURE, startSession } = ctx;
  db.exec(`
CREATE TABLE IF NOT EXISTS cdevices(id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, user_id TEXT NOT NULL, ck TEXT, c TEXT, ua TEXT, label TEXT,
  status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER, dec_by TEXT, dec_at INTEGER, last_seen INTEGER, last_ip TEXT, ticket INTEGER);
CREATE INDEX IF NOT EXISTS cdevices_tok ON cdevices(token_hash);
CREATE TABLE IF NOT EXISTS cinvites(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, ck TEXT, c TEXT, by TEXT, at INTEGER, expires INTEGER,
  used_at INTEGER, used_by TEXT, used_dev TEXT, off INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS clog(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, ck TEXT, c TEXT, username TEXT, dev TEXT, ok INTEGER, what TEXT, ip TEXT);`);
  try { db.exec('ALTER TABLE users ADD COLUMN dev_req INTEGER DEFAULT 0'); } catch { /* כבר קיים */ }

  const rnd = (n = 24) => crypto.randomBytes(n).toString('base64url');
  const ipOf = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
  const devCookie = (t) => `cdev=${t}; HttpOnly; Path=/; Max-Age=${COOKIE_DAYS * 86400}; SameSite=Lax${SECURE ? '; Secure' : ''}`;
  const sidCookie = (s) => `sid=${s.token}; HttpOnly; Path=/; Max-Age=${s.maxAge}; SameSite=Lax${SECURE ? '; Secure' : ''}`;
  const label = (ua) => {
    ua = String(ua || '');
    const os = /iPhone/.test(ua) ? 'אייפון' : /iPad/.test(ua) ? 'אייפד' : /Android/.test(ua) ? 'אנדרואיד' : /Windows/.test(ua) ? 'מחשב Windows' : /Mac OS/.test(ua) ? 'מק' : /Linux/.test(ua) ? 'מחשב Linux' : 'מכשיר';
    const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
    return os + (br ? ' · ' + br : '');
  };
  const ping = (id) => { try { bus.emit('change', { col: 'cdevices', id: String(id || '') }); } catch { /* */ } };
  const logC = (o) => { try { db.prepare('INSERT INTO clog(at,ck,c,username,dev,ok,what,ip) VALUES(?,?,?,?,?,?,?,?)').run(now(), o.ck || '', o.c || '', o.username || '', o.dev || '', o.ok ? 1 : 0, o.what || '', o.ip || ''); } catch { /* */ } };

  // ״חובה להיכנס״ לפי גובה (מפתח מנורמל) — נשמר ב-kv
  const ACC = () => kvGet('coll_access', { req: {} }) || { req: {} };
  const reqOn = (ck) => !!(ck && ACC().req?.[ck]?.on);
  const userRow = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
  const needDevice = (u) => !!u && u.role === 'collector' && (!!userRow(u.id)?.dev_req || reqOn(collKey(u.collector_name || '')));
  const devRow = (req, uid) => { const t = parseCookies(req).cdev; return t ? db.prepare('SELECT * FROM cdevices WHERE token_hash=? AND user_id=?').get(sha256(t), uid) : null; };
  const touch = (d, req) => { if (now() - (d.last_seen || 0) > 60e3) db.prepare('UPDATE cdevices SET last_seen=?, last_ip=? WHERE id=?').run(now(), ipOf(req), d.id); };
  const deviceOk = (req, u) => { const d = devRow(req, u.id); if (d && d.status === 'approved') { touch(d, req); return true; } return false; };

  // מכשיר של גובה: קיים / חדש (ממתין) — מחזיר את השורה ועוגייה לשליחה אם נוצרה עכשיו
  const ensureDevice = (req, u, what) => {
    const cookies = []; let t = parseCookies(req).cdev;
    if (!t || t.length < 20) { t = rnd(); cookies.push(devCookie(t)); }
    const ck = collKey(u.collector_name || ''), c = cleanColl(u.collector_name || '');
    let d = db.prepare('SELECT * FROM cdevices WHERE token_hash=? AND user_id=?').get(sha256(t), u.id);
    if (!d) {
      const id = 'dv' + rnd(9);
      db.prepare('INSERT INTO cdevices(id,token_hash,user_id,ck,c,ua,label,status,created_at,ticket,last_ip) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, sha256(t), u.id, ck, c, String(req.headers['user-agent'] || '').slice(0, 300), label(req.headers['user-agent']), 'pending', now(), now(), ipOf(req));
      d = db.prepare('SELECT * FROM cdevices WHERE id=?').get(id);
      logC({ ck, c, username: u.username, dev: d.label, ok: 0, what: what || 'מכשיר חדש — ממתין לאישור', ip: ipOf(req) });
      logAudit({ user: { id: u.id, name: u.name }, action: 'מכשיר חדש של גובה (ממתין לאישור)', item: c, note: d.label });
      ping(id);
    } else if (d.status === 'pending') db.prepare('UPDATE cdevices SET ticket=? WHERE id=?').run(now(), d.id);
    return { d, cookies };
  };

  // כניסה (/api/login) של גובה: מכשיר שלא אושר — לא נפתח חיבור; המכשיר נרשם ומחכה לאישור
  ctx.loginGates.push((u, req) => {
    if (u.role !== 'collector' || !needDevice(u)) return {};
    const { d, cookies } = ensureDevice(req, u);
    const base = { ck: collKey(u.collector_name || ''), c: cleanColl(u.collector_name || ''), username: u.username, dev: d.label, ip: ipOf(req) };
    if (d.status === 'approved') { touch(d, req); logC({ ...base, ok: 1, what: 'כניסה' }); return { cookies }; }
    if (d.status === 'blocked') { logC({ ...base, what: 'ניסיון כניסה ממכשיר חסום' }); return { block: true, status: 403, cookies, body: { error: 'המכשיר הזה נחסם על ידי המשרד. פנה למשרד.', blocked: true } }; }
    return { block: true, status: 403, cookies, body: { error: 'המכשיר הזה ממתין לאישור המנהל. ברגע שיאשר — תיכנס אוטומטית.', pending: true } };
  });

  const LOGIN_MSG = 'כדי לפתוח את דף הגבייה צריך להיכנס עם שם המשתמש והסיסמה שלך';
  const OPEN = new Set(['/api/logout', '/api/public/cdev']);
  ctx.guards.push((req, url, user) => {
    const p = url.pathname;
    // דף הגבייה (קישור של גובה): רק כשהמנהל סימן לגובה ״חובה להיכנס״
    const m = /^\/api\/public\/coll\/([^/]+)(\/.*)?$/.exec(p);
    if (m && m[2] !== '/manifest') {
      let L = null; try { L = ctx.getDoc('clinks', decodeURIComponent(m[1])); } catch { /* */ }
      const ck = L && L.data ? collKey(L.data.c) : '';
      if (ck && reqOn(ck) && !can.finance(user)) {
        const ok = user && user.role === 'collector' && collKey(user.collector_name || '') === ck && deviceOk(req, user);
        if (!ok) return { status: 401, body: { error: LOGIN_MSG, needLogin: true, c: cleanColl(L.data.c) } };
      }
    }
    // גובה מחובר ממכשיר שלא אושר / נחסם — החיבור לא תקף (חסימה מנתקת מיד)
    if (user && user.role === 'collector' && !OPEN.has(p) && !p.startsWith('/api/public/') && needDevice(user) && !deviceOk(req, user))
      return { status: 401, body: { error: 'המכשיר הזה לא מאושר. היכנס שוב או פנה למשרד.', needLogin: true } };
    return null;
  });

  // מצב המכשיר הזה (מסך ״ממתין לאישור״) — אחרי אישור המנהל נפתח חיבור אוטומטית (אם הבקשה מ-24 השעות האחרונות)
  r.get('/api/public/cdev', (req, res) => {
    const t = parseCookies(req).cdev; if (!t) return { status: 'none' };
    const rows = db.prepare('SELECT * FROM cdevices WHERE token_hash=? ORDER BY ticket DESC, created_at DESC').all(sha256(t));
    if (!rows.length) return { status: 'none' };
    const d = rows.find(x => x.ticket && now() - x.ticket < TICKET_H * 36e5) || rows[0];
    const u = userRow(d.user_id);
    if (!u || u.disabled) return { status: 'blocked', c: d.c };
    const go = goUrl(d.c);
    if (d.status === 'approved' && d.ticket && now() - d.ticket < TICKET_H * 36e5) {
      db.prepare('UPDATE cdevices SET ticket=NULL WHERE id=?').run(d.id); touch(d, req);
      const s = startSession(u, req.headers['user-agent']);
      logC({ ck: d.ck, c: d.c, username: u.username, dev: d.label, ok: 1, what: 'כניסה אחרי אישור המכשיר', ip: ipOf(req) });
      logAudit({ user: { id: u.id, name: u.name }, action: 'כניסה' });
      return ctx.send(res, 200, { status: 'approved', c: d.c, go, username: u.username }, { 'Set-Cookie': [sidCookie(s)] });
    }
    return { status: d.status, c: d.c, go, username: u.username, label: d.label };
  });
  const goUrl = (c) => { try { return '/coll.html?k=' + encodeURIComponent(ctx.collPermFor(c)); } catch { return '/'; } };

  // ---- הזמנה ----
  const inviteBy = (tok) => {
    const row = db.prepare('SELECT * FROM cinvites WHERE token_hash=?').get(sha256(String(tok || '')));
    if (!row || row.off) throw err(404, 'קישור ההזמנה לא תקף. בקש מהמשרד קישור חדש.');
    return row;
  };
  const collUser = (ck) => db.prepare("SELECT * FROM users WHERE role='collector' AND disabled=0").all().find(u => collKey(u.collector_name || '') === ck) || null;
  const baseUrl = (req) => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;

  // קישור הרשמה אישי (״שלח הזמנה להרשמה״) — אותו מנגנון לכרטיס קיים ולגובה שנוסף עכשיו
  const makeInvite = (req, user, c0) => {
    const c = cleanColl(c0), ck = collKey(c); if (!ck) throw err(400, 'חסר שם גובה');
    const names = ctx.collAllNames ? ctx.collAllNames() : new Map();
    if (!names.has(ck) && !collUser(ck)) throw err(400, 'הגובה לא נמצא ברשימת הגובים');
    const tok = rnd(), id = 'ci' + rnd(8), exp = now() + INVITE_H * 36e5;
    db.prepare('INSERT INTO cinvites(id,token_hash,ck,c,by,at,expires) VALUES(?,?,?,?,?,?,?)').run(id, sha256(tok), ck, names.get(ck) || c, user.name, now(), exp);
    logAudit({ user, action: 'הזמנת גובה לכניסה אישית', item: names.get(ck) || c });
    const ex = collUser(ck); ping(ck);
    return { url: baseUrl(req) + '/join.html#' + tok, expires: exp, c: names.get(ck) || c, ck, existing: ex ? ex.username : '' };
  };
  r.post('/api/cinvites', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להזמין גובה');
    return makeInvite(req, user, body.c);
  });

  // ״＋ הוסף גובה חדש״ (מנהל בלבד): שם + טלפון → נשמר ברשימת הגובים הקיימת (settings/coll) עם המספר, ואם ביקשו — קישור הרשמה.
  // מספר שכבר שייך לגובה (05… / ‎+972… / רווחים ומקפים — אותו מספר) או שם שכבר קיים: לא יוצרים כפילות, מחזירים את הכרטיס הקיים.
  const SYS_NAMES = new Set(['—', 'ללא גובה']);
  r.post('/api/collectors/create', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להוסיף גובה');
    const c = cleanColl(body.name), ck = collKey(c);
    if (!ck || c.length > 40 || SYS_NAMES.has(c)) throw err(400, 'כתוב את שם הגובה');
    const raw = String(body.phone || '').trim(), bad = phoneProblem(raw);
    if (bad) throw err(400, bad === 'אין מספר טלפון' ? 'כתוב מספר נייד, למשל 050-1234567' : bad + ' — כתוב מספר נייד, למשל 050-1234567');
    const ph = normPhone(raw);
    const dup = (opId) => ctx.once(opId, user, () => {
      const d = ctx.getDoc('settings', 'coll'), S = { ...(d && d.data || {}) }, phones = { ...(S.phones || {}) };
      const names = ctx.collAllNames ? ctx.collAllNames() : new Map();
      const byPhone = Object.entries(phones).find(([k, v]) => v && normPhone(v) === ph && (names.has(k) || collUser(k)));
      if (byPhone) { const nm = names.get(byPhone[0]) || cleanColl(collUser(byPhone[0])?.collector_name || ''); const e = err(409, `המספר ${fmtPhone(ph)} כבר שייך לגובה ${nm}`); e.extra = { exists: nm, ck: byPhone[0], why: 'phone' }; throw e; }
      if (names.has(ck) || collUser(ck)) { const nm = names.get(ck) || c; const e = err(409, `הגובה ${nm} כבר קיים ברשימה`); e.extra = { exists: nm, ck, why: 'name' }; throw e; }
      phones[ck] = ph;
      ctx.putDoc('settings', 'coll', { ...S, phones, coll: (S.coll || []).filter(x => collKey(x) !== ck).concat([c]), off: (S.off || []).filter(x => collKey(x) !== ck), del: (S.del || []).filter(x => collKey(x) !== ck), at: Date.now() }, { user, action: 'הוספת גובה', note: c + ' · ' + ph });
      logAudit({ user, action: 'הוספת גובה חדש (מכשירים וכניסות)', col: 'settings', doc_id: 'coll', item: c, after: { phone: ph } });
      return { ok: true, name: c, ck, phone: ph };
    });
    const out = dup(body.opId);
    if (body.invite) { out.invite = makeInvite(req, user, out.name); }
    ping(out.ck);
    return out;
  });

  r.get('/api/public/cjoin/:tok', (req, res, { params }) => {
    const row = inviteBy(params.tok);
    const t = parseCookies(req).cdev;
    if (row.used_at) {
      if (t && row.used_dev === sha256(t)) return { used: true, c: row.c };
      throw err(410, 'קישור ההזמנה כבר נוצל. אם צריך — בקש מהמשרד קישור חדש.');
    }
    if (row.expires < now()) throw err(410, 'תוקף קישור ההזמנה פג. בקש מהמשרד קישור חדש.');
    const ex = collUser(row.ck);
    return { c: row.c, existing: ex ? { username: ex.username, name: ex.name } : null, expires: row.expires };
  });

  const joinTries = new Map();
  r.post('/api/public/cjoin/:tok', (req, res, { params, body }) => {
    const ip = ipOf(req), a = joinTries.get(ip) || { n: 0, t: 0 };
    if (a.n >= 12 && now() - a.t < 10 * 60e3) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות');
    joinTries.set(ip, { n: a.n + 1, t: now() });
    const row = inviteBy(params.tok);
    const t0 = parseCookies(req).cdev;
    if (row.used_at && !(t0 && row.used_dev === sha256(t0))) throw err(410, 'קישור ההזמנה כבר נוצל. אם צריך — בקש מהמשרד קישור חדש.');
    if (!row.used_at && row.expires < now()) throw err(410, 'תוקף קישור ההזמנה פג. בקש מהמשרד קישור חדש.');
    let u;
    if (row.used_at) u = userRow(row.used_by); // לחיצה חוזרת מאותו מכשיר — בלי ליצור שוב
    else {
      const pw = String(body.password || '');
      if (pw.length < 8) throw err(400, 'סיסמה של 8 תווים לפחות');
      if (body.password2 !== undefined && body.password2 !== pw) throw err(400, 'שתי הסיסמאות לא זהות');
      const ex = collUser(row.ck);
      if (ex) { // לגובה כבר יש משתמש: ההזמנה קובעת סיסמה חדשה ומוסיפה את המכשיר הזה (ממתין לאישור)
        db.prepare('UPDATE users SET pass_hash=?, dev_req=1 WHERE id=?').run(hashPassword(pw), ex.id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(ex.id);
        u = userRow(ex.id);
      } else {
        const username = String(body.username || '').trim().toLowerCase();
        if (!/^[^\s]{3,30}$/.test(username)) throw err(400, 'שם משתמש: 3 עד 30 תווים, בלי רווחים');
        if (db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) throw err(409, 'שם המשתמש הזה כבר תפוס — בחר שם אחר');
        const nu = createUser({ username, name: String(body.name || '').trim().slice(0, 40) || row.c, role: 'collector', collector_name: row.c, password: pw });
        db.prepare('UPDATE users SET dev_req=1 WHERE id=?').run(nu.id);
        u = userRow(nu.id);
      }
    }
    const { d, cookies } = ensureDevice(req, u, 'הרשמה מהזמנה — מכשיר ממתין לאישור');
    if (!row.used_at) {
      const devTok = (cookies[0] || '').match(/^cdev=([^;]+)/)?.[1] || t0;
      db.prepare('UPDATE cinvites SET used_at=?, used_by=?, used_dev=? WHERE id=?').run(now(), u.id, sha256(devTok), row.id);
      logAudit({ user: { id: u.id, name: u.name }, action: 'גובה נרשם מהזמנה', item: row.c, note: u.username + ' · ' + d.label });
      ping(d.id);
    }
    const hdr = cookies.length ? { 'Set-Cookie': cookies } : {};
    if (d.status === 'approved') { // מכשיר שכבר אושר (למשל איפוס סיסמה מאותו טלפון) — נכנסים מיד
      db.prepare('UPDATE cdevices SET ticket=NULL WHERE id=?').run(d.id);
      const s = startSession(u, req.headers['user-agent']);
      return ctx.send(res, 200, { status: 'approved', c: row.c, go: goUrl(row.c), username: u.username }, { 'Set-Cookie': [...cookies, sidCookie(s)] });
    }
    return ctx.send(res, 200, { status: d.status, c: row.c, username: u.username, label: d.label }, hdr);
  });

  // ---- מסך המנהל ----
  const pubDev = (d) => ({ id: d.id, c: d.c, ck: d.ck, user_id: d.user_id, username: d.username, name: d.uname, label: d.label, ua: d.ua, status: d.status, created: d.created_at, decBy: d.dec_by, decAt: d.dec_at, lastSeen: d.last_seen, ip: d.last_ip });
  const allDevs = () => db.prepare('SELECT d.*, u.username, u.name uname FROM cdevices d LEFT JOIN users u ON u.id=d.user_id ORDER BY d.created_at DESC').all().map(pubDev);
  ctx.devPending = () => allDevs().filter(d => d.status === 'pending');

  r.get('/api/devices', (req, res, { user }) => {
    need(can.finance(user));
    const names = ctx.collAllNames ? ctx.collAllNames() : new Map();
    const acc = ACC().req || {};
    const users = db.prepare("SELECT * FROM users WHERE role='collector'").all();
    const devs = allDevs();
    const inv = db.prepare('SELECT * FROM cinvites WHERE used_at IS NULL AND off=0 AND expires>? ORDER BY at DESC').all(now());
    const keys = new Map(names);
    for (const u of users) { const k = collKey(u.collector_name || ''); if (k && !keys.has(k)) keys.set(k, cleanColl(u.collector_name)); }
    for (const k of Object.keys(acc)) if (!keys.has(k) && acc[k]?.c) keys.set(k, acc[k].c);
    const rows = [...keys].map(([ck, c]) => {
      const ds = devs.filter(d => d.ck === ck);
      return { c, ck, on: !!acc[ck]?.on, onBy: acc[ck]?.by || '', onAt: acc[ck]?.at || 0, off: ctx.collIsOff ? ctx.collIsOff(c) : false,
        users: users.filter(u => collKey(u.collector_name || '') === ck).map(u => ({ id: u.id, username: u.username, name: u.name, disabled: !!u.disabled, devReq: !!u.dev_req })),
        devices: ds, approved: ds.filter(d => d.status === 'approved').length, pending: ds.filter(d => d.status === 'pending').length,
        invites: inv.filter(i => i.ck === ck).map(i => ({ id: i.id, at: i.at, expires: i.expires, by: i.by })) };
    }).sort((a, b) => (b.pending - a.pending) || (+b.on - +a.on) || ((b.users.length > 0) - (a.users.length > 0)) || (+a.off - +b.off) || a.c.localeCompare(b.c, 'he'));
    const log = db.prepare('SELECT * FROM clog ORDER BY id DESC LIMIT 80').all();
    return { rows, pending: devs.filter(d => d.status === 'pending'), log };
  });

  r.post('/api/devices/:id/decide', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לאשר מכשיר');
    const d = db.prepare('SELECT * FROM cdevices WHERE id=?').get(params.id); if (!d) throw err(404, 'המכשיר לא נמצא');
    const st = body.approve ? 'approved' : 'blocked';
    if (d.status !== st) {
      db.prepare('UPDATE cdevices SET status=?, dec_by=?, dec_at=? WHERE id=?').run(st, user.name, now(), d.id);
      const u = userRow(d.user_id);
      logC({ ck: d.ck, c: d.c, username: u?.username, dev: d.label, ok: body.approve ? 1 : 0, what: (body.approve ? 'המכשיר אושר' : 'המכשיר נחסם') + ' · ' + user.name });
      logAudit({ user, action: body.approve ? 'אישור מכשיר של גובה' : 'חסימת מכשיר של גובה', item: d.c, note: (u?.username || '') + ' · ' + d.label, before: { status: d.status }, after: { status: st } });
      ping(d.id);
    }
    return { ok: true, status: st };
  });

  r.post('/api/coll-access', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לשנות את הגישה של גובה');
    const c = cleanColl(body.c), ck = collKey(c); if (!ck) throw err(400, 'חסר שם גובה');
    const A = ACC(); A.req = { ...(A.req || {}) };
    const before = !!A.req[ck]?.on, on = !!body.on;
    A.req[ck] = { on, c, by: user.name, at: now() }; kvSet('coll_access', A);
    if (before !== on) {
      logAudit({ user, action: on ? 'גובה: חובה להיכנס לדף הגבייה' : 'גובה: דף הגבייה נפתח מהקישור בלי כניסה', item: c, before: { on: before }, after: { on } });
      logC({ ck, c, ok: 1, what: (on ? 'הופעלה חובת כניסה' : 'בוטלה חובת כניסה') + ' · ' + user.name });
      ping(ck);
    }
    const approved = db.prepare("SELECT COUNT(*) n FROM cdevices WHERE ck=? AND status='approved'").get(ck).n;
    return { ok: true, on, approved };
  });
}

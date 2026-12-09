// ליבת השרת: ניתוב, קבצים סטטיים, זיהוי משתמש לפי עוגייה, בדיקת הרשאות בכל קריאה,
// מניעת רישום כפול (מפתח חד-פעמי לכל פעולה) ועטיפת פעולה עסקית: טרנזקציה אחת + יומן ביקורת + התראה אחת לפעולה.
import fs from 'node:fs';
import path from 'node:path';
import { err, HttpError, sha256 } from './util.js';
import { tx } from './db.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon' };

export const SESSION_IDLE = 14 * 864e5;
// נעילת חיבור אחרי חוסר פעילות של המשתמש (לא נספרים עדכוני רקע של הדפדפן)
export const IDLE_LOCK = Number(process.env.IDLE_LOCK_HOURS || 8) * 3600e3;
export const REAUTH_WINDOW = Number(process.env.REAUTH_SECONDS || 300) * 1000;

export function makeCore({ db, publicDir }) {
  const routes = [];
  const add = (method, pattern, handler, opts = {}) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    routes.push({ method, re, keys, handler, opts });
  };
  const r = { get: (p, h, o) => add('GET', p, h, o), post: (p, h, o) => add('POST', p, h, o) };

  const kvGet = (k) => { const x = db.prepare('SELECT v FROM kv WHERE k=?').get(k); return x ? JSON.parse(x.v) : null; };
  const kvSet = (k, v) => db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v));

  // ---------- משתמש מחובר ----------
  function sessionOf(req) {
    const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,})/.exec(req.headers.cookie || '');
    if (!m) return null;
    const s = db.prepare('SELECT * FROM sessions WHERE id=?').get(sha256(m[1]));
    if (!s) return null;
    const now = Date.now();
    if (now - s.last_at > SESSION_IDLE || now - (s.active_at || s.last_at) > IDLE_LOCK) {
      db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
      const u0 = db.prepare('SELECT id, name FROM users WHERE id=?').get(s.user_id);
      auditPlain({ user: u0, ip: s.ip, ua: s.ua }, 'ניתוק אוטומטי אחרי חוסר פעילות', { entity: 'session' });
      return null;
    }
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id);
    if (!u || !u.active) { db.prepare('DELETE FROM sessions WHERE user_id=?').run(s.user_id); return null; }
    if (now - s.last_at > 60e3) db.prepare('UPDATE sessions SET last_at=? WHERE id=?').run(now, s.id);
    if (now - (s.seen_at || 0) > 15e3) { db.prepare('UPDATE sessions SET seen_at=? WHERE id=?').run(now, s.id); s.seen_at = now; }
    return { s, u };
  }

  const isOwner = (u) => u && u.role === 'owner';
  const canWrite = (u) => u && (u.role === 'owner' || (u.role === 'partner' && u.secondary_admin === 1));
  const need = (ok, msg = 'אין לך הרשאה לפעולה הזו') => { if (!ok) throw err(403, msg); };

  // ---------- פעולה עסקית ----------
  // fn(c) רץ בתוך טרנזקציה. c.audit() רושם שינוי ביומן הביקורת; c.event() מתאר את הפעולה כולה להתראה אחת.
  const afterCommit = [];
  const onCommit = (f) => afterCommit.push(f);
  // בדיקות שרצות אחרי כל פעולה שנשמרה (למשל התראת מלאי נמוך), מחוץ לטרנזקציה
  const afterAct = [];
  const onAfterAct = (f) => afterAct.push(f);
  // ctx.approval = { by, name, requestId } כשהפעולה מבוצעת אחרי אישור המנהל הראשי לבקשה של השותף
  const hooks = {};
  function makeC(ctx, sink) {
    const { user } = ctx;
    return {
      ...ctx,
      audit: (a) => {
        db.prepare('INSERT INTO audit(at,user_id,user_name,action,entity,entity_id,before,after,ip,ua,request_id,approved_by,approved_name,customer_id,link) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(Date.now(), user.id, user.name, a.action, a.entity || null, a.id ?? null, a.before ? JSON.stringify(a.before) : null, a.after ? JSON.stringify(a.after) : null, ctx.ip, ctx.ua,
            ctx.approval?.requestId ?? null, ctx.approval?.by ?? null, ctx.approval?.name ?? null, a.customerId ?? null, a.link ?? null);
      },
      event: (e) => { sink.ev = e; },
    };
  }
  function act(spec, fn) {
    const handler = (ctx) => {
      const { user } = ctx;
      need(spec.owner ? isOwner(user) : canWrite(user), spec.owner ? 'הפעולה הזו שמורה למנהל הראשי' : 'יש לך הרשאת צפייה בלבד. המנהל הראשי יכול להפוך אותך לאדמין משני.');
      // שותף (אדמין משני בפיקוח): שום שינוי לא נכנס לחשבון לפני אישור המנהל הראשי — נשמרת בקשה
      // direct: פעולה שהשותף מבצע מיד (למשל קבלת תשלום אמיתית או הצעת ניתוב שממתינה לאישור במנגנון משלה)
      const direct = typeof spec.direct === 'function' ? spec.direct(ctx) : !!spec.direct;
      if (!isOwner(user) && !ctx.approval && !direct) {
        if (!hooks.submit) throw err(403, 'שינויים של השותף דורשים אישור של המנהל הראשי');
        return hooks.submit(ctx, handler);
      }
      if (spec.reauth) needReauth(ctx);
      const sink = {};
      const out = tx(db, () => {
        const res = fn(makeC(ctx, sink));
        if (ctx.idemKey) db.prepare('INSERT OR IGNORE INTO idem(key,user_id,status,body,at) VALUES(?,?,?,?,?)').run(ctx.idemKey, user.id, 200, JSON.stringify(res ?? { ok: true }), Date.now());
        return res;
      });
      for (const f of afterAct) { try { f(); } catch (e) { console.error(e); } }
      return out;
    };
    handler.__fn = fn; handler.__spec = spec;
    return handler;
  }
  const findRoute = (method, pathname) => routes.find(x => x.method === method && x.re.test(pathname));
  const routeParams = (route, pathname) => { const m = route.re.exec(pathname); return Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])); };

  function needReauth(ctx) {
    const s = ctx.session;
    if (!s || Date.now() - (s.reauth_at || 0) > REAUTH_WINDOW) throw err(403, 'נדרש אימות חוזר: נשלח אליך קוד בדוא״ל', { reauth: true });
  }

  function auditPlain(ctx, action, extra = {}) {
    db.prepare('INSERT INTO audit(at,user_id,user_name,action,entity,entity_id,before,after,ip,ua,request_id,approved_by,approved_name,customer_id,link) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(Date.now(), ctx.user?.id ?? extra.userId ?? null, ctx.user?.name ?? extra.userName ?? null, action, extra.entity || null, extra.id ?? null,
        extra.before ? JSON.stringify(extra.before) : null, extra.after ? JSON.stringify(extra.after) : null, ctx.ip || null, ctx.ua || null,
        extra.requestId ?? null, extra.approvedBy ?? null, extra.approvedName ?? null, extra.customerId ?? null, extra.link ?? null);
  }
  // תיעוד צפייה (כרטיס לקוח, חשבון היסטורי, קבלה): פעם אחת לכל חיבור ורשומה בכל 10 דקות
  const viewed = new Map();
  function auditView(ctx, action, extra = {}) {
    const k = `${ctx.session?.id}:${action}:${extra.entity}:${extra.id}`;
    if (Date.now() - (viewed.get(k) || 0) < 10 * 60e3) return;
    viewed.set(k, Date.now()); if (viewed.size > 5000) viewed.clear();
    auditPlain(ctx, action, extra);
  }

  // ---------- טיפול בבקשה ----------
  async function readBody(req, limit, keepRaw) {
    const chunks = []; let n = 0;
    for await (const ch of req) { n += ch.length; if (n > limit) throw err(413, 'הקובץ או הבקשה גדולים מדי'); chunks.push(ch); }
    if (!n) return keepRaw ? [{}, ''] : {};
    const text = Buffer.concat(chunks).toString('utf8');
    let out; try { out = JSON.parse(text); } catch { throw err(400, 'בקשה לא תקינה'); }
    return keepRaw ? [out, text] : out;
  }

  const secure = (req) => req.headers['x-forwarded-proto'] === 'https' || /^https:/.test(process.env.PUBLIC_URL || '');
  function headers(res, req, type) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(), microphone=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (secure(req)) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (type) res.setHeader('Content-Type', type);
  }
  const json = (res, req, status, obj) => { headers(res, req, 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.writeHead(status); res.end(JSON.stringify(obj)); };

  function serveStatic(req, res, pathname) {
    // קישורי הפעלה מהדוא״ל (/join/<קישור>) ודף ״קיבלתי הזמנה״ (/activate) — מעטפת האפליקציה, שממירה אותם לניתוב הפנימי
    let p = pathname === '/' || /^\/(join\/[A-Za-z0-9_-]{1,80}|activate)\/?$/.test(pathname) ? '/index.html' : pathname;
    try { p = decodeURIComponent(p); } catch { /* */ }
    const file = path.normalize(path.join(publicDir, p));
    if (!file.startsWith(publicDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { headers(res, req, 'text/plain; charset=utf-8'); res.writeHead(404); return res.end('לא נמצא'); }
    headers(res, req, MIME[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', /\.(woff2|png)$/.test(file) ? 'public, max-age=604800' : 'no-cache');
    if (p === '/sw.js') res.setHeader('Service-Worker-Allowed', '/');
    res.writeHead(200); fs.createReadStream(file).pipe(res);
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const ua = String(req.headers['user-agent'] || '').slice(0, 200);
    if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url.pathname);
    try {
      const route = routes.find(x => x.method === req.method && x.re.test(url.pathname));
      if (!route) throw err(404, 'לא נמצא');
      // הגנה מבקשות מאתרים אחרים: כל שינוי חייב כותרת מיוחדת שדפדפן לא שולח מאתר זר
      // (חריג יחיד: דיווחי מסירה חתומים מספק הדיוור — נבדקים בחתימה קריפטוגרפית במקום הכותרת)
      if (req.method !== 'GET' && req.headers['x-req'] !== '1' && !route.opts.csrfFree) throw err(403, 'בקשה נחסמה');
      const m = route.re.exec(url.pathname);
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const sess = sessionOf(req);
      if (sess && req.method !== 'GET' && !(route.opts.presence)) { db.prepare('UPDATE sessions SET active_at=? WHERE id=?').run(Date.now(), sess.s.id); sess.s.active_at = Date.now(); }
      const ctx = { req, res, ip, ua, params, q: url.searchParams, session: sess?.s || null, user: sess?.u || null, secure: secure(req) };
      if (!route.opts.public) {
        if (!ctx.user) throw err(401, 'יש להתחבר');
        if (ctx.session.stage !== 'full') throw err(401, 'יש להתחבר');
      }
      if (req.method === 'GET') ctx.body = {};
      else if (route.opts.raw) [ctx.body, ctx.rawBody] = await readBody(req, route.opts.limit || 256 * 1024, true);
      else ctx.body = await readBody(req, route.opts.limit || 256 * 1024);
      const key = req.headers['idempotency-key'];
      if (key && req.method === 'POST') {
        ctx.idemKey = sha256((ctx.user?.id || 'anon') + ':' + String(key).slice(0, 100));
        const prev = db.prepare('SELECT * FROM idem WHERE key=?').get(ctx.idemKey);
        if (prev) return json(res, req, prev.status, { ...JSON.parse(prev.body), replayed: true });
      }
      const out = await route.handler(ctx);
      if (out && out.__raw) return out.__raw(res, (t) => headers(res, req, t));
      if (ctx.idemKey) db.prepare('INSERT OR IGNORE INTO idem(key,user_id,status,body,at) VALUES(?,?,?,?,?)').run(ctx.idemKey, ctx.user?.id || null, 200, JSON.stringify(out ?? { ok: true }), Date.now());
      return json(res, req, 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return json(res, req, e.status, { error: e.message, ...e.extra });
      if (/נעולה|לא מאוזנת|UNIQUE/.test(String(e.message))) { console.error(e); return json(res, req, 409, { error: /UNIQUE/.test(e.message) ? 'הרשומה כבר קיימת (ייתכן שנשמרה כבר)' : e.message }); }
      console.error(e);
      return json(res, req, 500, { error: 'שגיאה בשרת. הפעולה לא נשמרה.' });
    }
  }

  return { r, handle, act, need, isOwner, canWrite, needReauth, auditPlain, auditView, kvGet, kvSet, onCommit, onAfterAct, secure, hooks, makeC, findRoute, routeParams, afterActHooks: afterAct };
}

// ״אבטחת כניסה״ (שלב 3): קוד אימות מתחלף (6 ספרות, כל 30 שניות) בנוסף לסיסמה — לבעלים ולמנהלים, לפי בחירה של כל משתמש.
// תקן TOTP (RFC 6238) — עובד עם Google Authenticator / Microsoft Authenticator / ״סיסמאות״ באייפון. בלי שירות חיצוני.
// 8 קודי גיבוי חד-פעמיים לאובדן הטלפון. בעל התוכנה יכול לבטל את הקוד למנהל אחר. חירום לבעל התוכנה: TOTP_RESET_USER=<שם משתמש> בהפעלה.
import crypto from 'node:crypto';
import { sha256 } from '../db.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = (buf) => { let bits = 0, v = 0, out = ''; for (const x of buf) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
const b32dec = (s) => { let bits = 0, v = 0; const out = []; for (const ch of String(s).replace(/[\s=]/g, '').toUpperCase()) { const i = B32.indexOf(ch); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
export function hotp(secret, counter) {
  const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(c).digest();
  const o = h[h.length - 1] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
export const totpNow = (secret, t = Date.now()) => hotp(secret, Math.floor(t / 30000));
// מחזיר את מספר הצעד שהתאים (חלון של ±30 שניות), או null
function matchStep(secret, code, t = Date.now()) {
  const s = Math.floor(t / 30000); code = String(code || '').replace(/\D/g, '');
  if (code.length !== 6) return null;
  for (const d of [0, -1, 1]) { const a = Buffer.from(hotp(secret, s + d)), b = Buffer.from(code); if (crypto.timingSafeEqual(a, b)) return s + d; }
  return null;
}

export async function register(ctx) {
  const { r, err, need, can, db, now, logAudit } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS user_totp(user_id TEXT PRIMARY KEY, secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER, enabled_at INTEGER, last_step INTEGER DEFAULT 0, recovery TEXT DEFAULT '[]');`);
  const row = (uid) => db.prepare('SELECT * FROM user_totp WHERE user_id=?').get(uid);
  const isMgr = (u) => u && (u.role === 'owner' || u.role === 'manager');
  const newRecovery = () => Array.from({ length: 8 }, () => { const x = crypto.randomBytes(5).toString('hex').toUpperCase(); return x.slice(0, 5) + '-' + x.slice(5); });
  const normRec = (s) => String(s || '').toUpperCase().replace(/[^0-9A-F]/g, '');

  if (process.env.TOTP_RESET_USER) { // חירום: ביטול הקוד למשתמש אחד מהשרת (למשל בעל התוכנה שאיבד טלפון וקודי גיבוי)
    const u = db.prepare('SELECT * FROM users WHERE username=?').get(String(process.env.TOTP_RESET_USER).trim().toLowerCase());
    if (u) { db.prepare('DELETE FROM user_totp WHERE user_id=?').run(u.id); logAudit({ user: { id: 'system', name: 'שרת' }, action: 'ביטול קוד אימות (חירום מהשרת)', item: u.username }); console.log('קוד האימות בוטל עבור', u.username); }
  }

  // בדיקת קוד: קוד מהאפליקציה (פעם אחת לכל צעד — אי אפשר להשתמש שוב באותו קוד) או קוד גיבוי (נמחק אחרי שימוש)
  const check = (uid, code) => {
    const x = row(uid); if (!x || !x.enabled) return { ok: true };
    const st = matchStep(x.secret, code);
    if (st != null && st > (x.last_step || 0)) { db.prepare('UPDATE user_totp SET last_step=? WHERE user_id=?').run(st, uid); return { ok: true, how: 'app' }; }
    const rc = normRec(code); const list = JSON.parse(x.recovery || '[]');
    if (rc.length === 10) { const h = sha256('rc:' + rc), i = list.indexOf(h); if (i >= 0) { list.splice(i, 1); db.prepare('UPDATE user_totp SET recovery=? WHERE user_id=?').run(JSON.stringify(list), uid); return { ok: true, how: 'recovery', left: list.length }; } }
    return { ok: false };
  };

  const fails = new Map(); // ניסיונות קוד שגויים לכל משתמש
  ctx.loginGates.push((u, req, body) => {
    if (!isMgr(u)) return {};
    const x = row(u.id); if (!x || !x.enabled) return {};
    const f = fails.get(u.id) || { n: 0, t: 0 };
    if (f.n >= 6 && now() - f.t < 10 * 60e3) return { block: true, status: 429, body: { error: 'יותר מדי קודים שגויים. נסה שוב בעוד כמה דקות', need2fa: true } };
    if (!body || !body.code) return { block: true, status: 401, body: { error: 'הכנס את הקוד בן 6 הספרות מאפליקציית האימות', need2fa: true } };
    const c = check(u.id, body.code);
    if (!c.ok) { fails.set(u.id, { n: f.n + 1, t: now() }); logAudit({ user: { id: u.id, name: u.name }, action: 'קוד אימות שגוי בכניסה' }); return { block: true, status: 401, body: { error: 'הקוד שגוי או שפג תוקפו. נסה את הקוד הנוכחי באפליקציה', need2fa: true } }; }
    fails.delete(u.id);
    if (c.how === 'recovery') logAudit({ user: { id: u.id, name: u.name }, action: 'כניסה עם קוד גיבוי', note: 'נשארו ' + c.left });
    return {};
  });

  r.get('/api/totp', (req, res, { user }) => {
    need(isMgr(user));
    const x = row(user.id);
    const out = { enabled: !!(x && x.enabled), enabledAt: x?.enabled_at || 0, recoveryLeft: x ? JSON.parse(x.recovery || '[]').length : 0 };
    if (can.users(user)) out.users = db.prepare("SELECT u.id, u.username, u.name, u.role, t.enabled FROM users u LEFT JOIN user_totp t ON t.user_id=u.id WHERE u.role IN ('owner','manager') AND u.disabled=0 ORDER BY u.role DESC, u.name").all().map(z => ({ ...z, enabled: !!z.enabled, me: z.id === user.id }));
    return out;
  });
  r.post('/api/totp/setup', (req, res, { user }) => {
    need(isMgr(user));
    const x = row(user.id); if (x && x.enabled) throw err(409, 'קוד האימות כבר פעיל');
    const secret = b32enc(crypto.randomBytes(20));
    db.prepare('INSERT INTO user_totp(user_id,secret,enabled,created_at) VALUES(?,?,0,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret, enabled=0, created_at=excluded.created_at, last_step=0').run(user.id, secret, now());
    const label = encodeURIComponent('יומן חשבון בוקר:' + user.username);
    return { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('יומן חשבון בוקר')}&algorithm=SHA1&digits=6&period=30` };
  });
  r.post('/api/totp/enable', (req, res, { user, body }) => {
    need(isMgr(user));
    const x = row(user.id); if (!x) throw err(400, 'קודם לוחצים ״הפעלה״ וסורקים את הקוד');
    if (x.enabled) throw err(409, 'קוד האימות כבר פעיל');
    const st = matchStep(x.secret, body.code); if (st == null) throw err(400, 'הקוד לא נכון. בדוק שסרקת את הקוד והכנס את 6 הספרות שמופיעות עכשיו באפליקציה');
    const rec = newRecovery();
    db.prepare('UPDATE user_totp SET enabled=1, enabled_at=?, last_step=?, recovery=? WHERE user_id=?').run(now(), st, JSON.stringify(rec.map(c => sha256('rc:' + normRec(c)))), user.id);
    logAudit({ user, action: 'הפעלת קוד אימות בכניסה' });
    return { ok: true, recovery: rec };
  });
  r.post('/api/totp/recovery', (req, res, { user, body }) => {
    need(isMgr(user));
    const x = row(user.id); if (!x || !x.enabled) throw err(400, 'קוד האימות לא פעיל');
    if (!check(user.id, body.code).ok) throw err(400, 'הקוד שגוי');
    const rec = newRecovery(); db.prepare('UPDATE user_totp SET recovery=? WHERE user_id=?').run(JSON.stringify(rec.map(c => sha256('rc:' + normRec(c)))), user.id);
    logAudit({ user, action: 'קודי גיבוי חדשים לקוד האימות' });
    return { ok: true, recovery: rec };
  });
  r.post('/api/totp/disable', (req, res, { user, body }) => {
    need(isMgr(user));
    const target = body.userId && body.userId !== user.id ? body.userId : user.id;
    if (target !== user.id) { // בעל התוכנה מבטל למנהל אחר (למשל מנהל שאיבד טלפון)
      need(can.users(user), 'רק בעל התוכנה יכול לבטל קוד אימות של משתמש אחר');
      const t = db.prepare('SELECT * FROM users WHERE id=?').get(target); if (!t) throw err(404, 'המשתמש לא נמצא');
      db.prepare('DELETE FROM user_totp WHERE user_id=?').run(target);
      logAudit({ user, action: 'ביטול קוד אימות למשתמש אחר', item: t.username });
      return { ok: true };
    }
    const x = row(user.id);
    if (x && x.enabled && !check(user.id, body.code).ok) throw err(400, 'כדי לבטל צריך את הקוד הנוכחי מהאפליקציה (או קוד גיבוי)');
    db.prepare('DELETE FROM user_totp WHERE user_id=?').run(user.id);
    if (x && x.enabled) logAudit({ user, action: 'ביטול קוד אימות בכניסה' });
    return { ok: true };
  });
}

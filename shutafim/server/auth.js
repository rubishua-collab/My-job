// התחברות, הקמה ראשונית מאובטחת, אימות דו-שלבי, אימות חוזר, הזמנת השותף וניהול הרשאות.
// אין הרשמה ציבורית: אין שום נתיב שיוצר משתמש מלבד ההקמה הראשונית (פעם אחת, עם קוד הקמה) והזמנה אישית מהמנהל הראשי.
import crypto from 'node:crypto';
import { err, rid, sha256, hashPassword, checkPassword, strongPassword, b32enc, totpMatch, clean, toAg } from './util.js';
import { tx } from './db.js';
import { sendCode, sendInvite } from './delivery.js';

const normEmail = (s) => String(s || '').trim().toLowerCase();
const normPhone = (s) => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('972')) d = '0' + d.slice(3); return d; };
const normContact = (type, v) => (type === 'email' ? normEmail(v) : normPhone(v));
// תיאור קצר של המכשיר והדפדפן מתוך User-Agent
export const deviceOf = (ua = '') => {
  const os = /iPhone/.test(ua) ? 'אייפון' : /iPad/.test(ua) ? 'אייפד' : /Android/.test(ua) ? 'אנדרואיד' : /Macintosh|Mac OS X/.test(ua) ? 'מק' : /Windows/.test(ua) ? 'מחשב Windows' : /Linux/.test(ua) ? 'מחשב Linux' : 'מכשיר';
  const br = /EdgA?\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /node|undici/i.test(ua) ? 'אפליקציה' : 'דפדפן';
  return `${os} · ${br}`;
};
const mask = (type, v) => type === 'email' ? v.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + '•'.repeat(Math.min(b.length, 6)) + c) : v.replace(/^(\d{3})\d+(\d{2})$/, '$1•••••$2');

export function registerAuth(app) {
  const { db, r, need, isOwner, needReauth, auditPlain, kvGet, kvSet, notifyOwner } = app;
  const owner = () => db.prepare("SELECT * FROM users WHERE role='owner'").get();

  // ---------- קוד הקמה (רק כשאין עדיין מנהל ראשי) ----------
  if (!owner()) {
    let code = process.env.SETUP_CODE;
    if (!code) { const k = kvGet('setup_plain'); code = k || crypto.randomInt(10 ** 7, 10 ** 8).toString(); kvSet('setup_plain', code); }
    kvSet('setup_hash', sha256('setup:' + code));
    console.log('\n==============================================\n  קוד הקמה ראשונית של חשבון שותפים: ' + code + '\n==============================================\n');
  }

  function newSession(ctx, user, stage) {
    const tok = rid(32);
    db.prepare('INSERT INTO sessions(id,user_id,stage,created_at,last_at,reauth_at,ua,ip) VALUES(?,?,?,?,?,?,?,?)').run(sha256(tok), user.id, stage, Date.now(), Date.now(), stage === 'full' ? Date.now() : 0, ctx.ua, ctx.ip);
    ctx.res.setHeader('Set-Cookie', `sid=${tok}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${14 * 86400}${ctx.secure ? '; Secure' : ''}`);
  }
  const meOf = (u, s) => ({
    id: u.id, name: u.name, role: u.role, partnerId: u.partner_id, secondaryAdmin: !!u.secondary_admin, login: u.login, username: u.username || null,
    ownerName: owner()?.name || 'המנהל הראשי', supervised: u.role !== 'owner' && !!u.secondary_admin,
    canWrite: u.role === 'owner' || !!u.secondary_admin, isOwner: u.role === 'owner', totp: !!u.totp_on, stage: s?.stage || 'full',
  });

  // ---------- ניסיונות כניסה חריגים ----------
  const fails = new Map();
  const failKey = (k) => { const f = fails.get(k) || { n: 0, t: 0 }; if (Date.now() - f.t > 15 * 60e3) { f.n = 0; } return f; };
  function noteFail(ctx, login, why, userId = null) {
    for (const k of ['ip:' + ctx.ip, 'u:' + login]) { const f = failKey(k); f.n++; f.t = Date.now(); fails.set(k, f); }
    auditPlain(ctx, 'ניסיון כניסה חריג: ' + why, { userId, userName: login, entity: 'login' });
    const f = fails.get('u:' + login);
    if (f && (f.n === 3 || f.n === 10)) notifyOwner({ short: 'ניסיונות כניסה כושלים', detail: `${f.n} ניסיונות כניסה כושלים לשם המשתמש ״${login}״. כתובת: ${ctx.ip}`, kind: 'security', link: '#/audit' });
  }
  const blocked = (ctx, login) => failKey('ip:' + ctx.ip).n >= 10 || failKey('u:' + login).n >= 6;

  r.get('/api/setup/status', () => ({ needed: !owner() }), { public: true });

  r.post('/api/setup', (ctx) => {
    if (owner()) throw err(403, 'ההקמה כבר בוצעה. הרשמה ציבורית חסומה.');
    if (blocked(ctx, 'setup')) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    const b = ctx.body;
    if (sha256('setup:' + String(b.setupCode || '').trim()) !== kvGet('setup_hash')) { noteFail(ctx, 'setup', 'קוד הקמה שגוי'); throw err(403, 'קוד ההקמה שגוי. הקוד מופיע ביומן השרת בהפעלה הראשונה או במשתנה SETUP_CODE.'); }
    const name = clean(b.name, 60), email = normEmail(b.email), phone = normPhone(b.phone);
    if (!name) throw err(400, 'יש להזין שם');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err(400, 'כתובת דוא״ל לא תקינה');
    strongPassword(b.password);
    const partnerB = clean(b.partnerName, 60) || 'שותף ב׳';
    const user = tx(db, () => {
      if (owner()) throw err(403, 'ההקמה כבר בוצעה');
      const now = Date.now();
      const pa = Number(db.prepare('INSERT INTO partners(name,profit_bp,sort,created_at) VALUES(?,?,?,?)').run(name, 5000, 1, now).lastInsertRowid);
      db.prepare('INSERT INTO partners(name,profit_bp,sort,created_at) VALUES(?,?,?,?)').run(partnerB, 5000, 2, now);
      const uid = Number(db.prepare('INSERT INTO users(name,email,phone,login,role,partner_id,pw,created_at) VALUES(?,?,?,?,?,?,?,?)').run(name, email, phone, email, 'owner', pa, hashPassword(b.password), now).lastInsertRowid);
      db.prepare('INSERT INTO products(name,planned_price,created_at) VALUES(?,?,?)').run(clean(b.productName, 60) || 'המוצר', toAg(b.plannedPrice || 0), now);
      kvSet('settings', { periodType: 'week', weekStart: 0, reserve: 0, categories: ['שילוח', 'אריזה', 'פרסום', 'עמלות', 'נסיעות', 'אחר'] });
      db.prepare("DELETE FROM kv WHERE k IN ('setup_plain','setup_hash')").run();
      return db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    });
    auditPlain({ ...ctx, user }, 'הקמת חשבון המנהל הראשי', { entity: 'user', id: user.id });
    newSession(ctx, user, 'enroll');
    return { ok: true, me: meOf(user, { stage: 'enroll' }) };
  }, { public: true });

  // ---------- כניסה ----------
  r.post('/api/auth/login', (ctx) => {
    const login = String(ctx.body.login || '').trim().toLowerCase();
    const loginKey = login.includes('@') ? login : normPhone(login) || login;
    if (blocked(ctx, loginKey)) { auditPlain(ctx, 'ניסיון כניסה חריג: חסימה זמנית', { userName: loginKey }); throw err(429, 'יותר מדי ניסיונות כושלים. נסה שוב בעוד רבע שעה'); }
    const u = db.prepare('SELECT * FROM users WHERE login=? OR username=?').get(loginKey, login);
    if (!u || !checkPassword(ctx.body.password, u.pw)) { noteFail(ctx, loginKey, u ? 'סיסמה שגויה' : 'משתמש לא קיים', u?.id); throw err(401, 'שם המשתמש או הסיסמה שגויים'); }
    if (!u.active) { noteFail(ctx, loginKey, 'משתמש מושבת', u.id); throw err(403, 'הגישה שלך בוטלה על ידי המנהל הראשי'); }
    if (u.totp_on) {
      if (!ctx.body.code) return { need2fa: true };
      if (!checkTotp(u, ctx.body.code)) { noteFail(ctx, loginKey, 'קוד אימות שגוי', u.id); throw err(401, 'קוד האימות שגוי או שפג תוקפו', { need2fa: true }); }
    }
    fails.delete('u:' + loginKey);
    newSession(ctx, u, u.totp_on ? 'full' : 'enroll');
    auditPlain({ ...ctx, user: u }, 'כניסה למערכת', { entity: 'session', after: { device: deviceOf(ctx.ua) } });
    // כניסה ממכשיר שלא נראה קודם אצל המשתמש הזה → התראה למנהל
    const known = kvGet('devices:' + u.id) || [], fp = sha256('dev:' + ctx.ua);
    if (!known.includes(fp)) {
      kvSet('devices:' + u.id, [...known, fp].slice(-30));
      if (known.length) notifyOwner({ short: 'כניסה ממכשיר חדש', detail: `${u.name} נכנס ממכשיר שלא היה בשימוש קודם: ${deviceOf(ctx.ua)} (כתובת ${ctx.ip}).`, kind: 'security', link: '#/online' });
    }
    return { ok: true, me: meOf(u, { stage: u.totp_on ? 'full' : 'enroll' }) };
  }, { public: true });

  r.post('/api/auth/logout', (ctx) => {
    if (ctx.session) { db.prepare('DELETE FROM sessions WHERE id=?').run(ctx.session.id); auditPlain(ctx, 'יציאה מהמערכת', { entity: 'session' }); }
    ctx.res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    return { ok: true };
  }, { public: true });

  r.get('/api/me', (ctx) => {
    if (!ctx.user) return { me: null, setupNeeded: !owner() };
    const p = db.prepare('SELECT * FROM partners ORDER BY sort').all();
    return { me: meOf(ctx.user, ctx.session), partners: p.map(x => ({ id: x.id, name: x.name, profitPct: x.profit_bp / 100 })), settings: kvGet('settings') };
  }, { public: true });

  // ---------- אימות דו-שלבי ----------
  // בכניסה: אותו קוד לא מתקבל פעמיים. באימות חוזר בתוך חיבור קיים מותר להזין שוב את הקוד הנוכחי.
  function checkTotp(u, code, allowSame = false) {
    const st = totpMatch(u.totp_secret, code);
    if (st != null && (st > (u.totp_step || 0) || (allowSame && st === u.totp_step))) { db.prepare('UPDATE users SET totp_step=? WHERE id=?').run(st, u.id); return true; }
    const rc = String(code || '').toUpperCase().replace(/[^0-9A-F]/g, '');
    if (rc.length === 10) {
      const list = JSON.parse(u.recovery || '[]'); const i = list.indexOf(sha256('rc:' + rc));
      if (i >= 0) { list.splice(i, 1); db.prepare('UPDATE users SET recovery=? WHERE id=?').run(JSON.stringify(list), u.id); return true; }
    }
    return false;
  }
  app.checkTotp = checkTotp;

  r.post('/api/auth/totp/start', (ctx) => {
    if (ctx.user.totp_on) throw err(409, 'האימות הדו-שלבי כבר פעיל');
    const secret = b32enc(crypto.randomBytes(20));
    db.prepare('UPDATE users SET totp_secret=?, totp_step=0 WHERE id=?').run(secret, ctx.user.id);
    const label = encodeURIComponent('חשבון שותפים:' + ctx.user.login);
    return { secret: secret.replace(/(.{4})/g, '$1 ').trim(), uri: `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('חשבון שותפים')}&digits=6&period=30` };
  }, { enroll: true });

  r.post('/api/auth/totp/confirm', (ctx) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.user.id);
    if (u.totp_on) throw err(409, 'האימות הדו-שלבי כבר פעיל');
    if (!u.totp_secret) throw err(400, 'יש להתחיל את ההגדרה מחדש');
    const st = totpMatch(u.totp_secret, ctx.body.code);
    if (st == null) throw err(400, 'הקוד לא נכון. הזן את 6 הספרות שמופיעות עכשיו באפליקציית האימות');
    const rec = Array.from({ length: 8 }, () => { const x = crypto.randomBytes(5).toString('hex').toUpperCase(); return x.slice(0, 5) + '-' + x.slice(5); });
    db.prepare('UPDATE users SET totp_on=1, totp_step=?, recovery=? WHERE id=?').run(st, JSON.stringify(rec.map(c => sha256('rc:' + c.replace('-', '')))), u.id);
    db.prepare("UPDATE sessions SET stage='full', reauth_at=? WHERE id=?").run(Date.now(), ctx.session.id);
    auditPlain(ctx, 'הפעלת אימות דו-שלבי');
    return { ok: true, recovery: rec };
  }, { enroll: true });

  // שם משתמש קבוע לכניסה (בנוסף לדוא״ל)
  r.post('/api/auth/username', (ctx) => {
    needReauth(ctx);
    const name = String(ctx.body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(name)) throw err(400, 'שם משתמש: 3–30 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון');
    if (db.prepare('SELECT 1 FROM users WHERE (username=? OR login=?) AND id<>?').get(name, name, ctx.user.id)) throw err(409, 'שם המשתמש תפוס');
    db.prepare('UPDATE users SET username=? WHERE id=?').run(name, ctx.user.id);
    auditPlain(ctx, 'הגדרת שם משתמש לכניסה', { entity: 'user', id: ctx.user.id, before: { username: ctx.user.username || null }, after: { username: name } });
    notifyOwner({ short: 'שינוי בהגדרות הגישה', detail: `${ctx.user.name} הגדיר שם משתמש לכניסה: ${name}`, kind: 'security', link: '#/audit' });
    return { ok: true, username: name };
  });
  // קודי שחזור חדשים (הקודמים מתבטלים) — דורש אימות חוזר
  r.post('/api/auth/recovery', (ctx) => {
    needReauth(ctx);
    const rec = Array.from({ length: 8 }, () => { const x = crypto.randomBytes(5).toString('hex').toUpperCase(); return x.slice(0, 5) + '-' + x.slice(5); });
    db.prepare('UPDATE users SET recovery=? WHERE id=?').run(JSON.stringify(rec.map(c => sha256('rc:' + c.replace('-', '')))), ctx.user.id);
    auditPlain(ctx, 'הפקת קודי שחזור חדשים (הקודמים בוטלו)', { entity: 'user', id: ctx.user.id });
    notifyOwner({ short: 'שינוי באמצעי השחזור', detail: `${ctx.user.name} הפיק קודי שחזור חדשים. הקודים הקודמים בוטלו.`, kind: 'security', link: '#/audit' });
    return { recovery: rec };
  });

  // ---------- איפוס סיסמה (שומר על התפקיד והבעלות) ----------
  // 1) עצמי: שם משתמש + קוד מאפליקציית האימות או קוד שחזור
  r.post('/api/auth/reset', (ctx) => {
    const login = String(ctx.body.login || '').trim().toLowerCase();
    const loginKey = login.includes('@') ? login : normPhone(login) || login;
    if (blocked(ctx, loginKey)) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    const u = db.prepare('SELECT * FROM users WHERE login=? OR username=?').get(loginKey, login);
    if (!u || !u.totp_on || !u.active || !checkTotp(u, ctx.body.code)) { noteFail(ctx, loginKey, 'איפוס סיסמה: פרטים שגויים', u?.id); throw err(400, 'הפרטים שגויים. בלי אפליקציית האימות וקודי השחזור — בקש מהמנהל הראשי קישור איפוס.'); }
    strongPassword(ctx.body.password);
    db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPassword(ctx.body.password), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    auditPlain({ ...ctx, user: u }, 'איפוס סיסמה עם קוד אימות (כל החיבורים נותקו)', { entity: 'user', id: u.id });
    notifyOwner({ short: 'איפוס סיסמה', detail: `הסיסמה של ${u.name} אופסה עם קוד אימות. כל החיבורים שלו נותקו.`, kind: 'security', link: '#/audit' });
    return { ok: true };
  }, { public: true });
  // 2) קישור איפוס חד-פעמי שהמנהל הראשי מפיק לשותף (24 שעות)
  r.post('/api/users/:id/reset-link', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי'); needReauth(ctx);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(ctx.params.id)); if (!u || u.role === 'owner') throw err(404, 'המשתמש לא נמצא');
    db.prepare('UPDATE password_resets SET revoked_at=? WHERE user_id=? AND used_at IS NULL AND revoked_at IS NULL').run(Date.now(), u.id);
    const token = rid(24);
    db.prepare('INSERT INTO password_resets(token_hash,user_id,created_by,created_at,expires_at) VALUES(?,?,?,?,?)').run(sha256('rst:' + token), u.id, ctx.user.id, Date.now(), Date.now() + 24 * 3600e3);
    auditPlain(ctx, 'הפקת קישור איפוס סיסמה לשותף', { entity: 'user', id: u.id });
    return { link: `${(process.env.PUBLIC_URL || '').replace(/\/$/, '')}/#/reset/${token}`, token, expiresAt: Date.now() + 24 * 3600e3 };
  });
  const resetByToken = (ctx) => {
    const x = db.prepare('SELECT * FROM password_resets WHERE token_hash=?').get(sha256('rst:' + String(ctx.params.token || '')));
    if (!x || x.used_at || x.revoked_at || x.expires_at < Date.now()) { noteFail(ctx, 'reset', 'קישור איפוס לא בתוקף'); throw err(404, 'הקישור לא בתוקף. בקש מהמנהל הראשי קישור חדש.'); }
    return x;
  };
  r.get('/api/reset/:token', (ctx) => { if (blocked(ctx, 'reset')) throw err(429, 'יותר מדי ניסיונות'); const x = resetByToken(ctx); return { name: db.prepare('SELECT name FROM users WHERE id=?').get(x.user_id)?.name }; }, { public: true });
  r.post('/api/reset/:token', (ctx) => {
    if (blocked(ctx, 'reset')) throw err(429, 'יותר מדי ניסיונות');
    const x = resetByToken(ctx);
    strongPassword(ctx.body.password);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(x.user_id);
    tx(db, () => {
      const f = db.prepare('SELECT used_at FROM password_resets WHERE id=?').get(x.id); if (f.used_at) throw err(409, 'הקישור כבר נוצל');
      db.prepare('UPDATE password_resets SET used_at=? WHERE id=?').run(Date.now(), x.id);
      db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPassword(ctx.body.password), u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    });
    auditPlain({ ...ctx, user: u }, 'איפוס סיסמה מקישור של המנהל', { entity: 'user', id: u.id });
    notifyOwner({ short: 'איפוס סיסמה', detail: `${u.name} קבע סיסמה חדשה מקישור האיפוס.`, kind: 'security', link: '#/audit' });
    return { ok: true };
  }, { public: true });

  r.post('/api/auth/reauth', (ctx) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.user.id);
    if (!checkTotp(u, ctx.body.code, true)) { noteFail(ctx, u.login, 'קוד שגוי באימות חוזר', u.id); throw err(400, 'הקוד שגוי'); }
    db.prepare('UPDATE sessions SET reauth_at=? WHERE id=?').run(Date.now(), ctx.session.id);
    return { ok: true };
  });

  r.post('/api/auth/password', (ctx) => {
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(ctx.user.id);
    if (!checkPassword(ctx.body.current, u.pw)) throw err(400, 'הסיסמה הנוכחית שגויה');
    needReauth(ctx);
    strongPassword(ctx.body.password);
    db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPassword(ctx.body.password), u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(u.id, ctx.session.id);
    auditPlain(ctx, 'שינוי סיסמה (כל החיבורים האחרים נותקו)');
    return { ok: true };
  });

  // ---------- הזמנת שותף (מנהל ראשי בלבד) ----------
  const inviteView = (i) => {
    const now = Date.now();
    const status = i.used_at ? 'used' : i.revoked_at ? 'revoked' : i.expires_at < now ? 'expired' : i.verified_at ? 'verified' : 'pending';
    return { id: i.id, name: i.name, partnerId: i.partner_id, contactType: i.contact_type, contact: i.contact, createdAt: i.created_at, expiresAt: i.expires_at,
      usedAt: i.used_at, revokedAt: i.revoked_at, verifiedAt: i.verified_at, status, delivery: i.delivery,
      manualCode: status === 'pending' && i.manual_code && i.code_at && now - i.code_at < 15 * 60e3 ? i.manual_code : null };
  };
  r.get('/api/invites', (ctx) => { need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הזמנות'); return db.prepare('SELECT * FROM invites ORDER BY id DESC').all().map(inviteView); });

  function createInvite(ctx, b) {
    const type = b.contactType === 'phone' ? 'phone' : 'email';
    const contact = normContact(type, b.contact);
    if (type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)) throw err(400, 'כתובת דוא״ל לא תקינה');
    if (type === 'phone' && !/^0\d{8,9}$/.test(contact)) throw err(400, 'מספר טלפון לא תקין');
    if (db.prepare('SELECT 1 FROM users WHERE login=?').get(contact)) throw err(409, 'כבר קיים משתמש עם פרטי הקשר האלה');
    const partner = db.prepare('SELECT * FROM partners WHERE id=?').get(Number(b.partnerId)) || db.prepare('SELECT * FROM partners ORDER BY sort LIMIT 1 OFFSET 1').get();
    if (db.prepare('SELECT 1 FROM users WHERE partner_id=?').get(partner.id)) throw err(409, 'לשותף הזה כבר יש משתמש פעיל');
    const hours = Math.min(Math.max(Number(b.hours) || 48, 1), 168);
    // הזמנה חדשה לאותה כתובת מבטלת את הקודמת
    db.prepare('UPDATE invites SET revoked_at=? WHERE contact=? AND used_at IS NULL AND revoked_at IS NULL').run(Date.now(), contact);
    const token = rid(24);
    const id = Number(db.prepare('INSERT INTO invites(token_hash,contact_type,contact,name,partner_id,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(sha256('inv:' + token), type, contact, clean(b.name, 60) || partner.name, partner.id, ctx.user.id, Date.now(), Date.now() + hours * 3600e3).lastInsertRowid);
    auditPlain(ctx, 'יצירת הזמנה לשותף', { entity: 'invite', id, after: { contact, hours } });
    const link = `${(process.env.PUBLIC_URL || '').replace(/\/$/, '')}/#/join/${token}`;
    return { id, token, link, expiresAt: Date.now() + hours * 3600e3, contactType: type };
  }
  // שליחת ההזמנה בדוא״ל (כשמוגדר שירות דוא״ל). אחרת הקישור מוצג למנהל כדי שישלח אותו בעצמו.
  async function deliverInvite(out, b) {
    if (out.contactType !== 'email') return { ...out, sent: 'manual' };
    const via = await sendInvite(normEmail(b.contact), clean(b.name, 60), out.link, out.expiresAt);
    db.prepare('UPDATE invites SET delivery=? WHERE id=?').run(via, out.id);
    return { ...out, sent: via };
  }
  r.post('/api/invites', async (ctx) => { need(isOwner(ctx.user), 'רק המנהל הראשי יכול להזמין משתמשים'); return deliverInvite(createInvite(ctx, ctx.body), ctx.body); });
  r.post('/api/invites/:id/revoke', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הזמנות');
    const i = db.prepare('SELECT * FROM invites WHERE id=?').get(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    if (i.used_at) throw err(409, 'ההזמנה כבר נוצלה. לביטול הגישה השתמש במסך ההרשאות');
    db.prepare('UPDATE invites SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(Date.now(), i.id);
    auditPlain(ctx, 'ביטול הזמנה', { entity: 'invite', id: i.id });
    return { ok: true };
  });
  r.post('/api/invites/:id/reissue', async (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הזמנות');
    const i = db.prepare('SELECT * FROM invites WHERE id=?').get(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    if (i.used_at) throw err(409, 'ההזמנה כבר נוצלה');
    db.prepare('UPDATE invites SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(Date.now(), i.id);
    const b = { contactType: i.contact_type, contact: i.contact, name: i.name, partnerId: i.partner_id, hours: ctx.body.hours };
    return deliverInvite(createInvite(ctx, b), b);
  });

  // ---------- קבלת הזמנה (ציבורי, עם האסימון בלבד) ----------
  const inviteByToken = (ctx) => {
    const i = db.prepare('SELECT * FROM invites WHERE token_hash=?').get(sha256('inv:' + String(ctx.params.token || '')));
    const v = i && inviteView(i);
    if (!v || !['pending', 'verified'].includes(v.status)) {
      noteFail(ctx, 'invite', i ? 'שימוש בהזמנה לא בתוקף (' + (v?.status) + ')' : 'אסימון הזמנה לא קיים');
      throw err(404, 'ההזמנה לא בתוקף. בקש מהמנהל הראשי הזמנה חדשה.');
    }
    return i;
  };
  r.get('/api/join/:token', (ctx) => {
    if (blocked(ctx, 'invite')) throw err(429, 'יותר מדי ניסיונות');
    const i = inviteByToken(ctx);
    return { name: i.name, contactType: i.contact_type, contactMasked: mask(i.contact_type, i.contact), verified: !!i.verified_at };
  }, { public: true });
  r.post('/api/join/:token/send', async (ctx) => {
    if (blocked(ctx, 'invite')) throw err(429, 'יותר מדי ניסיונות');
    const i = inviteByToken(ctx);
    if (normContact(i.contact_type, ctx.body.contact) !== i.contact) { noteFail(ctx, 'invite', 'פרטי קשר שלא תואמים להזמנה'); throw err(400, 'פרטי הקשר לא תואמים להזמנה'); }
    if (i.code_at && Date.now() - i.code_at < 30e3) throw err(429, 'קוד נשלח זה עתה. המתן חצי דקה');
    const code = crypto.randomInt(0, 1e6).toString().padStart(6, '0');
    const sent = await sendCode(i.contact_type, i.contact, code);
    db.prepare('UPDATE invites SET code_hash=?, code_at=?, code_tries=0, delivery=?, manual_code=? WHERE id=?').run(sha256('code:' + i.id + ':' + code), Date.now(), sent.via, sent.manual ? code : null, i.id);
    if (sent.manual) notifyOwner({ short: 'השותף מאמת את פרטי הקשר', detail: `השותף מבקש קוד אימות. הקוד מוצג אצלך במסך ״הזמנות״ למשך 15 דקות. מסור אותו רק לשותף עצמו.`, kind: 'invite', link: '#/settings' });
    return { ok: true, via: sent.via, manual: !!sent.manual };
  }, { public: true });
  r.post('/api/join/:token/verify', (ctx) => {
    const i = inviteByToken(ctx);
    if (!i.code_hash || Date.now() - i.code_at > 15 * 60e3) throw err(400, 'הקוד פג תוקף. בקש קוד חדש');
    if (i.code_tries >= 5) throw err(429, 'יותר מדי ניסיונות. בקש קוד חדש');
    if (sha256('code:' + i.id + ':' + String(ctx.body.code || '').trim()) !== i.code_hash) {
      db.prepare('UPDATE invites SET code_tries=code_tries+1 WHERE id=?').run(i.id); noteFail(ctx, 'invite', 'קוד אימות הזמנה שגוי'); throw err(400, 'הקוד שגוי');
    }
    db.prepare('UPDATE invites SET verified_at=?, manual_code=NULL WHERE id=?').run(Date.now(), i.id);
    return { ok: true };
  }, { public: true });
  r.post('/api/join/:token/complete', (ctx) => {
    const i = inviteByToken(ctx);
    if (!i.verified_at || Date.now() - i.verified_at > 30 * 60e3) throw err(400, 'יש לאמת קודם את פרטי הקשר');
    strongPassword(ctx.body.password);
    const name = clean(ctx.body.name, 60) || i.name;
    const uname = String(ctx.body.username || '').trim().toLowerCase();
    if (uname && !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(uname)) throw err(400, 'שם משתמש: 3–30 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון');
    if (uname && db.prepare('SELECT 1 FROM users WHERE username=? OR login=?').get(uname, uname)) throw err(409, 'שם המשתמש תפוס');
    const user = tx(db, () => {
      const fresh = db.prepare('SELECT used_at, revoked_at FROM invites WHERE id=?').get(i.id);
      if (fresh.used_at || fresh.revoked_at) throw err(409, 'ההזמנה כבר נוצלה');
      if (db.prepare('SELECT 1 FROM users WHERE login=? OR partner_id=?').get(i.contact, i.partner_id)) throw err(409, 'המשתמש כבר קיים');
      const uid = Number(db.prepare('INSERT INTO users(name,email,phone,login,role,partner_id,pw,created_at,username) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(name, i.contact_type === 'email' ? i.contact : null, i.contact_type === 'phone' ? i.contact : null, i.contact, 'partner', i.partner_id, hashPassword(ctx.body.password), Date.now(), uname || null).lastInsertRowid);
      db.prepare('UPDATE invites SET used_at=?, used_by=? WHERE id=?').run(Date.now(), uid, i.id);
      db.prepare('UPDATE partners SET name=? WHERE id=?').run(name, i.partner_id);
      return db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    });
    auditPlain({ ...ctx, user }, 'הפעלת חשבון שותף מהזמנה', { entity: 'user', id: user.id });
    notifyOwner({ short: 'השותף הפעיל את החשבון', detail: `${user.name} השלים את ההרשמה מההזמנה. ההרשאה ההתחלתית: צפייה בלבד.`, kind: 'invite', link: '#/settings' });
    newSession(ctx, user, 'enroll');
    return { ok: true, me: meOf(user, { stage: 'enroll' }) };
  }, { public: true });

  // ---------- משתמשים והרשאות (מנהל ראשי בלבד) ----------
  r.get('/api/users', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הרשאות');
    return db.prepare('SELECT id,name,login,username,role,partner_id,secondary_admin,active,totp_on,created_at FROM users ORDER BY id').all().map(u => ({
      ...u, sessions: sessionsOf(u.id, ctx) }));
  });
  // ---------- מי מחובר עכשיו ----------
  const ONLINE = 75e3, ACTIVE = 2 * 60e3;
  function sessionsOf(uid, ctx) {
    const now = Date.now();
    return db.prepare('SELECT rowid AS sid, created_at, last_at, active_at, seen_at, ua, ip, id FROM sessions WHERE user_id=? ORDER BY COALESCE(seen_at,last_at) DESC').all(uid).map(s => {
      const seen = s.seen_at || s.last_at, active = s.active_at || s.created_at;
      const status = now - seen < ONLINE ? (now - active < ACTIVE ? 'active' : 'idle') : 'away';
      return { sid: s.sid, device: deviceOf(s.ua), ip: s.ip, loginAt: s.created_at, activeAt: active, seenAt: seen, status, statusLabel: { active: 'פעיל עכשיו', idle: 'ללא פעילות', away: 'נראה לאחרונה' }[status], here: ctx?.session?.id === s.id };
    });
  }
  r.get('/api/online', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי');
    const users = db.prepare('SELECT id,name,role,secondary_admin,active FROM users ORDER BY id').all().map(u => {
      const sessions = sessionsOf(u.id, ctx);
      const st = sessions.some(s => s.status === 'active') ? 'active' : sessions.some(s => s.status === 'idle') ? 'idle' : 'away';
      return { ...u, roleLabel: u.role === 'owner' ? 'מנהל ראשי' : u.secondary_admin ? 'אדמין משני בפיקוח' : 'צפייה בלבד', sessions, status: st,
        lastSeen: Math.max(0, ...sessions.map(s => s.seenAt)) || null };
    });
    return { users, online: users.filter(u => u.sessions.some(s => s.status !== 'away')).length };
  });
  // נוכחות: הדפדפן מדווח כל חצי דקה אם המשתמש פעיל (מקליד/לוחץ) או שהחלון פתוח בלי פעילות
  r.post('/api/presence', (ctx) => {
    const now = Date.now();
    db.prepare('UPDATE sessions SET seen_at=?' + (ctx.body.active ? ', active_at=?' : '') + ' WHERE id=?').run(...(ctx.body.active ? [now, now, ctx.session.id] : [now, ctx.session.id]));
    return { ok: true };
  }, { presence: true, enroll: true });
  r.post('/api/sessions/:sid/revoke', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי');
    const s = db.prepare('SELECT rowid AS sid, * FROM sessions WHERE rowid=?').get(Number(ctx.params.sid)); if (!s) return { ok: true, gone: true };
    const u = db.prepare('SELECT id,name FROM users WHERE id=?').get(s.user_id);
    db.prepare('DELETE FROM sessions WHERE rowid=?').run(s.sid);
    auditPlain(ctx, 'ניתוק מכשיר', { entity: 'user', id: u.id, after: { user: u.name, device: deviceOf(s.ua) } });
    return { ok: true };
  });
  const target = (ctx) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(Number(ctx.params.id)); if (!u) throw err(404, 'המשתמש לא נמצא'); if (u.role === 'owner') throw err(400, 'אי אפשר לשנות את המנהל הראשי'); return u; };
  r.post('/api/users/:id/secondary', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הרשאות'); needReauth(ctx);
    const u = target(ctx); const on = ctx.body.on ? 1 : 0;
    db.prepare('UPDATE users SET secondary_admin=? WHERE id=?').run(on, u.id);
    auditPlain(ctx, on ? 'שינוי הרשאה: הפיכה לאדמין משני בפיקוח' : 'שינוי הרשאה: חזרה לצפייה בלבד', { entity: 'user', id: u.id, before: { secondaryAdmin: !!u.secondary_admin }, after: { secondaryAdmin: !!on } });
    notifyOwner({ short: 'שינוי בהרשאות', detail: `${u.name}: ${on ? 'אדמין משני בפיקוח (כל שינוי דורש את אישורך)' : 'צפייה בלבד'}`, kind: 'security', link: '#/settings' });
    return { ok: true };
  });
  r.post('/api/users/:id/active', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הרשאות');
    const u = target(ctx); const on = ctx.body.on ? 1 : 0;
    if (on) needReauth(ctx); // ביטול גישה מיידי; החזרת גישה דורשת אימות חוזר
    db.prepare('UPDATE users SET active=? WHERE id=?').run(on, u.id);
    if (!on) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    auditPlain(ctx, on ? 'שינוי הרשאה: החזרת גישה לשותף' : 'שינוי הרשאה: השהיית הגישה וניתוק כל המכשירים', { entity: 'user', id: u.id, before: { active: !!u.active }, after: { active: !!on } });
    notifyOwner({ short: 'שינוי בהרשאות', detail: `${u.name}: ${on ? 'הגישה הופעלה מחדש' : 'הגישה הושהתה וכל המכשירים נותקו'}`, kind: 'security', link: '#/online' });
    return { ok: true };
  });
  r.post('/api/users/:id/logout-all', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הרשאות');
    const u = target(ctx); const n = db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id).changes;
    auditPlain(ctx, 'ניתוק כל החיבורים של השותף', { entity: 'user', id: u.id, after: { sessions: n } });
    return { ok: true, n };
  });
  r.post('/api/users/:id/reset-2fa', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הרשאות'); needReauth(ctx);
    const u = target(ctx);
    db.prepare("UPDATE users SET totp_on=0, totp_secret=NULL, recovery='[]' WHERE id=?").run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    auditPlain(ctx, 'איפוס אימות דו-שלבי לשותף', { entity: 'user', id: u.id });
    return { ok: true };
  });
}

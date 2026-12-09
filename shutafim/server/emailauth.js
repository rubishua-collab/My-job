// אימות בדוא״ל בלבד: שם משתמש + סיסמה → קוד בן 6 ספרות לכתובת הרשומה → כניסה.
// אותו מנגנון משמש לשחזור סיסמה, שינוי סיסמה, שינוי כתובת דוא״ל ואימות חוזר לפני פעולות רגישות.
// הקוד: אקראי (crypto.randomInt), תקף 5 דקות, חד-פעמי, קשור למשתמש, לפעולה ולחיבור. בשרת נשמר רק HMAC שלו.
import crypto from 'node:crypto';
import { err, rid, sha256, hashPassword, checkPassword, strongPassword } from './util.js';
import { tx } from './db.js';
import { sendCodeMail } from './delivery.js';

export const CODE_MIN = 5, RESEND_SEC = 30, MAX_TRIES = 5, USER_SENDS_HOUR = 10, IP_SENDS_HOUR = 30;
const PURPOSE = { login: 'כניסה לחשבון', reset: 'שחזור סיסמה', password: 'שינוי סיסמה', email_old: 'שינוי כתובת הדוא״ל (אישור מהכתובת הנוכחית)', email_new: 'אימות כתובת הדוא״ל החדשה', reauth: 'אישור פעולה רגישה' };
const normEmail = (s) => String(s || '').trim().toLowerCase();
const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;
export const maskEmail = (v) => String(v || '').replace(/^(.)(.*?)(.)?(@)(.)(.*)(\.[^.]+)$/, (_, a, b, c, at, d, e, tld) => a + '•'.repeat(Math.max(2, Math.min(b.length + (c ? 1 : 0), 6))) + at + d + '•'.repeat(Math.max(2, Math.min(e.length, 6))) + tld);
const BAD = 'הקוד שגוי או שפג תוקפו';

export function registerEmailAuth(app) {
  const { db, r, auditPlain, notifyOwner, kvGet, kvSet, fileKey } = app;
  const { newSession, meOf, noteFail, blocked, deviceOf, checkLegacyTotp } = app.authKit;
  const hmac = (id, slot, code) => crypto.createHmac('sha256', fileKey).update(`ecode:${id}:${slot}:${code}`).digest('hex');
  const newCode = () => crypto.randomInt(0, 1e6).toString().padStart(6, '0');
  const userById = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);

  // ---------- מכסות שליחה (נשמרות במסד, כך שגם הפעלה מחדש של השרת לא מאפסת אותן) ----------
  function checkQuota(ctx, userId) {
    const since = Date.now() - 3600e3;
    db.prepare('DELETE FROM code_sends WHERE at<?').run(Date.now() - 2 * 3600e3);
    const byUser = userId ? db.prepare('SELECT COUNT(*) n FROM code_sends WHERE user_id=? AND at>?').get(userId, since).n : 0;
    const byIp = db.prepare('SELECT COUNT(*) n FROM code_sends WHERE ip=? AND at>?').get(ctx.ip || '', since).n;
    if (byUser >= USER_SENDS_HOUR || byIp >= IP_SENDS_HOUR) { auditPlain(ctx, 'הגבלת קצב: יותר מדי בקשות קוד אימות', { userId, entity: 'code' }); throw err(429, 'נשלחו יותר מדי קודים. נסה שוב בעוד שעה'); }
    db.prepare('INSERT INTO code_sends(user_id,ip,at) VALUES(?,?,?)').run(userId || null, ctx.ip || '', Date.now());
  }

  // שליחה בפועל. אם ספק הדיוור לא אישר — הקוד מבוטל ומוחזרת שגיאה (אין הודעת הצלחה מדומה).
  async function mailCodes(ctx, row, u, slots) {
    for (const s of slots) {
      const out = await sendCodeMail({ to: s.to, name: u.name, code: s.code, minutes: CODE_MIN, purpose: PURPOSE[s.purpose] });
      if (out.status !== 'sent') {
        db.prepare('UPDATE email_codes SET code_hash=NULL, code2_hash=NULL, mail_status=?, mail_error=? WHERE id=?').run(out.status, out.error || null, row.id);
        auditPlain({ ...ctx, user: ctx.user || u }, 'שליחת קוד אימות בדוא״ל נכשלה', { entity: 'code', id: row.id, after: { purpose: PURPOSE[s.purpose], reason: out.error } });
        throw err(503, 'לא הצלחנו לשלוח את קוד האימות לדוא״ל. נסה שוב בעוד כמה דקות. אם זה חוזר — פנה למנהל הראשי.', { mailError: ctx.user?.role === 'owner' ? out.error : undefined });
      }
      db.prepare('UPDATE email_codes SET mail_status=?, mail_id=? WHERE id=?').run('sent', out.id, row.id);
    }
  }

  // יצירת אתגר: מזהה אקראי שהדפדפן מחזיק + קוד (או שני קודים לשינוי דוא״ל) שנשלחים בדוא״ל
  async function issue(ctx, u, purpose, { to, to2, data, sessionId } = {}) {
    checkQuota(ctx, u.id);
    const now = Date.now(), challenge = rid(24);
    // אתגר חדש מאותו סוג מבטל אתגרים קודמים שעוד לא נוצלו
    db.prepare('UPDATE email_codes SET code_hash=NULL, code2_hash=NULL WHERE user_id=? AND purpose=? AND used_at IS NULL').run(u.id, purpose);
    const id = Number(db.prepare('INSERT INTO email_codes(user_id,purpose,challenge_hash,sent_to,sent_to2,data,session_id,created_at,code_at,expires_at,ip) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(u.id, purpose, sha256('ch:' + challenge), to, to2 || null, data ? JSON.stringify(data) : null, sessionId || null, now, now, now + CODE_MIN * 60e3, ctx.ip || '').lastInsertRowid);
    const c1 = newCode(), c2 = to2 ? newCode() : null;
    db.prepare('UPDATE email_codes SET code_hash=?, code2_hash=? WHERE id=?').run(hmac(id, 1, c1), c2 ? hmac(id, 2, c2) : null, id);
    const row = db.prepare('SELECT * FROM email_codes WHERE id=?').get(id);
    await mailCodes(ctx, row, u, [{ to, code: c1, purpose: to2 ? 'email_old' : purpose === 'email' ? 'email_new' : purpose }, ...(c2 ? [{ to: to2, code: c2, purpose: 'email_new' }] : [])]);
    return { challenge, ...pub(db.prepare('SELECT * FROM email_codes WHERE id=?').get(id)) };
  }
  const pub = (row) => ({ emailMasked: maskEmail(row.sent_to), email2Masked: row.sent_to2 ? maskEmail(row.sent_to2) : undefined, expiresAt: row.expires_at, resendAt: row.code_at + RESEND_SEC * 1000, codeMinutes: CODE_MIN, sent: row.mail_status === 'sent' });

  const byChallenge = (challenge, purpose) => {
    const ch = String(challenge || '');
    const row = /^[A-Za-z0-9_-]{20,64}$/.test(ch) ? db.prepare('SELECT * FROM email_codes WHERE challenge_hash=?').get(sha256('ch:' + ch)) : null;
    if (!row || row.purpose !== purpose || row.used_at) throw err(400, 'הבקשה לא בתוקף. התחל מחדש', { restart: true });
    return row;
  };

  async function resend(ctx, challenge, purpose) {
    const row = byChallenge(challenge, purpose);
    if (row.session_id && row.session_id !== ctx.session?.id) throw err(400, 'הבקשה לא בתוקף. התחל מחדש', { restart: true });
    const u = row.user_id && userById(row.user_id);
    if (!u) return { ...pub(row), sent: true }; // שחזור סיסמה לחשבון שלא קיים: אותה תשובה, בלי שליחה
    if (!u.active) throw err(403, 'הגישה לחשבון בוטלה');
    const wait = row.code_at + RESEND_SEC * 1000 - Date.now();
    if (wait > 0) throw err(429, `אפשר לבקש קוד חדש בעוד ${Math.ceil(wait / 1000)} שניות`);
    if (Date.now() - row.created_at > 30 * 60e3) throw err(400, 'הבקשה ישנה מדי. התחל מחדש', { restart: true });
    checkQuota(ctx, u.id);
    const c1 = newCode(), c2 = row.sent_to2 ? newCode() : null, now = Date.now();
    db.prepare('UPDATE email_codes SET code_hash=?, code2_hash=?, code_at=?, expires_at=?, tries=0, mail_status=NULL WHERE id=?').run(hmac(row.id, 1, c1), c2 ? hmac(row.id, 2, c2) : null, now, now + CODE_MIN * 60e3, row.id);
    await mailCodes(ctx, row, u, [{ to: row.sent_to, code: c1, purpose: c2 ? 'email_old' : purpose === 'email' ? 'email_new' : purpose }, ...(c2 ? [{ to: row.sent_to2, code: c2, purpose: 'email_new' }] : [])]);
    auditPlain({ ...ctx, user: ctx.user || u }, 'שליחת קוד אימות חדש (הקוד הקודם בוטל)', { entity: 'code', id: row.id, after: { purpose: PURPOSE[purpose] } });
    return pub(db.prepare('SELECT * FROM email_codes WHERE id=?').get(row.id));
  }

  // בדיקת קוד: חד-פעמי, 5 ניסיונות, תוקף 5 דקות, קשור למשתמש פעיל, לפעולה ולחיבור. הניצול אטומי.
  function verify(ctx, challenge, purpose, code, code2) {
    const row = byChallenge(challenge, purpose);
    if (row.session_id && row.session_id !== ctx.session?.id) throw err(400, 'הבקשה לא בתוקף. התחל מחדש', { restart: true });
    const key = 'code:' + row.id;
    if (blocked(ctx, key)) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    if (row.tries >= MAX_TRIES) throw err(429, 'הקוד ננעל אחרי 5 ניסיונות שגויים. בקש קוד חדש');
    if (!row.code_hash || row.expires_at < Date.now()) throw err(400, 'הקוד פג תוקף. בקש קוד חדש', { expired: true });
    const ok = (h, c) => !!h && /^\d{6}$/.test(String(c || '')) && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(hmac(row.id, h === row.code_hash ? 1 : 2, String(c))));
    const good = ok(row.code_hash, String(code || '').replace(/\D/g, '')) && (!row.code2_hash || ok(row.code2_hash, String(code2 || '').replace(/\D/g, '')));
    if (!good) {
      const tries = row.tries + 1;
      db.prepare(`UPDATE email_codes SET tries=?${tries >= MAX_TRIES ? ', code_hash=NULL, code2_hash=NULL' : ''} WHERE id=?`).run(tries, row.id);
      noteFail(ctx, key, `קוד אימות שגוי (${PURPOSE[purpose]})`, row.user_id);
      throw err(400, tries >= MAX_TRIES ? 'הקוד שגוי. הקוד ננעל — בקש קוד חדש' : `${BAD}. נותרו ${MAX_TRIES - tries} ניסיונות`);
    }
    const u = userById(row.user_id);
    if (!u || !u.active) throw err(403, 'הגישה לחשבון בוטלה על ידי המנהל הראשי');
    const used = db.prepare('UPDATE email_codes SET used_at=?, code_hash=NULL, code2_hash=NULL WHERE id=? AND used_at IS NULL AND code_hash=?').run(Date.now(), row.id, row.code_hash).changes;
    if (used !== 1) throw err(400, 'הקוד כבר נוצל', { restart: true });
    return { row, u, data: row.data ? JSON.parse(row.data) : {} };
  }

  // אחרי קוד נכון שהגיע לכתובת הרשומה: הכתובת מאומתת, והאימות הישן (אפליקציה/קודי שחזור) מבוטל
  function markVerified(u) {
    if (!u.email_verified_at || u.totp_secret || u.totp_on) {
      db.prepare("UPDATE users SET email_verified_at=COALESCE(email_verified_at,?), totp_on=0, totp_secret=NULL, totp_step=0, recovery='[]' WHERE id=?").run(Date.now(), u.id);
      if (u.totp_on) auditPlain({ user: u }, 'מעבר לאימות בדוא״ל: האימות באפליקציה וקודי השחזור בוטלו', { entity: 'user', id: u.id });
    }
  }
  function finishLogin(ctx, u, how) {
    newSession(ctx, u, 'full');
    auditPlain({ ...ctx, user: u }, 'כניסה למערכת', { entity: 'session', after: { device: deviceOf(ctx.ua), via: how } });
    const known = kvGet('devices:' + u.id) || [], fp = sha256('dev:' + ctx.ua);
    if (!known.includes(fp)) {
      kvSet('devices:' + u.id, [...known, fp].slice(-30));
      if (known.length) notifyOwner({ short: 'כניסה ממכשיר חדש', detail: `${u.name} נכנס ממכשיר שלא היה בשימוש קודם: ${deviceOf(ctx.ua)} (כתובת ${ctx.ip}).`, kind: 'security', link: '#/online' });
    }
    return { ok: true, me: meOf(userById(u.id), { stage: 'full' }) };
  }
  const loginKeyOf = (login) => login.includes('@') ? login : login;
  const findLogin = (login) => db.prepare('SELECT * FROM users WHERE login=? OR username=? OR email=?').get(login, login, login);

  // ---------- כניסה: שלב 1 — שם משתמש וסיסמה ----------
  r.post('/api/auth/login', async (ctx) => {
    const login = String(ctx.body.login || '').trim().toLowerCase(), key = loginKeyOf(login);
    if (blocked(ctx, key)) { auditPlain(ctx, 'ניסיון כניסה חריג: חסימה זמנית', { userName: key }); throw err(429, 'יותר מדי ניסיונות כושלים. נסה שוב בעוד רבע שעה'); }
    const u = login && findLogin(login);
    if (!u || !checkPassword(ctx.body.password, u.pw)) { noteFail(ctx, key, u ? 'סיסמה שגויה' : 'משתמש לא קיים', u?.id); throw err(401, 'שם המשתמש או הסיסמה שגויים'); }
    if (!u.active) { noteFail(ctx, key, 'משתמש מושבת', u.id); throw err(403, 'הגישה שלך בוטלה על ידי המנהל הראשי'); }
    if (!u.email || !validEmail(u.email)) throw err(409, 'לחשבון לא רשומה כתובת דוא״ל תקינה. פנה למנהל הראשי');
    const out = await issue(ctx, u, 'login', { to: u.email });
    // מעבר: חשבון שעוד לא אימת את הדוא״ל שלו ויש לו אפליקציית אימות פעילה יכול להיכנס פעם אחת עם האפליקציה
    return { ...out, legacyTotp: !!(u.totp_on && !u.email_verified_at) };
  }, { public: true });

  // ---------- כניסה: שלב 2 — הקוד מהדוא״ל ----------
  r.post('/api/auth/login/verify', (ctx) => {
    const { u } = verify(ctx, ctx.body.challenge, 'login', ctx.body.code);
    app.authKit.clearFails(loginKeyOf(u.login)); app.authKit.clearFails(u.username || '');
    markVerified(u);
    return finishLogin(ctx, u, 'קוד בדוא״ל');
  }, { public: true });
  r.post('/api/auth/login/resend', (ctx) => resend(ctx, ctx.body.challenge, 'login'), { public: true });

  // מעבר בלבד: כניסה עם אפליקציית האימות הישנה, רק לחשבון שהדוא״ל שלו עדיין לא אומת. אחרי אימות הדוא״ל — לא זמין.
  r.post('/api/auth/login/legacy', (ctx) => {
    const row = byChallenge(ctx.body.challenge, 'login');
    const u = userById(row.user_id);
    if (!u || !u.active || !u.totp_on || u.email_verified_at) throw err(400, 'האפשרות הזו לא זמינה לחשבון הזה');
    if (blocked(ctx, 'code:' + row.id) || row.tries >= MAX_TRIES) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    if (!checkLegacyTotp(u, ctx.body.code)) {
      db.prepare('UPDATE email_codes SET tries=tries+1 WHERE id=?').run(row.id);
      noteFail(ctx, 'code:' + row.id, 'קוד שגוי באפליקציית האימות (מעבר)', u.id); throw err(400, 'הקוד מהאפליקציה שגוי');
    }
    if (db.prepare('UPDATE email_codes SET used_at=?, code_hash=NULL WHERE id=? AND used_at IS NULL').run(Date.now(), row.id).changes !== 1) throw err(400, 'הקוד כבר נוצל', { restart: true });
    auditPlain({ ...ctx, user: u }, 'כניסת מעבר עם אפליקציית האימות (הדוא״ל עדיין לא אומת)', { entity: 'user', id: u.id });
    notifyOwner({ short: 'כניסת מעבר', detail: `${u.name} נכנס עם אפליקציית האימות הישנה כי הדוא״ל שלו עדיין לא אומת. יש לעדכן כתובת דוא״ל תקינה.`, kind: 'security', link: '#/settings' });
    return finishLogin(ctx, u, 'אפליקציית אימות (מעבר)');
  }, { public: true });

  // ---------- שחזור סיסמה ----------
  // התשובה זהה גם כשהחשבון לא קיים, כדי לא לחשוף אילו כתובות רשומות.
  r.post('/api/auth/forgot', async (ctx) => {
    const login = String(ctx.body.login || '').trim().toLowerCase();
    if (!login) throw err(400, 'הזן שם משתמש או כתובת דוא״ל');
    if (blocked(ctx, 'forgot')) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה');
    const u = findLogin(login);
    const generic = { codeMinutes: CODE_MIN, note: 'אם הפרטים שייכים לחשבון פעיל, נשלח קוד לכתובת הדוא״ל הרשומה בו.' };
    if (!u || !u.active || !u.email) {
      checkQuota(ctx, null);
      const challenge = rid(24), now = Date.now();
      db.prepare('INSERT INTO email_codes(user_id,purpose,challenge_hash,sent_to,created_at,code_at,expires_at,ip,mail_status) VALUES(NULL,?,?,?,?,?,?,?,?)').run('reset', sha256('ch:' + challenge), '', now, now, now + CODE_MIN * 60e3, ctx.ip || '', 'sent');
      auditPlain(ctx, 'שחזור סיסמה לחשבון שלא קיים או מושבת', { userName: login, entity: 'code' });
      return { challenge, expiresAt: now + CODE_MIN * 60e3, resendAt: now + RESEND_SEC * 1000, ...generic };
    }
    try {
      const out = await issue(ctx, u, 'reset', { to: u.email });
      auditPlain({ ...ctx, user: u }, 'בקשת שחזור סיסמה (נשלח קוד לדוא״ל)', { entity: 'user', id: u.id });
      return { challenge: out.challenge, expiresAt: out.expiresAt, resendAt: out.resendAt, ...generic };
    } catch (e) { if (e.status === 503) throw err(503, 'לא הצלחנו לשלוח קוד כרגע. נסה שוב בעוד כמה דקות'); throw e; }
  }, { public: true });
  r.post('/api/auth/forgot/resend', async (ctx) => { const o = await resend(ctx, ctx.body.challenge, 'reset'); return { expiresAt: o.expiresAt, resendAt: o.resendAt }; }, { public: true });
  r.post('/api/auth/forgot/confirm', (ctx) => {
    strongPassword(ctx.body.password);
    const row = byChallenge(ctx.body.challenge, 'reset');
    if (!row.user_id) { db.prepare('UPDATE email_codes SET tries=tries+1 WHERE id=?').run(row.id); noteFail(ctx, 'forgot', 'קוד שחזור לחשבון שלא קיים'); throw err(400, BAD); }
    const { u } = verify(ctx, ctx.body.challenge, 'reset', ctx.body.code);
    tx(db, () => {
      db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPassword(ctx.body.password), u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    });
    markVerified(u);
    auditPlain({ ...ctx, user: u }, 'שחזור סיסמה עם קוד בדוא״ל (כל החיבורים נותקו)', { entity: 'user', id: u.id });
    notifyOwner({ short: 'שחזור סיסמה', detail: `הסיסמה של ${u.name} שוחזרה עם קוד שנשלח לדוא״ל שלו. כל החיבורים שלו נותקו.`, kind: 'security', link: '#/audit' });
    return { ok: true };
  }, { public: true });

  // ---------- אימות חוזר לפני פעולה רגישה ----------
  r.post('/api/auth/reauth/send', async (ctx) => {
    const u = userById(ctx.user.id);
    return issue(ctx, u, 'reauth', { to: u.email, sessionId: ctx.session.id });
  });
  r.post('/api/auth/reauth/resend', (ctx) => resend(ctx, ctx.body.challenge, 'reauth'));
  r.post('/api/auth/reauth', (ctx) => {
    verify(ctx, ctx.body.challenge, 'reauth', ctx.body.code);
    db.prepare('UPDATE sessions SET reauth_at=? WHERE id=?').run(Date.now(), ctx.session.id);
    auditPlain(ctx, 'אימות חוזר עם קוד בדוא״ל', { entity: 'session' });
    return { ok: true };
  });

  // ---------- שינוי סיסמה: סיסמה נוכחית + קוד בדוא״ל ----------
  r.post('/api/auth/password', async (ctx) => {
    const u = userById(ctx.user.id);
    if (!checkPassword(ctx.body.current, u.pw)) { noteFail(ctx, 'pw:' + u.id, 'סיסמה נוכחית שגויה בשינוי סיסמה', u.id); throw err(400, 'הסיסמה הנוכחית שגויה'); }
    strongPassword(ctx.body.password);
    return issue(ctx, u, 'password', { to: u.email, sessionId: ctx.session.id, data: { pw: hashPassword(ctx.body.password) } });
  });
  r.post('/api/auth/password/resend', (ctx) => resend(ctx, ctx.body.challenge, 'password'));
  r.post('/api/auth/password/confirm', (ctx) => {
    const { u, data } = verify(ctx, ctx.body.challenge, 'password', ctx.body.code);
    db.prepare('UPDATE users SET pw=? WHERE id=?').run(data.pw, u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(u.id, ctx.session.id);
    auditPlain(ctx, 'שינוי סיסמה עם קוד בדוא״ל (כל החיבורים האחרים נותקו)', { entity: 'user', id: u.id });
    notifyOwner({ short: 'שינוי סיסמה', detail: `${u.name} שינה סיסמה. כל החיבורים האחרים שלו נותקו.`, kind: 'security', link: '#/audit' });
    return { ok: true };
  });

  // ---------- שינוי כתובת דוא״ל: קוד לכתובת הנוכחית + קוד לכתובת החדשה ----------
  r.post('/api/auth/email', async (ctx) => {
    const u = userById(ctx.user.id), email = normEmail(ctx.body.email);
    if (!validEmail(email)) throw err(400, 'כתובת דוא״ל לא תקינה');
    if (email === u.email) throw err(400, 'זו הכתובת הנוכחית');
    if (db.prepare('SELECT 1 FROM users WHERE (email=? OR login=? OR username=?) AND id<>?').get(email, email, email, u.id)) throw err(409, 'הכתובת כבר בשימוש בחשבון אחר');
    // כתובת נוכחית שלא אומתה מעולם (חשבון במעבר) — לא מוכיחה דבר, לכן נדרש רק אימות הכתובת החדשה
    const oldOk = !!u.email_verified_at && validEmail(u.email);
    const out = oldOk ? await issue(ctx, u, 'email', { to: u.email, to2: email, sessionId: ctx.session.id, data: { email } })
      : await issue(ctx, u, 'email', { to: email, sessionId: ctx.session.id, data: { email } });
    return { ...out, needOld: oldOk };
  });
  r.post('/api/auth/email/resend', (ctx) => resend(ctx, ctx.body.challenge, 'email'));
  r.post('/api/auth/email/confirm', (ctx) => {
    const { u, data, row } = verify(ctx, ctx.body.challenge, 'email', ctx.body.code, ctx.body.code2);
    if (db.prepare('SELECT 1 FROM users WHERE (email=? OR login=? OR username=?) AND id<>?').get(data.email, data.email, data.email, u.id)) throw err(409, 'הכתובת כבר בשימוש בחשבון אחר');
    db.prepare('UPDATE users SET email=?, login=CASE WHEN login=email THEN ? ELSE login END, email_verified_at=? WHERE id=?').run(data.email, data.email, Date.now(), u.id);
    markVerified(userById(u.id));
    db.prepare('DELETE FROM sessions WHERE user_id=? AND id<>?').run(u.id, ctx.session.id);
    auditPlain(ctx, 'שינוי כתובת דוא״ל (אומתו ' + (row.sent_to2 ? 'הכתובת הנוכחית והחדשה' : 'הכתובת החדשה') + ')', { entity: 'user', id: u.id, before: { email: u.email }, after: { email: data.email } });
    notifyOwner({ short: 'שינוי כתובת דוא״ל', detail: `${u.name} שינה את כתובת הדוא״ל של החשבון.`, kind: 'security', link: '#/audit' });
    return { ok: true, email: data.email };
  });

  app.emailAuth = { issue, verify, markVerified, finishLogin };
}

// הזמנות אישיות: רק המנהל הראשי מזמין. ההזמנה קשורה לכתובת דוא״ל אחת ולתפקיד אחד, בתוקף 48 שעות.
// המוזמן מקבל בדוא״ל קישור וקוד בן 6 ספרות (תקף 10 דקות). בשרת נשמר רק HMAC של הקוד ו-SHA-256 של הקישור.
// פתיחת הקישור לבדה לא מפעילה דבר. ההפעלה — קוד נכון + שם משתמש + סיסמה — יוצרת את המשתמש ומסמנת את ההזמנה כמנוצלת בפעולה אטומית אחת.
import crypto from 'node:crypto';
import { err, rid, sha256, hashPassword, strongPassword, clean } from './util.js';
import { tx } from './db.js';
import { sendInviteMail, mailStatus, mailConfigured } from './delivery.js';

export const INVITE_HOURS = 48, CODE_MINUTES = 5, CODE_TRIES = 5, RESEND_COOLDOWN = 30e3, SENDS_PER_HOUR = 5, IP_SENDS_PER_HOUR = 10;
export const ROLES = { viewer: 'צפייה בלבד', secondary: 'אדמין משני בפיקוח' };
const MAIL = {
  not_configured: 'לא נשלח — שירות הדיוור לא מוגדר', failed: 'השליחה נכשלה', sent: 'התקבל אצל ספק הדיוור · ממתין לאישור מסירה',
  delivered: 'נמסר', bounced: 'נדחה בתיבת הנמען', complained: 'סומן כדואר זבל', delayed: 'המסירה מתעכבת',
};
const FINAL = new Set(['delivered', 'bounced', 'complained', 'failed', 'not_configured']);
const TOO_MANY = 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה';
const GENERIC = 'הקישור אינו בתוקף. אם קיבלת הזמנה — בקש מהמנהל הראשי לשלוח אותה מחדש.';
const normEmail = (s) => String(s || '').trim().toLowerCase();
const maskEmail = (v) => v.replace(/^(.)(.*?)(.)?(@)(.)(.*)(\.[^.]+)$/, (_, a, b, c, at, d, e, tld) => a + '•'.repeat(Math.max(2, Math.min(b.length + (c ? 1 : 0), 6))) + at + d + '•'.repeat(Math.max(2, Math.min(e.length, 6))) + tld);

export function registerInvites(app) {
  const { db, r, need, isOwner, auditPlain, notifyOwner, fileKey } = app;
  const { newSession, meOf, noteFail, blocked, clearFails } = app.authKit;
  const codeHash = (id, code) => crypto.createHmac('sha256', fileKey).update(`invite-code:${id}:${code}`).digest('hex');
  const newCode = () => crypto.randomInt(0, 1e6).toString().padStart(6, '0');
  const baseUrl = (ctx) => (process.env.PUBLIC_URL || `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`).replace(/\/$/, '');
  const ownerOnly = (ctx) => need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הזמנות');

  const statusOf = (i, now = Date.now()) => i.used_at ? 'used' : i.revoked_at ? 'revoked' : i.expires_at < now ? 'expired' : 'pending';
  const view = (i) => {
    const status = statusOf(i);
    return {
      id: i.id, name: i.name, email: i.contact, role: i.role || 'viewer', roleLabel: ROLES[i.role] || ROLES.viewer, partnerId: i.partner_id,
      createdAt: i.created_at, sentAt: i.mail_at || i.created_at, expiresAt: i.expires_at, usedAt: i.used_at, revokedAt: i.revoked_at,
      status, statusLabel: { pending: 'ממתינה', used: 'נוצלה', revoked: 'בוטלה', expired: 'פגה' }[status],
      mail: i.mail_status || null, mailLabel: i.mail_status ? MAIL[i.mail_status] : (i.delivery === 'email' ? 'נשלח (מנגנון קודם, אין מעקב מסירה)' : 'לא נשלח בדוא״ל'),
      mailError: i.mail_error || null, mailNote: i.mail_note || null, mailCheckedAt: i.mail_checked || null,
      canResend: status === 'pending' || status === 'expired', canRevoke: status === 'pending', canEdit: status === 'pending' || status === 'expired', canDelete: status !== 'pending', legacy: !i.role,
    };
  };

  // ---------- שליחה (קוד חדש + קישור) ----------
  // כל שליחה מבטלת מיד את הקוד הקודם. rotateLink: קישור חדש ותוקף חדש של 48 שעות (שליחה מחדש מהמנהל).
  async function deliver(ctx, i, { rotateLink }) {
    const now = Date.now(), code = newCode();
    let token = null, expires = i.expires_at;
    if (rotateLink) { token = rid(24); expires = now + INVITE_HOURS * 3600e3; }
    const sends = JSON.parse(i.sends || '[]').filter(t => now - t < 3600e3);
    db.prepare(`UPDATE invites SET code_hash=?, code_at=?, code_expires=?, code_tries=0, manual_code=NULL, sends=?${token ? ', token_hash=?, expires_at=?' : ''} WHERE id=?`)
      .run(codeHash(i.id, code), now, now + CODE_MINUTES * 60e3, JSON.stringify([...sends, now]), ...(token ? [sha256('inv:' + token), expires] : []), i.id);
    if (!token) return { code, link: null, expires }; // הקישור הקיים נשאר אצל המוזמן; שולחים רק קוד
    return { code, link: `${baseUrl(ctx)}/#/join/${token}`, expires };
  }
  async function mailOut(i, { code, link, expires }) {
    const out = await sendInviteMail({ to: i.contact, name: i.name, link, code, expiresAt: expires, codeMinutes: CODE_MINUTES });
    db.prepare('UPDATE invites SET mail_status=?, mail_id=?, mail_error=?, mail_note=NULL, mail_at=?, mail_checked=NULL, delivery=? WHERE id=?')
      .run(out.status, out.id || null, out.error || null, Date.now(), out.status === 'sent' ? 'email' : 'none', i.id);
    return out;
  }
  const row = (id) => db.prepare('SELECT * FROM invites WHERE id=?').get(id);

  // ---------- המנהל הראשי: הזמנה, שליחה מחדש, ביטול ----------
  r.get('/api/invites', async (ctx) => {
    ownerOnly(ctx);
    await refreshMail();
    return db.prepare('SELECT * FROM invites WHERE deleted_at IS NULL ORDER BY id DESC').all().map(view);
  });
  r.get('/api/invites/meta', (ctx) => {
    ownerOnly(ctx);
    const taken = new Set(db.prepare('SELECT partner_id FROM users WHERE partner_id IS NOT NULL AND deleted_at IS NULL').all().map(x => x.partner_id));
    return { mailConfigured: mailConfigured(), roles: Object.entries(ROLES).map(([v, label]) => ({ v, label })), hours: INVITE_HOURS, codeMinutes: CODE_MINUTES,
      partners: db.prepare('SELECT id,name FROM partners ORDER BY sort, id').all().map(p => ({ ...p, free: !taken.has(p.id) })) };
  });

  r.post('/api/invites', async (ctx) => {
    ownerOnly(ctx);
    const b = ctx.body, email = normEmail(b.email ?? b.contact);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw err(400, 'כתובת דוא״ל לא תקינה');
    const role = b.role === 'secondary' ? 'secondary' : 'viewer';
    if (b.role && !ROLES[b.role]) throw err(400, 'תפקיד לא קיים');
    if (db.prepare('SELECT 1 FROM users WHERE login=? OR email=?').get(email, email)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    const taken = new Set(db.prepare('SELECT partner_id FROM users WHERE partner_id IS NOT NULL').all().map(x => x.partner_id));
    // partnerId: מספר = שותף מסוים; 'none'/0/'' = משתמש שאינו שותף (עובד, רואה חשבון); לא נשלח = השותף הפנוי הראשון, ואם אין — ללא שיוך
    const none = b.partnerId === 'none' || b.partnerId === 0 || b.partnerId === '' || b.partnerId === null;
    const partner = none ? null : b.partnerId ? db.prepare('SELECT * FROM partners WHERE id=?').get(Number(b.partnerId)) : db.prepare('SELECT * FROM partners ORDER BY sort, id').all().find(p => !taken.has(p.id)) || null;
    if (!none && b.partnerId && !partner) throw err(400, 'השותף לא נמצא');
    if (partner && taken.has(partner.id)) throw err(409, `לשותף ${partner.name} כבר יש משתמש`);
    const now = Date.now();
    // הזמנה חדשה לאותה כתובת מבטלת הזמנה קודמת שעדיין ממתינה
    db.prepare('UPDATE invites SET revoked_at=?, code_hash=NULL WHERE contact=? AND used_at IS NULL AND revoked_at IS NULL').run(now, email);
    const id = Number(db.prepare('INSERT INTO invites(token_hash,contact_type,contact,name,partner_id,role,created_by,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(sha256('inv:pending:' + rid(16)), 'email', email, clean(b.name, 60) || partner?.name || email.split('@')[0], partner ? partner.id : null, role, ctx.user.id, now, now + INVITE_HOURS * 3600e3).lastInsertRowid);
    const sent = await mailOut(row(id), await deliver(ctx, row(id), { rotateLink: true }));
    auditPlain(ctx, 'שליחת הזמנה', { entity: 'invite', id, after: { email, role: ROLES[role], partner: partner ? partner.name : 'ללא שיוך לשותף', mail: MAIL[sent.status] } });
    return { ...view(row(id)) };
  });

  async function resend(ctx) {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    const st = statusOf(i);
    if (st === 'used') throw err(409, 'ההזמנה כבר נוצלה');
    if (st === 'revoked') throw err(409, 'ההזמנה בוטלה. צור הזמנה חדשה');
    if (i.code_at && Date.now() - i.code_at < 20e3) throw err(429, 'ההזמנה נשלחה זה עתה. המתן כמה שניות');
    if (db.prepare('SELECT 1 FROM users WHERE login=?').get(i.contact)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    clearFails('invite:' + i.id); // קישור חדש מהמנהל — מאפס את מונה הניסיונות של ההזמנה
    const sent = await mailOut(i, await deliver(ctx, i, { rotateLink: true }));
    auditPlain(ctx, 'שליחה מחדש של הזמנה (קישור וקוד חדשים, הקודמים בוטלו)', { entity: 'invite', id: i.id, after: { email: i.contact, mail: MAIL[sent.status] } });
    return view(row(i.id));
  }
  r.post('/api/invites/:id/resend', resend);
  r.post('/api/invites/:id/reissue', resend); // שם קודם

  r.post('/api/invites/:id/revoke', (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    if (i.used_at) throw err(409, 'ההזמנה כבר נוצלה. לחסימת המשתמש השתמש בכפתור ״חסימה״ שלו');
    db.prepare('UPDATE invites SET revoked_at=COALESCE(revoked_at,?), code_hash=NULL WHERE id=?').run(Date.now(), i.id);
    auditPlain(ctx, 'ביטול הזמנה', { entity: 'invite', id: i.id, after: { email: i.contact } });
    return view(row(i.id));
  });

  // תיקון פרטי הזמנה שטרם מומשה (כתובת, תפקיד, שותף, שם). כל תיקון מבטל את הקישור והקוד הקודמים ושולח חדשים.
  r.post('/api/invites/:id/edit', async (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    const st = statusOf(i);
    if (st === 'used') throw err(409, 'ההזמנה כבר נוצלה. לשינוי פרטים — ערוך את המשתמש עצמו');
    if (st === 'revoked') throw err(409, 'ההזמנה בוטלה. צור הזמנה חדשה');
    const b = ctx.body, email = b.email !== undefined ? normEmail(b.email) : i.contact;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) throw err(400, 'כתובת דוא״ל לא תקינה');
    if (b.role && !ROLES[b.role]) throw err(400, 'תפקיד לא קיים');
    const role = b.role || i.role || 'viewer';
    if (db.prepare('SELECT 1 FROM users WHERE (login=? OR email=?) AND deleted_at IS NULL').get(email, email)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    const pid = b.partnerId === undefined ? i.partner_id : (b.partnerId && b.partnerId !== 'none' ? Number(b.partnerId) : null);
    const partner = pid ? db.prepare('SELECT * FROM partners WHERE id=?').get(pid) : null; if (pid && !partner) throw err(400, 'השותף לא נמצא');
    if (pid && db.prepare('SELECT 1 FROM users WHERE partner_id=? AND deleted_at IS NULL').get(pid)) throw err(409, `לשותף ${partner.name} כבר יש משתמש`);
    const name = b.name !== undefined ? (clean(b.name, 60) || partner?.name || email.split('@')[0]) : i.name;
    const before = { email: i.contact, role: ROLES[i.role || 'viewer'], partner: db.prepare('SELECT name FROM partners WHERE id=?').get(i.partner_id)?.name, name: i.name };
    if (email !== i.contact) db.prepare('UPDATE invites SET revoked_at=?, code_hash=NULL WHERE contact=? AND id<>? AND used_at IS NULL AND revoked_at IS NULL').run(Date.now(), email, i.id);
    db.prepare('UPDATE invites SET contact=?, role=?, partner_id=?, name=? WHERE id=?').run(email, role, pid, name, i.id);
    clearFails('invite:' + i.id);
    const sent = await mailOut(row(i.id), await deliver(ctx, row(i.id), { rotateLink: true }));
    auditPlain(ctx, 'תיקון פרטי הזמנה (הקישור והקוד הקודמים בוטלו ונשלחו חדשים)', { entity: 'invite', id: i.id, before, after: { email, role: ROLES[role], partner: partner ? partner.name : 'ללא שיוך לשותף', name, mail: MAIL[sent.status] } });
    return view(row(i.id));
  });
  // מחיקת הזמנה ישנה (שנוצלה, בוטלה או פגה) מהרשימה. הזמנה פתוחה — יש לבטל קודם.
  const deletable = (i) => statusOf(i) !== 'pending';
  r.post('/api/invites/:id/delete', (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    if (!deletable(i)) throw err(409, 'ההזמנה עדיין פתוחה. בטל אותה קודם, ואז אפשר למחוק');
    db.prepare('UPDATE invites SET deleted_at=?, code_hash=NULL WHERE id=?').run(Date.now(), i.id);
    app.binPut(ctx, { entity: 'invite', id: i.id, label: i.contact, data: { email: i.contact, status: statusOf(i), createdAt: i.created_at } });
    auditPlain(ctx, 'מחיקת הזמנה מהרשימה', { entity: 'invite', id: i.id, before: { email: i.contact, status: statusOf(i) } });
    return { ok: true };
  });
  r.post('/api/invites/cleanup', (ctx) => {
    ownerOnly(ctx);
    const list = db.prepare('SELECT * FROM invites WHERE deleted_at IS NULL').all().filter(deletable);
    for (const i of list) { db.prepare('UPDATE invites SET deleted_at=?, code_hash=NULL WHERE id=?').run(Date.now(), i.id); app.binPut(ctx, { entity: 'invite', id: i.id, label: i.contact, data: { email: i.contact, status: statusOf(i) } }); }
    auditPlain(ctx, `מחיקת ${list.length} הזמנות ישנות מהרשימה`, { entity: 'invite', after: { n: list.length } });
    return { ok: true, n: list.length };
  });

  // ---------- מעקב מסירה מול ספק הדיוור ----------
  let refreshing = null;
  function refreshMail() {
    if (refreshing) return refreshing;
    const now = Date.now();
    const list = db.prepare("SELECT * FROM invites WHERE mail_id IS NOT NULL AND mail_status IN ('sent','delayed') AND mail_at>?").all(now - 7 * 864e5)
      .filter(i => !i.mail_checked || now - i.mail_checked > 15e3).slice(0, 10);
    refreshing = Promise.all(list.map(async (i) => {
      const s = await mailStatus(i.mail_id);
      if (!s) return;
      if (!s.status) { db.prepare('UPDATE invites SET mail_note=?, mail_checked=? WHERE id=?').run(s.note || null, Date.now(), i.id); return; }
      db.prepare('UPDATE invites SET mail_status=?, mail_error=?, mail_note=NULL, mail_checked=? WHERE id=?').run(s.status, s.error, Date.now(), i.id);
      if (s.status !== i.mail_status && FINAL.has(s.status)) auditPlain({}, `מצב דוא״ל הזמנה: ${MAIL[s.status]}`, { entity: 'invite', id: i.id, userName: 'ספק הדיוור', after: { email: i.contact } });
    })).finally(() => { refreshing = null; });
    return refreshing;
  }
  app.refreshInviteMail = refreshMail;

  // ---------- צד המוזמן (ציבורי, עם הקישור בלבד) ----------
  const ipSends = new Map();
  const fromToken = (ctx) => {
    const tok = String(ctx.params.token || '');
    const i = /^[A-Za-z0-9_-]{20,64}$/.test(tok) ? db.prepare('SELECT * FROM invites WHERE token_hash=?').get(sha256('inv:' + tok)) : null;
    if (!i || !i.role && i.contact_type !== 'email' || statusOf(i) !== 'pending') {
      noteFail(ctx, 'invite:' + (i ? i.id : 'unknown'), i ? `קישור הזמנה לא בתוקף (${statusOf(i)})` : 'קישור הזמנה לא קיים');
      throw err(404, GENERIC);
    }
    if (blocked(ctx, 'invite:' + i.id)) throw err(429, TOO_MANY);
    return i;
  };
  // חסימה לפי כתובת IP (לפני כל בדיקה) ולפי הזמנה (אחרי זיהוי ההזמנה)
  const guard = (ctx) => { if (blocked(ctx, 'invite:-')) throw err(429, TOO_MANY); };

  r.get('/api/join/:token', (ctx) => {
    guard(ctx);
    const i = fromToken(ctx);
    return { name: i.name, emailMasked: maskEmail(i.contact), codeActive: !!(i.code_hash && i.code_expires > Date.now()), codeMinutes: CODE_MINUTES,
      resendIn: Math.max(0, Math.ceil(((i.code_at || 0) + RESEND_COOLDOWN - Date.now()) / 1000)) };
  }, { public: true });

  // קוד חדש לכתובת שבהזמנה (בלבד). הקוד הקודם מפסיק לעבוד מיד.
  r.post('/api/join/:token/code', async (ctx) => {
    guard(ctx);
    const i = fromToken(ctx), now = Date.now();
    const sends = JSON.parse(i.sends || '[]').filter(t => now - t < 3600e3);
    const mine = (ipSends.get(ctx.ip) || []).filter(t => now - t < 3600e3);
    if (i.code_at && now - i.code_at < RESEND_COOLDOWN) throw err(429, `אפשר לבקש קוד חדש בעוד ${Math.ceil((i.code_at + RESEND_COOLDOWN - now) / 1000)} שניות`);
    if (sends.length >= SENDS_PER_HOUR || mine.length >= IP_SENDS_PER_HOUR) { auditPlain(ctx, 'הגבלת קצב: בקשות קוד הזמנה', { entity: 'invite', id: i.id }); throw err(429, 'נשלחו יותר מדי קודים. נסה שוב בעוד שעה'); }
    ipSends.set(ctx.ip, [...mine, now]);
    const d = await deliver(ctx, i, { rotateLink: false });
    // הקישור הקיים נשאר בתוקף; בדוא״ל החדש נשלח רק הקוד ודף ההפעלה הכללי — בלי לשמור את הקישור המלא בשרת
    const out = await mailOut(i, { ...d, link: `${baseUrl(ctx)}/#/join/${ctx.params.token}` });
    auditPlain(ctx, 'המוזמן ביקש קוד אימות חדש (הקוד הקודם בוטל)', { entity: 'invite', id: i.id, userName: i.contact, after: { mail: MAIL[out.status] } });
    if (out.status !== 'sent') throw err(503, 'לא הצלחנו לשלוח קוד כרגע. נסה שוב מאוחר יותר או פנה למנהל הראשי');
    return { ok: true, codeMinutes: CODE_MINUTES };
  }, { public: true });

  // הפעלה: קוד + שם משתמש + סיסמה → משתמש פעיל. הכול בטרנזקציה אחת; קליק כפול לא יוצר שני משתמשים.
  r.post('/api/join/:token/complete', (ctx) => {
    guard(ctx);
    const i = fromToken(ctx), now = Date.now();
    const code = String(ctx.body.code || '').replace(/\s/g, '');
    if (i.code_tries >= CODE_TRIES) throw err(429, 'הקוד ננעל אחרי יותר מדי ניסיונות. בקש קוד חדש');
    if (!i.code_hash || !i.code_expires || i.code_expires < now) throw err(400, 'הקוד פג תוקף. בקש קוד חדש');
    const good = /^\d{6}$/.test(code) && crypto.timingSafeEqual(Buffer.from(codeHash(i.id, code)), Buffer.from(i.code_hash));
    if (!good) {
      const tries = i.code_tries + 1;
      db.prepare(`UPDATE invites SET code_tries=?${tries >= CODE_TRIES ? ', code_hash=NULL' : ''} WHERE id=?`).run(tries, i.id);
      noteFail(ctx, 'invite:' + i.id, 'קוד הזמנה שגוי');
      throw err(400, tries >= CODE_TRIES ? 'הקוד שגוי. הקוד ננעל — בקש קוד חדש' : 'הקוד שגוי או שפג תוקפו');
    }
    const uname = String(ctx.body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(uname) || uname.includes('@')) throw err(400, 'שם משתמש: 3–30 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון');
    strongPassword(ctx.body.password);
    const name = clean(ctx.body.name, 60) || i.name;
    const user = tx(db, () => {
      // סימון ההזמנה כמנוצלת רק אם היא עדיין בתוקף ולא נוצלה — בקשה שנייה מקבלת 0 שורות ונכשלת
      const claimed = db.prepare('UPDATE invites SET used_at=?, code_hash=NULL, verified_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND expires_at>? AND code_hash=?').run(now, now, i.id, now, i.code_hash).changes;
      if (claimed !== 1) throw err(404, GENERIC);
      if (db.prepare('SELECT 1 FROM users WHERE username=? OR login=?').get(uname, uname)) throw err(409, 'שם המשתמש תפוס. בחר שם אחר');
      if (db.prepare('SELECT 1 FROM users WHERE login=? OR (partner_id IS NOT NULL AND partner_id=?)').get(i.contact, i.partner_id)) throw err(404, GENERIC);
      // הדוא״ל אומת בקוד שנשלח אליו — הכתובת נשמרת כמאומתת
      const uid = Number(db.prepare('INSERT INTO users(name,email,login,role,partner_id,secondary_admin,pw,created_at,username,email_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(name, i.contact, i.contact, 'partner', i.partner_id, i.role === 'secondary' ? 1 : 0, hashPassword(ctx.body.password), now, uname, now).lastInsertRowid);
      db.prepare('UPDATE invites SET used_by=? WHERE id=?').run(uid, i.id);
      if (i.partner_id) db.prepare('UPDATE partners SET name=? WHERE id=?').run(name, i.partner_id);
      return db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    });
    auditPlain({ ...ctx, user }, 'הפעלת חשבון מהזמנה (הדוא״ל אומת בקוד)', { entity: 'user', id: user.id, after: { email: i.contact, username: uname, role: ROLES[i.role] || ROLES.viewer } });
    notifyOwner({ short: 'משתמש חדש הפעיל חשבון', detail: `${user.name} אימת את הדוא״ל שהוזמן והפעיל את החשבון. תפקיד: ${ROLES[i.role] || ROLES.viewer}.`, kind: 'invite', link: '#/users' });
    newSession(ctx, user, 'full');
    return { ok: true, me: meOf(user, { stage: 'full' }) };
  }, { public: true });

  // נתיבי המנגנון הקודם (אימות פרטי קשר שהמוזמן מקליד) — סגורים
  for (const p of ['/api/join/:token/send', '/api/join/:token/verify']) r.post(p, () => { throw err(404, GENERIC); }, { public: true });

  // ---------- מקור האישור של כל חשבון (לבדיקה של המנהל) ----------
  app.accountOrigin = (u) => {
    if (u.role === 'owner') return { kind: 'setup', label: 'הקמה ראשונית עם קוד הקמה (בעלים)', review: false };
    const inv = db.prepare('SELECT * FROM invites WHERE used_by=? ORDER BY id DESC LIMIT 1').get(u.id);
    if (inv && inv.role) return { kind: 'invite', label: `הזמנה אישית · הדוא״ל אומת בקוד · ${new Date(inv.used_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' })}`, review: false };
    if (inv) return { kind: 'legacy-invite', label: 'הזמנה במנגנון הקודם (אימות פרטי קשר בקוד)', review: true };
    return { kind: 'unknown', label: 'מקור האישור לא ידוע', review: true };
  };
}

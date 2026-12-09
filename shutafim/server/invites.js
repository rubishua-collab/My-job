// הזמנות אישיות: רק המנהל הראשי מזמין. ההזמנה קשורה לכתובת דוא״ל אחת ולתפקיד אחד, בתוקף 48 שעות.
// המוזמן מקבל בדוא״ל קוד בן 6 ספרות (תקף 10 דקות) וקישור אישי. בשרת נשמר רק HMAC של הקוד ו-SHA-256 של הקישור.
// אפשר להפעיל את החשבון בשתי דרכים: מהקישור שבדוא״ל, או ישירות מהאתר (״קיבלתי הזמנה – הפעלת חשבון״) עם הדוא״ל והקוד.
// פתיחת הקישור לבדה לא משנה דבר. ההזמנה מסומנת כמנוצלת רק כשהחשבון נוצר בפועל (קוד נכון + שם משתמש + סיסמה), בפעולה אטומית אחת.
// כל קישור שנשלח להזמנה נשאר תקף כל עוד ההזמנה בתוקף (שליחה מחדש לא ״שוברת״ קישור ישן). תיקון כתובת הדוא״ל מבטל את הקישורים הקודמים.
// ערוץ ההזמנה וערוץ האימות נפרדים: המנהל שולח את הקישור בדוא״ל (מהשרת) או בוואטסאפ הפרטי שלו (wa.me), והמוזמן מקבל את הקוד
// בוואטסאפ (רק אם הוגדר שירות WhatsApp Business) או בדוא״ל — לפי מדיניות האימות שהמנהל בחר. קוד נשלח רק לטלפון או לכתובת שהמנהל אישר;
// כתובת שהמוזמן מזין בעצמו (כשהמנהל לא הגדיר כתובת) מחייבת אישור מנהל לפני הפעלת החשבון, אלא אם הוא אומת בקוד לטלפון שהוזמן.
import crypto from 'node:crypto';
import { err, rid, sha256, hashPassword, strongPassword, clean } from './util.js';
import { tx } from './db.js';
import { sendInviteMail, mailStatus, mailConfigured, verifyMailWebhook, sendWhatsAppCode, waConfigured, sendNoticeMail } from './delivery.js';

export const INVITE_HOURS = 48, CODE_MINUTES = 10, CODE_TRIES = 5, RESEND_COOLDOWN = 60e3, SENDS_PER_HOUR = 5, IP_SENDS_PER_HOUR = 10, TICKET_MINUTES = 30;
export const ROLES = { viewer: 'צפייה בלבד', secondary: 'אדמין משני בפיקוח' };
// מדיניות אימות (הגדרת מנהל). ברירת מחדל: וואטסאפ עם מעבר אוטומטי לדוא״ל.
export const POLICIES = { email: 'אימות באמצעות מייל בלבד', whatsapp: 'אימות באמצעות WhatsApp בלבד, כאשר השירות זמין', choice: 'בחירת אמצעי האימות על ידי המשתמש', wa_fallback: 'WhatsApp עם מעבר אוטומטי למייל במקרה של תקלה או חוסר זמינות' };
const CH = { email: 'דוא״ל', whatsapp: 'וואטסאפ' };
const MAIL = {
  not_configured: 'לא נשלח — שירות הדיוור לא מוגדר', failed: 'השליחה נכשלה', sent: 'התקבל אצל ספק הדיוור · ממתין לאישור מסירה',
  delivered: 'נמסר', bounced: 'נדחה בתיבת הנמען', complained: 'סומן כדואר זבל', delayed: 'המסירה מתעכבת',
};
const MAIL_BAD = new Set(['failed', 'bounced', 'complained', 'not_configured']);
const FINAL = new Set(['delivered', 'bounced', 'complained', 'failed', 'not_configured']);
// הודעות למוזמן. כל הודעה מגיעה עם kind, כדי שהמסך יציג את כפתור הפעולה המתאים.
const M = {
  tooMany: 'בוצעו יותר מדי ניסיונות. נסה שוב בעוד רבע שעה.',
  unknownLink: 'הקישור לא זוהה. ייתכן שהוא הועתק באופן חלקי, או שנשלח קישור חדש יותר. אפשר להפעיל את החשבון גם בלי הקישור: בחר ״קיבלתי הזמנה – הפעלת חשבון״ והזן את כתובת הדוא״ל ואת הקוד.',
  used: 'החשבון כבר הופעל. עבור למסך ההתחברות והיכנס עם שם המשתמש והסיסמה שבחרת.',
  expired: 'תוקף ההזמנה פג. פנה למנהל המערכת כדי שישלח הזמנה חדשה או יאריך את התוקף.',
  revoked: 'ההזמנה בוטלה. פנה למנהל המערכת.',
  wrong: 'קוד האימות שגוי, נסה שוב.',
  wrongEmail: 'קוד האימות שגוי, או שאין הזמנה פעילה לכתובת הזו. בדוק את הקוד ואת כתובת הדוא״ל ונסה שוב.',
  codeExpired: 'תוקף הקוד פג. לחץ על ״שלחו לי קוד חדש״.',
  superseded: 'נשלח קוד חדש יותר. השתמש בקוד האחרון שקיבלת בדוא״ל.',
  codeUsed: 'הקוד הזה כבר נוצל. בקש קוד חדש.',
  locked: 'בוצעו יותר מדי ניסיונות עם הקוד הזה. בקש קוד חדש.',
  noCode: 'אין קוד פעיל. לחץ על ״שלחו לי קוד חדש״.',
  mailFail: 'אירעה תקלה זמנית בשליחת המייל. נסה שוב בעוד דקה.',
  ticket: 'עבר זמן רב מדי מאז אימות הקוד. אמת שוב את הקוד מהדוא״ל.',
  digits: 'קוד האימות צריך להכיל 6 ספרות.',
  waUnavailable: 'אימות בוואטסאפ אינו זמין כרגע. אפשר לקבל את הקוד בדוא״ל.',
  waFailed: 'לא הצלחנו לשלוח את הקוד בוואטסאפ. אפשר לקבל את הקוד בדוא״ל.',
  needEmail: 'הזן את כתובת הדוא״ל שלך — אליה יישלח קוד האימות, ובהמשך קודי הכניסה לחשבון.',
  emailTaken: 'הכתובת הזו כבר משויכת לחשבון קיים. הזן כתובת אחרת או פנה למנהל המערכת.',
  emailUnavailable: 'לפי הגדרות המערכת הקוד נשלח בוואטסאפ. אם לא קיבלת אותו, לחץ ״לא קיבלתי קוד בוואטסאפ – שלח לי קוד במייל״.',
  awaiting: 'ההרשמה הושלמה וממתינה לאישור מנהל המערכת לכתובת הדוא״ל שהזנת. כשהחשבון יאושר תישלח אליך הודעה, ואז אפשר להיכנס עם שם המשתמש והסיסמה שבחרת.',
};
const normEmail = (s) => String(s || '').replace(/[\s​-‏‪-‮⁦-⁩﻿]/g, '').toLowerCase();
const maskEmail = (v) => v.replace(/^(.)(.*?)(.)?(@)(.)(.*)(\.[^.]+)$/, (_, a, b, c, at, d, e, tld) => a + '•'.repeat(Math.max(2, Math.min(b.length + (c ? 1 : 0), 6))) + at + d + '•'.repeat(Math.max(2, Math.min(e.length, 6))) + tld);
// קוד מהדבקה: ספרות בכל כתב (ערבי, פרסי, רוחב מלא) הופכות לספרות רגילות; רווחים, מקפים וסימני כיוון נסתרים מוסרים. אפסים בהתחלה נשמרים.
const ZEROS = [0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0xff10];
export const normCode = (s) => [...String(s ?? '')].map(ch => { const cp = ch.codePointAt(0); const z = ZEROS.find(z => cp >= z && cp <= z + 9); return z === undefined ? '' : String(cp - z); }).join('');
// טלפון: ספרות בלבד בפורמט בינלאומי (05x… → 9725x…)
export const normPhone = (s) => { let d = normCode(s); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('0')) d = '972' + d.slice(1); return d; };
const phoneOk = (p) => /^[1-9]\d{8,14}$/.test(p);
const maskPhone = (p) => p ? `+${p.slice(0, 3)} ${'•'.repeat(Math.max(2, p.length - 6))}${p.slice(-3)}` : null;
const showPhone = (p) => p ? (p.startsWith('972') ? '0' + p.slice(3) : '+' + p) : '';
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;
const device = (ua) => /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : ua ? 'דפדפן אחר' : '';

export function registerInvites(app) {
  const { db, r, need, isOwner, auditPlain, notifyOwner, fileKey, kvGet, kvSet } = app;
  const { newSession, meOf, noteFail, blocked, clearFails } = app.authKit;
  const codeHash = (id, code) => crypto.createHmac('sha256', fileKey).update(`invite-code:${id}:${code}`).digest('hex');
  const newCode = () => crypto.randomInt(0, 1e6).toString().padStart(6, '0');
  const baseUrl = (ctx) => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`).replace(/\/$/, '');
  const ownerOnly = (ctx) => need(isOwner(ctx.user), 'רק המנהל הראשי מנהל הזמנות');
  const row = (id) => db.prepare('SELECT * FROM invites WHERE id=?').get(id);

  const statusOf = (i, now = Date.now()) => i.used_at ? 'used' : i.revoked_at ? 'revoked' : i.expires_at < now ? 'expired' : 'pending';
  // מצב לתצוגה במסך המנהל (סעיף 6): 🟡 ממתין לאימות · 🔵 המייל נשלח · 🟢 הופעל · 🔴 פגה · 🟠 שליחה נכשלה · ⚫ בוטלה
  const stageOf = (i) => {
    const st = statusOf(i);
    if (st === 'used') return ['active', '🟢', 'החשבון הופעל'];
    if (st === 'revoked') return ['revoked', '⚫', 'ההזמנה בוטלה'];
    if (i.pending_user) return ['approval', '🟣', 'ממתין לאישורך לכתובת המייל'];
    if (st === 'expired') return ['expired', '🔴', 'ההזמנה פגה'];
    if (MAIL_BAD.has(i.mail_status)) return ['mail_failed', '🟠', 'שליחת המייל נכשלה'];
    if (i.last_attempt_at) return ['verifying', '🟡', 'ממתין לאימות'];
    return i.invite_channel === 'whatsapp' ? ['sent', '🔵', 'ההזמנה הוכנה לשליחה בוואטסאפ'] : ['sent', '🔵', 'המייל נשלח'];
  };
  // ---------- מדיניות האימות וערוצים זמינים ----------
  const policy = () => { const p = kvGet('verify_policy'); return POLICIES[p] ? p : 'wa_fallback'; };
  const waTried = (i) => !!db.prepare("SELECT 1 FROM invite_codes WHERE invite_id=? AND channel='whatsapp' LIMIT 1").get(i.id) || !!db.prepare("SELECT 1 FROM invite_attempts WHERE invite_id=? AND reason='wa_failed' LIMIT 1").get(i.id);
  function channelsOf(i) {
    const pol = policy(), wa = waConfigured() && !!i.phone && pol !== 'email';
    // דוא״ל: תמיד, חוץ מ״וואטסאפ בלבד״ כשוואטסאפ זמין — ואז רק אחרי שקוד בוואטסאפ נשלח או נכשל (״לא קיבלתי קוד בוואטסאפ״)
    const email = !(pol === 'whatsapp' && wa) || waTried(i);
    return {
      policy: pol, whatsapp: wa, email, waReason: wa ? null : !i.phone ? 'no_phone' : !waConfigured() ? 'not_configured' : 'policy',
      choose: pol === 'choice' && wa, preferred: wa && pol !== 'choice' ? 'whatsapp' : 'email', autoFallback: pol === 'wa_fallback',
      phoneMasked: maskPhone(i.phone), emailMasked: i.contact ? maskEmail(i.contact) : null, needEmail: !i.contact,
    };
  }
  const view = (i) => {
    const status = statusOf(i), [stage, icon, stageLabel] = stageOf(i);
    return {
      id: i.id, name: i.name, email: i.contact || '', phone: showPhone(i.phone), channel: i.invite_channel || 'email', channelLabel: CH[i.invite_channel || 'email'],
      awaitingApproval: !!i.pending_user, claimEmail: i.pending_user ? i.claim_email : null, pendingUsername: i.pending_username || null,
      verifiedChannel: i.verified_channel || null, role: i.role || 'viewer', roleLabel: ROLES[i.role] || ROLES.viewer, partnerId: i.partner_id,
      partnerName: i.partner_id ? db.prepare('SELECT name FROM partners WHERE id=?').get(i.partner_id)?.name || null : null,
      createdAt: i.created_at, sentAt: i.mail_at || i.created_at, expiresAt: i.expires_at, usedAt: i.used_at, revokedAt: i.revoked_at,
      leftMs: status === 'pending' ? Math.max(0, i.expires_at - Date.now()) : 0,
      status, statusLabel: { pending: 'ממתינה', used: 'נוצלה', revoked: 'בוטלה', expired: 'פגה' }[status], stage, stageIcon: icon, stageLabel,
      mail: i.mail_status || null, mailLabel: i.mail_status ? MAIL[i.mail_status] : i.invite_channel === 'whatsapp' ? 'הקישור נשלח בוואטסאפ שלך (אין מעקב מסירה)' : (i.delivery === 'email' ? 'נשלח (מנגנון קודם, אין מעקב מסירה)' : 'לא נשלח בדוא״ל'),
      mailError: i.mail_error || null, mailNote: i.mail_note || null, mailCheckedAt: i.mail_checked || null,
      lastAttemptAt: i.last_attempt_at || null, lastFail: i.last_fail || null,
      attempts: db.prepare('SELECT COUNT(*) n FROM invite_attempts WHERE invite_id=?').get(i.id).n,
      canResend: (status === 'pending' || status === 'expired') && !i.pending_user, canCode: status === 'pending' && !!i.contact && !i.pending_user, canApprove: !!i.pending_user && status !== 'used' && status !== 'revoked', canRevoke: status === 'pending', canExtend: status === 'pending' || status === 'expired',
      canEdit: status === 'pending' || status === 'expired', canDelete: status !== 'pending', legacy: !i.role,
    };
  };

  // ---------- תיעוד ניסיונות (בלי קודים, בלי קישורים) ----------
  function attempt(ctx, i, kind, ok, reason = null) {
    if (kind === 'code_request' && ok && reason) { db.prepare('INSERT INTO invite_attempts(invite_id,at,kind,ok,reason,ip,device) VALUES(?,?,?,?,?,?,?)').run(i.id, Date.now(), kind, 1, reason, ctx.ip || '', device(ctx.ua || '')); db.prepare('UPDATE invites SET last_attempt_at=COALESCE(last_attempt_at,?) WHERE id=?').run(Date.now(), i.id); return; }
    const now = Date.now();
    db.prepare('INSERT INTO invite_attempts(invite_id,at,kind,ok,reason,ip,device) VALUES(?,?,?,?,?,?,?)').run(i.id, now, kind, ok ? 1 : 0, reason, ctx.ip || '', device(ctx.ua || ''));
    if (kind === 'verify' || kind === 'complete') db.prepare('UPDATE invites SET last_attempt_at=?, last_fail=? WHERE id=?').run(now, ok ? null : reason, i.id);
    else db.prepare('UPDATE invites SET last_attempt_at=COALESCE(last_attempt_at,?) WHERE id=?').run(now, i.id);
  }

  // ---------- שליחה (קוד חדש, ובשליחה מהמנהל — גם קישור נוסף) ----------
  // כל קוד חדש מבטל מיד את הקודם. קישורים קודמים נשארים תקפים עד שההזמנה מנוצלת, מבוטלת או פגה.
  function issue(ctx, i, { newLink, by }) {
    const now = Date.now(), code = newCode();
    let token = null, expires = i.expires_at;
    if (newLink) { token = rid(24); expires = now + INVITE_HOURS * 3600e3; }
    const sends = JSON.parse(i.sends || '[]').filter(t => now - t < 3600e3);
    const h = codeHash(i.id, code);
    tx(db, () => {
      db.prepare("UPDATE invite_codes SET status='superseded' WHERE invite_id=? AND status='active'").run(i.id);
      db.prepare('INSERT INTO invite_codes(invite_id,code_hash,created_at,expires_at,status,by_whom,channel,dest) VALUES(?,?,?,?,?,?,?,?)').run(i.id, h, now, now + CODE_MINUTES * 60e3, 'active', by, 'email', i.contact);
      db.prepare(`UPDATE invites SET code_hash=?, code_at=?, code_expires=?, code_tries=0, manual_code=NULL, ticket_hash=NULL, sends=?${token ? ', token_hash=?, expires_at=?' : ''} WHERE id=?`)
        .run(h, now, now + CODE_MINUTES * 60e3, JSON.stringify([...sends, now]), ...(token ? [sha256('inv:' + token), expires] : []), i.id);
      if (token) db.prepare('INSERT INTO invite_links(invite_id,token_hash,created_at) VALUES(?,?,?)').run(i.id, sha256('inv:' + token), now);
    });
    return { code, token, expires };
  }
  // קוד חדש אחרי שליחה מוצלחת בלבד: רק עכשיו הקוד הקודם מבוטל (במעבר בין ערוצים הקוד הישן נשאר תקף אם השליחה נכשלה)
  function commitCode(i, code, channel, dest, by) {
    const now = Date.now(), h = codeHash(i.id, code);
    const sends = JSON.parse(row(i.id).sends || '[]').filter(t => now - t < 3600e3);
    tx(db, () => {
      db.prepare("UPDATE invite_codes SET status='superseded' WHERE invite_id=? AND status='active'").run(i.id);
      db.prepare('INSERT INTO invite_codes(invite_id,code_hash,created_at,expires_at,status,by_whom,channel,dest) VALUES(?,?,?,?,?,?,?,?)').run(i.id, h, now, now + CODE_MINUTES * 60e3, 'active', by, channel, dest);
      db.prepare('UPDATE invites SET code_hash=?, code_at=?, code_expires=?, code_tries=0, manual_code=NULL, ticket_hash=NULL, sends=? WHERE id=?').run(h, now, now + CODE_MINUTES * 60e3, JSON.stringify([...sends, now]), i.id);
    });
  }
  // שליחת קוד בערוץ המבוקש. וואטסאפ שנכשל: לפי המדיניות — מעבר אוטומטי לדוא״ל, או הצעה לשלוח בדוא״ל.
  async function deliver(ctx, i, { channel, email, tokenForLink, by }) {
    const ch = channelsOf(i);
    if (channel === 'whatsapp') {
      if (!ch.whatsapp) {
        if (ch.email && (i.contact || email)) return { ...(await deliver(ctx, i, { channel: 'email', email, tokenForLink, by })), fellBack: 'unavailable' };
        throw err(400, M.waUnavailable, { kind: 'wa_unavailable', ...codeState(i) });
      }
      const code = newCode(), out = await sendWhatsAppCode({ to: i.phone, code });
      if (out.status === 'sent') { commitCode(i, code, 'whatsapp', i.phone, by); attempt(ctx, i, 'code_request', true, 'whatsapp'); return { channel: 'whatsapp' }; }
      attempt(ctx, i, 'code_request', false, 'wa_failed');
      auditPlain(ctx, 'שליחת קוד אימות בוואטסאפ נכשלה', { entity: 'invite', id: i.id, userName: i.contact || showPhone(i.phone), after: { error: out.error } });
      if (ch.autoFallback && (i.contact || email)) return { ...(await deliver(ctx, row(i.id), { channel: 'email', email, tokenForLink, by })), fellBack: 'failed' };
      throw err(503, M.waFailed, { kind: 'wa_failed', ...codeState(row(i.id)) });
    }
    if (!channelsOf(i).email) throw err(400, M.emailUnavailable, { kind: 'email_unavailable', ...codeState(i) });
    let dest = i.contact;
    if (!dest) { // המנהל לא הגדיר כתובת: הכתובת שהמוזמן מזין — הפעלת החשבון תחכה לאישור המנהל
      dest = normEmail(email);
      if (!emailOk(dest)) throw err(400, M.needEmail, { kind: 'need_email', ...codeState(i) });
      if (db.prepare('SELECT 1 FROM users WHERE (login=? OR email=?) AND deleted_at IS NULL').get(dest, dest)) throw err(409, M.emailTaken, { kind: 'email_taken' });
    }
    const code = newCode();
    const out = await mailOut(ctx, i, { code, token: null, expires: i.expires_at }, { tokenForLink, to: dest });
    if (out.status !== 'sent') { attempt(ctx, i, 'code_request', false, 'mail_failed'); throw err(503, M.mailFail, { kind: 'mail_failed' }); }
    commitCode(i, code, 'email', dest, by);
    if (!i.contact) db.prepare('UPDATE invites SET claim_email=?, claim_at=? WHERE id=?').run(dest, Date.now(), i.id);
    attempt(ctx, i, 'code_request', true, 'email');
    return { channel: 'email', dest };
  }
  async function mailOut(ctx, i, { code, token, expires }, { tokenForLink, to } = {}) {
    const base = baseUrl(ctx), t = token || tokenForLink;
    const out = await sendInviteMail({ to: to || i.contact, name: i.name, link: t ? `${base}/join/${t}` : null, site: base, code, expiresAt: expires, codeMinutes: CODE_MINUTES, inviteHours: INVITE_HOURS });
    db.prepare('UPDATE invites SET mail_status=?, mail_id=?, mail_error=?, mail_note=NULL, mail_at=?, mail_checked=NULL, delivery=? WHERE id=?')
      .run(out.status, out.id || null, out.error || null, Date.now(), out.status === 'sent' ? 'email' : 'none', i.id);
    return out;
  }

  // ---------- המנהל הראשי ----------
  r.get('/api/invites', async (ctx) => {
    ownerOnly(ctx);
    await refreshMail();
    return db.prepare('SELECT * FROM invites WHERE deleted_at IS NULL ORDER BY id DESC').all().map(view);
  });
  r.get('/api/invites/meta', (ctx) => {
    ownerOnly(ctx);
    const taken = new Set(db.prepare('SELECT partner_id FROM users WHERE partner_id IS NOT NULL AND deleted_at IS NULL').all().map(x => x.partner_id));
    return { mailConfigured: mailConfigured(), waConfigured: waConfigured(), policy: policy(), policies: Object.entries(POLICIES).map(([v, label]) => ({ v, label })), roles: Object.entries(ROLES).map(([v, label]) => ({ v, label })), hours: INVITE_HOURS, codeMinutes: CODE_MINUTES,
      partners: db.prepare('SELECT id,name FROM partners ORDER BY sort, id').all().map(p => ({ ...p, free: !taken.has(p.id) })) };
  });
  // מדיניות האימות (הגדרות המערכת)
  r.get('/api/invites/policy', (ctx) => {
    ownerOnly(ctx);
    return { policy: policy(), options: Object.entries(POLICIES).map(([v, label]) => ({ v, label })), waConfigured: waConfigured(), mailConfigured: mailConfigured() };
  });
  r.post('/api/invites/policy', (ctx) => {
    ownerOnly(ctx);
    const p = String(ctx.body.policy || '');
    if (!POLICIES[p]) throw err(400, 'שיטת אימות לא מוכרת');
    const before = policy();
    kvSet('verify_policy', p);
    auditPlain(ctx, 'שינוי שיטת האימות של מוזמנים', { entity: 'settings', before: { policy: POLICIES[before] }, after: { policy: POLICIES[p] } });
    return { policy: p, waConfigured: waConfigured(), note: p !== 'email' && !waConfigured() ? 'שירות וואטסאפ לקודי אימות לא מוגדר בשרת, ולכן בפועל הקוד יישלח בדוא״ל עד שהשירות יוגדר.' : null };
  });
  // היסטוריית ניסיונות האימות של הזמנה (בלי קודים)
  r.get('/api/invites/:id/attempts', (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    const K = { open: 'פתיחת קישור ההזמנה', code_request: 'בקשת קוד חדש', verify: 'הזנת קוד אימות', complete: 'השלמת ההרשמה', approval: 'החלטת מנהל על כתובת הדוא״ל' };
    return {
      attempts: db.prepare('SELECT * FROM invite_attempts WHERE invite_id=? ORDER BY id DESC LIMIT 200').all(i.id).map(a => ({ at: a.at, kind: a.kind, kindLabel: K[a.kind] || a.kind, ok: !!a.ok, reason: a.reason, ip: a.ip, device: a.device })),
      codes: db.prepare('SELECT created_at,expires_at,status,tries,used_at,by_whom,channel FROM invite_codes WHERE invite_id=? ORDER BY id DESC LIMIT 50').all(i.id).map(c => ({ ...c, channelLabel: CH[c.channel || 'email'], statusLabel: { active: c.expires_at < Date.now() ? 'פג תוקף' : 'פעיל', superseded: 'הוחלף בקוד חדש', used: 'אומת', locked: 'ננעל אחרי ניסיונות שגויים', revoked: 'בוטל' }[c.status] || c.status })),
    };
  });

  // הודעת הוואטסאפ שהמנהל שולח מהוואטסאפ הפרטי שלו: קישור אישי בלבד, בלי קוד (הקוד נשלח בנפרד בשלב האימות)
  const shareOf = (ctx, i, token) => {
    const link = `${baseUrl(ctx)}/join/${token}`;
    const until = new Date(i.expires_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
    const text = [`שלום${i.name ? ' ' + i.name : ''},`, 'הוזמנת להצטרף לחשבון שותפים.', '', 'להרשמה לחץ על הקישור האישי:', link, '',
      `הקישור אישי ובתוקף ${INVITE_HOURS} שעות (עד ${until}). אין להעביר אותו לאחר.`, 'אחרי בחירת שם משתמש וסיסמה יישלח אליך קוד אימות בן 6 ספרות.'].join('\n');
    return { link, text, waUrl: `https://wa.me/${i.phone}?text=${encodeURIComponent(text)}`, expiresAt: i.expires_at };
  };
  function newWaLink(i) {
    const token = rid(24), now = Date.now();
    tx(db, () => {
      db.prepare('UPDATE invites SET token_hash=?, expires_at=?, wa_at=? WHERE id=?').run(sha256('inv:' + token), now + INVITE_HOURS * 3600e3, now, i.id);
      db.prepare('INSERT INTO invite_links(invite_id,token_hash,created_at) VALUES(?,?,?)').run(i.id, sha256('inv:' + token), now);
    });
    return token;
  }

  r.post('/api/invites', async (ctx) => {
    ownerOnly(ctx);
    const b = ctx.body, viaWa = b.channel === 'whatsapp', email = normEmail(b.email ?? b.contact), phone = b.phone ? normPhone(b.phone) : '';
    if (viaWa && !phoneOk(phone)) throw err(400, 'מספר טלפון לא תקין. הזן מספר נייד, למשל 050-1234567');
    if (!viaWa && b.phone && !phoneOk(phone)) throw err(400, 'מספר טלפון לא תקין');
    if ((!viaWa || email) && !emailOk(email)) throw err(400, 'כתובת דוא״ל לא תקינה');
    const role = b.role === 'secondary' ? 'secondary' : 'viewer';
    if (b.role && !ROLES[b.role]) throw err(400, 'תפקיד לא קיים');
    if (email && db.prepare('SELECT 1 FROM users WHERE login=? OR email=?').get(email, email)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    const taken = new Set(db.prepare('SELECT partner_id FROM users WHERE partner_id IS NOT NULL').all().map(x => x.partner_id));
    // partnerId: מספר = שותף מסוים; 'none'/0/'' = משתמש שאינו שותף (עובד, רואה חשבון); לא נשלח = השותף הפנוי הראשון, ואם אין — ללא שיוך
    const none = b.partnerId === 'none' || b.partnerId === 0 || b.partnerId === '' || b.partnerId === null;
    const partner = none ? null : b.partnerId ? db.prepare('SELECT * FROM partners WHERE id=?').get(Number(b.partnerId)) : db.prepare('SELECT * FROM partners ORDER BY sort, id').all().find(p => !taken.has(p.id)) || null;
    if (!none && b.partnerId && !partner) throw err(400, 'השותף לא נמצא');
    if (partner && taken.has(partner.id)) throw err(409, `לשותף ${partner.name} כבר יש משתמש`);
    const now = Date.now();
    // הזמנה חדשה לאותה כתובת או לאותו טלפון מבטלת הזמנה קודמת שעדיין ממתינה
    for (const old of db.prepare("SELECT id FROM invites WHERE ((contact=? AND contact<>'') OR (phone=? AND phone<>'')) AND used_at IS NULL AND revoked_at IS NULL").all(email, phone)) revokeRow(old.id, now);
    const id = Number(db.prepare('INSERT INTO invites(token_hash,contact_type,contact,name,partner_id,role,created_by,created_at,expires_at,phone,invite_channel) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(sha256('inv:pending:' + rid(16)), 'email', email, clean(b.name, 60) || partner?.name || (email ? email.split('@')[0] : ''), partner ? partner.id : null, role, ctx.user.id, now, now + INVITE_HOURS * 3600e3, phone || null, viaWa ? 'whatsapp' : 'email').lastInsertRowid);
    const after = { email: email || '—', phone: showPhone(phone) || '—', channel: viaWa ? 'וואטסאפ (מהוואטסאפ של המנהל)' : 'דוא״ל', role: ROLES[role], partner: partner ? partner.name : 'ללא שיוך לשותף' };
    if (viaWa) {
      const share = shareOf(ctx, row(id), newWaLink(row(id)));
      auditPlain(ctx, 'הכנת הזמנה לשליחה בוואטסאפ', { entity: 'invite', id, after });
      return { ...view(row(id)), share };
    }
    const sent = await mailOut(ctx, row(id), issue(ctx, row(id), { newLink: true, by: 'owner' }));
    auditPlain(ctx, 'שליחת הזמנה', { entity: 'invite', id, after: { ...after, mail: MAIL[sent.status] } });
    return view(row(id));
  });
  function revokeRow(id, now = Date.now()) {
    db.prepare('UPDATE invites SET revoked_at=COALESCE(revoked_at,?), code_hash=NULL, ticket_hash=NULL WHERE id=?').run(now, id);
    db.prepare("UPDATE invite_codes SET status='revoked' WHERE invite_id=? AND status='active'").run(id);
  }

  const pendingOrExpired = (ctx) => {
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    const st = statusOf(i);
    if (st === 'used') throw err(409, 'ההזמנה כבר נוצלה — החשבון הופעל');
    if (st === 'revoked') throw err(409, 'ההזמנה בוטלה. צור הזמנה חדשה');
    if (i.contact && db.prepare('SELECT 1 FROM users WHERE login=? AND deleted_at IS NULL').get(i.contact)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    return i;
  };
  // שליחת הזמנה מחדש: קוד חדש + קישור נוסף + תוקף חדש של 48 שעות. הקוד הקודם בוטל; קישורים קודמים ממשיכים לעבוד.
  async function resend(ctx) {
    ownerOnly(ctx);
    const i = pendingOrExpired(ctx);
    if (i.pending_user) throw err(409, 'המוזמן כבר השלים הרשמה וממתין לאישורך לכתובת המייל. אשר או דחה אותה');
    if (i.invite_channel === 'whatsapp') { // הזמנת וואטסאפ: קישור חדש ותוקף חדש; המנהל שולח אותו שוב מהוואטסאפ שלו
      clearFails('invite:' + i.id);
      const share = shareOf(ctx, row(i.id), newWaLink(i));
      auditPlain(ctx, 'הכנה מחדש של הזמנת וואטסאפ (קישור נוסף ותוקף חדש של 48 שעות)', { entity: 'invite', id: i.id, after: { phone: showPhone(i.phone) } });
      return { ...view(row(i.id)), share };
    }
    if (i.code_at && Date.now() - i.code_at < 20e3) throw err(429, 'ההזמנה נשלחה זה עתה. המתן כמה שניות');
    clearFails('invite:' + i.id);
    const sent = await mailOut(ctx, i, issue(ctx, i, { newLink: true, by: 'owner' }));
    auditPlain(ctx, 'שליחה מחדש של הזמנה (קוד חדש — הקוד הקודם בוטל; תוקף חדש של 48 שעות)', { entity: 'invite', id: i.id, after: { email: i.contact, mail: MAIL[sent.status] } });
    return view(row(i.id));
  }
  r.post('/api/invites/:id/resend', resend);
  r.post('/api/invites/:id/reissue', resend); // שם קודם
  // שליחת קוד אימות חדש בלבד (הקישור והתוקף לא משתנים)
  r.post('/api/invites/:id/code', async (ctx) => {
    ownerOnly(ctx);
    const i = pendingOrExpired(ctx);
    if (statusOf(i) === 'expired') throw err(409, 'תוקף ההזמנה פג. האריכו את התוקף או שלחו את ההזמנה מחדש');
    if (!i.contact) throw err(409, 'להזמנה הזו אין כתובת דוא״ל שהגדרת. הקוד יישלח כשהמוזמן יבקש אותו במסך ההרשמה, או הוסף כתובת ב״תיקון פרטים״');
    if (i.code_at && Date.now() - i.code_at < 20e3) throw err(429, 'קוד נשלח זה עתה. המתן כמה שניות');
    clearFails('invite:' + i.id);
    const sent = await mailOut(ctx, i, issue(ctx, i, { newLink: false, by: 'owner' }));
    auditPlain(ctx, 'שליחת קוד אימות חדש להזמנה (הקוד הקודם בוטל)', { entity: 'invite', id: i.id, after: { email: i.contact, mail: MAIL[sent.status] } });
    return view(row(i.id));
  });
  // הארכת תוקף ההזמנה ב-48 שעות מעכשיו (בלי שליחת דוא״ל; הקוד והקישורים לא משתנים)
  r.post('/api/invites/:id/extend', (ctx) => {
    ownerOnly(ctx);
    const i = pendingOrExpired(ctx);
    const until = Date.now() + INVITE_HOURS * 3600e3;
    db.prepare('UPDATE invites SET expires_at=? WHERE id=?').run(until, i.id);
    auditPlain(ctx, 'הארכת תוקף הזמנה', { entity: 'invite', id: i.id, before: { expiresAt: new Date(i.expires_at).toISOString() }, after: { email: i.contact, expiresAt: new Date(until).toISOString() } });
    return view(row(i.id));
  });

  r.post('/api/invites/:id/revoke', (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i) throw err(404, 'ההזמנה לא נמצאה');
    if (i.used_at) throw err(409, 'ההזמנה כבר נוצלה. לחסימת המשתמש השתמש בכפתור ״חסימה״ שלו');
    revokeRow(i.id);
    auditPlain(ctx, 'ביטול הזמנה', { entity: 'invite', id: i.id, after: { email: i.contact } });
    return view(row(i.id));
  });

  // כתובת דוא״ל שהמוזמן הזין בעצמו (המנהל לא הגדיר כתובת): החשבון נוצר רק אחרי אישור המנהל
  r.post('/api/invites/:id/approve', async (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    if (!i.pending_user) throw err(409, 'אין כתובת שממתינה לאישור בהזמנה הזו');
    if (i.used_at) throw err(409, 'ההזמנה כבר נוצלה — החשבון הופעל');
    if (i.revoked_at) throw err(409, 'ההזמנה בוטלה');
    const p = JSON.parse(i.pending_user), now = Date.now();
    const user = tx(db, () => {
      if (db.prepare('UPDATE invites SET used_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND pending_user IS NOT NULL').run(now, i.id).changes !== 1) throw err(409, 'ההזמנה כבר טופלה');
      if (db.prepare('SELECT 1 FROM users WHERE username=? OR login=? OR login=? OR email=?').get(p.username, p.username, i.claim_email, i.claim_email)) throw err(409, 'שם המשתמש או כתובת הדוא״ל כבר בשימוש בחשבון אחר. דחה את הבקשה ובקש מהמוזמן להירשם שוב');
      if (i.partner_id && db.prepare('SELECT 1 FROM users WHERE partner_id=? AND deleted_at IS NULL').get(i.partner_id)) throw err(409, 'לשותף הזה כבר יש משתמש');
      const uid = Number(db.prepare('INSERT INTO users(name,email,phone,login,role,partner_id,secondary_admin,pw,created_at,username,email_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(p.name, i.claim_email, i.phone || null, i.claim_email, 'partner', i.partner_id, i.role === 'secondary' ? 1 : 0, p.pw, now, p.username, i.verified_at || now).lastInsertRowid);
      db.prepare('UPDATE invites SET used_by=?, contact=?, pending_user=NULL WHERE id=?').run(uid, i.claim_email, i.id);
      if (i.partner_id) db.prepare('UPDATE partners SET name=? WHERE id=?').run(p.name, i.partner_id);
      return db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    });
    attempt(ctx, i, 'approval', true, 'approved');
    auditPlain(ctx, 'אישור כתובת הדוא״ל של מוזמן והפעלת החשבון', { entity: 'user', id: user.id, after: { email: i.claim_email, username: p.username, role: ROLES[i.role] || ROLES.viewer } });
    await sendNoticeMail({ to: i.claim_email, name: p.name, subject: 'החשבון שלך בחשבון שותפים אושר', lines: ['מנהל המערכת אישר את ההרשמה שלך.', `אפשר להיכנס עם שם המשתמש ${p.username} והסיסמה שבחרת. בכל כניסה יישלח קוד לכתובת הזו.`, baseUrl(ctx)] }).catch(() => {});
    return view(row(i.id));
  });
  r.post('/api/invites/:id/reject', (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    if (!i.pending_user) throw err(409, 'אין כתובת שממתינה לאישור בהזמנה הזו');
    db.prepare('UPDATE invites SET pending_user=NULL, pending_username=NULL, claim_email=NULL, verified_channel=NULL, verified_dest=NULL, ticket_hash=NULL, code_hash=NULL WHERE id=?').run(i.id);
    attempt(ctx, i, 'approval', false, 'rejected');
    auditPlain(ctx, 'דחיית כתובת דוא״ל שמוזמן הזין', { entity: 'invite', id: i.id, after: { email: i.claim_email } });
    return view(row(i.id));
  });

  // תיקון פרטי הזמנה שטרם מומשה (כתובת, תפקיד, שותף, שם). נשלחים קוד וקישור חדשים.
  // שינוי כתובת הדוא״ל מבטל את כל הקישורים הקודמים — הם נשלחו לכתובת הקודמת.
  r.post('/api/invites/:id/edit', async (ctx) => {
    ownerOnly(ctx);
    const i = row(Number(ctx.params.id)); if (!i || i.deleted_at) throw err(404, 'ההזמנה לא נמצאה');
    const st = statusOf(i);
    if (st === 'used') throw err(409, 'ההזמנה כבר נוצלה. לשינוי פרטים — ערוך את המשתמש עצמו');
    if (st === 'revoked') throw err(409, 'ההזמנה בוטלה. צור הזמנה חדשה');
    if (i.pending_user) throw err(409, 'המוזמן כבר השלים הרשמה וממתין לאישורך לכתובת המייל. אשר או דחה אותה קודם');
    const b = ctx.body, email = b.email !== undefined ? normEmail(b.email) : i.contact;
    const phone = b.phone !== undefined ? (b.phone ? normPhone(b.phone) : '') : (i.phone || '');
    const viaWa = (b.channel || i.invite_channel) === 'whatsapp';
    if (phone && !phoneOk(phone)) throw err(400, 'מספר טלפון לא תקין');
    if (viaWa && !phone) throw err(400, 'להזמנה בוואטסאפ נדרש מספר טלפון');
    if ((!viaWa || email) && !emailOk(email)) throw err(400, 'כתובת דוא״ל לא תקינה');
    if (b.role && !ROLES[b.role]) throw err(400, 'תפקיד לא קיים');
    const role = b.role || i.role || 'viewer';
    if (email && db.prepare('SELECT 1 FROM users WHERE (login=? OR email=?) AND deleted_at IS NULL').get(email, email)) throw err(409, 'כבר קיים משתמש עם הכתובת הזו');
    const pid = b.partnerId === undefined ? i.partner_id : (b.partnerId && b.partnerId !== 'none' ? Number(b.partnerId) : null);
    const partner = pid ? db.prepare('SELECT * FROM partners WHERE id=?').get(pid) : null; if (pid && !partner) throw err(400, 'השותף לא נמצא');
    if (pid && db.prepare('SELECT 1 FROM users WHERE partner_id=? AND deleted_at IS NULL').get(pid)) throw err(409, `לשותף ${partner.name} כבר יש משתמש`);
    const name = b.name !== undefined ? (clean(b.name, 60) || partner?.name || (email ? email.split('@')[0] : '')) : i.name;
    const before = { email: i.contact || '—', phone: showPhone(i.phone) || '—', role: ROLES[i.role || 'viewer'], partner: db.prepare('SELECT name FROM partners WHERE id=?').get(i.partner_id)?.name, name: i.name };
    if (email !== i.contact || phone !== (i.phone || '')) { // הקישורים והקודים נשלחו לכתובת או לטלפון הקודמים — מבוטלים
      if (email) for (const old of db.prepare('SELECT id FROM invites WHERE contact=? AND id<>? AND used_at IS NULL AND revoked_at IS NULL').all(email, i.id)) revokeRow(old.id);
      db.prepare('UPDATE invite_links SET revoked_at=? WHERE invite_id=? AND revoked_at IS NULL').run(Date.now(), i.id);
      db.prepare("UPDATE invite_codes SET status='revoked' WHERE invite_id=? AND status='active'").run(i.id);
      db.prepare('UPDATE invites SET code_hash=NULL, ticket_hash=NULL, claim_email=NULL, verified_channel=NULL, verified_dest=NULL WHERE id=?').run(i.id);
    }
    db.prepare('UPDATE invites SET contact=?, role=?, partner_id=?, name=?, phone=?, invite_channel=? WHERE id=?').run(email, role, pid, name, phone || null, viaWa ? 'whatsapp' : 'email', i.id);
    clearFails('invite:' + i.id);
    if (viaWa) {
      const share = shareOf(ctx, row(i.id), newWaLink(row(i.id)));
      auditPlain(ctx, 'תיקון פרטי הזמנת וואטסאפ (הוכן קישור חדש לשליחה)', { entity: 'invite', id: i.id, before, after: { email: email || '—', phone: showPhone(phone), role: ROLES[role], partner: partner ? partner.name : 'ללא שיוך לשותף', name } });
      return { ...view(row(i.id)), share };
    }
    const sent = await mailOut(ctx, row(i.id), issue(ctx, row(i.id), { newLink: true, by: 'owner' }));
    auditPlain(ctx, email !== i.contact ? 'תיקון כתובת הדוא״ל בהזמנה (הקישורים והקוד הקודמים בוטלו ונשלחו חדשים לכתובת המתוקנת)' : 'תיקון פרטי הזמנה (נשלחו קוד וקישור חדשים)', { entity: 'invite', id: i.id, before, after: { email, role: ROLES[role], partner: partner ? partner.name : 'ללא שיוך לשותף', name, mail: MAIL[sent.status] } });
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
  const setMail = (i, status, error) => {
    db.prepare('UPDATE invites SET mail_status=?, mail_error=?, mail_note=NULL, mail_checked=? WHERE id=?').run(status, error, Date.now(), i.id);
    if (status !== i.mail_status && FINAL.has(status)) auditPlain({}, `מצב דוא״ל הזמנה: ${MAIL[status]}`, { entity: 'invite', id: i.id, userName: 'ספק הדיוור', after: { email: i.contact } });
  };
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
      setMail(i, s.status, s.error);
    })).finally(() => { refreshing = null; });
    return refreshing;
  }
  app.refreshInviteMail = refreshMail;
  // דיווח מסירה בזמן אמת מ-Resend (Webhook חתום). מוגדר רק אם RESEND_WEBHOOK_SECRET קיים.
  const HOOK = { 'email.delivered': 'delivered', 'email.bounced': 'bounced', 'email.complained': 'complained', 'email.delivery_delayed': 'delayed', 'email.failed': 'failed' };
  const HOOK_ERR = { bounced: 'תיבת הנמען דחתה את ההודעה (כתובת לא קיימת, תיבה מלאה או חסימה)', complained: 'הנמען סימן את ההודעה כדואר זבל', failed: 'ספק הדיוור לא הצליח לשלוח את ההודעה', delayed: 'שרת הנמען מעכב את המסירה; הספק ינסה שוב' };
  r.post('/api/mail/webhook', (ctx) => {
    const ev = verifyMailWebhook(ctx.req.headers, ctx.rawBody);
    if (!ev) throw err(401, 'חתימה לא תקינה');
    const st = HOOK[ev.type], id = ev.data?.email_id;
    if (st && id) for (const i of db.prepare('SELECT * FROM invites WHERE mail_id=?').all(String(id))) if (!(i.mail_status === 'delivered' && st === 'delayed')) setMail(i, st, HOOK_ERR[st] || null);
    return { ok: true };
  }, { public: true, raw: true, csrfFree: true });

  // ---------- צד המוזמן (ציבורי) ----------
  const ipSends = new Map();
  const guard = (ctx) => { if (blocked(ctx, 'invite:-')) throw err(429, M.tooMany, { kind: 'too_many' }); };
  const byToken = (tok) => {
    tok = String(tok || '').trim();
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(tok)) return null;
    const h = sha256('inv:' + tok);
    const l = db.prepare('SELECT * FROM invite_links WHERE token_hash=?').get(h);
    if (l && l.revoked_at) return null;
    const i = l ? row(l.invite_id) : db.prepare('SELECT * FROM invites WHERE token_hash=?').get(h);
    return i && !i.deleted_at && (i.role || i.contact_type === 'email') ? i : null;
  };
  // ההזמנה זוהתה (בקישור, או בדוא״ל + קוד שנשלח אליו) — מותר לומר בדיוק מה מצבה
  const stateErr = (i) => {
    const st = statusOf(i);
    if (st === 'used') return err(409, M.used, { kind: 'used' });
    if (st === 'revoked') return err(410, M.revoked, { kind: 'revoked' });
    if (st === 'expired') return err(410, M.expired, { kind: 'expired' });
    return null;
  };
  const fromToken = (ctx) => {
    const i = byToken(ctx.params.token);
    if (!i) { noteFail(ctx, 'invite:unknown', 'קישור הזמנה לא מזוהה'); throw err(404, M.unknownLink, { kind: 'unknown_link' }); }
    if (blocked(ctx, 'invite:' + i.id)) throw err(429, M.tooMany, { kind: 'too_many' });
    const e = stateErr(i); if (e) { attempt(ctx, i, 'open', false, e.extra.kind); throw e; }
    return i;
  };
  const notAwaiting = (i) => { if (i.pending_user) throw err(409, M.awaiting, { kind: 'awaiting_approval' }); return i; };
  const codeState = (i, now = Date.now()) => {
    const act = i.code_hash ? db.prepare("SELECT channel FROM invite_codes WHERE invite_id=? AND status='active' ORDER BY id DESC LIMIT 1").get(i.id) : null;
    return { codeActive: !!(i.code_hash && i.code_expires > now), codeLeftMs: i.code_hash ? Math.max(0, i.code_expires - now) : 0, codeChannel: act?.channel || null,
      resendIn: Math.max(0, Math.ceil(((i.code_at || 0) + RESEND_COOLDOWN - now) / 1000)), codeMinutes: CODE_MINUTES, inviteLeftMs: Math.max(0, i.expires_at - now),
      channels: channelsOf(i), awaitingApproval: !!i.pending_user };
  };

  r.get('/api/join/:token', (ctx) => {
    guard(ctx);
    const i = fromToken(ctx);
    attempt(ctx, i, 'open', true);
    return { name: i.name, emailMasked: i.contact ? maskEmail(i.contact) : null, ...codeState(i), ...(i.pending_user ? { message: M.awaiting } : {}) };
  }, { public: true });

  // בדיקת פרטי החשבון לפני שליחת הקוד (שם משתמש, סיסמה, כתובת דוא״ל אם המנהל לא הגדיר). לא נשמר דבר.
  function checkAccount(ctx, i) {
    const b = ctx.body, uname = String(b.username || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(uname) || uname.includes('@')) throw err(400, 'שם משתמש: 3–30 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון', { kind: 'username' });
    if (db.prepare('SELECT 1 FROM users WHERE username=? OR login=?').get(uname, uname) || db.prepare('SELECT 1 FROM invites WHERE pending_username=? AND id<>? AND pending_user IS NOT NULL').get(uname, i.id)) throw err(409, 'שם המשתמש תפוס. בחר שם אחר', { kind: 'username_taken' });
    try { strongPassword(b.password); } catch (e) { e.extra = { ...(e.extra || {}), kind: 'password' }; throw e; }
    if (!i.contact && b.email !== undefined && b.email !== '') {
      const e = normEmail(b.email);
      if (!emailOk(e)) throw err(400, 'כתובת דוא״ל לא תקינה', { kind: 'bad_email' });
      if (db.prepare('SELECT 1 FROM users WHERE (login=? OR email=?) AND deleted_at IS NULL').get(e, e)) throw err(409, M.emailTaken, { kind: 'email_taken' });
    }
    return uname;
  }
  r.post('/api/join/:token/check', (ctx) => {
    guard(ctx);
    const i = notAwaiting(fromToken(ctx));
    if (!i.contact && !String(ctx.body.email || '').trim()) throw err(400, M.needEmail, { kind: 'need_email' });
    checkAccount(ctx, i);
    return { ok: true, ...codeState(i) };
  }, { public: true });

  // שליחת קוד חדש למוזמן. הקוד הקודם מפסיק לעבוד מיד. הקישורים לא משתנים.
  async function selfCode(ctx, i, { tokenForLink, quiet, channel = 'email', email }) {
    const now = Date.now();
    const sends = JSON.parse(i.sends || '[]').filter(t => now - t < 3600e3);
    const mine = (ipSends.get(ctx.ip) || []).filter(t => now - t < 3600e3);
    if (mine.length >= IP_SENDS_PER_HOUR) throw err(429, 'נשלחו יותר מדי קודים מהמכשיר הזה. נסה שוב בעוד שעה.', { kind: 'too_many' });
    if (i.code_at && now - i.code_at < RESEND_COOLDOWN) {
      if (quiet) return null;
      throw err(429, `אפשר לבקש קוד חדש בעוד ${Math.ceil((i.code_at + RESEND_COOLDOWN - now) / 1000)} שניות.`, { kind: 'cooldown', resendIn: Math.ceil((i.code_at + RESEND_COOLDOWN - now) / 1000) });
    }
    if (sends.length >= SENDS_PER_HOUR) {
      auditPlain(ctx, 'הגבלת קצב: בקשות קוד הזמנה', { entity: 'invite', id: i.id });
      attempt(ctx, i, 'code_request', false, 'יותר מדי בקשות קוד בשעה');
      if (quiet) return null;
      throw err(429, 'נשלחו יותר מדי קודים. נסה שוב בעוד שעה.', { kind: 'too_many' });
    }
    ipSends.set(ctx.ip, [...mine, now]);
    let out;
    try { out = await deliver(ctx, i, { channel, email, tokenForLink, by: 'invitee' }); }
    catch (e) { if (quiet) return null; throw e; }
    clearFails('invite:' + i.id); if (i.contact) clearFails('activate:' + i.contact); // קוד חדש — מונה הטעויות של ההזמנה מתאפס (מכסת IP נשארת)
    auditPlain(ctx, `המוזמן ביקש קוד אימות ב${CH[out.channel]} (הקוד הקודם בוטל)`, { entity: 'invite', id: i.id, userName: i.contact || showPhone(i.phone), after: { channel: CH[out.channel], ...(out.fellBack ? { fallback: 'וואטסאפ לא זמין — נשלח בדוא״ל' } : {}) } });
    return out;
  }
  const sentMsg = (o) => o.channel === 'whatsapp' ? 'נשלח קוד בוואטסאפ. השתמש בקוד האחרון שקיבלת — קוד קודם כבר לא תקף.'
    : o.fellBack === 'failed' ? 'לא הצלחנו לשלוח את הקוד בוואטסאפ, ולכן הוא נשלח לדוא״ל. השתמש בקוד האחרון שקיבלת.'
    : o.fellBack === 'unavailable' ? 'אימות בוואטסאפ אינו זמין, ולכן הקוד נשלח לדוא״ל. השתמש בקוד האחרון שקיבלת.'
    : 'נשלח קוד לדוא״ל. השתמש בקוד האחרון שקיבלת — קוד קודם כבר לא תקף.';
  r.post('/api/join/:token/code', async (ctx) => {
    guard(ctx);
    const i = notAwaiting(fromToken(ctx));
    const ch = channelsOf(i), want = ctx.body.channel === 'whatsapp' || ctx.body.channel === 'email' ? ctx.body.channel : ch.preferred;
    const o = await selfCode(ctx, i, { tokenForLink: String(ctx.params.token), channel: want, email: ctx.body.email });
    const ni = row(i.id);
    return { ok: true, channel: o.channel, fellBack: o.fellBack || null, message: sentMsg(o), sentTo: o.channel === 'whatsapp' ? maskPhone(ni.phone) : maskEmail(o.dest || ni.contact), ...codeState(ni) };
  }, { public: true });

  // ---------- הפעלה בלי קישור: ״קיבלתי הזמנה – הפעלת חשבון״ ----------
  // אין חשיפה של כתובות: התשובה זהה בין שיש הזמנה לכתובת ובין שאין.
  const GENERIC_SENT = 'אם קיימת הזמנה פעילה לכתובת הזו, נשלח אליה קוד חדש. רק הקוד האחרון שנשלח תקף.';
  const emailOf = (b) => { const e = normEmail(b.email); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 200) throw err(400, 'כתובת דוא״ל לא תקינה', { kind: 'bad_email' }); return e; };
  r.post('/api/activate/code', async (ctx) => {
    guard(ctx);
    const email = emailOf(ctx.body);
    if (blocked(ctx, 'activate:' + email)) throw err(429, M.tooMany, { kind: 'too_many' });
    const i = db.prepare('SELECT * FROM invites WHERE contact=? AND deleted_at IS NULL AND used_at IS NULL AND revoked_at IS NULL AND expires_at>? ORDER BY id DESC LIMIT 1').get(email, Date.now());
    const mine = (ipSends.get(ctx.ip) || []).filter(t => Date.now() - t < 3600e3);
    if (mine.length >= IP_SENDS_PER_HOUR) throw err(429, 'נשלחו יותר מדי קודים מהמכשיר הזה. נסה שוב בעוד שעה.', { kind: 'too_many' });
    if (i) selfCode(ctx, i, { quiet: true }).catch(e => console.error('קוד הזמנה:', e.message)); // ברקע — כדי שזמן התגובה לא יחשוף אם יש הזמנה
    else ipSends.set(ctx.ip, [...mine, Date.now()]);
    return { ok: true, message: GENERIC_SENT, resendIn: RESEND_COOLDOWN / 1000, codeMinutes: CODE_MINUTES };
  }, { public: true });

  // אימות קוד. מחזיר ״כרטיס״ זמני לבחירת שם משתמש וסיסמה (30 דקות). ההזמנה עדיין לא מנוצלת בשלב הזה.
  function verifyCode(ctx, { invite, email, code }) {
    const now = Date.now(), c = normCode(code);
    const key = invite ? 'invite:' + invite.id : 'activate:' + email;
    if (blocked(ctx, key)) throw err(429, M.tooMany, { kind: 'too_many' });
    if (c.length !== 6) throw err(400, M.digits, { kind: 'digits' });
    const cands = invite ? [invite] : db.prepare('SELECT * FROM invites WHERE contact=? AND deleted_at IS NULL ORDER BY id DESC LIMIT 5').all(email);
    // חיפוש הקוד בכל הקודים שנשלחו להזמנה (גם ישנים), כדי לומר למוזמן בדיוק מה קרה
    for (const i of cands) {
      const hit = db.prepare('SELECT * FROM invite_codes WHERE invite_id=? AND code_hash=? ORDER BY id DESC LIMIT 1').get(i.id, codeHash(i.id, c));
      if (!hit) continue;
      const se = stateErr(i);
      if (se) { attempt(ctx, i, 'verify', false, se.extra.kind); throw se; }
      notAwaiting(i);
      const why = hit.status === 'superseded' ? ['superseded', M.superseded, 400] : hit.status === 'used' ? ['code_used', M.codeUsed, 400] : hit.status === 'locked' ? ['locked', M.locked, 429]
        : hit.status === 'revoked' ? ['code_revoked', M.noCode, 400] : hit.expires_at < now ? ['code_expired', M.codeExpired, 400] : hit.tries >= CODE_TRIES ? ['locked', M.locked, 429] : null;
      if (why) { attempt(ctx, i, 'verify', false, why[0]); throw err(why[2], why[1], { kind: why[0], ...codeState(i) }); }
      // הקוד נכון ותקף: נוצל לאימות, ומונפק כרטיס להשלמת ההרשמה
      const ticket = rid(24);
      const ok = db.prepare("UPDATE invite_codes SET status='used', used_at=? WHERE id=? AND status='active'").run(now, hit.id).changes;
      if (ok !== 1) throw err(400, M.codeUsed, { kind: 'code_used' });
      db.prepare('UPDATE invites SET ticket_hash=?, ticket_expires=?, code_hash=NULL, verified_at=?, verified_channel=?, verified_dest=? WHERE id=?').run(sha256('tk:' + ticket), now + TICKET_MINUTES * 60e3, now, hit.channel || 'email', hit.dest || i.contact, i.id);
      attempt(ctx, i, 'verify', true);
      clearFails(key);
      return { i: row(i.id), ticket };
    }
    // לא נמצא קוד כזה: נספר כניסיון שגוי על הקוד הפעיל של ההזמנה (אם יש), וננעל אחרי 5
    const live = cands.find(i => statusOf(i) === 'pending');
    noteFail(ctx, key, 'קוד הזמנה שגוי');
    if (live) {
      const act = db.prepare("SELECT * FROM invite_codes WHERE invite_id=? AND status='active' ORDER BY id DESC LIMIT 1").get(live.id);
      if (act) {
        const tries = act.tries + 1;
        db.prepare(`UPDATE invite_codes SET tries=?${tries >= CODE_TRIES ? ", status='locked'" : ''} WHERE id=?`).run(tries, act.id);
        db.prepare(`UPDATE invites SET code_tries=?${tries >= CODE_TRIES ? ', code_hash=NULL' : ''} WHERE id=?`).run(tries, live.id);
        attempt(ctx, live, 'verify', false, tries >= CODE_TRIES ? 'קוד שגוי — הקוד ננעל' : 'קוד שגוי');
        if (invite) {
          if (tries >= CODE_TRIES) throw err(429, M.locked, { kind: 'locked', ...codeState(row(live.id)) });
          throw err(400, `${M.wrong} נותרו ${CODE_TRIES - tries} ניסיונות.`, { kind: 'wrong', triesLeft: CODE_TRIES - tries });
        }
      } else if (invite) { attempt(ctx, live, 'verify', false, 'אין קוד פעיל'); throw err(400, M.noCode, { kind: 'no_code', ...codeState(live) }); }
    } else if (invite) { const se = stateErr(invite); if (se) throw se; }
    throw err(400, invite ? M.wrong : M.wrongEmail, { kind: 'wrong' });
  }
  r.post('/api/join/:token/verify', (ctx) => {
    guard(ctx);
    const { i, ticket } = verifyCode(ctx, { invite: notAwaiting(fromToken(ctx)), code: ctx.body.code });
    return { ok: true, ticket, name: i.name, emailMasked: maskEmail(i.verified_channel === 'email' ? i.verified_dest : i.contact || ''), phoneMasked: i.verified_channel === 'whatsapp' ? maskPhone(i.phone) : null, verifiedChannel: i.verified_channel, needEmail: !i.contact && i.verified_channel !== 'email', needsApproval: !i.contact && i.verified_channel === 'email', ticketMinutes: TICKET_MINUTES };
  }, { public: true });
  r.post('/api/activate/verify', (ctx) => {
    guard(ctx);
    const email = emailOf(ctx.body);
    const { i, ticket } = verifyCode(ctx, { email, code: ctx.body.code });
    return { ok: true, ticket, name: i.name, emailMasked: maskEmail(i.contact), ticketMinutes: TICKET_MINUTES };
  }, { public: true });

  // יצירת המשתמש. רק כאן ההזמנה מסומנת כמנוצלת — בטרנזקציה אחת; קליק כפול לא יוצר שני משתמשים.
  // לפי הערוץ שאומת: דוא״ל שהמנהל הגדיר → חשבון פעיל מיד; טלפון שהוזמן (וואטסאפ) → חשבון פעיל מיד (הדוא״ל יאומת בכניסה הראשונה);
  // דוא״ל שהמוזמן הזין בעצמו → ההרשמה נשמרת וממתינה לאישור המנהל (מונע השתלטות של מי שקיבל קישור מועבר).
  function createUser(ctx, i, claimWhere, claimArg) {
    const now = Date.now();
    const uname = checkAccount(ctx, i);
    const name = clean(ctx.body.name, 60) || i.name || uname;
    const vch = i.verified_channel || 'email', vdest = i.verified_dest || i.contact;
    let email, verifiedEmail = false, approval = false;
    if (vch === 'whatsapp') {
      if (!i.phone || vdest !== i.phone) throw err(400, M.ticket, { kind: 'ticket' });
      email = i.contact || normEmail(ctx.body.email);
      if (!emailOk(email)) throw err(400, M.needEmail, { kind: 'need_email' });
    } else if (i.contact) {
      if (vdest !== i.contact) throw err(400, M.ticket, { kind: 'ticket' });
      email = i.contact; verifiedEmail = true;
    } else {
      if (!vdest || !emailOk(vdest)) throw err(400, M.ticket, { kind: 'ticket' });
      email = vdest; verifiedEmail = true; approval = true;
    }
    if (db.prepare('SELECT 1 FROM users WHERE (login=? OR email=?) AND deleted_at IS NULL').get(email, email)) throw err(409, M.emailTaken, { kind: 'email_taken' });
    if (approval) {
      const ok = tx(db, () => db.prepare(`UPDATE invites SET pending_user=?, pending_username=?, claim_email=?, claim_at=?, code_hash=NULL, ticket_hash=NULL WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND pending_user IS NULL AND expires_at>? AND ${claimWhere}`)
        .run(JSON.stringify({ username: uname, name, pw: hashPassword(ctx.body.password) }), uname, email, now, i.id, now, claimArg).changes);
      if (ok !== 1) throw stateErr(row(i.id)) || err(409, M.awaiting, { kind: 'awaiting_approval' });
      db.prepare("UPDATE invite_codes SET status='used', used_at=COALESCE(used_at,?) WHERE invite_id=? AND status='active'").run(now, i.id);
      attempt(ctx, i, 'complete', true, 'awaiting_approval');
      auditPlain(ctx, 'מוזמן השלים הרשמה עם כתובת דוא״ל שהזין בעצמו — ממתין לאישור המנהל', { entity: 'invite', id: i.id, userName: email, after: { email, username: uname, role: ROLES[i.role] || ROLES.viewer } });
      notifyOwner({ short: 'הרשמה ממתינה לאישורך', detail: `${name} השלים הרשמה מהזמנה ואימת בקוד את הכתובת ${email}, שלא הוגדרה בהזמנה. החשבון ייפתח רק אחרי שתאשר את הכתובת במסך ההזמנות.`, kind: 'invite', link: '#/users' });
      return { ok: true, awaitingApproval: true, message: M.awaiting };
    }
    const user = tx(db, () => {
      const claimed = db.prepare(`UPDATE invites SET used_at=?, code_hash=NULL, ticket_hash=NULL, verified_at=COALESCE(verified_at,?) WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND pending_user IS NULL AND expires_at>? AND ${claimWhere}`).run(now, now, i.id, now, claimArg).changes;
      if (claimed !== 1) throw stateErr(row(i.id)) || err(409, M.used, { kind: 'used' });
      if (db.prepare('SELECT 1 FROM users WHERE username=? OR login=?').get(uname, uname)) throw err(409, 'שם המשתמש תפוס. בחר שם אחר', { kind: 'username_taken' });
      if (db.prepare('SELECT 1 FROM users WHERE login=? OR (partner_id IS NOT NULL AND partner_id=?)').get(email, i.partner_id)) throw err(409, M.used, { kind: 'used' });
      // התפקיד והשותף — רק מההזמנה שבשרת.
      const uid = Number(db.prepare('INSERT INTO users(name,email,phone,login,role,partner_id,secondary_admin,pw,created_at,username,email_verified_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(name, email, i.phone || null, email, 'partner', i.partner_id, i.role === 'secondary' ? 1 : 0, hashPassword(ctx.body.password), now, uname, verifiedEmail ? now : null).lastInsertRowid);
      db.prepare('UPDATE invites SET used_by=?, contact=? WHERE id=?').run(uid, email, i.id);
      db.prepare("UPDATE invite_codes SET status='used', used_at=COALESCE(used_at,?) WHERE invite_id=? AND status='active'").run(now, i.id);
      if (i.partner_id) db.prepare('UPDATE partners SET name=? WHERE id=?').run(name, i.partner_id);
      return db.prepare('SELECT * FROM users WHERE id=?').get(uid);
    });
    const how = vch === 'whatsapp' ? 'הטלפון שהוזמן אומת בקוד בוואטסאפ' : 'הדוא״ל אומת בקוד';
    attempt(ctx, i, 'complete', true);
    auditPlain({ ...ctx, user }, `הפעלת חשבון מהזמנה (${how})`, { entity: 'user', id: user.id, after: { email, username: uname, role: ROLES[i.role] || ROLES.viewer, verifiedBy: CH[vch] } });
    notifyOwner({ short: 'משתמש חדש הפעיל חשבון', detail: `${user.name} הפעיל את החשבון (${how}). תפקיד: ${ROLES[i.role] || ROLES.viewer}.`, kind: 'invite', link: '#/users' });
    newSession(ctx, user, 'full');
    return { ok: true, me: meOf(user, { stage: 'full' }) };
  }
  // שלב 2: כרטיס מהאימות + שם משתמש + סיסמה
  r.post('/api/activate/complete', (ctx) => {
    guard(ctx);
    const t = String(ctx.body.ticket || '');
    const i = /^[A-Za-z0-9_-]{20,64}$/.test(t) ? db.prepare('SELECT * FROM invites WHERE ticket_hash=?').get(sha256('tk:' + t)) : null;
    if (!i) { noteFail(ctx, 'invite:-', 'כרטיס הפעלה לא מוכר'); throw err(400, M.ticket, { kind: 'ticket' }); }
    const se = stateErr(i); if (se) throw se;
    if (!i.ticket_expires || i.ticket_expires < Date.now()) { attempt(ctx, i, 'complete', false, 'ticket_expired'); throw err(400, M.ticket, { kind: 'ticket' }); }
    try { return createUser(ctx, i, 'ticket_hash=?', i.ticket_hash); }
    catch (e) { if (e.extra?.kind !== 'used') attempt(ctx, i, 'complete', false, e.extra?.kind || 'password'); throw e; }
  }, { public: true });

  // הרשמה מהקישור בפעולה אחת: שם משתמש + סיסמה (+ דוא״ל אם צריך) + הקוד שהתקבל בוואטסאפ או בדוא״ל
  r.post('/api/join/:token/complete', (ctx) => {
    guard(ctx);
    const i0 = notAwaiting(fromToken(ctx));
    checkAccount(ctx, i0); // בדיקת שם המשתמש והסיסמה לפני ניצול הקוד, כדי שטעות בהם לא תשרוף את הקוד
    if (!i0.contact && !emailOk(normEmail(ctx.body.email))) { // קוד מוואטסאפ: נדרשת כתובת לקודי הכניסה — נבדק לפני ניצול הקוד
      const act = db.prepare("SELECT channel FROM invite_codes WHERE invite_id=? AND status='active' ORDER BY id DESC LIMIT 1").get(i0.id);
      if (act?.channel === 'whatsapp') throw err(400, M.needEmail, { kind: 'need_email' });
    }
    const { i } = verifyCode(ctx, { invite: i0, code: ctx.body.code });
    try { return createUser(ctx, i, 'ticket_hash=?', i.ticket_hash); }
    catch (e) { if (e.extra?.kind !== 'used') attempt(ctx, i, 'complete', false, e.extra?.kind || 'password'); throw e; }
  }, { public: true });

  // נתיב המנגנון הקודם (אימות פרטי קשר שהמוזמן מקליד) — סגור
  r.post('/api/join/:token/send', () => { throw err(404, M.unknownLink, { kind: 'unknown_link' }); }, { public: true });

  // ---------- מקור האישור של כל חשבון (לבדיקה של המנהל) ----------
  app.accountOrigin = (u) => {
    if (u.role === 'owner') return { kind: 'setup', label: 'הקמה ראשונית עם קוד הקמה (בעלים)', review: false };
    const inv = db.prepare('SELECT * FROM invites WHERE used_by=? ORDER BY id DESC LIMIT 1').get(u.id);
    if (inv && inv.role) return { kind: 'invite', label: `הזמנה אישית · ${inv.verified_channel === 'whatsapp' ? 'הטלפון שהוזמן אומת בקוד בוואטסאפ' : inv.claim_email && inv.claim_email === inv.contact ? 'הדוא״ל אומת בקוד ואושר על ידי המנהל' : 'הדוא״ל אומת בקוד'} · ${new Date(inv.used_at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' })}`, review: false };
    if (inv) return { kind: 'legacy-invite', label: 'הזמנה במנגנון הקודם (אימות פרטי קשר בקוד)', review: true };
    return { kind: 'unknown', label: 'מקור האישור לא ידוע', review: true };
  };
}

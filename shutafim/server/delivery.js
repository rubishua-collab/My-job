import crypto from 'node:crypto';
// שליחת דוא״ל דרך Resend (RESEND_API_KEY, MAIL_FROM). קודים, קישורים ומפתחות לא נכתבים ליומן השרת.

// ---------- דוא״ל הזמנה עם קוד אימות (Resend) ----------
// מחזיר { status, id, error }. status: sent (התקבל אצל הספק) / failed / not_configured.
// לא נרשמים ביומן השרת קוד, קישור או מפתח — רק קוד השגיאה של הספק.
const RESEND = () => (process.env.RESEND_API_URL || 'https://api.resend.com').replace(/\/$/, '');
export const mailConfigured = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
const resendError = (status, body) => {
  const m = String(body?.message || ''), n = String(body?.name || '');
  if (status === 401 || status === 403 && /api key/i.test(m) || /api_key/.test(n)) return 'מפתח ה-API של Resend שגוי, בוטל או חסר הרשאת שליחה';
  if (/testing emails|own email address|verify a domain/i.test(m)) return 'הדומיין של השולח לא אומת ב-Resend: בלי דומיין מאומת אפשר לשלוח רק לכתובת שאיתה נרשמת ל-Resend';
  if (/domain is not verified|not verified/i.test(m) || /invalid_from/.test(n)) return 'כתובת השולח (MAIL_FROM) לא מאומתת ב-Resend';
  if (status === 429) return 'חריגה ממכסת השליחה של Resend. נסה שוב מאוחר יותר';
  if (status === 422 && /to/i.test(m)) return 'כתובת הנמען נדחתה על ידי ספק הדיוור';
  return `ספק הדיוור החזיר שגיאה (${status}${n ? ' ' + n : ''})`;
};
// כתובת השולח: אם MAIL_FROM הוא כתובת בלבד (למשל invites@domain), מוצג שם שולח ברור — ״חשבון שותפים״ (או MAIL_FROM_NAME)
export function fromHeader() {
  const f = String(process.env.MAIL_FROM || '').trim();
  if (/<[^>]+>/.test(f)) return f;
  const name = String(process.env.MAIL_FROM_NAME || 'חשבון שותפים').replace(/["<>\r\n]/g, '').trim();
  return name ? `${name} <${f}>` : f;
}
const extra = () => (process.env.MAIL_REPLY_TO ? { reply_to: process.env.MAIL_REPLY_TO } : {});
const escH = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- דוא״ל ההזמנה ----------
// עברית מלאה מימין לשמאל, קוד גדול בספרות משמאל לימין (בלי תווים נסתרים בתוך הקוד), כפתור אחד, כתובת מלאה להעתקה,
// גרסת HTML וגרסת טקסט. בלי תמונות, בלי קישורים מקוצרים, בלי JavaScript ובלי מעקב פתיחה.
export function inviteMail({ to, name, link, site, code, expiresAt, codeMinutes, inviteHours }) {
  const until = new Date(expiresAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
  const hello = `שלום${name ? ' ' + name : ''},`;
  const subject = 'הזמנה אישית להצטרפות לחשבון שותפים';
  const text = [hello, '', 'הוזמנת על ידי מנהל המערכת להצטרף לחשבון שותפים.', '',
    'קוד האימות האישי שלך:', '', code, '', `הקוד בתוקף למשך ${codeMinutes} דקות. אם פג תוקפו — אפשר לבקש קוד חדש בעצמך, בלי הזמנה נוספת.`, '',
    ...(link ? ['להפעלת החשבון:', link, ''] : []),
    'אם הקישור אינו נפתח, אפשר להיכנס ישירות לאתר ולבחור באפשרות ״קיבלתי הזמנה – הפעלת חשבון״:', site, '',
    `ההזמנה אישית לכתובת ${to} ובתוקף למשך ${inviteHours} שעות (עד ${until}).`, 'אין להעביר את קוד האימות לאדם אחר.',
    'אם לא ציפית להזמנה זו, ניתן להתעלם מההודעה.', '', 'צוות חשבון שותפים'].join('\n');
  const btn = link || site;
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escH(subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f1ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ec"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:480px;background:#ffffff;border-radius:14px;font-family:Arial,Helvetica,sans-serif;text-align:right">
<tr><td style="padding:24px 24px 6px;font-size:17px;font-weight:bold;color:#14532d">חשבון שותפים</td></tr>
<tr><td style="padding:8px 24px;font-size:16px;line-height:1.6;color:#222222">${escH(hello)}<br>הוזמנת על ידי מנהל המערכת להצטרף לחשבון שותפים.</td></tr>
<tr><td style="padding:14px 24px 4px;font-size:15px;color:#333333">קוד האימות האישי שלך</td></tr>
<tr><td align="center" style="padding:6px 24px 6px"><table role="presentation" cellpadding="0" cellspacing="0" dir="ltr"><tr><td dir="ltr" style="font-family:Menlo,Consolas,'Courier New',monospace;font-size:32px;font-weight:bold;letter-spacing:6px;color:#111111;background:#f3f1ec;border-radius:10px;padding:12px 18px;text-align:center">${escH(code)}</td></tr></table></td></tr>
<tr><td style="padding:4px 24px 14px;font-size:14px;color:#555555;text-align:center">הקוד בתוקף למשך ${codeMinutes} דקות</td></tr>
<tr><td align="center" style="padding:4px 24px 18px"><a href="${escH(btn)}" style="display:inline-block;background:#15803d;color:#ffffff;font-size:18px;font-weight:bold;text-decoration:none;padding:14px 34px;border-radius:10px">הפעלת החשבון</a></td></tr>
<tr><td style="padding:0 24px 8px;font-size:14px;line-height:1.6;color:#333333">אם הכפתור אינו פעיל, ניתן להיכנס ישירות לאתר ולבחור באפשרות <b>״קיבלתי הזמנה – הפעלת חשבון״</b>:</td></tr>
<tr><td dir="ltr" style="padding:0 24px 10px;font-size:14px;text-align:left;word-break:break-all;color:#14532d">${escH(site)}</td></tr>
${link ? `<tr><td style="padding:0 24px 6px;font-size:13px;color:#555555">או העתק והדבק בדפדפן את קישור ההפעלה האישי:</td></tr>
<tr><td dir="ltr" style="padding:0 24px 14px;font-size:13px;text-align:left;word-break:break-all;color:#14532d">${escH(link)}</td></tr>` : ''}
<tr><td style="padding:12px 24px;font-size:13px;line-height:1.7;color:#555555;border-top:1px solid #eeeeee">ההזמנה אישית ובתוקף למשך ${inviteHours} שעות (עד ${escH(until)}).<br><b>אין להעביר את קוד האימות לאדם אחר.</b><br>אם לא ציפית להזמנה זו, ניתן להתעלם מההודעה.</td></tr>
<tr><td style="padding:4px 24px 22px;font-size:13px;color:#777777">צוות חשבון שותפים</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
export async function sendInviteMail(args) {
  if (!mailConfigured()) return { status: 'not_configured', error: 'שירות הדיוור לא מוגדר בשרת (RESEND_API_KEY ו-MAIL_FROM)' };
  const { subject, text, html } = inviteMail(args);
  try {
    const res = await fetch(RESEND() + '/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromHeader(), to: [args.to], subject, text, html, ...extra() }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.id) return { status: 'sent', id: String(body.id) };
    console.error('שליחת דוא״ל הזמנה נכשלה:', res.status, body?.name || '');
    return { status: 'failed', error: resendError(res.status, body) };
  } catch (e) {
    console.error('שליחת דוא״ל הזמנה נכשלה:', e.name);
    return { status: 'failed', error: 'אין חיבור לספק הדיוור (תקלת רשת או פסק זמן)' };
  }
}
// אימות חתימה של דיווח מסירה מ-Resend (תקן Svix). מחזיר את האירוע, או null אם החתימה לא תקינה / לא הוגדר סוד.
export function verifyMailWebhook(headers, raw) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret || typeof raw !== 'string') return null;
  const id = headers['svix-id'], ts = headers['svix-timestamp'], sig = String(headers['svix-signature'] || '');
  if (!id || !ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return null;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const want = crypto.createHmac('sha256', key).update(`${id}.${ts}.${raw}`).digest();
  const ok = sig.split(' ').some(p => { const [v, b] = p.split(','); if (v !== 'v1' || !b) return false; const got = Buffer.from(b, 'base64'); return got.length === want.length && crypto.timingSafeEqual(got, want); });
  if (!ok) return null;
  try { return JSON.parse(raw); } catch { return null; }
}
// מצב המסירה לפי ספק הדיוור. delivered רק כשהספק מאשר מסירה לתיבת הנמען.
const EVENT = { delivered: 'delivered', opened: 'delivered', clicked: 'delivered', bounced: 'bounced', complained: 'complained', delivery_delayed: 'delayed', failed: 'failed', canceled: 'failed', sent: 'sent', queued: 'sent', scheduled: 'sent' };
export async function mailStatus(id) {
  if (!mailConfigured() || !id) return null;
  try {
    const res = await fetch(RESEND() + '/emails/' + encodeURIComponent(id), { signal: AbortSignal.timeout(6000), headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` } });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) return { status: null, note: 'למפתח ה-API אין הרשאה לקרוא את מצב המסירה. כדי לראות ״נמסר״ צור ב-Resend מפתח עם Full access' };
    if (!res.ok) return null;
    const st = EVENT[body.last_event] || 'sent';
    return { status: st, error: st === 'bounced' ? 'תיבת הנמען דחתה את ההודעה (כתובת לא קיימת, תיבה מלאה או חסימה)' : st === 'complained' ? 'הנמען סימן את ההודעה כדואר זבל' : st === 'failed' ? 'ספק הדיוור לא הצליח לשלוח את ההודעה' : st === 'delayed' ? 'שרת הנמען מעכב את המסירה; הספק ינסה שוב' : null };
  } catch { return null; }
}

// ---------- קוד אימות חד-פעמי בדוא״ל (כניסה, שחזור סיסמה, שינוי סיסמה/דוא״ל, אימות חוזר) ----------
export async function sendCodeMail({ to, name, code, minutes, purpose }) {
  if (!mailConfigured()) return { status: 'not_configured', error: 'שירות הדיוור לא מוגדר בשרת (RESEND_API_KEY ו-MAIL_FROM)' };
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const text = [`שלום ${name || ''},`, '', 'קוד האימות שלך הוא:', '', code, '', `הקוד תקף למשך ${minutes} דקות ולשימוש חד-פעמי בלבד.`, purpose ? `הקוד נוצר עבור: ${purpose}.` : '', '',
    'אין להעביר את הקוד לאדם אחר.', '', 'אם לא ביקשת את הקוד, יש להתעלם מהודעה זו ולדווח למנהל המערכת.', '', 'צוות חשבון שותפים.'].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
  const html = `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f3f1ec;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:440px;background:#fff;border-radius:14px;padding:28px 24px;text-align:right" dir="rtl">
<tr><td style="font-size:15px;color:#1b4d3e;font-weight:bold;padding-bottom:18px">חשבון שותפים</td></tr>
<tr><td style="font-size:16px;color:#222;line-height:1.6">שלום ${esc(name || '')},<br>קוד האימות שלך הוא:</td></tr>
<tr><td align="center" style="padding:20px 0"><div dir="ltr" style="display:inline-block;font-size:34px;font-weight:bold;letter-spacing:8px;color:#111;background:#f3f1ec;border-radius:10px;padding:12px 20px;font-family:Menlo,Consolas,monospace;user-select:all">${esc(code)}</div></td></tr>
<tr><td style="font-size:15px;color:#333;line-height:1.7">הקוד תקף למשך ${minutes} דקות ולשימוש חד-פעמי בלבד.${purpose ? `<br><span style="color:#666">הקוד נוצר עבור: ${esc(purpose)}.</span>` : ''}<br><b>אין להעביר את הקוד לאדם אחר.</b></td></tr>
<tr><td style="font-size:13px;color:#777;line-height:1.6;padding-top:18px;border-top:1px solid #eee">אם לא ביקשת את הקוד, יש להתעלם מהודעה זו ולדווח למנהל המערכת.<br>צוות חשבון שותפים.</td></tr>
</table></td></tr></table></body></html>`;
  try {
    const res = await fetch(RESEND() + '/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromHeader(), to: [to], subject: 'קוד האימות שלך – חשבון שותפים', text, html, ...extra() }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.id) return { status: 'sent', id: String(body.id) };
    console.error('שליחת קוד אימות נכשלה:', res.status, body?.name || '');
    return { status: 'failed', error: resendError(res.status, body) };
  } catch (e) {
    console.error('שליחת קוד אימות נכשלה:', e.name);
    return { status: 'failed', error: 'אין חיבור לספק הדיוור (תקלת רשת או פסק זמן)' };
  }
}

// ---------- קוד אימות בוואטסאפ (WhatsApp Business Cloud API של Meta) ----------
// פעיל רק אם הוגדרו WHATSAPP_TOKEN ו-WHATSAPP_PHONE_ID (שירות של Meta; ייתכנו עלויות — מוגדר רק באישור בעל המערכת).
// בלי הגדרה: האימות בוואטסאפ ״לא זמין״, והמערכת עוברת אוטומטית לקוד בדוא״ל. הקוד לא נרשם ביומן השרת.
// התבנית (WHATSAPP_TEMPLATE, ברירת מחדל verify_code) היא תבנית אימות מאושרת ב-Meta עם פרמטר אחד — הקוד — וכפתור העתקת קוד.
export const waConfigured = () => !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);
export async function sendWhatsAppCode({ to, code }) {
  if (!waConfigured()) return { status: 'not_configured', error: 'שליחת קודים בוואטסאפ לא מוגדרת בשרת' };
  const base = (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');
  const components = [{ type: 'body', parameters: [{ type: 'text', text: code }] }];
  if (process.env.WHATSAPP_TEMPLATE_BUTTON !== '0') components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] });
  try {
    const res = await fetch(`${base}/${encodeURIComponent(process.env.WHATSAPP_PHONE_ID)}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: process.env.WHATSAPP_TEMPLATE || 'verify_code', language: { code: process.env.WHATSAPP_LANG || 'he' }, components } }),
    });
    const body = await res.json().catch(() => ({}));
    const id = body?.messages?.[0]?.id;
    if (res.ok && id) return { status: 'sent', id: String(id) };
    console.error('שליחת קוד בוואטסאפ נכשלה:', res.status, body?.error?.code || '');
    return { status: 'failed', error: res.status === 401 ? 'מפתח הגישה של וואטסאפ שגוי או פג' : `שירות וואטסאפ החזיר שגיאה (${res.status}${body?.error?.code ? ' ' + body.error.code : ''})` };
  } catch (e) {
    console.error('שליחת קוד בוואטסאפ נכשלה:', e.name);
    return { status: 'failed', error: 'אין חיבור לשירות וואטסאפ (תקלת רשת או פסק זמן)' };
  }
}

// ---------- הודעה קצרה בדוא״ל (בלי קודים) ----------
export async function sendNoticeMail({ to, name, subject, lines }) {
  if (!mailConfigured()) return { status: 'not_configured' };
  const text = [`שלום ${name || ''},`, '', ...lines, '', 'צוות חשבון שותפים'].join('\n');
  const html = `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;background:#f3f1ec;padding:24px 12px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:440px;background:#fff;border-radius:14px;padding:24px;text-align:right" dir="rtl">
<tr><td style="font-size:15px;color:#14532d;font-weight:bold;padding-bottom:14px">חשבון שותפים</td></tr>
<tr><td style="font-size:15px;color:#222;line-height:1.7">שלום ${escH(name || '')},<br>${lines.map(l => /^https?:\/\//.test(l) ? `<span dir="ltr" style="word-break:break-all">${escH(l)}</span>` : escH(l)).join('<br>')}</td></tr>
<tr><td style="font-size:13px;color:#777;padding-top:16px">צוות חשבון שותפים</td></tr></table></td></tr></table></body></html>`;
  try {
    const res = await fetch(RESEND() + '/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromHeader(), to: [to], subject, text, html, ...extra() }),
    });
    const body = await res.json().catch(() => ({}));
    return res.ok && body.id ? { status: 'sent', id: String(body.id) } : { status: 'failed', error: resendError(res.status, body) };
  } catch { return { status: 'failed', error: 'אין חיבור לספק הדיוור' }; }
}

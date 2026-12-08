// שליחת קוד אימות לפרטי הקשר שבהזמנה.
// דוא״ל: Resend (RESEND_API_KEY, MAIL_FROM). SMS: Twilio (TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM).
// כשלא הוגדר שירות שליחה: הקוד מוצג רק למנהל הראשי (מחובר עם אימות דו-שלבי), והוא מוסר אותו לשותף בעצמו.
export async function sendCode(type, to, code) {
  const text = `קוד האימות שלך לחשבון שותפים: ${code}. הקוד תקף ל-15 דקות. אם לא ביקשת — התעלם מההודעה.`;
  try {
    if (type === 'email' && process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject: 'קוד אימות — חשבון שותפים', text }),
      });
      if (res.ok) return { via: 'email' };
      console.error('Resend', res.status, await res.text().catch(() => ''));
    }
    if (type === 'phone' && process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM) {
      const intl = '+972' + to.replace(/^0/, '');
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_SID}/Messages.json`, {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Basic ' + Buffer.from(`${process.env.TWILIO_SID}:${process.env.TWILIO_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ To: intl, From: process.env.TWILIO_FROM, Body: text }),
      });
      if (res.ok) return { via: 'sms' };
      console.error('Twilio', res.status, await res.text().catch(() => ''));
    }
  } catch (e) { console.error('sendCode', e.message); }
  return { via: 'manual', manual: true };
}

// הזמנה אישית בדוא״ל: קישור חד-פעמי ומוגבל בזמן. בלי שירות דוא״ל מוגדר — המנהל שולח את הקישור בעצמו.
export async function sendInvite(to, name, link, expiresAt) {
  if (!(process.env.RESEND_API_KEY && process.env.MAIL_FROM)) return 'manual';
  const until = new Date(expiresAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
  const text = `שלום ${name || ''},\nהוזמנת לחשבון שותפים. הקישור אישי, חד-פעמי ובתוקף עד ${until}:\n${link}\nבפתיחה תתבקש לאמת את כתובת הדוא״ל הזו בקוד, ולהגדיר שם משתמש, סיסמה ואימות דו-שלבי.\nאם לא ציפית להזמנה — התעלם מההודעה.`;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject: 'הזמנה לחשבון שותפים', text }),
    });
    if (res.ok) return 'email';
    console.error('Resend invite', res.status, await res.text().catch(() => ''));
  } catch (e) { console.error('sendInvite', e.message); }
  return 'manual';
}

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
export async function sendInviteMail({ to, name, link, code, expiresAt, codeMinutes }) {
  if (!mailConfigured()) return { status: 'not_configured', error: 'שירות הדיוור לא מוגדר בשרת (RESEND_API_KEY ו-MAIL_FROM)' };
  const until = new Date(expiresAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
  const text = [`שלום${name ? ' ' + name : ''},`, '', 'הוזמנת להצטרף לחשבון שותפים.', '',
    `קוד האימות שלך: ${code}`, `הקוד תקף ${codeMinutes} דקות. אם פג תוקפו — אפשר לבקש קוד חדש מתוך דף ההפעלה.`, '',
    `דף ההפעלה (אישי, בתוקף עד ${until}):`, link, '',
    `ההזמנה תקפה רק לכתובת ${to}. אחרי הזנת הקוד תבחר שם משתמש וסיסמה קבועים.`, 'אם לא ציפית להזמנה — התעלם מההודעה.'].join('\n');
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6">
<p>שלום${name ? ' ' + esc(name) : ''},</p><p>הוזמנת להצטרף לחשבון שותפים.</p>
<p>קוד האימות שלך:<br><b style="font-size:28px;letter-spacing:4px;direction:ltr;display:inline-block">${esc(code)}</b><br>הקוד תקף ${codeMinutes} דקות.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#1f6f5c;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">לדף ההפעלה</a></p>
<p style="color:#666;font-size:13px">הקישור אישי ובתוקף עד ${esc(until)}. ההזמנה תקפה רק לכתובת ${esc(to)}.<br>אם לא ציפית להזמנה — התעלם מההודעה.</p></div>`;
  try {
    const res = await fetch(RESEND() + '/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject: 'קוד הפעלה לחשבון שותפים', text, html }),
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

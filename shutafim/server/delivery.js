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
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject: 'קוד האימות שלך – חשבון שותפים', text, html }),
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

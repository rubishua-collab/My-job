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

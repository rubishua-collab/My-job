/** שליחת מיילים דרך Resend – רק בצד השרת. */

export function mailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

const FROM = () => process.env.MAIL_FROM || 'יומן סוכנים <onboarding@resend.dev>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function wrap(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="he" dir="rtl"><body style="margin:0;padding:24px;background:#f3f4f6;font-family:Arial,sans-serif;direction:rtl;text-align:right">
<div style="max-width:440px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;color:#101418">
<h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>${bodyHtml}
<p style="font-size:12px;color:#6b7280;margin-top:24px">הודעה אוטומטית ממערכת יומן סוכנים. אם לא ביקשת אותה, אפשר להתעלם.</p>
</div></body></html>`;
}

export async function sendMail(to: string, subject: string, html: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: 'שירות המייל עוד לא הוגדר בשרת.' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM(), to: [to], subject, html, text }),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { message?: string };
      console.error('resend', res.status, j.message);
      return { ok: false, error: 'שליחת המייל נכשלה. נסה שוב בעוד רגע.' };
    }
    return { ok: true };
  } catch (e) {
    console.error('resend', e);
    return { ok: false, error: 'שליחת המייל נכשלה. נסה שוב בעוד רגע.' };
  }
}

const PURPOSE: Record<string, string> = {
  activate: 'הפעלת החשבון',
  login: 'כניסה למערכת',
  reset: 'איפוס סיסמה',
  danger: 'אישור פעולה רגישה',
};

export function codeMail(code: string, purpose: string) {
  const what = PURPOSE[purpose] ?? 'אימות';
  const subject = `קוד אימות ל${what}: ${code}`;
  const html = wrap(
    `קוד אימות ל${what}`,
    `<p style="font-size:15px">הקוד שלך:</p>
<p style="font-size:32px;font-weight:bold;letter-spacing:6px;direction:ltr;text-align:center;margin:16px 0">${esc(code)}</p>
<p style="font-size:14px">הקוד תקף ל-5 דקות ולשימוש אחד בלבד. אל תמסור אותו לאף אחד.</p>`,
  );
  const text = `קוד אימות ל${what}: ${code}\nהקוד תקף ל-5 דקות ולשימוש אחד בלבד. אל תמסור אותו לאף אחד.`;
  return { subject, html, text };
}

export function inviteMail(fullName: string, link: string, expiresText: string) {
  const subject = 'הזמנה למערכת יומן סוכנים';
  const html = wrap(
    `שלום ${fullName || ''}`.trim(),
    `<p style="font-size:15px">הוזמנת להצטרף למערכת יומן סוכנים.</p>
<p style="text-align:center;margin:24px 0"><a href="${esc(link)}" style="background:#101418;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-size:16px">פתיחת ההזמנה</a></p>
<p style="font-size:14px">ההזמנה אישית, חד-פעמית ותקפה עד ${esc(expiresText)}. בפתיחה יישלח אליך קוד אימות למייל הזה.</p>`,
  );
  const text = `שלום ${fullName}\nהוזמנת להצטרף למערכת יומן סוכנים.\nלפתיחת ההזמנה: ${link}\nההזמנה אישית, חד-פעמית ותקפה עד ${expiresText}.`;
  return { subject, html, text };
}

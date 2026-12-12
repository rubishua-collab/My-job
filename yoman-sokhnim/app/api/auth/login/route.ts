/**
 * כניסה בשני שלבים: (1) שם משתמש/מייל + סיסמה → קוד למייל; (2) קוד → חיבור מאומת.
 * חיבור שלא עבר קוד לא רואה שום נתון (כללי מסד הנתונים דורשים חיבור מאומת).
 */
import { clientIp, fail, securityLog, serviceDb, str } from '@/lib/server/db';
import { rateOk } from '@/lib/server/db';
import { issueCode, verifyCode, VERIFY_MSG } from '@/lib/server/codes';
import { checkPassword, openVerifiedSession } from '@/lib/server/session';
import { findProfile } from '@/lib/server/users';
import { maskEmail } from '@/lib/server/db';
import { mailConfigured } from '@/lib/server/mail';

export const runtime = 'nodejs';
const BAD = 'שם המשתמש או הסיסמה לא נכונים';

export async function POST(req: Request) {
  const svc = serviceDb();
  if (!svc) return fail(503, 'הכניסה עוד לא הוגדרה בשרת.');
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);
  const login = str(body.login, 200);
  const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const ip = clientIp(req);
  const ua = req.headers.get('user-agent') || '';
  if (!login || !password) return fail(400, 'יש למלא שם משתמש וסיסמה.');

  if (!(await rateOk(svc, `login:ip:${ip}`, 30, 900))) return fail(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה.');
  if (!(await rateOk(svc, `login:user:${login.toLowerCase()}`, 10, 900))) {
    await securityLog(svc, 'login.rate_limited', null, null, { login: login.slice(0, 60), ip });
    return fail(429, 'יותר מדי ניסיונות לחשבון הזה. נסה שוב בעוד רבע שעה.');
  }

  const p = await findProfile(svc, login);
  const { data: owner } = await svc.from('app_owner').select('user_id').maybeSingle();
  const isOwner = !!p && owner?.user_id === p.user_id;
  if (!p || !p.email || (p.status !== 'active' && !isOwner)) {
    await securityLog(svc, 'login.failed', p?.user_id ?? null, null, { reason: p ? `status:${p.status}` : 'unknown_user', ip });
    return fail(401, p && (p.status === 'blocked' || p.status === 'frozen') ? 'החשבון חסום. יש לפנות למנהל המערכת.' : BAD);
  }

  if (action === 'start') {
    const uid = await checkPassword(p.email, password);
    if (!uid) {
      await securityLog(svc, 'login.failed', p.user_id, null, { reason: 'password', ip });
      // 3 ניסיונות כושלים ברבע שעה → התראה למנהל (פעם אחת)
      const since = new Date(Date.now() - 15 * 60_000).toISOString();
      const { count } = await svc.from('security_log').select('id', { count: 'exact', head: true }).eq('actor', p.user_id).eq('action', 'login.failed').gte('at', since);
      if (count === 3) await securityLog(svc, 'login.failed_repeated', p.user_id, null, { ip });
      return fail(401, BAD);
    }
    // מניעת נעילה: כל עוד המנהל הראשי לא נכנס אף פעם עם קוד, אם המייל לא מוגדר או נכשל – נכנס בסיסמה בלבד
    let ownerFallback = false;
    if (isOwner) {
      const { data: enf } = await svc.from('app_settings').select('value').eq('key', 'owner_otp_enforced').maybeSingle();
      ownerFallback = enf?.value !== true;
      if (ownerFallback && !mailConfigured()) return Response.json({ direct: true, email: p.email });
    }
    const r = await issueCode(svc, { email: p.email, purpose: 'login', userId: p.user_id });
    if (!r.ok && ownerFallback && r.status !== 429) {
      await securityLog(svc, 'login.owner_fallback', p.user_id, null, { reason: 'mail_failed', ip });
      return Response.json({ direct: true, email: p.email });
    }
    if (!r.ok) return fail(r.status, r.error);
    return Response.json({ ok: true, email: maskEmail(p.email) });
  }

  if (action === 'verify') {
    const v = await verifyCode(svc, p.email, 'login', str(body.code, 10));
    if (v !== 'ok') {
      await securityLog(svc, 'login.code_failed', p.user_id, null, { reason: v, ip });
      return fail(401, VERIFY_MSG[v]);
    }
    const s = await openVerifiedSession(svc, p.email, password, { userAgent: ua, ip });
    if (!s) return fail(401, BAD);
    await securityLog(svc, 'login.verified', p.user_id, null, { ip, ua: ua.slice(0, 200) });
    // אחרי כניסה ראשונה מוצלחת עם קוד – גם המנהל הראשי מחויב בקוד מכאן והלאה
    if (isOwner) await svc.from('app_settings').update({ value: true, updated_at: new Date().toISOString() }).eq('key', 'owner_otp_enforced');
    return Response.json({ access_token: s.access_token, refresh_token: s.refresh_token });
  }
  return fail(400, 'בקשה לא תקינה.');
}

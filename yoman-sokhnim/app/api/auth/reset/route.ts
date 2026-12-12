/** שחזור סיסמה – רק למשתמש פעיל, רק דרך המייל המאומת שלו. לא עוקף הזמנה. */
import { clientIp, fail, rateOk, securityLog, serviceDb, str } from '@/lib/server/db';
import { issueCode, verifyCode, VERIFY_MSG } from '@/lib/server/codes';
import { findProfile } from '@/lib/server/users';

export const runtime = 'nodejs';
const SENT = 'אם החשבון קיים ופעיל, נשלח קוד למייל שלו.';

export async function POST(req: Request) {
  const svc = serviceDb();
  if (!svc) return fail(503, 'השחזור עוד לא הוגדר בשרת.');
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);
  const login = str(body.login, 200);
  const ip = clientIp(req);
  if (!login) return fail(400, 'יש למלא שם משתמש או מייל.');
  if (!(await rateOk(svc, `reset:ip:${ip}`, 10, 900))) return fail(429, 'יותר מדי ניסיונות. נסה שוב מאוחר יותר.');
  const p = await findProfile(svc, login);
  const { data: owner } = await svc.from('app_owner').select('user_id').maybeSingle();
  const allowed = !!p && !!p.email && (p.status === 'active' || owner?.user_id === p.user_id);

  if (action === 'start') {
    if (allowed) {
      const r = await issueCode(svc, { email: p!.email!, purpose: 'reset', userId: p!.user_id });
      if (!r.ok && r.status === 429) return fail(429, r.error);
    }
    return Response.json({ ok: true, message: SENT });
  }

  if (action === 'finish') {
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) return fail(400, 'הסיסמה צריכה להיות באורך 8 תווים לפחות.');
    if (!allowed) return fail(401, VERIFY_MSG.missing);
    const v = await verifyCode(svc, p!.email!, 'reset', str(body.code, 10));
    if (v !== 'ok') return fail(401, VERIFY_MSG[v]);
    const { error } = await svc.auth.admin.updateUserById(p!.user_id, { password });
    if (error) return fail(400, 'לא ניתן לקבוע את הסיסמה הזאת. נסה סיסמה חזקה יותר.');
    // ניתוק כל החיבורים הקודמים
    await svc.from('verified_sessions').update({ revoked_at: new Date().toISOString() }).eq('user_id', p!.user_id).is('revoked_at', null);
    await securityLog(svc, 'password.reset', p!.user_id, null, { ip });
    return Response.json({ ok: true });
  }
  return fail(400, 'בקשה לא תקינה.');
}

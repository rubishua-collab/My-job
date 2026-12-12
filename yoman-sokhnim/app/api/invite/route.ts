/**
 * הפעלת חשבון מהזמנה: בדיקת קישור → קוד למייל של המוזמן → בחירת סיסמה.
 * גם אם הקישור הועבר לאדם אחר – בלי הקוד מהמייל של המוזמן אי אפשר להפעיל.
 */
import { clientIp, fail, maskEmail, rateOk, securityLog, serviceDb, str } from '@/lib/server/db';
import { issueCode, verifyCode, VERIFY_MSG } from '@/lib/server/codes';
import { findValidInvite } from '@/lib/server/invites';
import { openVerifiedSession } from '@/lib/server/session';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const svc = serviceDb();
  if (!svc) return fail(503, 'ההזמנות עוד לא הוגדרו בשרת.');
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);
  const ip = clientIp(req);
  if (!(await rateOk(svc, `invite:ip:${ip}`, 40, 900))) return fail(429, 'יותר מדי ניסיונות. נסה שוב בעוד רבע שעה.');

  const found = await findValidInvite(svc, body.token);
  if ('error' in found) return fail(410, found.error);
  const inv = found.invite;

  if (action === 'check') {
    return Response.json({ fullName: inv.full_name, email: maskEmail(inv.email), username: inv.username });
  }

  if (action === 'send-code') {
    const r = await issueCode(svc, { email: inv.email, purpose: 'activate', inviteId: inv.id });
    if (!r.ok) return fail(r.status, r.error);
    return Response.json({ ok: true, email: maskEmail(inv.email) });
  }


  if (action === 'activate') {
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8 || password.length > 128) return fail(400, 'הסיסמה צריכה להיות באורך 8 תווים לפחות.');
    const v = await verifyCode(svc, inv.email, 'activate', str(body.code, 10));
    if (v !== 'ok') return fail(401, VERIFY_MSG[v]);

    // מסמנים את ההזמנה כמנוצלת לפני יצירת המשתמש – מונע הפעלה כפולה במקביל
    const { data: claimed } = await svc
      .from('invites')
      .update({ status: 'used', token_hash: null, activated_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', inv.id)
      .eq('status', 'pending')
      .select('id');
    if (!claimed?.length) return fail(410, 'ההזמנה כבר נוצלה.');
    const undoClaim = () =>
      svc.from('invites').update({ status: 'pending', activated_at: null, updated_at: new Date().toISOString() }).eq('id', inv.id);

    const { data: created, error: cErr } = await svc.auth.admin.createUser({ email: inv.email, password, email_confirm: true });
    if (cErr || !created.user) {
      await undoClaim();
      return fail(409, /already|registered|exists/i.test(cErr?.message ?? '') ? 'כבר קיים חשבון עם המייל הזה. יש לפנות למנהל המערכת.' : 'לא ניתן ליצור את החשבון. נסה סיסמה חזקה יותר.');
    }
    const userId = created.user.id;
    const { error: pErr } = await svc.from('profiles').upsert({
      user_id: userId,
      full_name: inv.full_name,
      username: inv.username,
      phone: inv.phone,
      email: inv.email,
      role: inv.role,
      agent_name: inv.agent_name,
      partner_name: inv.partner_name,
      status: 'active',
    });
    if (pErr) {
      await svc.auth.admin.deleteUser(userId);
      await undoClaim();
      return fail(409, /username/i.test(pErr.message) ? 'שם המשתמש תפוס. יש לפנות למנהל המערכת.' : 'לא ניתן ליצור את החשבון.');
    }
    // הרשאות לדפים שעדיין קיימים בלבד
    const sheetIds = Object.keys(inv.sheet_perms ?? {});
    if (sheetIds.length) {
      const { data: sheets } = await svc.from('sheets').select('id').in('id', sheetIds);
      const rows = (sheets ?? []).map((s: { id: string }) => ({ sheet_id: s.id, user_id: userId, perms: inv.sheet_perms[s.id] ?? {} }));
      if (rows.length) await svc.from('sheet_members').insert(rows);
    }
    await svc.from('invites').update({ user_id: userId }).eq('id', inv.id);
    await securityLog(svc, 'invite.activated', userId, inv.id, { ip });

    const s = await openVerifiedSession(svc, inv.email, password, { userAgent: req.headers.get('user-agent') || '', ip });
    return Response.json({ ok: true, access_token: s?.access_token, refresh_token: s?.refresh_token });
  }
  return fail(400, 'בקשה לא תקינה.');
}

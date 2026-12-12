/** ניהול הזמנות – המנהל הראשי בלבד. הקישור המלא מוחזר פעם אחת ולא נשמר. */
import { fail, isEmail, requireOwner, securityLog, serviceDb, str } from '@/lib/server/db';
import { hashToken, newToken } from '@/lib/server/codes';
import { inviteMail, mailConfigured, sendMail } from '@/lib/server/mail';
import { ISRAEL_TIME } from '@/lib/server/invites';

export const runtime = 'nodejs';

const ROLES = ['admin', 'agent', 'partner', 'viewer'];
const PERM_KEYS = new Set([
  'view', 'add', 'edit', 'delete', 'upload_images', 'use_claude', 'answer_claude', 'approve_insert', 'reports', 'history',
  'saves', 'pdf', 'excel', 'expenses', 'income', 'profit_split', 'balances', 'close_account',
]);

function cleanPerms(v: unknown): Record<string, Record<string, boolean>> {
  const out: Record<string, Record<string, boolean>> = {};
  if (!v || typeof v !== 'object') return out;
  for (const [sheet, perms] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[0-9a-f-]{36}$/i.test(sheet) || !perms || typeof perms !== 'object') continue;
    const p: Record<string, boolean> = {};
    for (const [k, on] of Object.entries(perms as Record<string, unknown>)) if (PERM_KEYS.has(k) && on === true) p[k] = true;
    out[sheet] = p;
  }
  return out;
}

const hoursOf = (v: unknown) => Math.min(24 * 30, Math.max(1, Math.round(Number(v) || 24)));

export async function POST(req: Request) {
  const who = await requireOwner(req);
  if (who instanceof Response) return who;
  const svc = serviceDb();
  if (!svc) return fail(503, 'ההזמנות עוד לא הוגדרו בשרת (חסר מפתח שרת).');
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);
  const origin = new URL(req.url).origin;

  const fields = () => {
    const email = str(body.email, 200).toLowerCase();
    const username = str(body.username, 40).toLowerCase() || null;
    return {
      email,
      full_name: str(body.full_name, 100),
      phone: str(body.phone, 30) || null,
      username,
      role: ROLES.includes(str(body.role, 20)) ? str(body.role, 20) : 'agent',
      agent_name: str(body.agent_name, 100) || null,
      partner_name: str(body.partner_name, 100) || null,
      sheet_perms: cleanPerms(body.sheet_perms),
      note: str(body.note, 500) || null,
    };
  };

  async function validate(f: ReturnType<typeof fields>, exceptInvite?: string): Promise<string | null> {
    if (!f.full_name) return 'יש למלא שם מלא.';
    if (!isEmail(f.email)) return 'כתובת המייל לא תקינה.';
    if (f.username && !/^[a-z0-9._-]{3,40}$/.test(f.username)) return 'שם משתמש: 3–40 תווים באנגלית, ספרות, נקודה או מקף.';
    const { data: p1 } = await svc!.from('profiles').select('user_id').ilike('email', f.email).limit(1);
    if (p1?.length) return 'כבר קיים משתמש עם המייל הזה.';
    if (f.username) {
      const { data: p2 } = await svc!.from('profiles').select('user_id').ilike('username', f.username).limit(1);
      if (p2?.length) return 'שם המשתמש תפוס.';
    }
    let q = svc!.from('invites').select('id,email,username').eq('status', 'pending').gt('expires_at', new Date().toISOString());
    if (exceptInvite) q = q.neq('id', exceptInvite);
    const { data: pend } = await q;
    if (pend?.some((i: { email: string }) => i.email.toLowerCase() === f.email)) return 'כבר יש הזמנה פתוחה למייל הזה. אפשר לשלוח אותה מחדש.';
    if (f.username && pend?.some((i: { username: string | null }) => i.username === f.username)) return 'שם המשתמש שמור להזמנה פתוחה אחרת.';
    return null;
  }

  async function deliver(id: string, email: string, fullName: string, token: string, expiresAt: string, viaEmail: boolean) {
    const link = `${origin}/invite?t=${token}`;
    let emailed: { ok: boolean; error?: string } | null = null;
    if (viaEmail) {
      const m = inviteMail(fullName, link, ISRAEL_TIME(expiresAt));
      emailed = await sendMail(email, m.subject, m.html, m.text);
    }
    return { id, link, expires_at: expiresAt, emailed };
  }

  if (action === 'create') {
    const f = fields();
    const err = await validate(f);
    if (err) return fail(400, err);
    const token = newToken();
    const expires_at = new Date(Date.now() + hoursOf(body.hours) * 3600_000).toISOString();
    const { data, error } = await svc
      .from('invites')
      .insert({ ...f, token_hash: hashToken(token), expires_at, sent_at: new Date().toISOString(), created_by: who.userId })
      .select('id')
      .single();
    if (error || !data) return fail(500, 'שמירת ההזמנה נכשלה.');
    await securityLog(svc, 'invite.created', who.userId, data.id, { role: f.role, sheets: Object.keys(f.sheet_perms).length });
    return Response.json(await deliver(data.id, f.email, f.full_name, token, expires_at, body.sendEmail === true));
  }

  if (action === 'status') return Response.json({ mail: mailConfigured() });

  const id = str(body.id, 40);
  const { data: inv } = await svc.from('invites').select('id,email,full_name,status').eq('id', id).maybeSingle();
  if (!inv) return fail(404, 'ההזמנה לא נמצאה.');

  if (action === 'resend') {
    if (inv.status !== 'pending') return fail(400, 'אפשר לשלוח מחדש רק הזמנה שעוד לא הופעלה ולא בוטלה.');
    const token = newToken(); // הקישור הקודם מפסיק לעבוד
    const expires_at = new Date(Date.now() + hoursOf(body.hours) * 3600_000).toISOString();
    await svc
      .from('invites')
      .update({ token_hash: hashToken(token), expires_at, sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', id);
    await svc.from('email_codes').update({ superseded: true }).eq('invite_id', id).is('used_at', null);
    await securityLog(svc, 'invite.resent', who.userId, id);
    return Response.json(await deliver(id, inv.email, inv.full_name, token, expires_at, body.sendEmail === true));
  }

  if (action === 'cancel') {
    if (inv.status !== 'pending') return fail(400, 'ההזמנה כבר לא פתוחה.');
    await svc.from('invites').update({ status: 'cancelled', token_hash: null, updated_at: new Date().toISOString() }).eq('id', id);
    await svc.from('email_codes').update({ superseded: true }).eq('invite_id', id).is('used_at', null);
    await securityLog(svc, 'invite.cancelled', who.userId, id);
    return Response.json({ ok: true });
  }

  if (action === 'update') {
    if (inv.status !== 'pending') return fail(400, 'אפשר לערוך רק הזמנה שעוד לא הופעלה.');
    const f = fields();
    const err = await validate(f, id);
    if (err) return fail(400, err);
    const emailChanged = f.email !== inv.email.toLowerCase();
    // שינוי מייל מבטל את הקישור הקיים – צריך לשלוח מחדש
    await svc
      .from('invites')
      .update({ ...f, ...(emailChanged ? { token_hash: null } : {}), updated_at: new Date().toISOString() })
      .eq('id', id);
    if (emailChanged) await svc.from('email_codes').update({ superseded: true }).eq('invite_id', id).is('used_at', null);
    await securityLog(svc, 'invite.updated', who.userId, id, { email_changed: emailChanged });
    return Response.json({ ok: true, needsResend: emailChanged });
  }

  return fail(400, 'בקשה לא תקינה.');
}

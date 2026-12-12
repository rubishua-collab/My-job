/** כלים לצד השרת בלבד. מפתח השרת (service role) לא מגיע לדפדפן לעולם. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://nkrspxfzxahopnjrvcpz.supabase.co';
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_QT4KywGNds_acAY0OoOu7Q_yQlMHq6b';

const noPersist = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export const fail = (status: number, error: string, extra?: Record<string, unknown>) => Response.json({ error, ...extra }, { status });

/** לקוח עם הרשאות מלאות – רק בשרת */
export function serviceDb(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;
  return createClient(SUPABASE_URL, key, noPersist);
}

/** לקוח ציבורי (לבדיקת סיסמה) */
export function anonDb(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_KEY, noPersist);
}

/** לקוח בשם המשתמש: כל פעולה עוברת דרך כללי ההרשאות של מסד הנתונים */
export function userDb(token: string): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_KEY, { ...noPersist, global: { headers: { Authorization: `Bearer ${token}` } } });
}

export function bearer(req: Request): string | null {
  return req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || null;
}

export function clientIp(req: Request): string {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
}

/** מזהה החיבור מתוך הטוקן (לא בודק חתימה – משתמשים רק אחרי שהטוקן התקבל מ-Supabase עצמו) */
export function sessionIdOf(accessToken: string): string | null {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8')) as { session_id?: string };
    return payload.session_id ?? null;
  } catch {
    return null;
  }
}

/** הגבלת קצב: מחזיר false אם עברו את המכסה בחלון הזמן */
export async function rateOk(svc: SupabaseClient, key: string, max: number, windowSec: number): Promise<boolean> {
  const since = new Date(Date.now() - windowSec * 1000).toISOString();
  const { count } = await svc.from('rate_events').select('id', { count: 'exact', head: true }).eq('key', key).gte('at', since);
  if ((count ?? 0) >= max) return false;
  await svc.from('rate_events').insert({ key });
  return true;
}

export async function securityLog(svc: SupabaseClient, action: string, actor: string | null, target?: string | null, details: Record<string, unknown> = {}) {
  await svc.from('security_log').insert({ action, actor, target: target ?? null, details });
}

/** בודק שהבקשה מגיעה מהמנהל הראשי בחיבור מאומת */
export async function requireOwner(req: Request): Promise<{ userId: string; email: string; token: string } | Response> {
  const token = bearer(req);
  if (!token) return fail(401, 'צריך להתחבר מחדש.');
  const db = userDb(token);
  const { data: u } = await db.auth.getUser(token);
  if (!u.user) return fail(401, 'צריך להתחבר מחדש.');
  const { data: ok } = await db.rpc('is_owner');
  if (ok !== true) {
    await db.rpc('log_security', { p_action: 'unauthorized_api', p_target: new URL(req.url).pathname, p_details: {} });
    return fail(403, 'הפעולה מותרת למנהל הראשי בלבד.');
  }
  return { userId: u.user.id, email: u.user.email ?? '', token };
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  const shown = name.length <= 2 ? name[0] : name.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(2, name.length - shown.length))}@${domain}`;
}

export const isEmail = (s: unknown): s is string => typeof s === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 200;
export const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

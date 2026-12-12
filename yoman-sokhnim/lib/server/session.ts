import type { SupabaseClient } from '@supabase/supabase-js';
import { anonDb, sessionIdOf } from './db';

/** מתחבר בשרת ומסמן את החיבור כמאומת. מחזיר טוקנים לדפדפן. */
export async function openVerifiedSession(
  svc: SupabaseClient,
  email: string,
  password: string,
  meta: { userAgent: string; ip: string },
): Promise<{ access_token: string; refresh_token: string; userId: string } | null> {
  const { data, error } = await anonDb().auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  const sid = sessionIdOf(data.session.access_token);
  if (!sid) return null;
  const { error: e2 } = await svc
    .from('verified_sessions')
    .insert({ session_id: sid, user_id: data.user.id, user_agent: meta.userAgent.slice(0, 300), ip: meta.ip });
  if (e2) return null;
  await svc.from('profiles').update({ last_login_at: new Date().toISOString() }).eq('user_id', data.user.id);
  return { access_token: data.session.access_token, refresh_token: data.session.refresh_token, userId: data.user.id };
}

/** בודק סיסמה בלי להשאיר חיבור פתוח */
export async function checkPassword(email: string, password: string): Promise<string | null> {
  const db = anonDb();
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  await db.auth.signOut({ scope: 'local' });
  return data.user.id;
}

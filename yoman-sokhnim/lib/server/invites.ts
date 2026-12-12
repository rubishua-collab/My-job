import type { SupabaseClient } from '@supabase/supabase-js';
import { hashToken } from './codes';

export interface InviteRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  username: string | null;
  role: string;
  agent_name: string | null;
  partner_name: string | null;
  sheet_perms: Record<string, Record<string, boolean>>;
  status: 'pending' | 'used' | 'cancelled';
  expires_at: string;
}

export const INVITE_MSG = {
  invalid: 'קישור ההזמנה לא תקין. ייתכן שנשלחה הזמנה חדשה במקומו.',
  cancelled: 'ההזמנה בוטלה. יש לפנות למנהל המערכת.',
  used: 'ההזמנה כבר נוצלה. אפשר להיכנס עם שם המשתמש והסיסמה.',
  expired: 'פג תוקף ההזמנה. יש לבקש מהמנהל הזמנה חדשה.',
};

/** מוצא הזמנה לפי הקישור ובודק שהיא בתוקף. כל הבדיקות בצד השרת. */
export async function findValidInvite(svc: SupabaseClient, token: unknown): Promise<{ invite: InviteRow } | { error: string }> {
  if (typeof token !== 'string' || token.length < 30 || token.length > 100) return { error: INVITE_MSG.invalid };
  const { data } = await svc
    .from('invites')
    .select('id,email,full_name,phone,username,role,agent_name,partner_name,sheet_perms,status,expires_at')
    .eq('token_hash', hashToken(token))
    .maybeSingle();
  const inv = data as InviteRow | null;
  if (!inv) return { error: INVITE_MSG.invalid };
  if (inv.status === 'cancelled') return { error: INVITE_MSG.cancelled };
  if (inv.status === 'used') return { error: INVITE_MSG.used };
  if (new Date(inv.expires_at).getTime() < Date.now()) return { error: INVITE_MSG.expired };
  return { invite: inv };
}

export const ISRAEL_TIME = (iso: string) =>
  new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso));

import type { SupabaseClient } from '@supabase/supabase-js';

export interface ProfileRow {
  user_id: string;
  email: string | null;
  username: string | null;
  status: string;
  full_name: string;
}

/** מוצא משתמש לפי שם משתמש או מייל */
export async function findProfile(svc: SupabaseClient, login: string): Promise<ProfileRow | null> {
  const l = login.trim().toLowerCase();
  if (!l) return null;
  const col = l.includes('@') ? 'email' : 'username';
  const { data } = await svc.from('profiles').select('user_id,email,username,status,full_name').ilike(col, l.replace(/[%_\\]/g, '\\$&')).limit(2);
  if (!data || data.length !== 1) return null;
  return data[0] as ProfileRow;
}

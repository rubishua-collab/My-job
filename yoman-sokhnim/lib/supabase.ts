import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// הכתובת והמפתח הציבורי (publishable) של Supabase. המפתח הזה מיועד לדפדפן:
// האבטחה נעשית בכללי RLS במסד הנתונים – כל משתמש רואה רק את השורות שלו.
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://nkrspxfzxahopnjrvcpz.supabase.co';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_QT4KywGNds_acAY0OoOu7Q_yQlMHq6b';

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!client) client = createClient(URL, KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

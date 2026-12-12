/** קריאה לנתיבי השרת של האתר, עם טוקן המשתמש אם מחובר */
import { sb } from './supabase';

export async function api<T = Record<string, unknown>>(path: string, body: Record<string, unknown>, withAuth = false): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (withAuth) {
    const token = (await sb().auth.getSession()).data.session?.access_token;
    if (!token) throw new Error('צריך להתחבר מחדש.');
    headers.Authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    throw new Error('אין חיבור לשרת. בדוק את האינטרנט ונסה שוב.');
  }
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `שגיאה ${res.status}`);
  return json;
}

/** מצב הכניסה עם טוקנים שהשרת החזיר אחרי אימות הקוד */
export async function adoptSession(t: { access_token?: string; refresh_token?: string }) {
  if (!t.access_token || !t.refresh_token) throw new Error('הכניסה נכשלה. נסה שוב.');
  const { error } = await sb().auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
  if (error) throw new Error('הכניסה נכשלה. נסה שוב.');
}

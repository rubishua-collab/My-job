/** קודי אימות בני 6 ספרות וקישורי הזמנה. נשמר רק גיבוב, לעולם לא הקוד עצמו. */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { rateOk } from './db';
import { codeMail, sendMail } from './mail';

export const CODE_TTL_MIN = 5;
export const CODE_MAX_ATTEMPTS = 5;
export type Purpose = 'activate' | 'login' | 'reset' | 'danger';

const pepper = () => process.env.CODE_PEPPER || process.env.SUPABASE_SERVICE_ROLE_KEY || 'dev-only';

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashCode(code: string, email: string, purpose: string): string {
  return createHmac('sha256', pepper()).update(`${email.toLowerCase()}|${purpose}|${code}`).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** יוצר קוד חדש, מבטל את הקודמים ושולח למייל */
export async function issueCode(
  svc: SupabaseClient,
  o: { email: string; purpose: Purpose; userId?: string | null; inviteId?: string | null },
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const email = o.email.toLowerCase();
  if (!(await rateOk(svc, `code:${o.purpose}:${email}:min`, 1, 40))) return { ok: false, status: 429, error: 'כבר נשלח קוד. אפשר לבקש קוד חדש בעוד כחצי דקה.' };
  if (!(await rateOk(svc, `code:${o.purpose}:${email}:hour`, 8, 3600))) return { ok: false, status: 429, error: 'נשלחו יותר מדי קודים. נסה שוב בעוד שעה.' };
  await svc.from('email_codes').update({ superseded: true }).eq('email', email).eq('purpose', o.purpose).is('used_at', null).eq('superseded', false);
  const code = newCode();
  const { error } = await svc.from('email_codes').insert({
    email,
    purpose: o.purpose,
    code_hash: hashCode(code, email, o.purpose),
    user_id: o.userId ?? null,
    invite_id: o.inviteId ?? null,
    expires_at: new Date(Date.now() + CODE_TTL_MIN * 60_000).toISOString(),
  });
  if (error) return { ok: false, status: 500, error: 'שגיאה ביצירת קוד. נסה שוב.' };
  const m = codeMail(code, o.purpose);
  const sent = await sendMail(email, m.subject, m.html, m.text);
  if (!sent.ok) return { ok: false, status: 502, error: sent.error ?? 'שליחת המייל נכשלה.' };
  return { ok: true };
}

export type VerifyResult = 'ok' | 'wrong' | 'expired' | 'locked' | 'missing';

export const VERIFY_MSG: Record<Exclude<VerifyResult, 'ok'>, string> = {
  wrong: 'הקוד שגוי. בדוק את המייל ונסה שוב.',
  expired: 'פג תוקף הקוד (5 דקות). בקש קוד חדש.',
  locked: 'יותר מדי ניסיונות שגויים. בקש קוד חדש.',
  missing: 'אין קוד פעיל. בקש קוד חדש.',
};

/** בודק קוד: חד-פעמי, 5 דקות, עד 5 ניסיונות. קוד שהוחלף בחדש – לא תקף. */
export async function verifyCode(svc: SupabaseClient, emailRaw: string, purpose: Purpose, codeRaw: string): Promise<VerifyResult> {
  const email = emailRaw.toLowerCase();
  const code = String(codeRaw ?? '').replace(/\D/g, '');
  const { data } = await svc
    .from('email_codes')
    .select('id,code_hash,attempts,expires_at')
    .eq('email', email)
    .eq('purpose', purpose)
    .is('used_at', null)
    .eq('superseded', false)
    .order('created_at', { ascending: false })
    .limit(1);
  const row = data?.[0] as { id: string; code_hash: string; attempts: number; expires_at: string } | undefined;
  if (!row) return 'missing';
  if (new Date(row.expires_at).getTime() < Date.now()) return 'expired';
  if (row.attempts >= CODE_MAX_ATTEMPTS) return 'locked';
  if (code.length !== 6 || !same(hashCode(code, email, purpose), row.code_hash)) {
    await svc.from('email_codes').update({ attempts: row.attempts + 1 }).eq('id', row.id);
    return row.attempts + 1 >= CODE_MAX_ATTEMPTS ? 'locked' : 'wrong';
  }
  // סימון כמשומש – רק אם עוד לא סומן (מונע שימוש כפול במקביל)
  const { data: used } = await svc.from('email_codes').update({ used_at: new Date().toISOString() }).eq('id', row.id).is('used_at', null).select('id');
  return used && used.length ? 'ok' : 'missing';
}

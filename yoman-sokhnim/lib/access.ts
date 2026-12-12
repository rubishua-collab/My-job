/**
 * הרשאות המשתמש המחובר – לתצוגה בלבד.
 * האכיפה האמיתית נעשית במסד הנתונים (כללי RLS ופונקציית has_perm), כך שגם מי שמשנה את הקוד בדפדפן לא יקבל גישה.
 */
import { sb } from './supabase';

export const NO_ACCESS_MSG = 'הגישה למערכת מוגבלת למשתמשים מורשים בלבד. יש לפנות למנהל המערכת לקבלת הזמנה.';

/** 18 ההרשאות לכל דף. ברירת המחדל של כל אחת: חסומה. */
export const PERMS = [
  ['view', 'צפייה בחשבון'],
  ['add', 'הוספת נתונים'],
  ['edit', 'עריכת נתונים'],
  ['delete', 'מחיקת רשומות בודדות'],
  ['upload_images', 'העלאת תמונות'],
  ['use_claude', 'שימוש ב-Claude'],
  ['answer_claude', 'מענה לשאלות Claude'],
  ['approve_insert', 'אישור הכנסת נתונים'],
  ['reports', 'צפייה בדוחות'],
  ['history', 'צפייה בהיסטוריה'],
  ['saves', 'צפייה בשמירות קודמות'],
  ['pdf', 'הורדת PDF'],
  ['excel', 'ייצוא Excel'],
  ['expenses', 'צפייה בהוצאות'],
  ['income', 'צפייה בהכנסות'],
  ['profit_split', 'צפייה בחלוקת רווחים'],
  ['balances', 'צפייה ביתרות'],
  ['close_account', 'ביצוע סגירת חשבון'],
] as const;
export type Perm = (typeof PERMS)[number][0];

export interface Access {
  isOwner: boolean;
  /** החשבון הוא של המנהל הראשי (גם אם החיבור עוד לא אומת) */
  ownerAccount: boolean;
  /** החיבור אומת בקוד מהמייל (או שאינו נדרש) */
  sessionOk: boolean;
  active: boolean;
  status: string | null;
  role: string | null;
  fullName: string | null;
  sheets: Record<string, Partial<Record<Perm, boolean>>>;
  /** אחרי כמה דקות בלי פעילות מתנתקים */
  idleMinutes: number;
  /** האם החיבור מחויב בקוד (ולכן גם בניתוק אחרי חוסר פעילות) */
  otpEnforced: boolean;
  notifyOff: string[];
}

export async function loadAccess(): Promise<Access> {
  const { data, error } = await sb().rpc('my_access');
  if (error) throw new Error(error.message);
  const d = (data ?? {}) as Record<string, unknown>;
  return {
    isOwner: d.is_owner === true,
    ownerAccount: d.owner_account === true,
    sessionOk: d.session_ok === true,
    active: d.active === true,
    status: (d.status as string) ?? null,
    role: (d.role as string) ?? null,
    fullName: (d.full_name as string) ?? null,
    sheets: (d.sheets as Access['sheets']) ?? {},
    idleMinutes: Number(d.idle_minutes) || 60,
    otpEnforced: d.owner_account === true ? d.owner_otp_enforced === true : true,
    notifyOff: Array.isArray(d.notify_off) ? (d.notify_off as string[]) : [],
  };
}

/** האם מותר למשתמש לבצע פעולה בדף. המנהל הראשי – תמיד. */
export function can(a: Access | null | undefined, sheetId: string, perm: Perm): boolean {
  if (!a) return false;
  if (a.isOwner) return true;
  return a.active && a.sheets[sheetId]?.[perm] === true;
}

/** רישום ביומן האבטחה. לא שומר סיסמאות או קודים. שגיאה כאן לא עוצרת את האתר. */
export async function logSecurity(action: 'login' | 'logout' | 'access_denied' | 'client.save_failed' | 'client.idle_logout', target?: string): Promise<void> {
  try {
    await sb().rpc('log_security', { p_action: action, p_target: target ?? null, p_details: { ua: navigator.userAgent.slice(0, 200) } });
  } catch {
    /* לא חוסם */
  }
}

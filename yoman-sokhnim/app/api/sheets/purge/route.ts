/**
 * מחיקת דף לצמיתות – המנהל הראשי בלבד, בחמישה שלבים:
 * שם הדף, סימון "הבנתי", סיסמה, קוד חד-פעמי במייל, ואישור סופי.
 * המחיקה עצמה רצה במסד הנתונים כפעולה אחת (הכול או כלום).
 */
import { fail, maskEmail, rateOk, requireOwner, securityLog, serviceDb, sessionIdOf, userDb, str } from '@/lib/server/db';
import { issueCode, verifyCode, VERIFY_MSG } from '@/lib/server/codes';
import { checkPassword } from '@/lib/server/session';
import { mailConfigured } from '@/lib/server/mail';
import { DELETE_ALL_PHRASE } from '@/lib/sheetFile';

export const runtime = 'nodejs';

const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);

export async function POST(req: Request) {
  const who = await requireOwner(req);
  if (who instanceof Response) return who;
  const svc = serviceDb();
  if (!svc) return fail(503, 'המחיקה לצמיתות עוד לא הוגדרה בשרת.');
  if (!mailConfigured()) return fail(503, 'שליחת מיילים לא מוגדרת, ולכן אי אפשר לאשר מחיקה לצמיתות.');
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);
  const all = body.all === true;
  const ids = Array.isArray(body.sheetIds) ? body.sheetIds.filter(isId).slice(0, 200) : [];
  const typed = str(body.typed, 200);

  if (!(await rateOk(svc, `purge:${who.userId}:${action}`, 12, 3600))) return fail(429, 'יותר מדי ניסיונות. נסה שוב בעוד שעה.');

  // הדפים שנבחרו חייבים להתקיים; "כל הדפים" = כל הדפים כולל הארכיון
  const { data: rows } = await svc.from('sheets').select('id,name');
  const allSheets = (rows ?? []) as { id: string; name: string }[];
  const targets = all ? allSheets : allSheets.filter((s) => ids.includes(s.id));
  if (!targets.length || (!all && targets.length !== ids.length)) return fail(400, 'הדף לא נמצא. רענן את המסך ונסה שוב.');
  const expected = all ? DELETE_ALL_PHRASE : targets.length === 1 ? targets[0].name.trim() : '';
  if (!expected || typed !== expected) return fail(400, all ? 'משפט האישור לא הוקלד בדיוק.' : 'שם הדף לא הוקלד בדיוק.');
  if (body.ack !== true) return fail(400, 'יש לסמן שקראת והבנת את השלכות המחיקה.');

  if (action === 'start') {
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    const ok = password ? await checkPassword(who.email, password) : null;
    if (ok !== who.userId) {
      await securityLog(svc, 'danger.password_failed', who.userId, null, {});
      return fail(401, 'הסיסמה שגויה.');
    }
    const r = await issueCode(svc, { email: who.email, purpose: 'danger', userId: who.userId });
    if (!r.ok) return fail(r.status, r.error);
    return Response.json({ ok: true, sentTo: maskEmail(who.email) });
  }

  if (action === 'finish') {
    const v = await verifyCode(svc, who.email, 'danger', str(body.code, 20));
    if (v !== 'ok') return fail(400, VERIFY_MSG[v]);
    const sessionId = sessionIdOf(who.token);
    if (!sessionId) return fail(401, 'צריך להתחבר מחדש.');
    const { data: ap, error: apErr } = await svc
      .from('danger_approvals')
      .insert({ user_id: who.userId, session_id: sessionId, sheet_ids: targets.map((t) => t.id) })
      .select('id')
      .single();
    if (apErr || !ap) return fail(500, 'שגיאה באישור המחיקה. שום דבר לא נמחק.');
    const { data, error } = await userDb(who.token).rpc('purge_sheets', { p_approval: ap.id });
    if (error) {
      const heb = /[֐-׿]/.test(error.message) ? ' ' + error.message : '';
      return fail(500, 'המחיקה לא בוצעה. שום דבר לא נמחק.' + heb);
    }
    // תמונות בדיקות Claude של הדפים שנמחקו
    let imagesLeft = 0;
    for (const t of targets) {
      try {
        const { data: dirs } = await svc.storage.from('review-images').list(t.id, { limit: 1000 });
        for (const d of dirs ?? []) {
          const { data: files } = await svc.storage.from('review-images').list(`${t.id}/${d.name}`, { limit: 1000 });
          const paths = (files ?? []).map((f) => `${t.id}/${d.name}/${f.name}`);
          if (paths.length) {
            const { error: rmErr } = await svc.storage.from('review-images').remove(paths);
            if (rmErr) imagesLeft += paths.length;
          }
        }
      } catch {
        imagesLeft++;
      }
    }
    if (imagesLeft) await securityLog(svc, 'sheet.purge_images_left', who.userId, null, { count: imagesLeft });
    return Response.json({ ok: true, deleted: data });
  }

  return fail(400, 'פעולה לא מוכרת.');
}

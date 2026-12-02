// יומן ביקורת: מי ביצע, מתי, על איזה חשבון, ערך לפני ואחרי
import { pool } from '../db/pool.js';
import { actCtx } from '../lib/act-context.js';

export async function audit(c, { actor, action, target, before = null, after = null, ip = null }) {
  const db = c || pool;
  // בכניסה לחשבון מתוך הניהול: המבצע האמיתי הוא המנהל, והפעולה נרשמת ״בשם״ החשבון הפעיל
  const st = actCtx.getStore();
  let acting = null;
  if (st?.real && st.acting && actor && Number(actor.id) === Number(st.acting.id)) { acting = st.acting; actor = st.real; }
  await db.query(
    `INSERT INTO audit_log(actor_id, actor_name, actor_role, action, target_id, target_name, before, after, ip, acting_as_id, acting_as_name, imp_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [actor?.id ?? null, actor?.username ?? 'מערכת', actor?.role ?? 'system', action,
     target?.id ?? null, target?.username ?? target?.name ?? null,
     before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), ip ?? st?.ip ?? null,
     acting?.id ?? null, acting?.username ?? null, st?.impId ?? null]
  );
}

// השוואה — שומרים רק את השדות שהשתנו
export function diff(before, after) {
  const b = {}, a = {};
  for (const k of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) { b[k] = before?.[k] ?? null; a[k] = after?.[k] ?? null; }
  }
  return { before: b, after: a };
}

// יומן ביקורת: מי ביצע, מתי, על איזה חשבון, ערך לפני ואחרי
import { pool } from '../db/pool.js';

export async function audit(c, { actor, action, target, before = null, after = null, ip = null }) {
  const db = c || pool;
  await db.query(
    `INSERT INTO audit_log(actor_id, actor_name, actor_role, action, target_id, target_name, before, after, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [actor?.id ?? null, actor?.username ?? 'מערכת', actor?.role ?? 'system', action,
     target?.id ?? null, target?.username ?? target?.name ?? null,
     before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), ip]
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

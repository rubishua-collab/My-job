// הודעות בתוך האתר (לשחקן) והתראות בזמן אמת (לניהול)
import { pool } from '../db/pool.js';
import { publish } from '../db/bus.js';

export async function notify(c, userIds, { kind, title_he, body_he, link = null, review_id = null }) {
  const db = c || pool;
  for (const uid of [...new Set(userIds.filter(Boolean).map(Number))]) {
    const r = (await db.query(`INSERT INTO notifications(user_id, kind, title_he, body_he, link, review_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, at`, [uid, kind, title_he, body_he, link, review_id])).rows[0];
    await publish({ t: 'notify', user_id: uid, id: r.id, kind, title_he, body_he, link, review_id, at: r.at }, db);
  }
}

export async function listNotifications(userId) {
  const rows = (await pool.query(`SELECT * FROM notifications WHERE user_id=$1 ORDER BY at DESC LIMIT 100`, [userId])).rows;
  return { unread: rows.filter((r) => !r.read_at).length, items: rows };
}
export async function markRead(userId, ids) {
  await pool.query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL ${ids?.length ? 'AND id = ANY($2)' : ''}`, ids?.length ? [userId, ids.map(Number)] : [userId]);
}

// מי מהנהלה צריך לקבל התראה על שחקן: האדמין הראשי + האדמין המשני שמעליו (ישירות או דרך סוכן)
export async function staffFor(c, playerId) {
  const rows = (await (c || pool).query(
    `WITH RECURSIVE up AS (SELECT id, parent_id, role FROM users WHERE id=$1 UNION ALL SELECT u.id, u.parent_id, u.role FROM users u JOIN up ON u.id=up.parent_id)
     SELECT id, role FROM up WHERE role IN ('admin','owner') UNION SELECT id, role FROM users WHERE role='owner'`, [playerId])).rows;
  return { owners: rows.filter((r) => r.role === 'owner').map((r) => Number(r.id)), admins: rows.filter((r) => r.role === 'admin').map((r) => Number(r.id)) };
}

import { pool } from '../db/pool.js';

const cache = new Map();
export async function getSetting(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 5000) return hit.v;
  const r = await pool.query('SELECT value FROM settings WHERE key=$1', [key]);
  const v = r.rows[0]?.value ?? null;
  cache.set(key, { v, t: Date.now() });
  return v;
}
export async function setSetting(key, value, c = pool) {
  await c.query(`INSERT INTO settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2, updated_at=now()`, [key, JSON.stringify(value)]);
  cache.delete(key);
}

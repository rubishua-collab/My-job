import pg from 'pg';
import { config, pgOptions } from '../lib/config.js';

// bigint כמספר JS (סכומים באגורות נשארים הרבה מתחת ל-2^53)
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

export const pool = new pg.Pool(pgOptions({ max: Number(process.env.PG_POOL || 20) }));
pool.on('error', (e) => console.error('[pg]', e.message));

export const q = (text, params) => pool.query(text, params);
export const one = async (text, params) => (await pool.query(text, params)).rows[0];
export const all = async (text, params) => (await pool.query(text, params)).rows;

// טרנזקציה עם ניסיון חוזר על התנגשות סריאליזציה / deadlock
export async function tx(fn, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const r = await fn(c);
      await c.query('COMMIT');
      return r;
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      if ((e.code === '40001' || e.code === '40P01') && attempt < retries) continue;
      throw e;
    } finally {
      c.release();
    }
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

export async function migrate() {
  const sql = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql'), 'utf8');
  // כמה שירותים עולים במקביל (API + קליטה) — רק אחד מריץ את העדכון בכל רגע
  const c = await pool.connect();
  try {
    await c.query(`SELECT pg_advisory_lock(hashtext('orbet_migrate'))`);
    for (let i = 0; ; i++) {
      try { await c.query(sql); break; } catch (e) { if (e.code !== '40P01' || i > 5) throw e; await new Promise((r) => setTimeout(r, 200 * (i + 1))); }
    }
  } finally {
    await c.query(`SELECT pg_advisory_unlock(hashtext('orbet_migrate'))`).catch(() => {});
    c.release();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate().then(() => { console.log('מסד הנתונים מעודכן'); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}

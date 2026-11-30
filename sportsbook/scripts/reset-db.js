// איפוס מלא של מסד הנתונים (סביבת פיתוח/בדיקות בלבד)
import { pool } from '../src/db/pool.js';
import { seed } from '../src/db/seed.js';
if (process.env.APP_MODE === 'real') { console.error('לא מאפסים במצב אמיתי'); process.exit(1); }
await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await seed({ quiet: true });
console.log('מסד הנתונים אופס');
await pool.end();

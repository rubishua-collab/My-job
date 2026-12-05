// חבילת העברה משורת הפקודה (על השרת עצמו): DATA_DIR=/data node scripts/export-migration.js <תיקיית יעד> [כתובת האתר]
// אותו תוכן כמו הכפתור ״חבילת העברה (ZIP)״ בהגדרות. בלי סיסמאות ומפתחות.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../server/db.js';
import { buildPackage, reconText } from '../server/migration.js';
const out = process.argv[2] || '.'; fs.mkdirSync(out, { recursive: true });
const p = buildPackage(DATA_DIR, process.argv[3] || process.env.PUBLIC_URL || '');
fs.writeFileSync(path.join(out, p.name), p.zip);
console.log(reconText(p.recon)); console.log('נשמר:', path.join(out, p.name), JSON.stringify(p.counts));

// שחזור מגיבוי (מריצים כשהשרת כבוי): npm run restore -- <קובץ-גיבוי.bak>
// המסד הנוכחי נשמר בצד בשם shutafim.sqlite.before-restore-<זמן>.
import fs from 'node:fs';
import path from 'node:path';
import { loadKey } from '../server/index.js';
import { restoreFile } from '../server/backup.js';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('יש לציין קובץ גיבוי קיים'); process.exit(1); }
const dataDir = process.env.DATA_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data');
const dest = path.join(dataDir, 'shutafim.sqlite');
if (fs.existsSync(dest)) fs.renameSync(dest, dest + '.before-restore-' + Date.now());
for (const x of ['-wal', '-shm']) if (fs.existsSync(dest + x)) fs.unlinkSync(dest + x);
restoreFile(loadKey(dataDir), src, dest);
console.log('השחזור הושלם:', dest);

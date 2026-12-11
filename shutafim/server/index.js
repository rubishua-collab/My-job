// חשבון שותפים — נקודת הפעלה.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { makeLedger } from './ledger.js';
import { makeCore } from './core.js';
import { registerAuth } from './auth.js';
import { registerNotify } from './notify.js';
import { registerBusiness } from './business.js';
import { registerReports } from './reports.js';
import { registerClosings } from './closings.js';
import { registerFiles } from './files.js';
import { registerBackup } from './backup.js';
import { makeStock, registerStock, migrateLots } from './stock.js';
import { registerAlerts } from './alerts.js';
import { registerApprovals } from './approvals.js';
import { registerInvites } from './invites.js';
import { registerEmailAuth } from './emailauth.js';
import { registerManage } from './manage.js';
import { registerCapital } from './capital.js';
import { registerRouting } from './routing.js';
import { registerDeliveries } from './deliveries.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// מפתח ההצפנה של קבצים וגיבויים: מ-APP_SECRET, או נוצר פעם אחת ונשמר בקובץ מוגן בתיקיית הנתונים
export function loadKey(dataDir) {
  if (process.env.APP_SECRET) return crypto.createHash('sha256').update('shutafim:' + process.env.APP_SECRET).digest();
  const f = path.join(dataDir, 'secret.key');
  if (!fs.existsSync(f)) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); }
  return Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'hex');
}

export function createApp({ dataDir = process.env.DATA_DIR || path.join(here, '..', 'data') } = {}) {
  const db = openDb(path.join(dataDir, 'shutafim.sqlite'));
  const ledger = makeLedger(db);
  const core = makeCore({ db, publicDir: path.join(here, '..', 'public') });
  const app = { db, ledger, dataDir, fileKey: loadKey(dataDir), stock: makeStock(db), ...core };
  app.notifyOwner = () => {};
  registerNotify(app);
  registerAuth(app);
  registerEmailAuth(app);
  registerInvites(app);
  registerBusiness(app);
  registerReports(app);
  registerManage(app);
  registerStock(app);
  registerAlerts(app);
  registerClosings(app);
  registerCapital(app);
  registerRouting(app);
  registerDeliveries(app);
  registerFiles(app);
  registerBackup(app);
  registerApprovals(app);
  // רכישות ומכירות שנרשמו לפני השדרוג: שיוך היחידות לרכישת המקור (פעם אחת)
  app.migrateLots = () => migrateLots(app);
  try { const m = app.migrateLots(); if (m && m.legacyLoc) console.log('הסבת מלאי קודם:', JSON.stringify(m)); } catch (e) { console.error('הסבת המלאי נכשלה', e); }
  app.r.get('/api/health', () => ({ ok: true }), { public: true });
  // ניקוי מפתחות חד-פעמיים ישנים וחיבורים שפג תוקפם
  setInterval(() => { db.prepare('DELETE FROM idem WHERE at<?').run(Date.now() - 7 * 864e5); db.prepare('DELETE FROM sessions WHERE last_at<?').run(Date.now() - 14 * 864e5); }, 3600e3).unref();
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApp();
  const port = Number(process.env.PORT || 8090);
  http.createServer((req, res) => app.handle(req, res)).listen(port, () => console.log(`חשבון שותפים פועל: http://localhost:${port}`));
}

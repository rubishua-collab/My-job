// גיבויים אוטומטיים ובדיקת שחזור.
// כל גיבוי: עותק עקבי של המסד (VACUUM INTO), מוצפן בדיסק, ומיד אחריו בדיקת שחזור — פתיחת העותק, בדיקת תקינות והשוואת מספר הרשומות ויתרות היומן.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { seal, unseal, dtIL, err } from './util.js';

const TABLES = ['users', 'partners', 'customers', 'sales', 'installments', 'receipts', 'allocations', 'expenses', 'txns', 'entries', 'inv_moves', 'closings', 'audit', 'events', 'receipt_docs', 'requests', 'request_items', 'request_log', 'access_grants', 'payouts', 'money_moves', 'routings', 'routing_lines', 'shipments'];

export function registerBackup(app) {
  const { db, r, need, isOwner, fileKey, dataDir, auditPlain } = app;
  const dir = process.env.BACKUP_DIR || path.join(dataDir, 'backups'); fs.mkdirSync(dir, { recursive: true });
  const counts = (d) => Object.fromEntries(TABLES.map(t => [t, d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
  const ledgerSum = (d) => d.prepare('SELECT COALESCE(SUM(ABS(amount)),0) s FROM entries').get().s;

  function verify(file) {
    const tmp = path.join(dir, '.verify-' + process.pid + '.sqlite');
    try {
      fs.writeFileSync(tmp, unseal(fileKey, fs.readFileSync(file)));
      const d = new DatabaseSync(tmp, { readOnly: true });
      const ok = d.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
      const out = { integrity: ok, counts: counts(d), ledger: ledgerSum(d) };
      d.close();
      return out;
    } finally { try { fs.unlinkSync(tmp); } catch { /* */ } }
  }

  function backupNow() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const raw = path.join(dir, `.tmp-${stamp}.sqlite`), file = path.join(dir, `shutafim-${stamp}.bak`);
    db.exec(`VACUUM INTO '${raw.replace(/'/g, "''")}'`);
    const live = { counts: counts(db), ledger: ledgerSum(db) };
    fs.writeFileSync(file, seal(fileKey, fs.readFileSync(raw)), { mode: 0o600 }); fs.unlinkSync(raw);
    const v = verify(file);
    const ok = v.integrity && JSON.stringify(v.counts) === JSON.stringify(live.counts) && v.ledger === live.ledger;
    const size = fs.statSync(file).size;
    db.prepare('INSERT INTO backups(at,file,size,ok,verify) VALUES(?,?,?,?,?)').run(Date.now(), path.basename(file), size, ok ? 1 : 0, JSON.stringify({ ...v, live }));
    // שומרים 30 גיבויים אחרונים
    const all = fs.readdirSync(dir).filter(f => f.endsWith('.bak')).sort();
    for (const f of all.slice(0, Math.max(0, all.length - 30))) fs.unlinkSync(path.join(dir, f));
    if (!ok && app.notifyOwner) app.notifyOwner({ short: 'בדיקת שחזור הגיבוי נכשלה', detail: 'הגיבוי האחרון לא עבר את בדיקת השחזור. בדוק את השרת.', kind: 'security', link: '#/settings' });
    return { ok, size, file: path.basename(file), verify: v };
  }
  app.backupNow = backupNow;

  const every = Number(process.env.BACKUP_HOURS || 24) * 3600e3;
  const last = db.prepare('SELECT MAX(at) t FROM backups WHERE ok=1').get().t || 0;
  setTimeout(() => { try { backupNow(); } catch (e) { console.error('backup', e); } }, Math.max(5000, last + every - Date.now())).unref();
  setInterval(() => { try { backupNow(); } catch (e) { console.error('backup', e); } }, every).unref();

  r.get('/api/backups', (c) => {
    need(isOwner(c.user), 'רק המנהל הראשי');
    return db.prepare('SELECT id,at,file,size,ok,verify FROM backups ORDER BY id DESC LIMIT 30').all().map(b => ({ ...b, when: dtIL(b.at), verify: JSON.parse(b.verify || '{}') }));
  });
  r.post('/api/backups', (c) => { need(isOwner(c.user), 'רק המנהל הראשי'); const out = backupNow(); auditPlain(c, 'גיבוי ידני ובדיקת שחזור', { after: { ok: out.ok } }); return out; });
  r.post('/api/backups/:id/verify', (c) => {
    need(isOwner(c.user), 'רק המנהל הראשי');
    const b = db.prepare('SELECT * FROM backups WHERE id=?').get(Number(c.params.id)); if (!b) throw err(404, 'לא נמצא');
    const f = path.join(dir, b.file); if (!fs.existsSync(f)) throw err(404, 'קובץ הגיבוי כבר נמחק');
    return verify(f);
  });
}

// שחזור מגיבוי (מהשרת בלבד, כשהאפליקציה כבויה): node scripts/restore.js <קובץ>
export function restoreFile(fileKey, src, dest) {
  fs.writeFileSync(dest, unseal(fileKey, fs.readFileSync(src)));
}

// אסמכתאות (צילום קבלה, אישור העברה): נשמרות מוצפנות בדיסק (AES-256-GCM) ונפתחות רק למשתמש מחובר עם הרשאה.
import fs from 'node:fs';
import path from 'node:path';
import { err, rid, seal, unseal, clean } from './util.js';

const OK = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };

export function registerFiles(app) {
  const { db, r, need, canWrite, fileKey, dataDir } = app;
  const dir = path.join(dataDir, 'files'); fs.mkdirSync(dir, { recursive: true });

  r.post('/api/files', (c) => {
    need(canWrite(c.user), 'יש לך הרשאת צפייה בלבד');
    const mime = String(c.body.mime || ''); if (!OK[mime]) throw err(400, 'אפשר לצרף תמונה או PDF בלבד');
    const buf = Buffer.from(String(c.body.data || '').replace(/^data:[^,]+,/, ''), 'base64');
    if (!buf.length) throw err(400, 'הקובץ ריק');
    if (buf.length > 6 * 1024 * 1024) throw err(413, 'הקובץ גדול מ-6MB');
    const file = rid(18) + '.bin';
    fs.writeFileSync(path.join(dir, file), seal(fileKey, buf), { mode: 0o600 });
    const id = Number(db.prepare('INSERT INTO attachments(mime,size,file,name,created_by,created_at) VALUES(?,?,?,?,?,?)').run(mime, buf.length, file, clean(c.body.name, 100), c.user.id, Date.now()).lastInsertRowid);
    return { id };
  }, { limit: 9 * 1024 * 1024 });

  // הרשאה נבדקת בשרת: רק משתמש מחובר ופעיל (המנהל הראשי או השותף) יכול לפתוח אסמכתה
  r.get('/api/files/:id', (c) => {
    const a = db.prepare('SELECT * FROM attachments WHERE id=?').get(Number(c.params.id));
    if (!a) throw err(404, 'הקובץ לא נמצא');
    app.auditView(c, 'פתיחת מסמך מצורף', { entity: 'file', id: a.id });
    const buf = unseal(fileKey, fs.readFileSync(path.join(dir, a.file)));
    return { __raw: (res, headers) => { headers(a.mime); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Content-Disposition', 'inline'); res.writeHead(200); res.end(buf); } };
  });
}

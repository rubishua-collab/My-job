// ״ייצוא להעברה״ (בעל התוכנה בלבד): ZIP אחד עם גיבוי מלא, קבצים מצורפים, משתמשים, קישורי גובים, תבניות וואטסאפ ודוח התאמה.
// בלי סיסמאות, טוקני גישה או מפתחות API. ראו server/migration.js.
import { buildPackage } from '../migration.js';

export async function register(ctx) {
  const { r, need, can, logAudit, DATA_DIR, send } = ctx;
  const base = (req) => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  r.get('/api/migration/package', (req, res, { user }) => {
    need(can.restore(user), 'רק בעל התוכנה יכול להוריד חבילת העברה');
    const p = buildPackage(DATA_DIR, base(req));
    logAudit({ user, action: 'הורדת חבילת העברה', note: JSON.stringify(p.counts) + (p.recon.ok ? ' · התאמה תקינה' : ' · יש הפרשים') });
    send(res, 200, p.zip, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${p.name}"` });
  });
}

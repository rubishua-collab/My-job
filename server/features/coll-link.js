// ״דף הגבייה של הגובה״: קישור אישי (בלי כניסה) לרשימה של גובה אחד בתאריך אחד — מתוך ה-PDF ומהודעת הוואטסאפ.
// הגובה מסמן ״נאסף״ / מבטל, מתקן סכום או שעה; כל פעולה נשמרת מיד בשורה של אותו לקוח (לפי המזהה שלה) ברשימת איסוף היום,
// כך שהלשונית ״איסוף יום״, סיכומי הגובה וה-PDF הבא מציגים את אותם נתונים. opId: ניסיון חוזר אחרי ניתוק לא נרשם פעמיים.
// הקישור (טוקן אקראי ארוך) נותן גישה רק לשורות של הגובה שלו ברשימה שלו — לא לשאר הגובים ולא לחשבונות אחרים.
import crypto from 'node:crypto';
import { cleanColl, collKey, normStatus, normTime, ST_GOT, r2, num } from '../../public/js/calc.js';

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, once, now, logAudit } = ctx;
  const baseUrl = (req) => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  const linkOf = (req, tok) => baseUrl(req) + '/coll.html#' + tok;

  // יצירת הקישור (או הקיים) לגובה ולרשימה — מתוך ״PDF · גובה״ / ״וואטסאפ״ באיסוף יום
  r.post('/api/clinks', (req, res, { user, body }) => {
    need(can.finance(user), 'אין לך הרשאה ליצור קישור לגובה');
    const W = getDoc('accounts', String(body.workId || '')); if (!W || W.deleted || W.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
    const c = cleanColl(body.c); if (!c) throw err(400, 'חסר שם גובה');
    const hit = listDocs('clinks').find(x => x.data && x.data.work === W.id && collKey(x.data.c) === collKey(c) && !x.data.off);
    if (hit) return { token: hit.id, url: linkOf(req, hit.id) };
    const tok = crypto.randomBytes(18).toString('base64url');
    putDoc('clinks', tok, { work: W.id, c, date: W.data.date, created: now(), by: user.name }, { user, action: 'קישור לדף גבייה', item: c, note: W.data.date });
    return { token: tok, url: linkOf(req, tok) };
  });

  const byTok = (tok) => {
    const L = getDoc('clinks', String(tok || '')); if (!L || L.deleted || !L.data || L.data.off) throw err(404, 'הקישור לא תקף. בקש מהמשרד קישור חדש.');
    const W = getDoc('accounts', L.data.work); if (!W || W.deleted) throw err(404, 'רשימת האיסוף נמחקה. בקש מהמשרד קישור חדש.');
    return { L, W, k: collKey(L.data.c) };
  };
  const pub = (e) => ({ _k: e._k, n: e.n || '', a: r2(num(e.a)), t: normTime(e.t) || '', s: normStatus(e.s) || '', ...(e.ga != null && e.ga !== '' ? { ga: num(e.ga) } : {}), ...(e.p ? { p: e.p } : {}), ...(e.pp ? { pp: e.pp } : {}) });
  const mine = (W, k) => (W.data.entries || []).filter(e => e && (e.n || e.a) && collKey(cleanColl(e.c)) === k);

  r.get('/api/public/coll/:token', (req, res, { params }) => {
    const { L, W, k } = byTok(params.token);
    return { c: L.data.c, date: W.data.date, title: W.data.title || '', version: W.version, entries: mine(W, k).map(pub) };
  });

  r.post('/api/public/coll/:token/op', (req, res, { params, body }) => {
    const { L } = byTok(params.token);
    const who = { id: 'clink:' + params.token.slice(0, 8), name: L.data.c + ' (דף הגבייה)' };
    return once(body.opId ? 'cl:' + params.token + ':' + String(body.opId).slice(0, 80) : null, who, () => { // מזהה הפעולה בתחום של הקישור בלבד
      const { W, k } = byTok(params.token); // תמיד הגרסה העדכנית
      const data = JSON.parse(JSON.stringify(W.data));
      const e = (data.entries || []).find(x => x && x._k === body.key);
      if (!e || collKey(cleanColl(e.c)) !== k) throw err(404, 'השורה לא נמצאה ברשימה שלך (אולי הועברה לגובה אחר). רענן את הדף.');
      const before = pub(e); let note = '';
      if (body.op === 'mark') { e.s = ST_GOT; delete e.ga; e.by = '@'; e.mk = { u: who.name, at: now() }; note = 'נאסף'; }
      else if (body.op === 'unmark') { if (normStatus(e.s) === ST_GOT) { e.s = ''; delete e.ga; if (e.by === '@') delete e.by; e.mk = { u: who.name, at: now() }; } note = 'בוטל ״נאסף״'; }
      else if (body.op === 'amount') { const v = r2(num(body.v)); if (!(v > 0)) throw err(400, 'הסכום לא מובן'); e.a = v; delete e.ga; note = 'סכום ' + before.a + ' ← ' + v; }
      else if (body.op === 'time') { const raw = String(body.v ?? '').trim(); const v = raw ? normTime(raw) : ''; if (raw && !v) throw err(400, 'השעה לא מובנת. כתוב למשל 09:30'); if (v) e.t = v; else delete e.t; note = 'שעה ' + (before.t || '—') + ' ← ' + (v || '—'); }
      else throw err(400, 'פעולה לא מוכרת');
      data.updatedAt = now();
      const out = putDoc('accounts', W.id, data, { user: who, action: 'עדכון מדף הגבייה', item: e.n + ' (' + e._k + ')', note });
      logAudit({ user: who, action: body.op === 'mark' || body.op === 'unmark' ? 'שינוי סטטוס' : 'עריכת גבייה', col: 'accounts', doc_id: W.id, item: e._k, before: { s: before.s, a: before.a, t: before.t }, after: { s: normStatus(e.s) || '', a: r2(num(e.a)), t: normTime(e.t) || '' }, note: e.n });
      return { ok: true, entry: pub(e), version: out.version };
    });
  });
}

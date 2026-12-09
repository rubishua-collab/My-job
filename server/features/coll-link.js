// ״דף הגבייה של הגובה״: קישור אישי (בלי כניסה) לרשימה של גובה אחד בתאריך אחד — מתוך ה-PDF ומהודעת הוואטסאפ.
// הגובה מסמן ״נאסף״ / מבטל, מתקן סכום או שעה; כל פעולה נשמרת מיד בשורה של אותו לקוח (לפי המזהה שלה) ברשימת איסוף היום,
// כך שהלשונית ״איסוף יום״, סיכומי הגובה וה-PDF הבא מציגים את אותם נתונים. opId: ניסיון חוזר אחרי ניתוק לא נרשם פעמיים.
// הקישור (טוקן אקראי ארוך) נותן גישה רק לשורות של הגובה שלו ברשימה שלו — לא לשאר הגובים ולא לחשבונות אחרים.
import crypto from 'node:crypto';
import { cleanColl, collKey, normStatus, normTime, ST_GOT, r2, num } from '../../public/js/calc.js';
import { todayIL } from '../clock.js';
import { mainWork } from './day-expense.js';

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, now, logAudit } = ctx;
  const baseUrl = (req) => (process.env.PUBLIC_URL || '').replace(/\/$/, '') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host}`;
  const linkOf = (req, tok) => baseUrl(req) + '/coll.html#' + tok;
  // ״הגבייה שלי״: קישור קבוע לגובה (לא לתאריך) — כל פתיחה טוענת מהשרת את הגביות שלו להיום (שעון ישראל)
  const permOf = (req, tok) => baseUrl(req) + '/coll.html?k=' + tok;
  const permFor = (c, by) => {
    const hit = listDocs('clinks').find(x => x.data && x.data.perm && collKey(x.data.c) === collKey(c) && !x.data.off);
    if (hit) return hit.id;
    const tok = crypto.randomBytes(18).toString('base64url');
    putDoc('clinks', tok, { perm: 1, c: cleanColl(c), created: now(), by }, { user: { id: 'system', name: by }, action: 'קישור ״הגבייה שלי״', item: cleanColl(c) });
    return tok;
  };

  // יצירת הקישור (או הקיים) לגובה ולרשימה — מתוך ״PDF · גובה״ / ״וואטסאפ״ באיסוף יום
  r.post('/api/clinks', (req, res, { user, body }) => {
    need(can.finance(user), 'אין לך הרשאה ליצור קישור לגובה');
    if (body.perm) { const c0 = cleanColl(body.c); if (!c0) throw err(400, 'חסר שם גובה'); const tok = permFor(c0, user.name); return { token: tok, url: permOf(req, tok) }; }
    const W = getDoc('accounts', String(body.workId || '')); if (!W || W.deleted || W.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
    const c = cleanColl(body.c); if (!c) throw err(400, 'חסר שם גובה');
    const hit = listDocs('clinks').find(x => x.data && x.data.work === W.id && collKey(x.data.c) === collKey(c) && !x.data.off);
    if (hit) return { token: hit.id, url: linkOf(req, hit.id) };
    const tok = crypto.randomBytes(18).toString('base64url');
    putDoc('clinks', tok, { work: W.id, c, date: W.data.date, created: now(), by: user.name }, { user, action: 'קישור לדף גבייה', item: c, note: W.data.date });
    return { token: tok, url: linkOf(req, tok) };
  });

  ctx.collPermFor = (c) => permFor(c, cleanColl(c) + ' (דף הגבייה)');
  // עדכוני המנהל לגובה (coll-notify.js): של התאריך שבדף + כל מה שעוד לא סומן ״ראיתי״
  const mevFor = (k, date) => { try { return db.prepare('SELECT * FROM mev WHERE ck=? AND (date=? OR seen=0) ORDER BY id DESC LIMIT 60').all(k, date).map(ctx.mevRow); } catch { return []; } };
  // קישור יומי של יום שעבר — לצפייה בלבד (באישור בעל התוכנה): יום שנסגר לא משתנה מהקישור. ״הגבייה שלי״ (קבוע) נפתח תמיד להיום ולא מושפע
  const pastRO = (perm, date) => !perm && !!date && date < todayIL();
  const PAST_MSG = 'זה קישור של יום שעבר — לצפייה בלבד. לתיקון ביום הזה פנה למשרד.';
  const byTok = (tok) => {
    const L = getDoc('clinks', String(tok || '')); if (!L || L.deleted || !L.data || L.data.off) throw err(404, 'הקישור לא תקף. בקש מהמשרד קישור חדש.');
    if (L.data.perm) {
      const date = todayIL(), k = collKey(L.data.c);
      const shared = listDocs('clinks').filter(x => x.data && !x.data.perm && !x.data.off && x.data.date === date && collKey(x.data.c) === k).sort((p, q) => (q.data.created || 0) - (p.data.created || 0))
        .map(x => getDoc('accounts', x.data.work)).find(w => w && !w.deleted && w.data.kind === 'work' && w.data.date === date);
      const W = shared || mainWork(listDocs, date);
      return { L, W: W && !W.deleted ? W : null, k, date, perm: true };
    }
    const W = getDoc('accounts', L.data.work); if (!W || W.deleted) throw err(404, 'רשימת האיסוף נמחקה. בקש מהמשרד קישור חדש.');
    return { L, W, k: collKey(L.data.c), date: W.data.date };
  };
  ctx.collByTok = byTok; // אותה בדיקת קישור גם ל״החשבון בינינו״ (between.js)
  const pub = (e) => ({ _k: e._k, ...(e.dg ? { dg: e.dg } : {}), ...(e.sp ? { sp: 1, spd: e.spd || [], ...(e.spk ? { spk: e.spk } : {}), ...(e.pay ? { pay: 1 } : {}) } : {}), n: e.n || '', a: r2(num(e.a)), t: normTime(e.t) || '', s: normStatus(e.s) || '', ...(e.ga != null && e.ga !== '' ? { ga: num(e.ga) } : {}), ...(e.p ? { p: e.p } : {}), ...(e.pp ? { pp: e.pp } : {}), ...(e.areq ? { areq: { a: e.areq.a, reason: e.areq.reason } } : {}), ...(e.cn ? { cn: e.cn } : {}), ...(e.dreq ? { dreq: 1 } : {}), ...(e.drej ? { drej: e.drej } : {}) });
  const mine = (W, k) => (W.data.entries || []).filter(e => e && (e.n || e.a) && collKey(cleanColl(e.c)) === k);

  // ההוצאות של הגובה באותו יום (רק שלו): מכל רשימות האיסוף של התאריך — שם נשמרת כל הוצאה פעם אחת
  const pubX = (x) => ({ _k: x._k, n: x.n || '', a: r2(num(x.a)), t: x.t || '', ...(x.req ? { req: x.req.kind, reqA: x.req.a, reqN: x.req.n } : {}), ...(x.rej ? { rej: 1 } : {}) });
  // ההוצאה של הגובה בתאריך (לפי המזהה) — רק אם היא שלו
  const findExp = (date, k, key) => { for (const d of listDocs('accounts').filter(z => z.data.kind === 'work' && z.data.date === date)) { const x = (d.data.expenses || []).find(y => y && y._k === key); if (x) return collKey(cleanColl(x.c)) === k ? { d, x } : null; } return null; };
  const setExpFlag = (d, key, fn, user, action) => { const data = JSON.parse(JSON.stringify(d.data)); const x = (data.expenses || []).find(y => y && y._k === key); if (!x) return; fn(x); data.updatedAt = now(); putDoc('accounts', d.id, data, { user, action, item: x.n }); };
  // בקשה פתוחה לאותה הוצאה נסגרת כשהמנהל תיקן / מחק בעצמו — כדי שלא תדרוס את העדכון שלו
  ctx.closeXReq = (key, user, why) => {
    const rows = db.prepare("SELECT * FROM cev WHERE key=? AND kind IN ('xreq','xdel') AND status='pending'").all(key);
    rows.forEach(x => { db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run('replaced', user.name + ' · ' + why, now(), x.id); ping(x.id, x.work); });
    return rows.length;
  };
  const myExp = (date, k) => listDocs('accounts').filter(d => d.data.kind === 'work' && d.data.date === date)
    .flatMap(d => (d.data.expenses || []).filter(x => x && (x.n || x.a) && collKey(cleanColl(x.c)) === k)).map(pubX).sort((x, y) => String(x.t).localeCompare(String(y.t)));
  r.get('/api/public/coll/:token', (req, res, { params }) => {
    const B0 = byTok(params.token); if (ctx.spSync && B0.W) ctx.spSync(B0.date, null, B0.W); // ״גבייה מיוחדת״ מהפיצול של התאריך (sp-work.js)
    const { L, W, k, date, perm } = byTok(params.token);
    return { ro: pastRO(perm, date), mev: mevFor(k, date), c: L.data.c, date, perm: !!perm, published: !!W, title: W ? W.data.title || '' : '', version: W ? W.version : 0, entries: W ? mine(W, k).map(e => collLocked(W.id, e) ? { ...pub(e), chk: 1 } : pub(e)) : [], exp: myExp(date, k), loans: ctx.loansToGive ? ctx.loansToGive(L.data.c, date) : [], stl: stlFor(L.data.c, date) };
  });
  // ״סיכום חשבון״ של הגובה ליום — אותו חישוב של ״החשבון בינינו״ (between.js), רק שלו
  function stlFor(c, date) { try { return ctx.daySettle ? { date, mgr: ctx.mgrName ? ctx.mgrName() : 'המנהל', list: [ctx.daySettle(c, date)] } : null; } catch (e) { console.error('stl', e); return null; } }
  // ״ראיתי״ של הגובה על עדכון של המנהל — רק עדכון שלו; המנהל רואה מיד ״הגובה ראה בשעה …״
  r.post('/api/public/coll/:token/mev/:id/seen', (req, res, { params }) => {
    const { k } = byTok(params.token); const x = db.prepare('SELECT * FROM mev WHERE id=?').get(+params.id);
    if (!x || x.ck !== k) throw err(404, 'העדכון לא נמצא');
    if (!x.seen) { db.prepare('UPDATE mev SET seen=1, seen_at=? WHERE id=?').run(now(), x.id); try { ctx.bus.emit('change', { col: 'mev', id: String(x.id), ck: k, work: x.work }); } catch { /* */ } }
    return { ok: true };
  });
  // ״הוסף את הגבייה שלי למסך הבית״ מכל קישור של הגובה — מחזיר את הקישור הקבוע שלו
  r.post('/api/public/coll/:token/home', (req, res, { params }) => { const { L } = byTok(params.token); const tok = L.data.perm ? params.token : permFor(L.data.c, L.data.c + ' (דף הגבייה)'); return { url: permOf(req, tok) }; });
  // מניפסט לסמל ״הגבייה שלי״ (אנדרואיד / אייפון): שם, סמל התוכנה, וכתובת קבועה שנפתחת ישר לגבייה של היום
  r.get('/api/public/coll/:token/manifest', (req, res, { params }) => {
    const { L } = byTok(params.token); const pt = L.data.perm ? params.token : permFor(L.data.c, L.data.c + ' (דף הגבייה)');
    return { name: 'הגבייה שלי · ' + L.data.c, short_name: 'הגבייה שלי', lang: 'he', dir: 'rtl', start_url: '/coll.html?k=' + pt, id: '/coll.html?k=' + pt, scope: '/coll.html', display: 'standalone', background_color: '#0f2444', theme_color: '#14305a',
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
  });

  // עדכונים מיידיים לדף הגובה (SSE): רק ״הרשימה שלך השתנתה״ — בלי תוכן; הדף טוען מחדש את השורות שלו בלבד
  r.get('/api/public/coll/:token/events', (req, res, { params }) => {
    const { L } = byTok(params.token); const work = L.data.work, perm = !!L.data.perm;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 3000\n\n');
    // קישור קבוע: כל שינוי ברשימת האיסוף של היום, ומעבר יום בחצות
    const todays = (id) => { const d = getDoc('accounts', id); return !!(d && d.data && d.data.kind === 'work' && d.data.date === todayIL()); };
    const ck = collKey(L.data.c);
    const lrMine = (id) => { const d = getDoc('loan_requests', String(id || '')); if (!d) return false; const Q = d.data || {}, h = (Q.lh || [])[(Q.lh || []).length - 1]; return (Q.asg && collKey(Q.asg.c) === ck) || !!(h && ((h.from && collKey(h.from.c || '') === ck) || (h.to && collKey(h.to.c || '') === ck))); };
    const on = (e) => { if (e && e.col === 'loan_requests') { if (lrMine(e.id)) res.write('data: ' + JSON.stringify({ col: 'loan_requests' }) + '\n\n'); return; } if (e && e.col === 'mev') { if (e.ck === ck) res.write('data: ' + JSON.stringify({ col: 'mev', id: e.id }) + '\n\n'); return; } if (e && (perm ? (e.col === 'day' || (e.col === 'accounts' && todays(e.id)) || (e.col === 'cev' && e.work && todays(e.work))) : ((e.col === 'accounts' && e.id === work) || (e.col === 'cev' && e.work === work)))) res.write('data: ' + JSON.stringify({ col: e.col, v: e.version || 0 }) + '\n\n'); };
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    ctx.bus.on('change', on); req.on('close', () => { ctx.bus.off('change', on); clearInterval(ping); });
  });

  // ---- בקרת מנהל: כל פעולה של גובה נרשמת כ״עדכון גובה״ (טבלה cev) באותה טרנזקציה עם השינוי בחשבון ----
  db.exec(`CREATE TABLE IF NOT EXISTS cev(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, work TEXT, date TEXT, c TEXT, key TEXT, n TEXT, kind TEXT, before TEXT, after TEXT, text TEXT, reason TEXT, status TEXT, seen INTEGER DEFAULT 0, seen_by TEXT, seen_at INTEGER, by TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS cev_work ON cev(work, key)');
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  const hhIL = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
  const F = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';
  const gotOf = (e) => normStatus(e.s) === ST_GOT ? (e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0;
  const addEv = (o) => {
    const r0 = db.prepare('INSERT INTO cev(at,work,date,c,key,n,kind,before,after,text,reason,status,seen,by,seen_by,seen_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(o.at, o.work, o.date, o.c, o.key, o.n, o.kind, JSON.stringify(o.before || {}), JSON.stringify(o.after || {}), o.text, o.reason || '', o.status || '', o.seen ? 1 : 0, o.by || '', o.seen ? (o.seenBy || o.by) : null, o.seen ? o.at : null);
    return Number(r0.lastInsertRowid);
  };
  const evRow = (x) => ({ id: x.id, at: x.at, hh: hhIL(x.at), work: x.work, date: x.date, c: x.c, key: x.key, n: x.n, kind: x.kind, before: JSON.parse(x.before || '{}'), after: JSON.parse(x.after || '{}'), text: x.text, reason: x.reason || '', status: x.status || '', seen: !!x.seen, seenBy: x.seen_by || '', by: x.by || '' });
  const ping = (id, work) => { try { ctx.bus.emit('change', { col: 'cev', id: String(id), work }); } catch { /* */ } };
  // פעולה של גובה שמחובר לתוכנה (לא דרך הקישור) — נרשמת גם היא ב״עדכוני גובים״ וממתינה ל״בדקתי״ (באישור בעל התוכנה)
  ctx.collEv = (o) => { const id = addEv(o); ping(id, o.work); return id; };

  // גבייה שהמשרד כבר בדק (״בדקתי״ על הסימון האחרון שלה) — הגובה לא מבטל ולא מקטין לבד; לשינוי: בקשת תיקון (באישור בעל התוכנה)
  const collLocked = (workId, e) => {
    if (!e || normStatus(e.s) !== ST_GOT) return false;
    const x = db.prepare("SELECT kind, seen FROM cev WHERE work=? AND key=? AND kind IN ('mark','unmark','partial','over') ORDER BY id DESC LIMIT 1").get(workId, e._k);
    return !!(x && x.seen && x.kind !== 'unmark');
  };
  ctx.collLocked = collLocked;
  const LOCK_MSG = 'המשרד כבר בדק את הגבייה הזו, ולכן אי אפשר לבטל אותה או להקטין את הסכום מכאן. לשינוי — ״החשבון בינינו״ ← ״בקש תיקון״, או פנה למשרד.';
  ctx.collLockMsg = LOCK_MSG;

  // ״עדכוני גובים״: האחרונים קודם; מאז מזהה מסוים (השלמה אחרי ניתוק); רק של רשימה מסוימת; ומונה שטרם נבדקו
  r.get('/api/cev', (req, res, { user, q }) => {
    need(can.finance(user));
    const since = +q.get('since') || 0, work = q.get('work') || '', lim = Math.min(300, +q.get('limit') || 100);
    const rows = work ? db.prepare('SELECT * FROM cev WHERE work=? AND id>? ORDER BY id DESC LIMIT ?').all(work, since, lim) : db.prepare('SELECT * FROM cev WHERE id>? ORDER BY id DESC LIMIT ?').all(since, lim);
    const unseen = work ? db.prepare('SELECT COUNT(*) n FROM cev WHERE work=? AND seen=0').get(work).n : db.prepare('SELECT COUNT(*) n FROM cev WHERE seen=0').get().n;
    const last = db.prepare('SELECT MAX(id) m FROM cev').get().m || 0;
    return { items: rows.map(evRow), unseen, last };
  });
  r.get('/api/cev/row', (req, res, { user, q }) => { need(can.finance(user)); return db.prepare('SELECT * FROM cev WHERE work=? AND key=? ORDER BY id ASC').all(q.get('work') || '', q.get('key') || '').map(evRow); });
  r.post('/api/cev/:id/seen', (req, res, { user, params }) => {
    need(can.finance(user));
    const x0 = db.prepare('SELECT kind, status FROM cev WHERE id=?').get(+params.id);
    if (x0 && (x0.kind === 'xreq' || x0.kind === 'xdel')) return tx(() => decideX(+params.id, true, user));
    db.prepare('UPDATE cev SET seen=1, seen_by=?, seen_at=? WHERE id=? AND seen=0').run(user.name, now(), +params.id);
    ping(params.id, ''); return { ok: true };
  });
  // בקשת תיקון / מחיקה של הוצאה מהגובה: ״בדקתי״ מבצע בפועל, ״דחה״ סוגר והמקור נשאר. בקשה שכבר טופלה — לא מבוצעת שוב
  function decideX(id, ok, user) {
    const x = db.prepare('SELECT * FROM cev WHERE id=?').get(id); if (!x) throw err(404, 'הבקשה לא נמצאה');
    if (x.status !== 'pending') return { ok: true, already: true, status: x.status };
    const t = now(), A = JSON.parse(x.after || '{}'), Bf = JSON.parse(x.before || '{}'), hh = hhIL(x.at);
    const found = findExp(x.date, collKey(x.c), x.key);
    if (ok) {
      if (!found) throw err(409, 'ההוצאה כבר לא קיימת (אולי נמחקה) — הבקשה לא בוצעה');
      if (x.kind === 'xreq') { ctx.editDayExpense({ date: x.date, key: x.key, a: A.a, n: A.n, t: A.t, noAudit: true }, user); }
      else ctx.removeDayExpense({ date: x.date, key: x.key }, user);
      logAudit({ user, action: 'עריכת גבייה', col: 'accounts', doc_id: x.work, item: x.key, before: {}, after: { _t: x.kind === 'xreq' ? `תיקון הוצאה של ${x.c}: ${Bf.n} ${F(Bf.a)} ← ${A.n} ${F(A.a)}${A.t !== Bf.t ? ` · שעה ${Bf.t || '—'} ← ${A.t || '—'}` : ''} · ביקש: ${x.c} (${hh}) · אישר: ${user.name} (${hhIL(t)})` : `מחיקת הוצאה של ${x.c}: ${Bf.n} ${F(Bf.a)} · ביקש: ${x.c} (${hh}) · אישר: ${user.name} (${hhIL(t)})` }, note: 'הוצאה' });
    } else {
      if (found) setExpFlag(found.d, x.key, (e) => { delete e.req; e.rej = { at: t, by: user.name }; }, user, 'דחיית בקשה להוצאה');
      logAudit({ user, action: 'עריכת גבייה', col: 'accounts', doc_id: x.work, item: x.key, before: {}, after: { _t: `בקשת ${x.kind === 'xreq' ? 'התיקון' : 'המחיקה'} של הוצאת ${Bf.n} (${F(Bf.a)}) נדחתה · ביקש: ${x.c} (${hh}) · דחה: ${user.name} (${hhIL(t)})` }, note: 'הוצאה' });
    }
    db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run(ok ? 'approved' : 'rejected', user.name, t, x.id);
    const id2 = addEv({ at: t, work: x.work, date: x.date, c: x.c, key: x.key, n: 'הוצאה', kind: ok ? 'xok' : 'xno', before: Bf, after: A, text: ok ? (x.kind === 'xreq' ? `התיקון של הוצאת ${Bf.n} אושר ע״י ${user.name}: ${F(Bf.a)} ← ${F(A.a)}` : `מחיקת הוצאת ${Bf.n} (${F(Bf.a)}) אושרה ע״י ${user.name}`) : `הבקשה להוצאת ${Bf.n} נדחתה ע״י ${user.name} — ההוצאה נשארת ${F(Bf.a)}`, seen: true, by: user.name });
    ping(id2, x.work);
    return { ok: true, status: ok ? 'approved' : 'rejected', applied: ok };
  }
  // בקשה לשינוי סכום: ״אשר שינוי״ מעדכן את הסכום המתוכנן (באותה טרנזקציה); ״דחה״ — הסכום נשאר
  r.post('/api/cev/:id/decide', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לאשר שינוי סכום');
    return tx(() => once(body.opId, user, () => {
      const x0 = db.prepare('SELECT kind FROM cev WHERE id=?').get(+params.id); if (x0 && (x0.kind === 'xreq' || x0.kind === 'xdel')) return decideX(+params.id, !!body.approve, user);
      const x = db.prepare('SELECT * FROM cev WHERE id=?').get(+params.id); if (!x || (x.kind !== 'req' && x.kind !== 'delreq')) throw err(404, 'הבקשה לא נמצאה');
      if (x.status !== 'pending') return { ok: true, already: true, status: x.status };
      const ok = !!body.approve, W = getDoc('accounts', x.work); const t = now();
      if (!W || W.deleted) throw err(404, 'רשימת האיסוף לא נמצאה');
      if (x.kind === 'delreq') return decideDel(x, W, ok, user, t);
      const data = JSON.parse(JSON.stringify(W.data)), e = (data.entries || []).find(z => z && z._k === x.key); if (!e) throw err(404, 'השורה כבר לא ברשימה');
      const A = JSON.parse(x.after || '{}'), before = { a: r2(num(e.a)), got: gotOf(e) };
      if (ok) { e.a = r2(num(A.a)); if (e.ga != null && num(e.ga) === e.a) delete e.ga; } // נגבה יותר מהמתוכנן החדש — נשאר כתשלום עודף
      delete e.areq; data.updatedAt = t;
      putDoc('accounts', W.id, data, { user, action: ok ? 'אישור שינוי סכום' : 'דחיית שינוי סכום', item: e.n + ' (' + e._k + ')', note: before.a + ' ← ' + A.a });
      db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run(ok ? 'approved' : 'rejected', user.name, t, x.id);
      const id = addEv({ at: t, work: x.work, date: x.date, c: x.c, key: x.key, n: x.n, kind: ok ? 'approve' : 'reject', before, after: ok ? { a: e.a } : before, text: ok ? `שינוי הסכום אושר: ${F(before.a)} ← ${F(e.a)}.` : `בקשת שינוי הסכום ל-${F(A.a)} נדחתה. הסכום נשאר ${F(before.a)}.`, seen: true, by: user.name });
      ping(id, x.work);
      return { ok: true, status: ok ? 'approved' : 'rejected', entry: pub(e) };
    }));
  });
  // ״אשר מחיקה״ / ״דחה בקשה״ לבקשת מחיקה של גובה. אישור: בודקים ברגע האישור שעדיין נגבו בשורה 0 ₪ — אחרת עוצרים
  // ומציגים כמה נגבה. רק השורה הזו (רק החלק הזה בפיצול) יוצאת מרשימת היום; כרטיס הלקוח, החוב וההיסטוריה נשארים.
  function decideDel(x, W, ok, user, t) {
    const data = JSON.parse(JSON.stringify(W.data)), list = data.entries || [], i = list.findIndex(z => z && z._k === x.key);
    if (i < 0) { db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run('approved', user.name, t, x.id); ping(x.id, x.work); return { ok: true, already: true, status: 'approved' }; }
    const e = list[i], g = gotOf(e), dd = String(x.date || '').split('-').reverse().join('.');
    if (ok) {
      if (g > 0) throw err(409, `בינתיים נרשם תשלום בשורה הזו: נגבו ${F(g)}. המחיקה לא בוצעה — השורה נשארת ברשימה.`);
      list.splice(i, 1); data.updatedAt = t;
      putDoc('accounts', W.id, data, { user, action: 'מחיקת גבייה', item: e.n + ' (' + e._k + ')', note: (e.c || '') + ' · ' + num(e.a) + ' ₪' });
      logAudit({ user, action: 'מחיקת גבייה', col: 'accounts', doc_id: W.id, item: e._k, before: { n: e.n, a: e.a, c: e.c || '', t: e.t || '' }, after: { _t: `נמחקה מהגבייה של ${dd} · ${F(e.a)} · ביקש: ${x.c} (${hhIL(x.at)}) · אישר: ${user.name} (${hhIL(t)})` }, note: e.n });
    } else {
      delete e.dreq; e.drej = { at: t, by: user.name }; data.updatedAt = t;
      putDoc('accounts', W.id, data, { user, action: 'דחיית בקשת מחיקה', item: e.n + ' (' + e._k + ')' });
      logAudit({ user, action: 'מחיקת גבייה', col: 'accounts', doc_id: W.id, item: e._k, before: {}, after: { _t: `בקשת המחיקה נדחתה · ביקש: ${x.c} (${hhIL(x.at)}) · דחה: ${user.name} (${hhIL(t)})` }, note: e.n });
    }
    db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run(ok ? 'approved' : 'rejected', user.name, t, x.id);
    const id = addEv({ at: t, work: x.work, date: x.date, c: x.c, key: x.key, n: x.n, kind: ok ? 'delok' : 'delno', before: { a: num(e.a) }, after: {}, text: ok ? `נמחקה מהגבייה של ${dd} (${F(e.a)}) — אושר ע״י ${user.name}` : `בקשת המחיקה נדחתה ע״י ${user.name} — השורה נשארת פעילה`, seen: true, by: user.name });
    ping(id, x.work);
    return { ok: true, status: ok ? 'approved' : 'rejected', deleted: ok };
  }
  ctx.resolveDelReq = (work, key, user) => { // מחיקה ישירה של המנהל — בקשה פתוחה לאותה שורה נסגרת כמאושרת
    const rows = db.prepare("SELECT id FROM cev WHERE work=? AND key=? AND kind='delreq' AND status='pending'").all(work, key);
    rows.forEach(r0 => db.prepare('UPDATE cev SET status=?, seen=1, seen_by=?, seen_at=? WHERE id=?').run('approved', user.name, now(), r0.id));
    return rows.length;
  };

  r.get('/api/public/coll/:token/hist', (req, res, { params, q }) => {
    const { L, W, k } = byTok(params.token), key = q.get('key') || '';
    // רק היסטוריה של שורה שהיא של הגובה הזה (עכשיו), או אירועים שהוא עצמו רשם — לא היסטוריה של גובים אחרים
    const own = W && mine(W, k).some(e => e._k === key);
    return db.prepare('SELECT * FROM cev WHERE work=? AND key=? ORDER BY id ASC').all(W ? W.id : L.data.work, key).filter(x => own || collKey(x.c) === k).map(x => { const v = evRow(x); return { id: v.id, hh: v.hh, at: v.at, text: v.text, kind: v.kind, status: v.status, by: v.by }; });
  });

  r.post('/api/public/coll/:token/op', (req, res, { params, body }) => {
    const { L } = byTok(params.token);
    const who = { id: 'clink:' + params.token.slice(0, 8), name: L.data.c + ' (דף הגבייה)' };
    let evId = 0, workId = '';
    const out = tx(() => once(body.opId ? 'cl:' + params.token + ':' + String(body.opId).slice(0, 80) : null, who, () => { // מזהה הפעולה בתחום של הקישור בלבד
      const { W, k, date, perm } = byTok(params.token); // תמיד הגרסה העדכנית
      if (perm && body.date && body.date !== date) throw err(409, 'היום התחלף — הרשימה של היום נטענת מחדש. בדוק ונסה שוב.');
      if (pastRO(perm, date)) throw err(403, PAST_MSG);
      // ״הוסף הוצאה״ מהדף של הגובה: נרשמת דרך רישום ההוצאות הקיים — לגובה של הקישור ולתאריך של הרשימה — ונרשמת ב״עדכוני גובים״
      if (body.op === 'expense') {
        const a = r2(num(body.a)), n = String(body.n || '').trim().slice(0, 80);
        if (!(a > 0)) throw err(400, 'כתוב את סכום ההוצאה בש״ח'); if (a > 100000) throw err(400, 'הסכום גבוה מדי — בדוק את המספר');
        if (!n) throw err(400, 'כתוב תיאור להוצאה, למשל דלק או חניה');
        const r0 = ctx.addDayExpense({ date, c: L.data.c, a, n, workId: W ? W.id : undefined }, who);
        const x = r0.expense, t = x.at;
        evId = addEv({ at: t, work: r0.workId, date, c: L.data.c, key: x._k, n: 'הוצאה', kind: 'exp', before: {}, after: { a, n }, text: `${L.data.c} רשם הוצאה: ${n} ${F(a)}`, by: who.name });
        workId = r0.workId;
        logAudit({ user: who, action: 'הוספת הוצאה', col: 'accounts', doc_id: r0.workId, item: x._k, after: { a, n, c: L.data.c }, note: 'מדף הגבייה' });
        return { ok: true, expense: pubX(x), ev: evId };
      }
      if (!W) throw err(404, 'עדיין לא שובצו לך גביות להיום. רענן את הדף.');
      if (body.op === 'expReq' || body.op === 'expDelReq') { // ״עריכת הוצאה״ / ״מחיקת הוצאה״ — בקשה לאישור המנהל; ההוצאה המקורית נשארת עד ״בדקתי״
        const f = findExp(date, k, String(body.xk || '')); if (!f) throw err(404, 'ההוצאה לא נמצאה ברשימה שלך. רענן את הדף.');
        const x = f.x, Bf = { a: r2(num(x.a)), n: x.n || '', t: x.t || '' }, cn = L.data.c, t = now();
        let A, text, kind;
        if (body.op === 'expReq') {
          const a = r2(num(body.a)); if (!(a > 0)) throw err(400, 'כתוב את סכום ההוצאה בש״ח');
          const n = String(body.n || '').trim().slice(0, 80); if (!n) throw err(400, 'כתוב תיאור להוצאה');
          const raw = String(body.t ?? '').trim(), tm = raw ? normTime(raw) : ''; if (raw && !tm) throw err(400, 'השעה לא מובנת. כתוב למשל 09:30');
          A = { a, n, t: tm }; if (A.a === Bf.a && A.n === Bf.n && A.t === Bf.t) throw err(400, 'לא שונה דבר בהוצאה');
          const parts = []; if (A.n !== Bf.n) parts.push(`תיאור: ${Bf.n} ← ${A.n}`); if (A.a !== Bf.a) parts.push(`סכום: ${F(Bf.a)} ← ${F(A.a)}`); if (A.t !== Bf.t) parts.push(`שעה: ${Bf.t || '—'} ← ${A.t || '—'}`);
          kind = 'xreq'; text = `${cn} ביקש לתקן את הוצאת ${Bf.n}: ${parts.join(' · ')}`;
        } else { A = { del: 1 }; kind = 'xdel'; text = `${cn} מבקש למחוק את הוצאת ${Bf.n} בסך ${F(Bf.a)}`; }
        // בקשה קודמת לאותה הוצאה — מוחלפת בחדשה
        db.prepare("UPDATE cev SET status='replaced', seen=1, seen_by=?, seen_at=? WHERE key=? AND kind IN ('xreq','xdel') AND status='pending'").run(cn + ' · הוחלפה בבקשה חדשה', t, x._k);
        evId = addEv({ at: t, work: f.d.id, date, c: cn, key: x._k, n: 'הוצאה', kind, before: Bf, after: A, text, status: 'pending', by: who.name }); workId = f.d.id;
        setExpFlag(f.d, x._k, (e) => { e.req = { ev: evId, kind: kind === 'xreq' ? 'edit' : 'del', a: A.a, n: A.n }; delete e.rej; }, who, kind === 'xreq' ? 'בקשה לתיקון הוצאה' : 'בקשה למחיקת הוצאה');
        logAudit({ user: who, action: 'עריכת גבייה', col: 'accounts', doc_id: f.d.id, item: x._k, before: {}, after: { _t: text + ` — ממתין לאישור המנהל (${hhIL(t)})` }, note: 'הוצאה' });
        return { ok: true, ev: evId };
      }
      const data = JSON.parse(JSON.stringify(W.data));
      const e = (data.entries || []).find(x => x && x._k === body.key);
      if (!e || collKey(cleanColl(e.c)) !== k) throw err(404, 'השורה לא נמצאה ברשימה שלך (אולי הועברה לגובה אחר). רענן את הדף.');
      const t = now(), a = r2(num(e.a)), g0 = gotOf(e), st0 = normStatus(e.s) || '', t0 = normTime(e.t) || '';
      const cn = L.data.c; const before = { s: st0, a, got: g0, t: t0 }; let text = '', kind = body.op, reason = '', status = '', after;
      // אחרי ״בדקתי״: ביטול או הקטנה של הסכום שנגבה — רק בבקשת תיקון; הגדלה (הלקוח השלים) מותרת וממתינה ל״בדקתי״ חדש
      if (['mark', 'unmark', 'partial', 'over'].includes(body.op) && st0 === ST_GOT && collLocked(W.id, e)) {
        const g1 = body.op === 'unmark' ? 0 : body.op === 'mark' ? a : r2(num(body.v));
        if (g1 < g0) { const x = err(409, LOCK_MSG); x.extra = { locked: true }; throw x; }
      }
      // ״נאסף״ / ביטול מהגובה לא דורס בשקט סכום שהמשרד קבע בינתיים (באישור בעל התוכנה): הסכום שהיה במסך של הגובה נשלח (base.g) ונבדק
      if ((body.op === 'mark' || body.op === 'unmark') && body.base && body.base.g !== undefined && r2(num(body.base.g)) !== g0) {
        const x = err(409, `הסכום שנגבה אצל ${e.n} עודכן במשרד ל-${F(g0)} (אצלך היה ${F(r2(num(body.base.g)))}). הסימון לא נשמר — הדף נטען מחדש, בדוק ונסה שוב.`); x.fields = ['g']; throw x; }
      if (body.op === 'mark') { e.s = ST_GOT; delete e.ga; e.by = '@'; e.mk = { u: who.name, at: t }; text = st0 === ST_GOT ? `${cn} תיקן לגבייה מלאה — הסכום שנגבה השתנה מ־${F(g0)} ל־${F(a)}, נותרו 0 ₪` : `${cn} דיווח על גבייה מלאה — תוכנן ${F(a)}, נגבה ${F(a)}, נותרו 0 ₪`; }
      else if (body.op === 'unmark') { if (st0 !== ST_GOT) return { ok: true, entry: pub(e), noop: true }; e.s = ''; delete e.ga; if (e.by === '@') delete e.by; e.mk = { u: who.name, at: t }; text = `${cn} ביטל את סימון ״נאסף״ (היה: נגבה ${F(g0)}) — ${F(a)} חזרו לגבייה`; }
      else if (body.op === 'partial') { // נגבה בפועל פחות מהמתוכנן; סכום שווה למתוכנן = נגבה במלואו
        const v = r2(num(body.v)); if (!(v > 0)) throw err(400, 'כתוב כמה נגבה בפועל'); if (v > a) throw err(400, `הסכום שנגבה (${F(v)}) גבוה מהמתוכנן (${F(a)}). אם הלקוח שילם יותר — השתמש ב״נגבה יותר״.`);
        e.s = ST_GOT; e.by = '@'; e.mk = { u: who.name, at: t }; if (v === a) delete e.ga; else e.ga = v;
        const left = r2(a - v); kind = 'partial';
        text = st0 === ST_GOT ? `${cn} תיקן את הסכום שנגבה מ־${F(g0)} ל־${F(v)} — תוכנן ${F(a)}, נותרו ${F(left)}`
          : left > 0 ? `${cn} דיווח על גבייה חלקית — תוכנן ${F(a)}, נגבה ${F(v)}, נותרו ${F(left)}` : `${cn} דיווח על גבייה מלאה — תוכנן ${F(a)}, נגבה ${F(v)}, נותרו 0 ₪`;
      }
      else if (body.op === 'over') { // ״נגבה יותר״: הלקוח שילם יותר מהמתוכנן — הסכום המתוכנן נשמר בנפרד, הגבייה לפי מה שנגבה בפועל
        const v = r2(num(body.v)); if (!(v > 0)) throw err(400, 'כתוב כמה נגבה בפועל');
        if (v <= a) throw err(400, v === a ? 'זה בדיוק הסכום המתוכנן — סמן ✓ ״נאסף״' : 'הסכום נמוך מהמתוכנן — השתמש ב״נגבה חלקית״');
        if (v > a * 20 + 100000) throw err(400, 'הסכום גבוה מאוד — בדוק את המספר');
        e.s = ST_GOT; e.by = '@'; e.mk = { u: who.name, at: t }; e.ga = v; kind = 'over';
        const ov = r2(v - a);
        text = st0 === ST_GOT && g0 !== v ? `${cn} תיקן את הסכום שנגבה מ־${F(g0)} ל־${F(v)} — תוכנן ${F(a)}, שולם מעבר למתוכנן ${F(ov)}`
          : `${cn} דיווח על גבייה מעבר למתוכנן — תוכנן ${F(a)}, נגבה ${F(v)}, שולם מעבר למתוכנן ${F(ov)}`;
        if (st0 === ST_GOT && g0 === v) return { ok: true, entry: pub(e), noop: true };
      }
      else if (body.op === 'delReq') { // ״בקש מחיקה מהיום״ — רק כשנגבו 0 ₪; השורה נשארת עד החלטת המנהל
        if (g0 > 0) throw err(400, `כבר נגבו בשורה הזו ${F(g0)} — אי אפשר לבקש מחיקה מהיום`);
        if (e.dreq) return { ok: true, entry: pub(e), noop: true };
        kind = 'delreq'; status = 'pending'; delete e.drej;
        text = `${cn} ביקש למחוק מהגבייה של היום: ${e.n || ''} · ${String(W.data.date || '').split('-').reverse().join('.')} · מתוכנן ${F(a)}`;
        after = { del: 1, a };
      }
      else if (body.op === 'time') { const raw = String(body.v ?? '').trim(); const v = raw ? normTime(raw) : ''; if (raw && !v) throw err(400, 'השעה לא מובנת. כתוב למשל 09:30'); if (v === t0) return { ok: true, entry: pub(e), noop: true }; if (v) e.t = v; else delete e.t; text = `${cn} שינה את שעת האיסוף מ־${t0 || '—'} ל־${v || '—'}`; }
      else if (body.op === 'amountReq') { // לא משנה את הסכום — רק בקשה שממתינה לאישור המנהל
        const v = r2(num(body.v)); if (!(v > 0)) throw err(400, 'כתוב את הסכום המבוקש'); if (v === a) throw err(400, 'זה כבר הסכום המתוכנן');
        reason = String(body.reason || '').trim().slice(0, 300); if (!reason) throw err(400, 'כתוב סיבה לבקשה');
        kind = 'req'; status = 'pending'; text = `${cn} ביקש לשנות את הסכום המתוכנן מ־${F(a)} ל־${F(v)} — ממתין לאישורך. סיבה: ${reason}`;
        after = { a: v };
      }
      else throw err(400, 'פעולה לא מוכרת');
      after = after || { s: normStatus(e.s) || '', a: r2(num(e.a)), got: gotOf(e), t: normTime(e.t) || '' };
      evId = addEv({ at: t, work: W.id, date: W.data.date, c: L.data.c, key: e._k, n: e.n || '', kind, before, after, text, reason, status, by: who.name, ...(kind === 'time' ? { seen: true, seenBy: 'לא נדרשת בדיקה' } : {}) });
      if (kind === 'req') e.areq = { ev: evId, a: after.a, reason, at: t };
      if (kind === 'delreq') e.dreq = { ev: evId, at: t };
      data.updatedAt = t; workId = W.id;
      const out = putDoc('accounts', W.id, data, { user: who, action: 'עדכון מדף הגבייה', item: e.n + ' (' + e._k + ')', note: text });
      if (kind === 'delreq') logAudit({ user: who, action: 'מחיקת גבייה', col: 'accounts', doc_id: W.id, item: e._k, before: {}, after: { _t: `בקשת מחיקה מהגבייה של היום · ${F(a)} · ביקש: ${cn} (${hhIL(t)}) — ממתינה לאישור המנהל` }, note: e.n });
      else logAudit({ user: who, action: kind === 'mark' || kind === 'unmark' || kind === 'partial' || kind === 'over' ? 'שינוי סטטוס' : 'עריכת גבייה', col: 'accounts', doc_id: W.id, item: e._k, before: { s: before.s, a: before.a, t: before.t, ga: before.got }, after: { s: after.s ?? before.s, a: after.a, t: after.t ?? before.t, ga: after.got }, note: e.n });
      return { ok: true, entry: pub(e), version: out.version, ev: evId };
    }));
    if (evId) ping(evId, workId);
    return out;
  });
}

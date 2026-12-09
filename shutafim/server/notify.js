// מרכז ההתראות והתראות Push לטלפון של המנהל הראשי.
// כל פעולה עסקית של השותף יוצרת אירוע אחד (core.act). האירוע נשמר במרכז ההתראות ונשלח לכל מכשיר שהמנהל הראשי חיבר.
// במסך הנעילה מופיע תיאור קצר בלבד, בלי שמות לקוחות או סכומים. הפרטים המלאים נפתחים רק אחרי התחברות.
// כשהשליחה נכשלת, היא נשמרת לניסיון חוזר עם המתנה הולכת וגדלה, ומצב המסירה מוצג למנהל.
// המימוש לפי התקן, בלי ספריות: הצפנת RFC 8291 (aes128gcm) וזיהוי שרת VAPID (RFC 8292).
import crypto from 'node:crypto';
import { err, b64u, unb64u, hhmm, dtIL } from './util.js';

const PUSH_HOSTS = [/(^|\.)push\.apple\.com$/, /^fcm\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^android\.googleapis\.com$/];
const okEndpoint = (u) => {
  let x; try { x = new URL(u); } catch { return false; }
  if (process.env.PUSH_ALLOW_ANY === '1') return /^https?:$/.test(x.protocol); // לבדיקות אוטומטיות בלבד
  return x.protocol === 'https:' && PUSH_HOSTS.some(re => re.test(x.hostname));
};

export function encryptPayload(payload, p256dh, auth) {
  const uaPub = unb64u(p256dh), secret = unb64u(auth);
  if (uaPub.length !== 65 || secret.length < 16) throw new Error('מפתחות המנוי לא תקינים');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), shared = ecdh.computeSecret(uaPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = 65;
  return Buffer.concat([head, asPub, ct]);
}

const RETRY = [30e3, 2 * 60e3, 10 * 60e3, 30 * 60e3, 2 * 3600e3, 6 * 3600e3, 12 * 3600e3];

export function registerNotify(app) {
  const { db, r, need, isOwner, kvGet, kvSet, auditPlain, onCommit } = app;

  // מפתחות VAPID — נוצרים פעם אחת ונשמרים בצד השרת בלבד
  let V = kvGet('vapid');
  if (!V) { const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }); const j = privateKey.export({ format: 'jwk' }); V = { d: j.d, x: j.x, y: j.y }; kvSet('vapid', V); }
  const vKey = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', ...V }, format: 'jwk' });
  const vPub = b64u(Buffer.concat([Buffer.from([4]), unb64u(V.x), unb64u(V.y)]));
  const subject = () => process.env.VAPID_SUBJECT || (/^https:\/\//.test(process.env.PUBLIC_URL || '') ? process.env.PUBLIC_URL : 'mailto:admin@example.invalid');
  const jwt = (aud) => {
    const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })), p = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject() }));
    return h + '.' + p + '.' + b64u(crypto.sign('sha256', Buffer.from(h + '.' + p), { key: vKey, dsaEncoding: 'ieee-p1363' }));
  };

  // התוכן שנשלח לטלפון: קצר ופרטי. אין בו שם לקוח, סכום או פרטים מזהים.
  // לחיצה על ההתראה פותחת ישר את הבקשה / הכרטיס הרלוונטי (אחרי הזדהות)
  const payloadOf = (ev) => JSON.stringify({ title: 'חשבון שותפים', body: `${ev.short} · ${hhmm(ev.at)}`, url: /^#\/[\w/?=&.-]*$/.test(ev.link || '') ? `/${ev.link}` : `/#/events/${ev.id}`, tag: 'ev' + ev.id });

  async function sendTo(sub, body) {
    try {
      const res = await fetch(sub.endpoint, {
        method: 'POST', body: encryptPayload(body, sub.p256dh, sub.auth), signal: AbortSignal.timeout(15000),
        headers: { Authorization: `vapid t=${jwt(new URL(sub.endpoint).origin)}, k=${vPub}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '172800', Urgency: 'high' },
      });
      return { status: res.status, ok: res.ok, error: res.ok ? '' : (await res.text().catch(() => '')).slice(0, 200) };
    } catch (e) { return { status: 0, ok: false, error: e.name === 'TimeoutError' ? 'אין תשובה משירות ההתראות' : String(e.message).slice(0, 200) }; }
  }

  const ownerSubs = () => db.prepare("SELECT p.* FROM push_subs p JOIN users u ON u.id=p.user_id WHERE u.role='owner'").all();
  const userSubs = (uid) => db.prepare('SELECT * FROM push_subs WHERE user_id=?').all(uid);

  async function deliver(d) {
    const ev = db.prepare('SELECT * FROM events WHERE id=?').get(d.event_id);
    const sub = db.prepare('SELECT * FROM push_subs WHERE endpoint=?').get(d.endpoint);
    if (!ev) return;
    if (!sub) { db.prepare("UPDATE deliveries SET status='gone', last_error=?, next_at=NULL WHERE id=?").run('המכשיר נותק', d.id); return; }
    const out = await sendTo(sub, payloadOf(ev));
    const attempts = d.attempts + 1;
    db.prepare('UPDATE push_subs SET last_at=?, last_ok=?, last_status=?, last_err=? WHERE endpoint=?').run(Date.now(), out.ok ? 1 : 0, out.status, out.error, sub.endpoint);
    if (out.ok) db.prepare("UPDATE deliveries SET status='sent', attempts=?, last_status=?, last_error=NULL, sent_at=?, next_at=NULL WHERE id=?").run(attempts, out.status, Date.now(), d.id);
    else if (out.status === 404 || out.status === 410) {
      db.prepare("UPDATE deliveries SET status='gone', attempts=?, last_status=?, last_error=?, next_at=NULL WHERE id=?").run(attempts, out.status, 'המנוי בוטל במכשיר — יש לחבר את הטלפון מחדש', d.id);
      db.prepare('DELETE FROM push_subs WHERE endpoint=?').run(sub.endpoint);
    } else {
      const wait = RETRY[Math.min(attempts - 1, RETRY.length - 1)];
      const final = attempts >= 10;
      db.prepare('UPDATE deliveries SET status=?, attempts=?, last_status=?, last_error=?, next_at=? WHERE id=?').run(final ? 'failed' : 'retry', attempts, out.status, out.error || 'שגיאה', final ? null : Date.now() + wait, d.id);
    }
  }

  function queueEvent(evId) {
    const ev = db.prepare('SELECT for_user FROM events WHERE id=?').get(evId);
    const subs = ev?.for_user ? userSubs(ev.for_user) : ownerSubs();
    for (const s of subs) db.prepare("INSERT OR IGNORE INTO deliveries(event_id,endpoint,label,status,next_at) VALUES(?,?,?,'pending',?)").run(evId, s.endpoint, s.label, Date.now());
    const list = db.prepare("SELECT * FROM deliveries WHERE event_id=? AND status='pending'").all(evId);
    return Promise.all(list.map(deliver)).catch(e => console.error(e));
  }
  onCommit((evId) => { queueEvent(evId); });

  // אירוע שאינו פעולה של השותף (אבטחה, הזמנה) — נשמר במרכז ההתראות ונשלח
  app.notifyOwner = ({ short, detail, kind, link }) => {
    const id = Number(db.prepare('INSERT INTO events(at,actor_id,actor_name,kind,short,detail,changes,link) VALUES(?,?,?,?,?,?,?,?)').run(Date.now(), null, 'המערכת', kind || 'system', short, detail || '', '[]', link || '').lastInsertRowid);
    queueEvent(id);
    return id;
  };

  // עדכון לשותף על הבקשה שלו (אושרה / נדחתה / הוחזרה לתיקון) — במרכז ההתראות שלו ובטלפון שלו אם חיבר
  app.notifyUser = (userId, { short, detail, kind, link }) => {
    const id = Number(db.prepare('INSERT INTO events(at,actor_id,actor_name,kind,short,detail,changes,link,for_user) VALUES(?,?,?,?,?,?,?,?,?)').run(Date.now(), null, 'המערכת', kind || 'system', short, detail || '', '[]', link || '', userId).lastInsertRowid);
    queueEvent(id);
    return id;
  };

  // ניסיונות חוזרים
  let busy = false;
  const timer = setInterval(async () => {
    if (busy) return; busy = true;
    try { for (const d of db.prepare("SELECT * FROM deliveries WHERE status IN ('retry','pending') AND next_at<=? ORDER BY id LIMIT 50").all(Date.now())) await deliver(d); }
    catch (e) { console.error(e); } finally { busy = false; }
  }, Number(process.env.PUSH_RETRY_MS || 20000));
  timer.unref();
  app.flushPush = async () => { for (const d of db.prepare("SELECT * FROM deliveries WHERE status IN ('retry','pending')").all()) await deliver(d); };

  // ---------- מרכז ההתראות ----------
  const evView = (e, full) => {
    const del = db.prepare('SELECT label,status,attempts,last_status,last_error,sent_at,next_at FROM deliveries WHERE event_id=?').all(e.id);
    return { id: e.id, at: e.at, when: dtIL(e.at), actor: e.actor_name, kind: e.kind, short: e.short, detail: e.detail, changes: JSON.parse(e.changes || '[]'), link: e.link, seen: !!e.seen_at, deliveries: full ? del : undefined,
      delivery: !del.length ? 'none' : del.some(x => x.status === 'sent') ? 'sent' : del.some(x => ['pending', 'retry'].includes(x.status)) ? 'retry' : 'failed' };
  };
  // כל משתמש רואה רק את ההתראות שלו: המנהל הראשי — את כל הפעולות; משתמש אחר — את הפעולות שלו ואת מה שנשלח אליו.
  // מצב נקרא/לא נקרא ומחיקה נשמרים לכל משתמש בנפרד (event_user). מחיקה מסתירה את ההתראה מהמרכז שלו בלבד:
  // הפעולה המקורית, יומן הביקורת ובקשות שממתינות לאישור לא נפגעים.
  const scope = (u) => isOwner(u) ? { where: 'e.for_user IS NULL', args: [], seen: 'COALESCE(eu.seen, e.seen_at IS NOT NULL)' }
    : { where: '(e.actor_id=? OR e.for_user=?)', args: [u.id, u.id], seen: `COALESCE(eu.seen, CASE WHEN e.for_user=${Number(u.id)} THEN e.seen_at IS NOT NULL ELSE 1 END)` };
  const KINDS = { request: 'בקשות לאישור', security: 'אבטחה וגישה', system: 'מערכת', alert: 'התראות חשבון', action: 'פעולות בחשבון', test: 'בדיקה' };
  const kindOfEv = (k) => KINDS[k] ? k : 'action';
  function listFor(u, q = new URLSearchParams()) {
    const S = scope(u), cond = [S.where, 'eu.deleted_at IS NULL'], args = [...S.args];
    if (q.get('from')) { cond.push('e.at>=?'); args.push(Date.parse(q.get('from') + 'T00:00:00+03:00')); }
    if (q.get('to')) { cond.push('e.at<=?'); args.push(Date.parse(q.get('to') + 'T23:59:59+02:00')); }
    const rows = db.prepare(`SELECT e.*, ${S.seen} AS useen FROM events e LEFT JOIN event_user eu ON eu.event_id=e.id AND eu.user_id=? WHERE ${cond.join(' AND ')} ORDER BY e.id DESC LIMIT 500`).all(u.id, ...args);
    const kind = q.get('kind'), unread = q.get('unread') === '1';
    return rows.filter(e => (!kind || kindOfEv(e.kind) === kind) && (!unread || !e.useen));
  }
  const unseenOf = (u) => { const S = scope(u); return db.prepare(`SELECT COUNT(*) n FROM events e LEFT JOIN event_user eu ON eu.event_id=e.id AND eu.user_id=? WHERE ${S.where} AND eu.deleted_at IS NULL AND NOT ${S.seen}`).get(u.id, ...S.args).n; };
  app.unseenOf = unseenOf;
  const visible = (u, id) => { const S = scope(u); return db.prepare(`SELECT e.id FROM events e WHERE e.id=? AND ${S.where}`).get(id, ...S.args); };
  const setState = db.prepare('INSERT INTO event_user(event_id,user_id,seen,deleted_at) VALUES(?,?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET seen=COALESCE(excluded.seen, event_user.seen), deleted_at=excluded.deleted_at');
  const setSeen = db.prepare('INSERT INTO event_user(event_id,user_id,seen) VALUES(?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET seen=excluded.seen');
  r.get('/api/events', (ctx) => {
    if (ctx.q.get('count') === '1') return { unseen: unseenOf(ctx.user) }; // לפעמון בלבד
    const own = isOwner(ctx.user);
    const items = listFor(ctx.user, ctx.q).map(e => ({ ...evView(e, own), seen: !!e.useen, kindGroup: kindOfEv(e.kind) }));
    return { items, unseen: unseenOf(ctx.user), kinds: Object.entries(KINDS).map(([v, label]) => ({ v, label })) };
  });
  r.get('/api/events/:id', (ctx) => {
    const e = db.prepare('SELECT * FROM events WHERE id=?').get(Number(ctx.params.id));
    if (!e || !visible(ctx.user, e.id)) throw err(404, 'ההתראה לא נמצאה');
    if (!e.seen_at && (isOwner(ctx.user) || e.for_user === ctx.user.id)) db.prepare('UPDATE events SET seen_at=? WHERE id=?').run(Date.now(), e.id);
    setSeen.run(e.id, ctx.user.id, 1);
    return { ...evView(e, isOwner(ctx.user)), seen: true };
  });
  r.post('/api/events/seen-all', (ctx) => {
    for (const e of listFor(ctx.user)) setSeen.run(e.id, ctx.user.id, 1);
    if (isOwner(ctx.user)) db.prepare('UPDATE events SET seen_at=? WHERE seen_at IS NULL AND for_user IS NULL').run(Date.now());
    else db.prepare('UPDATE events SET seen_at=? WHERE seen_at IS NULL AND for_user=?').run(Date.now(), ctx.user.id);
    return { ok: true, unseen: unseenOf(ctx.user) };
  });
  // סימון נקרא / לא נקרא (בודד או כמה יחד)
  r.post('/api/events/seen', (ctx) => {
    const ids = [...new Set((ctx.body.ids || []).map(Number))].filter(id => visible(ctx.user, id));
    const on = ctx.body.seen ? 1 : 0;
    for (const id of ids) setSeen.run(id, ctx.user.id, on);
    return { ok: true, n: ids.length, unseen: unseenOf(ctx.user) };
  });
  // מחיקה מהמרכז: לפי מזהים, ״כל ההתראות״ או ״רק שנקראו״. מחזיר את המזהים כדי שאפשר יהיה לבטל תוך 10 שניות.
  r.post('/api/events/delete', (ctx) => {
    const b = ctx.body, now = Date.now();
    let ids;
    if (b.all) ids = listFor(ctx.user).map(e => e.id);
    else if (b.read) ids = listFor(ctx.user).filter(e => e.useen).map(e => e.id);
    else ids = [...new Set((b.ids || []).map(Number))].filter(id => visible(ctx.user, id));
    if (!ids.length) return { ok: true, ids: [], unseen: unseenOf(ctx.user) };
    db.exec('BEGIN');
    try { for (const id of ids) setState.run(id, ctx.user.id, null, now); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok: true, ids, n: ids.length, unseen: unseenOf(ctx.user) };
  });
  r.post('/api/events/restore', (ctx) => {
    const ids = [...new Set((ctx.body.ids || []).map(Number))].filter(id => visible(ctx.user, id));
    for (const id of ids) db.prepare('UPDATE event_user SET deleted_at=NULL WHERE event_id=? AND user_id=?').run(id, ctx.user.id);
    return { ok: true, n: ids.length, unseen: unseenOf(ctx.user) };
  });
  r.post('/api/events/:id/resend', async (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי');
    const id = Number(ctx.params.id);
    db.prepare("UPDATE deliveries SET status='pending', next_at=? WHERE event_id=? AND status IN ('failed','retry')").run(Date.now(), id);
    await queueEvent(id);
    return evView(db.prepare('SELECT * FROM events WHERE id=?').get(id), true);
  });

  // ---------- חיבור הטלפון (מנהל ראשי בלבד) ----------
  // כל משתמש מנהל רק את המכשירים שלו: התראות המנהל נשלחות רק למכשירים שהמנהל הראשי חיבר
  r.get('/api/push/key', () => ({ key: vPub }));
  r.get('/api/push/devices', (ctx) => {
    const ep = ctx.q.get('endpoint') || '';
    const mineOnly = 'WHERE p.user_id=' + Number(ctx.user.id);
    return { key: vPub, devices: db.prepare(`SELECT endpoint,label,ua,created_at,last_at,last_ok,last_status,last_err FROM push_subs p ${mineOnly} ORDER BY created_at`).all().map(d => ({ ...d, here: d.endpoint === ep, endpoint: undefined, id: Buffer.from(d.endpoint).toString('base64url').slice(-16) })),
      pending: db.prepare(`SELECT COUNT(*) n FROM deliveries d JOIN push_subs p ON p.endpoint=d.endpoint ${mineOnly} AND d.status IN ('pending','retry')`).get().n,
      failed: db.prepare(`SELECT COUNT(*) n FROM deliveries d JOIN push_subs p ON p.endpoint=d.endpoint ${mineOnly} AND d.status='failed'`).get().n };
  });
  r.post('/api/push/subscribe', (ctx) => {
    const s = ctx.body.sub || {}, k = s.keys || {};
    if (!okEndpoint(s.endpoint)) throw err(400, 'כתובת ההתראות של המכשיר לא מוכרת');
    if (unb64u(k.p256dh).length !== 65 || unb64u(k.auth).length < 16) throw err(400, 'מפתחות ההתראות של המכשיר לא תקינים');
    const label = String(ctx.body.label || '').slice(0, 40) || 'הטלפון שלי';
    const taken = db.prepare('SELECT user_id FROM push_subs WHERE endpoint=?').get(s.endpoint);
    const others = db.prepare('SELECT COUNT(*) n FROM push_subs WHERE user_id=? AND endpoint<>?').get(ctx.user.id, s.endpoint).n;
    if (taken && taken.user_id !== ctx.user.id && !isOwner(ctx.user)) throw err(403, 'המכשיר הזה מחובר להתראות של משתמש אחר');
    db.prepare(`INSERT INTO push_subs(endpoint,user_id,p256dh,auth,ua,label,created_at) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, ua=excluded.ua, label=excluded.label`).run(s.endpoint, ctx.user.id, k.p256dh, k.auth, ctx.ua, label, Date.now());
    auditPlain(ctx, 'חיבור טלפון להתראות', { entity: 'push', after: { label } });
    // מכשיר נוסף להתראות המנהל → התראה למכשירים שכבר מחוברים (הראשון לא מתריע על עצמו)
    if (isOwner(ctx.user) && !taken && others) app.notifyOwner({ short: 'שינוי בהגדרות הגישה', detail: `חובר מכשיר חדש לקבלת התראות המנהל: ${label}`, kind: 'security', link: '#/settings' });
    return { ok: true };
  });
  r.post('/api/push/remove', (ctx) => {
    const all = db.prepare('SELECT endpoint FROM push_subs WHERE user_id=?').all(ctx.user.id);
    const ep = ctx.body.endpoint || all.find(x => Buffer.from(x.endpoint).toString('base64url').slice(-16) === ctx.body.id)?.endpoint;
    db.prepare('DELETE FROM push_subs WHERE endpoint=? AND user_id=?').run(String(ep || ''), ctx.user.id);
    auditPlain(ctx, 'ניתוק טלפון מהתראות', { entity: 'push' });
    return { ok: true };
  });
  r.post('/api/push/test', async (ctx) => {
    if (!userSubs(ctx.user.id).length) throw err(400, 'עדיין לא חובר טלפון. לחץ קודם ״חיבור האייפון שלי״');
    const id = Number(db.prepare('INSERT INTO events(at,actor_id,actor_name,kind,short,detail,changes,link,for_user) VALUES(?,?,?,?,?,?,?,?,?)').run(Date.now(), ctx.user.id, ctx.user.name, 'test', 'התראת בדיקה', 'ההתראות פועלות. בקשות חדשות ועדכונים יופיעו כאן, גם כשהאתר סגור.', '[]', '', isOwner(ctx.user) ? null : ctx.user.id).lastInsertRowid);
    db.prepare('UPDATE events SET seen_at=? WHERE id=?').run(Date.now(), id);
    await queueEvent(id);
    return evView(db.prepare('SELECT * FROM events WHERE id=?').get(id), true);
  });
}

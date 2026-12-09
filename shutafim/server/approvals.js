// מרכז אישורים: כל שינוי שהשותף (אדמין משני בפיקוח) מבקש נשמר כבקשה, ונכנס לחשבון רק אחרי אישור של המנהל הראשי.
// - בקשה = שורה אחת או חבילה של כמה שורות; כל שורה היא פעולה עסקית רגילה (מכירה, גבייה, הוצאה, ביטול, עריכה…).
// - לפני שמירה ובכל פתיחה, הבקשה "מורצת על יבש" בתוך טרנזקציה שמבוטלת: כך רואים בדיוק מה ישתנה (חוב, קופה, מלאי, חלק כל שותף)
//   לפי המצב העדכני, והשגיאות מתגלות מיד.
// - האישור חל על הגרסה המדויקת שהמנהל ראה: מספר גרסה + חתימה של ההשפעה. אם משהו השתנה — האישור נחסם ומוצגים הנתונים החדשים.
// - אישור כפול, לחיצה משני מכשירים או רענון מבצעים את הפעולה פעם אחת בלבד.
import { err, sha256, ils, dmy, todayIL, clean, toAg } from './util.js';
import { tx } from './db.js';

const KINDS = [
  [/^\/api\/receipts\/\d+\/correct$/, 'תיקון תשלום'], [/^\/api\/payouts\/\d+\/correct$/, 'תיקון תשלום לשותף'], [/^\/api\/transfers\/\d+\/correct$/, 'תיקון העברה לקופה'],
  [/^\/api\/void\/transfers\//, 'ביטול העברה לקופה'], [/^\/api\/void\/payouts\//, 'ביטול תשלום לשותף'], [/^\/api\/void\/investments\//, 'ביטול השקעה'],
  [/^\/api\/customers\/\d+\/delete$/, 'מחיקת לקוח'], [/^\/api\/customers\/\d+\/archive$/, 'ארכיון לקוח'],
  [/^\/api\/products\/\d+\/delete$/, 'מחיקת מוצר'], [/^\/api\/products\/\d+\/archive$/, 'ארכיון מוצר'],
  [/^\/api\/suppliers\/\d+\/delete$/, 'מחיקת ספק'], [/^\/api\/suppliers\/\d+\/archive$/, 'ארכיון ספק'], [/^\/api\/partners\/\d+$/, 'פרטי שותף'],
  [/^\/api\/receipts$/, 'גבייה'], [/^\/api\/sales$/, 'מכירה'], [/^\/api\/sales\/\d+\/edit$/, 'תיקון מכירה'], [/^\/api\/sales\/\d+\/return$/, 'החזרה / ביטול מכירה'],
  [/^\/api\/sales\/\d+\/schedule$/, 'שינוי לוח תשלומים'], [/^\/api\/expenses$/, 'הוצאה'], [/^\/api\/expenses\/\d+\/edit$/, 'תיקון הוצאה'], [/^\/api\/expenses\/\d+\/link$/, 'שיוך הוצאה'], [/^\/api\/receipts\/\d+\/external$/, 'קישור קבלה רשמית'],
  [/^\/api\/void\/receipts\//, 'ביטול תשלום'], [/^\/api\/void\/expenses\//, 'ביטול הוצאה'], [/^\/api\/void\//, 'ביטול רישום'],
  [/^\/api\/purchases/, 'רכישת מלאי'], [/^\/api\/stock\//, 'עדכון מלאי'], [/^\/api\/closings/, 'חשבון וחלוקת רווחים'], [/^\/api\/payouts/, 'תשלום לשותף'],
  [/^\/api\/transfers/, 'העברה לקופה'], [/^\/api\/investments/, 'השקעה'], [/^\/api\/customers/, 'פרטי לקוח'], [/^\/api\/suppliers/, 'ספק'],
  [/^\/api\/products/, 'מוצר'], [/^\/api\/locations/, 'מיקום מלאי'], [/^\/api\/partners\/pcts/, 'אחוזי חלוקת רווח'], [/^\/api\/settings/, 'הגדרות'],
];
export const kindOf = (path) => (KINDS.find(([re]) => re.test(path)) || [null, 'שינוי'])[1];
// פעולות שהאישור שלהן דורש אימות חוזר של המנהל
const SENSITIVE = /^\/api\/(closings|payouts|partners\/pcts|settings|receipts\/\d+\/correct|transfers\/\d+\/correct|customers\/\d+\/delete)/;

export const STATUS_LABEL = { draft: 'טיוטה', pending: 'ממתינה לאישור', returned: 'הוחזרה לתיקון', approved: 'אושרה ובוצעה', rejected: 'נדחתה', withdrawn: 'נמשכה' };
// שדות שהשותף יכול לתקן בבקשה שכבר נשלחה
export const FIELD = { amount: 'סכום', date: 'תאריך', time: 'שעה', qty: 'כמות', unitPrice: 'מחיר ליחידה', discount: 'הנחה', unitCost: 'מחיר ליחידה', extraCost: 'עלויות נלוות',
  description: 'תיאור', category: 'סוג הוצאה', note: 'הערה', method: 'אמצעי תשלום', reason: 'סיבה', credit: 'זיכוי', counted: 'כמות שנספרה', name: 'שם', phone: 'טלפון',
  plannedPrice: 'מחיר מכירה מתוכנן', docNo: 'מספר אסמכתה' };

export function registerApprovals(app) {
  const { db, r, need, isOwner, needReauth, auditPlain, hooks, makeC, findRoute, routeParams } = app;
  const userRow = (id) => db.prepare('SELECT * FROM users WHERE id=?').get(id);
  const owner = () => db.prepare("SELECT * FROM users WHERE role='owner'").get();
  const pnameOf = (pid) => db.prepare('SELECT name FROM partners WHERE id=?').get(pid)?.name || '';
  const cname = (id) => db.prepare('SELECT name FROM customers WHERE id=?').get(id)?.name || '';

  // ---------- מצב החשבון לצורך השוואה לפני/אחרי ----------
  function state() {
    const acc = Object.fromEntries(db.prepare('SELECT account, SUM(amount) s FROM entries GROUP BY account').all().map(x => [x.account, x.s]));
    const cust = Object.fromEntries(db.prepare(`SELECT s.customer_id cid, SUM(MAX(i.amount - COALESCE((SELECT SUM(a.amount) FROM allocations a JOIN receipts r ON r.id=a.receipt_id
      WHERE a.installment_id=i.id AND r.voided_at IS NULL),0),0)) open FROM installments i JOIN sales s ON s.id=i.sale_id GROUP BY s.customer_id`).all().map(x => [x.cid, x.open]));
    const stock = Object.fromEntries(db.prepare(`SELECT p, loc, SUM(q) q FROM (SELECT product_id p, to_loc loc, qty q FROM stock_moves WHERE to_loc IS NOT NULL
      UNION ALL SELECT product_id, from_loc, -qty FROM stock_moves WHERE from_loc IS NOT NULL) GROUP BY p, loc`).all().map(x => [x.p + ':' + x.loc, x.q]));
    return { acc, cust, stock };
  }
  const PL = (a) => a === 'rev' || a === 'cogs' || a.startsWith('exp:');
  function diff(b, a) {
    const out = [];
    const ids = new Set([...Object.keys(b.cust), ...Object.keys(a.cust)]);
    for (const id of ids) { const x = b.cust[id] || 0, y = a.cust[id] || 0; if (x !== y) out.push({ group: 'חוב', label: `יתרת החוב של ${cname(Number(id))}`, before: x, after: y, unit: 'ils' }); }
    const g = (acc, k) => acc[k] || 0;
    const accs = new Set([...Object.keys(b.acc), ...Object.keys(a.acc)]);
    const label = (k) => {
      const [t, id] = k.split(':');
      if (k === 'cash') return ['קופה', 'קופת העסק', 1];
      if (t === 'held') return ['קופה', `כספי העסק אצל ${pnameOf(Number(id))}`, 1];
      if (t === 'pay') return ['שותפים', `מגיע ל${pnameOf(Number(id))} החזר הוצאות`, -1];
      if (t === 'cap') return ['שותפים', `ההון של ${pnameOf(Number(id))} בעסק`, -1];
      if (t === 'dist') return ['שותפים', `רווח שהוקצה ל${pnameOf(Number(id))} וטרם הועבר`, -1];
      if (t === 'ap') return ['ספקים', `חוב לספק ${db.prepare('SELECT name FROM suppliers WHERE id=?').get(Number(id))?.name || ''}`, -1];
      return null;
    };
    for (const k of [...accs].sort()) { const L = label(k); if (!L) continue; const x = g(b.acc, k) * L[2], y = g(a.acc, k) * L[2]; if (x !== y) out.push({ group: L[0], label: L[1], before: x, after: y, unit: 'ils' }); }
    const inv = (acc) => Object.keys(acc).filter(k => k.startsWith('inv:')).reduce((s, k) => s + acc[k], 0);
    if (inv(b.acc) !== inv(a.acc)) out.push({ group: 'מלאי', label: 'שווי המלאי', before: inv(b.acc), after: inv(a.acc), unit: 'ils' });
    const profit = (acc) => -Object.keys(acc).filter(PL).reduce((s, k) => s + acc[k], 0);
    const pb = profit(b.acc), pa = profit(a.acc);
    if (pb !== pa) {
      out.push({ group: 'רווח', label: 'רווח העסק (מצטבר)', before: pb, after: pa, unit: 'ils' });
      for (const p of db.prepare('SELECT * FROM partners ORDER BY sort').all()) out.push({ group: 'רווח', label: `חלקו של ${p.name} בשינוי (${p.profit_bp / 100}%)`, before: 0, after: Math.round((pa - pb) * p.profit_bp / 10000), unit: 'ils', delta: true });
    }
    const keys = new Set([...Object.keys(b.stock), ...Object.keys(a.stock)]);
    for (const k of keys) {
      const x = b.stock[k] || 0, y = a.stock[k] || 0; if (x === y) continue;
      const [pid, loc] = k.split(':').map(Number);
      out.push({ group: 'מלאי', label: `${db.prepare('SELECT name FROM products WHERE id=?').get(pid)?.name || 'מוצר'} אצל ${app.stock.locName(loc)}`, before: x, after: y, unit: 'units' });
    }
    return out;
  }

  // ---------- הרצה על יבש: מבצעים את כל השורות ומבטלים ----------
  const itemsOf = (id) => db.prepare('SELECT * FROM request_items WHERE request_id=? AND removed_at IS NULL ORDER BY seq, id').all(id);
  function runItem(it, user, ctxBase, sink) {
    const route = findRoute(it.method, it.path);
    if (!route || !route.handler.__fn) throw err(400, 'פעולה לא מוכרת בבקשה');
    const body = typeof it.body === 'string' ? JSON.parse(it.body) : it.body;
    const ctx = { ...ctxBase, user, params: routeParams(route, it.path), body, q: new URLSearchParams() };
    return route.handler.__fn(makeC(ctx, sink));
  }
  function simulate(userId, items) {
    const user = userRow(userId);
    const ctxBase = { ip: '', ua: '', session: { id: 'sim', stage: 'full', reauth_at: Date.now() }, approval: { by: null, name: null, requestId: null, simulate: true } };
    db.exec('BEGIN IMMEDIATE');
    try {
      const before = state(), out = []; let error = null;
      // לקוח שנוצר רק בהרצה המדומה מקבל מזהה זמני שמתבטל. אסור לשייך אליו את הבקשה — אותו מזהה יינתן אחר כך ללקוח אחר.
      const maxCust = db.prepare('SELECT COALESCE(MAX(id),0) m FROM customers').get().m;
      for (const it of items) {
        const sink = {};
        try { runItem(it, user, ctxBase, sink); } catch (e) { error = e.message || 'שגיאה'; out.push({ error }); break; }
        const link = sink.ev?.link || '';
        const body = typeof it.body === 'string' ? JSON.parse(it.body) : it.body;
        const cm = /#\/customer\/(\d+)/.exec(link);
        const temp = cm && Number(cm[1]) > maxCust;
        out.push({ summary: sink.ev?.detail || '', changes: sink.ev?.changes || [], link: temp ? '' : link, customerId: cm && !temp ? Number(cm[1]) : (Number(body.customerId) || null) });
      }
      return { items: out, impact: error ? [] : diff(before, state()), error };
    } finally { db.exec('ROLLBACK'); }
  }
  const hashOf = (q, items, sim) => sha256(JSON.stringify({ v: q.version, items: items.map(i => [i.id, i.path, i.body]), impact: sim.impact, err: sim.error }));

  function log(reqId, user, action, { note = null, version = null, data = null } = {}) {
    db.prepare('INSERT INTO request_log(request_id,at,user_id,user_name,action,note,version,data) VALUES(?,?,?,?,?,?,?,?)').run(reqId, Date.now(), user?.id ?? null, user?.name ?? 'המערכת', action, note, version, data ? JSON.stringify(data) : null);
  }
  const titleOf = (items) => items.length > 1 ? `חבילה של ${items.length} שורות` : kindOf(items[0]?.path || '');
  // התראה: במסך הנעילה רק נוסח כללי; הפרטים בתוך האתר
  function notifyNew(q, items, what = 'new') {
    const k = q.kind === 'access' ? 'גישה' : items.length > 1 ? 'חבילה' : kindOf(items[0]?.path || '');
    const short = what === 'new' ? `בקשת ${k} חדשה ממתינה לאישורך` : what === 'changed' ? `בקשת ${k} עודכנה וממתינה לאישורך` : `בקשת ${k} נמשכה`;
    const u = userRow(q.user_id);
    const detail = `${u.name}: ${q.kind === 'access' ? JSON.parse(q.access || '{}').text : items.map(i => i.summary || kindOf(i.path)).join('\n')}`;
    app.notifyOwner({ short, detail, kind: 'request', link: `#/requests/${q.id}` });
  }
  function notifyPartner(q, decision, note) {
    const word = { approved: 'אושרה', rejected: 'נדחתה', returned: 'הוחזרה לתיקון' }[decision];
    app.notifyUser(q.user_id, { short: `הבקשה שלך ${word}`, detail: `בקשה ${q.id} (${q.title}) ${word}${note ? `. הערת המנהל: ${note}` : ''}`, kind: 'request', link: `#/requests/${q.id}` });
  }

  // ---------- הגשה: השותף לוחץ "שלח לרובי לאישור" (או "שמירה בטיוטה") בכל טופס ----------
  hooks.submit = (ctx, handler) => {
    const user = ctx.user;
    const draft = String(ctx.req?.headers['x-request-mode'] || '') === 'draft';
    const pathname = new URL(ctx.req.url, 'http://x').pathname;
    const item = { method: ctx.req.method, path: pathname, body: JSON.stringify(ctx.body || {}) };
    void handler;
    let q = draft ? db.prepare("SELECT * FROM requests WHERE user_id=? AND status='draft' AND kind='action' ORDER BY id DESC LIMIT 1").get(user.id) : null;
    const prev = q ? itemsOf(q.id) : [];
    const sim = simulate(user.id, [...prev, item]);
    if (sim.error) throw err(409, sim.error);
    const last = sim.items[sim.items.length - 1];
    const now = Date.now();
    const out = tx(db, () => {
      if (!q) {
        const id = Number(db.prepare('INSERT INTO requests(user_id,kind,status,title,customer_id,version,created_at,submitted_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)')
          .run(user.id, 'action', draft ? 'draft' : 'pending', kindOf(pathname), last.customerId, now, draft ? null : now, now).lastInsertRowid);
        q = db.prepare('SELECT * FROM requests WHERE id=?').get(id);
        log(id, user, draft ? 'נפתחה טיוטה' : 'הוגשה לאישור', { version: 1 });
      }
      const seq = db.prepare('SELECT COALESCE(MAX(seq),0)+1 n FROM request_items WHERE request_id=?').get(q.id).n;
      const body = ctx.body || {};
      db.prepare('INSERT INTO request_items(request_id,seq,method,path,body,summary,link,customer_id,business_date,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .run(q.id, seq, item.method, item.path, item.body, last.summary, last.link, last.customerId, body.date || todayIL(), now);
      if (prev.length) {
        const items = itemsOf(q.id);
        db.prepare('UPDATE requests SET title=?, version=version+1, updated_at=?, customer_id=COALESCE(customer_id, ?) WHERE id=?').run(titleOf(items), now, last.customerId, q.id);
        log(q.id, user, 'נוספה שורה לטיוטה', { version: q.version + 1, data: { path: item.path } });
      }
      if (ctx.idemKey) db.prepare('INSERT OR IGNORE INTO idem(key,user_id,status,body,at) VALUES(?,?,?,?,?)').run(ctx.idemKey, user.id, 200, JSON.stringify({ pending: true, requestId: q.id, draft }), now);
      return db.prepare('SELECT * FROM requests WHERE id=?').get(q.id);
    });
    auditPlain(ctx, draft ? 'שמירת שורה בטיוטה' : 'הגשת בקשה לאישור', { entity: 'request', id: out.id, requestId: out.id, customerId: last.customerId, link: `#/requests/${out.id}`, after: { kind: kindOf(pathname), summary: last.summary } });
    if (!draft) notifyNew(out, itemsOf(out.id));
    return { pending: true, draft, requestId: out.id, status: out.status, title: out.title, summary: last.summary, owner: owner()?.name || 'המנהל הראשי' };
  };

  // ---------- תצוגת בקשה ----------
  const editableFields = (body) => Object.entries(body).filter(([k, v]) => FIELD[k] && (typeof v === 'string' || typeof v === 'number')).map(([k, v]) => ({ key: k, label: FIELD[k], value: v }));
  function view(q, viewer, { fresh = true } = {}) {
    const items = itemsOf(q.id);
    const live = fresh && ['pending', 'draft', 'returned'].includes(q.status) && q.kind === 'action';
    const sim = live ? simulate(q.user_id, items) : null;
    const u = userRow(q.user_id);
    const result = q.result ? JSON.parse(q.result) : null;
    return {
      id: q.id, kind: q.kind, status: q.status, statusLabel: STATUS_LABEL[q.status], title: q.title, version: q.version,
      user: u?.name, userId: q.user_id, customerId: q.customer_id, customer: q.customer_id ? cname(q.customer_id) : null,
      createdAt: q.created_at, submittedAt: q.submitted_at, updatedAt: q.updated_at, decidedAt: q.decided_at,
      decidedBy: q.decided_by ? userRow(q.decided_by)?.name : null, decisionNote: q.decision_note, result,
      access: q.access ? JSON.parse(q.access) : null,
      items: items.map((it, i) => {
        const body = JSON.parse(it.body); const s = sim?.items[i];
        return { id: it.id, seq: it.seq, kind: kindOf(it.path), path: it.path, businessDate: it.business_date, createdAt: it.created_at,
          summary: s?.summary ?? it.summary, changes: s?.changes || [], link: s?.link ?? it.link, error: s?.error || null, fields: editableFields(body), customerId: it.customer_id };
      }),
      impact: sim?.impact || [], error: sim?.error || null, hash: sim ? hashOf(q, items, sim) : null,
      log: db.prepare('SELECT at, user_name, action, note, version, data FROM request_log WHERE request_id=? ORDER BY id').all(q.id).map(l => ({ ...l, data: l.data ? JSON.parse(l.data) : null })),
      canDecide: isOwner(viewer) && q.status === 'pending',
      canEdit: viewer.id === q.user_id && ['draft', 'pending', 'returned'].includes(q.status) && q.kind === 'action',
      canSubmit: viewer.id === q.user_id && ['draft', 'returned'].includes(q.status),
      canWithdraw: viewer.id === q.user_id && ['draft', 'pending', 'returned'].includes(q.status),
      needsReauth: items.some(it => SENSITIVE.test(it.path)) || (q.access && JSON.parse(q.access).resource?.startsWith('closing')),
    };
  }
  const load = (ctx) => {
    const q = db.prepare('SELECT * FROM requests WHERE id=?').get(Number(ctx.params.id));
    if (!q || (!isOwner(ctx.user) && q.user_id !== ctx.user.id) || (isOwner(ctx.user) && q.status === 'draft' && q.user_id !== ctx.user.id)) throw err(404, 'הבקשה לא נמצאה');
    return q;
  };

  r.get('/api/requests', (ctx) => {
    const own = isOwner(ctx.user), qs = ctx.q;
    const cond = [], args = [];
    if (own) cond.push("status<>'draft'"); else { cond.push('user_id=?'); args.push(ctx.user.id); }
    const st = qs.get('status'); if (st === 'open') cond.push("status IN ('pending','returned','draft')"); else if (st) { cond.push('status=?'); args.push(st); }
    if (qs.get('user')) { cond.push('user_id=?'); args.push(Number(qs.get('user'))); }
    if (qs.get('customer')) { cond.push('(customer_id=? OR id IN (SELECT request_id FROM request_items WHERE customer_id=?))'); args.push(Number(qs.get('customer')), Number(qs.get('customer'))); }
    if (qs.get('from')) { cond.push('COALESCE(submitted_at,created_at)>=?'); args.push(Date.parse(qs.get('from') + 'T00:00:00+02:00')); }
    if (qs.get('to')) { cond.push('COALESCE(submitted_at,created_at)<=?'); args.push(Date.parse(qs.get('to') + 'T23:59:59+03:00')); }
    const kind = qs.get('kind');
    const rows = db.prepare(`SELECT * FROM requests WHERE ${cond.join(' AND ')} ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'returned' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END, COALESCE(submitted_at,created_at) DESC LIMIT 300`).all(...args);
    return rows.map(q => {
      const items = itemsOf(q.id);
      return { id: q.id, kind: q.kind, status: q.status, statusLabel: STATUS_LABEL[q.status], title: q.title, user: userRow(q.user_id)?.name, userId: q.user_id,
        customer: q.customer_id ? cname(q.customer_id) : null, customerId: q.customer_id, submittedAt: q.submitted_at, createdAt: q.created_at, decidedAt: q.decided_at,
        businessDate: items[0]?.business_date || null, lines: items.length, kinds: [...new Set(items.map(i => kindOf(i.path)))],
        summary: q.kind === 'access' ? JSON.parse(q.access || '{}').text : (items[0]?.summary || ''), version: q.version };
    }).filter(x => !kind || x.kinds.includes(kind) || (kind === 'גישה' && x.kind === 'access'));
  });
  r.get('/api/requests/count', (ctx) => {
    if (isOwner(ctx.user)) return { pending: db.prepare("SELECT COUNT(*) n FROM requests WHERE status='pending'").get().n };
    const c = (st) => db.prepare('SELECT COUNT(*) n FROM requests WHERE user_id=? AND status=?').get(ctx.user.id, st).n;
    const d = db.prepare("SELECT id FROM requests WHERE user_id=? AND status='draft' AND kind='action' ORDER BY id DESC LIMIT 1").get(ctx.user.id);
    return { pending: c('pending'), returned: c('returned'), draft: c('draft'), draftId: d?.id || null, draftLines: d ? itemsOf(d.id).length : 0 };
  });
  r.get('/api/requests/:id', (ctx) => {
    const q = load(ctx);
    const v = view(q, ctx.user);
    if (isOwner(ctx.user) && q.status === 'pending' && !db.prepare("SELECT 1 FROM request_log WHERE request_id=? AND action='נפתחה לבדיקה אצל המנהל' AND version=?").get(q.id, q.version)) {
      log(q.id, ctx.user, 'נפתחה לבדיקה אצל המנהל', { version: q.version });
    }
    return v;
  });

  // ---------- החלטות המנהל ----------
  r.post('/api/requests/:id/approve', (ctx) => {
    need(isOwner(ctx.user), 'רק המנהל הראשי מאשר בקשות');
    const q = load(ctx);
    if (q.status === 'approved') return { ok: true, replayed: true, result: q.result ? JSON.parse(q.result) : null, request: view(q, ctx.user, { fresh: false }) };
    if (q.status !== 'pending') throw err(409, `אי אפשר לאשר: הבקשה ${STATUS_LABEL[q.status]}`);
    const fresh = () => view(db.prepare('SELECT * FROM requests WHERE id=?').get(q.id), ctx.user);
    if (Number(ctx.body.version) !== q.version) throw err(409, 'השותף עדכן את הבקשה אחרי שפתחת אותה. בדוק את הנתונים המעודכנים ואשר שוב.', { changed: true, request: fresh() });
    let items = [], sim = null;
    if (q.kind === 'action') {
      items = itemsOf(q.id); sim = simulate(q.user_id, items);
      if (sim.error) throw err(409, 'אי אפשר לבצע את הבקשה במצב הנוכחי: ' + sim.error, { request: fresh() });
      if (hashOf(q, items, sim) !== ctx.body.hash) throw err(409, 'מאז שפתחת את הבקשה השתנו הנתונים בחשבון (למשל נרשם תשלום אחר לאותו חוב). ההשפעה חושבה מחדש — בדוק ואשר שוב.', { changed: true, request: fresh() });
    }
    const acc = q.access ? JSON.parse(q.access) : null;
    if (items.some(it => SENSITIVE.test(it.path)) || acc?.resource?.startsWith('closing')) needReauth(ctx);
    const partner = userRow(q.user_id);
    const note = clean(ctx.body.note);
    const result = tx(db, () => {
      const cur = db.prepare('SELECT * FROM requests WHERE id=?').get(q.id);
      if (cur.status === 'approved') return { replayed: true, ...(cur.result ? JSON.parse(cur.result) : {}) };
      if (cur.status !== 'pending' || cur.version !== q.version) throw err(409, 'הבקשה השתנתה בינתיים. רענן ובדוק שוב.', { changed: true });
      const outs = [];
      const ctxBase = { ip: ctx.ip, ua: ctx.ua, session: ctx.session, req: null, approval: { by: ctx.user.id, name: ctx.user.name, requestId: q.id } };
      for (const it of items) { const sink = {}; const res = runItem(it, partner, ctxBase, sink); outs.push({ itemId: it.id, res, summary: sink.ev?.detail || '', link: sink.ev?.link || '' }); }
      if (acc) {
        db.prepare('INSERT INTO access_grants(user_id,resource,from_date,to_date,expires_at,request_id,created_at) VALUES(?,?,?,?,?,?,?)')
          .run(q.user_id, acc.resource, acc.from || null, acc.to || null, Date.now() + acc.hours * 3600e3, q.id, Date.now());
      }
      const res = { items: outs.map(o => ({ itemId: o.itemId, summary: o.summary, link: o.link, receiptId: o.res?.receiptId || o.res?.receipt?.id || null, id: o.res?.id ?? null })), grant: acc ? { until: Date.now() + acc.hours * 3600e3 } : null };
      db.prepare("UPDATE requests SET status='approved', decided_at=?, decided_by=?, decision_note=?, result=?, updated_at=? WHERE id=?").run(Date.now(), ctx.user.id, note || null, JSON.stringify(res), Date.now(), q.id);
      for (const o of outs) db.prepare('UPDATE request_items SET summary=?, link=? WHERE id=?').run(o.summary || null, o.link || null, o.itemId);
      log(q.id, ctx.user, 'אושרה ובוצעה', { note, version: q.version, data: { impact: sim?.impact || [] } });
      return res;
    });
    if (!result.replayed) {
      for (const f of app.afterActHooks || []) { try { f(); } catch (e) { console.error(e); } }
      auditPlain(ctx, 'אישור בקשה וביצוע', { entity: 'request', id: q.id, requestId: q.id, customerId: q.customer_id, link: `#/requests/${q.id}`, after: { title: q.title, note, version: q.version } });
      notifyPartner(q, 'approved', note);
    }
    return { ok: true, result, request: view(db.prepare('SELECT * FROM requests WHERE id=?').get(q.id), ctx.user, { fresh: false }) };
  });
  for (const [path, status, word] of [['return', 'returned', 'החזרה לתיקון'], ['reject', 'rejected', 'דחייה']]) {
    r.post(`/api/requests/:id/${path}`, (ctx) => {
      need(isOwner(ctx.user), 'רק המנהל הראשי מחליט על בקשות');
      const q = load(ctx);
      if (q.status === status) return { ok: true, replayed: true };
      if (q.status !== 'pending') throw err(409, `אי אפשר: הבקשה ${STATUS_LABEL[q.status]}`);
      const note = clean(ctx.body.note);
      if (!note) throw err(400, status === 'rejected' ? 'יש לכתוב את סיבת הדחייה' : 'יש לכתוב מה צריך לתקן');
      db.prepare('UPDATE requests SET status=?, decided_at=?, decided_by=?, decision_note=?, updated_at=? WHERE id=? AND status=\'pending\'').run(status, Date.now(), ctx.user.id, note, Date.now(), q.id);
      log(q.id, ctx.user, status === 'rejected' ? 'נדחתה' : 'הוחזרה לתיקון', { note, version: q.version });
      auditPlain(ctx, `${word} של בקשה`, { entity: 'request', id: q.id, requestId: q.id, customerId: q.customer_id, link: `#/requests/${q.id}`, after: { note } });
      notifyPartner(q, status, note);
      return { ok: true, request: view(db.prepare('SELECT * FROM requests WHERE id=?').get(q.id), ctx.user, { fresh: false }) };
    });
  }

  // ---------- פעולות השותף על הבקשה שלו ----------
  const mine = (ctx) => { const q = load(ctx); if (q.user_id !== ctx.user.id) throw err(403, 'רק מי שהגיש את הבקשה יכול לשנות אותה'); return q; };
  r.post('/api/requests/:id/items/:itemId', (ctx) => {
    const q = mine(ctx);
    if (!['draft', 'pending', 'returned'].includes(q.status)) throw err(409, `אי אפשר לערוך: הבקשה ${STATUS_LABEL[q.status]}`);
    const it = db.prepare('SELECT * FROM request_items WHERE id=? AND request_id=? AND removed_at IS NULL').get(Number(ctx.params.itemId), q.id); if (!it) throw err(404, 'השורה לא נמצאה');
    const body = JSON.parse(it.body), changed = [];
    for (const [k, v] of Object.entries(ctx.body.fields || {})) {
      if (!FIELD[k] || !(k in body) || typeof v === 'object') continue;
      const nv = typeof body[k] === 'number' ? Number(v) : String(v);
      if (String(body[k]) !== String(nv)) { changed.push({ key: k, label: FIELD[k], from: body[k], to: nv }); body[k] = nv; }
    }
    if (!changed.length) return view(q, ctx.user);
    const items = itemsOf(q.id).map(x => x.id === it.id ? { ...x, body: JSON.stringify(body) } : x);
    const sim = simulate(q.user_id, items);
    if (sim.error) throw err(409, sim.error);
    const s = sim.items[items.findIndex(x => x.id === it.id)];
    tx(db, () => {
      db.prepare('UPDATE request_items SET body=?, summary=?, link=?, business_date=? WHERE id=?').run(JSON.stringify(body), s.summary, s.link, body.date || it.business_date, it.id);
      db.prepare('UPDATE requests SET version=version+1, updated_at=? WHERE id=?').run(Date.now(), q.id);
      log(q.id, ctx.user, 'עריכה של השותף', { version: q.version + 1, data: { changes: changed } });
    });
    auditPlain(ctx, 'עריכת בקשה ממתינה', { entity: 'request', id: q.id, requestId: q.id, before: Object.fromEntries(changed.map(c => [c.label, c.from])), after: Object.fromEntries(changed.map(c => [c.label, c.to])) });
    const nq = db.prepare('SELECT * FROM requests WHERE id=?').get(q.id);
    if (q.status === 'pending') notifyNew(nq, itemsOf(q.id), 'changed');
    return view(nq, ctx.user);
  });
  r.post('/api/requests/:id/items/:itemId/remove', (ctx) => {
    const q = mine(ctx);
    if (!['draft', 'returned'].includes(q.status)) throw err(409, 'אפשר להסיר שורה רק מטיוטה או מבקשה שהוחזרה לתיקון');
    db.prepare('UPDATE request_items SET removed_at=? WHERE id=? AND request_id=?').run(Date.now(), Number(ctx.params.itemId), q.id);
    const items = itemsOf(q.id);
    db.prepare('UPDATE requests SET version=version+1, updated_at=?, title=? WHERE id=?').run(Date.now(), items.length ? titleOf(items) : q.title, q.id);
    log(q.id, ctx.user, 'הוסרה שורה', { version: q.version + 1 });
    return view(db.prepare('SELECT * FROM requests WHERE id=?').get(q.id), ctx.user);
  });
  r.post('/api/requests/:id/submit', (ctx) => {
    const q = mine(ctx);
    if (q.status === 'pending') return view(q, ctx.user);
    if (!['draft', 'returned'].includes(q.status)) throw err(409, `אי אפשר להגיש: הבקשה ${STATUS_LABEL[q.status]}`);
    const items = itemsOf(q.id); if (!items.length) throw err(400, 'אין שורות בבקשה');
    const sim = simulate(q.user_id, items); if (sim.error) throw err(409, sim.error);
    db.prepare("UPDATE requests SET status='pending', submitted_at=?, updated_at=?, title=?, version=version+1 WHERE id=?").run(Date.now(), Date.now(), titleOf(items), q.id);
    log(q.id, ctx.user, q.status === 'draft' ? 'הוגשה לאישור' : 'הוגשה שוב אחרי תיקון', { version: q.version + 1 });
    auditPlain(ctx, 'הגשת בקשה לאישור', { entity: 'request', id: q.id, requestId: q.id, customerId: q.customer_id });
    const nq = db.prepare('SELECT * FROM requests WHERE id=?').get(q.id);
    notifyNew(nq, items);
    return view(nq, ctx.user);
  });
  r.post('/api/requests/:id/withdraw', (ctx) => {
    const q = mine(ctx);
    if (q.status === 'withdrawn') return { ok: true };
    if (!['draft', 'pending', 'returned'].includes(q.status)) throw err(409, `אי אפשר למשוך: הבקשה ${STATUS_LABEL[q.status]}`);
    db.prepare("UPDATE requests SET status='withdrawn', updated_at=? WHERE id=?").run(Date.now(), q.id);
    log(q.id, ctx.user, 'נמשכה על ידי השותף', { version: q.version });
    auditPlain(ctx, 'משיכת בקשה', { entity: 'request', id: q.id, requestId: q.id });
    if (q.status === 'pending') notifyNew(q, itemsOf(q.id), 'withdrawn');
    return { ok: true };
  });

  // ---------- בקשת גישה: חשבון היסטורי סגור או ייצוא מרוכז ----------
  r.post('/api/requests/access', (ctx) => {
    if (isOwner(ctx.user)) throw err(400, 'למנהל הראשי יש גישה מלאה');
    const b = ctx.body, res = String(b.resource || '');
    let text;
    if (/^closing:\d+$/.test(res)) {
      const cl = db.prepare('SELECT * FROM closings WHERE id=?').get(Number(res.split(':')[1])); if (!cl) throw err(404, 'החשבון לא נמצא');
      text = `גישה לחשבון הסגור ${dmy(cl.start)}–${dmy(cl.end)}`;
    } else if (res === 'export') text = `ייצוא מרוכז של נתונים${b.from || b.to ? ` לתקופה ${dmy(b.from) || 'מההתחלה'}–${dmy(b.to) || 'היום'}` : ''}`;
    else throw err(400, 'יש לבחור למה מבקשים גישה');
    const hours = Math.min(Math.max(Number(b.hours) || 24, 1), 168);
    text += ` למשך ${hours} שעות${clean(b.note) ? ` — ${clean(b.note)}` : ''}`;
    const access = { resource: res, from: b.from || null, to: b.to || null, hours, text };
    const id = Number(db.prepare("INSERT INTO requests(user_id,kind,status,title,version,created_at,submitted_at,updated_at,access) VALUES(?,'access','pending','בקשת גישה',1,?,?,?,?)")
      .run(ctx.user.id, Date.now(), Date.now(), Date.now(), JSON.stringify(access)).lastInsertRowid);
    log(id, ctx.user, 'הוגשה בקשת גישה', { version: 1, data: access });
    auditPlain(ctx, 'בקשת גישה', { entity: 'request', id, requestId: id, after: access });
    notifyNew(db.prepare('SELECT * FROM requests WHERE id=?').get(id), []);
    return { pending: true, requestId: id };
  });
  app.hasAccess = (user, resource, { from, to } = {}) => {
    if (isOwner(user)) return true;
    const g = db.prepare('SELECT * FROM access_grants WHERE user_id=? AND resource=? AND expires_at>? AND revoked_at IS NULL ORDER BY expires_at DESC').all(user.id, resource, Date.now());
    return g.some(x => (!x.from_date || !from || from >= x.from_date) && (!x.to_date || !to || to <= x.to_date));
  };

  // רשימת בקשות ממתינות שנוגעות ללקוח (לתצוגה בכרטיס הלקוח — בנפרד מהנתונים המאושרים)
  app.pendingForCustomer = (customerId, viewer) => {
    const rows = db.prepare(`SELECT ri.*, rq.status, rq.user_id, rq.id rid FROM request_items ri JOIN requests rq ON rq.id=ri.request_id
      WHERE ri.customer_id=? AND ri.removed_at IS NULL AND rq.status IN ('pending','returned','draft') ORDER BY ri.id`).all(customerId)
      .filter(x => x.status !== 'draft' || x.user_id === viewer.id);
    const items = rows.map(x => { const b = JSON.parse(x.body); return { requestId: x.rid, status: x.status, statusLabel: STATUS_LABEL[x.status], kind: kindOf(x.path), summary: x.summary, amount: b.amount !== undefined ? toAg(b.amount) : null, user: userRow(x.user_id)?.name, isReceipt: x.path === '/api/receipts' }; });
    return { items, collect: items.filter(i => i.isReceipt).reduce((a, i) => a + (i.amount || 0), 0) };
  };
  void ils;
}

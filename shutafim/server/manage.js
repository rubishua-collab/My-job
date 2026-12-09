// ניהול נתונים: סל מחזור (מחיקה רכה ושחזור), ארכיון, מחיקה בטוחה של לקוחות/מוצרים/ספקים, היסטוריית שינויים לכל רשומה,
// ניהול משתמשים (עריכה, השעיה/חסימה, מחיקה, התחברות אחרונה) ופרטי שותף.
// כללים:
// - נתונים חשבונאיים (מכירות, תקבולים, הוצאות, רכישות, תנועות) לא נמחקים: הם מבוטלים בתנועה נגדית מתועדת, והמקור נשמר.
// - מחיקה רכה מותרת רק לרשומה שאין לה תנועות כספיות. אחרת — ארכיון (הרשומה נשמרת ומוסתרת מרשימות הבחירה).
// - כל שחזור בודק התנגשויות עם נתונים שנוספו מאז המחיקה (שם/טלפון/דוא״ל/שותף תפוס).
// - יומן הביקורת לא ניתן לעריכה או למחיקה (נעול ברמת המסד).
import { err, clean, dmy, ils } from './util.js';
import { tx } from './db.js';

const BIN_DAYS = 30;
const KIND = { customer: 'לקוח', product: 'מוצר', supplier: 'ספק', user: 'משתמש', invite: 'הזמנה', expense: 'הוצאה' };
const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;

export function registerManage(app) {
  const { db, r, act, need, isOwner, needReauth, auditPlain, kvGet, kvSet } = app;
  const ownerOnly = (c, msg = 'הפעולה הזו שמורה למנהל הראשי') => need(isOwner(c.user), msg);
  const binDays = () => Number(kvGet('bin_days')) || BIN_DAYS;

  // ---------- סל מחזור ----------
  function binPut(c, { entity, id, label, data, reason }) {
    return Number(db.prepare('INSERT INTO recycle_bin(entity,entity_id,label,kind_label,data,reason,deleted_by,deleted_name,deleted_at,approved_name) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(entity, id, label, KIND[entity] || entity, JSON.stringify(data), reason || null, c.user.id, c.user.name, Date.now(), c.approval?.name || null).lastInsertRowid);
  }
  app.binPut = binPut;
  const openBin = (entity, id) => db.prepare('SELECT * FROM recycle_bin WHERE entity=? AND entity_id=? AND restored_at IS NULL AND purged_at IS NULL ORDER BY id DESC').get(entity, id);

  // שחזור לפי סוג: בדיקת התנגשויות, החזרת הרשומה. מחזיר תיאור קצר.
  const RESTORE = {
    customer(x) {
      const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(x.entity_id); if (!cu) throw err(409, 'הלקוח כבר נמחק לצמיתות');
      const dup = db.prepare('SELECT name FROM customers WHERE id<>? AND deleted_at IS NULL AND (name=? OR (?<>\'\' AND phone=?))').get(cu.id, cu.name, cu.phone || '', cu.phone || '');
      if (dup) throw err(409, `לא ניתן לשחזר: כבר קיים לקוח פעיל בשם או בטלפון הזה (${dup.name}). ערוך או מחק אותו קודם.`);
      db.prepare('UPDATE customers SET deleted_at=NULL, updated_at=? WHERE id=?').run(Date.now(), cu.id);
      return cu.name;
    },
    product(x) {
      const p = db.prepare('SELECT * FROM products WHERE id=?').get(x.entity_id); if (!p) throw err(409, 'המוצר כבר נמחק לצמיתות');
      if (db.prepare('SELECT 1 FROM products WHERE id<>? AND deleted_at IS NULL AND name=?').get(p.id, p.name)) throw err(409, `לא ניתן לשחזר: כבר קיים מוצר בשם ״${p.name}״`);
      db.prepare('UPDATE products SET deleted_at=NULL WHERE id=?').run(p.id);
      return p.name;
    },
    supplier(x) {
      const s = db.prepare('SELECT * FROM suppliers WHERE id=?').get(x.entity_id); if (!s) throw err(409, 'הספק כבר נמחק לצמיתות');
      if (db.prepare('SELECT 1 FROM suppliers WHERE id<>? AND deleted_at IS NULL AND name=?').get(s.id, s.name)) throw err(409, `לא ניתן לשחזר: כבר קיים ספק בשם ״${s.name}״`);
      db.prepare('UPDATE suppliers SET deleted_at=NULL, updated_at=? WHERE id=?').run(Date.now(), s.id);
      return s.name;
    },
    // משתמש משוחזר חוזר במצב ״מושהה״: הגישה חוזרת רק בפעולה מפורשת של המנהל
    user(x) {
      const d = JSON.parse(x.data || '{}'), u = db.prepare('SELECT * FROM users WHERE id=?').get(x.entity_id); if (!u) throw err(409, 'המשתמש לא נמצא');
      const clash = db.prepare('SELECT name FROM users WHERE id<>? AND deleted_at IS NULL AND (login=? OR email=? OR (? IS NOT NULL AND username=?))').get(u.id, d.login, d.email, d.username || null, d.username || null);
      if (clash) throw err(409, `לא ניתן לשחזר: שם המשתמש או הדוא״ל תפוסים כעת על ידי ${clash.name}`);
      const pid = d.partnerId && !db.prepare('SELECT 1 FROM users WHERE partner_id=? AND deleted_at IS NULL AND id<>?').get(d.partnerId, u.id) ? d.partnerId : null;
      if (db.prepare('SELECT 1 FROM invites WHERE contact=? AND used_at IS NULL AND revoked_at IS NULL AND deleted_at IS NULL AND expires_at>?').get(d.email, Date.now())) throw err(409, 'קיימת הזמנה פתוחה לכתובת הזו. בטל אותה קודם.');
      db.prepare("UPDATE users SET deleted_at=NULL, login=?, email=?, username=?, partner_id=?, active=0, block_kind='suspended', block_reason='שוחזר מסל המחזור' WHERE id=?")
        .run(d.login, d.email, d.username || null, pid, u.id);
      return u.name + (d.partnerId && !pid ? ' (השותף שלו כבר משויך למשתמש אחר — יש לשייך מחדש)' : '');
    },
    // הוצאה שבוטלה: נרשמת מחדש ביומן (כולל חיוב הלקוח, אם היה)
    expense: (x, c) => app.restoreExpense(c, x.entity_id),
    invite(x) {
      const i = db.prepare('SELECT * FROM invites WHERE id=?').get(x.entity_id); if (!i) throw err(409, 'ההזמנה לא נמצאה');
      db.prepare('UPDATE invites SET deleted_at=NULL WHERE id=?').run(i.id);
      return i.contact;
    },
  };
  // ניקוי סופי אחרי תקופת השמירה: לקוח/מוצר/ספק שאין עליו שום הפניה נמחק מהמסד; אחרת נשאר מוסתר.
  const PURGE = {
    customer: (id) => { if (!db.prepare('SELECT 1 FROM sales WHERE customer_id=? UNION SELECT 1 FROM receipts WHERE customer_id=? UNION SELECT 1 FROM expenses WHERE customer_id=?').get(id, id, id)) db.prepare('DELETE FROM customers WHERE id=? AND deleted_at IS NOT NULL').run(id); },
    product: (id) => { if (!db.prepare('SELECT 1 FROM inv_moves WHERE product_id=? UNION SELECT 1 FROM sales WHERE product_id=? UNION SELECT 1 FROM purchases WHERE product_id=? UNION SELECT 1 FROM stock_ops WHERE product_id=?').get(id, id, id, id)) db.prepare('DELETE FROM products WHERE id=? AND deleted_at IS NOT NULL').run(id); },
    supplier: (id) => { if (!db.prepare('SELECT 1 FROM purchases WHERE supplier_id=? UNION SELECT 1 FROM supplier_payments WHERE supplier_id=? UNION SELECT 1 FROM supplier_returns WHERE supplier_id=?').get(id, id, id)) db.prepare('DELETE FROM suppliers WHERE id=? AND deleted_at IS NOT NULL').run(id); },
  };
  function purgeOld() {
    const limit = Date.now() - binDays() * 864e5;
    for (const x of db.prepare('SELECT * FROM recycle_bin WHERE restored_at IS NULL AND purged_at IS NULL AND deleted_at<?').all(limit)) {
      tx(db, () => { PURGE[x.entity]?.(x.entity_id); db.prepare('UPDATE recycle_bin SET purged_at=? WHERE id=?').run(Date.now(), x.id); });
      auditPlain({}, 'ניקוי אוטומטי מסל המחזור (תקופת השמירה הסתיימה)', { entity: x.entity, id: x.entity_id, userName: 'המערכת', before: { label: x.label } });
    }
  }
  app.purgeBin = purgeOld;
  try { purgeOld(); } catch (e) { console.error(e); }
  const tm = setInterval(() => { try { purgeOld(); } catch (e) { console.error(e); } }, 6 * 3600e3); tm.unref();

  const binView = (x) => ({ id: x.id, entity: x.entity, entityId: x.entity_id, label: x.label, kind: x.kind_label, reason: x.reason, by: x.deleted_name, approvedBy: x.approved_name,
    at: x.deleted_at, data: x.data ? JSON.parse(x.data) : null, expiresAt: x.deleted_at + binDays() * 864e5,
    status: x.restored_at ? 'restored' : x.purged_at ? 'purged' : 'deleted', restoredAt: x.restored_at, restoredBy: x.restored_name });
  r.get('/api/bin', (c) => {
    ownerOnly(c, 'סל המחזור זמין למנהל הראשי בלבד');
    const q = String(c.q.get('q') || '').trim(), kind = c.q.get('kind') || '', show = c.q.get('show') || 'deleted';
    const rows = db.prepare('SELECT * FROM recycle_bin ORDER BY id DESC LIMIT 1000').all().map(binView)
      .filter(x => (show === 'all' || x.status === show) && (!kind || x.entity === kind) && (!q || (x.label || '').includes(q) || (x.by || '').includes(q) || (x.reason || '').includes(q)));
    return { items: rows, days: binDays(), kinds: Object.entries(KIND).map(([v, label]) => ({ v, label })) };
  });
  r.post('/api/bin/restore', act({ owner: true }, (c) => {
    const ids = [...new Set((c.body.ids || []).map(Number).filter(Boolean))];
    if (!ids.length) throw err(400, 'לא נבחרו רשומות לשחזור');
    if (ids.length > 1) needReauth(c); // שחזור מרוכז — אימות נוסף בקוד מהדוא״ל
    const done = [];
    for (const id of ids) {
      const x = db.prepare('SELECT * FROM recycle_bin WHERE id=?').get(id);
      if (!x) throw err(404, 'הרשומה לא נמצאה בסל המחזור');
      if (x.restored_at) throw err(409, `״${x.label}״ כבר שוחזר`);
      if (x.purged_at) throw err(409, `״${x.label}״ נמחק לצמיתות בתום תקופת השמירה`);
      const label = RESTORE[x.entity](x, c);
      db.prepare('UPDATE recycle_bin SET restored_at=?, restored_by=?, restored_name=? WHERE id=?').run(Date.now(), c.user.id, c.user.name, x.id);
      c.audit({ action: `שחזור ${x.kind_label} מסל המחזור`, entity: x.entity, id: x.entity_id, before: { deleted: true, deletedBy: x.deleted_name, at: x.deleted_at }, after: { restored: true, label } });
      done.push(label);
    }
    c.event({ short: `${c.user.name} שחזר מסל המחזור`, detail: `שוחזרו ${done.length} רשומות: ${done.join(', ')}`, link: '#/bin' });
    return { ok: true, restored: done };
  }));
  r.post('/api/bin/settings', act({ owner: true }, (c) => {
    const d = Number(c.body.days);
    if (!Number.isInteger(d) || d < 7 || d > 3650) throw err(400, 'תקופת השמירה צריכה להיות בין 7 ל-3650 ימים');
    const old = binDays(); kvSet('bin_days', d);
    c.audit({ action: 'שינוי תקופת השמירה בסל המחזור', entity: 'settings', before: { days: old }, after: { days: d } });
    return { days: d };
  }));

  // ---------- היסטוריית שינויים לרשומה ----------
  const ENT = { customer: ['customer', 'customers'], sale: ['sale', 'sales'], receipt: ['receipt', 'receipts'], expense: ['expense', 'expenses'], product: ['product', 'products'],
    supplier: ['supplier', 'suppliers'], purchase: ['purchase', 'purchases'], investment: ['investment', 'investments'], payout: ['payout', 'payouts'], transfer: ['transfer', 'transfers'],
    user: ['user', 'users'], invite: ['invite', 'invites'], partner: ['partner', 'partners'] };
  r.get('/api/history/:entity/:id', (c) => {
    ownerOnly(c, 'היסטוריית השינויים זמינה למנהל הראשי');
    const names = ENT[c.params.entity]; if (!names) throw err(404, 'סוג רשומה לא מוכר');
    const id = Number(c.params.id);
    const extra = c.params.entity === 'customer' ? ' OR customer_id=?' : '';
    const rows = db.prepare(`SELECT * FROM audit WHERE (entity IN (?,?) AND entity_id=?)${extra} ORDER BY id DESC LIMIT 300`).all(...names, id, ...(extra ? [id] : []));
    return rows.map(a => ({ id: a.id, at: a.at, by: a.user_name, action: a.action, approvedBy: a.approved_name, requestId: a.request_id,
      before: a.before ? JSON.parse(a.before) : null, after: a.after ? JSON.parse(a.after) : null }));
  });

  // ---------- לקוחות: ארכיון ומחיקה ----------
  const customer = (id) => { const cu = db.prepare('SELECT * FROM customers WHERE id=? AND deleted_at IS NULL').get(Number(id)); if (!cu) throw err(404, 'הלקוח לא נמצא'); return cu; };
  const openOf = (cid) => (app.openInstallments ? app.openInstallments(cid).reduce((a, i) => a + i.open, 0) : 0);
  r.post('/api/customers/:id/archive', act({}, (c) => {
    const cu = customer(c.params.id), on = c.body.on !== false;
    const open = openOf(cu.id);
    if (on && open > 0 && !c.body.confirmDebt) throw err(409, `ללקוח ${cu.name} יש יתרת חוב פתוחה של ${ils(open)}. הארכיון לא מוחק את החוב, אבל הלקוח לא יופיע ברשימות הבחירה. יש לאשר במפורש.`, { needConfirm: true, open });
    db.prepare('UPDATE customers SET archived_at=?, updated_at=?, version=version+1 WHERE id=?').run(on ? Date.now() : null, Date.now(), cu.id);
    c.audit({ action: on ? 'העברת לקוח לארכיון' : 'החזרת לקוח מהארכיון', entity: 'customer', id: cu.id, customerId: cu.id, before: { archived: !!cu.archived_at }, after: { archived: on, openDebt: open, reason: clean(c.body.reason) || null } });
    c.event({ short: `${c.user.name} ${on ? 'העביר לקוח לארכיון' : 'החזיר לקוח מהארכיון'}`, detail: `${cu.name}${open ? ` (יתרת חוב פתוחה ${ils(open)} נשארת בחשבון)` : ''}`, link: `#/customer/${cu.id}` });
    return { ok: true };
  }));
  r.post('/api/customers/:id/delete', act({}, (c) => {
    const cu = customer(c.params.id), why = clean(c.body.reason, 300);
    if (!why) throw err(400, 'יש לכתוב סיבה למחיקה');
    const sales = db.prepare('SELECT COUNT(*) n FROM sales WHERE customer_id=?').get(cu.id).n, rec = db.prepare('SELECT COUNT(*) n FROM receipts WHERE customer_id=?').get(cu.id).n;
    const exps = db.prepare('SELECT COUNT(*) n FROM expenses WHERE customer_id=? AND voided_at IS NULL').get(cu.id).n;
    if (sales || rec || exps) throw err(409, `אי אפשר למחוק את ${cu.name}: יש לו ${[sales && `${sales} עסקאות`, rec && `${rec} תשלומים`, exps && `${exps} הוצאות`].filter(Boolean).join(', ')} ברישומים החשבונאיים. אפשר להעביר לארכיון, או לבטל קודם את הרישומים.`, { archiveInstead: true });
    db.prepare('UPDATE customers SET deleted_at=?, updated_at=? WHERE id=?').run(Date.now(), Date.now(), cu.id);
    binPut(c, { entity: 'customer', id: cu.id, label: cu.name, data: cu, reason: why });
    c.audit({ action: 'מחיקת לקוח (לסל המחזור)', entity: 'customer', id: cu.id, customerId: cu.id, before: cu, after: { deleted: true, reason: why } });
    c.event({ short: `${c.user.name} מחק לקוח`, detail: `${cu.name} הועבר לסל המחזור. סיבה: ${why}`, link: '#/customers' });
    return { ok: true };
  }));

  // ---------- מוצרים וספקים: ארכיון ומחיקה ----------
  function archiveDelete(table, entity, label, usedSql) {
    const get = (id) => { const x = db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).get(Number(id)); if (!x) throw err(404, `ה${label} לא נמצא`); return x; };
    r.post(`/api/${table}/:id/archive`, act({}, (c) => {
      const x = get(c.params.id), on = c.body.on !== false;
      db.prepare(`UPDATE ${table} SET archived_at=? WHERE id=?`).run(on ? Date.now() : null, x.id);
      c.audit({ action: on ? `העברת ${label} לארכיון` : `החזרת ${label} מהארכיון`, entity, id: x.id, before: { archived: !!x.archived_at }, after: { archived: on } });
      c.event({ short: `${c.user.name} ${on ? `העביר ${label} לארכיון` : `החזיר ${label} מהארכיון`}`, detail: x.name, link: table === 'products' ? '#/stock' : `#/supplier/${x.id}` });
      return { ok: true };
    }));
    r.post(`/api/${table}/:id/delete`, act({}, (c) => {
      const x = get(c.params.id), why = clean(c.body.reason, 300);
      if (!why) throw err(400, 'יש לכתוב סיבה למחיקה');
      const used = usedSql(x.id);
      if (used) throw err(409, `אי אפשר למחוק את ${x.name}: ${used}. אפשר להעביר לארכיון — הנתונים נשמרים והוא לא יופיע ברשימות הבחירה.`, { archiveInstead: true });
      db.prepare(`UPDATE ${table} SET deleted_at=? WHERE id=?`).run(Date.now(), x.id);
      binPut(c, { entity, id: x.id, label: x.name, data: x, reason: why });
      c.audit({ action: `מחיקת ${label} (לסל המחזור)`, entity, id: x.id, before: x, after: { deleted: true, reason: why } });
      c.event({ short: `${c.user.name} מחק ${label}`, detail: `${x.name} הועבר לסל המחזור. סיבה: ${why}`, link: table === 'products' ? '#/stock' : '#/suppliers' });
      return { ok: true };
    }));
  }
  archiveDelete('products', 'product', 'מוצר', (id) => {
    const n = (sql) => db.prepare(sql).get(id).n;
    const parts = [[n('SELECT COUNT(*) n FROM purchases WHERE product_id=?'), 'רכישות'], [n('SELECT COUNT(*) n FROM sales WHERE product_id=?'), 'מכירות'], [n('SELECT COUNT(*) n FROM stock_ops WHERE product_id=?'), 'תנועות מלאי']].filter(([k]) => k);
    if (!parts.length && db.prepare('SELECT COUNT(*) n FROM products WHERE deleted_at IS NULL').get().n <= 1) return 'זה המוצר היחיד במערכת';
    return parts.length ? `יש לו ${parts.map(([k, l]) => `${k} ${l}`).join(', ')}` : null;
  });
  archiveDelete('suppliers', 'supplier', 'ספק', (id) => {
    const n = (sql) => db.prepare(sql).get(id).n;
    const parts = [[n('SELECT COUNT(*) n FROM purchases WHERE supplier_id=?'), 'רכישות'], [n('SELECT COUNT(*) n FROM supplier_payments WHERE supplier_id=?'), 'תשלומים']].filter(([k]) => k);
    return parts.length ? `יש לו ${parts.map(([k, l]) => `${k} ${l}`).join(', ')}` : null;
  });

  // ---------- פרטי שותף ----------
  r.post('/api/partners/:id', act({ owner: true }, (c) => {
    const p = db.prepare('SELECT * FROM partners WHERE id=?').get(Number(c.params.id)); if (!p) throw err(404, 'השותף לא נמצא');
    const name = clean(c.body.name, 40); if (!name) throw err(400, 'יש להזין שם');
    if (db.prepare('SELECT 1 FROM partners WHERE name=? AND id<>?').get(name, p.id)) throw err(409, 'כבר קיים שותף בשם הזה');
    db.prepare('UPDATE partners SET name=? WHERE id=?').run(name, p.id);
    c.audit({ action: 'עריכת פרטי שותף', entity: 'partner', id: p.id, before: { name: p.name }, after: { name } });
    c.event({ short: `${c.user.name} עדכן פרטי שותף`, detail: `שם השותף עודכן מ־${p.name} ל־${name}`, changes: [{ label: 'שם השותף', from: p.name, to: name }], link: '#/partners' });
    return { ok: true };
  }));

  // ---------- משתמשים (מנהל ראשי בלבד) ----------
  const target = (c) => {
    ownerOnly(c, 'רק המנהל הראשי מנהל משתמשים');
    const u = db.prepare('SELECT * FROM users WHERE id=? AND deleted_at IS NULL').get(Number(c.params.id)); if (!u) throw err(404, 'המשתמש לא נמצא');
    // המנהל הראשי הוא היחיד במערכת: אי אפשר למחוק, להשבית או להוריד אותו
    if (u.role === 'owner') throw err(400, 'אי אפשר לשנות, להשבית או למחוק את המנהל הראשי — הוא המנהל היחיד במערכת');
    return u;
  };
  const roleLabel = (u) => u.role === 'owner' ? 'מנהל ראשי' : u.secondary_admin ? 'אדמין משני בפיקוח' : 'צפייה בלבד';
  r.post('/api/users/:id/edit', (c) => {
    const u = target(c); needReauth(c);
    const b = c.body, before = { name: u.name, username: u.username, email: u.email, partnerId: u.partner_id, role: roleLabel(u) };
    const name = b.name !== undefined ? clean(b.name, 60) : u.name; if (!name) throw err(400, 'יש להזין שם');
    let username = b.username !== undefined ? String(b.username || '').trim().toLowerCase() || null : u.username;
    if (username && !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) throw err(400, 'שם משתמש: 3–30 תווים באנגלית, ספרות, נקודה או מקף');
    const email = b.email !== undefined ? String(b.email || '').trim().toLowerCase() : u.email;
    if (!validEmail(email)) throw err(400, 'כתובת דוא״ל לא תקינה');
    const partnerId = b.partnerId === undefined ? u.partner_id : (b.partnerId && b.partnerId !== 'none' ? Number(b.partnerId) : null);
    if (u.role === 'owner' && !partnerId) throw err(400, 'המנהל הראשי חייב להיות משויך לשותף');
    if (partnerId && !db.prepare('SELECT 1 FROM partners WHERE id=?').get(partnerId)) throw err(400, 'השותף לא נמצא');
    const sec = b.role === undefined ? u.secondary_admin : b.role === 'secondary' ? 1 : 0;
    const out = tx(db, () => {
      if (username && db.prepare('SELECT 1 FROM users WHERE (username=? OR login=?) AND id<>?').get(username, username, u.id)) throw err(409, 'שם המשתמש תפוס');
      if (email !== u.email && db.prepare('SELECT 1 FROM users WHERE (email=? OR login=? OR username=?) AND id<>?').get(email, email, email, u.id)) throw err(409, 'הכתובת כבר בשימוש בחשבון אחר');
      if (partnerId && partnerId !== u.partner_id && db.prepare('SELECT 1 FROM users WHERE partner_id=? AND id<>? AND deleted_at IS NULL').get(partnerId, u.id)) throw err(409, 'לשותף הזה כבר משויך משתמש אחר');
      const emailChanged = email !== u.email;
      // כתובת חדשה מאומתת בכניסה הבאה: הקוד יישלח אליה, ורק מי שמחזיק בה יוכל להיכנס. כל החיבורים מנותקים.
      db.prepare('UPDATE users SET name=?, username=?, email=?, login=CASE WHEN login=? THEN ? ELSE login END, partner_id=?, secondary_admin=?, email_verified_at=CASE WHEN ? THEN NULL ELSE email_verified_at END WHERE id=?')
        .run(name, username, email, u.email || '', email, partnerId, sec, emailChanged ? 1 : 0, u.id);
      if (emailChanged || partnerId !== u.partner_id) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      const after = { name, username, email, partnerId, role: sec ? 'אדמין משני בפיקוח' : 'צפייה בלבד' };
      auditPlain(c, 'עריכת משתמש' + (emailChanged ? ' (כתובת דוא״ל חדשה תאומת בכניסה הבאה; החיבורים נותקו)' : ''), { entity: 'user', id: u.id, before, after });
      return { ok: true, emailChanged };
    });
    const ch = [];
    if (name !== u.name) ch.push(`שם: ${u.name} ← ${name}`);
    if (email !== u.email) ch.push('כתובת דוא״ל עודכנה (תאומת בכניסה הבאה)');
    if (sec !== u.secondary_admin) ch.push(`תפקיד: ${sec ? 'אדמין משני בפיקוח' : 'צפייה בלבד'}`);
    if (partnerId !== u.partner_id) ch.push('שיוך לשותף עודכן');
    if (ch.length) app.notifyOwner({ short: 'שינוי בפרטי משתמש', detail: `${u.name}: ${ch.join(' · ')}`, kind: 'security', link: '#/users' });
    return out;
  });
  // מצב גישה: פעיל / מושהה (זמנית) / חסום. בשני האחרונים — כל המכשירים מנותקים מיד, ואין כניסה גם עם קוד תקף.
  r.post('/api/users/:id/status', (c) => {
    const u = target(c), st = c.body.status;
    if (!['active', 'suspended', 'blocked'].includes(st)) throw err(400, 'מצב לא תקין');
    if (st === 'active') needReauth(c); // החזרת גישה — באימות חוזר
    const why = clean(c.body.reason, 200) || null;
    tx(db, () => {
      db.prepare('UPDATE users SET active=?, block_kind=?, block_reason=? WHERE id=?').run(st === 'active' ? 1 : 0, st === 'active' ? null : st, st === 'active' ? null : why, u.id);
      if (st !== 'active') db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      if (st === 'blocked') db.prepare('UPDATE invites SET revoked_at=COALESCE(revoked_at,?), code_hash=NULL WHERE contact=? AND used_at IS NULL').run(Date.now(), u.email || '');
      const L = { active: 'החזרת גישה', suspended: 'השעיית משתמש וניתוק כל המכשירים', blocked: 'חסימת משתמש וניתוק כל המכשירים' }[st];
      auditPlain(c, L, { entity: 'user', id: u.id, before: { active: !!u.active, status: u.block_kind || (u.active ? 'active' : 'suspended') }, after: { status: st, reason: why } });
    });
    app.notifyOwner({ short: 'שינוי בהרשאות', detail: `${u.name}: ${{ active: 'הגישה הופעלה מחדש', suspended: 'הושעה וכל המכשירים נותקו', blocked: 'נחסם וכל המכשירים נותקו' }[st]}`, kind: 'security', link: '#/users' });
    return { ok: true };
  });
  // מחיקת משתמש: הגישה נסגרת והפרטים מועברים לסל המחזור. ההיסטוריה העסקית (מכירות, תשלומים, יומן) נשמרת במלואה —
  // היא רשומה על שם השותף ועל שם המשתמש ביומן, לא נמחקת.
  r.post('/api/users/:id/delete', (c) => {
    const u = target(c); needReauth(c);
    const why = clean(c.body.reason, 300); if (!why) throw err(400, 'יש לכתוב סיבה למחיקה');
    tx(db, () => {
      const data = { login: u.login, email: u.email, username: u.username, partnerId: u.partner_id, role: roleLabel(u), lastLoginAt: u.last_login_at };
      const ghost = `deleted-${u.id}-${Date.now()}@deleted.invalid`;
      db.prepare('UPDATE users SET deleted_at=?, active=0, login=?, email=?, username=NULL, partner_id=NULL WHERE id=?').run(Date.now(), ghost, ghost, u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      db.prepare('DELETE FROM push_subs WHERE user_id=?').run(u.id);
      binPut(c, { entity: 'user', id: u.id, label: `${u.name} (${u.email || u.login})`, data, reason: why });
      auditPlain(c, 'מחיקת משתמש (לסל המחזור; ההיסטוריה נשמרת)', { entity: 'user', id: u.id, before: data, after: { deleted: true, reason: why } });
    });
    app.notifyOwner({ short: 'משתמש נמחק', detail: `${u.name} נמחק והגישה שלו נסגרה. אפשר לשחזר מסל המחזור.`, kind: 'security', link: '#/bin' });
    return { ok: true };
  });
  r.get('/api/users/:id/summary', (c) => {
    const u = target(c);
    const by = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE created_by=?`).get(u.id).n;
    return { sales: by('sales'), receipts: by('receipts'), expenses: by('expenses'), requests: db.prepare('SELECT COUNT(*) n FROM requests WHERE user_id=?').get(u.id).n,
      pending: db.prepare("SELECT COUNT(*) n FROM requests WHERE user_id=? AND status IN ('pending','draft','returned')").get(u.id).n };
  });

  void dmy;
}

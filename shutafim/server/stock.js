// מלאי לפי מקור: ספקים, מיקומים (אצל כל שותף או מחסן), רכישות עם כרטיס מעקב, תזוזות מלאי ממקור ליעד,
// החזרה לספק, פחת, ספירת מלאי, תשלומים לספקים ויומן תנועות עם מסננים.
// המעקב אחרי "מאיזו רכישה הגיעה כל יחידה" נפרד מחישוב העלות (ממוצע משוקלל ביומן הכספי) ואינו משנה אותו.
import { err, toAg, ils, todayIL, needDate, clean, intPos, dmy, addDays, daysBetween, dtIL } from './util.js';
import { KIND_LABEL } from './ledger.js';

export const OP_LABEL = {
  receive: 'קליטה מספק', transfer: 'העברת מלאי', sale: 'מכירה', sale_return: 'החזרה מלקוח', supplier_return: 'החזרה לספק',
  damaged: 'פגום', missing: 'חסר', count: 'תיקון ספירה', count_ok: 'ספירת מלאי', purchase_void: 'ביטול רכישה', legacy: 'הסבה',
};

// ---------- עזרי מלאי (משמשים גם את המכירות וההחזרות) ----------
export function makeStock(db) {
  const pname = (id) => db.prepare('SELECT name FROM partners WHERE id=?').get(Number(id))?.name || '';
  function ensureLocations() {
    for (const p of db.prepare('SELECT id FROM partners WHERE id NOT IN (SELECT partner_id FROM locations WHERE partner_id IS NOT NULL)').all())
      db.prepare('INSERT INTO locations(partner_id,created_at) VALUES(?,?)').run(p.id, Date.now());
  }
  const loc = (id) => db.prepare('SELECT * FROM locations WHERE id=?').get(Number(id));
  const needLoc = (id, label = 'המיקום') => { const l = id ? loc(id) : null; if (!l) throw err(400, `יש לבחור ${label}`); return l; };
  const locOfPartner = (pid) => { ensureLocations(); return db.prepare('SELECT id FROM locations WHERE partner_id=?').get(Number(pid))?.id || null; };
  const locName = (id) => { if (!id) return ''; const l = loc(id); return !l ? '' : l.partner_id ? pname(l.partner_id) : l.name; };
  const locations = () => { ensureLocations(); return db.prepare('SELECT * FROM locations ORDER BY partner_id IS NULL, partner_id, id').all().map(l => ({ id: l.id, name: locName(l.id), partnerId: l.partner_id, active: !!l.active })); };

  // יתרות יחידות לפי רכישת מקור ומיקום
  function lots({ productId = null, locId = null, purchaseId = undefined } = {}) {
    const cond = [], args = [];
    if (productId) { cond.push('product_id=?'); args.push(Number(productId)); }
    if (purchaseId !== undefined) { if (purchaseId === null) cond.push('purchase_id IS NULL'); else { cond.push('purchase_id=?'); args.push(Number(purchaseId)); } }
    const w = cond.length ? ' AND ' + cond.join(' AND ') : '';
    const rows = db.prepare(`SELECT purchase_id, loc, SUM(q) qty FROM (
        SELECT purchase_id, to_loc loc, qty q FROM stock_moves WHERE to_loc IS NOT NULL ${w}
        UNION ALL SELECT purchase_id, from_loc loc, -qty q FROM stock_moves WHERE from_loc IS NOT NULL ${w}
      ) ${locId ? 'WHERE loc=?' : ''} GROUP BY purchase_id, loc HAVING SUM(q)<>0`).all(...args, ...args, ...(locId ? [Number(locId)] : []));
    const pd = db.prepare('SELECT date, id FROM purchases WHERE id=?');
    return rows.map(r => ({ purchaseId: r.purchase_id, locId: r.loc, qty: r.qty, date: r.purchase_id ? pd.get(r.purchase_id)?.date || '9999' : '9999' }))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.purchaseId ?? 1e12) - (b.purchaseId ?? 1e12));
  }
  const qtyAt = (productId, locId) => lots({ productId, locId }).reduce((a, x) => a + x.qty, 0);

  // בחירת יחידות למסירה ממיקום: ברירת מחדל — הרכישה הוותיקה ביותר; אפשר לציין רכישות אחרות לפי מה שנמסר בפועל
  function pick(productId, locId, qty, requested) {
    const avail = lots({ productId, locId }).filter(x => x.qty > 0);
    const total = avail.reduce((a, x) => a + x.qty, 0);
    if (qty > total) throw err(409, `אין מספיק יחידות ב${locName(locId) ? 'מלאי אצל ' + locName(locId) : 'מיקום שנבחר'}: זמינות ${total}, נדרשו ${qty}`);
    if (Array.isArray(requested) && requested.some(r => Number(r.qty) > 0)) {
      const out = requested.filter(r => Number(r.qty) > 0).map(r => {
        const pid = r.purchaseId === null || r.purchaseId === '' || r.purchaseId === undefined ? null : Number(r.purchaseId);
        const q = intPos(r.qty, 'כמות מרכישה');
        const a = avail.find(x => x.purchaseId === pid);
        if (!a || a.qty < q) throw err(409, `ב${pid ? 'רכישה ' + pid : 'מלאי ללא רכישת מקור'} יש אצל ${locName(locId)} רק ${a ? a.qty : 0} יחידות`);
        return { purchaseId: pid, qty: q };
      });
      const s = out.reduce((a, x) => a + x.qty, 0);
      if (s !== qty) throw err(400, `סכום היחידות שנבחרו מהרכישות (${s}) צריך להיות שווה לכמות (${qty})`);
      return out;
    }
    let left = qty; const out = [];
    for (const a of avail) { if (!left) break; const q = Math.min(left, a.qty); out.push({ purchaseId: a.purchaseId, qty: q }); left -= q; }
    return out;
  }

  const insOp = db.prepare('INSERT INTO stock_ops(kind,product_id,date,qty,from_loc,to_loc,purchase_id,sale_id,ref_type,ref_id,txn_id,reverses,note,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const insMove = db.prepare('INSERT INTO stock_moves(op_id,product_id,purchase_id,from_loc,to_loc,qty) VALUES(?,?,?,?,?,?)');
  // רישום פעולת מלאי: כל יחידה זזה ממקור ליעד (null = מחוץ לעסק: ספק, לקוח, פחת)
  function record({ kind, productId, date, qty, from = null, to = null, picks = [], purchaseId = null, saleId = null, refType = null, refId = null, txnId = null, reverses = null, note = '', reason = null, by = null }) {
    const id = Number(insOp.run(kind, Number(productId), date, qty, from, to, purchaseId, saleId, refType, refId, txnId, reverses, note, reason, by, Date.now()).lastInsertRowid);
    for (const p of picks) if (p.qty > 0) insMove.run(id, Number(productId), p.purchaseId, from, to, p.qty);
    return id;
  }
  // ביטול מתועד של פעולת מלאי: פעולה נגדית מקושרת; נבדק שהיחידות עדיין נמצאות ביעד
  function reverseOp(opId, { by, reason, date = null, txnId = null }) {
    const op = db.prepare('SELECT * FROM stock_ops WHERE id=?').get(Number(opId));
    if (!op) throw err(404, 'פעולת המלאי לא נמצאה');
    if (op.reverses) throw err(409, 'אי אפשר לבטל פעולת ביטול');
    if (db.prepare('SELECT 1 FROM stock_ops WHERE reverses=?').get(op.id)) throw err(409, 'הפעולה כבר בוטלה');
    const moves = db.prepare('SELECT * FROM stock_moves WHERE op_id=?').all(op.id);
    if (op.to_loc) for (const m of moves) {
      const have = lots({ productId: op.product_id, locId: op.to_loc, purchaseId: m.purchase_id }).reduce((a, x) => a + x.qty, 0);
      if (have < m.qty) throw err(409, `אי אפשר לבטל: אצל ${locName(op.to_loc)} נשארו רק ${have} יחידות מ${m.purchase_id ? 'רכישה ' + m.purchase_id : 'המלאי'}. קודם יש לבטל את התנועות שבאו אחריה.`);
    }
    const id = Number(insOp.run(op.kind, op.product_id, date || op.date, op.qty, op.to_loc, op.from_loc, op.purchase_id, op.sale_id, op.ref_type, op.ref_id, txnId, op.id, 'ביטול', reason, by, Date.now()).lastInsertRowid);
    for (const m of moves) insMove.run(id, m.product_id, m.purchase_id, m.to_loc, m.from_loc, m.qty);
    db.prepare('UPDATE stock_ops SET voided_at=? WHERE id=?').run(Date.now(), op.id);
    return id;
  }
  // מקורות של מכירה: כמה יחידות מכל רכישה, כמה הוחזרו
  function saleSources(saleId) {
    const rows = db.prepare(`SELECT m.purchase_id, o.kind, o.reverses, m.qty FROM stock_moves m JOIN stock_ops o ON o.id=m.op_id WHERE o.sale_id=? AND o.kind IN ('sale','sale_return')`).all(Number(saleId));
    const map = new Map();
    for (const r of rows) {
      const k = r.purchase_id ?? null; const x = map.get(k) || { purchaseId: k, qty: 0, returned: 0 };
      const sg = r.reverses ? -1 : 1;
      if (r.kind === 'sale') x.qty += sg * r.qty; else x.returned += sg * r.qty;
      map.set(k, x);
    }
    return [...map.values()].filter(x => x.qty || x.returned);
  }
  return { ensureLocations, loc, needLoc, locOfPartner, locName, locations, lots, qtyAt, pick, record, reverseOp, saleSources };
}

// ---------- הסבת נתונים קודמים: רכישות ומכירות שנרשמו לפני השדרוג ----------
export function migrateLots(app) {
  const { db, stock, kvGet, kvSet } = app;
  if (kvGet('lots_v1')) return null;
  stock.ensureLocations();
  const done = (x) => { kvSet('lots_v1', { at: Date.now(), ...x }); return x; };
  if (db.prepare('SELECT 1 FROM stock_ops LIMIT 1').get()) return done({ skipped: 'exists' });
  const purchases = db.prepare('SELECT * FROM purchases WHERE voided_at IS NULL').all();
  const sales = db.prepare('SELECT * FROM sales').all();
  if (!purchases.length && !sales.length) return done({ empty: true });
  db.exec('BEGIN IMMEDIATE');
  try {
    const legacy = Number(db.prepare('INSERT INTO locations(name,created_at) VALUES(?,?)').run('מלאי ותיק — לשייך למיקום', Date.now()).lastInsertRowid);
    const evs = [
      ...purchases.map(p => ({ t: 'p', date: p.date, at: p.created_at || 0, x: p })),
      ...sales.map(s => ({ t: 's', date: s.date, at: s.created_at || 0, x: s })),
      ...db.prepare('SELECT * FROM sale_returns').all().map(r => ({ t: 'r', date: r.date, at: r.created_at || 0, x: r })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
    const note = 'הוסב אוטומטית מנתונים שנרשמו לפני השדרוג';
    let gaps = 0;
    for (const e of evs) {
      if (e.t === 'p') { stock.record({ kind: 'receive', productId: e.x.product_id, date: e.x.date, qty: e.x.qty, to: legacy, picks: [{ purchaseId: e.x.id, qty: e.x.qty }], purchaseId: e.x.id, refType: 'purchase', refId: e.x.id, note }); db.prepare('UPDATE purchases SET location_id=? WHERE id=?').run(legacy, e.x.id); }
      else if (e.t === 's') {
        const avail = stock.lots({ productId: e.x.product_id, locId: legacy }).filter(a => a.qty > 0 && a.purchaseId);
        let left = e.x.qty; const picks = [];
        for (const a of avail) { if (!left) break; const q = Math.min(left, a.qty); picks.push({ purchaseId: a.purchaseId, qty: q }); left -= q; }
        if (left) gaps += left;
        stock.record({ kind: 'sale', productId: e.x.product_id, date: e.x.date, qty: e.x.qty, from: legacy, picks, saleId: e.x.id, refType: 'sale', refId: e.x.id, note });
        db.prepare('UPDATE sales SET from_loc=? WHERE id=?').run(legacy, e.x.id);
      } else {
        const s = db.prepare('SELECT * FROM sales WHERE id=?').get(e.x.sale_id);
        let left = e.x.qty; const picks = [];
        for (const src of stock.saleSources(s.id).reverse()) { if (!left) break; const q = Math.min(left, src.qty - src.returned); if (q > 0) { picks.push({ purchaseId: src.purchaseId, qty: q }); left -= q; } }
        stock.record({ kind: 'sale_return', productId: s.product_id, date: e.x.date, qty: e.x.qty, to: legacy, picks, saleId: s.id, refType: 'sale_return', refId: e.x.id, note });
        db.prepare('UPDATE sale_returns SET to_loc=? WHERE id=?').run(legacy, e.x.id);
      }
    }
    db.exec('COMMIT');
    return done({ legacyLoc: legacy, purchases: purchases.length, sales: sales.length, gaps });
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; }
}

// ---------- מסכים ופעולות ----------
export function registerStock(app) {
  const { db, r, act, ledger, stock } = app;
  const by = (c) => c.user.id, who = (c) => c.user.name;
  const pname = (id) => app.pname(id);
  const reason = (b) => { const x = clean(b.reason, 300); if (!x) throw err(400, 'יש לכתוב סיבה'); return x; };
  const dateOr = (d) => needDate(d || todayIL());
  const product = (id) => { const p = db.prepare('SELECT * FROM products WHERE id=?').get(Number(id)) || db.prepare('SELECT * FROM products ORDER BY id LIMIT 1').get(); if (!p) throw err(400, 'אין מוצר'); return p; };
  const supplier = (id) => db.prepare('SELECT * FROM suppliers WHERE id=? AND deleted_at IS NULL').get(Number(id));
  const sname = (id) => supplier(id)?.name || '';
  const bal = (acc) => app.bal(acc);
  const amountPos = (v, label = 'הסכום') => { const a = toAg(v); if (a <= 0) throw err(400, `${label} צריך להיות גדול מאפס`); return a; };
  const attachment = (v) => (v ? Number(v) || null : null);
  const T = (t) => ({ t }), L = (t, href) => ({ t, href });
  const pLink = (id) => L(`רכישה ${id}`, `#/purchase/${id}`);

  // ---------- מיקומים ----------
  r.get('/api/locations', () => stock.locations());
  r.post('/api/locations', act({}, (c) => {
    const name = clean(c.body.name, 40); if (!name) throw err(400, 'יש להזין שם למיקום');
    const id = Number(db.prepare('INSERT INTO locations(name,created_at) VALUES(?,?)').run(name, Date.now()).lastInsertRowid);
    c.audit({ action: 'הוספת מיקום מלאי', entity: 'location', id, after: { name } });
    c.event({ short: `${who(c)} הוסיף מיקום מלאי`, detail: `נוסף מיקום מלאי: ${name}`, link: '#/stock' });
    return { id };
  }));
  r.post('/api/locations/:id', act({}, (c) => {
    const l = stock.needLoc(c.params.id); if (l.partner_id) throw err(400, 'מיקום של שותף נקרא בשם השותף');
    const name = clean(c.body.name, 40) || l.name;
    db.prepare('UPDATE locations SET name=? WHERE id=?').run(name, l.id);
    c.audit({ action: 'שינוי שם מיקום', entity: 'location', id: l.id, before: { name: l.name }, after: { name } });
    c.event({ short: `${who(c)} שינה שם מיקום`, detail: `שם המיקום עודכן מ־${l.name} ל־${name}`, changes: [{ label: 'שם המיקום', from: l.name, to: name }], link: '#/stock' });
    return { ok: true };
  }));

  // ---------- ספקים ----------
  const purchaseDue = (pid) => {
    const p = db.prepare('SELECT supplier_due, supplier_due_date FROM purchases WHERE id=?').get(pid); if (!p) return 0;
    const paid = db.prepare('SELECT COALESCE(SUM(a.amount),0) s FROM supplier_allocs a JOIN supplier_payments sp ON sp.id=a.payment_id WHERE a.purchase_id=? AND sp.voided_at IS NULL').get(pid).s;
    const ret = db.prepare('SELECT COALESCE(SUM(applied),0) s FROM supplier_returns WHERE purchase_id=? AND voided_at IS NULL').get(pid).s;
    return { due: p.supplier_due, paid, returned: ret, open: p.supplier_due - paid - ret, dueDate: p.supplier_due_date || null };
  };
  app.purchaseDue = purchaseDue;
  const supplierSummary = (s) => {
    const ps = db.prepare('SELECT id,total,voided_at FROM purchases WHERE supplier_id=?').all(s.id);
    const live = ps.filter(p => !p.voided_at);
    return { id: s.id, name: s.name, phone: s.phone, note: s.note, archived: !!s.archived_at, purchases: live.length, bought: live.reduce((a, p) => a + p.total, 0), balance: -bal(`ap:${s.id}`) };
  };
  r.get('/api/suppliers/prices', (c) => priceStats({ productId: c.q.get('productId') }));
  r.get('/api/suppliers', (c) => {
    const q = String(c.q.get('q') || '').trim(), digits = q.replace(/\D/g, '');
    const arch = c.q.get('archived');
    return db.prepare('SELECT * FROM suppliers WHERE deleted_at IS NULL ORDER BY name').all().filter(x => arch === 'all' || (arch === '1' ? !!x.archived_at : !x.archived_at)).filter(x => !q || x.name.includes(q) || (digits.length >= 2 && String(x.phone || '').replace(/\D/g, '').includes(digits))).map(supplierSummary);
  });
  function newSupplier(c, n) {
    const name = clean(n?.name, 80); if (!name) throw err(400, 'יש להזין שם ספק');
    const phone = String(n.phone || '').replace(/[^\d+\-\s]/g, '').trim();
    const dup = db.prepare('SELECT * FROM suppliers WHERE name=? AND deleted_at IS NULL').get(name);
    if (dup) return dup;
    const id = Number(db.prepare('INSERT INTO suppliers(name,phone,note,created_at,updated_at) VALUES(?,?,?,?,?)').run(name, phone, clean(n.note), Date.now(), Date.now()).lastInsertRowid);
    c.audit({ action: 'הוספת ספק', entity: 'supplier', id, after: { name, phone } });
    return supplier(id);
  }
  r.post('/api/suppliers', act({}, (c) => {
    const s = newSupplier(c, c.body);
    c.event({ short: `${who(c)} הוסיף ספק`, detail: `נוסף ספק: ${s.name}${s.phone ? ' · ' + s.phone : ''}`, link: `#/supplier/${s.id}` });
    return supplierSummary(s);
  }));
  r.post('/api/suppliers/:id', act({}, (c) => {
    const s = supplier(c.params.id); if (!s) throw err(404, 'הספק לא נמצא');
    const name = clean(c.body.name ?? s.name, 80) || s.name, phone = String(c.body.phone ?? s.phone ?? '').replace(/[^\d+\-\s]/g, '').trim(), note = clean(c.body.note ?? s.note);
    db.prepare('UPDATE suppliers SET name=?, phone=?, note=?, updated_at=? WHERE id=?').run(name, phone, note, Date.now(), s.id);
    const changes = [];
    if (name !== s.name) changes.push({ label: 'שם הספק', from: s.name, to: name });
    if (phone !== (s.phone || '')) changes.push({ label: 'טלפון הספק', from: s.phone || '—', to: phone || '—' });
    c.audit({ action: 'עריכת ספק', entity: 'supplier', id: s.id, before: s, after: { name, phone, note } });
    c.event({ short: `${who(c)} ערך פרטי ספק`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') || 'עודכנה הערה בכרטיס הספק', changes, link: `#/supplier/${s.id}` });
    return { ok: true };
  }));
  r.get('/api/suppliers/:id', (c) => {
    const s = supplier(c.params.id); if (!s) throw err(404, 'הספק לא נמצא');
    const purchases = db.prepare('SELECT p.*, pr.name product FROM purchases p JOIN products pr ON pr.id=p.product_id WHERE p.supplier_id=? ORDER BY p.date DESC, p.id DESC').all(s.id)
      .map(p => ({ id: p.id, date: p.date, product: p.product, qty: p.qty, unitCost: p.unit_cost, total: p.total, voided: !!p.voided_at, docNo: p.doc_no, attachment: p.attachment, ...purchaseDue(p.id) }));
    const payments = db.prepare('SELECT * FROM supplier_payments WHERE supplier_id=? ORDER BY date DESC, id DESC').all(s.id).map(x => ({ ...x, sourceName: payName(x.source),
      allocations: db.prepare('SELECT purchase_id purchaseId, amount FROM supplier_allocs WHERE payment_id=?').all(x.id) }));
    const returns = db.prepare('SELECT * FROM supplier_returns WHERE supplier_id=? ORDER BY date DESC, id DESC').all(s.id).map(x => ({ ...x, fromName: stock.locName(x.from_loc) }));
    const sum = supplierSummary(s);
    const open = purchases.filter(p => !p.voided).reduce((a, p) => a + Math.max(p.open, 0), 0);
    return { ...sum, purchasesList: purchases, payments, returns, openDue: open, credit: Math.max(0, open - sum.balance), prices: priceStats({ supplierId: s.id }) };
  });

  // ---------- השוואת מחירים בין ספקים ----------
  // לכל מוצר ולכל ספק: כמות שנקנתה, מחיר ממוצע ליחידה (משוקלל לפי כמות), עלות נחיתה ממוצעת (כולל נלוות), טווח, ומחיר אחרון
  function priceStats({ supplierId = null, productId = null } = {}) {
    const cond = ['p.voided_at IS NULL', 'p.supplier_id IS NOT NULL'], args = [];
    if (supplierId) { cond.push('p.supplier_id=?'); args.push(Number(supplierId)); }
    if (productId) { cond.push('p.product_id=?'); args.push(Number(productId)); }
    const rows = db.prepare(`SELECT p.product_id, pr.name product, p.supplier_id, s.name supplier, COUNT(*) n, SUM(p.qty) qty, SUM(p.qty*p.unit_cost) base, SUM(p.total) total,
      MIN(p.unit_cost) minUnit, MAX(p.unit_cost) maxUnit, MAX(p.date) lastDate
      FROM purchases p JOIN products pr ON pr.id=p.product_id JOIN suppliers s ON s.id=p.supplier_id WHERE ${cond.join(' AND ')} GROUP BY p.product_id, p.supplier_id ORDER BY p.product_id, s.name`).all(...args);
    const last = db.prepare('SELECT unit_cost FROM purchases WHERE product_id=? AND supplier_id=? AND voided_at IS NULL ORDER BY date DESC, id DESC LIMIT 1');
    const out = rows.map(r => ({ productId: r.product_id, product: r.product, supplierId: r.supplier_id, supplier: r.supplier, purchases: r.n, qty: r.qty,
      avgUnit: Math.round(r.base / r.qty), avgLanded: Math.round(r.total / r.qty), minUnit: r.minUnit, maxUnit: r.maxUnit, lastUnit: last.get(r.product_id, r.supplier_id).unit_cost, lastDate: r.lastDate }));
    // הספק הזול ביותר לכל מוצר (לפי עלות נחיתה ממוצעת)
    const best = {};
    for (const x of db.prepare(`SELECT product_id, supplier_id, SUM(total)*1.0/SUM(qty) avg FROM purchases WHERE voided_at IS NULL AND supplier_id IS NOT NULL GROUP BY product_id, supplier_id`).all())
      if (!best[x.product_id] || x.avg < best[x.product_id].avg) best[x.product_id] = { avg: x.avg, supplierId: x.supplier_id };
    const cnt = {};
    for (const x of db.prepare('SELECT product_id, COUNT(DISTINCT supplier_id) n FROM purchases WHERE voided_at IS NULL AND supplier_id IS NOT NULL GROUP BY product_id').all()) cnt[x.product_id] = x.n;
    return out.map(x => ({ ...x, cheapest: cnt[x.productId] > 1 && best[x.productId]?.supplierId === x.supplierId, bestAvg: best[x.productId] ? Math.round(best[x.productId].avg) : null, suppliersForProduct: cnt[x.productId] || 0 }));
  }

  // ---------- מקורות כסף לתשלום ספק / מימון רכישה ----------
  // cash = קופה; held:<שותף> = כספי עסק אצל השותף; partner:<שותף> = השותף שילם מכיסו כהשקעה; pocket:<שותף> = שילם מכיסו ומגיע לו החזר
  function payAcc(src) {
    if (!src || src === 'cash') return 'cash';
    const m = /^(held|partner|pocket):(\d+)$/.exec(String(src)); if (!m) throw err(400, 'מקור תשלום לא תקין');
    app.partner(m[2]);
    return m[1] === 'held' ? `held:${m[2]}` : m[1] === 'partner' ? `cap:${m[2]}` : `pay:${m[2]}`;
  }
  function payName(src) {
    if (!src || src === 'cash') return 'קופת העסק';
    const [k, id] = String(src).split(':');
    return k === 'held' ? `כספי העסק אצל ${pname(id)}` : k === 'partner' ? `${pname(id)} מכיסו (השקעה)` : k === 'pocket' ? `${pname(id)} מכיסו (מגיע לו החזר)` : src;
  }
  const assertFunds = (acc, amount) => { if (acc === 'cash' || acc.startsWith('held:')) { const b = bal(acc); if (b < amount) throw err(409, `אין מספיק כסף ב${app.srcName(acc)}: יש ${ils(b)}, נדרש ${ils(amount)}`); } };

  // ---------- רכישת מלאי ----------
  const fundingName = (f) => f.source === 'partner' ? `${pname(f.partnerId)} שילם מכיסו (השקעה)` : f.source === 'pocket' ? `${pname(f.partnerId)} שילם מכיסו (מגיע לו החזר)`
    : f.source === 'held' ? `מכספי העסק אצל ${pname(f.partnerId)}` : f.source === 'supplier' ? 'יתרה לתשלום לספק' : 'מהקופה';
  const purchaseRow = (p) => ({ ...p, supplier: p.supplier_id ? sname(p.supplier_id) : null, buyer: pname(p.buyer_id), location: stock.locName(p.location_id),
    funding: JSON.parse(p.funding).map(f => ({ ...f, partnerName: f.partnerId ? pname(f.partnerId) : '', label: fundingName(f) })), supplierPay: purchaseDue(p.id),
    cycleName: p.cycle_id ? db.prepare('SELECT name FROM cycles WHERE id=?').get(p.cycle_id)?.name || '' : '' });
  r.get('/api/purchases', (c) => {
    const pid = c.q.get('productId');
    return db.prepare(`SELECT p.*, pr.name product FROM purchases p JOIN products pr ON pr.id=p.product_id ${pid ? 'WHERE p.product_id=?' : ''} ORDER BY p.date DESC, p.id DESC`).all(...(pid ? [Number(pid)] : []))
      .map(p => { const x = purchaseRow(p); const left = stock.lots({ purchaseId: p.id }).reduce((a, l) => a + l.qty, 0); return { ...x, left }; });
  });
  r.post('/api/purchases', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date);
    const sup = b.supplierId ? supplier(b.supplierId) : b.newSupplier ? newSupplier(c, b.newSupplier) : null;
    if (!sup) throw err(400, 'יש לבחור ממי נרכש המלאי');
    const qty = intPos(b.qty, 'כמות היחידות'), unit = toAg(b.unitCost), extra = toAg(b.extraCost);
    if (unit < 0 || extra < 0) throw err(400, 'עלות לא תקינה');
    const total = qty * unit + extra;
    if (total <= 0) throw err(400, 'עלות הרכישה צריכה להיות גדולה מאפס');
    const buyer = app.partner(b.buyerId ?? c.user.partner_id);
    const locId = b.locationId ? stock.needLoc(b.locationId, 'לאן נכנסה הסחורה').id : stock.locOfPartner(b.receivedBy ?? buyer.id);
    let funding = Array.isArray(b.funding) && b.funding.length ? b.funding : [{ source: 'cash', amount: total / 100 }];
    funding = funding.map(f => {
      const amount = amountPos(f.amount, 'סכום המימון');
      if (['partner', 'held', 'pocket'].includes(f.source)) { app.partner(f.partnerId); return { source: f.source, partnerId: Number(f.partnerId), amount }; }
      if (f.source === 'supplier') return { source: 'supplier', amount };
      return { source: 'cash', amount };
    });
    const fsum = funding.reduce((s, f) => s + f.amount, 0);
    if (fsum !== total) throw err(400, `סכום המימון (${ils(fsum)}) צריך להיות שווה לעלות הרכישה (${ils(total)})`);
    const lines = [[`inv:${p.id}`, total]];
    const accOf = (f) => f.source === 'partner' ? `cap:${f.partnerId}` : f.source === 'pocket' ? `pay:${f.partnerId}` : f.source === 'held' ? `held:${f.partnerId}` : f.source === 'supplier' ? `ap:${sup.id}` : 'cash';
    const need = {};
    for (const f of funding) { const a = accOf(f); lines.push([a, -f.amount]); need[a] = (need[a] || 0) + f.amount; }
    for (const [a, amt] of Object.entries(need)) assertFunds(a, amt);
    const due = funding.filter(f => f.source === 'supplier').reduce((s, f) => s + f.amount, 0);
    const planned = b.plannedPrice !== undefined && b.plannedPrice !== '' && b.plannedPrice !== null ? toAg(b.plannedPrice) : null;
    const dueDate = due ? (b.supplierDueDate ? needDate(b.supplierDueDate, 'מועד התשלום לספק') : addDays(date, 30)) : null;
    if (dueDate && dueDate < date) throw err(400, 'מועד התשלום לספק לא יכול להיות לפני תאריך הרכישה');
    const id = Number(db.prepare(`INSERT INTO purchases(product_id,date,qty,unit_cost,extra_cost,total,planned_price,funding,note,attachment,created_by,created_at,supplier_id,buyer_id,location_id,doc_no,supplier_due,supplier_due_date)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.id, date, qty, unit, extra, total, planned, JSON.stringify(funding), clean(b.note), attachment(b.attachment), by(c), Date.now(), sup.id, buyer.id, locId, clean(b.docNo, 60), due, dueDate).lastInsertRowid);
    // מימון מכספי העסק שכבר התקבלו אינו השקעה חיצונית חדשה: רק מימון ״מכיס שותף (השקעה)״ נרשם כהון
    const txn = ledger.post({ kind: 'purchase', date, memo: `רכישה ${id}: ${qty} יחידות ${p.name} מ${sup.name}`, refType: 'purchase', refId: id, lines, inv: [[p.id, qty, total]], by: by(c) });
    db.prepare('UPDATE purchases SET txn_id=? WHERE id=?').run(txn, id);
    const cyc = app.cycleForPurchase ? app.cycleForPurchase(c, b, date) : null;
    if (cyc) db.prepare('UPDATE purchases SET cycle_id=? WHERE id=?').run(cyc.id, id);
    stock.record({ kind: 'receive', productId: p.id, date, qty, to: locId, picks: [{ purchaseId: id, qty }], purchaseId: id, refType: 'purchase', refId: id, txnId: txn, by: by(c) });
    if (planned !== null) db.prepare('UPDATE products SET planned_price=? WHERE id=?').run(planned, p.id);
    c.audit({ action: 'רכישת מלאי', entity: 'purchase', id, after: { supplier: sup.name, product: p.name, date, qty, unit, extra, total, buyer: buyer.name, location: stock.locName(locId), funding, docNo: clean(b.docNo, 60) } });
    c.event({ short: `${who(c)} רשם רכישת מלאי`, detail: `רכישה ${id} מ${sup.name}: ${qty} יחידות ${p.name} ב־${ils(unit)} ליחידה${extra ? ` + עלויות נלוות ${ils(extra)}` : ''} = ${ils(total)}. הסחורה אצל ${stock.locName(locId)}. מימון: ${funding.map(f => `${fundingName(f)} ${ils(f.amount)}`).join('; ')}${dueDate ? `. לתשלום לספק עד ${dmy(dueDate)}` : ''}`, link: `#/purchase/${id}` });
    return { id, supplierId: sup.id, stock: app.productView(db.prepare('SELECT * FROM products WHERE id=?').get(p.id)) };
  }));

  // תיקון פרטים ברכישה (ספק שחסר, אסמכתה, הערה, מי ביצע) — בלי קליטת מלאי או חיוב נוסף
  r.post('/api/purchases/:id/details', act({}, (c) => {
    const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(Number(c.params.id)); if (!p) throw err(404, 'הרכישה לא נמצאה');
    const b = c.body, changes = [];
    let supId = p.supplier_id;
    if (b.supplierId || b.newSupplier) {
      const s = b.supplierId ? supplier(b.supplierId) : newSupplier(c, b.newSupplier); if (!s) throw err(400, 'הספק לא נמצא');
      if (p.supplier_id && p.supplier_id !== s.id) {
        if (p.supplier_due || db.prepare('SELECT 1 FROM supplier_returns WHERE purchase_id=?').get(p.id)) throw err(409, 'לרכישה יש יתרה או החזרה מול הספק. להחלפת ספק יש לבטל את הרכישה ולרשום אותה מחדש.');
      }
      if (s.id !== p.supplier_id) { changes.push({ label: 'ספק', from: p.supplier_id ? sname(p.supplier_id) : 'ספק טרם שויך', to: s.name }); supId = s.id; }
    }
    const docNo = b.docNo !== undefined ? clean(b.docNo, 60) : p.doc_no, note = b.note !== undefined ? clean(b.note) : p.note;
    const att = b.attachment !== undefined ? attachment(b.attachment) : p.attachment;
    const buyer = b.buyerId ? app.partner(b.buyerId).id : p.buyer_id;
    const dueDate = p.supplier_due && b.supplierDueDate ? needDate(b.supplierDueDate, 'מועד התשלום לספק') : p.supplier_due_date;
    if ((dueDate || '') !== (p.supplier_due_date || '')) changes.push({ label: 'מועד התשלום לספק', from: dmy(p.supplier_due_date) || '—', to: dmy(dueDate) });
    if ((docNo || '') !== (p.doc_no || '')) changes.push({ label: 'מספר אסמכתה', from: p.doc_no || '—', to: docNo || '—' });
    if ((note || '') !== (p.note || '')) changes.push({ label: 'הערה', from: p.note || '—', to: note || '—' });
    if (att !== p.attachment) changes.push({ label: 'צילום מסמך', from: p.attachment ? 'צורף' : '—', to: att ? 'צורף' : '—' });
    if (buyer !== p.buyer_id) changes.push({ label: 'מי ביצע את הרכישה', from: pname(p.buyer_id) || '—', to: pname(buyer) });
    if (!changes.length) return { ok: true, unchanged: true };
    db.prepare('UPDATE purchases SET supplier_id=?, doc_no=?, note=?, attachment=?, buyer_id=?, supplier_due_date=?, version=version+1 WHERE id=?').run(supId, docNo, note, att, buyer, dueDate, p.id);
    c.audit({ action: 'תיקון פרטי רכישה', entity: 'purchase', id: p.id, before: { supplier: p.supplier_id ? sname(p.supplier_id) : null, docNo: p.doc_no, note: p.note, buyer: pname(p.buyer_id) }, after: { changes } });
    c.event({ short: `${who(c)} תיקן פרטי רכישה`, detail: `רכישה ${p.id}: ` + changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n'), changes, link: `#/purchase/${p.id}` });
    return { ok: true };
  }));

  // ביטול רכישה: רק כשכל היחידות שלה עדיין בעסק ואין תשלום או החזרה מול הספק
  r.post('/api/purchases/:id/void', act({}, (c) => {
    const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(Number(c.params.id)); if (!p) throw err(404, 'הרכישה לא נמצאה');
    if (p.voided_at) throw err(409, 'הרכישה כבר בוטלה');
    const why = reason(c.body);
    const dep = dependents(p.id);
    if (dep.length) throw err(409, `אי אפשר לבטל: ${dep.length} תנועות תלויות ברכישה הזו (${dep.slice(0, 3).map(d => d.text).join(' · ')}). יש לבטל אותן קודם, או לרשום החזרה לספק / תיקון ספירה.`, { dependents: dep });
    if (db.prepare('SELECT 1 FROM supplier_allocs a JOIN supplier_payments sp ON sp.id=a.payment_id WHERE a.purchase_id=? AND sp.voided_at IS NULL').get(p.id)) throw err(409, 'שולם לספק על חשבון הרכישה הזו. יש לבטל קודם את התשלום לספק.');
    if (ledger.stock(p.product_id).qty < p.qty) throw err(409, 'אי אפשר לבטל: חלק מהיחידות כבר יצאו מהמלאי.');
    const txn = ledger.reverse(p.txn_id, { by: by(c), reason: why });
    for (const l of stock.lots({ purchaseId: p.id })) if (l.qty > 0)
      stock.record({ kind: 'purchase_void', productId: p.product_id, date: p.date, qty: l.qty, from: l.locId, picks: [{ purchaseId: p.id, qty: l.qty }], purchaseId: p.id, refType: 'purchase', refId: p.id, txnId: txn, reason: why, by: by(c) });
    db.prepare('UPDATE purchases SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), why, p.id);
    c.audit({ action: 'ביטול רכישת מלאי', entity: 'purchase', id: p.id, before: p, after: { voided: true, reason: why } });
    c.event({ short: `${who(c)} ביטל רכישת מלאי`, detail: `בוטלה רכישה ${p.id}${p.supplier_id ? ' מ' + sname(p.supplier_id) : ''}: ${p.qty} יחידות (${ils(p.total)}) מתאריך ${dmy(p.date)}. סיבה: ${why}`, link: `#/purchase/${p.id}` });
    return { ok: true };
  }));

  // ---------- תיאור תנועות בשפה ברורה ----------
  const custOfSale = (sid) => db.prepare('SELECT c.id, c.name FROM sales s JOIN customers c ON c.id=s.customer_id WHERE s.id=?').get(sid);
  const locSeg = (id) => { const l = stock.loc(id); return l?.partner_id ? L(stock.locName(id), `#/partners`) : T(stock.locName(id) || 'מיקום לא ידוע'); };
  function describe(op, qty, purchaseId, { inLot = false } = {}) {
    const n = `${qty} יחידות`, src = purchaseId ? [T(' מתוך '), pLink(purchaseId)] : [];
    const rev = op.reverses ? [T('ביטול: ')] : [];
    const supOf = (pid) => { const s = db.prepare('SELECT supplier_id FROM purchases WHERE id=?').get(pid)?.supplier_id; return s ? L(sname(s), `#/supplier/${s}`) : T('ספק טרם שויך'); };
    const base = op.reverses ? db.prepare('SELECT * FROM stock_ops WHERE id=?').get(op.reverses) : op;
    const from = base.from_loc, to = base.to_loc;
    let segs;
    switch (op.kind) {
      case 'receive': segs = [T(`${n} התקבלו מהספק `), supOf(purchaseId), T(' אל '), locSeg(to), ...(inLot ? [] : src)]; break;
      case 'transfer': segs = [T(`${n} הועברו מ`), locSeg(from), T(' ל'), locSeg(to), ...(inLot ? [] : src)]; break;
      case 'sale': { const cu = custOfSale(op.sale_id); segs = [T(`${n} נמכרו ללקוח `), cu ? L(cu.name, `#/customer/${cu.id}`) : T('?'), ...src, T(' · נמסרו מ'), locSeg(from)]; break; }
      case 'sale_return': { const cu = custOfSale(op.sale_id); segs = [T(`${n} הוחזרו מהלקוח `), cu ? L(cu.name, `#/customer/${cu.id}`) : T('?'), T(' אל '), locSeg(to), ...src]; break; }
      case 'supplier_return': segs = [T(`${n} הוחזרו לספק `), supOf(purchaseId), T(' מ'), locSeg(from), ...(inLot ? [] : src)]; break;
      case 'damaged': case 'missing': segs = [T(`${n} נרשמו כ${op.kind === 'damaged' ? 'פגומות' : 'חסרות'} אצל `), locSeg(from), ...(inLot ? [] : src)]; break;
      case 'count': segs = to ? [T(`ספירת מלאי אצל `), locSeg(to), T(`: נמצאו ${qty} יחידות יותר מהצפוי`), ...(inLot ? [] : src)] : [T('ספירת מלאי אצל '), locSeg(from), T(`: חסרות ${qty} יחידות מהצפוי`), ...(inLot ? [] : src)]; break;
      case 'count_ok': segs = [T('ספירת מלאי אצל '), locSeg(to || from), T(': הכמות תואמת')]; break;
      case 'purchase_void': segs = [T(`${n} יצאו מהמלאי בביטול הרכישה מ`), locSeg(from)]; break;
      default: segs = [T(`${OP_LABEL[op.kind] || op.kind}: ${n}`)];
    }
    return [...rev, ...segs];
  }
  const segText = (segs) => segs.map(s => s.t).join('');
  function dependents(purchaseId) {
    return db.prepare(`SELECT o.*, m.qty mqty FROM stock_moves m JOIN stock_ops o ON o.id=m.op_id WHERE m.purchase_id=? AND o.kind NOT IN ('receive') AND o.reverses IS NULL AND o.voided_at IS NULL ORDER BY o.date, o.id`).all(purchaseId)
      .map(o => ({ opId: o.id, date: o.date, kind: OP_LABEL[o.kind], text: segText(describe(o, o.mqty, purchaseId, { inLot: true })) }));
  }

  // ---------- כרטיס רכישה ----------
  r.get('/api/purchases/:id', (c) => {
    const p0 = db.prepare('SELECT p.*, pr.name product FROM purchases p JOIN products pr ON pr.id=p.product_id WHERE p.id=?').get(Number(c.params.id));
    if (!p0) throw err(404, 'הרכישה לא נמצאה');
    const p = purchaseRow(p0);
    const moves = db.prepare(`SELECT o.*, m.qty mqty FROM stock_moves m JOIN stock_ops o ON o.id=m.op_id WHERE m.purchase_id=? ORDER BY o.date, o.id`).all(p.id).map(m => ({ ...m, opQty: m.qty, qty: m.mqty }));
    const sum = { received: 0, sold: 0, returnedFromCustomers: 0, returnedToSupplier: 0, damaged: 0, missing: 0, countAdj: 0, voided: 0, transferred: 0 };
    for (const m of moves) {
      const sg = m.reverses ? -1 : 1, q = sg * m.qty;
      const k = { receive: 'received', sale: 'sold', sale_return: 'returnedFromCustomers', supplier_return: 'returnedToSupplier', damaged: 'damaged', missing: 'missing', purchase_void: 'voided', transfer: 'transferred' }[m.kind];
      if (k) sum[k] += q;
      if (m.kind === 'count') { const base = m.reverses ? moves.find(x => x.id === m.reverses) : m; sum.countAdj += sg * (base?.to_loc ? m.qty : -m.qty); }
    }
    const byLoc = stock.lots({ purchaseId: p.id }).map(l => ({ locId: l.locId, name: stock.locName(l.locId), qty: l.qty }));
    const left = byLoc.reduce((a, x) => a + x.qty, 0);
    const avg = ledger.stock(p.product_id).avg;
    const timeline = moves.map(m => ({ opId: m.id, kind: OP_LABEL[m.kind], date: m.date, at: m.created_at, by: m.created_by ? db.prepare('SELECT name FROM users WHERE id=?').get(m.created_by)?.name : '', qty: m.qty,
      segs: describe(m, m.qty, p.id, { inLot: true }), reversal: !!m.reverses, voided: !!m.voided_at, reason: m.reason, note: m.note,
      voidable: ['transfer', 'damaged', 'missing', 'count'].includes(m.kind) && !m.reverses && !m.voided_at }));
    const history = db.prepare("SELECT * FROM audit WHERE entity='purchase' AND entity_id=? ORDER BY id").all(p.id).map(a => ({ at: a.at, by: a.user_name, action: a.action, before: a.before ? JSON.parse(a.before) : null, after: a.after ? JSON.parse(a.after) : null }));
    return { ...p, number: p.id, summary: { ...sum, left }, byLoc, avgCost: avg, leftValue: Math.round(left * avg), timeline, dependents: dependents(p.id), history,
      supplierLink: p.supplier_id ? `#/supplier/${p.supplier_id}` : null };
  });

  // ---------- זמינות במיקום (לטפסים) ----------
  r.get('/api/stock', () => {
    const locs = stock.locations();
    return db.prepare('SELECT * FROM products ORDER BY id').all().map(pr => {
      const s = ledger.stock(pr.id); const L2 = stock.lots({ productId: pr.id });
      const byLoc = locs.map(l => { const q = L2.filter(x => x.locId === l.id).reduce((a, x) => a + x.qty, 0); return { locId: l.id, name: l.name, partnerId: l.partnerId, qty: q, value: Math.round(q * s.avg) }; }).filter(x => x.qty || x.partnerId);
      return { productId: pr.id, name: pr.name, qty: s.qty, value: s.value, avg: s.avg, byLoc };
    });
  });
  r.get('/api/stock/available', (c) => {
    const productId = Number(c.q.get('productId')), locId = Number(c.q.get('locId'));
    return stock.lots({ productId, locId }).filter(x => x.qty > 0).map(x => {
      const pu = x.purchaseId ? db.prepare('SELECT date, supplier_id, unit_cost FROM purchases WHERE id=?').get(x.purchaseId) : null;
      return { purchaseId: x.purchaseId, qty: x.qty, date: pu?.date || null, supplier: pu?.supplier_id ? sname(pu.supplier_id) : (x.purchaseId ? 'ספק טרם שויך' : 'ללא רכישת מקור'), unitCost: pu?.unit_cost ?? null };
    });
  });

  // ---------- העברת מלאי בין שותפים / מחסנים ----------
  r.post('/api/stock/transfer', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date);
    const from = stock.needLoc(b.fromLoc, 'מאיפה יוצאת הסחורה'), to = stock.needLoc(b.toLoc, 'לאן היא עוברת');
    if (from.id === to.id) throw err(400, 'המקור והיעד זהים');
    const qty = intPos(b.qty, 'הכמות');
    const picks = stock.pick(p.id, from.id, qty, b.lots);
    const id = stock.record({ kind: 'transfer', productId: p.id, date, qty, from: from.id, to: to.id, picks, note: clean(b.note), by: by(c) });
    const txt = `${qty} יחידות ${p.name} הועברו מ${stock.locName(from.id)} ל${stock.locName(to.id)} (${picks.map(x => x.purchaseId ? `רכישה ${x.purchaseId}: ${x.qty}` : `ללא מקור: ${x.qty}`).join(', ')})`;
    c.audit({ action: 'העברת מלאי', entity: 'stock_op', id, after: { product: p.name, qty, from: stock.locName(from.id), to: stock.locName(to.id), picks, date } });
    c.event({ short: `${who(c)} רשם העברת מלאי`, detail: txt, link: '#/stock' });
    return { id, picks };
  }));

  // ---------- פחת / חסר ----------
  r.post('/api/stock/loss', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date);
    const from = stock.needLoc(b.locId), qty = intPos(b.qty, 'הכמות'), why = reason(b);
    const kind = b.type === 'missing' ? 'missing' : 'damaged';
    const picks = stock.pick(p.id, from.id, qty, b.lots);
    const { cost } = ledger.costOut(p.id, qty);
    const txn = ledger.post({ kind: 'stock_loss', date, memo: `${qty} יחידות ${kind === 'damaged' ? 'פגומות' : 'חסרות'} אצל ${stock.locName(from.id)}`, refType: 'stock_op', refId: null, by: by(c), reason: why,
      lines: [['exp:פחת מלאי', cost], [`inv:${p.id}`, -cost]], inv: [[p.id, -qty, -cost]] });
    const id = stock.record({ kind, productId: p.id, date, qty, from: from.id, picks, txnId: txn, reason: why, by: by(c) });
    c.audit({ action: kind === 'damaged' ? 'רישום פגום' : 'רישום חסר', entity: 'stock_op', id, after: { product: p.name, qty, location: stock.locName(from.id), cost, picks, reason: why } });
    c.event({ short: `${who(c)} רשם ${kind === 'damaged' ? 'סחורה פגומה' : 'חוסר במלאי'}`, detail: `${qty} יחידות ${p.name} אצל ${stock.locName(from.id)} (עלות ${ils(cost)}). סיבה: ${why}`, link: '#/stock' });
    return { id, cost };
  }));

  // ---------- ספירת מלאי ----------
  r.get('/api/stock/expected', (c) => ({ expected: stock.qtyAt(Number(c.q.get('productId')), Number(c.q.get('locId'))) }));
  r.post('/api/stock/count', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date), at = stock.needLoc(b.locId);
    const counted = Number(b.counted); if (!Number.isInteger(counted) || counted < 0) throw err(400, 'יש להזין את הכמות שנספרה');
    const expected = stock.qtyAt(p.id, at.id), diff = counted - expected;
    if (b.expected !== undefined && Number(b.expected) !== expected) throw err(409, `הכמות הצפויה השתנתה בינתיים (${expected}). רענן וספור שוב.`);
    if (!diff) {
      const id = stock.record({ kind: 'count_ok', productId: p.id, date, qty: 0, to: at.id, note: clean(b.note), by: by(c) });
      c.audit({ action: 'ספירת מלאי תקינה', entity: 'stock_op', id, after: { product: p.name, location: stock.locName(at.id), counted } });
      c.event({ short: `${who(c)} ספר מלאי`, detail: `ספירה אצל ${stock.locName(at.id)}: ${counted} יחידות ${p.name}, תואם לצפוי`, link: '#/stock' });
      return { id, expected, counted, diff };
    }
    const why = reason(b);
    let picks, value, lines, inv, from = null, to = null;
    if (diff < 0) {
      picks = stock.pick(p.id, at.id, -diff); value = ledger.costOut(p.id, -diff).cost; from = at.id;
      lines = [['exp:פחת מלאי', value], [`inv:${p.id}`, -value]]; inv = [[p.id, diff, -value]];
    } else {
      const here = stock.lots({ productId: p.id, locId: at.id }).filter(x => x.purchaseId).slice(-1)[0];
      const lastP = here?.purchaseId || db.prepare('SELECT id FROM purchases WHERE product_id=? AND voided_at IS NULL ORDER BY date DESC, id DESC').get(p.id)?.id || null;
      const s = ledger.stock(p.id), u = s.qty > 0 ? s.avg : (lastP ? db.prepare('SELECT unit_cost FROM purchases WHERE id=?').get(lastP).unit_cost : 0);
      picks = [{ purchaseId: lastP, qty: diff }]; value = Math.round(u * diff); to = at.id;
      lines = [[`inv:${p.id}`, value], ['exp:פחת מלאי', -value]]; inv = [[p.id, diff, value]];
    }
    const txn = ledger.post({ kind: 'stock_count', date, memo: `ספירת מלאי אצל ${stock.locName(at.id)}: צפוי ${expected}, נספר ${counted}`, refType: 'stock_op', by: by(c), reason: why, lines, inv });
    const id = stock.record({ kind: 'count', productId: p.id, date, qty: Math.abs(diff), from, to, picks, txnId: txn, reason: why, note: `צפוי ${expected}, נספר ${counted}`, by: by(c) });
    c.audit({ action: 'תיקון ספירת מלאי', entity: 'stock_op', id, after: { product: p.name, location: stock.locName(at.id), expected, counted, diff, value, reason: why } });
    c.event({ short: `${who(c)} רשם הפרש בספירת מלאי`, detail: `ספירה אצל ${stock.locName(at.id)}: צפוי ${expected}, נספר ${counted} (${diff > 0 ? '+' : ''}${diff}). שווי ההפרש ${ils(value)}. סיבה: ${why}`, link: '#/stock' });
    return { id, expected, counted, diff, value };
  }));

  // ביטול פעולת מלאי (העברה, פחת, ספירה) — פעולה נגדית מקושרת עם סיבה
  r.post('/api/stock/ops/:id/void', act({}, (c) => {
    const op = db.prepare('SELECT * FROM stock_ops WHERE id=?').get(Number(c.params.id)); if (!op) throw err(404, 'הפעולה לא נמצאה');
    if (!['transfer', 'damaged', 'missing', 'count'].includes(op.kind)) throw err(400, 'פעולה זו מבוטלת מהמסך שלה (מכירה, החזרה או רכישה)');
    const why = reason(c.body);
    let txn = null;
    if (op.txn_id) { ledger.assertOpen(op.date); txn = ledger.reverse(op.txn_id, { by: by(c), reason: why }); }
    const id = stock.reverseOp(op.id, { by: by(c), reason: why, txnId: txn });
    c.audit({ action: `ביטול ${OP_LABEL[op.kind]}`, entity: 'stock_op', id: op.id, before: op, after: { reversal: id, reason: why } });
    c.event({ short: `${who(c)} ביטל ${OP_LABEL[op.kind]}`, detail: `בוטלה פעולת מלאי מ־${dmy(op.date)}: ${segText(describe(op, op.qty, null))}. סיבה: ${why}`, link: '#/activity?view=stock' });
    return { id };
  }));

  // ---------- החזרה לספק ----------
  r.post('/api/stock/supplier-return', act({}, (c) => {
    const b = c.body, pu = db.prepare('SELECT * FROM purchases WHERE id=?').get(Number(b.purchaseId)); if (!pu || pu.voided_at) throw err(404, 'הרכישה לא נמצאה');
    if (!pu.supplier_id) throw err(409, 'יש לשייך ספק לרכישה לפני החזרה לספק');
    const date = dateOr(b.date), at = stock.needLoc(b.locId, 'מאיפה יוצאת הסחורה'), qty = intPos(b.qty, 'הכמות'), why = reason(b);
    const picks = stock.pick(pu.product_id, at.id, qty, [{ purchaseId: pu.id, qty }]);
    const credit = b.credit !== undefined && b.credit !== '' ? toAg(b.credit) : qty * pu.unit_cost;
    if (credit < 0) throw err(400, 'סכום הזיכוי לא תקין');
    const { cost } = ledger.costOut(pu.product_id, qty);
    const open = purchaseDue(pu.id).open, applied = Math.max(0, Math.min(open, credit));
    const lines = [[`ap:${pu.supplier_id}`, credit], [`inv:${pu.product_id}`, -cost], ['exp:התאמת עלות בהחזרה לספק', cost - credit]];
    const id = Number(db.prepare('INSERT INTO supplier_returns(supplier_id,purchase_id,product_id,date,qty,credit,value_out,applied,from_loc,reason,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(pu.supplier_id, pu.id, pu.product_id, date, qty, credit, cost, applied, at.id, why, attachment(b.attachment), by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'supplier_return', date, memo: `החזרת ${qty} יחידות לספק ${sname(pu.supplier_id)} (רכישה ${pu.id})`, refType: 'supplier_return', refId: id, by: by(c), reason: why, lines, inv: [[pu.product_id, -qty, -cost]] });
    const op = stock.record({ kind: 'supplier_return', productId: pu.product_id, date, qty, from: at.id, picks, purchaseId: pu.id, refType: 'supplier_return', refId: id, txnId: txn, reason: why, by: by(c) });
    db.prepare('UPDATE supplier_returns SET txn_id=?, op_id=? WHERE id=?').run(txn, op, id);
    c.audit({ action: 'החזרה לספק', entity: 'purchase', id: pu.id, after: { supplier: sname(pu.supplier_id), qty, credit, applied, from: stock.locName(at.id), reason: why } });
    c.event({ short: `${who(c)} רשם החזרה לספק`, detail: `${qty} יחידות מרכישה ${pu.id} הוחזרו לספק ${sname(pu.supplier_id)} מ${stock.locName(at.id)}. זיכוי ${ils(credit)}${applied < credit ? ` (מתוכו ${ils(credit - applied)} זיכוי אצל הספק)` : ''}. סיבה: ${why}`, link: `#/purchase/${pu.id}` });
    return { id, credit, applied };
  }));

  // ביטול החזרה לספק שנרשמה בטעות: היחידות חוזרות למלאי במקום שממנו יצאו, הזיכוי מתבטל והיתרה לספק חוזרת — בטרנזקציה אחת
  r.post('/api/stock/supplier-returns/:id/void', act({}, (c) => {
    const x = db.prepare('SELECT * FROM supplier_returns WHERE id=?').get(Number(c.params.id)); if (!x) throw err(404, 'ההחזרה לא נמצאה');
    if (x.voided_at) throw err(409, 'ההחזרה כבר בוטלה');
    const why = reason(c.body);
    ledger.assertOpen(x.date);
    const txn = x.txn_id ? ledger.reverse(x.txn_id, { by: by(c), reason: why }) : null;
    if (x.op_id) stock.reverseOp(x.op_id, { by: by(c), reason: why, txnId: txn });
    db.prepare('UPDATE supplier_returns SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), why, x.id);
    c.audit({ action: 'ביטול החזרה לספק', entity: 'purchase', id: x.purchase_id, before: x, after: { voided: true, reason: why } });
    c.event({ short: `${who(c)} ביטל החזרה לספק`, detail: `בוטלה החזרה של ${x.qty} יחידות לספק ${sname(x.supplier_id)} (רכישה ${x.purchase_id}). היחידות חזרו ל${stock.locName(x.from_loc)} והזיכוי ${ils(x.credit)} בוטל. סיבה: ${why}`, link: `#/purchase/${x.purchase_id}` });
    return { ok: true };
  }));

  // ---------- תשלום לספק (גם חלקי), משויך לרכישות פתוחות ----------
  r.post('/api/suppliers/:id/payments', act({}, (c) => {
    const s = supplier(c.params.id); if (!s) throw err(404, 'הספק לא נמצא');
    const b = c.body, amount = amountPos(b.amount), date = dateOr(b.date), acc = payAcc(b.source);
    const open = db.prepare('SELECT id, date FROM purchases WHERE supplier_id=? AND voided_at IS NULL ORDER BY date, id').all(s.id).map(p => ({ id: p.id, open: purchaseDue(p.id).open })).filter(p => p.open > 0);
    const totalOpen = open.reduce((a, p) => a + p.open, 0);
    let alloc;
    if (Array.isArray(b.allocations) && b.allocations.some(a => toAg(a.amount) > 0)) {
      alloc = b.allocations.filter(a => toAg(a.amount) > 0).map(a => {
        const p = open.find(x => x.id === Number(a.purchaseId)); if (!p) throw err(400, `לרכישה ${a.purchaseId} אין יתרה פתוחה לספק`);
        const amt = toAg(a.amount); if (amt > p.open) throw err(400, `לרכישה ${p.id} נשארו לתשלום רק ${ils(p.open)}`);
        return { purchaseId: p.id, amount: amt };
      });
      if (alloc.reduce((a, x) => a + x.amount, 0) !== amount) throw err(400, 'סכום השיוך לרכישות צריך להיות שווה לסכום התשלום');
    } else {
      if (amount > totalOpen) throw err(400, `הסכום גדול מהיתרה הפתוחה לספק (${ils(totalOpen)})`);
      let left = amount; alloc = [];
      for (const p of open) { if (!left) break; const a = Math.min(left, p.open); alloc.push({ purchaseId: p.id, amount: a }); left -= a; }
    }
    assertFunds(acc, amount);
    const src = b.source || 'cash';
    const id = Number(db.prepare('INSERT INTO supplier_payments(supplier_id,date,amount,source,method,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(s.id, date, amount, src, clean(b.method, 40), clean(b.note), attachment(b.attachment), by(c), Date.now()).lastInsertRowid);
    for (const a of alloc) db.prepare('INSERT INTO supplier_allocs(payment_id,purchase_id,amount) VALUES(?,?,?)').run(id, a.purchaseId, a.amount);
    const txn = ledger.post({ kind: 'supplier_payment', date, memo: `תשלום לספק ${s.name}`, refType: 'supplier_payment', refId: id, by: by(c), lines: [[`ap:${s.id}`, amount], [acc, -amount]] });
    db.prepare('UPDATE supplier_payments SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: 'תשלום לספק', entity: 'supplier', id: s.id, after: { amount, date, source: payName(src), allocations: alloc } });
    c.event({ short: `${who(c)} רשם תשלום לספק`, detail: `שולם לספק ${s.name} ${ils(amount)} מ${payName(src)}. שויך ל: ${alloc.map(a => `רכישה ${a.purchaseId} ${ils(a.amount)}`).join(', ')}`, link: `#/supplier/${s.id}` });
    return { id, allocations: alloc };
  }));
  app.payName = payName;

  // ---------- יומן תנועות עם מסננים ----------
  function journal(q) {
    const view = q.get('view') || 'all';
    const from = q.get('from') || '0000-01-01', to = q.get('to') || '9999-12-31';
    const f = { partner: Number(q.get('partner')) || null, supplier: Number(q.get('supplier')) || null, customer: Number(q.get('customer')) || null, product: Number(q.get('product')) || null, kind: q.get('kind') || '' };
    const rows = [];
    const user = (id) => (id ? db.prepare('SELECT name FROM users WHERE id=?').get(id)?.name || '' : '');
    if (view !== 'money') {
      const ops = db.prepare('SELECT * FROM stock_ops WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC LIMIT 20000').all(from, to);
      for (const o of ops) {
        const base = o.reverses ? db.prepare('SELECT * FROM stock_ops WHERE id=?').get(o.reverses) : o;
        const moves = db.prepare('SELECT purchase_id, qty FROM stock_moves WHERE op_id=?').all(o.id);
        const lotsP = [...new Set(moves.map(m => m.purchase_id).filter(Boolean))];
        const locs = [base.from_loc, base.to_loc].filter(Boolean).map(id => stock.loc(id)?.partner_id).filter(Boolean);
        const sups = lotsP.map(pid => db.prepare('SELECT supplier_id FROM purchases WHERE id=?').get(pid)?.supplier_id).filter(Boolean);
        const cust = o.sale_id ? db.prepare('SELECT customer_id FROM sales WHERE id=?').get(o.sale_id)?.customer_id : null;
        const tags = { partners: locs, suppliers: sups, customers: cust ? [cust] : [], products: [o.product_id], kind: 'stock:' + o.kind };
        if (!match(tags, f)) continue;
        const segs = moves.length > 1 ? [...describe(o, o.qty, null), T(' — '), ...moves.flatMap((m, i) => [...(i ? [T(', ')] : []), m.purchase_id ? pLink(m.purchase_id) : T('ללא מקור'), T(`: ${m.qty}`)])]
          : describe(o, o.qty, moves[0]?.purchase_id || o.purchase_id || null);
        const signed = o.kind === 'count_ok' ? 0 : (base.to_loc && !base.from_loc ? 1 : !base.to_loc && base.from_loc ? -1 : 0) * (o.reverses ? -1 : 1) * o.qty;
        rows.push({ type: 'stock', id: o.id, date: o.date, at: o.created_at, kind: OP_LABEL[o.kind], segs, units: signed, moved: o.qty, by: user(o.created_by), reason: o.reason, reversal: !!o.reverses, voided: !!o.voided_at,
          voidable: ['transfer', 'damaged', 'missing', 'count'].includes(o.kind) && !o.reverses && !o.voided_at });
      }
    }
    if (view !== 'stock') {
      const txns = db.prepare('SELECT * FROM txns WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC LIMIT 20000').all(from, to);
      for (const t of txns) {
        const ents = db.prepare('SELECT account, amount FROM entries WHERE txn_id=?').all(t.id);
        const tags = txnTags(t, ents);
        if (!match(tags, f)) continue;
        const d = app.txnRow(t);
        rows.push({ type: 'money', id: t.id, date: t.date, at: t.created_at, kind: d.kind, segs: [T(d.memo)], amount: ents.filter(e => e.amount > 0).reduce((a, e) => a + e.amount, 0), by: user(t.created_by), reason: t.reason,
          reversal: !!t.reverses, voided: !!db.prepare('SELECT 1 FROM txns WHERE reverses=?').get(t.id), link: d.link });
      }
    }
    rows.sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const kinds = [...Object.entries(OP_LABEL).filter(([k]) => k !== 'legacy').map(([k, v]) => ({ id: 'stock:' + k, label: 'מלאי · ' + v })), ...Object.entries(KIND_LABEL).map(([k, v]) => ({ id: 'money:' + k, label: 'כסף · ' + v }))];
    const lim = q.get('all') ? 20000 : 500;
    return { rows: rows.slice(0, lim), more: rows.length > lim, filters: { suppliers: db.prepare('SELECT id, name FROM suppliers ORDER BY name').all(), customers: db.prepare('SELECT id, name FROM customers ORDER BY name').all(), products: db.prepare('SELECT id, name FROM products ORDER BY id').all(), kinds } };
  }

  r.get('/api/journal', (c) => journal(c.q));
  // ייצוא היומן לפי המסנן הנוכחי — CSV שנפתח באקסל בעברית (UTF-8 עם BOM)
  r.get('/api/journal.csv', (c) => {
    // ייצוא מרוכז: לשותף רק עם אישור גישה מהמנהל הראשי לטווח התאריכים
    if (!app.hasAccess(c.user, 'export', { from: c.q.get('from') || '0000-00-00', to: c.q.get('to') || '9999-12-31' })) throw err(403, 'ייצוא נתונים מרוכז דורש אישור של המנהל הראשי. אפשר לשלוח בקשת גישה עם טווח התאריכים.', { needAccess: true, resource: 'export' });
    app.auditPlain(c, 'ייצוא יומן תנועות לאקסל', { entity: 'export', after: Object.fromEntries(c.q) });
    const q = new URLSearchParams(c.q); q.set('all', '1');
    const d = journal(q);
    const cell = (v) => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const head = ['תאריך', 'תחום', 'סוג פעולה', 'תיאור', 'יחידות', 'סכום (₪)', 'נרשם על ידי', 'מועד הרישום', 'סיבה', 'מצב'];
    const lines = [head, ...d.rows.map(r => [dmy(r.date), r.type === 'stock' ? 'מלאי' : 'כסף', r.kind, r.segs.map(x => x.t).join(''), r.type === 'stock' ? r.moved : '',
      r.type === 'money' ? (r.amount / 100).toFixed(2) : '', r.by || '', r.at ? dtIL(r.at) : '', r.reason || '', r.reversal ? 'תנועת ביטול' : r.voided ? 'בוטלה' : ''])];
    const buf = Buffer.from('\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n'), 'utf8');
    const name = `journal-${todayIL()}.csv`;
    return { __raw: (res, headers) => { headers('text/csv; charset=utf-8'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.writeHead(200); res.end(buf); } };
  });
  function match(tags, f) {
    if (f.partner && !tags.partners.includes(f.partner)) return false;
    if (f.supplier && !tags.suppliers.includes(f.supplier)) return false;
    if (f.customer && !tags.customers.includes(f.customer)) return false;
    if (f.product && !tags.products.includes(f.product)) return false;
    if (f.kind && tags.kind !== f.kind) return false;
    return true;
  }
  function txnTags(t, ents) {
    const partners = new Set(), suppliers = new Set(), customers = new Set(), products = new Set();
    for (const e of ents) {
      const [a, id] = e.account.split(':');
      if (['held', 'cap', 'pay', 'dist'].includes(a)) partners.add(Number(id));
      if (a === 'ap') suppliers.add(Number(id));
      if (a === 'inv') products.add(Number(id));
    }
    const one = (sql) => db.prepare(sql).get(t.ref_id);
    if (t.ref_type === 'sale') { const s = one('SELECT customer_id, product_id, seller_id FROM sales WHERE id=?'); if (s) { customers.add(s.customer_id); products.add(s.product_id); partners.add(s.seller_id); } }
    if (t.ref_type === 'receipt') { const s = one('SELECT customer_id, received_by FROM receipts WHERE id=?'); if (s) { customers.add(s.customer_id); partners.add(s.received_by); } }
    if (t.ref_type === 'sale_return') { const s = one('SELECT s.customer_id, s.product_id FROM sale_returns x JOIN sales s ON s.id=x.sale_id WHERE x.id=?'); if (s) { customers.add(s.customer_id); products.add(s.product_id); } }
    if (t.ref_type === 'expense') { const s = one('SELECT paid_by, customer_id FROM expenses WHERE id=?'); if (s) { if (s.paid_by) partners.add(s.paid_by); if (s.customer_id) customers.add(s.customer_id); } }
    if (t.ref_type === 'purchase') { const s = one('SELECT supplier_id, buyer_id FROM purchases WHERE id=?'); if (s) { if (s.supplier_id) suppliers.add(s.supplier_id); if (s.buyer_id) partners.add(s.buyer_id); } }
    if (t.ref_type === 'supplier_payment') { const s = one('SELECT supplier_id FROM supplier_payments WHERE id=?'); if (s) suppliers.add(s.supplier_id); }
    if (t.ref_type === 'supplier_return') { const s = one('SELECT supplier_id FROM supplier_returns WHERE id=?'); if (s) suppliers.add(s.supplier_id); }
    if (['transfer', 'payout'].includes(t.ref_type)) { const s = one(`SELECT partner_id FROM ${t.ref_type === 'transfer' ? 'transfers' : 'payouts'} WHERE id=?`); if (s) partners.add(s.partner_id); }
    return { partners: [...partners], suppliers: [...suppliers], customers: [...customers], products: [...products], kind: 'money:' + t.kind };
  }
}

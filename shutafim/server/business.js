// פעולות עסקיות: מוצרים ומלאי, רכישות, השקעות, לקוחות, מכירות ולוחות תשלומים, תקבולים, העברות, הוצאות והחזרים לשותפים.
// כל פעולה: טרנזקציה אחת, תנועה מאוזנת ביומן, רישום ביומן הביקורת ואירוע אחד להתראה (אם השותף ביצע).
import { err, toAg, ils, todayIL, needDate, addDays, addMonths, daysBetween, clean, intPos, dmy } from './util.js';

const METHODS = ['מזומן', 'העברה בנקאית', 'ביט / פייבוקס', 'צ׳ק', 'כרטיס אשראי', 'אחר'];

export function registerBusiness(app) {
  const { db, r, act, ledger, need, canWrite } = app;
  const today = () => todayIL();
  const partner = (id) => { const p = db.prepare('SELECT * FROM partners WHERE id=?').get(Number(id)); if (!p) throw err(400, 'יש לבחור שותף'); return p; };
  const pname = (id) => db.prepare('SELECT name FROM partners WHERE id=?').get(Number(id))?.name || '';
  const product = (id) => { const p = db.prepare('SELECT * FROM products WHERE id=?').get(Number(id)) || db.prepare('SELECT * FROM products ORDER BY id LIMIT 1').get(); if (!p) throw err(400, 'אין מוצר'); return p; };
  const bal = (acc) => db.prepare('SELECT COALESCE(SUM(amount),0) s FROM entries WHERE account=?').get(acc).s;
  const amountPos = (v, label = 'הסכום') => { const a = toAg(v); if (a <= 0) throw err(400, `${label} צריך להיות גדול מאפס`); return a; };
  const dateOr = (d) => needDate(d || today());
  const reason = (b) => { const x = clean(b.reason, 300); if (!x) throw err(400, 'יש לכתוב סיבה לתיקון או לביטול'); return x; };
  // מקור כסף יוצא: קופת העסק או כספי העסק שאצל שותף
  const srcAcc = (src, label = 'מקור הכסף') => {
    if (src === 'cash' || !src) return 'cash';
    const m = /^held:(\d+)$/.exec(src); if (m) { partner(m[1]); return src; }
    throw err(400, `${label} לא תקין`);
  };
  const srcName = (acc) => acc === 'cash' ? 'קופת העסק' : `כספי העסק אצל ${pname(acc.split(':')[1])}`;
  const assertFunds = (acc, amount) => { const b = bal(acc); if (b < amount) throw err(409, `אין מספיק כסף ב${srcName(acc)}: יש ${ils(b)}, נדרש ${ils(amount)}`); };
  const attachment = (v) => (v ? Number(v) || null : null);
  const by = (c) => c.user.id;
  const who = (c) => c.user.name;

  // ---------- מוצרים ומלאי ----------
  const productView = (p) => {
    const s = ledger.stock(p.id);
    const bought = db.prepare("SELECT COALESCE(SUM(m.qty),0) n FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE m.product_id=? AND t.kind='purchase'").get(p.id).n;
    return { id: p.id, name: p.name, plannedPrice: p.planned_price, qty: s.qty, value: s.value, avgCost: s.avg, bought, sold: bought - s.qty,
      forecast: Math.round(s.qty * (p.planned_price - s.avg)) };
  };
  r.get('/api/products', () => db.prepare('SELECT * FROM products ORDER BY id').all().map(productView));
  r.post('/api/products', act({}, (c) => {
    const name = clean(c.body.name, 60); if (!name) throw err(400, 'יש להזין שם מוצר');
    const id = Number(db.prepare('INSERT INTO products(name,planned_price,created_at) VALUES(?,?,?)').run(name, toAg(c.body.plannedPrice), Date.now()).lastInsertRowid);
    c.audit({ action: 'הוספת מוצר', entity: 'product', id, after: { name, plannedPrice: toAg(c.body.plannedPrice) } });
    c.event({ short: `${who(c)} הוסיף מוצר`, detail: `נוסף מוצר ״${name}״ במחיר מתוכנן ${ils(toAg(c.body.plannedPrice))}`, link: '#/stock' });
    return { id };
  }));
  r.post('/api/products/:id', act({}, (c) => {
    const p = product(c.params.id);
    const name = clean(c.body.name ?? p.name, 60) || p.name, price = c.body.plannedPrice !== undefined ? toAg(c.body.plannedPrice) : p.planned_price;
    db.prepare('UPDATE products SET name=?, planned_price=? WHERE id=?').run(name, price, p.id);
    const changes = [];
    if (price !== p.planned_price) changes.push({ label: 'מחיר מכירה מתוכנן', from: ils(p.planned_price), to: ils(price) });
    if (name !== p.name) changes.push({ label: 'שם המוצר', from: p.name, to: name });
    c.audit({ action: 'עדכון מוצר', entity: 'product', id: p.id, before: { name: p.name, plannedPrice: p.planned_price }, after: { name, plannedPrice: price } });
    if (changes.length) c.event({ short: `${who(c)} עדכן מחיר מתוכנן`, detail: changes.map(x => `${x.label} עודכן מ־${x.from} ל־${x.to}`).join('\n'), changes, link: '#/stock' });
    return productView(db.prepare('SELECT * FROM products WHERE id=?').get(p.id));
  }));

  // ---------- רכישת מלאי ----------
  r.get('/api/purchases', () => db.prepare('SELECT p.*, pr.name product FROM purchases p JOIN products pr ON pr.id=p.product_id ORDER BY p.date DESC, p.id DESC').all()
    .map(p => ({ ...p, funding: JSON.parse(p.funding).map(f => ({ ...f, partnerName: f.partnerId ? pname(f.partnerId) : '' })) })));
  r.post('/api/purchases', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date);
    const qty = intPos(b.qty, 'כמות היחידות'), unit = toAg(b.unitCost), extra = toAg(b.extraCost);
    if (unit < 0 || extra < 0) throw err(400, 'עלות לא תקינה');
    const total = qty * unit + extra;
    if (total <= 0) throw err(400, 'עלות הרכישה צריכה להיות גדולה מאפס');
    // מימון: מהקופה, מכספי עסק שאצל שותף, או ששותף שילם ישירות לספק מכיסו (נרשם כהשקעה שלו — בלי הפקדה לקופה)
    let funding = Array.isArray(b.funding) && b.funding.length ? b.funding : [{ source: 'cash', amount: total / 100 }];
    funding = funding.map(f => {
      const amount = amountPos(f.amount, 'סכום המימון');
      if (f.source === 'partner') { partner(f.partnerId); return { source: 'partner', partnerId: Number(f.partnerId), amount }; }
      if (f.source === 'held') { partner(f.partnerId); return { source: 'held', partnerId: Number(f.partnerId), amount }; }
      return { source: 'cash', amount };
    });
    const fsum = funding.reduce((s, f) => s + f.amount, 0);
    if (fsum !== total) throw err(400, `סכום המימון (${ils(fsum)}) צריך להיות שווה לעלות הרכישה (${ils(total)})`);
    const lines = [[`inv:${p.id}`, total]];
    for (const f of funding) {
      const acc = f.source === 'partner' ? `cap:${f.partnerId}` : f.source === 'held' ? `held:${f.partnerId}` : 'cash';
      if (acc !== `cap:${f.partnerId}`) assertFunds(acc, funding.filter(x => x.source === f.source && x.partnerId === f.partnerId).reduce((s, x) => s + x.amount, 0));
      lines.push([acc, -f.amount]);
    }
    const planned = b.plannedPrice !== undefined && b.plannedPrice !== '' ? toAg(b.plannedPrice) : null;
    const id = Number(db.prepare('INSERT INTO purchases(product_id,date,qty,unit_cost,extra_cost,total,planned_price,funding,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(p.id, date, qty, unit, extra, total, planned, JSON.stringify(funding), clean(b.note), attachment(b.attachment), by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'purchase', date, memo: `רכישת ${qty} יחידות ${p.name}`, refType: 'purchase', refId: id, lines, inv: [[p.id, qty, total]], by: by(c) });
    db.prepare('UPDATE purchases SET txn_id=? WHERE id=?').run(txn, id);
    if (planned !== null) db.prepare('UPDATE products SET planned_price=? WHERE id=?').run(planned, p.id);
    const fdesc = funding.map(f => f.source === 'partner' ? `${pname(f.partnerId)} שילם לספק מכיסו ${ils(f.amount)} (נרשם כהשקעה)` : f.source === 'held' ? `${ils(f.amount)} מכספי העסק אצל ${pname(f.partnerId)}` : `${ils(f.amount)} מהקופה`).join('; ');
    c.audit({ action: 'רכישת מלאי', entity: 'purchase', id, after: { product: p.name, date, qty, unit, extra, total, funding } });
    c.event({ short: `${who(c)} רשם רכישת מלאי`, detail: `רכישה של ${qty} יחידות ${p.name} ב־${ils(unit)} ליחידה${extra ? ` + עלויות נלוות ${ils(extra)}` : ''} = ${ils(total)}. מימון: ${fdesc}`, link: '#/stock' });
    return { id, stock: productView(db.prepare('SELECT * FROM products WHERE id=?').get(p.id)) };
  }));
  r.post('/api/purchases/:id/void', act({}, (c) => {
    const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(Number(c.params.id)); if (!p) throw err(404, 'הרכישה לא נמצאה');
    if (p.voided_at) throw err(409, 'הרכישה כבר בוטלה');
    const why = reason(c.body);
    if (ledger.stock(p.product_id).qty < p.qty) throw err(409, 'אי אפשר לבטל: חלק מהיחידות כבר נמכרו. רשום תיקון מלאי או החזרה לספק.');
    ledger.reverse(p.txn_id, { by: by(c), reason: why });
    db.prepare('UPDATE purchases SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), why, p.id);
    c.audit({ action: 'ביטול רכישת מלאי', entity: 'purchase', id: p.id, before: p, after: { voided: true, reason: why } });
    c.event({ short: `${who(c)} ביטל רכישת מלאי`, detail: `בוטלה רכישה של ${p.qty} יחידות (${ils(p.total)}) מתאריך ${dmy(p.date)}. סיבה: ${why}`, link: '#/stock' });
    return { ok: true };
  }));

  // ---------- השקעות ----------
  r.get('/api/investments', () => db.prepare('SELECT * FROM investments ORDER BY date DESC, id DESC').all().map(i => ({ ...i, partnerName: pname(i.partner_id) })));
  function postInvestment(c, b, existingId = null) {
    const pr = partner(b.partnerId), amount = amountPos(b.amount), date = dateOr(b.date);
    const dest = b.dest === 'held' ? `held:${pr.id}` : 'cash';
    return { pr, amount, date, dest, txnOf: (id) => ledger.post({ kind: 'invest', date, memo: `השקעה של ${pr.name}`, refType: 'investment', refId: id, lines: [[dest, amount], [`cap:${pr.id}`, -amount]], by: by(c) }) };
  }
  r.post('/api/investments', act({}, (c) => {
    const x = postInvestment(c, c.body);
    const id = Number(db.prepare('INSERT INTO investments(partner_id,date,amount,dest,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(x.pr.id, x.date, x.amount, x.dest === 'cash' ? 'cash' : 'held', clean(c.body.note), attachment(c.body.attachment), by(c), Date.now()).lastInsertRowid);
    db.prepare('UPDATE investments SET txn_id=? WHERE id=?').run(x.txnOf(id), id);
    c.audit({ action: 'הוספת השקעה', entity: 'investment', id, after: { partner: x.pr.name, amount: x.amount, date: x.date, dest: x.dest } });
    c.event({ short: `${who(c)} רשם השקעה`, detail: `השקעה של ${x.pr.name}: ${ils(x.amount)} בתאריך ${dmy(x.date)} (${x.dest === 'cash' ? 'לקופת העסק' : 'הכסף נשאר אצל השותף'})`, link: '#/partners' });
    return { id };
  }));
  r.post('/api/investments/:id/edit', act({}, (c) => {
    const old = db.prepare('SELECT * FROM investments WHERE id=?').get(Number(c.params.id)); if (!old || old.voided_at) throw err(404, 'ההשקעה לא נמצאה');
    const why = reason(c.body);
    const x = postInvestment(c, { partnerId: c.body.partnerId ?? old.partner_id, amount: c.body.amount ?? old.amount / 100, date: c.body.date ?? old.date, dest: c.body.dest ?? old.dest });
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    const txn = x.txnOf(old.id);
    db.prepare('UPDATE investments SET partner_id=?, date=?, amount=?, dest=?, note=?, txn_id=? WHERE id=?').run(x.pr.id, x.date, x.amount, x.dest === 'cash' ? 'cash' : 'held', clean(c.body.note ?? old.note), txn, old.id);
    const changes = [];
    if (x.amount !== old.amount) changes.push({ label: 'סכום ההשקעה', from: ils(old.amount), to: ils(x.amount) });
    if (x.date !== old.date) changes.push({ label: 'תאריך ההשקעה', from: dmy(old.date), to: dmy(x.date) });
    if (x.pr.id !== old.partner_id) changes.push({ label: 'השותף המשקיע', from: pname(old.partner_id), to: x.pr.name });
    c.audit({ action: 'תיקון השקעה', entity: 'investment', id: old.id, before: old, after: { amount: x.amount, date: x.date, partner: x.pr.id, reason: why } });
    c.event({ short: `${who(c)} תיקן השקעה`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') + `\nסיבה: ${why}`, changes, link: '#/partners' });
    return { ok: true };
  }));

  // ---------- ביטול כללי של רשומה כספית ----------
  const VOIDABLE = {
    investments: { label: 'השקעה', ev: 'ביטל השקעה', check: (x) => { if (bal(x.dest === 'cash' ? 'cash' : `held:${x.partner_id}`) < x.amount) throw err(409, 'אין מספיק כסף בקופה כדי לבטל את ההשקעה'); }, desc: (x) => `${pname(x.partner_id)} ${ils(x.amount)} מתאריך ${dmy(x.date)}` },
    receipts: { label: 'תקבול', ev: 'ביטל תקבול', check: (x) => { const a = x.dest === 'held' ? `held:${x.received_by}` : 'cash'; if (bal(a) < x.amount) throw err(409, `אי אפשר לבטל: אין מספיק כסף ב${srcName(a)}. אם הכסף הועבר לקופה, בטל קודם את ההעברה.`); }, desc: (x) => `${ils(x.amount)} מתאריך ${dmy(x.date)}` },
    transfers: { label: 'העברה לקופה', ev: 'ביטל העברה פנימית', check: (x) => { if (bal('cash') < x.amount) throw err(409, 'אין מספיק כסף בקופה כדי לבטל את ההעברה'); }, desc: (x) => `${ils(x.amount)} מ${pname(x.partner_id)}` },
    expenses: { label: 'הוצאה', ev: 'ביטל הוצאה', desc: (x) => `${x.category || ''} ${ils(x.amount)} מתאריך ${dmy(x.date)}` },
    payouts: { label: 'תשלום לשותף', ev: 'ביטל תשלום לשותף', desc: (x) => `${KIND_OUT[x.kind]} ל${pname(x.partner_id)} ${ils(x.amount)}` },
  };
  r.post('/api/void/:table/:id', act({}, (c) => {
    const V = VOIDABLE[c.params.table]; if (!V) throw err(404, 'לא נמצא');
    const x = db.prepare(`SELECT * FROM ${c.params.table} WHERE id=?`).get(Number(c.params.id));
    if (!x) throw err(404, 'הרשומה לא נמצאה');
    if (x.voided_at) throw err(409, 'הרשומה כבר בוטלה');
    const why = reason(c.body);
    if (V.check) V.check(x);
    ledger.reverse(x.txn_id, { by: by(c), reason: why });
    db.prepare(`UPDATE ${c.params.table} SET voided_at=?, void_reason=? WHERE id=?`).run(Date.now(), why, x.id);
    c.audit({ action: `ביטול ${V.label}`, entity: c.params.table, id: x.id, before: x, after: { voided: true, reason: why } });
    c.event({ short: `${who(c)} ${V.ev}`, detail: `בוטל/ה ${V.label}: ${V.desc(x)}. סיבה: ${why}`, link: c.params.table === 'receipts' ? `#/customer/${x.customer_id}` : '#/home' });
    return { ok: true };
  }));

  // ---------- לקוחות ----------
  const instRows = (saleId) => db.prepare(`SELECT i.*, COALESCE((SELECT SUM(a.amount) FROM allocations a JOIN receipts r ON r.id=a.receipt_id WHERE a.installment_id=i.id AND r.voided_at IS NULL),0) paid
    FROM installments i WHERE i.sale_id=? ORDER BY i.seq`).all(saleId).map(i => {
      const open = i.amount - i.paid;
      return { ...i, open, status: open <= 0 ? 'paid' : i.due_date < today() ? 'overdue' : 'planned' };
    });
  app.instRows = instRows;
  const saleView = (s) => {
    const inst = instRows(s.id);
    const rets = db.prepare('SELECT * FROM sale_returns WHERE sale_id=? ORDER BY id').all(s.id);
    const credit = rets.reduce((a, x) => a + x.credit, 0), refund = rets.reduce((a, x) => a + x.refund, 0), costBack = rets.reduce((a, x) => a + x.cost_back, 0);
    const paid = inst.reduce((a, i) => a + i.paid, 0) - refund, open = inst.reduce((a, i) => a + Math.max(i.open, 0), 0);
    const nextDue = inst.filter(i => i.open > 0).map(i => i.due_date).sort()[0] || null;
    const last = inst.filter(i => !i.is_down).slice(-1)[0];
    return { id: s.id, customerId: s.customer_id, date: s.date, productId: s.product_id, product: db.prepare('SELECT name FROM products WHERE id=?').get(s.product_id)?.name,
      qty: s.qty, returnedQty: s.returned_qty, units: s.qty - s.returned_qty, unitPrice: s.unit_price, discount: s.discount, gross: s.qty * s.unit_price, net: s.net, value: s.net - credit,
      unitCost: s.unit_cost, cost: s.cost - costBack, profit: s.net - credit - (s.cost - costBack), paid, open, nextDue, overdue: inst.filter(i => i.status === 'overdue').reduce((a, i) => a + i.open, 0),
      sellerId: s.seller_id, seller: pname(s.seller_id), payMode: s.pay_mode, creditDays: s.credit_days, dueDate: s.pay_mode === 'credit' && last ? last.due_date : null,
      note: s.note, version: s.version, installments: inst, returns: rets };
  };
  app.saleView = saleView;
  const customerSummary = (cu) => {
    const sales = db.prepare('SELECT * FROM sales WHERE customer_id=? ORDER BY date, id').all(cu.id).map(saleView);
    const sum = (k) => sales.reduce((a, s) => a + s[k], 0);
    const nd = sales.map(s => s.nextDue).filter(Boolean).sort()[0] || null;
    return { id: cu.id, name: cu.name, phone: cu.phone, note: cu.note, units: sum('units'), value: sum('value'), paid: sum('paid'), open: sum('open'), overdue: sum('overdue'), nextDue: nd, salesCount: sales.length, sales };
  };
  r.get('/api/customers', (c) => {
    const q = String(c.q.get('q') || '').trim();
    const digits = q.replace(/\D/g, '');
    const rows = db.prepare('SELECT * FROM customers ORDER BY name').all().filter(x => !q || x.name.includes(q) || (digits.length >= 2 && String(x.phone || '').replace(/\D/g, '').includes(digits)));
    return rows.map(cu => { const s = customerSummary(cu); delete s.sales; return s; });
  });
  r.get('/api/customers/:id', (c) => {
    const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(c.params.id)); if (!cu) throw err(404, 'הלקוח לא נמצא');
    const s = customerSummary(cu);
    s.receipts = db.prepare('SELECT * FROM receipts WHERE customer_id=? ORDER BY date DESC, id DESC').all(cu.id).map(x => ({ ...x, receivedByName: pname(x.received_by),
      allocations: db.prepare('SELECT a.amount, i.sale_id, i.seq, i.due_date, i.is_down FROM allocations a JOIN installments i ON i.id=a.installment_id WHERE a.receipt_id=?').all(x.id) }));
    return s;
  });
  function upsertCustomer(c, b) {
    if (b.customerId) { const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(b.customerId)); if (!cu) throw err(400, 'הלקוח לא נמצא'); return cu; }
    const n = b.newCustomer || {}; const name = clean(n.name, 80); if (!name) throw err(400, 'יש לבחור לקוח או להזין שם ללקוח חדש');
    const phone = String(n.phone || '').replace(/[^\d+\-\s]/g, '').trim();
    const id = Number(db.prepare('INSERT INTO customers(name,phone,note,created_at,updated_at) VALUES(?,?,?,?,?)').run(name, phone, clean(n.note), Date.now(), Date.now()).lastInsertRowid);
    c.audit({ action: 'הוספת לקוח', entity: 'customer', id, after: { name, phone } });
    return db.prepare('SELECT * FROM customers WHERE id=?').get(id);
  }
  r.post('/api/customers', act({}, (c) => {
    const cu = upsertCustomer(c, { newCustomer: c.body });
    c.event({ short: `${who(c)} הוסיף לקוח`, detail: `נוסף לקוח חדש: ${cu.name}${cu.phone ? ' · ' + cu.phone : ''}`, link: `#/customer/${cu.id}` });
    return { id: cu.id };
  }));
  r.post('/api/customers/:id', act({}, (c) => {
    const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(c.params.id)); if (!cu) throw err(404, 'הלקוח לא נמצא');
    const name = clean(c.body.name ?? cu.name, 80) || cu.name, phone = String(c.body.phone ?? cu.phone ?? '').replace(/[^\d+\-\s]/g, '').trim(), note = clean(c.body.note ?? cu.note);
    db.prepare('UPDATE customers SET name=?, phone=?, note=?, updated_at=? WHERE id=?').run(name, phone, note, Date.now(), cu.id);
    const changes = [];
    if (name !== cu.name) changes.push({ label: 'שם הלקוח', from: cu.name, to: name });
    if (phone !== (cu.phone || '')) changes.push({ label: 'טלפון הלקוח', from: cu.phone || '—', to: phone || '—' });
    c.audit({ action: 'עריכת לקוח', entity: 'customer', id: cu.id, before: cu, after: { name, phone, note } });
    c.event({ short: `${who(c)} ערך פרטי לקוח`, detail: changes.length ? changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') : 'עודכנה הערה בכרטיס הלקוח', changes, link: `#/customer/${cu.id}` });
    return { ok: true };
  }));

  // ---------- תקבול: רישום, הקצאה לחובות ----------
  function openInstallments(customerId) {
    return db.prepare('SELECT s.id FROM sales s WHERE s.customer_id=? ORDER BY s.date, s.id').all(customerId)
      .flatMap(s => instRows(s.id)).filter(i => i.open > 0).sort((a, b) => a.due_date.localeCompare(b.due_date) || a.id - b.id);
  }
  app.openInstallments = openInstallments;
  // רישום תקבול. dest: 'cash' = הופקד לקופת העסק; 'held' = הכסף אצל השותף שקיבל אותו (כספי העסק המוחזקים אצלו)
  function recordReceipt(c, { customerId, date, amount, method, receivedBy, dest, note, allocations, attachment: att }) {
    const rb = partner(receivedBy);
    const acc = dest === 'held' ? `held:${rb.id}` : 'cash';
    const open = openInstallments(customerId);
    let alloc;
    if (Array.isArray(allocations) && allocations.length) {
      alloc = allocations.map(a => {
        const i = open.find(x => x.id === Number(a.installmentId)); if (!i) throw err(400, 'החוב שנבחר לא פתוח');
        const amt = amountPos(a.amount, 'סכום ההקצאה'); if (amt > i.open) throw err(400, `הסכום שהוקצה לתשלום גדול מהיתרה שלו (${ils(i.open)})`);
        return { id: i.id, amount: amt };
      });
      if (alloc.reduce((s, a) => s + a.amount, 0) !== amount) throw err(400, 'סכום ההקצאות צריך להיות שווה לסכום התקבול');
    } else {
      const total = open.reduce((s, i) => s + i.open, 0);
      if (amount > total) throw err(400, `הסכום גדול מיתרת החוב של הלקוח (${ils(total)})`);
      let left = amount; alloc = [];
      for (const i of open) { if (!left) break; const a = Math.min(left, i.open); alloc.push({ id: i.id, amount: a }); left -= a; }
    }
    if (!METHODS.includes(method)) method = 'אחר';
    const id = Number(db.prepare('INSERT INTO receipts(customer_id,date,amount,method,received_by,dest,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(customerId, date, amount, method, rb.id, dest === 'held' ? 'held' : 'cash', clean(note), attachment(att), by(c), Date.now()).lastInsertRowid);
    for (const a of alloc) db.prepare('INSERT INTO allocations(receipt_id,installment_id,amount) VALUES(?,?,?)').run(id, a.id, a.amount);
    const txn = ledger.post({ kind: 'receipt', date, memo: `תקבול מלקוח (${method})`, refType: 'receipt', refId: id, lines: [[acc, amount], ['ar', -amount]], by: by(c) });
    db.prepare('UPDATE receipts SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: 'קבלת תשלום מלקוח', entity: 'receipt', id, after: { customerId, date, amount, method, receivedBy: rb.name, dest: acc, allocations: alloc } });
    return { id, rb, acc, alloc };
  }

  r.post('/api/receipts', act({}, (c) => {
    const b = c.body;
    const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(b.customerId)); if (!cu) throw err(400, 'יש לבחור לקוח');
    const x = recordReceipt(c, { customerId: cu.id, date: dateOr(b.date), amount: amountPos(b.amount), method: b.method, receivedBy: b.receivedBy, dest: b.dest, note: b.note, allocations: b.allocations, attachment: b.attachment });
    c.event({ short: `${who(c)} רשם קבלת תשלום`, detail: `התקבל תשלום של ${ils(toAg(b.amount))} מהלקוח ${cu.name} (${b.method || 'אחר'}). קיבל: ${x.rb.name}${x.acc === 'cash' ? ', הופקד בקופה' : ', הכסף אצלו'}.`, link: `#/customer/${cu.id}` });
    return { id: x.id };
  }));

  // ---------- מכירה ----------
  function buildSchedule(b, date, net) {
    const mode = b.payMode;
    if (mode === 'full') return { rows: [{ due: date, amount: net, down: 1 }], creditDays: 0 };
    if (mode === 'credit') {
      let due = b.dueDate, days;
      if (due) { needDate(due, 'תאריך הפירעון'); days = daysBetween(date, due); }
      else { days = intPos(b.creditDays, 'מספר ימי הקרדיט'); due = addDays(date, days); }
      if (days < 0) throw err(400, 'תאריך הפירעון לפני תאריך המכירה');
      return { rows: [{ due, amount: net }], creditDays: days };
    }
    if (mode === 'installments') {
      const down = toAg(b.down?.amount);
      if (down < 0 || down >= net) throw err(400, 'המקדמה צריכה להיות קטנה ממחיר העסקה');
      let rows;
      if (Array.isArray(b.schedule) && b.schedule.length) rows = b.schedule.map(x => ({ due: needDate(x.due, 'תאריך תשלום'), amount: amountPos(x.amount, 'סכום התשלום') }));
      else {
        const n = intPos(b.count, 'מספר התשלומים'), first = needDate(b.firstDue, 'מועד התשלום הראשון'), freq = b.freq || 'month';
        const rest = net - down, base = Math.floor(rest / n / 100) * 100;
        rows = Array.from({ length: n }, (_, k) => ({ due: freq === 'week' ? addDays(first, 7 * k) : freq === 'biweek' ? addDays(first, 14 * k) : addMonths(first, k), amount: k === n - 1 ? rest - base * (n - 1) : base }));
      }
      const sum = rows.reduce((s, x) => s + x.amount, 0);
      if (sum + down !== net) throw err(400, `סכום התשלומים (${ils(sum)}) והמקדמה (${ils(down)}) צריך להיות שווה למחיר העסקה (${ils(net)})`);
      return { rows: [...(down ? [{ due: date, amount: down, down: 1 }] : []), ...rows], creditDays: null };
    }
    throw err(400, 'יש לבחור צורת תשלום');
  }
  app.buildSchedule = buildSchedule;

  r.post('/api/sales', act({}, (c) => {
    const b = c.body, p = product(b.productId), date = dateOr(b.date);
    const qty = intPos(b.qty, 'הכמות'), unitPrice = toAg(b.unitPrice), discount = toAg(b.discount);
    if (unitPrice <= 0) throw err(400, 'יש להזין מחיר ליחידה');
    if (discount < 0) throw err(400, 'הנחה לא תקינה');
    const net = qty * unitPrice - discount; if (net <= 0) throw err(400, 'מחיר העסקה אחרי הנחה צריך להיות גדול מאפס');
    const seller = partner(b.sellerId ?? c.user.partner_id);
    const sched = buildSchedule(b, date, net);
    const cu = upsertCustomer(c, b);
    const { cost, avg } = ledger.costOut(p.id, qty); // עלות ממוצעת ברגע המכירה — נשמרת במכירה ולא משתנה ברכישות עתידיות
    const id = Number(db.prepare('INSERT INTO sales(customer_id,product_id,date,qty,unit_price,discount,net,unit_cost,cost,seller_id,pay_mode,credit_days,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(cu.id, p.id, date, qty, unitPrice, discount, net, avg, cost, seller.id, b.payMode, sched.creditDays, clean(b.note), by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'sale', date, memo: `מכירת ${qty} יחידות`, refType: 'sale', refId: id, by: by(c),
      lines: [['ar', net], ['rev', -net], ['cogs', cost], [`inv:${p.id}`, -cost]], inv: [[p.id, -qty, -cost]] });
    db.prepare('UPDATE sales SET txn_id=? WHERE id=?').run(txn, id);
    const instIds = sched.rows.map((x, k) => ({ ...x, id: Number(db.prepare('INSERT INTO installments(sale_id,seq,due_date,amount,is_down) VALUES(?,?,?,?,?)').run(id, k, x.due, x.amount, x.down ? 1 : 0).lastInsertRowid) }));
    // תשלום מלא עכשיו / מקדמה — נרשם תקבול בפועל
    const downRow = instIds.find(x => x.down);
    let rec = null;
    if (downRow) {
      const pay = b.payMode === 'full' ? (b.payment || {}) : (b.down || {});
      rec = recordReceipt(c, { customerId: cu.id, date, amount: downRow.amount, method: pay.method, receivedBy: pay.receivedBy ?? seller.id, dest: pay.dest, note: b.payMode === 'full' ? 'תשלום מלא בעת המכירה' : 'מקדמה', allocations: [{ installmentId: downRow.id, amount: downRow.amount / 100 }] });
    }
    const s = saleView(db.prepare('SELECT * FROM sales WHERE id=?').get(id));
    c.audit({ action: 'מכירה חדשה', entity: 'sale', id, after: { customer: cu.name, product: p.name, date, qty, unitPrice, discount, net, cost, seller: seller.name, payMode: b.payMode, schedule: sched.rows } });
    const modeTxt = b.payMode === 'full' ? 'שולם במלואו' : b.payMode === 'credit' ? `קרדיט ${sched.creditDays} ימים, לפירעון ב־${dmy(sched.rows[0].due)}` : `${rec ? `מקדמה ${ils(rec.alloc[0].amount)} + ` : ''}${sched.rows.filter(x => !x.down).length} תשלומים`;
    c.event({ short: `${who(c)} רשם מכירה חדשה`, detail: `מכירה ל${cu.name}: ${qty} יחידות × ${ils(unitPrice)}${discount ? ` פחות הנחה ${ils(discount)}` : ''} = ${ils(net)}. ${modeTxt}.`, link: `#/customer/${cu.id}` });
    return { id, customerId: cu.id, sale: s };
  }));

  r.get('/api/sales/:id', (c) => { const s = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(c.params.id)); if (!s) throw err(404, 'המכירה לא נמצאה'); return saleView(s); });

  // עריכת מכירה: מחיר, הנחה, תאריך, שותף מוכר. התנועה המקורית מבוטלת ונרשמת מחדש עם אותה עלות יחידה (הרווח לא מושפע מרכישות מאוחרות).
  r.post('/api/sales/:id/edit', act({}, (c) => {
    const s = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(c.params.id)); if (!s) throw err(404, 'המכירה לא נמצאה');
    if (s.returned_qty) throw err(409, 'במכירה שנרשמה בה החזרה אפשר לתקן רק את לוח התשלומים');
    if (c.body.version && Number(c.body.version) !== s.version) throw err(409, 'המכירה עודכנה בינתיים על ידי משתמש אחר. רענן ונסה שוב.');
    const why = reason(c.body), b = c.body;
    const unitPrice = b.unitPrice !== undefined ? toAg(b.unitPrice) : s.unit_price, discount = b.discount !== undefined ? toAg(b.discount) : s.discount;
    const date = b.date ? needDate(b.date) : s.date, seller = b.sellerId ? partner(b.sellerId) : partner(s.seller_id);
    const net = s.qty * unitPrice - discount; if (net <= 0 || unitPrice <= 0) throw err(400, 'מחיר לא תקין');
    const delta = net - s.net;
    // התאמת הלוח: תוספת לתשלום האחרון, הפחתה מהתשלומים הפתוחים מהסוף להתחלה
    const inst = instRows(s.id);
    if (delta > 0) { const last = inst[inst.length - 1]; db.prepare('UPDATE installments SET amount=amount+? WHERE id=?').run(delta, last.id); }
    else if (delta < 0) {
      let left = -delta;
      for (const i of [...inst].reverse()) { if (!left) break; const cut = Math.min(left, Math.max(i.open, 0)); if (cut) { db.prepare('UPDATE installments SET amount=amount-? WHERE id=?').run(cut, i.id); left -= cut; } }
      if (left) throw err(409, `הלקוח כבר שילם יותר מהמחיר החדש. רשום החזר כספי או החזרת סחורה (חסר ${ils(left)})`);
    }
    ledger.reverse(s.txn_id, { by: by(c), reason: why });
    const txn = ledger.post({ kind: 'sale', date, memo: `מכירת ${s.qty} יחידות (מתוקן)`, refType: 'sale', refId: s.id, by: by(c),
      lines: [['ar', net], ['rev', -net], ['cogs', s.cost], [`inv:${s.product_id}`, -s.cost]], inv: [[s.product_id, -s.qty, -s.cost]] });
    db.prepare('UPDATE sales SET unit_price=?, discount=?, net=?, date=?, seller_id=?, note=?, txn_id=?, version=version+1 WHERE id=?').run(unitPrice, discount, net, date, seller.id, clean(b.note ?? s.note), txn, s.id);
    const changes = [];
    if (unitPrice !== s.unit_price) changes.push({ label: 'מחיר ליחידה', from: ils(s.unit_price), to: ils(unitPrice) });
    if (discount !== s.discount) changes.push({ label: 'הנחה', from: ils(s.discount), to: ils(discount) });
    if (net !== s.net) changes.push({ label: 'מחיר העסקה', from: ils(s.net), to: ils(net) });
    if (date !== s.date) changes.push({ label: 'תאריך המכירה', from: dmy(s.date), to: dmy(date) });
    if (seller.id !== s.seller_id) changes.push({ label: 'השותף המוכר', from: pname(s.seller_id), to: seller.name });
    c.audit({ action: 'תיקון מכירה', entity: 'sale', id: s.id, before: s, after: { unitPrice, discount, net, date, seller: seller.id, reason: why } });
    c.event({ short: `${who(c)} תיקן מכירה`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') + `\nסיבה: ${why}`, changes, link: `#/customer/${s.customer_id}` });
    return saleView(db.prepare('SELECT * FROM sales WHERE id=?').get(s.id));
  }));

  // עריכת לוח תשלומים — כל עוד סכום התשלומים והמקדמה שווה למחיר העסקה
  r.post('/api/sales/:id/schedule', act({}, (c) => {
    const s = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(c.params.id)); if (!s) throw err(404, 'המכירה לא נמצאה');
    const cur = instRows(s.id);
    const target = cur.reduce((a, i) => a + i.amount, 0);
    const rows = (c.body.schedule || []).map(x => ({ id: x.id ? Number(x.id) : null, due: needDate(x.due, 'תאריך תשלום'), amount: toAg(x.amount) }));
    for (const x of rows) if (x.amount <= 0) throw err(400, 'כל תשלום צריך להיות גדול מאפס');
    const sum = rows.reduce((a, x) => a + x.amount, 0);
    if (sum !== target) throw err(400, `סכום הלוח (${ils(sum)}) צריך להיות שווה ליתרת העסקה (${ils(target)})`);
    for (const i of cur) {
      const n = rows.find(x => x.id === i.id);
      if (!n && i.paid > 0) throw err(400, 'אי אפשר למחוק תשלום שכבר שולם בחלקו');
      if (n && n.amount < i.paid) throw err(400, `תשלום לא יכול להיות קטן ממה שכבר שולם עליו (${ils(i.paid)})`);
    }
    const before = cur.map(i => ({ due: i.due_date, amount: i.amount }));
    for (const i of cur) if (!rows.find(x => x.id === i.id)) db.prepare('DELETE FROM installments WHERE id=?').run(i.id);
    rows.sort((a, b) => a.due.localeCompare(b.due)).forEach((x, k) => {
      const isDown = x.id ? cur.find(i => i.id === x.id)?.is_down : 0;
      if (x.id && cur.find(i => i.id === x.id)) db.prepare('UPDATE installments SET due_date=?, amount=?, seq=? WHERE id=?').run(x.due, x.amount, k, x.id);
      else db.prepare('INSERT INTO installments(sale_id,seq,due_date,amount,is_down) VALUES(?,?,?,?,?)').run(s.id, k, x.due, x.amount, isDown || 0);
    });
    const after = rows.map(x => ({ due: x.due, amount: x.amount }));
    c.audit({ action: 'עריכת לוח תשלומים', entity: 'sale', id: s.id, before, after });
    const fmt = (L) => L.map(x => `${dmy(x.due)}: ${ils(x.amount)}`).join(', ');
    c.event({ short: `${who(c)} ערך לוח תשלומים`, detail: `לוח התשלומים עודכן מ־[${fmt(before)}] ל־[${fmt(after)}]`, changes: [{ label: 'לוח תשלומים', from: fmt(before), to: fmt(after) }], link: `#/customer/${s.customer_id}` });
    return saleView(s);
  }));

  // החזרת סחורה / ביטול מכירה (החזרה של כל היחידות)
  r.post('/api/sales/:id/return', act({}, (c) => {
    const s = db.prepare('SELECT * FROM sales WHERE id=?').get(Number(c.params.id)); if (!s) throw err(404, 'המכירה לא נמצאה');
    const why = reason(c.body), date = dateOr(c.body.date);
    const remaining = s.qty - s.returned_qty;
    const qty = c.body.all ? remaining : intPos(c.body.qty, 'כמות להחזרה');
    if (qty > remaining) throw err(400, `אפשר להחזיר עד ${remaining} יחידות`);
    const prev = db.prepare('SELECT COALESCE(SUM(credit),0) cr, COALESCE(SUM(cost_back),0) cb FROM sale_returns WHERE sale_id=?').get(s.id);
    const credit = qty === remaining ? s.net - prev.cr : Math.round(s.net * qty / s.qty);
    const costBack = qty === remaining ? s.cost - prev.cb : Math.round(s.cost * qty / s.qty);
    let left = credit;
    for (const i of [...instRows(s.id)].reverse()) { if (!left) break; const cut = Math.min(left, Math.max(i.open, 0)); if (cut) { db.prepare('UPDATE installments SET amount=amount-? WHERE id=?').run(cut, i.id); left -= cut; } }
    const refund = left, reduced = credit - refund;
    const src = refund ? srcAcc(c.body.refundSource) : null;
    if (refund) assertFunds(src, refund);
    const id = Number(db.prepare('INSERT INTO sale_returns(sale_id,date,qty,credit,cost_back,refund,refund_source,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(s.id, date, qty, credit, costBack, refund, src, why, by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'sale_return', date, memo: `החזרת ${qty} יחידות`, refType: 'sale_return', refId: id, by: by(c), reason: why,
      lines: [['rev', credit], ['ar', -reduced], ...(refund ? [[src, -refund]] : []), [`inv:${s.product_id}`, costBack], ['cogs', -costBack]], inv: [[s.product_id, qty, costBack]] });
    db.prepare('UPDATE sale_returns SET txn_id=? WHERE id=?').run(txn, id);
    db.prepare('UPDATE sales SET returned_qty=returned_qty+?, version=version+1 WHERE id=?').run(qty, s.id);
    c.audit({ action: qty === s.qty ? 'ביטול מכירה (החזרה מלאה)' : 'החזרת סחורה', entity: 'sale', id: s.id, before: s, after: { qty, credit, costBack, refund, reason: why } });
    c.event({ short: `${who(c)} רשם החזרה`, detail: `הוחזרו ${qty} יחידות ממכירה מ־${dmy(s.date)}. זיכוי ${ils(credit)}${refund ? `, מתוכו הוחזר ללקוח ${ils(refund)} מ${srcName(src)}` : ''}. סיבה: ${why}`, link: `#/customer/${s.customer_id}` });
    return saleView(db.prepare('SELECT * FROM sales WHERE id=?').get(s.id));
  }));

  // ---------- העברה פנימית: כסף שהשותף קיבל מלקוח עובר לקופה (לא נספר כגבייה נוספת) ----------
  r.post('/api/transfers', act({}, (c) => {
    const pr = partner(c.body.partnerId), amount = amountPos(c.body.amount), date = dateOr(c.body.date);
    assertFunds(`held:${pr.id}`, amount);
    const id = Number(db.prepare('INSERT INTO transfers(partner_id,date,amount,note,created_by,created_at) VALUES(?,?,?,?,?,?)').run(pr.id, date, amount, clean(c.body.note), by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'transfer', date, memo: `העברה מ${pr.name} לקופה`, refType: 'transfer', refId: id, lines: [['cash', amount], [`held:${pr.id}`, -amount]], by: by(c) });
    db.prepare('UPDATE transfers SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: 'העברה פנימית לקופה', entity: 'transfer', id, after: { partner: pr.name, amount, date } });
    c.event({ short: `${who(c)} רשם העברה לקופה`, detail: `${pr.name} העביר ${ils(amount)} מכספי העסק שהיו אצלו לקופה`, link: '#/partners' });
    return { id };
  }));

  // ---------- הוצאות ----------
  const expView = (e) => ({ ...e, paidByName: pname(e.paid_by), sourceName: e.source === 'cash' ? 'קופת העסק' : e.source === 'pocket' ? `מכיסו של ${pname(e.paid_by)}` : `מכספי העסק אצל ${pname(e.paid_by)}` });
  r.get('/api/expenses', (c) => {
    const from = c.q.get('from'), to = c.q.get('to');
    return db.prepare(`SELECT * FROM expenses ${from && to ? 'WHERE date BETWEEN ? AND ?' : ''} ORDER BY date DESC, id DESC`).all(...(from && to ? [from, to] : [])).map(expView);
  });
  function expLines(e) {
    const cat = clean(e.category, 40) || 'אחר';
    const src = e.source === 'pocket' ? `pay:${e.paid_by}` : e.source === 'held' ? `held:${e.paid_by}` : 'cash';
    return { cat, src, lines: [[`exp:${cat}`, e.amount], [src, -e.amount]] };
  }
  function expInput(b, old = {}) {
    const e = {
      date: dateOr(b.date ?? old.date), amount: b.amount !== undefined ? amountPos(b.amount) : old.amount, category: clean(b.category ?? old.category, 40) || 'אחר',
      description: clean(b.description ?? old.description), source: ['cash', 'pocket', 'held'].includes(b.source ?? old.source) ? (b.source ?? old.source) : 'cash',
      paid_by: Number(b.paidBy ?? old.paid_by) || null, attachment: b.attachment !== undefined ? attachment(b.attachment) : (old.attachment ?? null),
    };
    if (e.source !== 'cash' && !e.paid_by) throw err(400, 'יש לבחור איזה שותף שילם');
    if (e.paid_by) partner(e.paid_by);
    return e;
  }
  r.post('/api/expenses', act({}, (c) => {
    const e = expInput(c.body);
    const { src, lines } = expLines(e);
    if (src !== `pay:${e.paid_by}`) assertFunds(src, e.amount);
    const id = Number(db.prepare('INSERT INTO expenses(date,amount,category,description,paid_by,source,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(e.date, e.amount, e.category, e.description, e.paid_by, e.source, e.attachment, by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'expense', date: e.date, memo: `${e.category}: ${e.description}`, refType: 'expense', refId: id, lines, by: by(c) });
    db.prepare('UPDATE expenses SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: 'הוספת הוצאה', entity: 'expense', id, after: e });
    const v = expView({ ...e, id });
    c.event({ short: `${who(c)} הוסיף הוצאה`, detail: `הוצאה חדשה: ${e.category}${e.description ? ' — ' + e.description : ''}, ${ils(e.amount)}, ${dmy(e.date)}, ${v.sourceName}`, link: `#/expenses?id=${id}` });
    return { id };
  }));
  r.post('/api/expenses/:id/edit', act({}, (c) => {
    const old = db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(c.params.id)); if (!old || old.voided_at) throw err(404, 'ההוצאה לא נמצאה');
    if (c.body.version && Number(c.body.version) !== old.version) throw err(409, 'ההוצאה עודכנה בינתיים על ידי משתמש אחר. רענן ונסה שוב.');
    const why = reason(c.body);
    const e = expInput(c.body, old);
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    const { src, lines } = expLines(e);
    if (src !== `pay:${e.paid_by}`) assertFunds(src, e.amount);
    const txn = ledger.post({ kind: 'expense', date: e.date, memo: `${e.category}: ${e.description} (מתוקן)`, refType: 'expense', refId: old.id, lines, by: by(c), reason: why });
    db.prepare('UPDATE expenses SET date=?, amount=?, category=?, description=?, paid_by=?, source=?, attachment=?, txn_id=?, version=version+1 WHERE id=?')
      .run(e.date, e.amount, e.category, e.description, e.paid_by, e.source, e.attachment, txn, old.id);
    const ov = expView(old), nv = expView({ ...old, ...e });
    const changes = [];
    if (e.amount !== old.amount) changes.push({ label: 'סכום הוצאה', from: ils(old.amount), to: ils(e.amount) });
    if (e.date !== old.date) changes.push({ label: 'תאריך הוצאה', from: dmy(old.date), to: dmy(e.date) });
    if (e.category !== old.category) changes.push({ label: 'קטגוריה', from: old.category, to: e.category });
    if (e.description !== old.description) changes.push({ label: 'תיאור', from: old.description || '—', to: e.description || '—' });
    if (ov.sourceName !== nv.sourceName) changes.push({ label: 'מקור התשלום', from: ov.sourceName, to: nv.sourceName });
    c.audit({ action: 'עריכת הוצאה', entity: 'expense', id: old.id, before: old, after: { ...e, reason: why } });
    c.event({ short: `${who(c)} עדכן הוצאה`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') + `\nסיבה: ${why}`, changes, link: `#/expenses?id=${old.id}` });
    return { ok: true };
  }));

  // ---------- תשלומים לשותף: החזר הוצאה, החזר השקעה, משיכת רווח ----------
  r.get('/api/payouts', () => db.prepare('SELECT * FROM payouts ORDER BY date DESC, id DESC').all().map(p => ({ ...p, partnerName: pname(p.partner_id), kindName: KIND_OUT[p.kind], sourceName: srcName(p.source) })));
  app.recordPayout = (c, b) => {
    const kind = b.kind; if (!KIND_OUT[kind]) throw err(400, 'סוג תשלום לא תקין');
    const pr = partner(b.partnerId), amount = amountPos(b.amount), date = dateOr(b.date), src = srcAcc(b.source);
    const owed = kind === 'reimburse' ? -bal(`pay:${pr.id}`)
      : kind === 'withdrawal' ? -bal(`dist:${pr.id}`)
        : -db.prepare("SELECT COALESCE(SUM(e.amount),0) s FROM entries e JOIN txns t ON t.id=e.txn_id WHERE e.account=?").get(`cap:${pr.id}`).s;
    if (amount > owed) throw err(409, `${KIND_OUT[kind]}: הסכום גדול מהיתרה המגיעה ל${pr.name} (${ils(Math.max(owed, 0))})`);
    // מקור "כספי עסק אצל השותף עצמו" מותר; אצל שותף אחר — מעבר בין השותפים
    assertFunds(src, amount);
    const acc = kind === 'reimburse' ? `pay:${pr.id}` : kind === 'withdrawal' ? `dist:${pr.id}` : `cap:${pr.id}`;
    const id = Number(db.prepare('INSERT INTO payouts(kind,partner_id,date,amount,source,distribution_id,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(kind, pr.id, date, amount, src, b.distributionId ? Number(b.distributionId) : null, clean(b.note), attachment(b.attachment), by(c), Date.now()).lastInsertRowid);
    // העברת כסף על חשבון חלוקה שאושרה מותרת גם ביום הסגירה עצמו (היא מתרחשת אחרי הסגירה)
    const txn = ledger.post({ kind, date, memo: `${KIND_OUT[kind]} ל${pr.name}`, refType: 'payout', refId: id, lines: [[acc, amount], [src, -amount]], by: by(c), allowClosed: !!b.distributionId && kind === 'withdrawal' && date >= todayIL() });
    db.prepare('UPDATE payouts SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: KIND_OUT[kind], entity: 'payout', id, after: { partner: pr.name, amount, date, source: src, distributionId: b.distributionId || null } });
    return { id, pr, amount, src };
  };
  r.post('/api/payouts', act({}, (c) => {
    const x = app.recordPayout(c, c.body);
    c.event({ short: `${who(c)} רשם ${KIND_OUT[c.body.kind]}`, detail: `${KIND_OUT[c.body.kind]} ל${x.pr.name}: ${ils(x.amount)} מ${srcName(x.src)}`, link: '#/partners' });
    return { id: x.id };
  }));

  r.get('/api/meta', () => ({ methods: METHODS, categories: (app.kvGet('settings') || {}).categories || [] }));
  app.srcName = srcName; app.pname = pname; app.bal = bal; app.partner = partner;
  void need; void canWrite;
}

export const KIND_OUT = { reimburse: 'החזר הוצאה', capital_return: 'החזר השקעה', withdrawal: 'משיכת רווח' };

// פעולות עסקיות: מוצרים ומלאי, רכישות, השקעות, לקוחות, מכירות ולוחות תשלומים, תקבולים, העברות, הוצאות והחזרים לשותפים.
// כל פעולה: טרנזקציה אחת, תנועה מאוזנת ביומן, רישום ביומן הביקורת ואירוע אחד להתראה (אם השותף ביצע).
import { err, toAg, ils, todayIL, needDate, addDays, addMonths, daysBetween, clean, intPos, dmy, ilTime, hhmm, periodOf } from './util.js';

const METHODS = ['מזומן', 'העברה בנקאית', 'הפקדה לחשבון', 'ביט / פייבוקס', 'צ׳ק', 'כרטיס אשראי', 'אחר'];

export function registerBusiness(app) {
  const { db, r, act, ledger, need, canWrite } = app;
  const today = () => todayIL();
  const partner = (id) => { const p = db.prepare('SELECT * FROM partners WHERE id=?').get(Number(id)); if (!p) throw err(400, 'יש לבחור שותף'); return p; };
  const pname = (id) => db.prepare('SELECT name FROM partners WHERE id=?').get(Number(id))?.name || '';
  const product = (id) => { const p = db.prepare('SELECT * FROM products WHERE id=? AND deleted_at IS NULL').get(Number(id)) || db.prepare('SELECT * FROM products WHERE deleted_at IS NULL AND archived_at IS NULL ORDER BY id LIMIT 1').get(); if (!p) throw err(400, 'אין מוצר'); return p; };
  const bal = (acc) => db.prepare('SELECT COALESCE(SUM(amount),0) s FROM entries WHERE account=?').get(acc).s;
  const amountPos = (v, label = 'הסכום') => { const a = toAg(v); if (a <= 0) throw err(400, `${label} צריך להיות גדול מאפס`); return a; };
  const dateOr = (d) => needDate(d || today());
  const reason = (b) => { const x = clean(b.reason, 300); if (!x) throw err(400, 'יש לכתוב סיבה לתיקון או לביטול'); return x; };
  // מקור כסף יוצא: קופת העסק או כספי העסק שאצל שותף
  const srcAcc = (src, label = 'מקור הכסף') => {
    if (src === 'cash' || !src) return 'cash';
    if (src === 'bank') return 'bank';
    const m = /^held:(\d+)$/.exec(src); if (m) { partner(m[1]); return src; }
    if (/^hold:\d+$/.test(src)) return app.moneyAcc(src, label);
    throw err(400, `${label} לא תקין`);
  };
  const srcName = (acc) => acc === 'cash' ? 'קופת העסק' : acc === 'bank' ? 'חשבון הבנק של העסק' : acc.startsWith('hold:') ? `כספי העסק אצל ${app.hname ? app.hname(acc.split(':')[1]) : ''}` : `כספי העסק אצל ${pname(acc.split(':')[1])}`;
  // לאן נכנס תקבול (גם רשומות מלפני השדרוג)
  const receiptAcc = (x) => x.dest_acc || (x.dest === 'held' ? `held:${x.received_by}` : 'cash');
  const assertFunds = (acc, amount) => { const b = bal(acc); if (b < amount) throw err(409, `אין מספיק כסף ב${srcName(acc)}: יש ${ils(b)}, נדרש ${ils(amount)}`); };
  // הוצאה ששולמה מכסף העסק: הודעה מפורשת שמדובר בהוצאה (ולא במכירה), ומה לעשות. כסף שהלקוח עוד לא שילם אינו בקופה.
  const assertExpFunds = (e, src, cat) => {
    if (src === `pay:${e.paid_by}` || bal(src) >= e.amount) return;
    const fix = src === 'cash' ? 'אם שילמת מהכיס, בחר בהוצאה ״שותף מכיסו״ — העסק יחזיר לך מהתקבולים. אחרת, רשום קודם כסף שנכנס לקופה.' : 'בחר מקור תשלום אחר להוצאה, למשל ״שותף מכיסו״.';
    throw err(409, `ההוצאה ״${cat}״ (${ils(e.amount)}) מסומנת כ״שולמה מ${srcName(src)}״, אבל שם יש עכשיו ${ils(bal(src))}. ${e.sale_id ? 'כסף שהלקוח עוד צריך לשלם עדיין לא נמצא בקופה. ' : ''}${fix}`, { kind: 'expense_funds' });
  };
  const attachment = (v) => (v ? Number(v) || null : null);
  const by = (c) => c.user.id;
  const who = (c) => c.user.name;

  // ---------- מוצרים ומלאי ----------
  const productView = (p) => {
    const s = ledger.stock(p.id);
    const kq = (kinds) => db.prepare(`SELECT COALESCE(SUM(m.qty),0) n FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE m.product_id=? AND t.kind IN (${kinds})`).get(p.id).n;
    const bought = kq("'purchase'"), sold = -kq("'sale','sale_return'"), other = s.qty - bought + sold;
    return { id: p.id, name: p.name, archived: !!p.archived_at, plannedPrice: p.planned_price, lowStock: p.low_stock || 0, qty: s.qty, value: s.value, avgCost: s.avg, bought, sold, adjusted: other,
      forecast: Math.round(s.qty * (p.planned_price - s.avg)) };
  };
  app.productView = productView;
  r.get('/api/products', () => db.prepare('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY id').all().map(productView));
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
    const low = c.body.lowStock !== undefined && c.body.lowStock !== '' ? Number(c.body.lowStock) : (p.low_stock || 0);
    if (!Number.isInteger(low) || low < 0) throw err(400, 'סף המלאי הנמוך צריך להיות מספר שלם, 0 ומעלה');
    db.prepare('UPDATE products SET name=?, planned_price=?, low_stock=? WHERE id=?').run(name, price, low, p.id);
    const changes = [];
    if (low !== (p.low_stock || 0)) changes.push({ label: 'התראה על מלאי נמוך מתחת ל', from: p.low_stock ? `${p.low_stock} יח׳` : 'כבוי', to: low ? `${low} יח׳` : 'כבוי' });
    if (price !== p.planned_price) changes.push({ label: 'מחיר מכירה מתוכנן', from: ils(p.planned_price), to: ils(price) });
    if (name !== p.name) changes.push({ label: 'שם המוצר', from: p.name, to: name });
    c.audit({ action: 'עדכון מוצר', entity: 'product', id: p.id, before: { name: p.name, plannedPrice: p.planned_price, lowStock: p.low_stock || 0 }, after: { name, plannedPrice: price, lowStock: low } });
    if (changes.length) c.event({ short: `${who(c)} עדכן פרטי מוצר`, detail: changes.map(x => `${x.label} עודכן מ־${x.from} ל־${x.to}`).join('\n'), changes, link: '#/stock' });
    return productView(db.prepare('SELECT * FROM products WHERE id=?').get(p.id));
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
    money_moves: { label: 'העברת כסף', ev: 'ביטל העברת כסף', check: (x) => { if (x.routing_line_id) throw err(409, 'ההעברה נוצרה מניתוב כספים. יש לבטל את הניתוב עצמו.'); if (bal(x.to_acc) < x.amount) throw err(409, `אי אפשר לבטל: אין מספיק כסף ב${srcName(x.to_acc)} (יש ${ils(bal(x.to_acc))}). קודם יש לבטל את מה שנעשה עם הכסף אחר כך.`); },
      desc: (x) => `${ils(x.amount)} מ${app.accName(x.from_acc)} אל ${app.accName(x.to_acc)}`, link: () => '#/settle' },
    receipts: { label: 'תקבול', ev: 'ביטל תקבול', check: (x, c) => { app.routingGuard?.(c, x.id); const a = receiptAcc(x); if (bal(a) < x.amount) throw err(409, `אי אפשר לבטל: אין מספיק כסף ב${srcName(a)}. אם הכסף הועבר לקופה, בטל קודם את ההעברה.`); }, desc: (x) => `${ils(x.amount)} מתאריך ${dmy(x.date)}` },
    transfers: { label: 'העברה לקופה', ev: 'ביטל העברה פנימית', check: (x) => { if (bal('cash') < x.amount) throw err(409, 'אין מספיק כסף בקופה כדי לבטל את ההעברה'); }, desc: (x) => `${ils(x.amount)} מ${pname(x.partner_id)}` },
    expenses: { label: 'הוצאה', ev: 'ביטל הוצאה', check: (x, c, why) => {
      if (!x.charge) return;
      const i = instRows(x.sale_id).find(z => z.id === x.charge_inst_id);
      if (i && i.paid > 0) throw err(409, 'הלקוח כבר שילם על החיוב בהוצאה הזו. יש לבטל קודם את התקבול.');
      ledger.reverse(x.charge_txn_id, { by: by(c), reason: why });
      if (i) db.prepare('DELETE FROM installments WHERE id=?').run(i.id);
    }, desc: (x) => `${x.category || ''} ${ils(x.amount)} מתאריך ${dmy(x.date)}` },
    payouts: { label: 'תשלום לשותף', ev: 'ביטל תשלום לשותף', check: (x) => { if (x.routing_line_id) throw err(409, 'התשלום נוצר מניתוב כספים. יש לבטל את הניתוב עצמו (תנועת תיקון).'); }, desc: (x) => `${KIND_OUT[x.kind]} ל${pname(x.partner_id)} ${ils(x.amount)}` },
    supplier_payments: { label: 'תשלום לספק', ev: 'ביטל תשלום לספק', check: (x) => { if (x.source === 'cash' || x.source.startsWith('held:')) { /* הכסף חוזר למקור */ } },
      desc: (x) => `${ils(x.amount)} לספק ${db.prepare('SELECT name FROM suppliers WHERE id=?').get(x.supplier_id)?.name || ''} מתאריך ${dmy(x.date)}`, link: (x) => `#/supplier/${x.supplier_id}` },
  };
  r.post('/api/void/:table/:id', act({}, (c) => {
    const V = VOIDABLE[c.params.table]; if (!V) throw err(404, 'לא נמצא');
    const x = db.prepare(`SELECT * FROM ${c.params.table} WHERE id=?`).get(Number(c.params.id));
    if (!x) throw err(404, 'הרשומה לא נמצאה');
    if (x.voided_at) throw err(409, 'הרשומה כבר בוטלה');
    const why = reason(c.body);
    if (V.check) V.check(x, c, why);
    ledger.reverse(x.txn_id, { by: by(c), reason: why });
    db.prepare(`UPDATE ${c.params.table} SET voided_at=?, void_reason=? WHERE id=?`).run(Date.now(), why, x.id);
    // הקבלה המקורית נשמרת; מסומנת כמבוטלת עם הסיבה, והחוב חוזר לגדול
    if (c.params.table === 'receipts') db.prepare("UPDATE receipt_docs SET status='voided', voided_at=?, void_reason=? WHERE receipt_id=?").run(Date.now(), why, x.id);
    // הוצאה שנמחקה נכנסת לסל המחזור וניתנת לשחזור
    if (c.params.table === 'expenses' && app.binPut) app.binPut(c, { entity: 'expense', id: x.id, label: `${x.category} · ${ils(x.amount)} · ${dmy(x.date)}`, reason: why,
      data: { 'תאריך': `${dmy(x.date)}${x.time ? ' ' + x.time : ''}`, 'סוג': x.category, 'סכום': ils(x.amount), 'מי שילם': expView(x).sourceName, 'למי שולם': x.payee, 'אמצעי תשלום': x.method, 'הערות': x.description,
        'לקוח': expView(x).customerName, 'עסקה': saleLabel(x.sale_id), 'החלק של הלקוח': x.charge_amount ? ils(x.charge_amount) : null } });
    c.audit({ action: `ביטול ${V.label}`, entity: c.params.table, id: x.id, before: x, after: { voided: true, reason: why } });
    c.event({ short: `${who(c)} ${V.ev}`, detail: `בוטל/ה ${V.label}: ${V.desc(x)}. סיבה: ${why}`, link: V.link ? V.link(x) : c.params.table === 'receipts' ? `#/customer/${x.customer_id}` : c.params.table === 'expenses' && x.customer_id ? `#/customer/${x.customer_id}` : '#/home' });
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
      note: s.note, version: s.version, installments: inst, returns: rets.map(x => ({ ...x, toName: app.stock.locName(x.to_loc) })),
      ...saleExtras(s, s.net - credit - (s.cost - costBack)) };
  };
  // מקור היחידות (רכישות), מאיפה נמסרו, והוצאות ישירות שקושרו לעסקה
  function saleExtras(s, gross) {
    const sources = app.stock.saleSources(s.id).map(x => {
      const pu = x.purchaseId ? db.prepare('SELECT date, supplier_id, unit_cost FROM purchases WHERE id=?').get(x.purchaseId) : null;
      return { ...x, date: pu?.date || null, unitCost: pu?.unit_cost ?? null, supplierId: pu?.supplier_id || null,
        supplier: pu?.supplier_id ? db.prepare('SELECT name FROM suppliers WHERE id=?').get(pu.supplier_id)?.name : (x.purchaseId ? 'ספק טרם שויך' : 'ללא רכישת מקור') };
    });
    const exps = db.prepare('SELECT * FROM expenses WHERE sale_id=? AND voided_at IS NULL ORDER BY date, id').all(s.id).map(expView);
    const direct = exps.reduce((a, e) => a + e.amount, 0), charges = exps.reduce((a, e) => a + (e.charge_amount || 0), 0);
    return { fromLoc: s.from_loc, fromName: app.stock.locName(s.from_loc), sources, directExpenses: exps, direct, charges, grossProfit: gross, netProfit: gross - direct + charges };
  }
  app.saleView = saleView;
  const customerSummary = (cu) => {
    const sales = db.prepare('SELECT * FROM sales WHERE customer_id=? ORDER BY date, id').all(cu.id).map(saleView);
    const sum = (k) => sales.reduce((a, s) => a + s[k], 0);
    const nd = sales.map(s => s.nextDue).filter(Boolean).sort()[0] || null;
    return { id: cu.id, name: cu.name, phone: cu.phone, note: cu.note, address: cu.address || '', partnerId: cu.partner_id || null, partnerName: cu.partner_id ? pname(cu.partner_id) : '', archived: !!cu.archived_at, version: cu.version || 1, units: sum('units'), value: sum('value') + sum('charges'), paid: sum('paid'), open: sum('open'), overdue: sum('overdue'), nextDue: nd, salesCount: sales.length, sales };
  };
  r.get('/api/customers', (c) => {
    const q = String(c.q.get('q') || '').trim();
    const digits = q.replace(/\D/g, '');
    const arch = c.q.get('archived'); // ''=פעילים בלבד, '1'=ארכיון בלבד, 'all'=הכול
    const rows = db.prepare('SELECT * FROM customers WHERE deleted_at IS NULL ORDER BY name').all().filter(x => (arch === 'all' || (arch === '1' ? !!x.archived_at : !x.archived_at))).filter(x => !q || x.name.includes(q) || (digits.length >= 2 && String(x.phone || '').replace(/\D/g, '').includes(digits)));
    return rows.map(cu => { const s = customerSummary(cu); delete s.sales; return s; });
  });
  r.get('/api/customers/:id', (c) => {
    const cu = db.prepare('SELECT * FROM customers WHERE id=? AND deleted_at IS NULL').get(Number(c.params.id)); if (!cu) throw err(404, 'הלקוח לא נמצא');
    const s = customerSummary(cu);
    s.receipts = db.prepare('SELECT * FROM receipts WHERE customer_id=? ORDER BY date DESC, id DESC').all(cu.id).map(x => {
      const d = db.prepare('SELECT id, status FROM receipt_docs WHERE receipt_id=?').get(x.id);
      return { ...x, receivedByName: pname(x.received_by), docNo: d?.id || null, docStatus: d?.status || null, routing: app.routingOfReceipt ? app.routingOfReceipt(x.id) : null,
        allocations: db.prepare('SELECT a.amount, i.sale_id, i.seq, i.due_date, i.is_down FROM allocations a JOIN installments i ON i.id=a.installment_id WHERE a.receipt_id=?').all(x.id) };
    });
    // רווחיות פנימית: כל העסקאות פחות הוצאות שקושרו ללקוח בלבד (בלי עסקה)
    s.customerExpenses = db.prepare('SELECT * FROM expenses WHERE customer_id=? AND sale_id IS NULL AND voided_at IS NULL ORDER BY date, id').all(cu.id).map(expView);
    s.profitAfter = s.sales.reduce((a, x) => a + x.netProfit, 0) - s.customerExpenses.reduce((a, e) => a + e.amount, 0);
    // סיכום פנימי של הלקוח: מכירות, עלות, תשלומים, חוב, הוצאות, רווח גולמי ורווח לאחר הוצאות
    const allExp = db.prepare('SELECT * FROM expenses WHERE customer_id=? AND voided_at IS NULL ORDER BY date DESC, COALESCE(time,\'\') DESC, id DESC').all(cu.id).map(expView);
    const sumS = (k) => s.sales.reduce((a, x) => a + x[k], 0);
    const salesV = sumS('value'), charges = sumS('charges'), cogs = sumS('cost'), expTotal = allExp.reduce((a, e) => a + e.amount, 0);
    s.fin = { sales: salesV, charges, cogs, paid: s.paid, open: s.open, gross: salesV - cogs, expenses: expTotal, chargedToCustomer: allExp.reduce((a, e) => a + e.chargeAmount, 0),
      profitAfter: s.profitAfter, pct: salesV + charges ? Math.round(s.profitAfter / (salesV + charges) * 1000) / 10 : 0 };
    s.expenseHistory = allExp;
    s.pending = app.pendingForCustomer ? app.pendingForCustomer(cu.id, c.user) : { items: [], collect: 0 };
    app.auditView?.(c, 'צפייה בכרטיס לקוח', { entity: 'customer', id: cu.id, customerId: cu.id, link: `#/customer/${cu.id}` });
    return s;
  });
  // הקבלה עצמה — מכל משתמש מחובר (הבדיקה בשרת), ונרשמת ביומן הצפיות
  r.get('/api/receipts/:id/doc', (c) => {
    const d = app.receiptDoc(Number(c.params.id)); if (!d) throw err(404, 'הקבלה לא נמצאה');
    app.auditView?.(c, c.q.get('download') ? 'הורדת קבלה' : 'צפייה בקבלה', { entity: 'receipt', id: d.receiptId, customerId: d.customerId, link: `#/receipt/${d.receiptId}` });
    return d;
  });
  // חיבור למערכת קבלות רשמית: שמירת מספר הקבלה המקורית והקישור אליה
  r.post('/api/receipts/:id/external', act({}, (c) => {
    const d = db.prepare('SELECT * FROM receipt_docs WHERE receipt_id=?').get(Number(c.params.id)); if (!d) throw err(404, 'הקבלה לא נמצאה');
    const no = clean(c.body.externalNo, 40), url = /^https:\/\/[^\s]+$/.test(c.body.externalUrl || '') ? c.body.externalUrl.slice(0, 500) : null;
    if (!no) throw err(400, 'יש להזין את מספר הקבלה הרשמית');
    db.prepare('UPDATE receipt_docs SET external_no=?, external_url=? WHERE id=?').run(no, url, d.id);
    c.audit({ action: 'קישור קבלה רשמית', entity: 'receipt', id: d.receipt_id, customerId: d.customer_id, before: { externalNo: d.external_no }, after: { externalNo: no, externalUrl: url } });
    c.event({ short: `${who(c)} קישר קבלה רשמית`, detail: `לאישור התשלום מס׳ ${d.id} קושרה קבלה רשמית מס׳ ${no}`, link: `#/receipt/${d.receipt_id}` });
    return { ok: true };
  }));
  function upsertCustomer(c, b) {
    if (b.customerId) { const cu = db.prepare('SELECT * FROM customers WHERE id=? AND deleted_at IS NULL').get(Number(b.customerId)); if (!cu) throw err(400, 'הלקוח לא נמצא'); if (cu.archived_at && !b.allowArchived) throw err(409, `${cu.name} בארכיון. יש להחזיר אותו מהארכיון לפני רישום עסקה חדשה.`); return cu; }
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
    const cu = db.prepare('SELECT * FROM customers WHERE id=? AND deleted_at IS NULL').get(Number(c.params.id)); if (!cu) throw err(404, 'הלקוח לא נמצא');
    if (c.body.version && Number(c.body.version) !== (cu.version || 1)) throw err(409, 'פרטי הלקוח עודכנו בינתיים על ידי משתמש אחר. רענן ונסה שוב.', { conflict: true });
    const name = clean(c.body.name ?? cu.name, 80) || cu.name, phone = String(c.body.phone ?? cu.phone ?? '').replace(/[^\d+\-\s]/g, '').trim(), note = clean(c.body.note ?? cu.note);
    const address = clean(c.body.address ?? cu.address ?? '', 200);
    const partnerId = c.body.partnerId === undefined ? cu.partner_id : (c.body.partnerId ? partner(c.body.partnerId).id : null);
    db.prepare('UPDATE customers SET name=?, phone=?, note=?, address=?, partner_id=?, updated_at=?, version=COALESCE(version,1)+1 WHERE id=?').run(name, phone, note, address, partnerId, Date.now(), cu.id);
    const changes = [];
    if (address !== (cu.address || '')) changes.push({ label: 'כתובת הלקוח', from: cu.address || '—', to: address || '—' });
    if ((partnerId || null) !== (cu.partner_id || null)) changes.push({ label: 'שותף אחראי', from: cu.partner_id ? pname(cu.partner_id) : '—', to: partnerId ? pname(partnerId) : '—' });
    if (name !== cu.name) changes.push({ label: 'שם הלקוח', from: cu.name, to: name });
    if (phone !== (cu.phone || '')) changes.push({ label: 'טלפון הלקוח', from: cu.phone || '—', to: phone || '—' });
    c.audit({ action: 'עריכת לקוח', entity: 'customer', id: cu.id, customerId: cu.id, before: cu, after: { name, phone, note, address, partnerId } });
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
  // יתרת חוב פתוחה לכל עסקה של הלקוח (ברגע הזה)
  const openBySale = (customerId) => Object.fromEntries(db.prepare('SELECT id FROM sales WHERE customer_id=?').all(customerId)
    .map(x => [x.id, instRows(x.id).reduce((a, i) => a + Math.max(i.open, 0), 0)]));
  // מסמך קבלה: צילום מצב החוב ברגע התשלום. נשמר פעם אחת ולא משתנה (גם כשמגיעים תשלומים נוספים).
  // במסמך ללקוח: רק פרטי התשלום והחוב שלו — בלי עלויות, הוצאות או רווחים.
  function issueReceiptDoc(c, { id, customerId, date, time, amount, method, rb, note, alloc, before, corrects, payType }) {
    const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(customerId);
    const after = openBySale(customerId);
    const now = Date.now();
    const paidAt = time ? ilTime(date, time) : (date === today() ? now : ilTime(date, '12:00'));
    db.prepare('UPDATE receipts SET paid_at=? WHERE id=?').run(paidAt, id);
    const bySale = {};
    for (const a of alloc) { const sid = db.prepare('SELECT sale_id FROM installments WHERE id=?').get(a.id).sale_id; bySale[sid] = (bySale[sid] || 0) + a.amount; }
    const lines = Object.entries(bySale).map(([sid, paid]) => {
      const sl = db.prepare('SELECT s.*, p.name product FROM sales s LEFT JOIN products p ON p.id=s.product_id WHERE s.id=?').get(Number(sid));
      const extras = db.prepare('SELECT category, charge_amount FROM expenses WHERE sale_id=? AND voided_at IS NULL AND charge_amount>0 ORDER BY id').all(sl.id).map(x => ({ label: x.category, amount: x.charge_amount }));
      return { saleId: sl.id, saleDate: sl.date, product: sl.product, qty: sl.qty - sl.returned_qty, total: sl.net, extras, before: before[sid] || 0, paid, after: after[sid] || 0, fullyPaid: (after[sid] || 0) <= 0 };
    });
    const sum = (o) => Object.values(o).reduce((a, x) => a + x, 0);
    const st = app.kvGet('settings') || {};
    const appr = c.approval ? db.prepare('SELECT submitted_at FROM requests WHERE id=?').get(c.approval.requestId) : null;
    const retro = date < todayIL(now) || (time && now - paidAt > 3600e3);
    const snap = {
      title: st.officialReceipts ? 'קבלה' : 'אישור קבלת תשלום', internalOnly: !st.officialReceipts,
      business: { name: st.businessName || 'חשבון שותפים', id: st.businessId || '', phone: st.businessPhone || '' },
      customer: { id: cu.id, name: cu.name, phone: cu.phone || '' },
      date, time: time || (date === today() ? hhmm(now) : null), paidAt, method, amount, receivedBy: rb.name, payType: payType === 'full' ? 'תשלום מלא' : 'תשלום חלקי', note: clean(note) || '',
      lines, sales: Object.keys(before).length, customerBefore: sum(before), customerAfter: sum(after),
      recordedAt: now, recordedBy: c.user.name, approvedBy: c.approval?.name || null, submittedAt: appr?.submitted_at || null, retro: !!retro,
      ...(corrects ? { corrects: corrects.no, correctReason: corrects.reason } : {}),
    };
    const no = Number(db.prepare('INSERT INTO receipt_docs(receipt_id,customer_id,issued_at,paid_at,snapshot) VALUES(?,?,?,?,?)').run(id, customerId, now, paidAt, JSON.stringify(snap)).lastInsertRowid);
    return no;
  }
  const docView = (d) => d && ({ no: d.id, receiptId: d.receipt_id, customerId: d.customer_id, issuedAt: d.issued_at, status: d.status, statusLabel: d.status === 'voided' ? 'בוטלה' : 'בתוקף',
    voidedAt: d.voided_at, voidReason: d.void_reason, externalNo: d.external_no, externalUrl: d.external_url, ...JSON.parse(d.snapshot) });
  app.receiptDoc = (receiptId) => docView(db.prepare('SELECT * FROM receipt_docs WHERE receipt_id=?').get(receiptId));

  // collector: מי קיבל את הכסף מהלקוח (p:<שותף> / h:<עובד או גורם אחר>); destAcc: איפה הכסף נמצא עכשיו
  // (cash / bank / held:<שותף> / hold:<עובד>, או 'with' = נשאר אצל מי שקיבל). תאימות: receivedBy + dest ('cash' / 'held').
  function recordReceipt(c, { customerId, date, time, amount, method, receivedBy, dest, collector, destAcc, note, allocations, attachment: att, corrects }) {
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw err(400, 'שעת התשלום לא תקינה');
    const before = openBySale(customerId);
    const col = collector ? app.collectorOf(collector) : app.collectorOf(`p:${partner(receivedBy).id}`);
    const rb = { id: col.partnerId, name: col.name };
    const acc = destAcc ? (destAcc === 'with' ? col.acc : app.moneyAcc(destAcc, 'איפה הכסף עכשיו')) : dest === 'held' ? col.acc : 'cash';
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
    const openTotal = Object.values(before).reduce((a, x) => a + x, 0);
    const payType = amount >= openTotal ? 'full' : 'partial';
    const id = Number(db.prepare('INSERT INTO receipts(customer_id,date,amount,method,received_by,dest,note,attachment,created_by,created_at,collector,dest_acc,pay_type) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(customerId, date, amount, method, rb.id, acc === 'cash' ? 'cash' : acc === col.acc ? 'held' : 'other', clean(note), attachment(att), by(c), Date.now(), col.key, acc, payType).lastInsertRowid);
    for (const a of alloc) db.prepare('INSERT INTO allocations(receipt_id,installment_id,amount) VALUES(?,?,?)').run(id, a.id, a.amount);
    const txn = ledger.post({ kind: 'receipt', date, memo: `תקבול מלקוח (${method}) · התקבל אצל ${col.name}${acc !== col.acc ? ` · הועבר ל${srcName(acc).replace(/^כספי העסק /, '')}` : ''}`, refType: 'receipt', refId: id, lines: [[acc, amount], ['ar', -amount]], by: by(c) });
    db.prepare('UPDATE receipts SET txn_id=? WHERE id=?').run(txn, id);
    const docNo = issueReceiptDoc(c, { id, customerId, date, time, amount, method, rb, note, alloc, before, corrects, payType });
    c.audit({ action: 'קבלת תשלום מלקוח והפקת קבלה', entity: 'receipt', id, customerId, link: `#/receipt/${id}`, after: { customerId, date, time: time || null, amount, method, receivedBy: rb.name, collector: col.key, dest: acc, payType, allocations: alloc, receiptNo: docNo } });
    return { id, rb, col, acc, alloc, docNo, payType };
  }

  // קבלת תשלום אמיתית מלקוח: נרשמת מיד (גם על ידי שותף, לפי ההגדרה). הניתוב הפנימי — הצעה שממתינה לאישור המנהל הראשי.
  r.post('/api/receipts', act({ direct: () => (app.receiptsDirect ? app.receiptsDirect() : false) }, (c) => {
    const b = c.body;
    const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(Number(b.customerId)); if (!cu) throw err(400, 'יש לבחור לקוח');
    const x = recordReceipt(c, { customerId: cu.id, date: dateOr(b.date), time: b.time || null, amount: amountPos(b.amount), method: b.method, receivedBy: b.receivedBy, dest: b.dest, collector: b.collector, destAcc: b.destAcc, note: b.note, allocations: b.allocations, attachment: b.attachment });
    const d = app.receiptDoc(x.id);
    const total = d.sales > 1 ? 'הכוללת ' : '';
    const tail = c.approval?.simulate ? `לאחר אישור, יתרת החוב ${total}תרד מ־${ils(d.customerBefore)} ל־${ils(d.customerAfter)}.` : `יתרת החוב ${total}ירדה מ־${ils(d.customerBefore)} ל־${ils(d.customerAfter)}.`;
    let routing = null;
    if (b.routing && Array.isArray(b.routing.lines) && b.routing.lines.some(l => toAg(l.amount) > 0) && app.routingCreate)
      routing = app.routingCreate(c, { receiptId: x.id, src: x.acc, lines: b.routing.lines.filter(l => toAg(l.amount) > 0), note: b.routing.note, idem: c.idemKey ? `rc:${c.idemKey}` : null });
    if (!c.approval && c.user.role !== 'owner') app.notifyOwner?.({ short: `${who(c)} רשם קבלת תשלום`, detail: `${cu.name} שילם ${ils(toAg(b.amount))} (${b.method || 'אחר'}) · קבלה ${x.docNo} · הכסף ${app.accName(x.acc)}. ${tail}${routing ? '\nהניתוב הפנימי ממתין לאישורך.' : '\nהכסף עדיין לא נותב.'}`, kind: 'request', link: routing ? `#/routing/${routing.id}` : `#/receipt/${x.id}` });
    c.event({ short: `${who(c)} רשם קבלת תשלום`, detail: `${cu.name} שילם ${ils(toAg(b.amount))} ל${x.rb.name}. ${tail} (${x.payType === 'full' ? 'תשלום מלא' : 'תשלום חלקי'}, ${b.method || 'אחר'}${x.acc === 'cash' ? ', לקופת העסק' : x.acc === 'bank' ? ', לחשבון הבנק' : x.acc === x.col.acc ? `, הכסף אצל ${x.rb.name}` : `, הכסף הועבר ${app.accName(x.acc)}`})`, link: `#/customer/${cu.id}` });
    return { id: x.id, receiptId: x.id, receiptNo: x.docNo, doc: d, routing };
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
    // מאיפה נמסרה הסחורה ומאילו רכישות (ברירת מחדל: אצל השותף שמכר, מהרכישה הוותיקה ביותר)
    const fromLoc = b.fromLoc ? app.stock.needLoc(b.fromLoc, 'מאיפה נמסרה הסחורה').id : app.stock.locOfPartner(seller.id);
    const picks = app.stock.pick(p.id, fromLoc, qty, b.lots);
    const id = Number(db.prepare('INSERT INTO sales(customer_id,product_id,date,qty,unit_price,discount,net,unit_cost,cost,seller_id,pay_mode,credit_days,note,created_by,created_at,from_loc) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(cu.id, p.id, date, qty, unitPrice, discount, net, avg, cost, seller.id, b.payMode, sched.creditDays, clean(b.note), by(c), Date.now(), fromLoc).lastInsertRowid);
    const txn = ledger.post({ kind: 'sale', date, memo: `מכירת ${qty} יחידות`, refType: 'sale', refId: id, by: by(c),
      lines: [['ar', net], ['rev', -net], ['cogs', cost], [`inv:${p.id}`, -cost]], inv: [[p.id, -qty, -cost]] });
    db.prepare('UPDATE sales SET txn_id=? WHERE id=?').run(txn, id);
    app.stock.record({ kind: 'sale', productId: p.id, date, qty, from: fromLoc, picks, saleId: id, refType: 'sale', refId: id, txnId: txn, by: by(c) });
    const instIds = sched.rows.map((x, k) => ({ ...x, id: Number(db.prepare('INSERT INTO installments(sale_id,seq,due_date,amount,is_down) VALUES(?,?,?,?,?)').run(id, k, x.due, x.amount, x.down ? 1 : 0).lastInsertRowid) }));
    // הוצאות שנרשמו בתוך המכירה (לא חובה): כל אחת משויכת לעסקה וללקוח, באותה טרנזקציה
    const exps = (Array.isArray(b.expenses) ? b.expenses : []).slice(0, 50).map(x => { const y = { ...x, saleId: id }; delete y.customerId; return createExpense(c, y, { quiet: true }); });
    const chargeRows = exps.filter(x => x.inst);
    // תשלום מלא עכשיו / מקדמה — נרשם תקבול בפועל. בתשלום מלא — כולל החיובים שהלקוח נושא בהם
    const downRow = instIds.find(x => x.down);
    let rec = null;
    if (downRow) {
      const pay = b.payMode === 'full' ? (b.payment || {}) : (b.down || {});
      const withCharges = b.payMode === 'full' && pay.includeCharges !== false ? chargeRows : [];
      const amount = downRow.amount + withCharges.reduce((a, x) => a + x.e.charge_amount, 0);
      rec = recordReceipt(c, { customerId: cu.id, date, time: pay.time || null, amount, method: pay.method, receivedBy: pay.receivedBy ?? seller.id, dest: pay.dest, collector: pay.collector, destAcc: pay.destAcc, note: b.payMode === 'full' ? 'תשלום מלא בעת המכירה' : 'מקדמה',
        allocations: [{ installmentId: downRow.id, amount: downRow.amount / 100 }, ...withCharges.map(x => ({ installmentId: x.inst, amount: x.e.charge_amount / 100 }))] });
    }
    // משלוח וגבייה שנרשמו בתוך המכירה (לא חובה): אותה פעולה, אותה טרנזקציה
    const dl = b.delivery && app.deliveryCreate ? app.deliveryCreate(c, id, b.delivery) : null;
    const s = saleView(db.prepare('SELECT * FROM sales WHERE id=?').get(id));
    c.audit({ action: 'מכירה חדשה', entity: 'sale', id, after: { customer: cu.name, product: p.name, date, qty, unitPrice, discount, net, cost, seller: seller.name, from: app.stock.locName(fromLoc), lots: picks, payMode: b.payMode, schedule: sched.rows } });
    const modeTxt = b.payMode === 'full' ? 'שולם במלואו' : b.payMode === 'credit' ? `קרדיט ${sched.creditDays} ימים, לפירעון ב־${dmy(sched.rows[0].due)}` : `${rec ? `מקדמה ${ils(rec.alloc[0].amount)} + ` : ''}${sched.rows.filter(x => !x.down).length} תשלומים`;
    c.event({ short: `${who(c)} רשם מכירה חדשה`, detail: `מכירה ל${cu.name}: ${qty} יחידות × ${ils(unitPrice)}${discount ? ` פחות הנחה ${ils(discount)}` : ''} = ${ils(net)}. ${modeTxt}. נמסר מ${app.stock.locName(fromLoc)} (${picks.map(x => x.purchaseId ? `רכישה ${x.purchaseId}: ${x.qty}` : `${x.qty} ללא מקור`).join(', ')}).${exps.length ? `\nהוצאות לעסקה: ${exps.map(x => `${x.e.category} ${ils(x.e.amount)} (${x.v.sourceName}${x.e.charge_amount ? `, הלקוח חויב ב־${ils(x.e.charge_amount)}` : ''})`).join(', ')}. רווח לאחר הוצאות: ${ils(s.netProfit)}` : ''}`, link: `#/customer/${cu.id}` });
    return { id, customerId: cu.id, sale: s, expenses: exps.map(x => x.id), deliveryId: dl?.id || null };
  }));

  r.get('/api/sales', () => db.prepare('SELECT s.id, s.date, s.qty, s.net, s.customer_id customerId, c.name customer FROM sales s JOIN customers c ON c.id=s.customer_id ORDER BY s.date DESC, s.id DESC LIMIT 100').all());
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
    if (remaining <= 0) throw err(409, 'העסקה כבר בוטלה במלואה — כל היחידות הוחזרו למלאי');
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
    // לאן חזרו היחידות ולאיזו רכישה הן שייכות (ברירת מחדל: מהרכישה האחרונה שממנה נמכרו)
    const toLoc = c.body.toLoc ? app.stock.needLoc(c.body.toLoc, 'לאן חזרה הסחורה').id : (s.from_loc || app.stock.locOfPartner(s.seller_id));
    const srcs = app.stock.saleSources(s.id);
    let picks;
    if (Array.isArray(c.body.lots) && c.body.lots.some(l => Number(l.qty) > 0)) {
      picks = c.body.lots.filter(l => Number(l.qty) > 0).map(l => {
        const pid = l.purchaseId === null || l.purchaseId === '' || l.purchaseId === undefined ? null : Number(l.purchaseId);
        const x = srcs.find(z => z.purchaseId === pid), q = intPos(l.qty, 'כמות מרכישה');
        if (!x || x.qty - x.returned < q) throw err(400, `מ${pid ? 'רכישה ' + pid : 'מקור לא ידוע'} נמכרו בעסקה הזו ${x ? x.qty - x.returned : 0} יחידות שלא הוחזרו`);
        return { purchaseId: pid, qty: q };
      });
      if (picks.reduce((a, x) => a + x.qty, 0) !== qty) throw err(400, 'סכום היחידות לפי רכישה צריך להיות שווה לכמות ההחזרה');
    } else {
      let left = qty; picks = [];
      for (const x of [...srcs].reverse()) { if (!left) break; const q = Math.min(left, x.qty - x.returned); if (q > 0) { picks.push({ purchaseId: x.purchaseId, qty: q }); left -= q; } }
      if (left) picks.push({ purchaseId: null, qty: left });
    }
    const id = Number(db.prepare('INSERT INTO sale_returns(sale_id,date,qty,credit,cost_back,refund,refund_source,reason,created_by,created_at,to_loc) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.id, date, qty, credit, costBack, refund, src, why, by(c), Date.now(), toLoc).lastInsertRowid);
    const txn = ledger.post({ kind: 'sale_return', date, memo: `החזרת ${qty} יחידות`, refType: 'sale_return', refId: id, by: by(c), reason: why,
      lines: [['rev', credit], ['ar', -reduced], ...(refund ? [[src, -refund]] : []), [`inv:${s.product_id}`, costBack], ['cogs', -costBack]], inv: [[s.product_id, qty, costBack]] });
    db.prepare('UPDATE sale_returns SET txn_id=? WHERE id=?').run(txn, id);
    app.stock.record({ kind: 'sale_return', productId: s.product_id, date, qty, to: toLoc, picks, saleId: s.id, refType: 'sale_return', refId: id, txnId: txn, reason: why, by: by(c) });
    db.prepare('UPDATE sales SET returned_qty=returned_qty+?, version=version+1 WHERE id=?').run(qty, s.id);
    c.audit({ action: qty === s.qty ? 'ביטול מכירה (החזרה מלאה)' : 'החזרת סחורה', entity: 'sale', id: s.id, before: s, after: { qty, credit, costBack, refund, reason: why } });
    c.event({ short: `${who(c)} רשם החזרה`, detail: `הוחזרו ${qty} יחידות ממכירה מ־${dmy(s.date)}. זיכוי ${ils(credit)}${refund ? `, מתוכו הוחזר ללקוח ${ils(refund)} מ${srcName(src)}` : ''}. היחידות חזרו אל ${app.stock.locName(toLoc)} (${picks.map(x => x.purchaseId ? `רכישה ${x.purchaseId}: ${x.qty}` : `ללא מקור: ${x.qty}`).join(', ')}). סיבה: ${why}`, link: `#/customer/${s.customer_id}` });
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

  // ---------- תיקון רישום כספי: ביטול מתועד של המקור + רישום מתוקן, בטרנזקציה אחת ----------
  // תקבול: הקבלה המקורית נשמרת ומסומנת ״בוטלה — הוחלפה בקבלה מתקנת מס׳ X״; הקבלה החדשה מציינת שהיא מתקנת את המקור.
  // דוגמה: חוב 10,000, נרשם בטעות תשלום 3,000 במקום 2,000 → אחרי התיקון החוב 8,000 וכל הדוחות מתעדכנים.
  r.post('/api/receipts/:id/correct', act({}, (c) => {
    const old = db.prepare('SELECT * FROM receipts WHERE id=?').get(Number(c.params.id));
    if (!old) throw err(404, 'התשלום לא נמצא');
    if (old.voided_at) throw err(409, old.replaced_by ? 'התשלום כבר תוקן. אפשר לתקן את הקבלה המתקנת.' : 'התשלום בוטל');
    const why = reason(c.body), b = c.body;
    app.routingGuard?.(c, old.id);
    const amount = b.amount !== undefined ? amountPos(b.amount) : old.amount, date = b.date ? needDate(b.date) : old.date;
    const method = b.method || old.method;
    const collector = b.collector || (b.receivedBy ? `p:${Number(b.receivedBy)}` : (old.collector || `p:${old.received_by}`));
    const col = app.collectorOf(collector);
    const oldAcc = receiptAcc(old);
    const newAcc = b.destAcc ? (b.destAcc === 'with' ? col.acc : app.moneyAcc(b.destAcc, 'איפה הכסף עכשיו')) : b.dest ? (b.dest === 'held' ? col.acc : 'cash') : (collector === (old.collector || `p:${old.received_by}`) ? oldAcc : (old.dest === 'held' || old.dest === 'other' ? col.acc : 'cash'));
    const customerId = b.customerId ? Number(b.customerId) : old.customer_id;
    const cu = db.prepare('SELECT * FROM customers WHERE id=? AND deleted_at IS NULL').get(customerId); if (!cu) throw err(400, 'הלקוח לא נמצא');
    if (amount === old.amount && date === old.date && method === old.method && col.key === (old.collector || `p:${old.received_by}`) && newAcc === oldAcc && customerId === old.customer_id && (b.note ?? old.note) === old.note) throw err(400, 'לא שונה דבר בתשלום');
    // הכסף: המקור יוצא מהחשבון שאליו נכנס, והמתוקן נכנס לחשבון החדש. בודקים רק את מה שבאמת יוצא.
    const out = oldAcc === newAcc ? old.amount - amount : old.amount;
    if (out > 0 && bal(oldAcc) < out) throw err(409, `אי אפשר לתקן: אין מספיק כסף ב${srcName(oldAcc)} (יש ${ils(bal(oldAcc))}, נדרש ${ils(out)}). אם הכסף הועבר, בטל קודם את ההעברה.`);
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    db.prepare('UPDATE receipts SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), `תוקן: ${why}`, old.id);
    const oldDoc = db.prepare('SELECT id FROM receipt_docs WHERE receipt_id=?').get(old.id);
    const x = recordReceipt(c, { customerId, date, amount, method, collector: col.key, destAcc: newAcc, note: b.note ?? old.note, attachment: b.attachment ?? old.attachment, corrects: { no: oldDoc?.id || null, reason: why } });
    db.prepare('UPDATE receipts SET replaces=? WHERE id=?').run(old.id, x.id);
    db.prepare('UPDATE receipts SET replaced_by=? WHERE id=?').run(x.id, old.id);
    db.prepare("UPDATE receipt_docs SET status='voided', voided_at=?, void_reason=? WHERE receipt_id=?").run(Date.now(), `בוטלה והוחלפה בקבלה מתקנת מס׳ ${x.docNo}. סיבה: ${why}`, old.id);
    const changes = [];
    if (amount !== old.amount) changes.push({ label: 'סכום התשלום', from: ils(old.amount), to: ils(amount) });
    if (date !== old.date) changes.push({ label: 'תאריך התשלום', from: dmy(old.date), to: dmy(date) });
    if (method !== old.method) changes.push({ label: 'אמצעי תשלום', from: old.method, to: method });
    if (customerId !== old.customer_id) changes.push({ label: 'הלקוח', from: db.prepare('SELECT name FROM customers WHERE id=?').get(old.customer_id)?.name, to: cu.name });
    const oldCol = app.collectorOf(old.collector || `p:${old.received_by}`);
    if (col.key !== oldCol.key || newAcc !== oldAcc) changes.push({ label: 'מי קיבל / איפה הכסף', from: `${oldCol.name} · ${app.accName(oldAcc)}`, to: `${col.name} · ${app.accName(newAcc)}` });
    c.audit({ action: 'תיקון תשלום מלקוח (קבלה מתקנת)', entity: 'receipt', id: old.id, customerId: old.customer_id, link: `#/receipt/${x.id}`, before: old, after: { replacedBy: x.id, amount, date, method, customerId, collector: col.key, dest: newAcc, receiptNo: x.docNo, reason: why } });
    c.event({ short: `${who(c)} תיקן תשלום`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') + `\nהקבלה המקורית מס׳ ${oldDoc?.id || '—'} בוטלה והופקה קבלה מתקנת מס׳ ${x.docNo}. סיבה: ${why}`, changes, link: `#/customer/${customerId}` });
    return { ok: true, id: x.id, docNo: x.docNo, replaced: old.id };
  }));

  // תשלום לשותף (החזר הוצאה / החזר השקעה / משיכת רווח): ביטול המקור ורישום מתוקן
  r.post('/api/payouts/:id/correct', act({}, (c) => {
    const old = db.prepare('SELECT * FROM payouts WHERE id=?').get(Number(c.params.id));
    if (!old) throw err(404, 'התשלום לא נמצא'); if (old.voided_at) throw err(409, 'התשלום כבר בוטל או תוקן');
    if (old.routing_line_id) throw err(409, 'התשלום נוצר מניתוב כספים. לתיקון יש לבטל את הניתוב (תנועת תיקון) ולנתב מחדש.');
    const why = reason(c.body), b = c.body;
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    db.prepare('UPDATE payouts SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), `תוקן: ${why}`, old.id);
    const x = app.recordPayout(c, { kind: b.kind || old.kind, partnerId: b.partnerId || old.partner_id, amount: b.amount ?? old.amount / 100, date: b.date || old.date, source: b.source || old.source, note: b.note ?? old.note, distributionId: old.distribution_id, attachment: old.attachment });
    db.prepare('UPDATE payouts SET replaces=? WHERE id=?').run(old.id, x.id);
    const changes = [];
    if (x.amount !== old.amount) changes.push({ label: 'סכום', from: ils(old.amount), to: ils(x.amount) });
    if ((b.date || old.date) !== old.date) changes.push({ label: 'תאריך', from: dmy(old.date), to: dmy(b.date) });
    if (x.src !== old.source) changes.push({ label: 'מקור הכסף', from: srcName(old.source), to: srcName(x.src) });
    c.audit({ action: `תיקון ${KIND_OUT[old.kind]}`, entity: 'payout', id: old.id, before: old, after: { replacedBy: x.id, amount: x.amount, reason: why } });
    c.event({ short: `${who(c)} תיקן ${KIND_OUT[old.kind]}`, detail: (changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') || 'פרטי התשלום עודכנו') + `\nסיבה: ${why}`, changes, link: '#/partners' });
    return { ok: true, id: x.id };
  }));

  // העברה לקופה (כסף שהיה אצל שותף): ביטול המקור ורישום מתוקן
  r.post('/api/transfers/:id/correct', act({}, (c) => {
    const old = db.prepare('SELECT * FROM transfers WHERE id=?').get(Number(c.params.id));
    if (!old) throw err(404, 'ההעברה לא נמצאה'); if (old.voided_at) throw err(409, 'ההעברה כבר בוטלה או תוקנה');
    const why = reason(c.body), b = c.body;
    const pr = partner(b.partnerId || old.partner_id), amount = b.amount !== undefined ? amountPos(b.amount) : old.amount, date = b.date ? needDate(b.date) : old.date;
    if (bal('cash') < old.amount) throw err(409, 'אין מספיק כסף בקופה כדי לבטל את ההעברה המקורית');
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    db.prepare('UPDATE transfers SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), `תוקן: ${why}`, old.id);
    assertFunds(`held:${pr.id}`, amount);
    const id = Number(db.prepare('INSERT INTO transfers(partner_id,date,amount,note,replaces,created_by,created_at) VALUES(?,?,?,?,?,?,?)').run(pr.id, date, amount, clean(b.note ?? old.note), old.id, by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'transfer', date, memo: `העברה מ${pr.name} לקופה (מתוקן)`, refType: 'transfer', refId: id, lines: [['cash', amount], [`held:${pr.id}`, -amount]], by: by(c) });
    db.prepare('UPDATE transfers SET txn_id=? WHERE id=?').run(txn, id);
    const changes = [];
    if (amount !== old.amount) changes.push({ label: 'סכום ההעברה', from: ils(old.amount), to: ils(amount) });
    if (date !== old.date) changes.push({ label: 'תאריך', from: dmy(old.date), to: dmy(date) });
    if (pr.id !== old.partner_id) changes.push({ label: 'השותף', from: pname(old.partner_id), to: pr.name });
    c.audit({ action: 'תיקון העברה לקופה', entity: 'transfer', id: old.id, before: old, after: { replacedBy: id, amount, date, partner: pr.id, reason: why } });
    c.event({ short: `${who(c)} תיקן העברה לקופה`, detail: (changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') || 'פרטי ההעברה עודכנו') + `\nסיבה: ${why}`, changes, link: '#/partners' });
    return { ok: true, id };
  }));
  r.get('/api/transfers', () => db.prepare('SELECT * FROM transfers ORDER BY date DESC, id DESC').all().map(t => ({ ...t, partnerName: pname(t.partner_id) })));

  // ---------- הוצאות ----------
  // מי נושא בעלות: העסק (ברירת מחדל) / הלקוח / חלוקה. החלק של הלקוח נרשם כחיוב בעסקה (חוב הלקוח גדל) — פעם אחת, בתנועה נפרדת.
  const BEARER = { business: 'על חשבון העסק', customer: 'על חשבון הלקוח', split: 'חלוקה בין העסק ללקוח' };
  const bearerOf = (e) => !e.charge_amount ? 'business' : e.charge_amount >= e.amount ? 'customer' : 'split';
  const saleLabel = (sid) => { if (!sid) return ''; const s = db.prepare('SELECT s.date, s.qty, p.name FROM sales s LEFT JOIN products p ON p.id=s.product_id WHERE s.id=?').get(sid); return s ? `${dmy(s.date)} · ${s.name || ''} · ${s.qty} יח׳` : ''; };
  const expView = (e) => ({ ...e, chargeAmount: e.charge_amount || 0, businessAmount: e.amount - (e.charge_amount || 0), bearer: bearerOf(e), bearerLabel: BEARER[bearerOf(e)],
    paidByName: pname(e.paid_by), customerName: e.customer_id ? db.prepare('SELECT name FROM customers WHERE id=?').get(e.customer_id)?.name : '', saleLabel: saleLabel(e.sale_id),
    holderName: e.holder_id && app.hname ? app.hname(e.holder_id) : '',
    sourceName: e.source === 'cash' ? 'קופת העסק' : e.source === 'pocket' ? `מכיסו של ${pname(e.paid_by)}` : e.source === 'hold' ? `מכספי העסק אצל ${app.hname ? app.hname(e.holder_id) : ''}` : `מכספי העסק אצל ${pname(e.paid_by)}` });
  app.expView = expView;
  // סטטוס החזר להוצאות ששותף שילם מכיסו: ההחזרים שבוצעו לשותף מכסים את ההתחייבויות לפי הסדר (הוותיקה קודם)
  function reimbMap() {
    const m = new Map();
    // החזרים לפי קטגוריה (מנגנון הניתוב): החזר עם קטגוריה מכסה את אותה קטגוריה; החזר כללי — מהוותיק לחדש
    if (app.pocketOf) {
      for (const p of db.prepare('SELECT id FROM partners').all()) for (const i of app.pocketOf(p.id).items) if (i.refType === 'expense') m.set(i.refId, { reimbursed: i.reimbursed, left: i.left });
      return m;
    }
    for (const p of db.prepare('SELECT id FROM partners').all()) {
      const rows = db.prepare(`SELECT t.id, t.date, t.ref_type, t.ref_id, e.amount FROM entries e JOIN txns t ON t.id=e.txn_id
        WHERE e.account=? AND t.reverses IS NULL AND NOT EXISTS (SELECT 1 FROM txns x WHERE x.reverses=t.id) ORDER BY t.date, t.id`).all(`pay:${p.id}`);
      let pool = rows.filter(x => x.amount > 0).reduce((a, x) => a + x.amount, 0);
      for (const x of rows.filter(z => z.amount < 0)) {
        const owe = -x.amount, got = Math.min(owe, Math.max(pool, 0)); pool -= got;
        if (x.ref_type === 'expense') m.set(x.ref_id, { reimbursed: got, left: owe - got });
      }
    }
    return m;
  }
  // סינון: תאריכים, לקוח, עסקה, שותף ששילם, סוג, סכום, אמצעי תשלום, מצב החזר, חיפוש חופשי
  function listExpenses(q) {
    const g = (k) => String(q.get(k) || '').trim();
    const cond = [], args = [];
    if (g('from')) { cond.push('date>=?'); args.push(g('from')); }
    if (g('to')) { cond.push('date<=?'); args.push(g('to')); }
    if (g('customer')) { cond.push('customer_id=?'); args.push(Number(g('customer'))); }
    if (g('sale')) { cond.push('sale_id=?'); args.push(Number(g('sale'))); }
    if (g('partner')) { cond.push("paid_by=? AND source<>'cash'"); args.push(Number(g('partner'))); }
    if (g('source')) { cond.push('source=?'); args.push(g('source')); }
    if (g('category')) { cond.push('category=?'); args.push(g('category')); }
    if (g('method')) { cond.push('method=?'); args.push(g('method')); }
    if (g('min')) { cond.push('amount>=?'); args.push(toAg(g('min'))); }
    if (g('max')) { cond.push('amount<=?'); args.push(toAg(g('max'))); }
    if (g('link') === 'general') cond.push('customer_id IS NULL');
    if (g('link') === 'customer') cond.push('customer_id IS NOT NULL');
    if (g('voided') !== '1' && g('voided') !== 'all') cond.push('voided_at IS NULL');
    if (g('voided') === '1') cond.push('voided_at IS NOT NULL');
    const RM = reimbMap();
    let rows = db.prepare(`SELECT * FROM expenses ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY date DESC, COALESCE(time,'') DESC, id DESC`).all(...args).map(e => {
      const v = expView(e);
      if (e.source === 'pocket' && !e.voided_at) { const s = RM.get(e.id) || { reimbursed: 0, left: e.amount }; v.reimbursed = s.reimbursed; v.reimbLeft = s.left; v.reimbStatus = s.left <= 0 ? 'done' : s.reimbursed > 0 ? 'partial' : 'open'; }
      return v;
    });
    const rs = g('reimb');
    if (rs === 'open') rows = rows.filter(e => e.reimbStatus === 'open' || e.reimbStatus === 'partial');
    if (rs === 'done') rows = rows.filter(e => e.reimbStatus === 'done');
    const t = g('q');
    if (t) rows = rows.filter(e => [e.category, e.description, e.payee, e.customerName, e.paidByName, e.method].some(x => String(x || '').includes(t)));
    return rows;
  }
  app.listExpenses = listExpenses;
  r.get('/api/expenses', (c) => listExpenses(c.q));

  // סוגי הוצאה: רשימה מוכנה + קטגוריות שנשמרו + סוגים שכבר נרשמו
  const EXP_TYPES = ['משלוח / שליח', 'הובלה', 'דלק', 'נסיעות', 'אריזה', 'עמלת מכירה', 'עמלת סליקה', 'אחסנה', 'תיקונים', 'הוצאה אחרת'];
  const savedCats = () => (app.kvGet('settings') || {}).categories || [];
  function rememberCategory(cat) {
    if (!cat || EXP_TYPES.includes(cat)) return;
    const st = app.kvGet('settings') || {}; const list = st.categories || [];
    if (list.includes(cat)) return;
    app.kvSet('settings', { ...st, categories: [...list, cat].slice(-100) });
  }
  function expLines(e) {
    const cat = clean(e.category, 40) || 'הוצאה אחרת';
    const src = e.source === 'pocket' ? `pay:${e.paid_by}` : e.source === 'held' ? `held:${e.paid_by}` : e.source === 'hold' ? `hold:${e.holder_id}` : 'cash';
    return { cat, src, lines: [[`exp:${cat}`, e.amount], [src, -e.amount]] };
  }
  // שיוך הוצאה: כללית / ללקוח בלבד / לעסקה מסוימת של הלקוח
  function linkOf(b, old = {}) {
    const saleId = b.saleId !== undefined ? (Number(b.saleId) || null) : (old.sale_id ?? null);
    let customerId = b.customerId !== undefined ? (Number(b.customerId) || null) : (b.saleId !== undefined ? null : (old.customer_id ?? null));
    if (saleId) {
      const sl = db.prepare('SELECT id, customer_id FROM sales WHERE id=?').get(saleId); if (!sl) throw err(400, 'העסקה שנבחרה לא נמצאה');
      if (customerId && customerId !== sl.customer_id) throw err(400, 'העסקה שנבחרה שייכת ללקוח אחר');
      customerId = sl.customer_id;
    } else if (customerId && !db.prepare('SELECT 1 FROM customers WHERE id=?').get(customerId)) throw err(400, 'הלקוח לא נמצא');
    return { sale_id: saleId, customer_id: customerId };
  }
  const nowTime = () => hhmm(Date.now());
  function expInput(b, old = {}) {
    const date = dateOr(b.date ?? old.date);
    let time = b.time !== undefined ? String(b.time || '').trim() : (old.time ?? (date === today() ? nowTime() : null));
    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw err(400, 'שעה לא תקינה');
    const e = {
      date, time: time || null, amount: b.amount !== undefined ? amountPos(b.amount, 'סכום ההוצאה') : old.amount, category: clean(b.category ?? old.category, 40),
      description: clean(b.description ?? b.note ?? old.description), source: ['cash', 'pocket', 'held', 'hold'].includes(b.source ?? old.source) ? (b.source ?? old.source) : 'cash',
      holder_id: Number(b.holderId ?? old.holder_id) || null,
      paid_by: Number(b.paidBy ?? old.paid_by) || null, attachment: b.attachment !== undefined ? attachment(b.attachment) : (old.attachment ?? null),
      payee: clean(b.payee ?? old.payee, 80) || null, method: clean(b.method ?? old.method, 30) || null,
    };
    if (!e.category) throw err(400, 'יש לבחור או להקליד סוג הוצאה');
    Object.assign(e, linkOf(b, old));
    // hold = שולם מכספי העסק שאצל עובד / שליח (למשל: השליח לקח את דמי המשלוח מתוך הגבייה)
    if (e.source === 'hold') { if (!e.holder_id) throw err(400, 'יש לבחור אצל מי היה הכסף'); app.holder(e.holder_id); } else e.holder_id = null;
    if (e.source !== 'cash' && e.source !== 'hold' && !e.paid_by) throw err(400, 'יש לבחור איזה שותף שילם');
    if (e.paid_by) partner(e.paid_by);
    if (e.source === 'cash') e.paid_by = e.paid_by || null;
    // מי נושא בעלות (ברירת מחדל: העסק). תאימות לאחור: chargeCustomer=true = כל הסכום על הלקוח
    const bearer = b.bearer ?? (b.chargeCustomer !== undefined ? (b.chargeCustomer ? 'customer' : 'business') : old.id ? bearerOf(old) : 'business');
    if (!BEARER[bearer]) throw err(400, 'בחירה לא תקינה: מי נושא בעלות ההוצאה');
    e.charge_amount = bearer === 'customer' ? e.amount : bearer === 'split' ? toAg(b.chargeAmount ?? (old.charge_amount / 100)) : 0;
    if (bearer === 'split' && (e.charge_amount <= 0 || e.charge_amount >= e.amount)) throw err(400, 'בחלוקה: החלק של הלקוח צריך להיות גדול מאפס וקטן מסכום ההוצאה');
    if (e.charge_amount && !e.sale_id) throw err(400, 'חיוב הלקוח אפשרי רק בהוצאה שמשויכת לעסקה מסוימת');
    return e;
  }
  // חיוב הלקוח: תשלום נוסף בלוח של העסקה + תנועה (חוב לקוח מול הכנסה). ההוצאה עצמה נשארת הוצאה מלאה — כך אין ספירה כפולה.
  function postCharge(c, e, id, cat) {
    const seq = db.prepare('SELECT COALESCE(MAX(seq),0)+1 n FROM installments WHERE sale_id=?').get(e.sale_id).n;
    const inst = Number(db.prepare('INSERT INTO installments(sale_id,seq,due_date,amount,is_down) VALUES(?,?,?,?,0)').run(e.sale_id, seq, e.date, e.charge_amount).lastInsertRowid);
    const ct = ledger.post({ kind: 'charge', date: e.date, memo: `חיוב הלקוח: ${cat}`, refType: 'expense', refId: id, lines: [['ar', e.charge_amount], ['rev', -e.charge_amount]], by: by(c) });
    return { inst, ct };
  }
  function postExpense(c, e, id, memoTail = '') {
    const { cat, src, lines } = expLines(e);
    assertExpFunds(e, src, cat);
    const txn = ledger.post({ kind: 'expense', date: e.date, memo: `${cat}${e.description ? ': ' + e.description : ''}${memoTail}`, refType: 'expense', refId: id, lines, by: by(c) });
    let ch = { inst: null, ct: null };
    if (e.charge_amount) ch = postCharge(c, e, id, cat);
    db.prepare('UPDATE expenses SET txn_id=?, charge=?, charge_amount=?, charge_txn_id=?, charge_inst_id=? WHERE id=?').run(txn, e.charge_amount ? 1 : 0, e.charge_amount, ch.ct, ch.inst, id);
    return ch;
  }
  const expDesc = (e, v) => `${e.category}${e.description ? ' — ' + e.description : ''}, ${ils(e.amount)}, ${dmy(e.date)}${e.time ? ' ' + e.time : ''}, ${v.sourceName}${e.payee ? `, שולם ל${e.payee}` : ''}`;
  // יצירת הוצאה (משמש גם הוספה מתוך מכירה חדשה). quiet = בלי התראה נפרדת (נכללת בהתראת המכירה)
  function createExpense(c, b, { quiet = false } = {}) {
    const e = expInput(b);
    const id = Number(db.prepare('INSERT INTO expenses(date,time,amount,category,description,paid_by,source,attachment,payee,method,created_by,created_at,sale_id,customer_id,charge,charge_amount,holder_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(e.date, e.time, e.amount, e.category, e.description, e.paid_by, e.source, e.attachment, e.payee, e.method, by(c), Date.now(), e.sale_id, e.customer_id, e.charge_amount ? 1 : 0, e.charge_amount, e.holder_id).lastInsertRowid);
    const ch = postExpense(c, e, id);
    if (b.saveCategory !== false) rememberCategory(e.category);
    c.audit({ action: 'הוספת הוצאה', entity: 'expense', id, customerId: e.customer_id, after: { ...e, bearer: BEARER[bearerOf(e)] } });
    const v = expView({ ...e, id });
    if (!quiet) c.event({ short: `${who(c)} הוסיף הוצאה`, detail: `הוצאה חדשה: ${expDesc(e, v)}${e.sale_id ? `. קושרה לעסקה של ${v.customerName}` : e.customer_id ? `. קושרה ללקוח ${v.customerName}` : ''}${e.charge_amount ? `. הלקוח חויב ב־${ils(e.charge_amount)}` : ''}`, link: e.customer_id ? `#/customer/${e.customer_id}` : `#/expenses?id=${id}` });
    return { id, e, v, inst: ch.inst };
  }
  app.createExpense = createExpense;
  r.post('/api/expenses', act({}, (c) => ({ id: createExpense(c, c.body).id })));
  r.post('/api/expenses/:id/edit', act({}, (c) => {
    const old = db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(c.params.id)); if (!old || old.voided_at) throw err(404, 'ההוצאה לא נמצאה');
    if (c.body.version && Number(c.body.version) !== old.version) throw err(409, 'ההוצאה עודכנה בינתיים על ידי משתמש אחר. רענן ונסה שוב.');
    const why = clean(c.body.reason, 300) || 'עדכון פרטי ההוצאה';
    const e = expInput(c.body, old);
    // חיוב הלקוח: אם השתנה — בודקים שלא נגבה יותר מהחיוב החדש, מבטלים את החיוב הקודם ורושמים מחדש (פעם אחת)
    const chargeChanged = (old.charge_amount || 0) !== e.charge_amount || (old.charge_amount && (e.sale_id !== old.sale_id || e.date !== old.date || e.category !== old.category));
    let inst = old.charge_inst_id ? instRows(old.sale_id).find(z => z.id === old.charge_inst_id) : null;
    if (chargeChanged && inst && inst.paid > 0) {
      if (e.sale_id !== old.sale_id) throw err(409, 'הלקוח כבר שילם על החיוב בהוצאה הזו — אי אפשר להעביר אותה לעסקה אחרת. בטל קודם את התקבול.');
      if (e.charge_amount < inst.paid) throw err(409, `הלקוח כבר שילם ${ils(inst.paid)} על החיוב בהוצאה הזו — החיוב החדש לא יכול להיות קטן מזה`);
    }
    ledger.reverse(old.txn_id, { by: by(c), reason: why });
    const { src, lines, cat } = expLines(e);
    assertExpFunds(e, src, cat);
    const txn = ledger.post({ kind: 'expense', date: e.date, memo: `${cat}${e.description ? ': ' + e.description : ''} (מתוקן)`, refType: 'expense', refId: old.id, lines, by: by(c), reason: why });
    let chargeTxn = old.charge_txn_id, instId = old.charge_inst_id;
    if (chargeChanged) {
      if (old.charge_txn_id) ledger.reverse(old.charge_txn_id, { by: by(c), reason: why });
      chargeTxn = null;
      if (e.charge_amount && inst && e.sale_id === old.sale_id) {
        db.prepare('UPDATE installments SET amount=?, due_date=? WHERE id=?').run(e.charge_amount, inst.paid > 0 ? inst.due_date : e.date, inst.id);
        chargeTxn = ledger.post({ kind: 'charge', date: e.date, memo: `חיוב הלקוח: ${cat} (מתוקן)`, refType: 'expense', refId: old.id, lines: [['ar', e.charge_amount], ['rev', -e.charge_amount]], by: by(c), reason: why });
      } else {
        if (inst) db.prepare('DELETE FROM installments WHERE id=?').run(inst.id);
        instId = null;
        if (e.charge_amount) { const ch = postCharge(c, e, old.id, cat); chargeTxn = ch.ct; instId = ch.inst; }
      }
    }
    db.prepare('UPDATE expenses SET date=?, time=?, amount=?, category=?, description=?, paid_by=?, source=?, attachment=?, payee=?, method=?, txn_id=?, sale_id=?, customer_id=?, charge=?, charge_amount=?, charge_txn_id=?, charge_inst_id=?, holder_id=?, version=version+1 WHERE id=?')
      .run(e.date, e.time, e.amount, e.category, e.description, e.paid_by, e.source, e.attachment, e.payee, e.method, txn, e.sale_id, e.customer_id, e.charge_amount ? 1 : 0, e.charge_amount, chargeTxn, instId, e.holder_id, old.id);
    if (c.body.saveCategory !== false) rememberCategory(e.category);
    const ov = expView(old), nv = expView({ ...old, ...e });
    const changes = [];
    if (e.amount !== old.amount) changes.push({ label: 'סכום הוצאה', from: ils(old.amount), to: ils(e.amount) });
    if (e.date !== old.date || (e.time || '') !== (old.time || '')) changes.push({ label: 'מועד ההוצאה', from: `${dmy(old.date)} ${old.time || ''}`.trim(), to: `${dmy(e.date)} ${e.time || ''}`.trim() });
    if (e.category !== old.category) changes.push({ label: 'סוג הוצאה', from: old.category, to: e.category });
    if (e.description !== old.description) changes.push({ label: 'הערות', from: old.description || '—', to: e.description || '—' });
    if (ov.sourceName !== nv.sourceName) changes.push({ label: 'מי שילם', from: ov.sourceName, to: nv.sourceName });
    if ((e.payee || '') !== (old.payee || '')) changes.push({ label: 'למי שולם', from: old.payee || '—', to: e.payee || '—' });
    if ((e.method || '') !== (old.method || '')) changes.push({ label: 'אמצעי תשלום', from: old.method || '—', to: e.method || '—' });
    if (e.charge_amount !== (old.charge_amount || 0)) changes.push({ label: 'החלק של הלקוח', from: ils(old.charge_amount || 0), to: ils(e.charge_amount) });
    if (e.sale_id !== old.sale_id || e.customer_id !== old.customer_id) changes.push({ label: 'שיוך', from: ov.saleLabel || ov.customerName || 'כללית', to: nv.saleLabel || nv.customerName || 'כללית' });
    if ((e.attachment || null) !== (old.attachment || null)) changes.push({ label: 'אסמכתה', from: old.attachment ? 'קיימת' : '—', to: e.attachment ? 'עודכנה' : 'הוסרה' });
    c.audit({ action: 'עריכת הוצאה', entity: 'expense', id: old.id, customerId: e.customer_id || old.customer_id, before: old, after: { ...e, reason: why } });
    c.event({ short: `${who(c)} עדכן הוצאה`, detail: (changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n') || 'פרטי ההוצאה עודכנו') + `\nסיבה: ${why}`, changes, link: e.customer_id ? `#/customer/${e.customer_id}` : `#/expenses?id=${old.id}` });
    return { ok: true };
  }));
  // שחזור הוצאה שבוטלה: נרשמת מחדש באותם פרטים (כולל חיוב הלקוח). שמור למנהל הראשי.
  function restoreExpense(c, id) {
    const x = db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(id)); if (!x) throw err(404, 'ההוצאה לא נמצאה');
    if (!x.voided_at) throw err(409, 'ההוצאה כבר פעילה');
    if (x.sale_id && !db.prepare('SELECT 1 FROM sales WHERE id=?').get(x.sale_id)) throw err(409, 'העסקה של ההוצאה כבר לא קיימת');
    postExpense(c, x, x.id, ' (שוחזר)');
    db.prepare('UPDATE expenses SET voided_at=NULL, void_reason=NULL, version=version+1 WHERE id=?').run(x.id);
    c.audit({ action: 'שחזור הוצאה', entity: 'expense', id: x.id, customerId: x.customer_id, before: { voided: true, reason: x.void_reason }, after: { restored: true } });
    return `${x.category} ${ils(x.amount)} (${dmy(x.date)})`;
  }
  app.restoreExpense = restoreExpense;
  r.post('/api/expenses/:id/restore', act({ owner: true }, (c) => {
    const label = restoreExpense(c, c.params.id);
    db.prepare("UPDATE recycle_bin SET restored_at=?, restored_by=?, restored_name=? WHERE entity='expense' AND entity_id=? AND restored_at IS NULL AND purged_at IS NULL").run(Date.now(), c.user.id, c.user.name, Number(c.params.id));
    const x = db.prepare('SELECT customer_id FROM expenses WHERE id=?').get(Number(c.params.id));
    c.event({ short: `${who(c)} שחזר הוצאה`, detail: `שוחזרה הוצאה שבוטלה: ${label}`, link: x.customer_id ? `#/customer/${x.customer_id}` : `#/expenses?id=${c.params.id}` });
    return { ok: true };
  }));

  // התחשבנות הוצאות לתקופה: מי שילם מכיסו, כמה הוחזר, יתרה, סך ההוצאות, הרווח לחלוקה וחלקו של כל שותף
  r.get('/api/expenses/settlement', (c) => {
    const st = app.kvGet('settings') || {};
    let from = c.q.get('from'), to = c.q.get('to');
    if (!from || !to) { const p = periodOf(today(), st.periodType || 'week', st.weekStart || 0); from = p.start; to = p.end; }
    needDate(from); needDate(to); if (from > to) throw err(400, 'טווח תאריכים לא תקין');
    const rep = app.periodReport(from, to);
    const Bp = ledger.balances({ from, to });
    const pcts = app.pctsAt(from);
    const exRows = db.prepare('SELECT * FROM expenses WHERE voided_at IS NULL AND date BETWEEN ? AND ?').all(from, to);
    const charged = exRows.reduce((a, e) => a + (e.charge_amount || 0), 0);
    const byCat = {}; for (const e of exRows) byCat[e.category] = (byCat[e.category] || 0) + e.amount;
    const partnersRows = rep.partners.map(p => ({ id: p.id, name: p.name, pct: Number(pcts[p.id] ?? p.profitPct),
      pocketPeriod: -Bp.k(`pay:${p.id}`, 'expense'), reimbursedPeriod: Bp.k(`pay:${p.id}`, 'reimburse'), due: p.expenseDue,
      share: Math.round(rep.profit * Number(pcts[p.id] ?? p.profitPct) / 100) }));
    return { from, to, sales: rep.sales, cogs: rep.cogs, gross: rep.sales - rep.cogs, expenses: rep.expenses, charged, businessBorne: rep.expenses - charged,
      fromCash: exRows.filter(e => e.source !== 'pocket').reduce((a, e) => a + e.amount, 0), fromPocket: exRows.filter(e => e.source === 'pocket').reduce((a, e) => a + e.amount, 0),
      profit: rep.profit, byCategory: Object.entries(byCat).map(([k, v]) => ({ category: k, amount: v })).sort((a, b) => b.amount - a.amount), partners: partnersRows };
  });
  // ייצוא לאקסל (CSV) לפי אותו סינון
  r.get('/api/expenses.csv', (c) => {
    if (!app.hasAccess(c.user, 'export', { from: c.q.get('from') || '0000-00-00', to: c.q.get('to') || '9999-12-31' })) throw err(403, 'ייצוא נתונים מרוכז דורש אישור של המנהל הראשי.', { needAccess: true, resource: 'export' });
    app.auditPlain(c, 'ייצוא הוצאות לאקסל', { entity: 'export', after: Object.fromEntries(c.q) });
    const rows = listExpenses(c.q);
    const cell = (v) => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const RS = { done: 'הוחזר', partial: 'הוחזר חלקית', open: 'טרם הוחזר' };
    const head = ['תאריך', 'שעה', 'סוג הוצאה', 'סכום (₪)', 'על חשבון הלקוח (₪)', 'על חשבון העסק (₪)', 'מי שילם', 'שולם ל', 'אמצעי תשלום', 'לקוח', 'עסקה', 'הערות', 'החזר לשותף', 'מצב'];
    const lines = [head, ...rows.map(e => [dmy(e.date), e.time || '', e.category, (e.amount / 100).toFixed(2), (e.chargeAmount / 100).toFixed(2), (e.businessAmount / 100).toFixed(2), e.sourceName, e.payee || '', e.method || '',
      e.customerName || '', e.saleLabel || '', e.description || '', e.reimbStatus ? RS[e.reimbStatus] : '', e.voided_at ? 'בוטלה' : ''])];
    const buf = Buffer.from('﻿' + lines.map(l => l.map(cell).join(',')).join('\r\n'), 'utf8');
    return { __raw: (res, headers) => { headers('text/csv; charset=utf-8'); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('Content-Disposition', `attachment; filename="expenses-${today()}.csv"`); res.writeHead(200); res.end(buf); } };
  });

  r.get('/api/expenses/:id', (c) => { const e = db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(c.params.id)); if (!e) throw err(404, 'ההוצאה לא נמצאה'); return expView(e); });

  // שיוך בדיעבד של הוצאה קיימת ללקוח/עסקה: משנה רק את רווחיות הלקוח. הסכום, המקור והקופה לא משתנים.
  r.post('/api/expenses/:id/link', act({}, (c) => {
    const old = db.prepare('SELECT * FROM expenses WHERE id=?').get(Number(c.params.id)); if (!old || old.voided_at) throw err(404, 'ההוצאה לא נמצאה');
    if (old.charge) throw err(409, 'הלקוח חויב בהוצאה הזו — אי אפשר להעביר אותה לעסקה אחרת. בטל ורשום מחדש.');
    const ln = linkOf({ saleId: c.body.saleId ?? null, customerId: c.body.customerId ?? null });
    if (ln.sale_id === old.sale_id && ln.customer_id === old.customer_id) return { ok: true };
    db.prepare('UPDATE expenses SET sale_id=?, customer_id=?, version=version+1 WHERE id=?').run(ln.sale_id, ln.customer_id, old.id);
    const desc = (x) => x.sale_id ? `עסקה מ־${dmy(db.prepare('SELECT date FROM sales WHERE id=?').get(x.sale_id).date)} של ${db.prepare('SELECT name FROM customers WHERE id=?').get(x.customer_id).name}` : x.customer_id ? `הלקוח ${db.prepare('SELECT name FROM customers WHERE id=?').get(x.customer_id).name} (בלי עסקה)` : 'הוצאה כללית';
    c.audit({ action: 'שיוך הוצאה ללקוח/עסקה', entity: 'expense', id: old.id, customerId: ln.customer_id || old.customer_id, before: { saleId: old.sale_id, customerId: old.customer_id }, after: { saleId: ln.sale_id, customerId: ln.customer_id } });
    c.event({ short: `${who(c)} שייך הוצאה`, detail: `${old.category} ${ils(old.amount)}: שיוך עודכן מ־${desc(old)} ל־${desc(ln)}. הקופה וחוב הלקוח לא השתנו.`,
      changes: [{ label: 'שיוך ההוצאה', from: desc(old), to: desc(ln) }], link: ln.customer_id ? `#/customer/${ln.customer_id}` : `#/expenses?id=${old.id}` });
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
    // החזר השקעה רק מתוך מה שהתקבולים כבר החזירו (קודם מחזירים את עלות הסחורה מהתקבולים, ורק אז מחזירים לשותף)
    if (kind === 'capital_return' && app.capitalOf) {
      const cp = app.capitalOf(pr.id);
      if (cp && amount > cp.due) throw err(409, `החזר השקעה ל${pr.name}: מהתקבולים נצבר עד כה החזר של ${ils(cp.earmarked)} עבורו, ומתוכו הוחזרו ${ils(cp.returned)}. אפשר להחזיר עכשיו עד ${ils(cp.due)}. היתרה תשתחרר כשיתקבל עוד כסף מלקוחות.`, { due: cp.due });
    }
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

  r.get('/api/meta', () => {
    const used = db.prepare('SELECT category, COUNT(*) n FROM expenses WHERE voided_at IS NULL AND category IS NOT NULL GROUP BY category ORDER BY n DESC').all().map(x => x.category);
    return { methods: METHODS, holders: db.prepare('SELECT id, name, kind FROM holders WHERE active=1 ORDER BY id').all(), expenseTypes: EXP_TYPES, categories: [...new Set([...savedCats(), ...used])].filter(x => !EXP_TYPES.includes(x)), bearers: BEARER };
  });
  app.recordReceipt = recordReceipt;
  app.srcName = srcName; app.pname = pname; app.bal = bal; app.partner = partner;
  void need; void canWrite;
}

export const KIND_OUT = { reimburse: 'החזר הוצאה', capital_return: 'החזר השקעה', withdrawal: 'משיכת רווח' };

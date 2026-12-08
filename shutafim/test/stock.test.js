// מעקב מלאי לפי מקור: התרחיש מסעיף 6 מקצה לקצה, מכירה משני ספקים, החזרה חלקית, ספק, ספירה, פחת והסבת נתונים קודמים.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, secretOf, code } from './helpers.js';
import { todayIL } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
const today = todayIL();
let S, owner, P = {}, L = {}, prodId, pur1, pur2, saleDaniel, custDaniel;

async function boot(srv, name = 'רובי') {
  const c = client(srv.base);
  await c.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name, email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 150 });
  const t = await c.ok('POST', '/api/auth/totp/start');
  await c.ok('POST', '/api/auth/totp/confirm', { code: code(secretOf(t.secret)) });
  return c;
}
const text = (segs) => segs.map(s => s.t).join('');

before(async () => {
  S = await startServer(); owner = await boot(S);
  const me = await owner.ok('GET', '/api/me');
  for (const p of me.partners) P[p.name] = p.id;
  for (const l of await owner.ok('GET', '/api/locations')) L[l.partnerId] = l.id;
  prodId = (await owner.ok('GET', '/api/products'))[0].id;
});
after(() => S.server.close());

test('רכישה: חובה לבחור ספק; ספק חדש מתוך הטופס; שליחה כפולה נרשמת פעם אחת', async () => {
  const base = { productId: prodId, date: today, qty: 200, unitCost: 107, buyerId: P['רובי'], locationId: L[P['רובי']], docNo: 'חשבונית 77',
    funding: [{ source: 'partner', partnerId: P['רובי'], amount: 21400 }] };
  const no = await owner.post('/api/purchases', base);
  assert.equal(no.status, 400); assert.match(no.data.error, /ממי נרכש/);
  const body = { ...base, newSupplier: { name: 'ספק הצפון' } };
  const [a, b] = await Promise.all([owner.post('/api/purchases', body, { 'Idempotency-Key': 'buy-1' }), owner.post('/api/purchases', body, { 'Idempotency-Key': 'buy-1' })]);
  const ok = [a, b].filter(x => x.status === 200);
  assert.ok(ok.length >= 1);
  assert.equal(new Set(ok.map(x => x.data.id)).size, 1);
  pur1 = ok[0].data.id;
  assert.equal((await owner.ok('GET', '/api/purchases')).length, 1, 'לחיצה כפולה לא יוצרת רכישה שנייה');
  const sup = await owner.ok('GET', '/api/suppliers?q=' + encodeURIComponent('צפון'));
  assert.equal(sup.length, 1);
  const card = await owner.ok('GET', `/api/purchases/${pur1}`);
  assert.equal(card.supplier, 'ספק הצפון'); assert.equal(card.buyer, 'רובי'); assert.equal(card.location, 'רובי');
  assert.equal(card.total, ag(21400)); assert.equal(card.doc_no, 'חשבונית 77');
  assert.equal(card.funding[0].label, 'רובי שילם מכיסו (השקעה)');
});

test('העברת 120 יחידות לשותף ב׳; מסירה מעבר לזמין נחסמת גם במקביל; ביטול העברה מתועד', async () => {
  await owner.ok('POST', '/api/stock/transfer', { productId: prodId, fromLoc: L[P['רובי']], toLoc: L[P['שותף ב׳']], qty: 120, date: today });
  // אצל רובי נשארו 80: שתי העברות במקביל של 60 — רק אחת עוברת
  const [x, y] = await Promise.all([
    owner.post('/api/stock/transfer', { productId: prodId, fromLoc: L[P['רובי']], toLoc: L[P['שותף ב׳']], qty: 60 }),
    owner.post('/api/stock/transfer', { productId: prodId, fromLoc: L[P['רובי']], toLoc: L[P['שותף ב׳']], qty: 60 }),
  ]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const extra = (x.status === 200 ? x : y).data.id;
  assert.equal((await owner.post(`/api/stock/ops/${extra}/void`, {})).status, 400, 'ביטול דורש סיבה');
  await owner.ok('POST', `/api/stock/ops/${extra}/void`, { reason: 'נרשם בטעות' });
  const st = (await owner.ok('GET', '/api/stock'))[0];
  assert.equal(st.byLoc.find(l => l.partnerId === P['רובי']).qty, 80);
  assert.equal(st.byLoc.find(l => l.partnerId === P['שותף ב׳']).qty, 120);
  assert.equal(st.qty, 200, 'העברה לא משנה את הכמות הכוללת בעסק');
});

test('התרחיש המלא: מכירה, תשלום לשותף ב׳ ושליח מכיסו — כל הנתונים הנדרשים', async () => {
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'דניאל', phone: '054-1112222' }, productId: prodId, date: today, qty: 100, unitPrice: 150, sellerId: P['שותף ב׳'], payMode: 'credit', creditDays: 30 });
  saleDaniel = s.id; custDaniel = s.customerId;
  assert.equal(s.sale.fromName, 'שותף ב׳'); // ברירת מחדל: נמסר מהמלאי של השותף שמכר
  await owner.ok('POST', '/api/receipts', { customerId: custDaniel, date: today, amount: 5000, method: 'מזומן', receivedBy: P['שותף ב׳'], dest: 'held' });
  await owner.ok('POST', '/api/expenses', { date: today, amount: 75, category: 'שילוח', description: 'שליח ללקוח', source: 'pocket', paidBy: P['שותף ב׳'], saleId: saleDaniel });

  // מלאי: 80 אצל רובי, 20 אצל שותף ב׳, 100 יחידות בשווי 10,700 ₪
  const st = (await owner.ok('GET', '/api/stock'))[0];
  assert.equal(st.byLoc.find(l => l.partnerId === P['רובי']).qty, 80);
  assert.equal(st.byLoc.find(l => l.partnerId === P['שותף ב׳']).qty, 20);
  assert.equal(st.qty, 100); assert.equal(st.value, ag(10700));

  // כרטיס הרכישה: ספק, העברה לשותף ומכירה ללקוח
  const card = await owner.ok('GET', `/api/purchases/${pur1}`);
  const lines = card.timeline.filter(t => !t.reversal && !t.voided).map(t => text(t.segs));
  assert.ok(lines.some(l => l === '200 יחידות התקבלו מהספק ספק הצפון אל רובי'), lines.join('\n'));
  assert.ok(lines.some(l => l === '120 יחידות הועברו מרובי לשותף ב׳'), lines.join('\n'));
  assert.ok(lines.some(l => l === `100 יחידות נמכרו ללקוח דניאל מתוך רכישה ${pur1} · נמסרו משותף ב׳`), lines.join('\n'));
  const saleLine = card.timeline.find(t => /נמכרו/.test(text(t.segs)));
  assert.ok(saleLine.segs.some(sg => sg.href === `#/customer/${custDaniel}`), 'שם הלקוח לחיץ');
  assert.deepEqual(card.summary, { received: 200, sold: 100, returnedFromCustomers: 0, returnedToSupplier: 0, damaged: 0, missing: 0, countAdj: 0, voided: 0, transferred: 120, left: 100 });
  assert.deepEqual(card.byLoc.map(l => [l.name, l.qty]).sort(), [['רובי', 80], ['שותף ב׳', 20]]);

  // כרטיס הלקוח: סכומים ורכישת המקור
  const cu = await owner.ok('GET', `/api/customers/${custDaniel}`);
  const sl = cu.sales[0];
  assert.equal(sl.value, ag(15000)); assert.equal(cu.paid, ag(5000)); assert.equal(cu.open, ag(10000));
  assert.deepEqual(sl.sources.map(x => [x.purchaseId, x.qty, x.supplier]), [[pur1, 100, 'ספק הצפון']]);
  assert.equal(sl.cost, ag(10700)); assert.equal(sl.grossProfit, ag(4300)); assert.equal(sl.direct, ag(75)); assert.equal(sl.netProfit, ag(4225));
  assert.equal(sl.charges, 0, 'המשלוח לא נוסף לחוב הלקוח בלי בחירה מפורשת');

  // רווח: ההוצאה נספרת פעם אחת
  const d = await owner.ok('GET', `/api/dashboard?from=${today}&to=${today}`);
  assert.equal(d.sales, ag(15000)); assert.equal(d.cogs, ag(10700)); assert.equal(d.expenses, ag(75)); assert.equal(d.profit, ag(4225));
  assert.equal(d.collected, ag(5000)); assert.equal(d.ar, ag(10000)); assert.equal(d.units.left, 100);

  // כרטיסי השותפים: מי מימן, מי מחזיק את 5,000, מי זכאי ל־75
  const F = await owner.ok('GET', '/api/partners/full');
  const R = F.partners.find(p => p.id === P['רובי']), B = F.partners.find(p => p.id === P['שותף ב׳']);
  assert.equal(R.invested, ag(21400)); assert.equal(R.paidForStock, ag(21400)); assert.equal(R.stockUnits, 80); assert.equal(R.stockValue, ag(8560));
  assert.equal(B.held, ag(5000)); assert.equal(B.receivedFromCustomers, ag(5000)); assert.equal(B.expenseDue, ag(75)); assert.equal(B.pocketExpenses, ag(75));
  assert.equal(B.stockUnits, 20); assert.equal(B.stockValue, ag(2140));
  assert.deepEqual(F.settlement.map(x => [x.fromName, x.toName, x.amount]), [['שותף ב׳', 'קופת העסק', ag(4925)]]);
  assert.equal(F.settlement[0].alt.toName, 'רובי'); // אפשרות: החזר השקעה לרובי ישירות
  // הפירוט פותח את התנועות שמרכיבות את היתרה
  const dr = await owner.ok('GET', `/api/drill?key=settle:${P['שותף ב׳']}`);
  assert.equal(dr.total, -ag(4925));
  assert.equal((await owner.ok('GET', `/api/drill?key=received:${P['שותף ב׳']}`)).total, ag(5000));

  // החזר ההוצאה לשותף סוגר את ההתחשבנות עליה (מתוך הכסף שאצלו)
  await owner.ok('POST', '/api/payouts', { kind: 'reimburse', partnerId: P['שותף ב׳'], amount: 75, date: today, source: `held:${P['שותף ב׳']}` });
  const F2 = await owner.ok('GET', '/api/partners/full');
  assert.equal(F2.partners.find(p => p.id === P['שותף ב׳']).expenseDue, 0);
  assert.deepEqual(F2.settlement.map(x => [x.fromName, x.toName, x.amount]), [['שותף ב׳', 'קופת העסק', ag(4925)]]);
  assert.equal((await owner.ok('GET', `/api/dashboard?from=${today}&to=${today}`)).profit, ag(4225), 'ההחזר לא נספר כהוצאה נוספת');
});

test('חיוב הלקוח במשלוח רק בבחירה מפורשת', async () => {
  const e = await owner.ok('POST', '/api/expenses', { date: today, amount: 40, category: 'שילוח', source: 'pocket', paidBy: P['שותף ב׳'], saleId: saleDaniel, chargeCustomer: true });
  let cu = await owner.ok('GET', `/api/customers/${custDaniel}`);
  assert.equal(cu.open, ag(10040)); assert.equal(cu.sales[0].charges, ag(40)); assert.equal(cu.sales[0].netProfit, ag(4225));
  await owner.ok('POST', `/api/void/expenses/${e.id}`, { reason: 'בדיקה' });
  cu = await owner.ok('GET', `/api/customers/${custDaniel}`);
  assert.equal(cu.open, ag(10000)); assert.equal(cu.sales[0].netProfit, ag(4225));
});

test('מכירה משני ספקים והחזרה חלקית למיקום שנבחר — רכישת המקור נשמרת', async () => {
  // רכישה שנייה מספק אחר, ישירות לשותף ב׳, כולה ביתרה לתשלום לספק
  const r2 = await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק הדרום', phone: '03-5556666' }, productId: prodId, date: today, qty: 50, unitCost: 120, buyerId: P['שותף ב׳'], locationId: L[P['שותף ב׳']],
    funding: [{ source: 'supplier', amount: 6000 }] });
  pur2 = r2.id;
  // הצעת ברירת מחדל: הרכישה הוותיקה ביותר אצל השותף שמוסר
  const avail = await owner.ok('GET', `/api/stock/available?productId=${prodId}&locId=${L[P['שותף ב׳']]}`);
  assert.deepEqual(avail.map(a => [a.purchaseId, a.qty]), [[pur1, 20], [pur2, 50]]);
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'מיכל' }, productId: prodId, date: today, qty: 30, unitPrice: 160, sellerId: P['שותף ב׳'], payMode: 'credit', creditDays: 10 });
  assert.deepEqual(s.sale.sources.map(x => [x.purchaseId, x.qty]), [[pur1, 20], [pur2, 10]]);
  const cu = await owner.ok('GET', `/api/customers/${s.customerId}`);
  assert.equal(cu.sales.length, 1, 'הלקוח רואה עסקה אחת');
  // בחירה ידנית של רכישה שאין בה מספיק נחסמת
  assert.equal((await owner.post('/api/sales', { customerId: s.customerId, productId: prodId, date: today, qty: 5, unitPrice: 160, sellerId: P['שותף ב׳'], payMode: 'credit', creditDays: 10, lots: [{ purchaseId: pur1, qty: 5 }] })).status, 409);
  // החזרה חלקית: 15 יחידות חוזרות אל רובי
  const back = await owner.ok('POST', `/api/sales/${s.id}/return`, { qty: 15, date: today, toLoc: L[P['רובי']], reason: 'הלקוח החזיר חלק' });
  assert.deepEqual(back.sources.map(x => [x.purchaseId, x.qty, x.returned]), [[pur1, 20, 5], [pur2, 10, 10]]);
  const lotsR = await owner.ok('GET', `/api/stock/available?productId=${prodId}&locId=${L[P['רובי']]}`);
  assert.deepEqual(lotsR.map(a => [a.purchaseId, a.qty]), [[pur1, 85], [pur2, 10]]);
  const card2 = await owner.ok('GET', `/api/purchases/${pur2}`);
  assert.equal(card2.summary.sold, 10); assert.equal(card2.summary.returnedFromCustomers, 10);
  assert.deepEqual(card2.byLoc.map(l => [l.name, l.qty]).sort(), [['רובי', 10], ['שותף ב׳', 40]]);
  assert.ok(card2.timeline.some(t => text(t.segs) === `10 יחידות הוחזרו מהלקוח מיכל אל רובי מתוך רכישה ${pur2}`), card2.timeline.map(t => text(t.segs)).join('\n'));
  // סך הכמות בעסק תואם ליומן הכספי
  const st = (await owner.ok('GET', '/api/stock'))[0];
  assert.equal(st.byLoc.reduce((a, l) => a + l.qty, 0), st.qty);
  assert.equal(st.qty, 100 + 50 - 30 + 15);
});

test('כרטיס ספק: יתרה פתוחה, תשלום חלקי משויך לרכישה, החזרה לספק', async () => {
  const sup = (await owner.ok('GET', '/api/suppliers?q=' + encodeURIComponent('הדרום')))[0];
  assert.equal(sup.balance, ag(6000));
  await owner.ok('POST', `/api/suppliers/${sup.id}/payments`, { amount: 2000, date: today, source: `held:${P['שותף ב׳']}` });
  let card = await owner.ok('GET', `/api/suppliers/${sup.id}`);
  assert.equal(card.balance, ag(4000));
  assert.deepEqual(card.payments[0].allocations, [{ purchaseId: pur2, amount: ag(2000) }]);
  assert.equal(card.purchasesList[0].open, ag(4000));
  assert.equal((await owner.post(`/api/suppliers/${sup.id}/payments`, { amount: 5000, date: today, source: 'cash' })).status, 400, 'תשלום מעל היתרה נחסם');
  // החזרת 2 יחידות לספק: הזיכוי מקטין את היתרה
  await owner.ok('POST', '/api/stock/supplier-return', { purchaseId: pur2, locId: L[P['שותף ב׳']], qty: 2, date: today, reason: 'פגם מהיצרן' });
  card = await owner.ok('GET', `/api/suppliers/${sup.id}`);
  assert.equal(card.balance, ag(4000 - 240)); assert.equal(card.returns.length, 1);
  const pc = await owner.ok('GET', `/api/purchases/${pur2}`);
  assert.equal(pc.summary.returnedToSupplier, 2); assert.equal(pc.supplierPay.open, ag(3760));
});

test('ספירת מלאי, פחת, חסימת ביטול רכישה עם תנועות תלויות והיסטוריית תיקונים', async () => {
  const exp = (await owner.ok('GET', `/api/stock/expected?productId=${prodId}&locId=${L[P['שותף ב׳']]}`)).expected;
  assert.equal(exp, 38);
  assert.equal((await owner.post('/api/stock/count', { productId: prodId, locId: L[P['שותף ב׳']], counted: 36 })).status, 400, 'הפרש דורש סיבה');
  const cnt = await owner.ok('POST', '/api/stock/count', { productId: prodId, locId: L[P['שותף ב׳']], counted: 36, expected: exp, reason: 'נמצאו 36 בספירה' });
  assert.equal(cnt.diff, -2);
  await owner.ok('POST', '/api/stock/loss', { productId: prodId, locId: L[P['רובי']], qty: 1, type: 'damaged', reason: 'נשבר', date: today });
  const st = (await owner.ok('GET', '/api/stock'))[0];
  assert.equal(st.qty, 135 - 2 - 2 - 1);
  assert.equal(st.byLoc.reduce((a, l) => a + l.qty, 0), st.qty);
  // רכישה שנמכרה ממנה — מציגים את התלויות וחוסמים
  const v = await owner.post(`/api/purchases/${pur1}/void`, { reason: 'בדיקה' });
  assert.equal(v.status, 409); assert.ok(v.data.dependents.length >= 3);
  // תיקון פרטים: מתועד בהיסטוריה בלי תנועה כספית או מלאי
  const before = (await owner.ok('GET', '/api/stock'))[0].qty;
  await owner.ok('POST', `/api/purchases/${pur1}/details`, { docNo: 'חשבונית 78', note: 'תוקן מספר' });
  const card = await owner.ok('GET', `/api/purchases/${pur1}`);
  assert.equal(card.doc_no, 'חשבונית 78');
  const h = card.history.find(x => x.action === 'תיקון פרטי רכישה');
  assert.equal(h.by, 'רובי'); assert.ok(h.after.changes.some(z => z.label === 'מספר אסמכתה' && z.from === 'חשבונית 77'));
  assert.equal((await owner.ok('GET', '/api/stock'))[0].qty, before);
});

test('יומן תנועות: סינון לפי ספק, לקוח, שותף ומוצר', async () => {
  const sup = (await owner.ok('GET', '/api/suppliers?q=' + encodeURIComponent('הדרום')))[0];
  const j = await owner.ok('GET', `/api/journal?supplier=${sup.id}`);
  assert.ok(j.rows.length > 0 && j.rows.every(r => /הדרום|רכישה|תשלום לספק|החזרה לספק/.test(text(r.segs) + r.kind)));
  const jc = await owner.ok('GET', `/api/journal?customer=${custDaniel}&view=stock`);
  assert.deepEqual(jc.rows.map(r => r.kind), ['מכירה']);
  const jp = await owner.ok('GET', `/api/journal?partner=${P['שותף ב׳']}&kind=${encodeURIComponent('stock:transfer')}`);
  assert.ok(jp.rows.length >= 1 && jp.rows.every(r => r.kind === 'העברת מלאי'));
  assert.ok(j.filters.kinds.length > 10);
});

test('הסבת נתונים קודמים: רכישה ומכירה בלי מעקב מקבלות מקור; ספק חסר משלימים בלי חיוב נוסף', async () => {
  const S2 = await startServer();
  try {
    const o = await boot(S2, 'דנה');
    const db = S2.app.db, led = S2.app.ledger;
    const prod = db.prepare('SELECT id FROM products').get().id;
    // נתונים כפי שנשמרו לפני השדרוג: בלי ספק ובלי תזוזות מלאי
    const pid = Number(db.prepare("INSERT INTO purchases(product_id,date,qty,unit_cost,extra_cost,total,funding,created_at) VALUES(?,?,10,5000,0,50000,'[{\"source\":\"cash\",\"amount\":50000}]',1)").run(prod, today).lastInsertRowid);
    led.post({ kind: 'invest', date: today, lines: [['cash', 50000], ['cap:1', -50000]] });
    led.post({ kind: 'purchase', date: today, refType: 'purchase', refId: pid, lines: [[`inv:${prod}`, 50000], ['cash', -50000]], inv: [[prod, 10, 50000]] });
    const cu = Number(db.prepare("INSERT INTO customers(name) VALUES('ותיק')").run().lastInsertRowid);
    const sid = Number(db.prepare("INSERT INTO sales(customer_id,product_id,date,qty,unit_price,net,unit_cost,cost,seller_id,pay_mode,created_at) VALUES(?,?,?,4,9000,36000,5000,20000,1,'full',2)").run(cu, prod, today).lastInsertRowid);
    led.post({ kind: 'sale', date: today, refType: 'sale', refId: sid, lines: [['ar', 36000], ['rev', -36000], ['cogs', 20000], [`inv:${prod}`, -20000]], inv: [[prod, -4, -20000]] });
    db.prepare("DELETE FROM kv WHERE k='lots_v1'").run();
    const m = S2.app.migrateLots();
    assert.equal(m.purchases, 1); assert.equal(m.gaps, 0);
    const card = await o.ok('GET', `/api/purchases/${pid}`);
    assert.equal(card.supplier, null);
    assert.equal(card.summary.sold, 4); assert.equal(card.summary.left, 6);
    assert.equal(card.byLoc[0].name, 'מלאי ותיק — לשייך למיקום');
    const sale = await o.ok('GET', `/api/sales/${sid}`);
    assert.deepEqual(sale.sources.map(x => [x.purchaseId, x.qty]), [[pid, 4]]);
    // השלמת ספק: מעדכנת את הרכישה בלבד
    const before = await o.ok('GET', '/api/dashboard');
    await o.ok('POST', `/api/purchases/${pid}/details`, { newSupplier: { name: 'ספק ותיק' } });
    const after = await o.ok('GET', '/api/dashboard');
    assert.equal((await o.ok('GET', `/api/purchases/${pid}`)).supplier, 'ספק ותיק');
    assert.equal(after.units.left, before.units.left); assert.equal(after.closing.cash, before.closing.cash);
    assert.equal((await o.ok('GET', '/api/stock'))[0].qty, 6);
    assert.equal(S2.app.migrateLots(), null, 'ההסבה רצה פעם אחת בלבד');
  } finally { S2.server.close(); }
});

test('התראות: מלאי נמוך ותשלום לספק שמועדו מגיע — נשלחות פעם אחת; ברירת מחדל 30 יום', async () => {
  const evCount = async (re) => (await owner.ok('GET', '/api/events')).items.filter(e => re.test(e.short)).length;
  // סף גבוה מהמלאי אצל רובי → התראה אחת, לא חוזרת בפעולה הבאה
  await owner.ok('POST', `/api/products/${prodId}`, { lowStock: 1000 });
  const al = await owner.ok('GET', '/api/alerts');
  assert.ok(al.lowStock.some(x => x.locId === L[P['רובי']] && x.min === 1000));
  const n1 = await evCount(/מלאי נמוך/);
  assert.ok(n1 >= 1);
  await owner.ok('POST', `/api/products/${prodId}`, { plannedPrice: 151 });
  assert.equal(await evCount(/מלאי נמוך/), n1, 'אותה התראה לא נשלחת שוב');
  assert.equal((await owner.post(`/api/products/${prodId}`, { lowStock: -1 })).status, 400);
  await owner.ok('POST', `/api/products/${prodId}`, { lowStock: 0 });
  assert.equal((await owner.ok('GET', '/api/alerts')).lowStock.length, 0);
  // רכישה בחוב לספק: בלי תאריך → בעוד 30 יום; עם תאריך היום → התראה "בקרוב"
  const sup = (await owner.ok('GET', '/api/suppliers?q=' + encodeURIComponent('הצפון')))[0];
  const p30 = await owner.ok('POST', '/api/purchases', { supplierId: sup.id, productId: prodId, date: today, qty: 1, unitCost: 100, locationId: L[P['רובי']], funding: [{ source: 'supplier', amount: 100 }] });
  const { addDays } = await import('../server/util.js');
  assert.equal((await owner.ok('GET', `/api/purchases/${p30.id}`)).supplierPay.dueDate, addDays(today, 30));
  assert.equal((await owner.ok('GET', '/api/alerts')).supplierDue.length, 0);
  await owner.ok('POST', `/api/purchases/${p30.id}/details`, { supplierDueDate: today });
  const due = (await owner.ok('GET', '/api/alerts')).supplierDue;
  assert.deepEqual(due.map(x => [x.purchaseId, x.stage, x.open]), [[p30.id, 'soon', ag(100)]]);
  assert.equal(await evCount(/תשלום לספק בקרוב/), 1);
  await owner.ok('POST', `/api/suppliers/${sup.id}/payments`, { amount: 100, date: today, source: `pocket:${P['רובי']}` });
  assert.equal((await owner.ok('GET', '/api/alerts')).supplierDue.length, 0, 'אחרי התשלום ההתראה נעלמת');
});

test('ייצוא היומן לאקסל והשוואת מחירים בין ספקים', async () => {
  const sup = (await owner.ok('GET', '/api/suppliers?q=' + encodeURIComponent('הצפון')))[0];
  const res = await fetch(S.base + `/api/journal.csv?supplier=${sup.id}`, { headers: { Cookie: owner.cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM כדי שאקסל יציג עברית');
  const csv = buf.toString('utf8').slice(1).split('\r\n');
  assert.ok(csv[0].startsWith('תאריך,תחום,סוג פעולה,תיאור'));
  assert.ok(csv.length > 2 && csv.slice(1).every(l => /הצפון|רכישה|ספק/.test(l)));
  const pr = await owner.ok('GET', `/api/suppliers/prices?productId=${prodId}`);
  const north = pr.find(x => x.supplier === 'ספק הצפון'), south = pr.find(x => x.supplier === 'ספק הדרום');
  assert.equal(south.avgUnit, ag(120)); assert.equal(north.minUnit, ag(100)); assert.equal(north.maxUnit, ag(107));
  assert.equal(north.lastUnit, ag(100));
  assert.ok(north.cheapest && !south.cheapest); assert.equal(north.suppliersForProduct, 2);
  const card = await owner.ok('GET', `/api/suppliers/${sup.id}`);
  assert.equal(card.prices.length, 1); assert.equal(card.prices[0].product, 'מארז');
});

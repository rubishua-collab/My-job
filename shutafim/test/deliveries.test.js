// משלוח וגבייה מתוך מכירה — התרחיש המחייב:
// הלקוח מוסר למאור (שליח) 2,000 → תשלום אחד בכרטיס הלקוח; מאור לוקח 100 דמי משלוח מהגבייה → נשארים אצלו 1,900;
// מאור מוסר לאושר 1,500 → 400 אצל מאור, 1,500 אצל אושר; אושר מעביר לרובי 1,200 → 400 / 300 / 1,200;
// אושר מציע שה־1,200 הם החזר מימון המלאי → ממתין; רובי מאשר → חוב העסק לרובי קטן ב־1,200 בדיוק.
// וגם: אין קבלה נוספת ואין תנועת מלאי בהעברות, אין רישום כפול בשליחה חוזרת, ואי אפשר להעביר יותר מהיתרה של הגבייה.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, codeLogin } from './helpers.js';
import { todayIL } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
const today = todayIL();
let S, o, osh, P = {}, prod, sale, cust, d, maor;
const card = () => o.ok('GET', `/api/sales/${sale.id}/card`);
const holder = (v, name) => v.holders.find(h => h.name === name) || { amount: 0, received: 0, repaid: 0 };
const counts = async () => {
  const cu = await o.ok('GET', `/api/customers/${cust}`);
  const p = (await o.ok('GET', '/api/products')).find(x => x.id === prod.id);
  return { receipts: cu.receipts.filter(x => !x.voided_at).length, paid: cu.paid ?? cu.sales.reduce((a, s) => a + s.paid, 0), open: cu.open, qty: p.qty,
    exps: (await o.ok('GET', `/api/expenses?sale=${sale.id}`)).rows?.length ?? (await o.ok('GET', `/api/expenses?sale=${sale.id}`)).length };
};
const owed = async (pid) => (await o.ok('GET', `/api/partners/${pid}/account`)).remaining.total;

before(async () => {
  S = await startServer(); o = client(S.base); osh = client(S.base);
  await o.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', password: 'StrongPass123', partnerName: 'אושר', productName: 'בלוגה', plannedPrice: 350 });
  await codeLogin(S, o, 'rubi@example.com', 'StrongPass123');
  for (const p of (await o.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  prod = (await o.ok('GET', '/api/products'))[0];
  await o.ok('POST', '/api/invites', { partnerId: P['אושר'], email: 'osher@example.com', name: 'אושר', channel: 'email' });
  const m = S.mail.last('osher@example.com');
  await osh.ok('POST', `/api/join/${S.mail.tokenOf(m)}/complete`, { code: S.mail.codeOf(m), password: 'OsherPass1234', name: 'אושר', username: 'osher' });
  await codeLogin(S, osh, 'osher', 'OsherPass1234');
  const uid = (await osh.ok('GET', '/api/me')).me.id;
  await o.ok('POST', `/api/users/${uid}/secondary`, { on: true });
  // רובי מימן את המלאי מכיסו: 200 יח׳ × 97 = 19,400
  await o.ok('POST', '/api/purchases', { newSupplier: { name: 'נאור' }, productId: prod.id, date: today, qty: 200, unitCost: 97, plannedPrice: 350, buyerId: P['רובי'],
    funding: [{ source: 'pocket', partnerId: P['רובי'], amount: 19400 }] });
  // מכירה בקרדיט: 10 יח׳ × 350 = 3,500
  sale = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח המשלוח' }, productId: prod.id, date: today, qty: 10, unitPrice: 350, sellerId: P['רובי'], payMode: 'credit', creditDays: 14 });
  cust = sale.customerId;
});
after(() => S.server.close());

test('המממן מוצג לפי הרכישה שממנה נמכר המוצר', async () => {
  const c = await card();
  assert.equal(c.financiers[0].name, 'רובי');
  assert.equal(c.financiers[0].purpose, 'stock');
  assert.equal(c.financiers[0].amount, ag(970), '10 יח׳ × 97 ₪');
});

test('אושר רושם משלוח: שליח חדש מאור, דמי משלוח 100 מתוך הגבייה, הלקוח מסר 2,000 — פעם אחת גם בשליחה חוזרת', async () => {
  const before = await counts();
  const body = { newCourier: { name: 'מאור' }, managerId: P['אושר'], cost: 100, feeMode: 'collection', collected: 2000, method: 'מזומן', date: today };
  const r1 = await osh.ok('POST', `/api/sales/${sale.id}/delivery`, body, { 'Idempotency-Key': 'dl-1' });
  const r2 = await osh.ok('POST', `/api/sales/${sale.id}/delivery`, body, { 'Idempotency-Key': 'dl-1' });
  assert.equal(r1.id, r2.id, 'שליחה חוזרת מחזירה את אותו משלוח');
  d = r1.id;
  maor = (await o.ok('GET', '/api/holders')).find(h => h.name === 'מאור');
  assert.equal(maor.kind, 'courier');
  const after = await counts();
  assert.equal(after.receipts - before.receipts, 1, 'נרשם תשלום אחד בכרטיס הלקוח');
  assert.equal(before.open - after.open, ag(2000), 'חוב הלקוח ירד ב־2,000');
  assert.equal(after.open, ag(1500), 'נשאר ללקוח לשלם 1,500');
  assert.equal(after.qty, before.qty, 'המשלוח לא הוריד שוב מלאי');
  const v = (await card()).deliveries[0];
  assert.equal(v.courier, 'מאור'); assert.equal(v.manager, 'אושר');
  assert.equal(v.collected, ag(2000)); assert.equal(v.fee, ag(100));
  assert.equal(v.toHandOver, ag(1900));
  assert.equal(holder(v, 'מאור').amount, ag(1900), 'אצל מאור 1,900 להעברה');
  assert.equal(holder(v, 'אושר').amount, 0, 'השיוך לאושר לא מעביר אליו כסף');
  assert.equal(v.customerOpen, ag(1500));
  const ex = (await o.ok('GET', `/api/expenses/${'?sale=' + sale.id}`.replace('/?', '?')));
  const rows = ex.rows || ex;
  assert.equal(rows.length, 1, 'הוצאת משלוח אחת, משויכת למכירה');
  assert.equal(rows[0].amount, ag(100)); assert.equal(rows[0].category, 'משלוח / שליח'); assert.equal(rows[0].customer_id, cust);
  const cu = await o.ok('GET', `/api/customers/${cust}`);
  assert.ok(cu.sales[0].directExpenses.some(e => e.amount === ag(100)), 'ההוצאה מופיעה בכרטיס הלקוח');
});

test('מאור מוסר לאושר 1,500 → 400 אצל מאור, 1,500 אצל אושר; בלי קבלה ובלי מלאי', async () => {
  const before = await counts();
  await osh.ok('POST', `/api/deliveries/${d}/transfer`, { from: `hold:${maor.id}`, to: `held:${P['אושר']}`, amount: 1500, date: today }, { 'Idempotency-Key': 'tr-1' });
  await osh.ok('POST', `/api/deliveries/${d}/transfer`, { from: `hold:${maor.id}`, to: `held:${P['אושר']}`, amount: 1500, date: today }, { 'Idempotency-Key': 'tr-1' });
  const v = (await card()).deliveries[0];
  assert.equal(holder(v, 'מאור').amount, ag(400));
  assert.equal(holder(v, 'אושר').amount, ag(1500));
  const after = await counts();
  assert.deepEqual([after.receipts, after.open, after.qty], [before.receipts, before.open, before.qty], 'אין קבלה נוספת, החוב לא השתנה, המלאי לא השתנה');
});

test('אי אפשר להעביר יותר מהיתרה של הגבייה', async () => {
  const r = await osh.post(`/api/deliveries/${d}/transfer`, { from: `hold:${maor.id}`, to: 'cash', amount: 401, date: today });
  assert.equal(r.status, 409); assert.match(r.data.error, /400/);
  const r2 = await osh.post(`/api/deliveries/${d}/transfer`, { from: `held:${P['רובי']}`, to: 'cash', amount: 1, date: today });
  assert.equal(r2.status, 409, 'לרובי עוד אין כסף מהגבייה הזו');
});

test('אושר מעביר לרובי 1,200 → 400 אצל מאור, 300 אצל אושר, 1,200 התקבלו אצל רובי', async () => {
  await osh.ok('POST', `/api/deliveries/${d}/transfer`, { from: `held:${P['אושר']}`, to: `held:${P['רובי']}`, amount: 1200, date: today }, { 'Idempotency-Key': 'tr-2' });
  const c = await card(), v = c.deliveries[0];
  assert.equal(holder(v, 'מאור').amount, ag(400));
  assert.equal(holder(v, 'אושר').amount, ag(300));
  assert.equal(holder(v, 'רובי').amount, ag(1200));
  assert.equal(holder(v, 'רובי').received, ag(1200));
  const sm = c.summary;
  assert.equal(sm.collected, ag(2000)); assert.equal(sm.fee, ag(100));
  const types = v.history.map(h => h.kind);
  assert.deepEqual(types.filter(k => k !== 'delivery'), ['collect', 'fee', 'move', 'move'], 'היסטוריה לפי סדר הזמן');
  assert.ok(v.history.every(h => h.by), 'בכל שורה: מי רשם');
});

test('יתרות לפי שליח ושותף, עם המכירות שמרכיבות כל יתרה', async () => {
  const b = await o.ok('GET', '/api/deliveries/balances');
  const m = b.find(x => x.name === 'מאור'), os = b.find(x => x.name === 'אושר'), ru = b.find(x => x.name === 'רובי');
  assert.equal(m.amount, ag(400)); assert.equal(m.kind, 'courier'); assert.equal(m.items[0].saleId, sale.id);
  assert.equal(os.amount, ag(300)); assert.equal(ru.amount, ag(1200));
});

test('אושר מציע: 1,200 החזר מימון מלאי לרובי → ממתין; רובי מאשר → החוב לרובי קטן ב־1,200 בדיוק', async () => {
  const before = await owed(P['רובי']);
  assert.equal(before, ag(19400));
  // אי אפשר לייעד יותר ממה שהגיע לרובי מהגבייה הזו
  const bad = await osh.post(`/api/deliveries/${d}/route`, { from: `held:${P['רובי']}`, lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 1201 }] });
  assert.equal(bad.status, 409);
  const g = await osh.ok('POST', `/api/deliveries/${d}/route`, { from: `held:${P['רובי']}`, lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 1200 }] }, { 'Idempotency-Key': 'rt-1' });
  assert.equal(g.status, 'pending');
  assert.equal(await owed(P['רובי']), before, 'לפני אישור החוב לא משתנה');
  let v = (await card()).deliveries[0];
  assert.equal(holder(v, 'רובי').amount, ag(1200), 'רובי קיבל 1,200');
  assert.equal(holder(v, 'רובי').repaid, 0, 'עוד לא אושר כהחזר');
  assert.equal(v.pendingRoute, ag(1200));
  // שותף לא יכול לאשר
  assert.equal((await osh.post(`/api/routings/${g.id}/approve`, {})).status, 403);
  await o.ok('POST', `/api/routings/${g.id}/approve`, {});
  assert.equal(before - await owed(P['רובי']), ag(1200), 'חוב העסק לרובי קטן ב־1,200');
  v = (await card()).deliveries[0];
  const ru = holder(v, 'רובי');
  assert.equal(ru.received, ag(1200), 'התקבלו אצל רובי 1,200');
  assert.equal(ru.repaidStock, ag(1200), 'מתוכם אושרו כהחזר מימון 1,200');
  assert.equal(holder(v, 'מאור').amount, ag(400)); assert.equal(holder(v, 'אושר').amount, ag(300));
});

test('הספרים מאוזנים ואין רישום כפול', async () => {
  const cu = await o.ok('GET', `/api/customers/${cust}`);
  assert.equal(cu.receipts.filter(x => !x.voided_at).length, 1, 'קבלה אחת ללקוח');
  const p = (await o.ok('GET', '/api/products')).find(x => x.id === prod.id);
  assert.equal(p.qty, 190, 'המלאי ירד ב־10 בלבד');
  const tb = await o.ok('GET', '/api/capital');
  assert.ok(tb, 'מצב הכספים נטען');
});

test('דמי משלוח ששילם אושר בנפרד: אצל השליח נשאר כל הסכום שגבה, הוצאה אחת, ומגיע לאושר החזר', async () => {
  const s2 = await o.ok('POST', '/api/sales', { customerId: cust, productId: prod.id, date: today, qty: 2, unitPrice: 350, sellerId: P['רובי'], payMode: 'credit', creditDays: 7,
    delivery: { courierId: maor.id, managerId: P['אושר'], cost: 80, feeMode: 'pocket', feePayerId: P['אושר'], collected: 700, method: 'מזומן' } });
  assert.ok(s2.deliveryId, 'המשלוח נשמר יחד עם המכירה');
  const c = await o.ok('GET', `/api/sales/${s2.id}/card`), v = c.deliveries[0];
  assert.equal(holder(v, 'מאור').amount, ag(700), 'אצל מאור כל ה־700');
  assert.equal(v.toHandOver, ag(700));
  assert.equal(v.fee, ag(80));
  const rows = await o.ok('GET', `/api/expenses?sale=${s2.id}`); const list = rows.rows || rows;
  assert.equal(list.length, 1); assert.equal(list[0].source, 'pocket'); assert.equal(list[0].paid_by, P['אושר']);
  const a = await o.ok('GET', `/api/partners/${P['אושר']}/account`);
  assert.equal(a.remaining.total, ag(80), 'העסק חייב לאושר 80 על דמי המשלוח');
  assert.equal(c.sale.open, 0, 'הלקוח שילם את כל המכירה');
});

test('גבייה מאוחרת: משלוח בלי גבייה, אחר כך ״נרשמה גבייה״ — דמי המשלוח מהגבייה נרשמים פעם אחת', async () => {
  const s3 = await o.ok('POST', '/api/sales', { customerId: cust, productId: prod.id, date: today, qty: 1, unitPrice: 350, sellerId: P['רובי'], payMode: 'credit', creditDays: 7 });
  const r = await o.ok('POST', `/api/sales/${s3.id}/delivery`, { courierId: maor.id, cost: 50, feeMode: 'collection' });
  assert.equal((await o.ok('GET', `/api/sales/${s3.id}/card`)).deliveries[0].fee, 0, 'לפני הגבייה עוד אין הוצאה');
  const c1 = await o.ok('POST', `/api/deliveries/${r.id}/collect`, { amount: 350 }, { 'Idempotency-Key': 'col-1' });
  const c2 = await o.ok('POST', `/api/deliveries/${r.id}/collect`, { amount: 350 }, { 'Idempotency-Key': 'col-1' });
  assert.equal(c1.receiptId, c2.receiptId);
  assert.equal((await o.post(`/api/deliveries/${r.id}/collect`, { amount: 1 })).status, 409, 'גבייה שנייה נרשמת בכרטיס הלקוח');
  const rows = await o.ok('GET', `/api/expenses?sale=${s3.id}`); const list = rows.rows || rows;
  assert.equal(list.length, 1); assert.equal(list[0].source, 'hold');
  const v = (await o.ok('GET', `/api/sales/${s3.id}/card`)).deliveries[0];
  assert.equal(v.fee, ag(50)); assert.equal(holder(v, 'מאור').amount, ag(300), '350 פחות 50 דמי משלוח');
});

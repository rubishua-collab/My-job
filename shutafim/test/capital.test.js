// החזר השקעה וחלוקת רווחים — הדוגמה המספרית המחייבת ותרחישי החובה:
// 1,000 יחידות × 100 ₪ (רובי 70,000, שותף שני 30,000), נמכרו 700 × 180 ₪, התקבלו 80,000 → אין חלוקה;
// עוד 30,000 על חשבון חובות והוצאות 2,000 → זמין לחלוקה 8,000 → 4,000 לכל אחד, המלאי נשאר 300.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, codeLogin, reauthBy } from './helpers.js';
import { todayIL, addMonths } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
let S, o, P = {}, prod, sA, sB, sC, moshe, cyc2;
const today = todayIL();
const R = () => `p:${P['רובי']}`, T = () => `p:${P['שותף שני']}`;
async function sens(c, method, url, body) {
  const r = await c.post(url, body);
  if (r.status === 403 && r.data.reauth) { await reauthBy(S, c); return c.ok(method, url, body); }
  if (r.status !== 200) throw new Error(`${url} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
const cap = () => o.ok('GET', '/api/capital');
const qty = async () => (await o.ok('GET', '/api/products'))[0].qty;

before(async () => { S = await startServer(); o = client(S.base); });
after(() => S.server.close());

test('הקמה: רובי ושותף שני, עובד משה; רכישת 1,000 יחידות × 100 ₪ במימון 70,000 / 30,000', async () => {
  await o.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'owner@example.com', password: 'StrongPass123', partnerName: 'שותף שני', productName: 'סחורה', plannedPrice: 180 });
  await codeLogin(S, o, 'owner@example.com', 'StrongPass123');
  for (const p of (await o.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  moshe = (await o.ok('POST', '/api/holders', { name: 'משה', kind: 'employee' })).id;
  prod = (await o.ok('GET', '/api/products'))[0];
  const pu = await o.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 1000, unitCost: 100, extraCost: 0, plannedPrice: 180,
    funding: [{ source: 'partner', partnerId: P['רובי'], amount: 70000 }, { source: 'partner', partnerId: P['שותף שני'], amount: 30000 }] });
  assert.equal(pu.stock.qty, 1000);
  const c = await cap();
  assert.equal(c.investment.stockCost, ag(100000));
  assert.equal(c.investment.invested, ag(100000));
  const pr = Object.fromEntries(c.partners.map(x => [x.name, x]));
  assert.equal(pr['רובי'].invested, ag(70000)); assert.equal(pr['רובי'].investPct, 70);
  assert.equal(pr['שותף שני'].invested, ag(30000)); assert.equal(pr['שותף שני'].investPct, 30);
  assert.equal(c.inventory.bought, 1000); assert.equal(c.inventory.left, 1000);
  assert.equal(c.distributable.amount, 0);
});

test('מכירות 700 יחידות × 180 ₪ (מזומן מלא, קרדיט, תשלומים): המלאי יורד מיד גם כשהלקוח חייב', async () => {
  // מכירה מלאה במזומן: 100 יחידות, רובי קיבל והפקיד בקופה
  sA = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח מזומן' }, productId: prod.id, date: today, qty: 100, unitPrice: 180, sellerId: P['רובי'], payMode: 'full',
    payment: { method: 'מזומן', collector: R(), destAcc: 'cash' } });
  assert.equal(await qty(), 900);
  // מכירה מלאה בקרדיט: 300 יחידות, טרם שולם — המלאי יורד מיד
  sB = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח קרדיט' }, productId: prod.id, date: today, qty: 300, unitPrice: 180, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });
  assert.equal(await qty(), 600);
  // תשלומים: 300 יחידות, מקדמה 12,000 שקיבל העובד משה ונשארה אצלו
  sC = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח תשלומים' }, productId: prod.id, date: today, qty: 300, unitPrice: 180, sellerId: P['רובי'], payMode: 'installments',
    down: { amount: 12000, method: 'מזומן', collector: `h:${moshe}`, destAcc: 'with' }, count: 2, freq: 'month', firstDue: addMonths(today, 1) });
  assert.equal(await qty(), 300);
  const holders = await o.ok('GET', '/api/holders');
  assert.equal(holders.find(h => h.id === moshe).balance, ag(12000), 'הכסף אצל משה');
  const c = await cap();
  assert.equal(c.money.sales, ag(126000)); assert.equal(c.money.ar, ag(126000 - 18000 - 12000));
  assert.equal(c.inventory.sold, 700); assert.equal(c.inventory.left, 300);
});

test('גביית חוב במספר תשלומים: הפקדה ישירה לחשבון רובי ותשלום חלקי לשותף שני — סה״כ 80,000; המלאי לא יורד שוב', async () => {
  const r1 = await o.ok('POST', '/api/receipts', { customerId: sB.customerId, date: today, amount: 30000, method: 'הפקדה לחשבון', collector: R(), destAcc: `held:${P['רובי']}` });
  assert.equal(r1.doc.payType, 'תשלום חלקי');
  await o.ok('POST', '/api/receipts', { customerId: sC.customerId, date: today, amount: 20000, method: 'העברה בנקאית', collector: T(), destAcc: 'with' });
  assert.equal(await qty(), 300, 'תשלום על חשבון חוב לא מוריד מלאי');
  const c = await cap();
  // המספרים המחייבים
  assert.equal(c.money.collected, ag(80000));
  assert.equal(c.money.ar, ag(46000));
  assert.equal(c.investment.stockCost, ag(100000));
  assert.equal(c.waterfall.recovered, ag(80000));
  assert.equal(c.investment.toCollect, ag(20000));
  assert.equal(c.investment.pct, 80);
  assert.equal(c.distributable.amount, 0, 'רווח זמין לחלוקה 0');
  assert.ok(c.profit.gross > 0, 'יש רווח חשבונאי');
  assert.equal(c.profit.gross, ag(56000));
  assert.equal(c.lock.locked, true);
  assert.equal(c.lock.text, 'טרם הושלם החזר ההשקעה על המלאי. נותרו 20,000 ₪ להחזר לפני שניתן יהיה להתחיל בחלוקת רווחים.');
  // ההחזר שנצבר מוקצה למשקיעים יחסית להשקעה: 56,000 / 24,000
  const pr = Object.fromEntries(c.partners.map(x => [x.name, x]));
  assert.equal(pr['רובי'].earmarked, ag(56000)); assert.equal(pr['שותף שני'].earmarked, ag(24000));
  assert.equal(pr['רובי'].held, ag(30000)); assert.equal(pr['שותף שני'].held, ag(20000));
  // סדר החזר אחר שהמנהל קבע: קודם שותף שני
  await o.ok('POST', '/api/settings', { capitalOrder: 'seq', capitalSeq: [P['שותף שני'], P['רובי']] });
  const c2 = Object.fromEntries((await cap()).partners.map(x => [x.name, x]));
  assert.equal(c2['שותף שני'].earmarked, ag(30000)); assert.equal(c2['רובי'].earmarked, ag(50000));
  await o.ok('POST', '/api/settings', { capitalOrder: 'pro' });
});

test('העברת מזומן מעובד לרובי והעברה בין השותפים — לא נספרות כהכנסה', async () => {
  const c0 = await cap();
  await o.ok('POST', '/api/moves', { from: `hold:${moshe}`, to: `held:${P['רובי']}`, amount: 12000, date: today, note: 'משה מסר לרובי' });
  await o.ok('POST', '/api/moves', { from: `held:${P['שותף שני']}`, to: `held:${P['רובי']}`, amount: 5000, date: today });
  // אי אפשר להעביר יותר ממה שיש
  assert.equal((await o.post('/api/moves', { from: `hold:${moshe}`, to: 'cash', amount: 1, date: today })).status, 409);
  const c = await cap();
  assert.equal(c.money.collected, c0.money.collected);
  assert.equal(c.money.total, c0.money.total);
  assert.equal(c.money.sales, c0.money.sales);
  const pr = Object.fromEntries(c.partners.map(x => [x.name, x]));
  assert.equal(pr['רובי'].held, ag(47000)); assert.equal(pr['שותף שני'].held, ag(15000));
  assert.equal((await o.ok('GET', '/api/holders')).find(h => h.id === moshe).balance, 0);
});

test('נעילה: אין חלוקת רווחים לפני החזר מלא; החזר השקעה חלקי מותר רק עד מה שנצבר', async () => {
  const pv = await o.ok('GET', '/api/settle');
  assert.equal(pv.maxDistribute, 0);
  const x = await o.post('/api/settle', { distribute: 1, stateId: pv.stateId });
  assert.equal(x.status, 409); assert.match(x.data.error, /טרם הושלם החזר ההשקעה/);
  // החזר השקעה חלקי לרובי מתוך מה שנצבר עבורו (56,000)
  await o.ok('POST', '/api/payouts', { kind: 'capital_return', partnerId: P['רובי'], amount: 10000, date: today, source: `held:${P['רובי']}` });
  // לשותף שני נצברו 24,000 — אי אפשר להחזיר 25,000
  const big = await o.post('/api/payouts', { kind: 'capital_return', partnerId: P['שותף שני'], amount: 25000, date: today, source: 'cash' });
  assert.equal(big.status, 409); assert.match(big.data.error, /אפשר להחזיר עכשיו עד 24,000/);
  const pr = Object.fromEntries((await cap()).partners.map(x => [x.name, x]));
  assert.equal(pr['רובי'].returned, ag(10000)); assert.equal(pr['רובי'].due, ag(46000));
});

test('עוד 30,000 על חשבון חובות + הוצאות 2,000 (משלוח ללקוח והוצאה כללית): זמין לחלוקה 8,000, המלאי נשאר 300', async () => {
  // תשלום שחלקו משלים את החזר ההשקעה וחלקו הופך לרווח
  await o.ok('POST', '/api/receipts', { customerId: sB.customerId, date: today, amount: 24000, method: 'מזומן', collector: R(), destAcc: 'cash' });
  let c = await cap();
  assert.equal(c.waterfall.recovered, ag(100000)); assert.equal(c.waterfall.surplus, ag(4000), 'מהתשלום: 20,000 להחזר ההשקעה ו־4,000 עודף');
  await o.ok('POST', '/api/receipts', { customerId: sC.customerId, date: today, amount: 6000, method: 'מזומן', collector: T(), destAcc: 'with' });
  await o.ok('POST', '/api/expenses', { date: today, amount: 1500, category: 'משלוח / שליח', source: 'cash', saleId: sB.id });
  await o.ok('POST', '/api/expenses', { date: today, amount: 500, category: 'הוצאה אחרת', source: 'cash' });
  c = await cap();
  assert.equal(c.money.collected, ag(110000));
  assert.equal(c.waterfall.recovered, ag(100000));
  assert.equal(c.investment.toCollect, 0);
  assert.equal(c.waterfall.surplus, ag(10000), 'עודף לאחר החזר השקעה');
  assert.equal(c.waterfall.expenses, ag(2000));
  assert.equal(c.distributable.amount, ag(8000), 'רווח זמין לחלוקה');
  assert.deepEqual(c.profit.shares.map(s => [s.name, s.amount]), [['רובי', ag(4000)], ['שותף שני', ag(4000)]]);
  assert.equal(c.inventory.left, 300);
  assert.equal(c.lock.locked, false);
  assert.equal(c.lock.text, 'ההשקעה כוסתה במלואה. ניתן לבצע חלוקת רווחים בהתאם ליתרה הזמינה.');
  // לאן מיועד הכסף: 98,000 בידי העסק = 90,000 להחזר השקעה + 8,000 לחלוקה
  assert.equal(c.money.total, ag(98000));
  const des = Object.fromEntries(c.designation.map(d => [d.key, d.amount]));
  assert.equal(des.capital, ag(90000)); assert.equal(des.available, ag(8000)); assert.equal(des.rest, 0);
  // סגירת חשבון רגילה רואה את אותו סכום
  assert.equal((await o.ok('GET', '/api/closings/preview')).distributable.amount, ag(8000));
});

test('ביצוע התחשבנות: תצוגה מקדימה, אישור מנהל, מניעת חלוקה כפולה ומעבר לסכום הזמין, היסטוריה', async () => {
  const pv = await o.ok('GET', '/api/settle');
  assert.equal(pv.distribute, ag(8000));
  const rows = Object.fromEntries(pv.partners.map(x => [x.name, x]));
  assert.equal(rows['רובי'].invested, ag(70000)); assert.equal(rows['רובי'].received, ag(18000 + 30000 + 24000));
  assert.equal(rows['שותף שני'].received, ag(26000));
  assert.equal(rows['רובי'].capitalDue, ag(60000)); assert.equal(rows['שותף שני'].capitalDue, ag(30000));
  assert.equal(rows['רובי'].profitDue, ag(4000)); assert.equal(rows['שותף שני'].profitDue, ag(4000));
  // רובי מחזיק 37,000 ומגיעים לו 64,000; שותף שני מחזיק 21,000 ומגיעים לו 34,000 → שניהם מקבלים מהקופה (40,000)
  assert.equal(rows['רובי'].held, ag(37000)); assert.equal(rows['שותף שני'].held, ag(21000));
  const fromCash = pv.transfers.filter(t => t.from === 'cash');
  assert.deepEqual(fromCash.map(t => [t.toName, t.amount]), [['רובי', ag(27000)], ['שותף שני', ag(13000)]]);
  assert.equal(pv.cashShort, false);
  // מעבר לסכום הזמין — נחסם
  assert.equal((await o.post('/api/settle', { distribute: 9000, stateId: pv.stateId })).status, 409);
  const out = await sens(o, 'POST', '/api/settle', { distribute: 8000, stateId: pv.stateId, note: 'התחשבנות ראשונה' });
  assert.equal(out.distribute, ag(8000));
  // אישור חוזר על אותה תצוגה — נחסם (הנתונים השתנו)
  const again = await o.post('/api/settle', { distribute: 8000, stateId: pv.stateId });
  assert.equal(again.status, 409);
  const c = await cap();
  assert.equal(c.distributable.amount, 0, 'אין חלוקה כפולה');
  assert.equal(c.profit.distributed, ag(8000));
  const pr = Object.fromEntries(c.partners.map(x => [x.name, x]));
  assert.equal(pr['רובי'].profitDue, ag(4000)); assert.equal(pr['שותף שני'].profitDue, ag(4000));
  const hist = await o.ok('GET', '/api/settlements');
  assert.equal(hist.length, 1);
  const one = await o.ok('GET', `/api/settlements/${out.id}`);
  assert.equal(one.snapshot.distribute, ag(8000)); assert.equal(one.note, 'התחשבנות ראשונה');
  // משיכת הרווח בפועל — פעולה נפרדת
  await o.ok('POST', '/api/payouts', { kind: 'withdrawal', partnerId: P['רובי'], amount: 4000, date: today, source: `held:${P['רובי']}` });
  await o.ok('POST', '/api/payouts', { kind: 'withdrawal', partnerId: P['שותף שני'], amount: 4000, date: today, source: `held:${P['שותף שני']}` });
  assert.equal((await o.post('/api/payouts', { kind: 'withdrawal', partnerId: P['שותף שני'], amount: 1, date: today, source: 'cash' })).status, 409, 'אין משיכה מעבר למגיע');
});

test('רכישת מלאי נוספת במהלך הפעילות: מחזור חדש מכספי העסק (לא השקעה חיצונית) והוספה למחזור קיים', async () => {
  const c0 = await cap();
  const p1 = await o.ok('POST', '/api/purchases', { supplierId: 1, productId: prod.id, date: today, qty: 100, unitCost: 100, funding: [{ source: 'cash', amount: 10000 }], cycle: 'new', cycleName: 'מחזור 2' });
  let cy = await o.ok('GET', '/api/cycles');
  assert.equal(cy.length, 2);
  cyc2 = cy.find(x => x.name === 'מחזור 2');
  assert.equal(cyc2.cost, ag(10000)); assert.equal(cyc2.locked, true);
  await o.ok('POST', '/api/purchases', { supplierId: 1, productId: prod.id, date: today, qty: 50, unitCost: 100, funding: [{ source: 'cash', amount: 5000 }] });
  cy = await o.ok('GET', '/api/cycles');
  assert.equal(cy.find(x => x.id === cyc2.id).cost, ag(15000), 'נוסף למחזור הקיים');
  assert.equal(cy.find(x => x.id !== cyc2.id).toRecover, 0, 'המחזור הראשון נשאר מוחזר');
  const c = await cap();
  assert.equal(c.investment.invested, c0.investment.invested, 'מימון מכספי העסק אינו השקעה חיצונית');
  assert.equal(c.investment.stockCost, ag(115000));
  assert.equal(c.inventory.left, 450);
  assert.ok(p1.id);
});

test('ביטול מכירה והחזרת מלאי: המלאי חוזר, הכסף מוחזר ללקוח, אין ספירה כפולה', async () => {
  const c0 = await cap();
  const s = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח מבטל' }, productId: prod.id, date: today, qty: 10, unitPrice: 180, sellerId: P['רובי'], payMode: 'full', payment: { method: 'מזומן', collector: R(), destAcc: 'cash' } });
  assert.equal(await qty(), 440);
  assert.equal((await cap()).money.collected, c0.money.collected + ag(1800));
  await o.ok('POST', `/api/sales/${s.id}/return`, { all: true, reason: 'הלקוח ביטל', refundSource: 'cash' });
  assert.equal(await qty(), 450);
  const c = await cap();
  assert.equal(c.money.collected, c0.money.collected);
  assert.equal(c.money.total, c0.money.total);
  assert.equal(c.distributable.amount, c0.distributable.amount);
});

test('חלוקה באחוזים שונים (70/30) ומגבלת מזומן: כסף שהושקע מחדש במלאי אינו זמין', async () => {
  await sens(o, 'POST', '/api/partners/pcts', { pcts: { [P['רובי']]: 70, [P['שותף שני']]: 30 }, from: today, reason: 'הסכם חדש' });
  await o.ok('POST', '/api/receipts', { customerId: sC.customerId, date: today, amount: 16000, method: 'מזומן', collector: R(), destAcc: 'cash' });
  const c = await cap();
  // מהתקבולים נשארו 16,000 רווח, אבל 15,000 מכספי העסק הושקעו בסחורה חדשה → פנוי 1,000
  assert.equal(c.waterfall.available, ag(16000));
  assert.equal(c.distributable.amount, ag(1000));
  assert.match(c.distributable.why, /מוגבל לפי המזומן הפנוי/);
  assert.deepEqual(c.profit.shares.map(s => [s.name, s.pct, s.amount]), [['רובי', 70, ag(700)], ['שותף שני', 30, ag(300)]]);
});

test('מניעת ספירה כפולה: תקבול כפול באותו מפתח, תקבול מעל החוב, ביטול העברה', async () => {
  const sD = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח אחרון' }, productId: prod.id, date: today, qty: 1, unitPrice: 180, sellerId: P['רובי'], payMode: 'credit', creditDays: 10 });
  const c0 = await cap();
  const body = { customerId: sD.customerId, date: today, amount: 1, method: 'מזומן', collector: R(), destAcc: 'cash' };
  const a = await o.ok('POST', '/api/receipts', body, { 'Idempotency-Key': 'dup-1' });
  const b = await o.ok('POST', '/api/receipts', body, { 'Idempotency-Key': 'dup-1' });
  assert.equal(a.id, b.id);
  assert.equal((await cap()).money.collected, c0.money.collected + ag(1));
  assert.equal((await o.post('/api/receipts', { ...body, amount: 999999 })).status, 400);
  const mv = await o.ok('POST', '/api/moves', { from: 'cash', to: 'bank', amount: 100, date: today });
  await o.ok('POST', `/api/void/money_moves/${mv.id}`, { reason: 'נרשם בטעות' });
  const c = await cap();
  assert.equal(c.money.total, c0.money.total + ag(1));
  assert.equal(c.inventory.left, c0.inventory.left);
});

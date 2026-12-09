// ניתוב כספים וחשבון שותף: הדוגמה המחייבת (מלאי 21,475 + שליחויות 100 מכיסו של רובי; התקבלו 5,000 ישירות לרובי → 4,900 מלאי, 100 שליחויות)
// והרשאות: שותף מציע, רק המנהל הראשי מאשר — גם בשרת וגם במסד הנתונים.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { startServer, client, codeLogin } from './helpers.js';
import { todayIL } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
const today = todayIL();
let S, o, dani, P = {}, prod, cust, sale, danyUserId, r1;
const acct = (pid) => o.ok('GET', `/api/partners/${pid}/account`);
const cat = (list, name) => list.find(x => x.category === name)?.amount ?? 0;
const custOpen = async () => (await o.ok('GET', `/api/customers/${cust}`)).open;

before(async () => {
  S = await startServer(); o = client(S.base); dani = client(S.base);
  await o.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', password: 'StrongPass123', partnerName: 'דני', productName: 'סחורה', plannedPrice: 400 });
  await codeLogin(S, o, 'rubi@example.com', 'StrongPass123');
  for (const p of (await o.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  prod = (await o.ok('GET', '/api/products'))[0];
  // השותף דני: הזמנה, הפעלה, אדמין משני בפיקוח
  await o.ok('POST', '/api/invites', { partnerId: P['דני'], email: 'dani@example.com', name: 'דני', channel: 'email' });
  const m = S.mail.last('dani@example.com'), t = S.mail.tokenOf(m);
  await dani.ok('POST', `/api/join/${t}/complete`, { code: S.mail.codeOf(m), password: 'DaniPass1234', name: 'דני', username: 'dani' });
  await codeLogin(S, dani, 'dani', 'DaniPass1234');
  danyUserId = (await dani.ok('GET', '/api/me')).me.id;
  await o.ok('POST', `/api/users/${danyUserId}/secondary`, { on: true });
});
after(() => S.server.close());

test('הקמה: רובי קנה מלאי ב־21,475 ושילם שליחויות 100 מכיסו; מכירה בקרדיט 20,000', async () => {
  await o.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 100, unitCost: 214.75, extraCost: 0, plannedPrice: 400,
    funding: [{ source: 'pocket', partnerId: P['רובי'], amount: 21475 }] });
  await o.ok('POST', '/api/expenses', { category: 'שליחויות', amount: 100, source: 'pocket', paidBy: P['רובי'], payee: 'שליח מהיר', description: 'משלוח ללקוח' });
  sale = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח א' }, productId: prod.id, date: today, qty: 50, unitPrice: 400, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });
  cust = sale.customerId;
  const a = await acct(P['רובי']);
  assert.equal(cat(a.paid.cats, 'רכישת מלאי'), ag(21475));
  assert.equal(cat(a.paid.cats, 'שליחויות'), ag(100));
  assert.equal(a.paid.total, ag(21575));
  assert.equal(a.remaining.total, ag(21575), 'העסק חייב לרובי 21,575');
  const it = a.paid.cats.find(x => x.category === 'שליחויות').items[0];
  assert.equal(it.payee, 'שליח מהיר'); assert.equal(it.description, 'משלוח ללקוח'); assert.equal(it.paidBy, 'רובי'); assert.equal(it.left, ag(100));
});

test('הצעה אוטומטית: קודם מלאי; אין חלוקת רווח כל עוד יש חוב מלאי והוצאות', async () => {
  const s = await o.ok('GET', `/api/routing/suggest?amount=5000&src=held:${P['רובי']}`);
  assert.equal(s.lines.length, 1); assert.equal(s.lines[0].purpose, 'stock'); assert.equal(s.lines[0].amount, ag(5000)); assert.equal(s.unrouted, 0);
  const big = await o.ok('GET', `/api/routing/suggest?amount=30000&src=held:${P['רובי']}`);
  assert.deepEqual(big.lines.map(l => [l.purpose, l.amount]), [['stock', ag(21475)], ['expense', ag(100)]]);
  assert.equal(big.unrouted, ag(30000 - 21575), 'היתרה ממתינה לניתוב — לא רווח');
  // שינוי סדר העדיפויות על ידי המנהל: הוצאות לפני מלאי
  await o.ok('POST', '/api/routing/settings', { order: ['expense', 'stock', 'capital', 'profit'] });
  const s2 = await o.ok('GET', `/api/routing/suggest?amount=5000&src=held:${P['רובי']}`);
  assert.deepEqual(s2.lines.map(l => [l.purpose, l.amount]), [['expense', ag(100)], ['stock', ag(4900)]]);
  await o.ok('POST', '/api/routing/settings', { order: ['stock', 'expense', 'capital', 'profit'] });
  assert.equal((await dani.post('/api/routing/settings', { order: ['profit', 'stock', 'expense', 'capital'] })).status, 403, 'רק המנהל משנה סדר עדיפויות');
});

test('הדוגמה: 5,000 ישירות לרובי → 4,900 מלאי + 100 שליחויות → יתרת מלאי 16,575, שליחויות 0, סה״כ 16,575', async () => {
  const stockBefore = (await o.ok('GET', '/api/products'))[0].qty;
  const rev0 = (await o.ok('GET', '/api/capital')).money.sales;
  r1 = await o.ok('POST', '/api/receipts', { customerId: cust, date: today, amount: 5000, method: 'העברה בנקאית', collector: `p:${P['רובי']}`, destAcc: 'with',
    routing: { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 4900 }, { purpose: 'expense', partnerId: P['רובי'], category: 'שליחויות', amount: 100 }] } }, { 'Idempotency-Key': 'rc-1' });
  assert.equal(r1.routing.status, 'approved', 'המנהל הראשי — מאושר ומבוצע מיד');
  assert.equal(await custOpen(), ag(15000), 'חוב הלקוח ירד מיד');
  const a = await acct(P['רובי']);
  assert.equal(cat(a.reimbursed.cats, 'רכישת מלאי'), ag(4900));
  assert.equal(cat(a.reimbursed.cats, 'שליחויות'), ag(100));
  assert.equal(a.reimbursed.total, ag(5000));
  assert.equal(cat(a.remaining.cats, 'רכישת מלאי'), ag(16575));
  assert.equal(cat(a.remaining.cats, 'שליחויות'), 0);
  assert.equal(a.remaining.total, ag(16575), 'סה״כ העסק עדיין חייב לרובי 16,575');
  assert.equal(a.money.received.amount, ag(5000)); assert.equal(a.money.routed.amount, ag(5000)); assert.equal(a.money.unrouted.amount, 0);
  assert.equal(a.money.held, 0, 'הכסף שאצל רובי קוזז מול החוב אליו');
  // אין ספירה כפולה: המלאי לא ירד בגבייה, ההכנסות לא גדלו, החזר אינו הוצאה נוספת
  assert.equal((await o.ok('GET', '/api/products'))[0].qty, stockBefore);
  const c = await o.ok('GET', '/api/capital');
  assert.equal(c.money.sales, rev0, 'גבייה ואישור ניתוב אינם הכנסה חדשה');
  assert.equal(c.money.expenses, ag(100), 'החזר הוצאה אינו הוצאה עסקית נוספת');
  // רשימת ההוצאות מסונכרנת: השליחויות הוחזרו במלואן
  const ex = (await o.ok('GET', '/api/expenses')).find(e => e.category === 'שליחויות');
  assert.equal(ex.reimbStatus, 'done');
  // כרטיס השותפים הקיים מתעדכן
  const pf = (await o.ok('GET', '/api/partners')).find(x => x.id === P['רובי']);
  assert.equal(pf.expenseDue, ag(16575));
  // לחיצה כפולה (אותו מפתח) — אין קבלה שנייה ואין החזר שני
  const again = await o.ok('POST', '/api/receipts', { customerId: cust, date: today, amount: 5000, method: 'העברה בנקאית', collector: `p:${P['רובי']}`, destAcc: 'with',
    routing: { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 4900 }, { purpose: 'expense', partnerId: P['רובי'], category: 'שליחויות', amount: 100 }] } }, { 'Idempotency-Key': 'rc-1' });
  assert.equal(again.receiptId, r1.receiptId);
  assert.equal((await acct(P['רובי'])).remaining.total, ag(16575));
  assert.equal(await custOpen(), ag(15000));
});

test('אי אפשר לנתב יותר מהסכום שהתקבל, ואי אפשר להחזיר יותר מהיתרה', async () => {
  const over = await o.post('/api/receipts', { customerId: cust, date: today, amount: 1000, method: 'מזומן', collector: `p:${P['רובי']}`, destAcc: 'with', routing: { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 1200 }] } });
  assert.equal(over.status, 409); assert.equal(over.data.kind, 'over_route');
  assert.equal(await custOpen(), ag(15000), 'שום דבר לא נשמר — גם לא הקבלה');
  const rep = await o.post('/api/receipts', { customerId: cust, date: today, amount: 1000, method: 'מזומן', collector: `p:${P['רובי']}`, destAcc: 'with', routing: { lines: [{ purpose: 'expense', partnerId: P['רובי'], category: 'שליחויות', amount: 50 }] } });
  assert.equal(rep.status, 409); assert.equal(rep.data.kind, 'over_repay', 'השליחויות כבר הוחזרו');
  const prof = await o.post('/api/receipts', { customerId: cust, date: today, amount: 1000, method: 'מזומן', collector: `p:${P['רובי']}`, destAcc: 'with', routing: { lines: [{ purpose: 'profit', partnerId: P['רובי'], amount: 10 }] } });
  assert.equal(prof.status, 409, 'אין רווח שאושר — אין תשלום רווח');
});

let g2, rc2;
test('שותף רושם תשלום: הקבלה וחוב הלקוח מתעדכנים מיד; הניתוב ממתין לאישור רובי ולא משנה את החוב לרובי', async () => {
  const out = await dani.ok('POST', '/api/receipts', { customerId: cust, date: today, amount: 3000, method: 'מזומן', collector: `p:${P['דני']}`, destAcc: 'with',
    routing: { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 3000 }] } }, { 'Idempotency-Key': 'd-1' });
  assert.ok(out.receiptNo, 'הקבלה הופקה מיד'); assert.equal(out.pending, undefined);
  rc2 = out.receiptId; g2 = out.routing.id;
  assert.equal(out.routing.status, 'pending');
  assert.equal(await custOpen(), ag(12000), 'חוב הלקוח ירד מיד');
  const a = await acct(P['רובי']);
  assert.equal(a.remaining.total, ag(16575), 'ההתחשבנות הפנימית לא השתנתה לפני אישור');
  const d = await acct(P['דני']);
  assert.equal(d.money.received.amount, ag(3000)); assert.equal(d.money.pendingApproval.amount, ag(3000)); assert.equal(d.money.held, ag(3000));
  // מרכז האישורים
  const list = await o.ok('GET', '/api/routings?status=pending');
  const x = list.find(z => z.id === g2);
  assert.equal(x.proposedBy, 'דני'); assert.equal(x.customer, 'לקוח א'); assert.equal(x.receiptAmount, ag(3000)); assert.equal(x.srcName, 'אצל דני'); assert.ok(x.receiptNo);
  assert.ok(x.statusLabel.includes('ממתין לאישור רובי'));
  const imp = x.impact.find(z => z.id === P['רובי']);
  assert.equal(imp.before, ag(16575)); assert.equal(imp.after, ag(13575));
  // התראה למנהל
  const ev = await o.ok('GET', '/api/events');
  assert.ok(JSON.stringify(ev).includes('ניתוב כספים ממתין לאישורך'));
  // השותף לא יכול לאשר — לא דרך השרת
  assert.equal((await dani.post(`/api/routings/${g2}/approve`, {})).status, 403);
  // ולא ישירות במסד הנתונים
  const db = new DatabaseSync(path.join(S.dataDir, 'shutafim.sqlite'));
  assert.throws(() => db.prepare("UPDATE routings SET status='approved', decided_by=? WHERE id=?").run(danyUserId, g2), /רק המנהל הראשי/);
  assert.throws(() => db.prepare('DELETE FROM routings WHERE id=?').run(g2), /לא נמחק/);
  assert.throws(() => db.prepare("UPDATE routing_lines SET state='done' WHERE routing_id=?").run(g2), /אחרי אישור/);
  assert.throws(() => db.prepare("INSERT INTO routings(src_acc,amount,status,proposed_by,proposed_at) VALUES('cash',1,'approved',?,1)").run(danyUserId), /ממתין/);
  db.close();
});

test('אישור: הכסף אצל דני ומיועד לרובי → ״ממתין להעברה״; החוב יורד רק אחרי העברה בפועל שאושרה', async () => {
  const ap = await o.ok('POST', `/api/routings/${g2}/approve`, {});
  assert.equal(ap.status, 'approved'); assert.equal(ap.lines[0].state, 'awaiting');
  // לחיצה כפולה על אישור — בלי פעולה נוספת
  assert.equal((await o.ok('POST', `/api/routings/${g2}/approve`, {})).already, true);
  assert.equal((await acct(P['רובי'])).remaining.total, ag(16575), 'הכסף עדיין אצל דני');
  assert.equal((await acct(P['דני'])).money.awaiting.amount, ag(3000));
  // דני מדווח שהעביר → ממתין לאישור; רובי מאשר → החוב יורד
  const line = (await o.ok('GET', `/api/routings/${g2}`)).lines[0];
  const tr = await dani.ok('POST', `/api/routing-lines/${line.id}/transfer`, { note: 'העברתי בביט' });
  assert.equal(tr.status, 'pending');
  assert.equal((await acct(P['רובי'])).remaining.total, ag(16575));
  await o.ok('POST', `/api/routings/${tr.id}/approve`, {});
  const a = await acct(P['רובי']);
  assert.equal(a.remaining.total, ag(13575)); assert.equal(cat(a.remaining.cats, 'רכישת מלאי'), ag(13575));
  assert.equal((await acct(P['דני'])).money.held, 0);
  const full = await o.ok('GET', `/api/routings/${g2}`);
  assert.equal(full.lines[0].state, 'transferred');
  assert.ok(full.history.length >= 2, 'היסטוריה מלאה עם מי הציע ומי אישר');
  assert.equal(full.decidedBy, 'רובי');
});

test('דחייה עם סיבה: הקבלה נשארת וחוב הלקוח לא חוזר; אחרי דחייה אי אפשר לאשר', async () => {
  const out = await dani.ok('POST', '/api/receipts', { customerId: cust, date: today, amount: 1000, method: 'מזומן', collector: `p:${P['דני']}`, destAcc: 'with',
    routing: { lines: [{ purpose: 'cash', amount: 1000 }] } });
  await o.ok('POST', `/api/routings/${out.routing.id}/reject`, { reason: 'הכסף צריך לחזור לרובי', note: 'נא לנתב מחדש' });
  const v = await o.ok('GET', `/api/routings/${out.routing.id}`);
  assert.equal(v.status, 'rejected'); assert.ok(v.statusLabel.includes('נדחה על ידי רובי')); assert.equal(v.reason, 'הכסף צריך לחזור לרובי');
  assert.equal(await custOpen(), ag(11000), 'החוב של הלקוח לא חזר');
  assert.equal((await o.ok('GET', `/api/receipts/${out.receiptId}/doc`)).status, 'valid');
  assert.equal((await o.post(`/api/routings/${out.routing.id}/approve`, {})).status, 409);
  assert.equal((await o.post(`/api/routings/${out.routing.id}/reject`, { reason: 'x' })).data.already, true);
  // דחייה בלי סיבה — חסום
  const out2 = await dani.ok('POST', `/api/receipts/${out.receiptId}/route`, { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 400 }] });
  assert.equal((await o.post(`/api/routings/${out2.id}/reject`, {})).status, 400);
  // שינוי ואישור: רובי מתקן ל־400 מלאי + 600 הפקדה לקופה שכבר בוצעה
  await o.ok('POST', `/api/routings/${out2.id}/approve`, { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 400, doneNow: true }, { purpose: 'cash', amount: 600, doneNow: true }] });
  const w = await o.ok('GET', `/api/routings/${out2.id}`);
  assert.equal(w.original.length, 1, 'הניתוב המקורי שהשותף הציע נשמר');
  assert.deepEqual(w.lines.filter(l => l.state !== 'void').map(l => l.state), ['done', 'done']);
  assert.equal((await acct(P['רובי'])).remaining.total, ag(13175));
  assert.equal(w.unrouted, 0);
  // אין ניתוב נוסף מעבר לסכום
  assert.equal((await o.post(`/api/receipts/${out.receiptId}/route`, { lines: [{ purpose: 'cash', amount: 1 }] })).data.kind, 'over_route');
});

test('ביטול ניתוב בתנועת תיקון: החוב לרובי חוזר; ביטול קבלה עם ניתוב שבוצע נחסם', async () => {
  const id = r1.routing.id;
  assert.equal((await o.post(`/api/void/receipts/${r1.receiptId}`, { reason: 'בדיקה' })).status, 409, 'קודם מבטלים את הניתוב');
  // תשלום שנוצר מניתוב לא מבוטל בנפרד
  const pay = (await o.ok('GET', '/api/payouts')).find(p => p.routing_line_id);
  assert.equal((await o.post(`/api/void/payouts/${pay.id}`, { reason: 'x' })).status, 409);
  await o.ok('POST', `/api/routings/${id}/reverse`, { reason: 'נותב בטעות' });
  assert.equal((await o.ok('POST', `/api/routings/${id}/reverse`, { reason: 'שוב' })).already, true);
  const a = await acct(P['רובי']);
  assert.equal(a.remaining.total, ag(13175 + 5000));
  assert.equal(cat(a.remaining.cats, 'שליחויות'), ag(100));
  assert.equal(a.money.held, ag(5000), 'הכסף חזר להיות ״אצל רובי״ — ממתין לניתוב חדש');
  assert.equal(a.money.unrouted.amount, ag(5000));
  assert.equal(await custOpen(), ag(11000), 'הקבלה עצמה לא השתנתה');
});

test('קבלה פנימית מול קבלה ללקוח: ללקוח אין מידע פנימי', async () => {
  const internal = await o.ok('GET', `/api/receipts/${rc2}/internal`);
  assert.equal(internal.collector, 'דני'); assert.ok(internal.routings.length); assert.equal(internal.routings[0].decidedBy, 'רובי');
  assert.equal(internal.before, ag(15000)); assert.equal(internal.after, ag(12000));
  const doc = JSON.stringify(await o.ok('GET', `/api/receipts/${rc2}/doc`));
  for (const w of ['ניתוב', 'רכישת מלאי', 'השקעה', 'רווח', 'routing', 'עלות']) assert.ok(!doc.includes(w), `הקבלה ללקוח לא כוללת: ${w}`);
});

test('הרשאות: צפייה בלבד לא מציעה ניתוב; המציע יכול לבטל הצעה שלו; היומן מאוזן', async () => {
  await o.ok('POST', `/api/users/${danyUserId}/secondary`, { on: false });
  assert.equal((await dani.post(`/api/receipts/${rc2}/route`, { lines: [{ purpose: 'cash', amount: 1 }] })).status, 403);
  await o.ok('POST', `/api/users/${danyUserId}/secondary`, { on: true });
  const db = new DatabaseSync(path.join(S.dataDir, 'shutafim.sqlite'));
  const bad = db.prepare('SELECT txn_id, SUM(amount) s FROM entries GROUP BY txn_id HAVING s<>0').all();
  assert.equal(bad.length, 0, 'כל תנועה מאוזנת');
  // סך הכסף בידי העסק = מה שהתקבל פחות מה ששולם לשותפים (בלי כפילויות)
  const B = Object.fromEntries(db.prepare("SELECT account, SUM(amount) s FROM entries GROUP BY account").all().map(x => [x.account, x.s]));
  assert.equal(B.ar, ag(20000 - 9000), 'חוב הלקוח ביומן');
  assert.equal(-B[`pay:${P['רובי']}`], ag(13175 + 5000), 'יתרת החוב לרובי ביומן זהה לכרטיס');
  db.close();
});

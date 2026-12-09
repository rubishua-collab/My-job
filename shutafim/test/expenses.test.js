// הוצאות ברמת הלקוח והעסקה: הוצאות בתוך מכירה חדשה, רווח לאחר הוצאות, מי נושא בעלות (עסק/לקוח/חלוקה),
// החזר לשותף ששילם מכיסו, עריכה, מחיקה ושחזור, הוצאה לעסקה ישנה, מניעת כפילויות, התחשבנות שותפים ושמירה אחרי הפעלה מחדש.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer, client, codeLogin, reauthBy, wait } from './helpers.js';
import { todayIL, addDays } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
let S, o, P = {}, prod, sale, cust;
const today = todayIL();
async function sens(c, method, url, body) {
  const r = await c.post(url, body);
  if (r.status === 403 && r.data.reauth) { await reauthBy(S, c); return c.ok(method, url, body); }
  if (r.status !== 200) throw new Error(`${url} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}
const dash = () => o.ok('GET', '/api/dashboard');
const saleOf = async (id) => o.ok('GET', `/api/sales/${id}`);
const partnerDue = async (pid) => (await o.ok('GET', '/api/partners/full')).partners.find(p => p.id === pid).expenseDue;

before(async () => { S = await startServer(); o = client(S.base); });
after(() => S.server.close());

test('הקמה: ראובן ושותף, מלאי בעלות 10,737.50 ליחידה', async () => {
  await o.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'ראובן', email: 'owner@example.com', password: 'StrongPass123', partnerName: 'שותף', productName: 'מוצר', plannedPrice: 16000 });
  await codeLogin(S, o, 'owner@example.com', 'StrongPass123');
  for (const p of (await o.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  await o.ok('POST', '/api/investments', { partnerId: P['ראובן'], amount: 60000, date: today, dest: 'cash' });
  prod = (await o.ok('GET', '/api/products'))[0];
  await o.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 4, unitCost: 10737.5, extraCost: 0, plannedPrice: 16000, funding: [{ source: 'cash', amount: 42950 }] });
});

test('מכירה חדשה עם 3 הוצאות (משלוח 75 מכיסו של ראובן, אריזה 25, דלק 50): רווח לאחר הוצאות 5,112.50 ואחוז רווח', async () => {
  const before = await dash();
  const out = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח א', phone: '050-1111111' }, productId: prod.id, date: today, qty: 1, unitPrice: 16000, sellerId: P['ראובן'], payMode: 'credit', creditDays: 30,
    expenses: [
      { category: 'משלוח / שליח', amount: 75, source: 'pocket', paidBy: P['ראובן'], payee: 'שליח מהיר', method: 'מזומן', time: '10:15' },
      { category: 'אריזה', amount: 25, source: 'cash' },
      { category: 'דלק', amount: 50, source: 'cash', description: 'נסיעה ללקוח' },
    ] });
  sale = out.sale; cust = out.customerId;
  assert.equal(out.expenses.length, 3);
  const s = await saleOf(out.id);
  assert.equal(s.net, ag(16000)); assert.equal(s.cost, ag(10737.5)); assert.equal(s.grossProfit, ag(5262.5));
  assert.equal(s.direct, ag(150)); assert.equal(s.netProfit, ag(5112.5));
  assert.equal(s.directExpenses.length, 3);
  assert.equal(s.directExpenses.find(e => e.category === 'משלוח / שליח').payee, 'שליח מהיר');
  // ההוצאות משויכות ללקוח ולעסקה
  assert.ok(s.directExpenses.every(e => e.customer_id === cust && e.sale_id === out.id));
  // חוב הלקוח לא משתנה בהוצאה על חשבון העסק
  const c = await o.ok('GET', `/api/customers/${cust}`);
  assert.equal(c.open, ag(16000));
  assert.equal(c.fin.expenses, ag(150)); assert.equal(c.fin.gross, ag(5262.5)); assert.equal(c.fin.profitAfter, ag(5112.5)); assert.equal(c.fin.pct, 32);
  assert.equal(c.fin.cogs, ag(10737.5)); assert.equal(c.fin.sales, ag(16000));
  assert.equal(c.expenseHistory.length, 3);
  // לוח הבקרה: הוצאות התקופה גדלו ב־150, הרווח קטן בהתאם
  const after = await dash();
  assert.equal(after.expenses - before.expenses, ag(150));
  // ראובן שילם 75 מכיסו — העסק חייב לו 75; הקופה ירדה רק ב־75 (אריזה + דלק)
  assert.equal(await partnerDue(P['ראובן']), ag(75));
  assert.equal(before.closing.cash - after.closing.cash, ag(75));
});

test('הוספת הוצאה נוספת, עריכה ומחיקה — הרווח מתעדכן בכל שלב; שחזור מחזיר אותה', async () => {
  const add = await o.ok('POST', '/api/expenses', { saleId: sale.id, category: 'עמלת סליקה', amount: 40, source: 'cash' });
  assert.equal((await saleOf(sale.id)).netProfit, ag(5072.5));
  await o.ok('POST', `/api/expenses/${add.id}/edit`, { amount: 60 });
  let s = await saleOf(sale.id); assert.equal(s.netProfit, ag(5052.5)); assert.equal(s.direct, ag(210));
  // מחיקה (ביטול) — הרווח חוזר, וההוצאה בסל המחזור
  await o.ok('POST', `/api/void/expenses/${add.id}`, { reason: 'נרשם בטעות' });
  s = await saleOf(sale.id); assert.equal(s.netProfit, ag(5112.5));
  const bin = await o.ok('GET', '/api/bin');
  const it = bin.items.find(x => x.entity === 'expense' && x.entityId === add.id);
  assert.ok(it, 'ההוצאה בסל המחזור');
  // שחזור מסל המחזור — נרשמת מחדש פעם אחת
  await o.ok('POST', '/api/bin/restore', { ids: [it.id] });
  s = await saleOf(sale.id); assert.equal(s.netProfit, ag(5052.5));
  const again = await o.post(`/api/expenses/${add.id}/restore`, {});
  assert.equal(again.status, 409, 'אין שחזור כפול');
  // מחיקה סופית של ההוצאה הזו לצורך המשך הבדיקות
  await o.ok('POST', `/api/void/expenses/${add.id}`, { reason: 'ניקוי' });
  assert.equal((await saleOf(sale.id)).netProfit, ag(5112.5));
  // היסטוריה: הוספה, עריכה, ביטול, שחזור — עם ערך קודם וחדש
  const h = await o.ok('GET', `/api/history/expense/${add.id}`);
  assert.ok(h.length >= 4);
  assert.ok(h.some(x => x.action === 'עריכת הוצאה' && x.before && x.after));
});

test('הוצאה על חשבון הלקוח: החוב גדל, הרווח לא משתנה; חלוקה: הלקוח נושא בחלק והעסק ביתרה — בלי ספירה כפולה', async () => {
  const s0 = await saleOf(sale.id), c0 = await o.ok('GET', `/api/customers/${cust}`), d0 = await dash();
  const full = await o.ok('POST', '/api/expenses', { saleId: sale.id, category: 'הובלה', amount: 200, source: 'cash', bearer: 'customer' });
  let s = await saleOf(sale.id), c = await o.ok('GET', `/api/customers/${cust}`);
  assert.equal(c.open - c0.open, ag(200), 'החוב גדל ב־200');
  assert.equal(s.netProfit, s0.netProfit, 'הרווח לא השתנה');
  assert.equal(s.charges, ag(200));
  // הרווח הכולל בלוח לא השתנה (ההוצאה 200 מול חיוב 200)
  const d1 = await dash();
  assert.equal(d1.profit, d0.profit);
  // חלוקה: הובלה 300, הלקוח 100 והעסק 200
  const sp = await o.ok('POST', '/api/expenses', { saleId: sale.id, category: 'הובלה', amount: 300, source: 'cash', bearer: 'split', chargeAmount: 100 });
  s = await saleOf(sale.id); c = await o.ok('GET', `/api/customers/${cust}`);
  assert.equal(c.open - c0.open, ag(300));
  assert.equal(s0.netProfit - s.netProfit, ag(200));
  assert.equal((await dash()).profit, d0.profit - ag(200));
  // חלוקה לא תקינה
  assert.equal((await o.post('/api/expenses', { saleId: sale.id, category: 'הובלה', amount: 50, bearer: 'split', chargeAmount: 50 })).status, 400);
  // חיוב בלי עסקה — נחסם
  assert.equal((await o.post('/api/expenses', { customerId: cust, category: 'הובלה', amount: 50, bearer: 'customer' })).status, 400);
  // עריכת החלק של הלקוח: 100 → 150 — החוב והרווח מתעדכנים פעם אחת
  await o.ok('POST', `/api/expenses/${sp.id}/edit`, { bearer: 'split', chargeAmount: 150 });
  c = await o.ok('GET', `/api/customers/${cust}`); s = await saleOf(sale.id);
  assert.equal(c.open - c0.open, ag(350)); assert.equal(s0.netProfit - s.netProfit, ag(150));
  // מעבר לעל חשבון העסק — החיוב יורד מהחוב
  await o.ok('POST', `/api/expenses/${sp.id}/edit`, { bearer: 'business' });
  c = await o.ok('GET', `/api/customers/${cust}`); s = await saleOf(sale.id);
  assert.equal(c.open - c0.open, ag(200)); assert.equal(s0.netProfit - s.netProfit, ag(300));
  // הלקוח משלם 150 מתוך החיוב (200): הקטנת החיוב מתחת לשולם נחסמת; ביטול ההוצאה נחסם עד ביטול התקבול
  const inst = (await saleOf(sale.id)).installments.find(i => i.id === (s.directExpenses.find(e => e.id === full.id)).charge_inst_id);
  await o.ok('POST', '/api/receipts', { customerId: cust, date: today, amount: 150, method: 'מזומן', receivedBy: P['ראובן'], dest: 'cash', allocations: [{ installmentId: inst.id, amount: 150 }] });
  assert.equal((await o.post(`/api/expenses/${full.id}/edit`, { bearer: 'split', chargeAmount: 100 })).status, 409);
  assert.equal((await o.post(`/api/void/expenses/${full.id}`, { reason: 'בדיקה' })).status, 409);
  // הקבלה מציגה את החיוב בנפרד, בלי עלויות או רווח
  const rc = (await o.ok('GET', `/api/customers/${cust}`)).receipts[0];
  const doc = await o.ok('GET', `/api/receipts/${rc.id}/doc`);
  const line = doc.snapshot ? doc.snapshot.lines[0] : doc.lines[0];
  assert.ok(line.extras.some(x => x.label === 'הובלה' && x.amount === ag(200)));
  assert.ok(!JSON.stringify(doc).includes('cogs') && !JSON.stringify(doc).includes('profit'));
  // ניקוי: מחיקת ההוצאה המחולקת (שהועברה לעסק)
  await o.ok('POST', `/api/void/expenses/${sp.id}`, { reason: 'ניקוי' });
});

test('מכירה בתשלום מלא עם הוצאה על חשבון הלקוח: התקבול כולל את החיוב והלקוח לא נשאר חייב', async () => {
  const out = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח ב' }, productId: prod.id, date: today, qty: 1, unitPrice: 16000, sellerId: P['ראובן'], payMode: 'full', payment: { method: 'מזומן', receivedBy: P['ראובן'], dest: 'cash' },
    expenses: [{ category: 'משלוח / שליח', amount: 80, bearer: 'customer' }, { category: 'אריזה', amount: 20 }] });
  const c = await o.ok('GET', `/api/customers/${out.customerId}`);
  assert.equal(c.open, 0); assert.equal(c.paid, ag(16080));
  assert.equal(c.receipts.length, 1); assert.equal(c.receipts[0].amount, ag(16080));
  const s = await saleOf(out.id);
  assert.equal(s.netProfit, ag(16000 - 10737.5 - 20));
});

test('הוצאה לעסקה ישנה שכבר שולמה במלואה — מכרטיס הלקוח', async () => {
  const c0 = await o.ok('GET', '/api/customers'), lb = c0.find(x => x.name === 'לקוח ב');
  const full = await o.ok('GET', `/api/customers/${lb.id}`);
  const s0 = full.sales[0];
  await o.ok('POST', '/api/expenses', { saleId: s0.id, category: 'תיקונים', amount: 120, date: addDays(today, -1), source: 'cash', description: 'תיקון אחרי מסירה' });
  const s1 = await saleOf(s0.id);
  assert.equal(s0.netProfit - s1.netProfit, ag(120));
  const c = await o.ok('GET', `/api/customers/${lb.id}`);
  assert.equal(c.open, 0, 'הלקוח עדיין לא חייב');
  // הוצאה ללקוח בלי עסקה מסוימת — נכללת ברווח הלקוח
  await o.ok('POST', '/api/expenses', { customerId: lb.id, category: 'נסיעות', amount: 30, source: 'cash' });
  const c2 = await o.ok('GET', `/api/customers/${lb.id}`);
  assert.equal(c.fin.profitAfter - c2.fin.profitAfter, ag(30));
  assert.equal(c2.expenseHistory.length, 4);
});

test('לחיצה כפולה: אותו מפתח פעולה יוצר הוצאה אחת בלבד; גם מכירה עם הוצאות', async () => {
  const n0 = (await o.ok('GET', '/api/expenses')).length;
  const body = { saleId: sale.id, category: 'אחסנה', amount: 10, source: 'cash' };
  const [a, b] = await Promise.all([o.post('/api/expenses', body, { 'Idempotency-Key': 'dbl-1' }), o.post('/api/expenses', body, { 'Idempotency-Key': 'dbl-1' })]);
  assert.ok([a.status, b.status].includes(200));
  await wait(20);
  assert.equal((await o.ok('GET', '/api/expenses')).length, n0 + 1);
  const sb = { customerId: cust, productId: prod.id, date: today, qty: 1, unitPrice: 15000, sellerId: P['ראובן'], payMode: 'credit', creditDays: 10, expenses: [{ category: 'אריזה', amount: 5 }] };
  const e0 = (await o.ok('GET', '/api/expenses')).length;
  const r1 = await o.post('/api/sales', sb, { 'Idempotency-Key': 'sale-dbl' });
  const r2 = await o.post('/api/sales', sb, { 'Idempotency-Key': 'sale-dbl' });
  assert.equal(r1.status, 200); assert.equal(r2.data.id, r1.data.id);
  assert.equal((await o.ok('GET', '/api/expenses')).length, e0 + 1);
});

test('החזר לשותף: סטטוס ״טרם הוחזר״ → ״הוחזר״; ההחזר לא מוריד את הרווח שוב', async () => {
  let list = await o.ok('GET', `/api/expenses?partner=${P['ראובן']}&reimb=open`);
  assert.equal(list.length, 1); assert.equal(list[0].reimbStatus, 'open');
  const d0 = await dash();
  await o.ok('POST', '/api/payouts', { kind: 'reimburse', partnerId: P['ראובן'], amount: 75, date: today, source: 'cash' });
  list = await o.ok('GET', `/api/expenses?partner=${P['ראובן']}`);
  assert.equal(list[0].reimbStatus, 'done');
  assert.equal((await o.ok('GET', `/api/expenses?partner=${P['ראובן']}&reimb=open`)).length, 0);
  const d1 = await dash();
  assert.equal(d1.profit, d0.profit, 'ההחזר אינו הוצאה נוספת');
  assert.equal(d1.expenses, d0.expenses);
  assert.equal(await partnerDue(P['ראובן']), 0);
});

test('סינון וחיפוש: לקוח, סוג, סכום, אמצעי תשלום, עסקה, כללית', async () => {
  await o.ok('POST', '/api/expenses', { category: 'שכירות מחסן', amount: 500, source: 'cash', method: 'העברה בנקאית', payee: 'בעל המחסן' });
  assert.equal((await o.ok('GET', '/api/expenses?link=general')).length, 1);
  assert.ok((await o.ok('GET', `/api/expenses?customer=${cust}`)).every(e => e.customer_id === cust));
  assert.equal((await o.ok('GET', `/api/expenses?sale=${sale.id}&category=${encodeURIComponent('דלק')}`)).length, 1);
  assert.ok((await o.ok('GET', '/api/expenses?min=100&max=600')).every(e => e.amount >= ag(100) && e.amount <= ag(600)));
  assert.equal((await o.ok('GET', `/api/expenses?method=${encodeURIComponent('העברה בנקאית')}`)).length, 1);
  assert.equal((await o.ok('GET', `/api/expenses?q=${encodeURIComponent('בעל המחסן')}`)).length, 1);
  assert.ok((await o.ok('GET', '/api/expenses?voided=1')).every(e => e.voided_at));
  // קטגוריה חדשה נשמרת לשימוש עתידי
  const meta = await o.ok('GET', '/api/meta');
  assert.ok(meta.categories.includes('שכירות מחסן'));
  assert.ok(meta.expenseTypes.includes('עמלת סליקה') && meta.expenseTypes.includes('הוצאה אחרת'));
  // ייצוא לאקסל
  const res = await fetch(S.base + '/api/expenses.csv', { headers: { Cookie: o.cookie } });
  assert.equal(res.status, 200);
  const txt = await res.text();
  assert.ok(txt.includes('שכירות מחסן') && txt.includes('סוג הוצאה'));
});

test('התחשבנות שותפים לתקופה: שילם מכיסו, הוחזר, יתרה, סך הוצאות, רווח לחלוקה וחלוקה לפי אחוזים', async () => {
  const st = await o.ok('GET', `/api/expenses/settlement?from=${addDays(today, -7)}&to=${today}`);
  const r = st.partners.find(p => p.id === P['ראובן']);
  assert.equal(r.pocketPeriod, ag(75)); assert.equal(r.reimbursedPeriod, ag(75)); assert.equal(r.due, 0);
  const d = await o.ok('GET', `/api/dashboard?from=${addDays(today, -7)}&to=${today}`);
  assert.equal(st.expenses, d.expenses); assert.equal(st.profit, d.profit);
  assert.equal(st.profit, st.sales - st.cogs - st.expenses);
  const sumShares = st.partners.reduce((a, p) => a + p.share, 0);
  assert.ok(Math.abs(sumShares - st.profit) <= st.partners.length, 'חלוקה לפי אחוזים מסתכמת לרווח');
  assert.equal(st.partners.reduce((a, p) => a + p.pct, 0), 100);
  assert.equal(st.fromPocket, ag(75));
  assert.equal(st.charged, ag(280)); // 200 הובלה + 80 משלוח
});

test('תקופה סגורה: אי אפשר להוסיף או לשנות הוצאה בתאריך שבחשבון סגור', async () => {
  const d = addDays(today, -40);
  S.app.db.prepare("INSERT INTO closings(type,start,end,status,closed_at) VALUES('custom',?,?,'closed',?)").run(addDays(d, -3), addDays(d, 3), Date.now());
  const r = await o.post('/api/expenses', { category: 'דלק', amount: 10, date: d });
  assert.equal(r.status, 409);
  assert.ok(r.data.error.includes('חשבון סגור'));
  S.app.db.prepare("DELETE FROM closings WHERE start=?").run(addDays(d, -3));
});

test('הרשאות: צופה רואה אבל לא יכול להוסיף, לערוך או למחוק הוצאה', async () => {
  // משתמש צפייה ללא שיוך לשותף
  await o.ok('POST', '/api/invites', { email: 'viewer@example.com', name: 'צופה', partnerId: 'none', role: 'viewer' });
  const m = S.mail.last('viewer@example.com');
  const v = client(S.base);
  await v.ok('POST', `/api/join/${S.mail.tokenOf(m)}/complete`, { code: S.mail.codeOf(m), username: 'viewer1', password: 'ViewerPass123', name: 'צופה' });
  assert.ok((await v.ok('GET', '/api/expenses')).length > 0);
  assert.equal((await v.post('/api/expenses', { category: 'דלק', amount: 10 })).status, 403);
  const any = (await o.ok('GET', '/api/expenses'))[0];
  assert.equal((await v.post(`/api/expenses/${any.id}/edit`, { amount: 1 })).status, 403);
  assert.equal((await v.post(`/api/void/expenses/${any.id}`, { reason: 'x' })).status, 403);
});

test('אדמין משני: מכירה עם הוצאות הופכת לבקשה; רק אחרי אישור נרשמות המכירה וההוצאות, והמנהל מקבל התראה', async () => {
  await o.ok('POST', '/api/invites', { email: 'sec@example.com', name: 'שותף', partnerId: P['שותף'], role: 'secondary' });
  const m = S.mail.last('sec@example.com');
  const sc = client(S.base);
  await sc.ok('POST', `/api/join/${S.mail.tokenOf(m)}/complete`, { code: S.mail.codeOf(m), username: 'sec1', password: 'SecPass12345', name: 'שותף' });
  const e0 = (await o.ok('GET', '/api/expenses')).length, d0 = await dash();
  const sub = await sc.ok('POST', '/api/sales', { customerId: cust, productId: prod.id, date: today, qty: 1, unitPrice: 15500, sellerId: P['ראובן'], payMode: 'credit', creditDays: 30,
    expenses: [{ category: 'משלוח / שליח', amount: 60, source: 'pocket', paidBy: P['שותף'] }] });
  assert.equal(sub.pending, true);
  assert.equal((await o.ok('GET', '/api/expenses')).length, e0, 'לא נרשם לפני אישור');
  const ev = await o.ok('GET', '/api/events?kind=request');
  assert.ok(ev.items.length > 0, 'המנהל קיבל התראה');
  const rq = await o.ok('GET', `/api/requests/${sub.requestId}`);
  await sens(o, 'POST', `/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash });
  assert.equal((await o.ok('GET', '/api/expenses')).length, e0 + 1);
  assert.equal(await partnerDue(P['שותף']), ag(60));
  const d1 = await dash();
  assert.equal(d1.expenses - d0.expenses, ag(60));
});

test('הנתונים נשמרים אחרי הפעלה מחדש והתנתקות', async () => {
  const before = { exp: await o.ok('GET', '/api/expenses'), sale: await saleOf(sale.id), cust: await o.ok('GET', `/api/customers/${cust}`) };
  await o.ok('POST', '/api/auth/logout', {});
  const { createApp } = await import('../server/index.js?' + Date.now());
  const app2 = createApp({ dataDir: S.dataDir });
  const srv = http.createServer((q, s) => app2.handle(q, s));
  await new Promise(f => srv.listen(0, f));
  const c = client(`http://localhost:${srv.address().port}`);
  await codeLogin(S, c, 'owner@example.com', 'StrongPass123');
  const exp = await c.ok('GET', '/api/expenses');
  assert.deepEqual(exp.map(e => [e.id, e.amount, e.chargeAmount, e.time, e.payee]), before.exp.map(e => [e.id, e.amount, e.chargeAmount, e.time, e.payee]));
  const s = await c.ok('GET', `/api/sales/${sale.id}`);
  assert.equal(s.netProfit, before.sale.netProfit);
  const cu = await c.ok('GET', `/api/customers/${cust}`);
  assert.deepEqual(cu.fin, before.cust.fin);
  srv.close(); await wait(10);
  await codeLogin(S, o, 'owner@example.com', 'StrongPass123');
});

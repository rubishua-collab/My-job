// בדיקת הקבלה מסעיף 9 — מריצה את הדוגמה מקצה לקצה מול השרת האמיתי ובודקת את היתרות בפועל.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, secretOf, code, fakePushDevice, wait } from './helpers.js';
import { todayIL, addMonths, totpNow } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
let S, owner, partner, anon, ownerSecret, partnerSecret, device, P = {}, customerId, saleId;
const today = todayIL();

before(async () => { S = await startServer(); owner = client(S.base); partner = client(S.base); anon = client(S.base); device = await fakePushDevice(); });
after(() => { S.server.close(); device.close(); });

test('הקמה ראשונית מאובטחת של המנהל הראשי + אימות דו-שלבי', async () => {
  assert.equal((await anon.get('/api/setup/status')).data.needed, true);
  const bad = await anon.post('/api/setup', { setupCode: 'wrong', name: 'א', email: 'a@x.co', password: 'Passw0rd123' });
  assert.equal(bad.status, 403);
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'שותף א׳', email: 'owner@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מוצר', plannedPrice: 90 });
  // לפני אימות דו-שלבי אין גישה לנתונים
  assert.equal((await owner.get('/api/dashboard')).status, 401);
  const t = await owner.ok('POST', '/api/auth/totp/start');
  ownerSecret = secretOf(t.secret);
  const conf = await owner.ok('POST', '/api/auth/totp/confirm', { code: code(ownerSecret) });
  assert.equal(conf.recovery.length, 8);
  const me = await owner.ok('GET', '/api/me');
  assert.equal(me.me.role, 'owner');
  for (const p of me.partners) P[p.name] = p.id;
  // הקמה שנייה חסומה בשרת
  assert.equal((await anon.post('/api/setup', { setupCode: 'test-setup-1234', name: 'x', email: 'x@x.co', password: 'Passw0rd123' })).status, 403);
});

test('חיבור הטלפון של המנהל ושליחת התראת בדיקה', async () => {
  await owner.ok('POST', '/api/push/subscribe', { sub: device.sub, label: 'אייפון' });
  const ev = await owner.ok('POST', '/api/push/test');
  assert.equal(ev.delivery, 'sent');
  assert.equal(device.received.length, 1);
  assert.match(device.received[0].payload.body, /התראת בדיקה/);
});

test('אדם ללא הזמנה חסום', async () => {
  assert.equal((await anon.get('/api/customers')).status, 401);
  assert.equal((await anon.get('/api/dashboard')).status, 401);
  assert.equal((await anon.get('/api/files/1')).status, 401);
  assert.equal((await anon.post('/api/register', { email: 'x@y.co', password: 'Passw0rd123' })).status, 404);
  assert.equal((await anon.get('/api/join/not-a-real-token')).status, 404);
  assert.equal((await anon.post('/api/auth/login', { login: 'owner@example.com', password: 'nope' })).status, 401);
  const r = await anon.post('/api/auth/login', { login: 'owner@example.com', password: 'StrongPass123' });
  assert.equal(r.data.need2fa, true); // סיסמה נכונה בלי קוד — אין חיבור
  assert.equal((await anon.get('/api/customers')).status, 401);
  // בקשת שינוי בלי הכותרת המיוחדת (ניסיון מאתר זר) נחסמת
  const res = await fetch(S.base + '/api/investments', { method: 'POST', headers: { Cookie: owner.cookie, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(res.status, 403);
});

test('הזמנת השותף: אישית, חד-פעמית, מוגבלת בזמן וקשורה לפרטי הקשר', async () => {
  const inv = await owner.ok('POST', '/api/invites', { partnerId: P['שותף ב׳'], contactType: 'email', contact: 'Partner@Example.com', hours: 48 });
  const token = inv.link.split('/join/')[1];
  const info = await partner.ok('GET', `/api/join/${token}`);
  assert.equal(info.contactType, 'email');
  // פרטי קשר אחרים לא מקבלים קוד
  assert.equal((await partner.post(`/api/join/${token}/send`, { contact: 'other@example.com' })).status, 400);
  const sent = await partner.ok('POST', `/api/join/${token}/send`, { contact: 'partner@example.com' });
  assert.equal(sent.manual, true); // אין שירות דוא״ל בבדיקה — הקוד מוצג רק למנהל
  const list = await owner.ok('GET', '/api/invites');
  const mc = list.find(i => i.id === inv.id).manualCode;
  assert.match(mc, /^\d{6}$/);
  assert.equal((await partner.post(`/api/join/${token}/complete`, { password: 'PartnerPass99' })).status, 400); // בלי אימות
  await partner.ok('POST', `/api/join/${token}/verify`, { code: mc });
  await partner.ok('POST', `/api/join/${token}/complete`, { password: 'PartnerPass99', name: 'שותף ב׳' });
  const t = await partner.ok('POST', '/api/auth/totp/start');
  partnerSecret = secretOf(t.secret);
  await partner.ok('POST', '/api/auth/totp/confirm', { code: code(partnerSecret) });
  // שימוש חוזר בהזמנה נחסם
  assert.equal((await anon.get(`/api/join/${token}`)).status, 404);
  assert.equal((await owner.ok('GET', '/api/invites')).find(i => i.id === inv.id).status, 'used');
  // ברירת מחדל: צפייה בלבד
  assert.equal((await partner.post('/api/expenses', { amount: 1, category: 'אחר' })).status, 403);
  // לשותף יש התראות משלו (החלטות על בקשותיו), אבל אי אפשר להשתלט על המכשיר של המנהל
  assert.equal((await partner.get('/api/push/key')).status, 200);
  assert.equal((await partner.post('/api/push/subscribe', { sub: device.sub })).status, 403);
  assert.equal((await partner.get('/api/users')).status, 403);
  assert.equal((await partner.post('/api/invites', { contactType: 'email', contact: 'z@z.co' })).status, 403);
  assert.equal((await partner.get('/api/dashboard')).status, 200);
});

test('השקעות ורכישה: 3,000 + 2,000, קנינו 100 יחידות ב־50 ₪', async () => {
  await owner.ok('POST', '/api/investments', { partnerId: P['שותף א׳'], amount: 3000, date: today, dest: 'cash' });
  await owner.ok('POST', '/api/investments', { partnerId: P['שותף ב׳'], amount: 2000, date: today, dest: 'cash' });
  const prod = (await owner.ok('GET', '/api/products'))[0];
  const p = await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק כללי' }, productId: prod.id, date: today, qty: 100, unitCost: 50, extraCost: 0, plannedPrice: 90, funding: [{ source: 'cash', amount: 5000 }] });
  assert.equal(p.stock.qty, 100);
  assert.equal(p.stock.avgCost, ag(50));
  const d = await owner.ok('GET', '/api/dashboard');
  assert.equal(d.units.left, 100);
  assert.equal(d.closing.cash, 0);
  const parts = await owner.ok('GET', '/api/partners');
  assert.equal(parts.find(x => x.id === P['שותף א׳']).invested, ag(3000));
  assert.equal(parts.find(x => x.id === P['שותף ב׳']).invested, ag(2000));
  assert.equal(parts.find(x => x.id === P['שותף א׳']).investPct, 60);
});

test('מכירה: 10 יחידות ב־90 ₪, 300 ₪ מיד ושני תשלומים חודשיים של 300 ₪', async () => {
  const prod = (await owner.ok('GET', '/api/products'))[0];
  const body = { newCustomer: { name: 'לקוח לדוגמה', phone: '052-1234567' }, productId: prod.id, date: today, qty: 10, unitPrice: 90, discount: 0, sellerId: P['שותף א׳'],
    payMode: 'installments', down: { amount: 300, method: 'מזומן', receivedBy: P['שותף א׳'], dest: 'cash' }, count: 2, freq: 'month', firstDue: addMonths(today, 1) };
  const key = 'sale-' + Date.now();
  const s = await owner.ok('POST', '/api/sales', body, { 'Idempotency-Key': key });
  // לחיצה כפולה / שליחה חוזרת אחרי ניתוק: אותו מפתח לא רושם מכירה שנייה
  const again = await owner.ok('POST', '/api/sales', body, { 'Idempotency-Key': key });
  assert.equal(again.id, s.id); assert.equal(again.replayed, true);
  customerId = s.customerId; saleId = s.id;
  assert.equal((await owner.ok('GET', '/api/products'))[0].qty, 90);
  const cu = await owner.ok('GET', `/api/customers/${customerId}`);
  assert.equal(cu.sales.length, 1);
  assert.equal(cu.units, 10);
  assert.equal(cu.value, ag(900));
  assert.equal(cu.paid, ag(300));
  assert.equal(cu.open, ag(600));
  const open = cu.sales[0].installments.filter(i => !i.is_down);
  assert.deepEqual(open.map(i => [i.due_date, i.amount, i.status]), [[addMonths(today, 1), ag(300), 'planned'], [addMonths(today, 2), ag(300), 'planned']]);
  assert.equal(cu.sales[0].unitCost, ag(50));
  const list = await owner.ok('GET', '/api/customers?q=1234567');
  assert.equal(list.length, 1); assert.equal(list[0].nextDue, addMonths(today, 1));
});

test('הוצאה של 100 ₪ מהקופה: רווח 300 ₪, בקופה 200 ₪, אפשר לחלק 200 ₪', async () => {
  await owner.ok('POST', '/api/expenses', { date: today, amount: 100, category: 'שילוח', description: 'משלוח', source: 'cash' });
  const d = await owner.ok('GET', '/api/dashboard');
  assert.equal(d.sales, ag(900));
  assert.equal(d.cogs, ag(500));
  assert.equal(d.expenses, ag(100));
  assert.equal(d.profit, ag(300));
  assert.equal(d.collected, ag(300));
  assert.equal(d.ar, ag(600));
  assert.equal(d.salesOpenCredit, ag(600));
  assert.equal(d.closing.cash, ag(200));
  assert.equal(d.distributable.amount, ag(200));
  assert.equal(d.forecast, 90 * (ag(90) - ag(50)));
  // פירוט: הסכום נבנה מהתנועות
  const dr = await owner.ok('GET', '/api/drill?key=profit');
  assert.equal(dr.total, ag(300));
  assert.equal((await owner.ok('GET', '/api/drill?key=distributable')).total, ag(200));
});

test('סגירת חשבון וחלוקה 60%/40% מתוך 200 ₪', async () => {
  const pre = await owner.ok('GET', '/api/closings/preview');
  assert.equal(pre.distributable.amount, ag(200));
  assert.equal(pre.report.opening.total, 0);
  const body = { recon: { cash: 200, held: { [P['שותף א׳']]: 0, [P['שותף ב׳']]: 0 } }, distribution: { amount: 200, pcts: { [P['שותף א׳']]: 60, [P['שותף ב׳']]: 40 } } };
  // אישור חלוקה דורש אימות חוזר (בבדיקה האימות פג אחרי 2 שניות)
  await wait(2100);
  const noAuth = await owner.post('/api/closings', body);
  assert.equal(noAuth.status, 403, JSON.stringify(noAuth.data)); assert.equal(noAuth.data.reauth, true);
  await owner.ok('POST', '/api/auth/reauth', { code: code(ownerSecret) });
  // אחוזים שלא מסתכמים ל־100% נדחים
  assert.equal((await owner.post('/api/closings', { ...body, distribution: { amount: 200, pcts: { [P['שותף א׳']]: 60, [P['שותף ב׳']]: 30 } } })).status, 400);
  // התאמת קופה עם פער דורשת הסבר
  assert.equal((await owner.post('/api/closings', { ...body, recon: { cash: 190, held: { [P['שותף א׳']]: 0, [P['שותף ב׳']]: 0 } } })).status, 400);
  const [c1, c2] = await Promise.all([owner.post('/api/closings', body, { 'Idempotency-Key': 'close-a' }), owner.post('/api/closings', body, { 'Idempotency-Key': 'close-b' })]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]); // סגירה כפולה נחסמת
  const cl = (c1.status === 200 ? c1 : c2).data;
  assert.deepEqual(cl.pay.map(l => [l.name, l.amount, l.status]), [['שותף א׳', ag(120), 'אושרה חלוקה'], ['שותף ב׳', ag(80), 'אושרה חלוקה']]);
  // אי אפשר לחלק שוב את אותו רווח
  const d1 = await owner.ok('GET', '/api/dashboard');
  assert.equal(d1.distributable.amount, 0);
  assert.equal(d1.distributable.unallocated, ag(100));
  // סימון העברה לכל שותף בנפרד
  await owner.ok('POST', `/api/closings/${cl.id}/pay`, { partnerId: P['שותף א׳'], source: 'cash' });
  let v = await owner.ok('GET', `/api/closings/${cl.id}`);
  assert.equal(v.pay[0].status, 'הכסף הועבר'); assert.equal(v.pay[1].status, 'אושרה חלוקה');
  assert.equal((await owner.post(`/api/closings/${cl.id}/pay`, { partnerId: P['שותף א׳'], amount: 1, source: 'cash' })).status, 409); // אין משיכה כפולה
  await owner.ok('POST', `/api/closings/${cl.id}/pay`, { partnerId: P['שותף ב׳'], source: 'cash' });
  v = await owner.ok('GET', `/api/closings/${cl.id}`);
  assert.ok(v.pay.every(l => l.remaining === 0));
  const d2 = await owner.ok('GET', '/api/dashboard');
  assert.equal(d2.closing.cash, 0);
  assert.equal(d2.distributable.unallocated, ag(100));
  assert.equal(d2.distributable.amount, 0);
  assert.match(d2.distributable.why, /אין מזומן פנוי/);
  // מעבר לחשבון חודשי לא מאפשר לסגור שוב את אותם ימים
  const pm = await owner.ok('GET', '/api/closings/preview?type=month');
  assert.ok(pm.from > cl.end || pm.existing);
  // רישום בתוך תקופה סגורה נחסם
  assert.equal((await owner.post('/api/expenses', { date: today, amount: 5, category: 'אחר', source: 'cash' })).status, 409);
});

test('קבלת יתרת החוב של 600 ₪: החוב מתאפס, הקופה גדלה, אין מכירה נוספת, הרווח שטרם הוקצה נשאר 100 ₪', async () => {
  const date = addMonths(today, 1);
  // שני תקבולים במקביל על אותו חוב — רק אחד נרשם
  const [a, b] = await Promise.all([
    owner.post('/api/receipts', { customerId, date, amount: 600, method: 'העברה בנקאית', receivedBy: P['שותף א׳'], dest: 'cash' }, { 'Idempotency-Key': 'r1' }),
    owner.post('/api/receipts', { customerId, date, amount: 600, method: 'העברה בנקאית', receivedBy: P['שותף א׳'], dest: 'cash' }, { 'Idempotency-Key': 'r2' }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 400]);
  const cu = await owner.ok('GET', `/api/customers/${customerId}`);
  assert.equal(cu.open, 0); assert.equal(cu.paid, ag(900)); assert.equal(cu.sales.length, 1);
  const d = await owner.ok('GET', `/api/dashboard?from=${today}&to=${addMonths(today, 3)}`);
  assert.equal(d.closing.cash, ag(600));
  assert.equal(d.ar, 0);
  assert.equal(d.distributable.unallocated, ag(100));
  const dn = await owner.ok('GET', `/api/dashboard?from=${date}&to=${date}`);
  assert.equal(dn.collected, ag(600)); assert.equal(dn.sales, 0); // הגבייה מופיעה בתקופה שבה התקבלה, בלי מכירה
});

test('תשלום ששולם לשותף ישירות והעברתו לקופה אינה נספרת כגבייה נוספת', async () => {
  const prod = (await owner.ok('GET', '/api/products'))[0];
  const d = addMonths(today, 1);
  // הסחורה נמצאת אצל שותף א׳ (קלט ברכישה); שותף ב׳ מכר — המסירה נרשמת מהמיקום שבו היא נמצאת בפועל
  const locA = (await owner.ok('GET', '/api/locations')).find(l => l.partnerId === P['שותף א׳']).id;
  assert.equal((await owner.post('/api/sales', { customerId, productId: prod.id, date: d, qty: 1, unitPrice: 100, sellerId: P['שותף ב׳'], payMode: 'credit', creditDays: 14 })).status, 409);
  const s = await owner.ok('POST', '/api/sales', { customerId, productId: prod.id, date: d, qty: 1, unitPrice: 100, sellerId: P['שותף ב׳'], fromLoc: locA, payMode: 'credit', creditDays: 14 });
  assert.equal(s.sale.creditDays, 14);
  await owner.ok('POST', '/api/receipts', { customerId, date: d, amount: 100, method: 'מזומן', receivedBy: P['שותף ב׳'], dest: 'held' });
  let parts = await owner.ok('GET', '/api/partners');
  assert.equal(parts.find(x => x.id === P['שותף ב׳']).held, ag(100));
  await owner.ok('POST', '/api/transfers', { partnerId: P['שותף ב׳'], date: d, amount: 100 });
  parts = await owner.ok('GET', '/api/partners');
  assert.equal(parts.find(x => x.id === P['שותף ב׳']).held, 0);
  const dd = await owner.ok('GET', `/api/dashboard?from=${d}&to=${d}`);
  assert.equal(dd.collected, ag(700));
  // שותף ששילם לספק מכיסו: מלאי + השקעה בפעולה אחת, בלי הפקדה לקופה
  const before = (await owner.ok('GET', `/api/dashboard?from=${d}&to=${d}`)).closing.cash;
  await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק כללי' }, productId: prod.id, date: d, qty: 10, unitCost: 70, funding: [{ source: 'partner', partnerId: P['שותף ב׳'], amount: 400 }, { source: 'partner', partnerId: P['שותף א׳'], amount: 300 }] });
  const after = await owner.ok('GET', `/api/dashboard?from=${d}&to=${d}`);
  assert.equal(after.closing.cash, before);
  assert.equal(after.investments, ag(700));
  parts = await owner.ok('GET', '/api/partners');
  assert.equal(parts.find(x => x.id === P['שותף ב׳']).invested, ag(2400));
  // עלות ממוצעת משוקללת: 89 יח׳ × 50 + 10 × 70
  const prod2 = (await owner.ok('GET', '/api/products'))[0];
  assert.equal(prod2.qty, 99);
  assert.ok(Math.abs(prod2.avgCost - (89 * ag(50) + 10 * ag(70)) / 99) < 1e-6);
  // מכירה קודמת שומרת את עלות היחידה שלה
  assert.equal((await owner.ok('GET', `/api/sales/${saleId}`)).unitCost, ag(50));
});

// המנהל פותח את הבקשה ומאשר בדיוק את הגרסה שראה
async function approve(reqId, note) {
  const v = await owner.ok('GET', `/api/requests/${reqId}`);
  return owner.ok('POST', `/api/requests/${reqId}/approve`, { version: v.version, hash: v.hash, note });
}

test('השותף כאדמין משני בפיקוח מבקש לשנות אחוזים → התראה כללית, שינוי רק אחרי אישור, רישום לפני/אחרי', async () => {
  const users = await owner.ok('GET', '/api/users');
  const pu = users.find(u => u.role === 'partner');
  const noRe = await owner.post(`/api/users/${pu.id}/secondary`, { on: true });
  // אימות חוזר נשאר בתוקף מהסגירה (5 דקות) — אם פג, מזינים קוד
  if (noRe.status === 403) { await owner.ok('POST', '/api/auth/reauth', { code: code(ownerSecret) }); await owner.ok('POST', `/api/users/${pu.id}/secondary`, { on: true }); }
  // השותף לא יכול לתת לעצמו הרשאות
  assert.equal((await partner.post(`/api/users/${pu.id}/secondary`, { on: true })).status, 403);
  const n0 = device.received.length;
  const sub = await partner.ok('POST', '/api/partners/pcts', { pcts: { [P['שותף א׳']]: 55, [P['שותף ב׳']]: 45 } });
  assert.equal(sub.pending, true);
  await wait(300);
  assert.equal(device.received.length, n0 + 1); // התראה אחת לבקשה
  const push = device.received.at(-1).payload;
  assert.match(push.body, /בקשת אחוזי חלוקת רווח חדשה ממתינה לאישורך/);
  assert.doesNotMatch(push.body.replace(/ · \d\d:\d\d$/, ''), /לקוח לדוגמה|55|45|שותף/); // מסך הנעילה לא חושף פרטים (בלי השעה)
  assert.equal(push.url, `/#/requests/${sub.requestId}`);
  // עד האישור — האחוזים לא השתנו
  assert.equal((await owner.ok('GET', '/api/audit?q=' + encodeURIComponent('אחוזי'))).length, 0);
  const rq = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  assert.equal(rq.user, 'שותף ב׳');
  assert.match(rq.items[0].summary, /עודכן מ־50% ל־55%/);
  assert.match(rq.items[0].summary, /עודכן מ־50% ל־45%/);
  assert.ok(rq.needsReauth);
  // השותף לא מאשר את הבקשה של עצמו
  assert.equal((await partner.post(`/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash })).status, 403);
  // שינוי אחוזים הוא פעולה רגישה: אישור דורש אימות חוזר
  await wait(2100);
  assert.equal((await owner.post(`/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash })).status, 403);
  await owner.ok('POST', '/api/auth/reauth', { code: code(ownerSecret) });
  await owner.ok('POST', `/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash });
  const audit = await owner.ok('GET', '/api/audit?q=' + encodeURIComponent('אחוזי'));
  assert.deepEqual(audit[0].before, { 'שותף א׳': 50, 'שותף ב׳': 50 });
  assert.deepEqual(audit[0].after, { 'שותף א׳': 55, 'שותף ב׳': 45 });
  assert.equal(audit[0].user_name, 'שותף ב׳');
  assert.equal(audit[0].approved_name, 'שותף א׳'); // שם המנהל הראשי בבדיקה
  assert.equal(audit[0].request_id, sub.requestId);
  // השותף רואה את ההחלטה בתוך הבקשה
  const mine = await partner.ok('GET', `/api/requests/${sub.requestId}`);
  assert.equal(mine.status, 'approved');
  // השותף לא יכול למחוק היסטוריה או להשתיק
  assert.throws(() => S.app.db.prepare('DELETE FROM events').run());
  assert.throws(() => S.app.db.prepare('DELETE FROM audit').run());
  assert.throws(() => S.app.db.prepare('DELETE FROM request_log').run());
  assert.throws(() => S.app.db.prepare('DELETE FROM requests').run());
  assert.throws(() => S.app.db.prepare('UPDATE entries SET amount=0').run());
  // השותף לא יכול לנתק את הטלפון של המנהל
  const od = (await owner.ok('GET', '/api/push/devices')).devices;
  await partner.post('/api/push/remove', { id: od[0].id });
  assert.equal((await owner.ok('GET', '/api/push/devices')).devices.length, od.length);
});

test('עריכת הוצאה ע״י השותף: ״סכום הוצאה עודכן מ־200 ₪ ל־350 ₪״ בבקשה, וכשל משלוח נשמר לניסיון חוזר', async () => {
  const d = addMonths(today, 1);
  const s1 = await partner.ok('POST', '/api/expenses', { date: d, amount: 200, category: 'פרסום', description: 'מודעה', source: 'pocket', paidBy: P['שותף ב׳'] });
  assert.equal(s1.pending, true);
  assert.equal((await owner.ok('GET', '/api/partners')).find(x => x.id === P['שותף ב׳']).expenseDue, 0); // עוד לא אושר
  const a1 = await approve(s1.requestId);
  const id = a1.result.items[0].id;
  const parts = await owner.ok('GET', '/api/partners');
  assert.equal(parts.find(x => x.id === P['שותף ב׳']).expenseDue, ag(200));
  device.failNext(1);
  const n0 = device.received.length;
  const s2 = await partner.ok('POST', `/api/expenses/${id}/edit`, { amount: 350, reason: 'טעות בהקלדה' });
  await wait(200);
  let evs = (await owner.ok('GET', '/api/events')).items;
  const ev = evs.find(e => e.link === `#/requests/${s2.requestId}`);
  assert.ok(ev, 'האירוע נשמר במרכז ההתראות');
  assert.match(ev.detail, /סכום הוצאה עודכן מ־200 ₪ ל־350 ₪/);
  assert.equal(ev.delivery, 'retry');
  await S.app.flushPush();
  evs = (await owner.ok('GET', '/api/events')).items;
  assert.equal(evs.find(e => e.id === ev.id).delivery, 'sent');
  assert.equal(device.received.length, n0 + 1);
  await approve(s2.requestId);
  assert.equal((await owner.ok('GET', '/api/partners')).find(x => x.id === P['שותף ב׳']).expenseDue, ag(350));
  // החזר הוצאה לשותף סוגר את היתרה בלי הוצאה נוספת
  const before = (await owner.ok('GET', `/api/dashboard?from=${d}&to=${d}`)).expenses;
  await owner.ok('POST', '/api/payouts', { kind: 'reimburse', partnerId: P['שותף ב׳'], amount: 350, date: d, source: 'cash' });
  const after = await owner.ok('GET', `/api/dashboard?from=${d}&to=${d}`);
  assert.equal(after.expenses, before);
  assert.equal((await owner.ok('GET', '/api/partners')).find(x => x.id === P['שותף ב׳']).expenseDue, 0);
});

test('תיקון חשבון סגור: סיבה, גרסה מתועדת והפרש להשלמה', async () => {
  const cl = (await owner.ok('GET', '/api/closings')).at(-1);
  assert.equal((await owner.post(`/api/closings/${cl.id}/reopen`, {})).status, 400);
  await owner.ok('POST', '/api/auth/reauth', { code: code(ownerSecret) });
  await owner.ok('POST', `/api/closings/${cl.id}/reopen`, { reason: 'הוצאה שנשכחה' });
  await owner.ok('POST', '/api/expenses', { date: today, amount: 20, category: 'אחר', description: 'שכחנו', source: 'cash' });
  const v = await owner.ok('POST', `/api/closings/${cl.id}/reclose`, { reason: 'הוצאה שנשכחה', recon: { cash: (await owner.ok('GET', '/api/closings/preview')).recon[0].expected / 100, held: { [P['שותף א׳']]: 0, [P['שותף ב׳']]: 0 } }, distribution: { amount: 180, pcts: { [P['שותף א׳']]: 60, [P['שותף ב׳']]: 40 } } });
  assert.equal(v.version, 2);
  assert.equal(v.versions.length, 2);
  assert.equal(v.versions[0].snapshot.report.profit, ag(300));
  assert.equal(v.versions[1].snapshot.report.profit, ag(280));
  assert.deepEqual(v.pay.map(l => l.remaining), [ag(108) - ag(120), ag(72) - ag(80)]); // שולם ביתר — לקזז
});

test('גיבוי ובדיקת שחזור', async () => {
  const b = S.app.backupNow();
  assert.equal(b.ok, true);
  assert.equal(b.verify.integrity, true);
  assert.ok(b.verify.counts.sales >= 2);
});

test('ביטול גישה מנתק את השותף מיד', async () => {
  const pu = (await owner.ok('GET', '/api/users')).find(u => u.role === 'partner');
  await owner.ok('POST', `/api/users/${pu.id}/active`, { on: false });
  assert.equal((await partner.get('/api/dashboard')).status, 401);
  const r = await partner.post('/api/auth/login', { login: 'partner@example.com', password: 'PartnerPass99', code: totpNow(partnerSecret, Date.now() + 30000) });
  assert.equal(r.status, 403);
});

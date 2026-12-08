// הרשאות, אישורים וקבלות — בדיקות קבלה משני חשבונות נפרדים (רובי = מנהל ראשי, שותף ב׳ = אדמין משני בפיקוח).
// כוללות את התרחיש של מאור (קבלות), הוצאת שליח לעסקה (רווח לאחר הוצאות), ובדיקות א–ה מהמפרט.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startServer, client, secretOf, code, wait } from './helpers.js';
import { todayIL, totpNow } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
const today = todayIL();
let S, owner, anon, partner, P = {}, L = {}, prodId, ownerSecret, partnerSecret, partnerRecovery = [], partnerUserId;
let maor, maorSale, firstReceipt;

const UA1 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const UA2 = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function approve(reqId, note) {
  const v = await owner.ok('GET', `/api/requests/${reqId}`);
  return owner.ok('POST', `/api/requests/${reqId}/approve`, { version: v.version, hash: v.hash, note });
}
// אימות חוזר: הקוד הנוכחי, ואם כבר שומש קוד מתקדם יותר (כניסה ממכשיר נוסף) — הבא בתור
const reauth = async () => { const r = await owner.post('/api/auth/reauth', { code: code(ownerSecret) }); if (r.status !== 200) await owner.ok('POST', '/api/auth/reauth', { code: code(ownerSecret, 1) }); };

before(async () => {
  S = await startServer();
  owner = client(S.base); anon = client(S.base); partner = client(S.base);
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 160 });
  const t = await owner.ok('POST', '/api/auth/totp/start');
  ownerSecret = secretOf(t.secret);
  await owner.ok('POST', '/api/auth/totp/confirm', { code: code(ownerSecret) });
  const me = await owner.ok('GET', '/api/me');
  for (const p of me.partners) P[p.name] = p.id;
  for (const l of await owner.ok('GET', '/api/locations')) L[l.partnerId] = l.id;
  prodId = (await owner.ok('GET', '/api/products'))[0].id;
});
after(() => S.server.close());

test('א. אין גישה בלי הזמנה; הזמנה שבוטלה או נוצלה לא מפעילה; השותף נכנס למחרת עם שם משתמש וסיסמה', async () => {
  // אין הרשמה ציבורית
  assert.equal((await anon.post('/api/register', { email: 'x@y.co', password: 'Passw0rd123' })).status, 404);
  assert.equal((await anon.post('/api/setup', { setupCode: 'test-setup-1234', name: 'x', email: 'x@x.co', password: 'Passw0rd123' })).status, 403);
  assert.equal((await anon.get('/api/customers')).status, 401);
  assert.equal((await anon.get('/api/receipts/1/doc')).status, 401);
  // הזמנה ראשונה מבוטלת → לא נפתחת
  const i1 = await owner.ok('POST', '/api/invites', { partnerId: P['שותף ב׳'], contactType: 'email', contact: 'partner@example.com', name: 'שותף ב׳', hours: 48 });
  await owner.ok('POST', `/api/invites/${i1.id}/revoke`);
  assert.equal((await anon.get(`/api/join/${i1.token}`)).status, 404);
  // הזמנה חדשה לאותה כתובת מבטלת את הקודמת שעוד ממתינה
  const i2 = await owner.ok('POST', '/api/invites', { partnerId: P['שותף ב׳'], contactType: 'email', contact: 'partner@example.com', name: 'שותף ב׳', hours: 48 });
  const i3 = await owner.ok('POST', '/api/invites', { partnerId: P['שותף ב׳'], contactType: 'email', contact: 'partner@example.com', name: 'שותף ב׳', hours: 48 });
  assert.equal((await anon.get(`/api/join/${i2.token}`)).status, 404, 'הזמנה קודמת בוטלה אוטומטית');
  const list = await owner.ok('GET', '/api/invites');
  assert.equal(list.find(x => x.id === i1.id).status, 'revoked');
  assert.equal(list.find(x => x.id === i3.id).status, 'pending');
  // אימות הדוא״ל המוזמן ואז שם משתמש + סיסמה
  await partner.ok('POST', `/api/join/${i3.token}/send`, { contact: 'partner@example.com' });
  const mc = (await owner.ok('GET', '/api/invites')).find(x => x.id === i3.id).manualCode;
  assert.equal((await partner.post(`/api/join/${i3.token}/complete`, { password: 'PartnerPass99', username: 'maor.b' })).status, 400, 'בלי אימות הדוא״ל אין הפעלה');
  await partner.ok('POST', `/api/join/${i3.token}/verify`, { code: mc });
  await partner.ok('POST', `/api/join/${i3.token}/complete`, { password: 'PartnerPass99', name: 'שותף ב׳', username: 'partner.b' });
  const t = await partner.ok('POST', '/api/auth/totp/start');
  partnerSecret = secretOf(t.secret);
  const cf = await partner.ok('POST', '/api/auth/totp/confirm', { code: code(partnerSecret) });
  partnerRecovery = cf.recovery;
  // הזמנה שנוצלה לא נפתחת שוב
  assert.equal((await anon.get(`/api/join/${i3.token}`)).status, 404);
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === i3.id).status, 'used');
  // ״למחרת״: חיבור חדש — שם משתמש + סיסמה + קוד מאפליקציית האימות
  const nextDay = client(S.base);
  const r1 = await nextDay.post('/api/auth/login', { login: 'partner.b', password: 'PartnerPass99' });
  assert.equal(r1.data.need2fa, true);
  await nextDay.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'PartnerPass99', code: totpNow(partnerSecret, Date.now() + 30000) });
  const me = await nextDay.ok('GET', '/api/me');
  assert.equal(me.me.username, 'partner.b');
  assert.equal(me.me.role, 'partner');
  partnerUserId = me.me.id;
  partner = nextDay;
  // ברירת מחדל: צפייה בלבד — אין אפילו הגשה לאישור
  assert.equal((await partner.post('/api/expenses', { amount: 1, category: 'אחר' })).status, 403);
  // המנהל מגדיר שם משתמש גם לחשבון הקיים שלו, ונכנס איתו לפני שמוותרים על הדרך הקודמת
  await reauth();
  await owner.ok('POST', '/api/auth/username', { username: 'rubi' });
  const o2 = client(S.base);
  await o2.ok('POST', '/api/auth/login', { login: 'rubi', password: 'StrongPass123', code: totpNow(ownerSecret, Date.now() + 30000) });
  assert.equal((await o2.ok('GET', '/api/me')).me.role, 'owner');
  // הפיכת השותף לאדמין משני בפיקוח
  await owner.ok('POST', `/api/users/${partnerUserId}/secondary`, { on: true });
});

test('קבלות — מאור: חוב 16,000, משלם 4,000 → קבלה 16,000 / 4,000 / 12,000; קבלה ראשונה לא משתנה', async () => {
  await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prodId, date: today, qty: 100, unitCost: 107, buyerId: P['רובי'], locationId: L[P['רובי']], funding: [{ source: 'partner', partnerId: P['רובי'], amount: 10700 }] });
  await owner.ok('POST', '/api/settings', { businessName: 'מארזי רובי' });
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'מאור', phone: '052-3334444' }, productId: prodId, date: today, qty: 100, unitPrice: 160, sellerId: P['רובי'], payMode: 'installments', down: { amount: 0 }, count: 4, firstDue: today, freq: 'month' });
  maor = s.customerId; maorSale = s.id;
  assert.equal((await owner.ok('GET', `/api/customers/${maor}`)).open, ag(16000));
  // לחיצה כפולה / רענון: אותו מפתח → אותו תשלום ואותה קבלה
  const body = { customerId: maor, date: today, time: '10:15', amount: 4000, method: 'מזומן', receivedBy: P['רובי'], dest: 'cash' };
  const [a, b] = await Promise.all([owner.post('/api/receipts', body, { 'Idempotency-Key': 'pay-maor-1' }), owner.post('/api/receipts', body, { 'Idempotency-Key': 'pay-maor-1' })]);
  const ok = [a, b].filter(x => x.status === 200);
  assert.equal(new Set(ok.map(x => x.data.receiptId)).size, 1);
  firstReceipt = ok[0].data.receiptId;
  const again = await owner.ok('POST', '/api/receipts', body, { 'Idempotency-Key': 'pay-maor-1' });
  assert.equal(again.receiptId, firstReceipt);
  const card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.receipts.length, 1, 'תשלום אחד בלבד');
  assert.equal(card.open, ag(12000));
  const d1 = await owner.ok('GET', `/api/receipts/${firstReceipt}/doc`);
  assert.equal(d1.title, 'אישור קבלת תשלום');
  assert.equal(d1.business.name, 'מארזי רובי');
  assert.equal(d1.customer.name, 'מאור');
  assert.equal(d1.receivedBy, 'רובי');
  assert.equal(d1.time, '10:15');
  assert.equal(d1.customerBefore, ag(16000)); assert.equal(d1.amount, ag(4000)); assert.equal(d1.customerAfter, ag(12000));
  assert.equal(d1.lines[0].before, ag(16000)); assert.equal(d1.lines[0].after, ag(12000)); assert.equal(d1.lines[0].fullyPaid, false);
  // מסמך הלקוח לא חושף עלות, רווח או הוצאות
  assert.doesNotMatch(JSON.stringify(d1), /cost|profit|expense|10700|1070000/i);
  // תשלום שני
  const r2 = await owner.ok('POST', '/api/receipts', { ...body, time: '18:40' });
  const d2 = await owner.ok('GET', `/api/receipts/${r2.receiptId}/doc`);
  assert.equal(d2.customerBefore, ag(12000)); assert.equal(d2.customerAfter, ag(8000));
  assert.notEqual(d2.no, d1.no, 'מספר קבלה ייחודי');
  assert.equal((await owner.ok('GET', `/api/receipts/${firstReceipt}/doc`)).customerAfter, ag(12000), 'הקבלה הראשונה שומרת את היתרה של אותו רגע');
  // ביטול: המקור נשמר, מסומן כמבוטל, החוב חוזר
  await reauth();
  await owner.ok('POST', `/api/void/receipts/${r2.receiptId}`, { reason: 'נרשם פעמיים' });
  const dv = await owner.ok('GET', `/api/receipts/${r2.receiptId}/doc`);
  assert.equal(dv.status, 'voided'); assert.equal(dv.voidReason, 'נרשם פעמיים'); assert.equal(dv.customerAfter, ag(8000));
  assert.equal((await owner.ok('GET', `/api/customers/${maor}`)).open, ag(12000));
  assert.throws(() => S.app.db.prepare('DELETE FROM receipt_docs').run());
  assert.throws(() => S.app.db.prepare("UPDATE receipt_docs SET snapshot='{}'").run());
  // תשלום רטרואקטיבי: נשמר מתי נרשם ועל ידי מי
  const yday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  const r3 = await owner.ok('POST', '/api/receipts', { ...body, date: yday, time: '09:00', amount: 1 });
  const d3 = await owner.ok('GET', `/api/receipts/${r3.receiptId}/doc`);
  assert.equal(d3.retro, true); assert.equal(d3.recordedBy, 'רובי'); assert.ok(d3.recordedAt > d3.paidAt);
  await owner.ok('POST', `/api/void/receipts/${r3.receiptId}`, { reason: 'בדיקה' });
});

test('הוצאה לעסקה: שליח 75 ₪ → רווח 5,225; עריכה ל־90 → 5,210; החוב לא משתנה', async () => {
  const e = await owner.ok('POST', '/api/expenses', { date: today, amount: 75, category: 'שליח', description: 'משלוח למאור', source: 'cash', saleId: maorSale });
  const sale = await owner.ok('GET', `/api/sales/${maorSale}`);
  assert.equal(sale.value, ag(16000)); assert.equal(sale.cost, ag(10700)); assert.equal(sale.grossProfit, ag(5300));
  assert.equal(sale.direct, ag(75)); assert.equal(sale.netProfit, ag(5225));
  assert.equal(sale.paid, ag(4000)); assert.equal(sale.open, ag(12000));
  let card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.open, ag(12000)); assert.equal(card.profitAfter, ag(5225));
  await owner.ok('POST', `/api/expenses/${e.id}/edit`, { amount: 90, reason: 'עדכון מחיר השליח' });
  card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.sales[0].netProfit, ag(5210)); assert.equal(card.profitAfter, ag(5210)); assert.equal(card.open, ag(12000));
  // הוצאה ללקוח בלבד (בלי עסקה) ושיוך בדיעבד של הוצאה כללית — רק הרווחיות משתנה
  const g = await owner.ok('POST', '/api/expenses', { date: today, amount: 10, category: 'אריזה', source: 'cash' });
  const cash0 = (await owner.ok('GET', '/api/dashboard')).closing.cash;
  await owner.ok('POST', `/api/expenses/${g.id}/link`, { customerId: maor });
  card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.profitAfter, ag(5200)); assert.equal(card.open, ag(12000));
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, cash0, 'השיוך לא מזיז כסף');
  // עסקה של לקוח אחר נחסמת
  const other = await owner.ok('POST', '/api/customers', { name: 'לקוח אחר' });
  assert.equal((await owner.post(`/api/expenses/${g.id}/link`, { customerId: other.id, saleId: maorSale })).status, 400);
  await owner.ok('POST', `/api/expenses/${g.id}/link`, { customerId: null, saleId: null });
});

test('ב. השותף מדווח 4,000 ממאור: עד האישור החוב 12,000; אחרי אישור — קבלה אחת ותשלום אחד; דחייה שומרת את החוב והסיבה', async () => {
  const sub = await partner.ok('POST', '/api/receipts', { customerId: maor, date: today, time: '12:00', amount: 4000, method: 'העברה בנקאית', receivedBy: P['שותף ב׳'], dest: 'held' }, { 'Idempotency-Key': 'p-pay-1' });
  assert.equal(sub.pending, true);
  // שליחה חוזרת של אותה בקשה לא יוצרת בקשה שנייה
  assert.equal((await partner.ok('POST', '/api/receipts', { customerId: maor, amount: 4000 }, { 'Idempotency-Key': 'p-pay-1' })).requestId, sub.requestId);
  let card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.open, ag(12000), 'חוב רשום לא משתנה לפני אישור');
  assert.equal(card.pending.collect, ag(4000), 'גבייה ממתינה לאישור מוצגת בנפרד');
  const live = (c) => c.receipts.filter(r => !r.voided_at).length;
  assert.equal(live(card), 1);
  // מרכז האישורים
  assert.equal((await owner.ok('GET', '/api/requests/count')).pending, 1);
  const rq = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  assert.match(rq.items[0].summary, /^מאור שילם 4,000 ₪ לשותף ב׳\. לאחר אישור, יתרת החוב תרד מ־12,000 ₪ ל־8,000 ₪/);
  const debt = rq.impact.find(x => x.group === 'חוב');
  assert.equal(debt.before, ag(12000)); assert.equal(debt.after, ag(8000));
  assert.ok(rq.impact.find(x => x.label === 'כספי העסק אצל שותף ב׳' && x.after - x.before === ag(4000)));
  assert.ok(rq.submittedAt && rq.items[0].businessDate === today);
  // השותף לא מאשר לעצמו ולא משנה ישירות
  assert.equal((await partner.post(`/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash })).status, 403);
  // אישור כפול / שני מכשירים → ביצוע אחד
  const [x1, x2] = await Promise.all([
    owner.post(`/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash }),
    owner.post(`/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash }),
  ]);
  assert.ok([x1, x2].every(x => x.status === 200));
  card = await owner.ok('GET', `/api/customers/${maor}`);
  assert.equal(card.open, ag(8000));
  assert.equal(live(card), 2, 'תשלום אחד נוסף בלבד');
  assert.equal(card.pending.collect, 0);
  const rid = x1.data.result.items[0].id;
  const doc = await owner.ok('GET', `/api/receipts/${rid}/doc`);
  assert.equal(doc.customerBefore, ag(12000)); assert.equal(doc.customerAfter, ag(8000));
  assert.equal(doc.recordedBy, 'שותף ב׳'); assert.equal(doc.approvedBy, 'רובי'); assert.ok(doc.submittedAt);
  assert.equal(S.app.db.prepare('SELECT COUNT(*) n FROM receipt_docs WHERE receipt_id=?').get(rid).n, 1);
  // השותף רואה את ההחלטה ואת הקבלה
  const mine = await partner.ok('GET', `/api/requests/${sub.requestId}`);
  assert.equal(mine.status, 'approved');
  assert.equal((await partner.ok('GET', `/api/receipts/${rid}/doc`)).no, doc.no);
  const pev = await partner.ok('GET', '/api/events');
  assert.ok(pev.items.some(e => /הבקשה שלך אושרה/.test(e.short)));
  // יומן: מי ביקש, מי אישר
  const au = (await owner.ok('GET', `/api/audit?customer=${maor}`)).find(a => a.action === 'קבלת תשלום מלקוח והפקת קבלה' && a.request_id === sub.requestId);
  assert.equal(au.user_name, 'שותף ב׳'); assert.equal(au.approved_name, 'רובי');
  // ריצה נפרדת: דחייה
  const s2 = await partner.ok('POST', '/api/receipts', { customerId: maor, date: today, amount: 4000, method: 'מזומן', receivedBy: P['שותף ב׳'], dest: 'held' });
  assert.equal((await owner.post(`/api/requests/${s2.requestId}/reject`, {})).status, 400, 'דחייה מחייבת הערה');
  await owner.ok('POST', `/api/requests/${s2.requestId}/reject`, { note: 'הכסף עוד לא הגיע לחשבון' });
  assert.equal((await owner.ok('GET', `/api/customers/${maor}`)).open, ag(8000));
  const rj = await partner.ok('GET', `/api/requests/${s2.requestId}`);
  assert.equal(rj.status, 'rejected'); assert.equal(rj.decisionNote, 'הכסף עוד לא הגיע לחשבון');
  assert.equal((await owner.post(`/api/requests/${s2.requestId}/approve`, { version: rj.version, hash: 'x' })).status, 409, 'בקשה שנדחתה לא מאושרת');
});

test('ג. השותף מוסיף שליח 75 ₪ לעסקה של מאור מכיסו → אחרי אישור: מופיע בעסקה, יורד פעם אחת, החוב לא משתנה', async () => {
  const before = await owner.ok('GET', `/api/sales/${maorSale}`);
  const due0 = (await owner.ok('GET', '/api/partners')).find(x => x.id === P['שותף ב׳']).expenseDue;
  const sub = await partner.ok('POST', '/api/expenses', { date: today, amount: 75, category: 'שליח', source: 'pocket', paidBy: P['שותף ב׳'], saleId: maorSale, customerId: maor });
  assert.equal((await owner.ok('GET', `/api/sales/${maorSale}`)).direct, before.direct, 'לפני אישור לא נרשם');
  await approve(sub.requestId);
  const s = await owner.ok('GET', `/api/sales/${maorSale}`);
  assert.equal(s.direct, before.direct + ag(75));
  assert.equal(s.netProfit, before.netProfit - ag(75));
  assert.equal(s.open, before.open, 'חוב הלקוח לא משתנה');
  const ex = s.directExpenses.find(e => e.amount === ag(75) && e.source === 'pocket');
  assert.equal(ex.sourceName, 'מכיסו של שותף ב׳');
  assert.equal((await owner.ok('GET', '/api/partners')).find(x => x.id === P['שותף ב׳']).expenseDue, due0 + ag(75));
  // החזר לשותף דרך המנגנון הקיים — בלי ירידה כפולה ברווח
  await owner.ok('POST', '/api/payouts', { kind: 'reimburse', partnerId: P['שותף ב׳'], amount: 75, date: today, source: 'cash' });
  assert.equal((await owner.ok('GET', `/api/sales/${maorSale}`)).netProfit, s.netProfit);
});

test('ד. השותף משנה סכום אחרי שהמנהל פתח → אישור הגרסה הישנה נחסם והסכום החדש מוצג; חבילה עם כמה שורות מאושרת יחד', async () => {
  const sub = await partner.ok('POST', '/api/receipts', { customerId: maor, date: today, amount: 1000, method: 'מזומן', receivedBy: P['שותף ב׳'], dest: 'held' });
  const seen = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  const item = seen.items[0];
  await partner.ok('POST', `/api/requests/${sub.requestId}/items/${item.id}`, { fields: { amount: 1500 } });
  const blocked = await owner.post(`/api/requests/${sub.requestId}/approve`, { version: seen.version, hash: seen.hash });
  assert.equal(blocked.status, 409); assert.equal(blocked.data.changed, true);
  assert.match(blocked.data.request.items[0].summary, /1,500 ₪/);
  assert.equal(blocked.data.request.impact.find(x => x.group === 'חוב').after, ag(6500));
  assert.ok(blocked.data.request.log.some(l => l.action === 'עריכה של השותף'));
  // תשלום אחר נרשם בינתיים → ההשפעה מחושבת מחדש ואישור לפי הנתונים הישנים נחסם
  const v2 = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  const own = await owner.ok('POST', '/api/receipts', { customerId: maor, date: today, amount: 500, method: 'מזומן', receivedBy: P['רובי'], dest: 'cash' });
  const b2 = await owner.post(`/api/requests/${sub.requestId}/approve`, { version: v2.version, hash: v2.hash });
  assert.equal(b2.status, 409); assert.equal(b2.data.request.impact.find(x => x.group === 'חוב').after, ag(6000));
  await approve(sub.requestId);
  assert.equal((await owner.ok('GET', `/api/customers/${maor}`)).open, ag(6000));
  await reauth();
  void own;
  // חבילה: טיוטה עם שתי שורות → הגשה → אישור אחד מבצע את שתיהן, התראה אחת
  const p1 = await partner.ok('POST', '/api/expenses', { date: today, amount: 20, category: 'אריזה', source: 'cash', saleId: maorSale }, { 'X-Request-Mode': 'draft' });
  const p2 = await partner.ok('POST', '/api/expenses', { date: today, amount: 30, category: 'הובלה', source: 'cash', saleId: maorSale }, { 'X-Request-Mode': 'draft' });
  assert.equal(p1.requestId, p2.requestId); assert.equal(p1.draft, true);
  assert.equal((await owner.get(`/api/requests/${p1.requestId}`)).status, 404, 'טיוטה לא מוצגת למנהל');
  const ev0 = (await owner.ok('GET', '/api/events')).items.length;
  await partner.ok('POST', `/api/requests/${p1.requestId}/submit`);
  const pk = await owner.ok('GET', `/api/requests/${p1.requestId}`);
  assert.equal(pk.items.length, 2); assert.equal(pk.title, 'חבילה של 2 שורות');
  assert.equal((await owner.ok('GET', '/api/events')).items.length, ev0 + 1, 'חבילה = התראה אחת');
  const d0 = (await owner.ok('GET', `/api/sales/${maorSale}`)).direct;
  await approve(p1.requestId);
  assert.equal((await owner.ok('GET', `/api/sales/${maorSale}`)).direct, d0 + ag(50));
  // השותף לא משנה נתונים ישירות ולא נוגע בהרשאות
  assert.equal((await partner.post(`/api/users/${partnerUserId}/secondary`, { on: true })).status, 403);
  assert.equal((await partner.post('/api/invites', { contactType: 'email', contact: 'z@z.co' })).status, 403);
  assert.equal((await partner.get('/api/online')).status, 403);
  assert.equal((await partner.get('/api/audit')).status, 403);
});

test('גישה לחשבון סגור וייצוא מרוכז: בקשת גישה מוגבלת בזמן; יומן פעילות עם מסננים, בלי סודות', async () => {
  assert.equal((await partner.get('/api/journal.csv')).status, 403);
  const rq = await partner.ok('POST', '/api/requests/access', { resource: 'export', from: '2020-01-01', to: '2030-12-31', hours: 2, note: 'לרואה החשבון' });
  await approve(rq.requestId);
  const res = await fetch(S.base + '/api/journal.csv?from=2024-01-01&to=2025-01-01', { headers: { Cookie: partner.cookie } });
  assert.equal(res.status, 200);
  const au = await owner.ok('GET', `/api/audit?user=${partnerUserId}&action=${encodeURIComponent('ייצוא')}`);
  assert.equal(au.length, 1);
  const all = JSON.stringify(await owner.ok('GET', '/api/audit'));
  assert.doesNotMatch(all, /StrongPass123|PartnerPass99|\/join\/[A-Za-z0-9_-]{20,}|totp_secret/);
  assert.ok((await owner.ok('GET', `/api/audit?customer=${maor}`)).some(a => a.action === 'צפייה בכרטיס לקוח'));
});

test('ה. השותף בשני מכשירים: המנהל רואה את שניהם; ניתוק אחד חוסם את הפעולה הבאה שלו; השהיה חוסמת הכל וגם כניסה מחדש', async () => {
  const devA = client(S.base), devB = client(S.base);
  await devA.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'PartnerPass99', code: partnerRecovery[0] }, { 'User-Agent': UA1 });
  await devB.ok('POST', '/api/auth/login', { login: 'partner@example.com', password: 'PartnerPass99', code: partnerRecovery[1] }, { 'User-Agent': UA2 });
  await devA.ok('POST', '/api/presence', { active: true });
  const on = await owner.ok('GET', '/api/online');
  const pu = on.users.find(u => u.id === partnerUserId);
  assert.equal(pu.roleLabel, 'אדמין משני בפיקוח');
  const a = pu.sessions.find(s => s.device === 'אייפון · Safari'), b = pu.sessions.find(s => s.device === 'מחשב Windows · Chrome');
  assert.ok(a && b, 'שני המכשירים מקובצים תחת אותו אדם');
  assert.equal(a.statusLabel, 'פעיל עכשיו');
  assert.ok(on.online >= 2);
  // התראה על כניסה ממכשיר חדש
  const evs = (await owner.ok('GET', '/api/events')).items;
  assert.ok(evs.some(e => e.short === 'כניסה ממכשיר חדש'));
  // ניתוק מכשיר אחד
  await owner.ok('POST', `/api/sessions/${b.sid}/revoke`);
  assert.equal((await devB.get('/api/customers')).status, 401);
  assert.equal((await devA.get('/api/customers')).status, 200);
  // השהיית גישה: שני המכשירים בחוץ, וגם כניסה מחדש נחסמת
  await owner.ok('POST', `/api/users/${partnerUserId}/active`, { on: false });
  assert.equal((await devA.get('/api/customers')).status, 401);
  assert.equal((await partner.get('/api/customers')).status, 401);
  const re = await client(S.base).post('/api/auth/login', { login: 'partner.b', password: 'PartnerPass99', code: partnerRecovery[2] });
  assert.notEqual(re.status, 200);
  const au = await owner.ok('GET', '/api/audit?q=' + encodeURIComponent('ניתוק מכשיר'));
  assert.equal(au.length, 1);
});

test('איפוס סיסמה מקישור של המנהל שומר על התפקיד; קישור חד-פעמי', async () => {
  await reauth();
  await owner.ok('POST', `/api/users/${partnerUserId}/active`, { on: true });
  const l = await owner.ok('POST', `/api/users/${partnerUserId}/reset-link`);
  const tok = l.link.split('/reset/')[1];
  assert.equal((await anon.ok('GET', `/api/reset/${tok}`)).name, 'שותף ב׳');
  await anon.ok('POST', `/api/reset/${tok}`, { password: 'NewPartner123' });
  assert.equal((await anon.post(`/api/reset/${tok}`, { password: 'Another12345' })).status, 404, 'קישור חד-פעמי');
  const c = client(S.base);
  await c.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'NewPartner123', code: partnerRecovery[3] });
  const me = (await c.ok('GET', '/api/me')).me;
  assert.equal(me.role, 'partner'); assert.equal(me.secondaryAdmin, true);
  assert.equal((await owner.ok('GET', '/api/me')).me.role, 'owner');
});

test('גיבוי ושחזור אמיתי לתיקייה חדשה: הקבלות והבקשות נשמרות', async () => {
  const b = await owner.ok('POST', '/api/backups');
  const list = await owner.ok('GET', '/api/backups');
  assert.ok(list.length >= 1);
  const { restoreFile } = await import('../server/backup.js');
  const dir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'restore-'));
  const src = path.join(S.dataDir, 'backups', list[0].file);
  restoreFile(S.app.fileKey, src, path.join(dir, 'shutafim.sqlite'));
  fs.copyFileSync(path.join(S.dataDir, 'secret.key'), path.join(dir, 'secret.key'));
  const { createApp } = await import('../server/index.js?restore');
  const app2 = createApp({ dataDir: dir });
  assert.equal(app2.db.prepare('SELECT COUNT(*) n FROM receipt_docs').get().n, S.app.db.prepare('SELECT COUNT(*) n FROM receipt_docs').get().n);
  assert.equal(app2.db.prepare('SELECT COUNT(*) n FROM requests').get().n, S.app.db.prepare('SELECT COUNT(*) n FROM requests').get().n);
  void b; void wait;
});

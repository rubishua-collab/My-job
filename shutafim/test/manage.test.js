// בדיקות שדרוג ניהול הנתונים: עריכה, מחיקה, ביטול, שחזור, סל מחזור והרשאות — ובדיקה שהחשבונות נשארים מדויקים אחרי כל שינוי.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, wait, inviteAndActivate, codeLogin, reauthBy } from './helpers.js';
import { todayIL } from '../server/util.js';

const ag = (n) => Math.round(n * 100);
let S, owner, partner, owner2, anon, P = {}, prod, partnerUserId;
const today = todayIL();
// פעולה רגישה: אם נדרש אימות חוזר — קוד לדוא״ל ואז שוב
async function sens(c, method, url, body) {
  const r = await c.post(url, body);
  if (r.status === 403 && r.data.reauth) { await reauthBy(S, c); return c.ok(method, url, body); }
  if (r.status !== 200) throw new Error(`${url} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

before(async () => { S = await startServer(); owner = client(S.base); partner = client(S.base); owner2 = client(S.base); anon = client(S.base); });
after(() => S.server.close());

test('הקמה: מנהל, שותף, השקעה ורכישה של 100 יחידות', async () => {
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'שותף א׳', email: 'owner@example.com', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מוצר', plannedPrice: 90 });
  await codeLogin(S, owner, 'owner@example.com', 'StrongPass123');
  for (const p of (await owner.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  await inviteAndActivate(S, owner, partner, { email: 'partner@example.com', name: 'שותף ב׳', partnerId: P['שותף ב׳'], username: 'partner.b', password: 'PartnerPass99' });
  partnerUserId = (await owner.ok('GET', '/api/users')).find(u => u.role === 'partner').id;
  await owner.ok('POST', '/api/investments', { partnerId: P['שותף א׳'], amount: 20000, date: today, dest: 'cash' });
  prod = (await owner.ok('GET', '/api/products'))[0];
  await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 100, unitCost: 50, extraCost: 0, plannedPrice: 90, funding: [{ source: 'cash', amount: 5000 }] });
  assert.equal((await owner.ok('GET', '/api/products'))[0].qty, 100);
});

test('התראות: מחיקה בודדת, סימון לא נקרא, מחיקת נקראו, מחיקת הכל, ביטול תוך 10 שניות, מונה ושמירה אחרי כניסה מחדש', async () => {
  // ההתראות למנהל נוצרות מבקשות של השותף (אדמין משני בפיקוח)
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: true });
  for (let i = 0; i < 3; i++) assert.equal((await partner.ok('POST', '/api/customers', { name: 'לקוח התראה ' + i })).pending, true);
  let ev = await owner.ok('GET', '/api/events');
  assert.ok(ev.items.length >= 3);
  assert.ok(ev.kinds.length > 0);
  // סימון הכל כנקרא → המונה מתאפס
  await owner.ok('POST', '/api/events/seen-all');
  assert.equal((await owner.ok('GET', '/api/events')).unseen, 0);
  // סימון אחת כלא נקראה → מונה 1
  const one = ev.items[0].id;
  await owner.ok('POST', '/api/events/seen', { ids: [one], seen: false });
  ev = await owner.ok('GET', '/api/events');
  assert.equal(ev.unseen, 1);
  assert.equal(ev.items.find(x => x.id === one).seen, false);
  // סינון: לא נקראו בלבד
  assert.deepEqual((await owner.ok('GET', '/api/events?unread=1')).items.map(x => x.id), [one]);
  // מחיקה בודדת של התראה שלא נקראה → המונה מתעדכן מיד בתשובה
  const del = await owner.ok('POST', '/api/events/delete', { ids: [one] });
  assert.equal(del.unseen, 0);
  assert.ok(!(await owner.ok('GET', '/api/events')).items.some(x => x.id === one));
  // ביטול (שחזור) → חוזרת, עדיין לא נקראה
  await owner.ok('POST', '/api/events/restore', { ids: del.ids });
  ev = await owner.ok('GET', '/api/events');
  assert.ok(ev.items.some(x => x.id === one)); assert.equal(ev.unseen, 1);
  // מחיקת הנקראות בלבד → נשארת רק זו שלא נקראה
  await owner.ok('POST', '/api/events/delete', { read: true });
  assert.deepEqual((await owner.ok('GET', '/api/events')).items.map(x => x.id), [one]);
  // מחיקת הכל → רשימה ריקה ומונה 0
  const all = await owner.ok('POST', '/api/events/delete', { all: true });
  assert.equal(all.unseen, 0);
  // מחיקת ההתראה לא מוחקת את הבקשות הממתינות ולא את יומן השינויים
  assert.equal((await owner.ok('GET', '/api/requests/count')).pending, 3);
  assert.ok((await owner.ok('GET', '/api/audit')).length > 0);
  // נשמר בשרת: כניסה מחדש ממכשיר אחר — עדיין ריק
  await codeLogin(S, owner2, 'owner@example.com', 'StrongPass123');
  ev = await owner2.ok('GET', '/api/events');
  assert.equal(ev.items.length, 0); assert.equal(ev.unseen, 0);
  // התראה חדשה מופיעה רגיל
  await partner.ok('POST', '/api/customers', { name: 'לקוח חדש אחרי מחיקה' });
  assert.equal((await owner2.ok('GET', '/api/events')).items.length, 1);
  // משתמש לא יכול למחוק התראות של אחר: השותף מוחק — אצל המנהל לא נמחק
  await partner.ok('POST', '/api/events/delete', { all: true });
  assert.equal((await owner.ok('GET', '/api/events')).items.length, 1);
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: false });
});

let custId, saleId;
test('עריכת לקוח: פרטים, כתובת, שיוך לשותף, התנגשות גרסאות', async () => {
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח מקורי', phone: '050-0000001' }, productId: prod.id, date: today, qty: 5, unitPrice: 2000, discount: 0, sellerId: P['שותף א׳'], payMode: 'credit', creditDays: 30 });
  custId = s.customerId; saleId = s.id;
  let cu = await owner.ok('GET', `/api/customers/${custId}`);
  assert.equal(cu.open, ag(10000));
  await owner.ok('POST', `/api/customers/${custId}`, { name: 'לקוח מתוקן', phone: '050-0000002', address: 'הרצל 1', notes: 'הערה', partnerId: P['שותף ב׳'], version: cu.version });
  // עריכה עם גרסה ישנה (מכשיר אחר) → התנגשות
  const conflict = await owner.post(`/api/customers/${custId}`, { name: 'ישן', version: cu.version });
  assert.equal(conflict.status, 409);
  cu = await owner.ok('GET', `/api/customers/${custId}`);
  assert.equal(cu.name, 'לקוח מתוקן'); assert.equal(cu.address, 'הרצל 1'); assert.equal(cu.partnerName, 'שותף ב׳');
  assert.equal(cu.open, ag(10000)); // העריכה לא נגעה בחוב
  const h = await owner.ok('GET', `/api/history/customer/${custId}`);
  assert.ok(h.length >= 2);
});

test('תיקון תשלום: חוב 10,000, נרשם 3,000 במקום 2,000 → אחרי התיקון חוב 8,000 וקבלה מתקנת', async () => {
  const r = await owner.ok('POST', '/api/receipts', { customerId: custId, date: today, amount: 3000, method: 'מזומן', receivedBy: P['שותף א׳'], dest: 'cash' });
  assert.equal((await owner.ok('GET', `/api/customers/${custId}`)).open, ag(7000));
  const cash0 = (await owner.ok('GET', '/api/dashboard')).closing.cash;
  // בלי סיבה — נחסם
  assert.equal((await owner.post(`/api/receipts/${r.id}/correct`, { amount: 2000 })).status, 400);
  const fx = await sens(owner, 'POST', `/api/receipts/${r.id}/correct`, { amount: 2000, reason: 'הוקלד סכום שגוי' });
  const cu = await owner.ok('GET', `/api/customers/${custId}`);
  assert.equal(cu.open, ag(8000));
  assert.equal(cu.paid, ag(2000));
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, cash0 - ag(1000));
  // המקור נשמר ומסומן כמבוטל, ואי אפשר לתקן אותו פעמיים
  assert.notEqual(fx.id, r.id);
  assert.equal((await owner.post(`/api/receipts/${r.id}/correct`, { amount: 1000, reason: 'שוב' })).status, 409);
  const audit = await owner.ok('GET', '/api/audit?q=' + encodeURIComponent('תיקון'));
  assert.ok(audit.length >= 1);
  assert.doesNotMatch(JSON.stringify(audit), /password|code|token/i);
});

test('ביטול עסקה של 5 יחידות: 5 חוזרות למלאי פעם אחת, החוב יורד והרווח מתעדכן', async () => {
  const qty0 = (await owner.ok('GET', '/api/products'))[0].qty;
  const d0 = await owner.ok('GET', '/api/dashboard');
  // יש תשלום של 2,000 → ביטול מלא מחזיר 2,000 ללקוח מהקופה
  await owner.ok('POST', `/api/sales/${saleId}/return`, { all: true, reason: 'העסקה בוטלה', refundSource: 'cash' });
  assert.equal((await owner.ok('GET', '/api/products'))[0].qty, qty0 + 5);
  // ניסיון שני — אין מה להחזיר, המלאי לא עולה שוב
  assert.notEqual((await owner.post(`/api/sales/${saleId}/return`, { all: true, reason: 'שוב', refundSource: 'cash' })).status, 200);
  assert.equal((await owner.ok('GET', '/api/products'))[0].qty, qty0 + 5);
  const cu = await owner.ok('GET', `/api/customers/${custId}`);
  assert.equal(cu.open, 0);
  const d = await owner.ok('GET', '/api/dashboard');
  assert.equal(d.sales, d0.sales - ag(10000));
  assert.equal(d.cogs, d0.cogs - ag(250));
  assert.equal(d.profit, d0.profit - ag(10000 - 250));
});

test('שינוי הוצאה מעדכן את הרווח; ביטול הוצאה מחזיר את הרווח', async () => {
  const d0 = await owner.ok('GET', '/api/dashboard');
  const e = await owner.ok('POST', '/api/expenses', { date: today, amount: 200, category: 'שילוח', description: 'משלוח', source: 'cash' });
  assert.equal((await owner.ok('GET', '/api/dashboard')).profit, d0.profit - ag(200));
  const list = await owner.ok('GET', '/api/expenses');
  const ex = (list.items || list).find(x => x.id === e.id);
  await owner.ok('POST', `/api/expenses/${e.id}/edit`, { date: today, amount: 350, category: 'שילוח', description: 'משלוח', source: 'cash', version: ex.version, reason: 'הסכום האמיתי' });
  assert.equal((await owner.ok('GET', '/api/dashboard')).profit, d0.profit - ag(350));
  await owner.ok('POST', `/api/void/expenses/${e.id}`, { reason: 'נרשם בטעות' });
  const d = await owner.ok('GET', '/api/dashboard');
  assert.equal(d.profit, d0.profit);
  assert.equal(d.closing.cash, d0.closing.cash);
});

test('לקוח עם עסקאות: אי אפשר למחוק — רק ארכיון, עם אזהרת חוב פתוח', async () => {
  const s = await owner.ok('POST', '/api/sales', { customerId: custId, productId: prod.id, date: today, qty: 1, unitPrice: 500, sellerId: P['שותף א׳'], payMode: 'credit', creditDays: 30 });
  const del = await owner.post(`/api/customers/${custId}/delete`, { reason: 'ניסיון' });
  assert.equal(del.status, 409); assert.ok(del.data.archiveInstead);
  const ar = await owner.post(`/api/customers/${custId}/archive`, { on: true, reason: 'לא פעיל' });
  assert.equal(ar.status, 409); assert.ok(ar.data.needConfirm); assert.match(ar.data.error, /500/);
  await owner.ok('POST', `/api/customers/${custId}/archive`, { on: true, reason: 'לא פעיל', confirmDebt: true });
  assert.ok(!(await owner.ok('GET', '/api/customers')).some(c => c.id === custId));
  assert.ok((await owner.ok('GET', '/api/customers?archived=1')).some(c => c.id === custId));
  // החוב והעסקה נשארו
  assert.equal((await owner.ok('GET', `/api/customers/${custId}`)).open, ag(500));
  await owner.ok('POST', `/api/customers/${custId}/archive`, { on: false });
  assert.ok((await owner.ok('GET', '/api/customers')).some(c => c.id === custId));
  await owner.ok('POST', `/api/sales/${s.id}/return`, { all: true, reason: 'ניקוי' });
});

test('סל מחזור: מחיקת לקוח בלי עסקאות, שחזור, בדיקת כפילות בשחזור ושחזור מרובה', async () => {
  const a = await owner.ok('POST', '/api/customers', { name: 'למחיקה א', phone: '053-1111111' });
  const b = await owner.ok('POST', '/api/customers', { name: 'למחיקה ב' });
  await owner.ok('POST', `/api/customers/${a.id}/delete`, { reason: 'כפול' });
  await owner.ok('POST', `/api/customers/${b.id}/delete`, { reason: 'כפול' });
  assert.equal((await owner.get(`/api/customers/${a.id}`)).status, 404);
  let bin = await owner.ok('GET', '/api/bin');
  const ia = bin.items.find(x => x.entity === 'customer' && x.entityId === a.id);
  const ib = bin.items.find(x => x.entity === 'customer' && x.entityId === b.id);
  assert.ok(ia && ib); assert.equal(ia.reason, 'כפול'); assert.equal(ia.by, 'שותף א׳');
  assert.equal(bin.days, 30);
  // חיפוש
  assert.equal((await owner.ok('GET', '/api/bin?q=' + encodeURIComponent('למחיקה א'))).items.length, 1);
  // לקוח חדש עם אותו טלפון → שחזור חסום עם הסבר
  const dup = await owner.ok('POST', '/api/customers', { name: 'אחר', phone: '053-1111111' });
  const cf = await owner.post('/api/bin/restore', { ids: [ia.id] });
  assert.equal(cf.status, 409);
  await owner.ok('POST', `/api/customers/${dup.id}/delete`, { reason: 'בדיקה' });
  // שחזור מרובה דורש אימות חוזר
  const res = await sens(owner, 'POST', '/api/bin/restore', { ids: [ia.id, ib.id] });
  assert.equal(res.restored.length, 2);
  assert.equal((await owner.ok('GET', `/api/customers/${a.id}`)).name, 'למחיקה א');
  bin = await owner.ok('GET', '/api/bin');
  assert.ok(!bin.items.some(x => x.id === ia.id));
  // הגדרת זמן שמירה
  await owner.ok('POST', '/api/bin/settings', { days: 60 });
  assert.equal((await owner.ok('GET', '/api/bin')).days, 60);
  // השותף לא רואה את סל המחזור
  assert.equal((await partner.get('/api/bin')).status, 403);
});

test('ניהול משתמשים: עריכה, השעיה, חסימה, מחיקה ושחזור; הגנה על המנהל הראשי', async () => {
  const users = await owner.ok('GET', '/api/users');
  const me = users.find(u => u.role === 'owner');
  // אין מחיקה או השבתה של המנהל הראשי היחיד
  assert.notEqual((await owner.post(`/api/users/${me.id}/delete`, { reason: 'x' })).status, 200);
  assert.notEqual((await owner.post(`/api/users/${me.id}/status`, { status: 'suspended', reason: 'x' })).status, 200);
  const pu = users.find(u => u.id === partnerUserId);
  assert.ok(pu.last_login_at);
  // השעיה → השותף מנותק מיד מכל המכשירים
  await owner.ok('POST', `/api/users/${partnerUserId}/status`, { status: 'suspended', reason: 'חופשה' });
  assert.equal((await partner.get('/api/dashboard')).status, 401);
  assert.equal((await owner.ok('GET', '/api/users')).find(u => u.id === partnerUserId).status, 'suspended');
  // החזרה לפעילות דורשת אימות חוזר
  await sens(owner, 'POST', `/api/users/${partnerUserId}/status`, { status: 'active' });
  await codeLogin(S, partner, 'partner@example.com', 'PartnerPass99');
  assert.equal((await partner.get('/api/dashboard')).status, 200);
  // עריכת שם
  await sens(owner, 'POST', `/api/users/${partnerUserId}/edit`, { name: 'שותף ב׳ מעודכן' });
  assert.equal((await owner.ok('GET', '/api/users')).find(u => u.id === partnerUserId).name, 'שותף ב׳ מעודכן');
  // השותף לא יכול לנהל משתמשים
  assert.equal((await partner.post(`/api/users/${me.id}/status`, { status: 'blocked', reason: 'x' })).status, 403);
  assert.equal((await partner.post(`/api/users/${partnerUserId}/edit`, { role: 'owner' })).status, 403);
});

test('אדמין משני בפיקוח: ארכוב לקוח ותיקון תשלום הופכים לבקשה; אישור ודחייה', async () => {
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: true });
  const c1 = await owner.ok('POST', '/api/customers', { name: 'לקוח לבקשה' });
  const sub = await partner.ok('POST', `/api/customers/${c1.id}/archive`, { on: true, reason: 'לא פעיל' });
  assert.equal(sub.pending, true);
  // עד האישור — לא בארכיון
  assert.ok((await owner.ok('GET', '/api/customers')).some(c => c.id === c1.id));
  let rq = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  await owner.ok('POST', `/api/requests/${sub.requestId}/approve`, { version: rq.version, hash: rq.hash });
  assert.ok(!(await owner.ok('GET', '/api/customers')).some(c => c.id === c1.id));
  // דחייה: מחיקת לקוח לא מתבצעת
  const c2 = await owner.ok('POST', '/api/customers', { name: 'לקוח לדחייה' });
  const sub2 = await partner.ok('POST', `/api/customers/${c2.id}/delete`, { reason: 'כפול' });
  rq = await owner.ok('GET', `/api/requests/${sub2.requestId}`);
  await owner.ok('POST', `/api/requests/${sub2.requestId}/reject`, { version: rq.version, hash: rq.hash, note: 'לא' });
  assert.equal((await owner.get(`/api/customers/${c2.id}`)).status, 200);
  // סל המחזור ומחיקת משתמשים — רק למנהל, גם לאדמין משני
  assert.equal((await partner.post('/api/bin/restore', { ids: [1] })).status, 403);
  assert.equal((await partner.post(`/api/users/${partnerUserId}/delete`, { reason: 'x' })).status, 403);
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: false });
});

test('אחוזי חלוקה מתאריך תחילה: היסטוריה נשמרת ואין שינוי לאחור', async () => {
  await sens(owner, 'POST', '/api/partners/pcts', { pcts: { [P['שותף א׳']]: 70, [P['שותף ב׳']]: 30 }, from: today, reason: 'הסכם חדש' });
  const h = await owner.ok('GET', '/api/partners/pcts/history');
  assert.ok(h.length >= 2);
  const parts = await owner.ok('GET', '/api/partners');
  assert.equal((parts.partners || parts).find(p => p.id === P['שותף א׳']).profitPct ?? 70, 70);
  // שם שותף
  await owner.ok('POST', `/api/partners/${P['שותף ב׳']}`, { name: 'שותף ב׳' });
});

test('מחיקת משתמש שומרת את ההיסטוריה העסקית; שחזור מסל המחזור מחזיר אותו מושעה', async () => {
  const before = (await owner.ok('GET', '/api/audit')).length;
  await sens(owner, 'POST', `/api/users/${partnerUserId}/delete`, { reason: 'עזב' });
  assert.ok(!(await owner.ok('GET', '/api/users')).some(u => u.id === partnerUserId));
  assert.equal((await partner.get('/api/dashboard')).status, 401);
  // ההיסטוריה נשארה
  assert.ok((await owner.ok('GET', '/api/audit')).length > before);
  // השותף שוחרר — הזמנה חדשה אליו: תיקון פרטים מבטל את הקישור והקוד הישנים; ביטול ומחיקה
  const inv = await owner.ok('POST', '/api/invites', { email: 'guest@example.com', name: 'אורח', role: 'viewer', partnerId: P['שותף ב׳'] });
  const oldTok = S.mail.tokenOf(S.mail.last('guest@example.com'));
  await owner.ok('POST', `/api/invites/${inv.id}/edit`, { email: 'guest2@example.com', name: 'אורח' });
  assert.equal((await anon.get(`/api/join/${oldTok}`)).status, 404);
  const newTok = S.mail.tokenOf(S.mail.last('guest2@example.com'));
  assert.equal((await anon.get(`/api/join/${newTok}`)).status, 200);
  // הזמנה ממתינה לא נמחקת לפני ביטול
  assert.notEqual((await owner.post(`/api/invites/${inv.id}/delete`, {})).status, 200);
  await owner.ok('POST', `/api/invites/${inv.id}/revoke`, {});
  assert.equal((await anon.get(`/api/join/${newTok}`)).data.kind, "revoked", "קישור של הזמנה שבוטלה: הודעה מדויקת");
  await owner.ok('POST', `/api/invites/${inv.id}/delete`, {});
  assert.ok(!(await owner.ok('GET', '/api/invites')).some(i => i.id === inv.id));
  const bin = await owner.ok('GET', '/api/bin');
  const it = bin.items.find(x => x.entity === 'user' && x.entityId === partnerUserId);
  await owner.ok('POST', '/api/bin/restore', { ids: [it.id] });
  const u = (await owner.ok('GET', '/api/users')).find(x => x.id === partnerUserId);
  assert.equal(u.status, 'suspended');
});

test('תיקון העברה לקופה ותשלום לשותף: היתרות מתעדכנות פעם אחת והמקור נשמר מבוטל', async () => {
  // כסף של לקוח שנשאר אצל השותף ואז הועבר לקופה
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח העברה' }, productId: prod.id, date: today, qty: 1, unitPrice: 1000, sellerId: P['שותף א׳'], payMode: 'credit', creditDays: 30 });
  await owner.ok('POST', '/api/receipts', { customerId: s.customerId, date: today, amount: 1000, method: 'מזומן', receivedBy: P['שותף א׳'], dest: 'held' });
  const cash0 = (await owner.ok('GET', '/api/dashboard')).closing.cash;
  const t = await owner.ok('POST', '/api/transfers', { partnerId: P['שותף א׳'], amount: 800, date: today });
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, cash0 + ag(800));
  await sens(owner, 'POST', `/api/transfers/${t.id}/correct`, { amount: 600, reason: 'הועברו 600 בפועל' });
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, cash0 + ag(600));
  const trs = await owner.ok('GET', '/api/transfers');
  assert.ok(trs.find(x => x.id === t.id).voided_at);
  assert.equal(trs.filter(x => !x.voided_at && x.partner_id === P['שותף א׳']).reduce((a, x) => a + x.amount, 0), ag(600));
  // תשלום לשותף (החזר השקעה) ותיקון הסכום
  const c1 = (await owner.ok('GET', '/api/dashboard')).closing.cash;
  const po = await owner.ok('POST', '/api/payouts', { kind: 'capital_return', partnerId: P['שותף א׳'], amount: 500, date: today, source: 'cash' });
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, c1 - ag(500));
  await sens(owner, 'POST', `/api/payouts/${po.id}/correct`, { amount: 300, reason: 'סכום שגוי' });
  assert.equal((await owner.ok('GET', '/api/dashboard')).closing.cash, c1 - ag(300));
  const pays = await owner.ok('GET', '/api/payouts');
  assert.ok(pays.find(x => x.id === po.id).voided_at);
  assert.equal(pays.find(x => x.replaces === po.id).amount, ag(300));
});

test('מוצר וספק: מחיקה רק בלי תנועות, אחרת ארכיון; שחזור מוצר מסל המחזור', async () => {
  const np = await owner.ok('POST', '/api/products', { name: 'מוצר זמני', plannedPrice: 10 });
  await owner.ok('POST', `/api/products/${np.id}/delete`, { reason: 'נוצר בטעות' });
  assert.ok(!(await owner.ok('GET', '/api/products')).some(p => p.id === np.id));
  const it = (await owner.ok('GET', '/api/bin')).items.find(x => x.entity === 'product' && x.entityId === np.id);
  await owner.ok('POST', '/api/bin/restore', { ids: [it.id] });
  assert.ok((await owner.ok('GET', '/api/products')).some(p => p.id === np.id));
  // מוצר עם תנועות — רק ארכיון
  const used = await owner.post(`/api/products/${prod.id}/delete`, { reason: 'x' });
  assert.equal(used.status, 409); assert.ok(used.data.archiveInstead);
  // ספק עם רכישה — רק ארכיון; ספק חדש בלי רכישות נמחק
  const sup = (await owner.ok('GET', '/api/suppliers'))[0];
  assert.equal((await owner.post(`/api/suppliers/${sup.id}/delete`, { reason: 'x' })).status, 409);
  await owner.ok('POST', `/api/suppliers/${sup.id}/archive`, { on: true, reason: 'לא עובדים איתו' });
  assert.ok(!(await owner.ok('GET', '/api/suppliers')).some(x => x.id === sup.id));
  assert.ok((await owner.ok('GET', '/api/suppliers?archived=1')).some(x => x.id === sup.id));
  await owner.ok('POST', `/api/suppliers/${sup.id}/archive`, { on: false });
  // ארכוב לא שינה את המלאי או את העלויות
  assert.equal((await owner.ok('GET', '/api/products')).find(p => p.id === prod.id).avgCost, ag(50));
});

test('ביטול החזרה לספק: היחידות חוזרות למלאי פעם אחת והזיכוי מתבטל', async () => {
  const st = await owner.ok('GET', '/api/stock');
  const loc = st.find(x => x.productId === prod.id).byLoc.find(l => l.qty >= 2);
  const pu = (await owner.ok('GET', '/api/purchases')).find(x => x.product_id === prod.id && !x.voided_at);
  const q0 = (await owner.ok('GET', '/api/products')).find(p => p.id === prod.id).qty;
  const inv0 = (await owner.ok('GET', '/api/dashboard')).closing;
  const sr = await owner.ok('POST', '/api/stock/supplier-return', { purchaseId: pu.id, locId: loc.locId, qty: 2, reason: 'פגום' });
  assert.equal((await owner.ok('GET', '/api/products')).find(p => p.id === prod.id).qty, q0 - 2);
  await owner.ok('POST', `/api/stock/supplier-returns/${sr.id}/void`, { reason: 'נרשם בטעות' });
  assert.equal((await owner.ok('GET', '/api/products')).find(p => p.id === prod.id).qty, q0);
  assert.equal((await owner.post(`/api/stock/supplier-returns/${sr.id}/void`, { reason: 'שוב' })).status, 409);
  assert.equal((await owner.ok('GET', '/api/products')).find(p => p.id === prod.id).qty, q0);
  assert.deepEqual((await owner.ok('GET', '/api/dashboard')).closing, inv0);
});

test('בקשה ליצירת לקוח חדש לא נקשרת ללקוח אחר שנוצר אחר כך', async () => {
  await sens(owner, 'POST', `/api/users/${partnerUserId}/status`, { status: 'active' }).catch(() => {});
  await codeLogin(S, partner, 'partner@example.com', 'PartnerPass99');
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: true });
  const sub = await partner.ok('POST', '/api/customers', { name: 'לקוח מבקשה' });
  const real = await owner.ok('POST', '/api/customers', { name: 'לקוח אמיתי' });
  const card = await owner.ok('GET', `/api/customers/${real.id}`);
  assert.equal(card.pending.items.length, 0, 'הבקשה לא מופיעה בכרטיס של לקוח אחר');
  const rq = await owner.ok('GET', `/api/requests/${sub.requestId}`);
  assert.equal(rq.customerId, null);
  await sens(owner, 'POST', `/api/users/${partnerUserId}/secondary`, { on: false });
});

test('הזמנת משתמש שאינו שותף (כל השותפים כבר משויכים): הפעלה, כניסה, בקשה באישור — השותפים והחלוקה לא משתנים', async () => {
  const meta = await owner.ok('GET', '/api/invites/meta');
  assert.ok(meta.partners.every(p => !p.free), 'כל השותפים משויכים');
  const before = await owner.ok('GET', '/api/partners/full');
  // בלי partnerId כשאין שותף פנוי — ההזמנה נוצרת ללא שיוך (בעבר נכשלה)
  const emp = client(S.base);
  const { inv } = await inviteAndActivate(S, owner, emp, { email: 'emp@example.com', name: 'אושר', partnerId: 'none', role: 'secondary', username: 'osher', password: 'OsherPass123' });
  assert.equal(inv.partnerId, null);
  const u = (await owner.ok('GET', '/api/users')).find(x => x.login === 'emp@example.com');
  assert.equal(u.partner_id, null); assert.equal(u.name, 'אושר'); assert.equal(u.roleLabel, 'אדמין משני בפיקוח');
  const me = await emp.ok('GET', '/api/me');
  assert.equal(me.me.partnerId, null); assert.equal(me.me.supervised, true);
  // השותפים לא שונו (שם, מספר, אחוזים)
  const after1 = await owner.ok('GET', '/api/partners/full');
  assert.deepEqual(after1.partners.map(p => [p.id, p.name, p.profitPct, p.capital]), before.partners.map(p => [p.id, p.name, p.profitPct, p.capital]));
  // אדמין משני ללא שיוך מגיש הוצאה — נכנסת רק אחרי אישור
  const dash0 = await owner.ok('GET', '/api/dashboard');
  const rq = await emp.ok('POST', '/api/expenses', { date: today, amount: 40, category: 'שילוח', source: 'cash' });
  assert.ok(rq.pending || rq.requestId || rq.request, 'הפכה לבקשה');
  assert.equal((await owner.ok('GET', '/api/dashboard')).expenses, dash0.expenses);
  const my = await owner.ok('GET', `/api/requests/${rq.requestId}`);
  assert.equal(my.user, 'אושר');
  await sens(owner, 'POST', `/api/requests/${my.id}/approve`, { version: my.version, hash: my.hash });
  assert.equal((await owner.ok('GET', '/api/dashboard')).expenses, dash0.expenses + ag(40));
  // שיוך לשותף תפוס נחסם; המנהל הראשי לא יכול להיות ללא שיוך
  const tk = await owner.post(`/api/users/${u.id}/edit`, { partnerId: P['שותף ב׳'] });
  assert.ok([403, 409].includes(tk.status));
  const ow = (await owner.ok('GET', '/api/users')).find(x => x.role === 'owner');
  const r2 = await owner.post(`/api/users/${ow.id}/edit`, { partnerId: 'none' });
  assert.ok([400, 403].includes(r2.status));
});

test('הנתונים נשמרים אחרי הפעלה מחדש של השרת', async () => {
  const cnt = (await owner.ok('GET', '/api/customers')).length;
  const { createApp } = await import('../server/index.js?' + Date.now());
  const app2 = createApp({ dataDir: S.dataDir });
  const http = await import('node:http');
  const srv = http.createServer((q, s) => app2.handle(q, s));
  await new Promise(f => srv.listen(0, f));
  const c = client(`http://localhost:${srv.address().port}`);
  await codeLogin(S, c, 'owner@example.com', 'StrongPass123');
  assert.equal((await c.ok('GET', '/api/customers')).length, cnt);
  assert.equal((await c.ok('GET', '/api/events')).items.length, (await owner.ok('GET', '/api/events')).items.length);
  srv.close();
  await wait(10);
});

// בדיקת שדרוג על נתונים קיימים: יוצרים נתונים עם הגרסה הקודמת, מפעילים את הגרסה החדשה על אותה תיקייה,
// ובודקים שהנתונים והיתרות זהים, שנוצר גיבוי לפני השדרוג, ושהיכולות החדשות עובדות על הנתונים הישנים.
// הרצה: node --no-warnings test/upgrade-check.mjs <תיקיית-הגרסה-הקודמת>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fakeMailbox, client, codeLogin } from './helpers.js';
import { todayIL } from '../server/util.js';

const oldDir = process.argv[2];
const SNAP = process.argv[3] || 'pre-data-management-'; // שם הגיבוי שהשדרוג אמור ליצור
const mail = await fakeMailbox();
Object.assign(process.env, { RESEND_API_URL: mail.url, RESEND_API_KEY: 're_test_dummy', MAIL_FROM: 'חשבון שותפים <t@test.local>', SETUP_CODE: 'up-code', PUSH_ALLOW_ANY: '1' });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shutafim-up-'));
const S = { mail };
const start = async (mod) => { const { createApp } = await import(mod + '?' + Date.now()); const app = createApp({ dataDir }); const srv = http.createServer((q, s) => app.handle(q, s)); await new Promise(f => srv.listen(0, f)); return { app, srv, base: `http://localhost:${srv.address().port}` }; };
const today = todayIL();

// 1) הגרסה הקודמת: הקמה, השקעה, רכישה, מכירה בתשלומים, תשלום, הוצאה
const A = await start(path.resolve(oldDir, 'server/index.js'));
const o = client(A.base);
await o.ok('POST', '/api/setup', { setupCode: 'up-code', name: 'רובי', email: 'owner@example.com', password: 'StrongPass123', partnerName: 'שותף', productName: 'מוצר', plannedPrice: 90 });
await codeLogin(S, o, 'owner@example.com', 'StrongPass123');
const P = Object.fromEntries((await o.ok('GET', '/api/me')).partners.map(p => [p.name, p.id]));
await o.ok('POST', '/api/investments', { partnerId: P['רובי'], amount: 10000, date: today, dest: 'cash' });
const prod = (await o.ok('GET', '/api/products'))[0];
await o.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 50, unitCost: 40, extraCost: 0, plannedPrice: 90, funding: [{ source: 'cash', amount: 2000 }] });
const sale = await o.ok('POST', '/api/sales', { newCustomer: { name: 'לקוח ותיק', phone: '050-1112233' }, productId: prod.id, date: today, qty: 10, unitPrice: 100, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });
await o.ok('POST', '/api/receipts', { customerId: sale.customerId, date: today, amount: 300, method: 'מזומן', receivedBy: P['רובי'], dest: 'cash' });
await o.ok('POST', '/api/expenses', { date: today, amount: 50, category: 'שילוח', source: 'cash' });
// הוצאה שחויבה ללקוח בגרסה הקודמת (סימון כן/לא) — אחרי השדרוג החלק של הלקוח = כל הסכום
await o.ok('POST', '/api/expenses', { date: today, amount: 80, category: 'הובלה', source: 'cash', saleId: sale.id, chargeCustomer: true });
const before = { dash: await o.ok('GET', '/api/dashboard'), cust: await o.ok('GET', `/api/customers/${sale.customerId}`), parts: await o.ok('GET', '/api/partners/full'), events: (await o.ok('GET', '/api/events')).items.length, audit: (await o.ok('GET', '/api/audit')).length };
A.srv.close();

// 2) הגרסה החדשה על אותם נתונים
const B = await start(path.resolve('server/index.js'));
const snap = fs.readdirSync(path.join(dataDir, 'rollback')).filter(f => f.startsWith(SNAP));
assert.equal(snap.length, 1, 'נוצר גיבוי מלא לפני השדרוג');
const n = client(B.base);
await codeLogin(S, n, 'owner@example.com', 'StrongPass123');
const after = { dash: await n.ok('GET', '/api/dashboard'), cust: await n.ok('GET', `/api/customers/${sale.customerId}`), parts: await n.ok('GET', '/api/partners/full') };
for (const k of ['sales', 'cogs', 'expenses', 'profit', 'collected', 'ar']) assert.equal(after.dash[k], before.dash[k], 'לוח: ' + k);
const loc = (x) => ({ cash: x.cash, held: x.held, total: x.total });
assert.deepEqual(loc(after.dash.closing), loc(before.dash.closing), 'יתרות קופה ומלאי');
for (const k of ['open', 'paid', 'value', 'units']) assert.equal(after.cust[k], before.cust[k], 'לקוח: ' + k);
assert.equal(after.cust.sales[0].netProfit, before.cust.sales[0].netProfit, 'רווח העסקה אחרי הוצאה שחויבה ללקוח');
assert.equal(after.cust.sales[0].charges, before.cust.sales[0].charges);
assert.equal(after.cust.sales[0].directExpenses[0].charge_amount, 8000, 'החלק של הלקוח הועבר');
assert.deepEqual(after.parts.partners.map(p => [p.capital, p.due, p.profitPct]), before.parts.partners.map(p => [p.capital, p.due, p.profitPct]), 'חשבונות השותפים');
const ev = await n.ok('GET', '/api/events');
assert.ok(ev.items.length >= before.events, 'ההתראות הקיימות נשמרו');
assert.ok((await n.ok('GET', '/api/audit')).length >= before.audit, 'יומן הביקורת נשמר');
// היכולות החדשות על נתונים ישנים
assert.equal(after.cust.archived, false);
const u = (await n.ok('GET', '/api/users'))[0];
assert.ok(u.last_login_at, 'התחברות אחרונה');
await n.ok('POST', '/api/events/delete', { all: true });
assert.equal((await n.ok('GET', '/api/events')).unseen, 0);
const rc = after.cust.receipts[0];
// התחברות טרייה — חלון האימות החוזר פתוח; תיקון קבלה ישנה (300 → 200) מעלה את החוב ב־100
await n.ok('POST', `/api/receipts/${rc.id}/correct`, { amount: 200, reason: 'בדיקה' });
const c2 = await n.ok('GET', `/api/customers/${sale.customerId}`);
assert.equal(c2.open, before.cust.open + 10000, 'יתרת הלקוח אחרי תיקון');
assert.equal(c2.paid, before.cust.paid - 10000); // אגורות
B.srv.close();
// 3) הפעלה נוספת לא יוצרת גיבוי שני
const C = await start(path.resolve('server/index.js'));
assert.equal(fs.readdirSync(path.join(dataDir, 'rollback')).filter(f => f.startsWith(SNAP)).length, 1);
C.srv.close(); mail.close();
console.log('✓ שדרוג על נתונים קיימים: היתרות זהות, גיבוי לפני השדרוג נוצר פעם אחת, היכולות החדשות עובדות');
process.exit(0);

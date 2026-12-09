// בדיקת דפדפן להחזר השקעה והתחשבנות שותפים (אייפון ומחשב):
// לוח בקרה כספי עם פס התקדמות והודעת נעילה, קבלת תשלום דרך עובד, העברת כסף, פתיחת הנעילה,
// תצוגה מקדימה ואישור התחשבנות, רישום העברות, דוח בהיסטוריה, ורכישה במחזור השקעה חדש.
// הרצה: node --no-warnings test/ui-capital.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { todayIL, addMonths } from '../server/util.js';
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';
process.env.SETUP_CODE = 'ui-setup-code'; process.env.PUSH_ALLOW_ANY = '1';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-cap-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uicap-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;
const today = todayIL();
const ag = (x) => Math.round(x * 100);
const browser = await chromium.launch();
const errors = [];
let n = 0;
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
const api = async (method, url, data) => {
  const r = await page.request.fetch(base + url, { method, headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
  const j = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(url + ' ' + r.status() + ' ' + JSON.stringify(j)); return j;
};
const shot = async (name, full = true, p = page) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: full }); };
const go = async (hash) => { if (page.url() === base + '/' + hash) await page.reload(); else await page.goto(base + '/' + hash); await page.waitForSelector('#main > *'); await page.waitForTimeout(300); };
const text = async (sel) => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const ok = (m) => console.log('✓ ' + m);

// ---------- הקמה: הדוגמה המחייבת ----------
await api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'רובי', email: 'r@example.com', password: 'StrongPass123', partnerName: 'שותף שני', productName: 'סחורה', plannedPrice: 180 });
{ const k = mail.inbox.length; const r = await api('POST', '/api/auth/login', { login: 'r@example.com', password: 'StrongPass123' }); const m = mail.inbox.slice(k).reverse().find(x => x.to === 'r@example.com'); await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) }); }
const me = await api('GET', '/api/me');
const P = Object.fromEntries(me.partners.map(p => [p.name, p.id]));
const prod = (await api('GET', '/api/products'))[0];
await api('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 1000, unitCost: 100, plannedPrice: 180,
  funding: [{ source: 'partner', partnerId: P['רובי'], amount: 70000 }, { source: 'partner', partnerId: P['שותף שני'], amount: 30000 }] });
const R = `p:${P['רובי']}`;
const sA = await api('POST', '/api/sales', { newCustomer: { name: 'לקוח מזומן' }, productId: prod.id, date: today, qty: 100, unitPrice: 180, sellerId: P['רובי'], payMode: 'full', payment: { method: 'מזומן', collector: R, destAcc: 'cash' } });
const sB = await api('POST', '/api/sales', { newCustomer: { name: 'לקוח קרדיט' }, productId: prod.id, date: today, qty: 300, unitPrice: 180, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });
const sC = await api('POST', '/api/sales', { newCustomer: { name: 'לקוח תשלומים' }, productId: prod.id, date: today, qty: 300, unitPrice: 180, sellerId: P['רובי'], payMode: 'installments',
  down: { amount: 12000, method: 'מזומן', collector: R, destAcc: 'cash' }, count: 2, freq: 'month', firstDue: addMonths(today, 1) });
await api('POST', '/api/receipts', { customerId: sB.customerId, date: today, amount: 30000, method: 'הפקדה לחשבון', collector: R, destAcc: `held:${P['רובי']}` });
void sA;

// ---------- עובד חדש מהלשונית ----------
await go('#/settle');
await page.click('#addh'); await page.waitForSelector('.sheet #hn');
await page.fill('.sheet #hn', 'משה'); await page.click('.sheet #sv');
await page.waitForSelector('.sheet', { state: 'detached' });
const moshe = (await api('GET', '/api/holders')).find(h => h.name === 'משה');
assert.ok(moshe); ok('עובד נוסף מהלשונית');

// ---------- קבלת תשלום: העובד משה קיבל 20,000 והכסף נשאר אצלו ----------
await page.reload(); await page.waitForSelector('#main > *');
await go('#/home');
await page.click('[data-q="receipt"]'); await page.waitForSelector('.sheet #cu');
await page.selectOption('.sheet #cu', String(sC.customerId)); await page.waitForTimeout(400);
await page.fill('.sheet #am', '20000'); await page.dispatchEvent('.sheet #am', 'input');
await page.selectOption('.sheet #rb', `h:${moshe.id}`);
await page.selectOption('.sheet #ds', 'with');
assert.match(await page.textContent('.sheet #ptype'), /תשלום חלקי — יישאר חוב של/); ok('סוג התשלום (חלקי) מוצג בזמן אמת');
await shot('receipt-by-employee');
await page.click('.sheet #sv');
await page.waitForSelector('.sheet #pdf, .receipt, .toast', { timeout: 8000 }).catch(() => {});
await page.waitForTimeout(500);
const cap1 = await api('GET', '/api/capital');
assert.equal(cap1.money.collected, ag(80000));
assert.equal(cap1.money.places.find(p => p.acc === `hold:${moshe.id}`).amount, ag(20000)); ok('הכסף רשום אצל העובד; התקבל 80,000');

// ---------- לוח בקרה: נעילה ופס 80% ----------
await page.keyboard.press('Escape').catch(() => {});
await go('#/home'); await page.waitForSelector('#fin .lockmsg');
assert.equal(await text('#fin .lockmsg'), '🔒 טרם הושלם החזר ההשקעה על המלאי. נותרו 20,000 ₪ להחזר לפני שניתן יהיה להתחיל בחלוקת רווחים.');
assert.match(await text('#fin .pbar'), /80%/);
await shot('home-board-locked');
ok('לוח בקרה: הודעת נעילה אדומה ופס התקדמות 80%');

// ---------- העברת כסף מהעובד לרובי ----------
await page.click('[data-q="move"]'); await page.waitForSelector('.sheet #mf');
await page.selectOption('.sheet #mf', `hold:${moshe.id}`); await page.selectOption('.sheet #mt', `held:${P['רובי']}`);
await page.fill('.sheet #ma', '20000'); await shot('move-form');
await page.click('.sheet #sv'); await page.waitForSelector('.sheet', { state: 'detached' });
const cap2 = await api('GET', '/api/capital');
assert.equal(cap2.money.collected, ag(80000), 'העברה אינה הכנסה');
assert.equal(cap2.partners.find(p => p.id === P['רובי']).held, ag(50000)); ok('העברה מעובד לרובי: הכסף אצל רובי, לא נספר כהכנסה');

// ---------- הלשונית נעולה; ניסיון חלוקה ----------
await go('#/settle');
assert.match(await text('.lockmsg'), /נותרו 20,000 ₪/);
assert.equal(await page.isDisabled('#da'), true);
await shot('settle-locked');
ok('הלשונית נעולה לחלוקה');

// ---------- עוד 30,000 והוצאות 2,000 → נפתח ----------
await api('POST', '/api/receipts', { customerId: sB.customerId, date: today, amount: 24000, method: 'מזומן', collector: R, destAcc: 'cash' });
await api('POST', '/api/receipts', { customerId: sC.customerId, date: today, amount: 6000, method: 'מזומן', collector: `p:${P['שותף שני']}`, destAcc: 'with' });
await api('POST', '/api/expenses', { date: today, amount: 1500, category: 'משלוח / שליח', source: 'cash', saleId: sB.id });
await api('POST', '/api/expenses', { date: today, amount: 500, category: 'הוצאה אחרת', source: 'cash' });
await go('#/home'); await page.waitForSelector('#fin .lockmsg.good');
assert.equal(await text('#fin .lockmsg'), '✅ ההשקעה כוסתה במלואה. ניתן לבצע חלוקת רווחים בהתאם ליתרה הזמינה.');
assert.match(await text('#fin .pbar'), /100%/);
await shot('home-board-open');
ok('הודעה ירוקה אחרי החזר מלא; פס 100%');

await go('#/settle');
assert.equal(await page.inputValue('#da'), '8000');
await shot('settle-open');
await page.click('#go'); await page.waitForSelector('.sheet #ok');
const pvText = await text('.sheet');
assert.match(pvText, /רובי \(50%\) 4,000 ₪/); assert.match(pvText, /שותף שני \(50%\) 4,000 ₪/);
await shot('settle-preview');
await page.fill('.sheet #nt', 'התחשבנות ראשונה');
await page.click('.sheet #ok');
// אימות חוזר אם התבקש
const box = await page.waitForSelector('.sheet #oc', { timeout: 2500 }).catch(() => null);
if (box) { await page.fill('.sheet #oc', mail.codeOf(mail.last('r@example.com'))); await page.waitForSelector('.sheet #oc', { state: 'detached' }); await page.click('.sheet #ok').catch(() => {}); }
await page.waitForFunction(() => /^#\/settle\/\d+/.test(location.hash), null, { timeout: 8000 });
await page.waitForSelector('.report');
assert.match(await text('.report'), /דוח התחשבנות שותפים/);
await shot('settlement-report');
const capA = await api('GET', '/api/capital');
assert.equal(capA.distributable.amount, 0); assert.equal(capA.profit.distributed, ag(8000));
ok('התחשבנות אושרה ונשמרה בהיסטוריה; אין חלוקה כפולה');

// ---------- רישום העברה מהרשימה ----------
await go('#/settle');
const trBtns = page.locator('[data-tr]');
assert.ok(await trBtns.count() > 0);
await trBtns.first().click(); await page.waitForSelector('.sheet #sv');
await shot('record-transfer');
await page.click('.sheet #sv'); await page.waitForSelector('.sheet', { state: 'detached' });
const payouts = await api('GET', '/api/payouts');
assert.ok(payouts.length > 0); ok('העברה מהרשימה נרשמה כפעולות נפרדות');

// ---------- רכישה במחזור השקעה חדש ----------
await go('#/stock');
await page.click('#np');
await page.waitForSelector('.sheet #cyc');
{
  await page.waitForFunction(() => document.querySelector('.sheet #cyh')?.textContent.length > 0);
  await page.locator('.sheet #cyc button[data-v="new"]').click();
  await page.fill('.sheet #cnm', 'מחזור 2');
  await shot('purchase-new-cycle');
  await page.locator('.sheet .x').click();
  ok('טופס רכישה: בחירת מחזור השקעה');
}

// ---------- מחשב ----------
const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', storageState: await ctx.storageState() });
const dp = await dctx.newPage();
dp.on('pageerror', e => errors.push('desktop: ' + e.message));
await dp.goto(base + '/#/settle'); await dp.waitForSelector('table.settle');
await shot('desktop-settle', true, dp);
await dp.goto(base + '/#/home'); await dp.waitForSelector('#fin .pbar');
await shot('desktop-home', true, dp);
ok('מחשב: לשונית ולוח בקרה');

await browser.close(); server.close();
if (errors.length) { console.error('שגיאות בדף:', errors); process.exit(1); }
console.log('הכול עבר. תצלומים ב־' + shots);

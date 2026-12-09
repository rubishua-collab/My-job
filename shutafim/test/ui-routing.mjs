// בדיקת דפדפן (אייפון) לניתוב כספים וחשבון שותף:
// רובי מקבל 5,000 ומנתב 4,900 למלאי ו־100 לשליחויות → חשבון שותף מפורט; דני רושם תשלום ומציע ניתוב → מרכז האישורים בבית →
// אישור, העברה בפועל, דחייה עם סיבה, שינוי ואישור; קבלה פנימית מול קבלה ללקוח; הגדרות סדר העדיפויות.
// הרצה: node --no-warnings test/ui-routing.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { todayIL } from '../server/util.js';
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';
process.env.SETUP_CODE = 'ui-setup-code'; process.env.PUSH_ALLOW_ANY = '1';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-routing-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uirt-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;
const today = todayIL();
const browser = await chromium.launch();
const errors = [];
let n = 0;
const mk = async () => {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const api = async (method, url, data) => {
    const r = await page.request.fetch(base + url, { method, headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(url + ' ' + r.status() + ' ' + JSON.stringify(j)); return j;
  };
  const go = async (hash) => { if (page.url() === base + '/' + hash) await page.reload(); else await page.goto(base + '/' + hash); await page.waitForSelector('#main > *'); await page.waitForTimeout(400); };
  return { ctx, page, api, go };
};
const shot = async (p, name, full = true) => { await p.waitForTimeout(300); await p.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: full }); };
const ok = (m) => console.log('✓ ' + m);
const login = async (api, login, pw) => { const k = mail.inbox.length; const r = await api('POST', '/api/auth/login', { login, password: pw }); const m = mail.inbox.slice(k).reverse().find(x => x.subject === 'קוד האימות שלך – חשבון שותפים'); await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) }); };

const O = await mk();
await O.api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'רובי', email: 'r@example.com', password: 'StrongPass123', partnerName: 'דני', productName: 'סחורה', plannedPrice: 400 });
await login(O.api, 'r@example.com', 'StrongPass123');
const P = Object.fromEntries((await O.api('GET', '/api/me')).partners.map(p => [p.name, p.id]));
const prod = (await O.api('GET', '/api/products'))[0];
await O.api('POST', '/api/purchases', { newSupplier: { name: 'ספק הסחורה' }, productId: prod.id, date: today, qty: 100, unitCost: 214.75, plannedPrice: 400, funding: [{ source: 'pocket', partnerId: P['רובי'], amount: 21475 }] });
await O.api('POST', '/api/expenses', { category: 'שליחויות', amount: 100, source: 'pocket', paidBy: P['רובי'], payee: 'שליח מהיר', description: 'משלוח ללקוח', time: '10:15' });
const sale = await O.api('POST', '/api/sales', { newCustomer: { name: 'לקוח א' }, productId: prod.id, date: today, qty: 50, unitPrice: 400, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });
const sale2 = await O.api('POST', '/api/sales', { newCustomer: { name: 'לקוח ב' }, productId: prod.id, date: today, qty: 20, unitPrice: 400, sellerId: P['רובי'], payMode: 'credit', creditDays: 30 });

// ---------- 1. רובי מקבל 5,000 ומנתב: 4,900 מלאי + 100 שליחויות ----------
await O.go('#/home');
await O.page.click('[data-q="receipt"]');
await O.page.waitForSelector('#cu');
await O.page.selectOption('#cu', String(sale.customerId));
await O.page.selectOption('#ds', 'with');
await O.page.fill('#am', '5000');
await O.page.waitForTimeout(900);
await O.page.waitForSelector('[data-la="0"]');
assert.equal(await O.page.inputValue('[data-la="0"]'), '5000'); ok('הצעה אוטומטית: כל 5,000 להחזר מלאי (עדיפות ראשונה)');
await O.page.fill('[data-la="0"]', '4900');
await O.page.waitForTimeout(900);
const optVal = await O.page.locator('#r-add option', { hasText: 'שליחויות' }).getAttribute('value');
await O.page.selectOption('#r-add', optVal); await O.page.click('#r-addb');
await O.page.waitForTimeout(300);
assert.equal(await O.page.inputValue('[data-la="1"]'), '100');
assert.ok((await O.page.innerText('#r-left')).includes('0'), 'הכול נותב');
assert.ok((await O.page.innerText('#r-imp')).includes('16,575'), 'אחרי: 16,575');
await O.page.locator('#red').scrollIntoViewIfNeeded();
await shot(O.page, 'receipt-routing-editor', false);
// חריגה מהסכום — מוצגת שגיאה ולא נשמר
await O.page.fill('[data-la="0"]', '6000'); await O.page.waitForTimeout(200);
assert.ok((await O.page.innerText('#r-err')).includes('אי אפשר לנתב יותר')); await shot(O.page, 'receipt-routing-over', false);
await O.page.fill('[data-la="0"]', '4900'); await O.page.waitForTimeout(900);
await O.page.click('#sv');
await O.page.waitForSelector('text=התשלום התקבל');
await shot(O.page, 'receipt-done', false);
await O.page.click('.sheet .x');
ok('קבלה נרשמה והניתוב בוצע מיד (מנהל ראשי)');

// ---------- 2. חשבון השותף ----------
await O.page.goto(base + '/#/partners'); await O.page.waitForSelector('.acct-h'); await O.page.waitForTimeout(500);
const acct = await O.page.locator('.acct').first().innerText();
for (const s of ['רובי | חשבון שותף', 'רכישת מלאי', '21,475', 'שליחויות', 'סה״כ ששולם', '21,575', 'החזר מלאי', '4,900', 'החזר שליחויות', 'סה״כ הוחזר', '5,000', 'יתרת מלאי', '16,575', 'סה״כ העסק חייב לרובי', 'כספי לקוחות שהתקבלו', 'כספים הממתינים לאישור', 'רווח שנצבר', 'יתרת רווח לתשלום'])
  assert.ok(acct.includes(s), 'בכרטיס: ' + s);
await shot(O.page, 'partner-account');
await O.page.locator('.acct').first().locator('.line.click', { hasText: 'שליחויות' }).first().click();
await O.page.waitForSelector('.it-card');
const it = await O.page.innerText('.sheet');
for (const s of ['שליח מהיר', 'משלוח ללקוח', '10:15', 'מי שילם בפועל', 'כבר הוחזר', 'נותר להחזיר']) assert.ok(it.includes(s), 'פירוט הוצאה: ' + s);
await shot(O.page, 'partner-category-detail', false);
await O.page.click('.sheet .x');
ok('כרטיס שותף: פירוט לפי קטגוריה, החזרים ויתרות, וכל שורה נפתחת לתנועות');

// ---------- 3. דני: הזמנה, אדמין משני, רושם תשלום ומציע ניתוב ----------
await O.api('POST', '/api/invites', { partnerId: P['דני'], email: 'dani@example.com', name: 'דני', channel: 'email' });
const D = await mk();
{ const m = mail.last('dani@example.com'); await D.api('POST', `/api/join/${mail.tokenOf(m)}/complete`, { code: mail.codeOf(m), password: 'DaniPass1234', name: 'דני', username: 'dani' }); }
await login(D.api, 'dani', 'DaniPass1234');
const du = (await D.api('GET', '/api/me')).me.id;
await O.api('POST', `/api/users/${du}/secondary`, { on: true });
await D.go('#/home');
await D.page.click('[data-q="receipt"]');
await D.page.waitForSelector('#cu');
await D.page.selectOption('#cu', String(sale2.customerId));
await D.page.selectOption('#ds', 'with');
await D.page.fill('#am', '3000');
await D.page.waitForTimeout(1000);
await D.page.waitForSelector('[data-la="0"]');
assert.ok((await D.page.innerText('#red')).includes('יישלח לאישור רובי'));
assert.equal((await D.page.innerText('#sv')).trim(), 'שמירה והפקת קבלה', 'הקבלה עצמה נשמרת מיד');
await D.page.locator('#red').scrollIntoViewIfNeeded();
await shot(D.page, 'partner-receipt-routing', false);
await D.page.click('#sv');
await D.page.waitForSelector('text=התשלום התקבל');
ok('השותף רשם תשלום: הקבלה הופקה מיד, הניתוב נשלח לאישור');
assert.equal((await O.api('GET', `/api/customers/${sale2.customerId}`)).open, 800000 - 300000, 'חוב הלקוח ירד מיד');
await D.page.click('.sheet .x');
await D.go('#/home'); await D.page.waitForSelector('#rtc-card');
assert.ok((await D.page.innerText('#rtc-card')).includes('ניתובי הכספים שלי'));
await shot(D.page, 'partner-home-my-routings', false);

// ---------- 4. מרכז האישורים אצל רובי ----------
await O.go('#/home'); await O.page.waitForSelector('#rtc-card');
const card = await O.page.innerText('#rtc-card');
assert.ok(card.includes('ניתובי כספים הממתינים לאישור') && card.includes('דני') && card.includes('לקוח ב'));
await shot(O.page, 'owner-home-approvals', false);
await O.page.click('#rtc-card [data-rt]');
await O.page.waitForSelector('.rt-item');
const det = await O.page.innerText('.rt-item');
for (const s of ['דני', 'קבלה', '3,000', 'אצל דני', 'לפני ← אחרי', '16,575', '13,575', '✅ אישור', '✏️ שינוי ואישור', '❌ דחייה']) assert.ok(det.includes(s), 'בבקשה: ' + s);
await shot(O.page, 'owner-routing-request');
await O.page.click('[data-ok]');
await O.page.waitForSelector('text=ממתין להעברה בפועל');
await shot(O.page, 'owner-routing-awaiting');
ok('אישור: הכסף אצל דני ומיועד לרובי — ממתין להעברה בפועל');
await O.page.click('[data-tr]');
await O.page.waitForTimeout(800);
assert.equal((await O.api('GET', `/api/partners/${P['רובי']}/account`)).remaining.total, 1357500);
ok('ההעברה בוצעה: החוב לרובי ירד ל־13,575');

// ---------- 5. דחייה עם סיבה, ושינוי ואישור ----------
const s3 = await D.api('POST', '/api/receipts', { customerId: sale2.customerId, date: today, amount: 1000, method: 'מזומן', collector: `p:${P['דני']}`, destAcc: 'with', routing: { lines: [{ purpose: 'cash', amount: 1000 }] } });
await O.go('#/routings');
await O.page.click(`.rt-item[data-id="${s3.routing.id}"] [data-no]`);
await O.page.fill('#rr', 'הכסף צריך לעבור לרובי');
await shot(O.page, 'owner-reject-sheet', false);
await O.page.click('#rsv');
await O.page.waitForTimeout(600);
assert.equal((await O.api('GET', `/api/routings/${s3.routing.id}`)).status, 'rejected');
ok('דחייה עם סיבה');
const s4 = await D.api('POST', `/api/receipts/${s3.receiptId}/route`, { lines: [{ purpose: 'stock', partnerId: P['רובי'], amount: 1000 }] });
await O.go('#/routings');
await O.page.click(`.rt-item[data-id="${s4.id}"] [data-ed]`);
await O.page.waitForSelector('.sheet [data-la="0"]');
await O.page.fill('.sheet [data-la="0"]', '700');
await O.page.waitForTimeout(900);
await shot(O.page, 'owner-edit-approve', false);
await O.page.click('#rs');
await O.page.waitForTimeout(700);
const v4 = await O.api('GET', `/api/routings/${s4.id}`);
assert.equal(v4.status, 'approved'); assert.equal(v4.original[0].amount, 100000); assert.equal(v4.unrouted, 30000);
ok('שינוי ואישור: ההצעה המקורית נשמרת, 300 נשארים ממתינים לניתוב');

// ---------- 6. קבלה פנימית ----------
await O.go(`#/receipt/${s3.receiptId}`); await O.page.waitForSelector('.card.internal');
const inn = await O.page.innerText('.card.internal');
for (const s of ['פרטים פנימיים', 'מספר קבלה', 'יתרת חוב קודמת', 'יתרת חוב חדשה', 'מי קיבל את הכסף', 'דני', 'נדחה', 'אושר', 'ניתוב 300']) assert.ok(inn.includes(s.replace('ניתוב 300', 'ניתוב')), 'בקבלה הפנימית: ' + s);
const cust = await O.page.innerText('.receipt');
for (const s of ['ניתוב', 'רכישת מלאי', 'השקעה', 'רווח']) assert.ok(!cust.includes(s), 'בקבלה ללקוח אין: ' + s);
await shot(O.page, 'receipt-internal');
ok('קבלה פנימית מפורטת; הקבלה ללקוח בלי מידע פנימי');

// ---------- 7. הגדרות ----------
await O.go('#/settings'); await O.page.waitForSelector('#rset .ord');
await O.page.locator('#rset').scrollIntoViewIfNeeded();
await shot(O.page, 'settings-routing', false);
await O.page.click('#rset [data-dn="0"]'); await O.page.click('#rsave'); await O.page.waitForTimeout(400);
assert.deepEqual((await O.api('GET', '/api/routing/settings')).order, ['expense', 'stock', 'capital', 'profit']);
ok('המנהל משנה את סדר העדיפויות');
await O.go('#/partners'); await O.page.waitForSelector('.acct-h'); await O.page.waitForTimeout(400);
await O.page.locator('.acct').nth(1).scrollIntoViewIfNeeded();
await shot(O.page, 'partners-after');

assert.deepEqual(errors, [], 'אין שגיאות בדפדפן');
ok(`הכול עבר. תצלומים: ${shots}`);
await browser.close(); server.close();

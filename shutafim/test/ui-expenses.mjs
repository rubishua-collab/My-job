// בדיקת דפדפן להוצאות ברמת העסקה והלקוח: הוספת הוצאות במסך מכירה חדשה (חישוב רווח בזמן אמת, ירוק/אדום),
// עריכה/מחיקה בטיוטה, שמירה, כרטיס הלקוח (רווחיות, היסטוריה, עריכה ומחיקה באישור), הוצאה לעסקה ישנה, מרכז ההוצאות — באייפון ובמחשב.
// הרצה: node --no-warnings test/ui-expenses.mjs <תיקיית-תצלומים>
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
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-exp-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uix-'));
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
const shot = async (name, full = true) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: full }); };
const go = async (hash) => { if (page.url() === base + '/' + hash) await page.reload(); else await page.goto(base + '/' + hash); await page.waitForSelector('#main > *'); await page.waitForTimeout(250); };
const top = () => page.locator('.sheet-bg').last();
const text = async (sel) => (await page.locator(sel).last().innerText()).replace(/\s+/g, ' ');

// ---------- הקמה ----------
await api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'ראובן', email: 'r@example.com', password: 'StrongPass123', partnerName: 'שותף', productName: 'מוצר', plannedPrice: 16000 });
{ const k = mail.inbox.length; const r = await api('POST', '/api/auth/login', { login: 'r@example.com', password: 'StrongPass123' }); const m = mail.inbox.slice(k).reverse().find(x => x.to === 'r@example.com'); await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) }); }
const me = await api('GET', '/api/me');
const P = Object.fromEntries(me.partners.map(p => [p.name, p.id]));
await api('POST', '/api/investments', { partnerId: P['ראובן'], amount: 50000, date: today, dest: 'cash' });
const prod = (await api('GET', '/api/products'))[0];
await api('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod.id, date: today, qty: 3, unitCost: 10737.5, extraCost: 0, plannedPrice: 16000, funding: [{ source: 'cash', amount: 32212.5 }] });
const old = await api('POST', '/api/sales', { newCustomer: { name: 'לקוח ותיק' }, productId: prod.id, date: today, qty: 1, unitPrice: 15000, sellerId: P['ראובן'], payMode: 'full', payment: { method: 'מזומן', receivedBy: P['ראובן'], dest: 'cash' } });

// ---------- מכירה חדשה עם 3 הוצאות ----------
await go('#/customers');
await page.click('#ns');
await page.waitForSelector('.sheet #xadd');
await page.fill('.sheet #cn', 'לקוח חדש'); await page.fill('.sheet #qt', '1'); await page.fill('.sheet #up', '16000');
await page.locator('.sheet #pm button[data-v="credit"]').click();
await shot('sale-before-expenses');
// הוצאה 1: משלוח 75 — ראובן מכיסו (רק סוג וסכום + מי שילם)
const addExp = async (type, amount, { pocket, payee } = {}) => {
  await page.locator('.sheet #xadd').click();
  await page.waitForSelector('.sheet-bg:nth-last-child(1) #ty');
  const sh = top();
  await sh.locator(`#ty [data-t="${type}"]`).click();
  await sh.locator('#am').fill(String(amount));
  if (pocket) { await sh.locator('#sr button[data-v="pocket"]').click(); await sh.locator('#pb').selectOption(String(P['ראובן'])); }
  if (payee) { await sh.locator('details.more summary').click(); await sh.locator('#py').fill(payee); }
  if (n === 1) await shot('expense-form');
  await sh.locator('#sv').click();
  await page.waitForFunction(() => document.querySelectorAll('.sheet-bg').length === 1);
};
await addExp('משלוח / שליח', 75, { pocket: true, payee: 'שליח' });
await addExp('אריזה', 25);
await addExp('דלק', 50);
let calc = await text('.sheet #calc');
assert.ok(calc.includes('16,000') && calc.includes('10,737.50') && calc.includes('5,262.50'), calc);
assert.ok(calc.includes('סה״כ הוצאות') && calc.includes('150'), calc);
assert.ok(calc.includes('5,112.50'), 'רווח לאחר הוצאות 5,112.50: ' + calc);
assert.ok(calc.includes('32%') || calc.includes('31.9%') || calc.includes('32 %'), 'אחוז רווח: ' + calc);
assert.equal(await page.locator('.sheet .profit-final.gain').count(), 1, 'רווח בירוק');
await page.locator('.sheet #calc').scrollIntoViewIfNeeded();
await shot('sale-with-expenses');
// עריכת טיוטה: דלק 50 → 60
await page.locator('.sheet [data-xi="2"]').click();
await top().locator('#am').fill('60');
await top().locator('#sv').click();
await page.waitForFunction(() => document.querySelectorAll('.sheet-bg').length === 1);
assert.ok((await text('.sheet #calc')).includes('5,102.50'));
// מחיקת טיוטה באישור
await page.locator('.sheet [data-xd="2"]').click();
await page.waitForSelector('#ca-ok'); await page.click('#ca-ok');
await page.waitForFunction(() => document.querySelectorAll('.sheet-bg').length === 1);
assert.ok((await text('.sheet #calc')).includes('5,162.50'));
await addExp('דלק', 50);
// הפסד באדום: מחיר נמוך
await page.fill('.sheet #up', '10000'); await page.dispatchEvent('.sheet #up', 'input');
assert.equal(await page.locator('.sheet .profit-final.loss').count(), 1, 'הפסד באדום');
await shot('sale-loss-red', false);
await page.fill('.sheet #up', '16000'); await page.dispatchEvent('.sheet #up', 'input');
await page.locator('.sheet #sv').click();
await page.waitForURL(/#\/customer\/\d+/);
await page.waitForSelector('#cexp');
const cid = Number(page.url().split('/').pop());
let c = await api('GET', `/api/customers/${cid}`);
assert.equal(c.sales[0].directExpenses.length, 3);
assert.equal(c.sales[0].netProfit, ag(5112.5));
assert.equal(c.fin.profitAfter, ag(5112.5));
await shot('customer-card');
console.log('✓ מכירה חדשה עם הוצאות: חישוב בזמן אמת, עריכה ומחיקה בטיוטה, שמירה');

// ---------- כרטיס לקוח: עריכה ומחיקה של הוצאה שנשמרה ----------
const fuel = c.expenseHistory.find(e => e.category === 'דלק');
await page.locator(`#cexp [data-xe-ed="${fuel.id}"]`).click();
await top().locator('#am').fill('80');
await top().locator('#sv').click();
await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
await page.waitForTimeout(400);
c = await api('GET', `/api/customers/${cid}`);
assert.equal(c.fin.profitAfter, ag(5082.5));
await page.locator(`#cexp [data-xe-del="${fuel.id}"]`).click();
await page.waitForSelector('#ca-r'); await page.fill('#ca-r', 'נרשם בטעות'); await page.click('#ca-ok');
await page.waitForTimeout(500);
c = await api('GET', `/api/customers/${cid}`);
assert.equal(c.fin.profitAfter, ag(5162.5)); assert.equal(c.expenseHistory.length, 2);
// הוצאה על חשבון הלקוח מתוך העסקה
await page.locator('[data-xe]').first().click();
await page.waitForSelector('.sheet #ty');
await top().locator('#ty [data-t="הובלה"]').click(); await top().locator('#am').fill('200');
await top().locator('#br button[data-v="customer"]').click();
assert.ok((await top().locator('#brh').innerText()).includes('לחוב הלקוח'));
await shot('expense-customer-bearer', false);
await top().locator('#sv').click();
await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
await page.waitForTimeout(400);
c = await api('GET', `/api/customers/${cid}`);
assert.equal(c.open, ag(16200)); assert.equal(c.fin.profitAfter, ag(5162.5));
console.log('✓ כרטיס לקוח: עריכה, מחיקה באישור, חיוב הלקוח');

// ---------- הוצאה לעסקה ישנה ששולמה ----------
await go(`#/customer/${old.customerId}`);
await page.locator(`[data-xe="${old.id}"]`).click();
await top().locator('#ct').fill('עמלת תיווך');
assert.equal(await top().locator('#ctn').isVisible(), true, 'הצעה לשמור סוג חדש');
await top().locator('#am').fill('300');
await top().locator('#sv').click();
await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
const meta = await api('GET', '/api/meta');
assert.ok(meta.categories.includes('עמלת תיווך'));
const oc = await api('GET', `/api/customers/${old.customerId}`);
assert.equal(oc.open, 0); assert.equal(oc.sales[0].netProfit, ag(15000 - 10737.5 - 300));
console.log('✓ הוצאה לעסקה ישנה + סוג חדש נשמר');

// ---------- מרכז ההוצאות ----------
await go('#/expenses');
await page.waitForSelector('#ex-sum .tile');
assert.ok((await text('#ex-set')).includes('הרווח הסופי לחלוקה'));
await shot('expenses-center');
await page.locator('details.filters summary').click();
await page.selectOption('#f-partner', String(P['ראובן']));
await page.selectOption('#f-reimb', 'open');
await page.click('#f-go');
await page.waitForSelector('details.filters .chip.planned');
await page.waitForSelector('#el .exp-row, #el p.small');
const items = await page.locator('#el .exp-row').count();
assert.equal(items, 1, 'הוצאה אחת שטרם הוחזרה לראובן');
assert.ok((await text('#el')).includes('טרם הוחזר'));
await shot('expenses-filtered');
await page.click('#f-clear'); await page.waitForTimeout(400);
// סיכום שבועי
await page.locator('#grp button[data-v="week"]').click(); await page.waitForTimeout(400);
assert.ok((await text('#ex-sum')).includes('שבוע'));
// הוצאה כללית מהירה מהמרכז
await page.click('#ne');
await top().locator('#ty [data-t="אחסנה"]').click(); await top().locator('#am').fill('120');
await top().locator('#sv').click();
await page.waitForFunction(() => !document.querySelector('.sheet-bg'));
await page.waitForTimeout(400);
assert.ok((await text('#el')).includes('אחסנה'));
console.log('✓ מרכז ההוצאות: סיכומים, התחשבנות, סינון, הוספה מהירה');

// ---------- שמירה אחרי רענון ----------
await page.reload(); await page.waitForSelector('#el .exp-row');
assert.ok((await text('#el')).includes('אחסנה'));
// מחשב
const d = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', storageState: await ctx.storageState() });
const dp = await d.newPage(); dp.on('pageerror', e => errors.push(e.message));
await dp.goto(base + `/#/customer/${cid}`); await dp.waitForSelector('#cexp'); await dp.waitForTimeout(300);
await dp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-desktop-customer.png`), fullPage: true });
await dp.goto(base + '/#/expenses'); await dp.waitForSelector('#ex-sum .tile'); await dp.waitForTimeout(300);
await dp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-desktop-expenses.png`), fullPage: true });

assert.deepEqual(errors, []);
await browser.close(); server.close(); mail.close();
console.log('הכול עבר. תצלומים ב־' + shots);
process.exit(0);

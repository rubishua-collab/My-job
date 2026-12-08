// בדיקת ממשק בדפדפן (מסך אייפון): הקמה ראשונית דרך המסכים, מכירה בתשלומים דרך הטופס, ותצלומי מסך של כל המסכים.
// הרצה: node --no-warnings test/ui.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { totpNow, todayIL, addMonths } from '../server/util.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-shots');
fs.mkdirSync(shots, { recursive: true });
process.env.SETUP_CODE = 'ui-setup-code';
process.env.PUSH_ALLOW_ANY = '1';
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-ui-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
let n = 0;
const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true }); };
const api = async (method, url, data) => {
  const r = await page.request.fetch(base + url, { method, headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
  const j = await r.json(); if (!r.ok()) throw new Error(url + ' ' + JSON.stringify(j)); return j;
};
const today = todayIL();

// ---- הקמה ראשונית דרך המסכים ----
await page.goto(base + '/');
await page.waitForSelector('#sc1');
await shot('setup-1');
await page.fill('#sc1', 'ui-setup-code'); await page.fill('#nm', 'אבי'); await page.fill('#em', 'avi@example.com'); await page.fill('#ph', '0501234567');
await page.fill('#pw', 'StrongPass123'); await page.fill('#pb', 'דני'); await page.fill('#pr', 'מארז מתנה'); await page.fill('#pp', '90');
await page.click('#go');
await page.waitForSelector('#tc');
await shot('setup-2-totp');
const secret = (await page.textContent('.code')).replace(/\s/g, '');
await page.fill('#tc', totpNow(secret));
await page.click('#tg');
await page.waitForSelector('#saved');
await shot('setup-2-recovery');
await page.check('#saved'); await page.click('#cont');
await page.waitForSelector('#pc');
await shot('setup-3-phone');
await page.click('#skip');
await page.waitForSelector('#ic');
await page.fill('#ic', 'dani@example.com'); await page.click('#ig');
await page.waitForSelector('#io .ok-box');
await shot('setup-4-invite');
await page.click('#fin');
await page.waitForSelector('.quick');
const me = await api('GET', '/api/me');
const A = me.partners[0].id, B = me.partners[1].id;

// ---- נתוני הדוגמה ----
await api('POST', '/api/investments', { partnerId: A, amount: 3000, date: today, dest: 'cash' });
await api('POST', '/api/investments', { partnerId: B, amount: 2000, date: today, dest: 'cash' });
const prod = (await api('GET', '/api/products'))[0];
await api('POST', '/api/purchases', { productId: prod.id, date: today, qty: 100, unitCost: 50, plannedPrice: 90 });

// מכירה דרך הטופס: 10 × 90, מקדמה 300 ושני תשלומים חודשיים
await page.goto(base + '/#/home'); await page.waitForSelector('[data-q="sale"]');
await page.click('[data-q="sale"]');
await page.waitForSelector('#cn');
await page.fill('#cn', 'יוסי כהן'); await page.fill('#cp', '052-7654321');
await page.fill('#qt', '10'); await page.fill('#up', '90');
await page.click('#pm [data-v="installments"]');
await page.fill('#dn', '300'); await page.dispatchEvent('#dn', 'input');
await page.fill('#ic', '2'); await page.dispatchEvent('#ic', 'change');
await page.waitForTimeout(200);
await shot('sale-form');
await page.click('#sv');
await page.waitForFunction(() => location.hash.startsWith('#/customer/') || document.querySelector('.sheet .err-box'));
if (await page.$('.sheet .err-box')) throw new Error('sale: ' + await page.textContent('.sheet .err-box'));
await page.waitForSelector('.tiles');
await shot('customer-card');
const custId = Number(page.url().split('/').pop());

// הוצאה דרך הטופס
await page.goto(base + '/#/home'); await page.waitForSelector('[data-q="expense"]');
await page.click('[data-q="expense"]'); await page.waitForSelector('#am');
await page.fill('#am', '100'); await page.fill('#ct', 'שילוח'); await page.fill('#de', 'משלוח ללקוח');
await shot('expense-form');
await page.click('#sv'); await page.waitForTimeout(500);
await page.goto(base + '/#/home'); await page.waitForSelector('[data-drill="distributable"]');
await shot('home');
await page.click('[data-drill="profit"]'); await page.waitForSelector('.sheet table');
await shot('drill-profit');
await page.click('.sheet .x');
await page.click('[data-drill="distributable"]'); await page.waitForSelector('.sheet table');
await shot('drill-distributable');
await page.click('.sheet .x');

await page.goto(base + '/#/customers'); await page.waitForSelector('[data-c]'); await shot('customers');
await page.goto(base + '/#/stock'); await page.waitForSelector('[data-pp]'); await shot('stock');
await page.goto(base + '/#/partners'); await page.waitForSelector('#psum'); await shot('partners');

// סגירת חשבון דרך האשף: חלוקה 60/40 מתוך 200
await page.goto(base + '/#/close'); await page.waitForSelector('#da');
await page.fill(`[data-dp="${A}"]`, '60'); await page.dispatchEvent(`[data-dp="${A}"]`, 'input');
await page.fill(`[data-dp="${B}"]`, '40'); await page.dispatchEvent(`[data-dp="${B}"]`, 'input');
await shot('close-wizard');
await page.click('#cl');
await page.waitForFunction(() => location.hash.startsWith('#/closing/'));
await page.waitForSelector('[data-pay]');
await shot('closing-approved');
for (let i = 0; i < 2; i++) {
  await page.click('[data-pay]'); await page.waitForSelector('.sheet #sv'); await page.click('.sheet #sv');
  await page.waitForSelector('.sheet', { state: 'detached' }); await page.waitForTimeout(400);
}
await shot('closing-paid');

// השותף מצטרף ומשנה אחוזים כאדמין משני — יוצר התראה
const inv = (await api('GET', '/api/invites'))[0];
const pctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
const pp = await pctx.newPage();
pp.on('pageerror', e => errors.push('partner: ' + e.message));
const reissue = await api('POST', `/api/invites/${inv.id}/reissue`, {});
await pp.goto(base + '/#/join/' + reissue.link.split('/join/')[1]);
await pp.waitForSelector('#ct'); await pp.fill('#ct', 'dani@example.com'); await pp.click('#js');
await pp.waitForSelector('#vc');
await pp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-partner-join-code.png`), fullPage: true });
const code = (await api('GET', '/api/invites')).find(i => i.status === 'pending').manualCode;
await pp.fill('#vc', code); await pp.click('#jv');
await pp.waitForSelector('#pw'); await pp.fill('#pw', 'PartnerPass99'); await pp.click('#jc2');
await pp.waitForSelector('#tc');
const ps = (await pp.textContent('.code')).replace(/\s/g, '');
await pp.fill('#tc', totpNow(ps)); await pp.click('#tg');
await pp.waitForSelector('#saved'); await pp.check('#saved'); await pp.click('#cont');
await pp.waitForSelector('.note-box');
await pp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-partner-viewer-home.png`), fullPage: true });

// המנהל מפעיל ״אדמין משני״ מההגדרות (עם אימות חוזר)
await page.goto(base + '/#/settings'); await page.waitForSelector('[data-sec]');
await shot('settings');
await page.check('[data-sec]');
await page.waitForTimeout(800);
if (await page.$('#ra-code')) { await page.fill('#ra-code', totpNow(secret, Date.now() + 30000)); await page.click('#ra-ok'); }
await page.waitForTimeout(600);
// השותף משנה אחוזים
await pp.goto(base + '/#/partners'); await pp.reload(); await pp.waitForSelector('#spct');
await pp.fill(`[data-pct="${A}"]`, '55'); await pp.fill(`[data-pct="${B}"]`, '45'); await pp.dispatchEvent(`[data-pct="${B}"]`, 'input');
await pp.click('#spct'); await pp.waitForTimeout(600);
await page.goto(base + '/#/events'); await page.waitForSelector('[data-go]');
await shot('events');
await page.click('[data-go]'); await page.waitForSelector('.diff-to');
await shot('event-detail');
await page.goto(base + '/#/audit'); await page.waitForSelector('#al li'); await shot('audit');

// תקבול 600 בתאריך הפירעון
await api('POST', '/api/receipts', { customerId: custId, date: addMonths(today, 1), amount: 600, method: 'העברה בנקאית', receivedBy: A, dest: 'cash' });
await page.goto(base + '/#/customer/' + custId); await page.waitForSelector('.tiles'); await shot('customer-paid');

// אדם בלי הזמנה
const anon = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
await anon.goto(base + '/#/customers'); await anon.waitForSelector('#lg');
await anon.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-anonymous-login.png`) });

await browser.close(); server.close();
console.log(JSON.stringify({ shots, errors }, null, 1));
process.exit(errors.length ? 1 : 0);

// בדיקת ממשק בדפדפן (מסך אייפון): הקמה ראשונית דרך המסכים, מכירה בתשלומים דרך הטופס, ותצלומי מסך של כל המסכים.
// הרצה: node --no-warnings test/ui.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { todayIL, addMonths } from '../server/util.js';
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';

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
// אימות חוזר לפני פעולה רגישה: חלון עם מסך הקוד, הקוד מגיע לדוא״ל של המנהל
let reauthShot = false;
const reauthIfAsked = async () => {
  const box = await page.waitForSelector('.sheet #oc', { timeout: 2500 }).catch(() => null);
  if (!box) return;
  if (!reauthShot) { reauthShot = true; await shot('reauth-email-code'); }
  await page.fill('.sheet #oc', mail.codeOf(mail.last('avi@example.com')));
  await page.waitForSelector('.sheet #oc', { state: 'detached' });
};

// ---- הקמה ראשונית דרך המסכים ----
await page.goto(base + '/');
await page.waitForSelector('#sc1');
await shot('setup-1');
await page.fill('#sc1', 'ui-setup-code'); await page.fill('#nm', 'אבי'); await page.fill('#em', 'avi@example.com'); await page.fill('#ph', '0501234567');
await page.fill('#pw', 'StrongPass123'); await page.fill('#pb', 'דני'); await page.fill('#pr', 'מארז מתנה'); await page.fill('#pp', '90');
await page.click('#go');
// הכניסה הראשונה של המנהל: קוד לדוא״ל שהוזן בהקמה (בלי אפליקציה, בלי קוד גרפי)
await page.waitForSelector('#oc');
if (!/אימות באמצעות דואר אלקטרוני/.test(await page.textContent('#sc h2'))) throw new Error('כותרת מסך הקוד');
await shot('setup-1b-email-code');
const ownerCode = () => mail.codeOf(mail.last('avi@example.com'));
await page.fill('#oc', ownerCode()); // אימות אוטומטי אחרי הספרה השישית, בלי ללחוץ
await page.waitForSelector('#pc');
await shot('setup-2-phone');
await page.click('#skip');
await page.waitForSelector('#ie');
await page.click('#ich button[data-v="email"]'); await page.fill('#ie', 'dani@example.com'); await page.click('#ig');
await page.waitForSelector('#io .ok-box');
if (!mail.last('dani@example.com')) throw new Error('דוא״ל ההזמנה לא הגיע לתיבת הבדיקה');
await shot('setup-3-invite');
await page.click('#fin');
await page.waitForSelector('.quick');
const me = await api('GET', '/api/me');
const A = me.partners[0].id, B = me.partners[1].id;

// ---- נתוני הדוגמה ----
await api('POST', '/api/investments', { partnerId: A, amount: 3000, date: today, dest: 'cash' });
await api('POST', '/api/investments', { partnerId: B, amount: 2000, date: today, dest: 'cash' });
const prod = (await api('GET', '/api/products'))[0];
// רכישה דרך הטופס: ספק חדש מתוך שדה החיפוש, 100 × 50 מהקופה, הסחורה אצל השותף הראשון
await page.goto(base + '/#/stock'); await page.waitForSelector('#np');
await page.click('#np'); await page.waitForSelector('#sup [data-q]');
await page.fill('#sup [data-q]', 'ספק ראשי'); await page.waitForSelector('#sup [data-add]');
await page.click('#sup [data-add]'); await page.waitForSelector('#sup .picked');
await page.fill('#qt', '100'); await page.dispatchEvent('#qt', 'input');
await page.fill('#uc', '50'); await page.dispatchEvent('#uc', 'input');
await page.waitForTimeout(150);
await shot('purchase-form');
await page.click('#sv');
await page.waitForFunction(() => location.hash.startsWith('#/purchase/') || document.querySelector('.sheet .err-box'));
if (await page.$('.sheet .err-box')) throw new Error('purchase: ' + await page.textContent('.sheet .err-box'));
await page.waitForSelector('.list.tl');
const purId = Number(page.url().split('/').pop());
// העברה של 30 יחידות לשותף השני מתוך כרטיס הרכישה
await page.click('#mv'); await page.waitForSelector('.sheet #fr');
await page.fill('.sheet #qt', '30'); await page.dispatchEvent('.sheet #qt', 'input');
await page.waitForTimeout(300);
await shot('transfer-form');
await page.click('.sheet #sv'); await page.waitForTimeout(600);
await page.waitForSelector('.list.tl');
if (!(await page.textContent('.list.tl')).includes('30 יחידות הועברו')) throw new Error('transfer missing in purchase timeline');
await shot('purchase-card');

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
await page.fill('#am', '100'); await page.fill('#ct', 'שילוח'); await page.click('details.more summary'); await page.fill('#de', 'משלוח ללקוח');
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
await page.goto(base + '/#/purchase/' + purId); await page.waitForSelector('.list.tl');
if (!(await page.textContent('.list.tl')).includes('יוסי כהן')) throw new Error('sale missing in purchase timeline');
await shot('purchase-card-after-sale');
await page.goto(base + '/#/suppliers'); await page.waitForSelector('[data-s]'); await shot('suppliers');
await page.click('[data-s]'); await page.waitForSelector('h1'); await page.waitForTimeout(300); await shot('supplier-card');
await page.goto(base + '/#/activity?view=stock'); await page.waitForSelector('.list'); await shot('journal-stock');
await page.goto(base + '/#/customer/' + custId); await page.waitForSelector('.src-list a'); await shot('customer-sale-source');
// הצעות נוספות: מלאי נמוך, מועד תשלום לספק, השוואת מחירים, ייצוא לאקסל
await api('POST', '/api/products/' + prod.id, { lowStock: 45 });
const sp2 = await api('POST', '/api/suppliers', { name: 'ספק שני' });
await api('POST', '/api/purchases', { supplierId: sp2.id, productId: prod.id, date: today, qty: 10, unitCost: 45, locationId: (await api('GET', '/api/locations'))[1].id,
  funding: [{ source: 'supplier', amount: 450 }], supplierDueDate: today });
await page.goto(base + '/#/home'); await page.waitForSelector('.card.alerts'); await shot('home-alerts');
await page.goto(base + '/#/stock'); await page.waitForSelector('tr.low'); await shot('stock-low');
await page.goto(base + '/#/suppliers'); await page.waitForSelector('#cmp table'); await shot('suppliers-compare');
await page.goto(base + '/#/supplier/' + sp2.id); await page.waitForSelector('#pay'); await shot('supplier-due');
await page.goto(base + '/#/activity'); await page.waitForSelector('#csv');
const csvRes = await page.request.get(base + (await page.getAttribute('#csv', 'href')));
if (!(await csvRes.text()).includes('תאריך,תחום')) throw new Error('csv export');

// סגירת חשבון דרך האשף: לפי עיקרון החזר ההשקעה עדיין אין רווח לחלוקה (ההשקעה במלאי לא הוחזרה) — סגירה בלי חלוקה
await page.goto(base + '/#/close'); await page.waitForSelector('#da');
if (Number(await page.inputValue('#da')) !== 0) throw new Error('לפני החזר ההשקעה לא אמור להיות סכום לחלוקה');
await shot('close-wizard');
await page.click('#cl');
await page.waitForFunction(() => location.hash.startsWith('#/closing/'));
await page.waitForTimeout(400);
await shot('closing-approved');
// לשונית התחשבנות שותפים: הודעת נעילה ופס התקדמות
await page.goto(base + '/#/settle'); await page.waitForSelector('.lockmsg');
if (!/טרם הושלם החזר ההשקעה/.test(await page.textContent('.lockmsg'))) throw new Error('הודעת נעילה');
await page.waitForSelector('.pbar'); await shot('settle-locked');

// השותף מצטרף ומשנה אחוזים כאדמין משני — יוצר התראה
const pctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
const pp = await pctx.newPage();
pp.on('pageerror', e => errors.push('partner: ' + e.message));
const msg = mail.last('dani@example.com');
await pp.goto(base + '/#/join/' + mail.tokenOf(msg));
await pp.waitForSelector('#un');
await pp.fill('#un', 'dani'); await pp.fill('#pw', 'PartnerPass99'); await pp.fill('#pw2', 'PartnerPass99');
await pp.click('#go');
await pp.waitForSelector('#vc');
await pp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-partner-join-code.png`), fullPage: true });
await pp.fill('#vc', mail.codeOf(msg));
await pp.waitForSelector('.note-box');
await pp.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-partner-viewer-home.png`), fullPage: true });

// המנהל מפעיל ״אדמין משני״ מההגדרות (עם אימות חוזר)
await page.goto(base + '/#/settings'); await page.waitForSelector('text=חיבור האייפון שלי');
await shot('settings');
await page.goto(base + '/#/users'); await page.waitForSelector('[data-role][value="1"]');
await shot('users');
await page.check('[data-role][value="1"]');
await page.waitForTimeout(800);
await reauthIfAsked();
await page.waitForTimeout(600);
// השותף משנה אחוזים
await pp.goto(base + '/#/partners'); await pp.reload(); await pp.waitForSelector('#spct');
await pp.fill(`[data-pct="${A}"]`, '55'); await pp.fill(`[data-pct="${B}"]`, '45'); await pp.dispatchEvent(`[data-pct="${B}"]`, 'input');
await pp.click('#spct'); await pp.waitForTimeout(600);
await page.goto(base + '/#/events'); await page.waitForSelector('#ev-list .ev-row');
await shot('events');
// השינוי של השותף ממתין לאישור: המנהל פותח את הבקשה ורואה ערך קיים מול מוצע
await page.goto(base + '/#/requests'); await page.waitForSelector('[data-go]');
await page.click('[data-go]'); await page.waitForSelector('#ok');
await shot('request-detail');
await page.click('#ok');
await page.waitForTimeout(800);
await reauthIfAsked();
await page.waitForSelector('text=אושרה ובוצעה');
await page.goto(base + '/#/audit'); await page.waitForSelector('#al li'); await shot('audit');

// תקבול 600 בתאריך הפירעון
await api('POST', '/api/receipts', { customerId: custId, date: addMonths(today, 1), amount: 600, method: 'העברה בנקאית', receivedBy: A, dest: 'cash' });
await page.goto(base + '/#/customer/' + custId); await page.waitForSelector('.tiles'); await shot('customer-paid');

// אדם בלי הזמנה
const anon = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
await anon.goto(base + '/#/customers'); await anon.waitForSelector('#lg');
await anon.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-anonymous-login.png`) });
if ((await anon.request.get(base + '/api/customers', { headers: { 'X-Req': '1' } })).status() !== 401) throw new Error('גישה בלי כניסה');

// כניסה מלאה מאייפון: שם משתמש + סיסמה → מסך קוד → קוד שגוי → קוד נכון → בית
const ishot = async (pg, name) => { await pg.waitForTimeout(250); await pg.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true }); };
await anon.fill('#lg', 'dani'); await anon.fill('#pw', 'PartnerPass99'); await anon.click('#go');
await anon.waitForSelector('#oc');
const t = await anon.textContent('#lc');
for (const x of ['אימות באמצעות דואר אלקטרוני', 'שלחנו קוד בן 6 ספרות', 'd•', 'הקוד תקף עוד', 'שליחת קוד חדש', 'חזרה למסך ההתחברות'])
  if (!t.includes(x)) throw new Error('מסך הקוד חסר: ' + x);
const attrs = await anon.$eval('#oc', e => [e.inputMode, e.autocomplete, e.pattern]);
if (attrs.join() !== 'numeric,one-time-code,[0-9]*') throw new Error('שדה הקוד: ' + attrs.join());
if (!(await anon.$eval('#cb-rs', e => e.disabled))) throw new Error('שליחה חוזרת צריכה להיות חסומה 30 שניות');
await ishot(anon, 'login-email-code-iphone');
const good = mail.codeOf(mail.last('dani@example.com'));
await anon.fill('#oc', 'ab' + (good === '111111' ? '222222' : '111111')); // הדבקה עם תווים לא ספרתיים
await anon.waitForSelector('#cb-err .err-box');
if (!/נותרו 4 ניסיונות/.test(await anon.textContent('#cb-err'))) throw new Error('הודעת קוד שגוי');
await ishot(anon, 'login-wrong-code');
await anon.fill('#oc', good);
await anon.waitForSelector('nav.tabs');
if (!/^#\/customers/.test(await anon.evaluate(() => location.hash))) throw new Error('חזרה למסך המבוקש אחרי הכניסה');
await ishot(anon, 'login-done-iphone');

// כניסה ממחשב: המנהל, עם שם המשתמש. הדבקת הקוד מתוך טקסט עם רווחים
const desk = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' })).newPage();
desk.on('pageerror', e => errors.push('desktop: ' + e.message));
await desk.goto(base + '/'); await desk.waitForSelector('#lg');
await desk.fill('#lg', 'avi@example.com'); await desk.fill('#pw', 'StrongPass123'); await desk.press('#pw', 'Enter');
await desk.waitForSelector('#oc');
await ishot(desk, 'login-email-code-desktop');
const dc = ownerCode();
await desk.fill('#oc', dc.slice(0, 3) + ' ' + dc.slice(3));
await desk.waitForSelector('nav.tabs');
await ishot(desk, 'login-done-desktop');
// חזרה למסך ההתחברות ממסך הקוד
const back = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
await back.goto(base + '/'); await back.waitForSelector('#lg');
await back.fill('#lg', 'dani'); await back.fill('#pw', 'PartnerPass99'); await back.click('#go');
await back.waitForSelector('#cb-back'); await back.click('#cb-back'); await back.waitForSelector('#pw');
if (await back.inputValue('#lg') !== 'dani') throw new Error('שם המשתמש נשמר אחרי חזרה');
// שחזור סיסמה מהמסך
await back.click('#fg'); await back.waitForSelector('#fp');
await back.fill('#fl', 'dani'); await back.fill('#fp', 'PartnerPass2027'); await back.fill('#fp2', 'PartnerPass2027'); await back.click('#fs');
await back.waitForSelector('.sheet #oc');
await ishot(back, 'forgot-email-code');
await back.fill('.sheet #oc', mail.codeOf(mail.last('dani@example.com')));
await back.waitForSelector('.toast');
await back.fill('#pw', 'PartnerPass2027'); await back.click('#go'); await back.waitForSelector('#oc');
await back.fill('#oc', mail.codeOf(mail.last('dani@example.com'))); await back.waitForSelector('nav.tabs');

await browser.close(); server.close();
console.log(JSON.stringify({ shots, errors }, null, 1));
process.exit(errors.length ? 1 : 0);

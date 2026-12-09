// בדיקת דפדפן לשדרוג ניהול הנתונים: מרכז ההתראות (מחיקה, החלקה, בחירה מרובה, ביטול), סל מחזור, משתמשים והזמנות,
// לקוחות (עריכה, ארכיון, מחיקה), תיקון תשלום, ביטול עסקה, הוצאות ושותפים — באייפון ובמחשב, עם תצלומי מסך.
// הרצה: node --no-warnings test/ui-manage.mjs <תיקיית-תצלומים>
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
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-manage-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uim-'));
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

async function newUser(device) {
  const ctx = await browser.newContext({ ...device, locale: 'he-IL', timezoneId: 'Asia/Jerusalem' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const api = async (method, url, data) => {
    const r = await page.request.fetch(base + url, { method, headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
    const j = await r.json().catch(() => ({})); if (!r.ok()) throw new Error(url + ' ' + r.status() + ' ' + JSON.stringify(j)); return j;
  };
  const login = async (email, password) => {
    const k = mail.inbox.length;
    const r = await api('POST', '/api/auth/login', { login: email, password });
    const m = mail.inbox.slice(k).reverse().find(x => x.to === email);
    await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) });
  };
  const shot = async (name) => { await page.waitForTimeout(250); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true }); };
  // אימות חוזר שנפתח בחלון: מזינים את הקוד מהדוא״ל
  const reauth = async (email) => {
    const box = await page.waitForSelector('.sheet #oc', { timeout: 3000 }).catch(() => null);
    if (!box) return false;
    await page.waitForTimeout(150);
    await page.fill('.sheet #oc', mail.codeOf(mail.last(email)));
    await page.waitForSelector('.sheet #oc', { state: 'detached' });
    return true;
  };
  const go = async (hash) => { if (page.url() === base + '/' + hash) await page.reload(); else await page.goto(base + '/' + hash); await page.waitForSelector('#main > *'); await page.waitForTimeout(200); };
  const menu = async (rowSel, label) => {
    await page.click(`${rowSel} .kebab`);
    await page.click(`.kmenu button:has-text("${label}")`);
  };
  const confirm = async (reason) => { await page.waitForSelector('#ca-ok'); if (reason !== undefined && await page.$('#ca-r')) await page.fill('#ca-r', reason); await page.click('#ca-ok'); };
  return { ctx, page, api, login, shot, reauth, go, menu, confirm };
}

// ---------- הקמה ----------
const O = await newUser(devices['iPhone 13']);
await O.api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'אבי', email: 'avi@example.com', password: 'StrongPass123', partnerName: 'דני', productName: 'מארז', plannedPrice: 90 });
await O.login('avi@example.com', 'StrongPass123');
const me = await O.api('GET', '/api/me');
const P = Object.fromEntries(me.partners.map(p => [p.name, p.id]));
const inv = await O.api('POST', '/api/invites', { email: 'dani@example.com', name: 'דני', partnerId: P['דני'], role: 'viewer' });
const tok = mail.tokenOf(mail.last('dani@example.com'));
const D = await newUser(devices['iPhone 13']);
await D.api('POST', `/api/join/${tok}/complete`, { code: mail.codeOf(mail.last('dani@example.com')), username: 'dani', password: 'DaniPass1234', name: 'דני' });
const danyId = (await O.api('GET', '/api/users')).find(u => u.role === 'partner').id;
await O.go('#/users'); // אימות חוזר להפעלת אדמין משני
await O.api('POST', '/api/auth/reauth/send', {}).then(async (r) => O.api('POST', '/api/auth/reauth', { challenge: r.challenge, code: mail.codeOf(mail.last('avi@example.com')) }));
await O.api('POST', `/api/users/${danyId}/secondary`, { on: true });
await O.api('POST', '/api/investments', { partnerId: P['אבי'], amount: 20000, date: today, dest: 'cash' });
const prod = (await O.api('GET', '/api/products'))[0];
await O.api('POST', '/api/purchases', { newSupplier: { name: 'ספק ראשי' }, productId: prod.id, date: today, qty: 100, unitCost: 50, extraCost: 0, plannedPrice: 90, funding: [{ source: 'cash', amount: 5000 }] });
await O.api('POST', '/api/events/delete', { all: true }); // מתחילים מרשימה נקייה
// בקשות של דני → התראות למנהל
for (const nm of ['לקוח א', 'לקוח ב', 'לקוח ג', 'לקוח ד']) await D.api('POST', '/api/customers', { name: nm });

// ---------- מרכז ההתראות ----------
const evCount = async () => (await O.page.$$('#ev-list .ev-row')).length;
const bell = async () => O.page.$eval('#unseen', b => b.classList.contains('hidden') ? 0 : Number(b.textContent));
await O.go('#/events');
assert.equal(await evCount(), 4);
assert.equal(await bell(), 4);
await O.shot('events-list');
// מחיקה בודדת בפח → המונה יורד מיד, הודעת ביטול
await O.page.click('#ev-list .ev-row:first-child .icon-btn');
await O.page.waitForSelector('.toast.undo');
assert.equal(await evCount(), 3); assert.equal(await bell(), 3);
await O.shot('events-deleted-undo-toast');
// ביטול → חוזרת
await O.page.click('.toast.undo button');
await O.page.waitForFunction(() => document.querySelectorAll('#ev-list .ev-row').length === 4);
assert.equal(await bell(), 4);
// סימון כלא נקרא / נקרא מתפריט ⋮
await O.menu('#ev-list .ev-row:nth-child(2)', 'סימון כנקראה');
await O.page.waitForFunction(() => document.getElementById('unseen').textContent === '3');
await O.shot('events-menu-marked-read');
// החלקה שמאלה במסך מגע → מחיקה
const row = await O.page.$('#ev-list .ev-row:nth-child(3)');
const bx = await row.boundingBox();
const cdp = await O.ctx.newCDPSession(O.page);
const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: bx.y + bx.height / 2 }] });
await touch('touchStart', bx.x + bx.width - 20);
for (let k = 1; k <= 10; k++) await touch('touchMove', bx.x + bx.width - 20 - k * 25);
await touch('touchEnd');
await O.page.waitForFunction(() => document.querySelectorAll('#ev-list .ev-row').length === 3);
await O.page.waitForSelector('.toast.undo');
// בחירה מרובה → מחיקת שתיים
await O.page.click('#ev-sel');
await O.page.click('#ev-list .ev-row:nth-child(1) input[type=checkbox]');
await O.page.click('#ev-list .ev-row:nth-child(2) input[type=checkbox]');
await O.shot('events-multiselect');
await O.page.click('#sel-del');
await O.page.waitForFunction(() => document.querySelectorAll('#ev-list .ev-row').length === 1);
await O.page.click('#ev-sel');
// מחיקת הכל → ״אין התראות חדשות״ ומונה 0
await O.menu('.row', 'מחיקת כל ההתראות');
await O.confirm();
await O.page.waitForSelector('text=אין התראות חדשות');
assert.equal(await bell(), 0);
await O.shot('events-empty');
// נשמר בשרת: טעינה מחדש וכניסה ממכשיר אחר
await O.page.reload(); await O.page.waitForSelector('text=אין התראות חדשות');
const O2 = await newUser({ viewport: { width: 1280, height: 860 } });
await O2.login('avi@example.com', 'StrongPass123');
await O2.go('#/events');
// כניסה ממכשיר חדש יוצרת התראת אבטחה חדשה — אבל ההתראות שנמחקו לא חוזרות
assert.equal((await O2.api('GET', '/api/events?kind=request')).items.length, 0);
// הבקשות עצמן לא נמחקו
assert.equal((await O.api('GET', '/api/requests/count')).pending, 4);
// התראה חדשה מגיעה רגיל ומעדכנת את המונה
await D.api('POST', '/api/customers', { name: 'לקוח ה' });
await O2.go('#/events'); assert.equal((await O2.api('GET', '/api/events?kind=request')).items.length, 1);
await O2.shot('desktop-events-new');
console.log('✓ מרכז ההתראות');

// ---------- לקוח: עריכה מלאה מתפריט ⋮ ----------
const sale = await O.api('POST', '/api/sales', { newCustomer: { name: 'משה כהן', phone: '052-7777777' }, productId: prod.id, date: today, qty: 5, unitPrice: 2000, sellerId: P['אבי'], payMode: 'credit', creditDays: 30 });
const cid = sale.customerId;
await O.go('#/customer/' + cid);
await O.page.click('#ec');
await O.page.fill('.sheet #ad', 'הרצל 10, חיפה');
await O.page.selectOption('.sheet #pa', String(P['דני']));
await O.shot('customer-edit-form');
await O.page.click('.sheet #sv');
await O.page.waitForSelector('text=הרצל 10, חיפה');
await O.page.waitForSelector('text=שותף אחראי: דני');
console.log('✓ עריכת לקוח');

// ---------- תיקון תשלום: 3,000 במקום 2,000 → חוב 8,000 וקבלה מתקנת ----------
const rc = await O.api('POST', '/api/receipts', { customerId: cid, date: today, amount: 3000, method: 'מזומן', receivedBy: P['אבי'], dest: 'cash' });
assert.equal((await O.api('GET', `/api/customers/${cid}`)).open, ag(7000));
const cash0 = (await O.api('GET', '/api/dashboard')).closing.cash;
await O.go('#/customer/' + cid);
await O.shot('customer-card-with-menu');
const rcRow = `li:has(a[href="#/receipt/${rc.id}"])`;
await O.menu(rcRow, 'תיקון (קבלה מתקנת)');
await O.page.fill('.sheet #am', '2000');
await O.page.fill('.sheet #rs', 'הוקלד 3,000 במקום 2,000');
await O.shot('receipt-correct-form');
await O.page.click('.sheet #sv');
await O.reauth('avi@example.com');
await O.page.waitForSelector('text=מתקן תשלום קודם');
const cu1 = await O.api('GET', `/api/customers/${cid}`);
assert.equal(cu1.open, ag(8000)); assert.equal(cu1.paid, ag(2000));
assert.equal((await O.api('GET', '/api/dashboard')).closing.cash, cash0 - ag(1000));
const fixed = cu1.receipts.find(r => r.replaces === rc.id);
assert.ok(fixed, 'נוצר תשלום מתקן');
await O.page.waitForSelector(`text=מתקן תשלום קודם`);
await O.shot('receipt-corrected');
await O.go('#/receipt/' + fixed.id);
await O.shot('corrective-receipt-doc');
console.log('✓ תיקון תשלום וחוב 8,000');

// ---------- ביטול עסקה: 5 יחידות חוזרות למלאי פעם אחת ----------
const qty0 = (await O.api('GET', '/api/products'))[0].qty;
const prof0 = (await O.api('GET', '/api/dashboard')).profit;
await O.go('#/customer/' + cid);
await O.menu('.card:has([data-rt])', 'ביטול העסקה');
await O.page.fill('.sheet #rs', 'הלקוח ביטל');
await O.page.click('.sheet #sv');
await O.page.waitForSelector('text=העסקה בוטלה במלואה');
assert.equal((await O.api('GET', '/api/products'))[0].qty, qty0 + 5);
assert.equal((await O.api('GET', `/api/customers/${cid}`)).open, 0);
assert.equal((await O.api('GET', '/api/dashboard')).profit, prof0 - ag(10000 - 250));
await O.shot('sale-cancelled');
console.log('✓ ביטול עסקה, מלאי ורווח');

// ---------- הוצאה: עריכה, שכפול וביטול עם עדכון הרווח ----------
const d0 = await O.api('GET', '/api/dashboard');
const ex = await O.api('POST', '/api/expenses', { date: today, amount: 200, category: 'שילוח', description: 'משלוח', source: 'cash' });
await O.go('#/expenses');
await O.page.click(`[data-xe-ed="${ex.id}"]`);
await O.page.fill('.sheet #am', '350');
await O.page.$eval('.sheet details.more', d => { d.open = true; });
await O.page.fill('.sheet #rs', 'הסכום האמיתי');
await O.page.click('.sheet #sv');
await O.page.waitForSelector('text=350');
assert.equal((await O.api('GET', '/api/dashboard')).profit, d0.profit - ag(350));
await O.page.click(`[data-xe-del="${ex.id}"]`);
await O.shot('expense-void-confirm');
await O.confirm('נרשם בטעות');
await O.page.waitForSelector(`[data-xe-del="${ex.id}"]`, { state: 'detached' });
assert.equal((await O.api('GET', '/api/dashboard')).profit, d0.profit);
console.log('✓ הוצאה: עריכה וביטול');

// ---------- ארכיון ומחיקה של לקוח, ושחזור מסל המחזור ----------
const s2 = await O.api('POST', '/api/sales', { newCustomer: { name: 'חייב' }, productId: prod.id, date: today, qty: 1, unitPrice: 500, sellerId: P['אבי'], payMode: 'credit', creditDays: 30 });
await O.go('#/customer/' + s2.customerId);
await O.menu('.row', 'העברה לארכיון');
await O.confirm('לא פעיל');
await O.page.waitForSelector('text=ללקוח יש חוב פתוח');
await O.shot('archive-debt-warning');
await O.confirm();
await O.page.waitForSelector('text=הלקוח בארכיון');
// מחיקה של לקוח עם עסקאות → מוצעת העברה לארכיון
await O.menu('.row', 'מחיקת לקוח');
await O.confirm('ניסיון');
await O.page.waitForSelector('text=אי אפשר למחוק');
await O.page.click('#ca-no');
const empty = await O.api('POST', '/api/customers', { name: 'לקוח כפול' });
await O.go('#/customer/' + empty.id);
await O.menu('.row', 'מחיקת לקוח');
await O.shot('delete-confirm');
await O.confirm('נפתח פעמיים');
await O.page.waitForFunction(() => location.hash === '#/customers');
await O.go('#/bin');
await O.page.waitForSelector('text=לקוח כפול');
await O.shot('recycle-bin');
await O.menu('li:has-text("לקוח כפול")', 'שחזור');
await O.confirm();
await O.page.waitForFunction(() => !document.body.innerText.includes('לקוח כפול') || !document.querySelector('[data-kebab]'));
await O.page.waitForTimeout(400);
assert.ok((await O.api('GET', '/api/bin')).items.some(x => x.entity === 'expense'), 'ההוצאה שנמחקה קודם נמצאת בסל וניתנת לשחזור');
assert.equal((await O.api('GET', `/api/customers/${empty.id}`)).name, 'לקוח כפול');
console.log('✓ ארכיון, מחיקה ושחזור');

// ---------- משתמשים: השעיה, החזרה, מחיקה; הגנה על המנהל ----------
await O.go('#/users');
await O.shot('users');
const urow = 'li:has-text("דני · אדמין")';
await O.menu(urow, 'השעיה זמנית');
await O.confirm('חופשה');
await O.page.waitForSelector('text=מושעה');
assert.equal((await D.page.request.get(base + '/api/dashboard')).status(), 401);
await O.menu(urow, 'החזרה לפעילות');
await O.confirm();
await O.reauth('avi@example.com');
await O.page.waitForFunction(() => !document.body.innerText.includes('מושעה'));
// אין תפריט מחיקה למנהל הראשי עצמו
const ownerMenu = await O.page.$('li:has-text("אבי · ") .kebab');
if (ownerMenu) { await ownerMenu.click(); assert.equal(await O.page.$('.kmenu button:has-text("מחיקת משתמש")'), null); await O.page.keyboard.press('Escape'); }
// הזמנת משתמש שאינו שותף כשכל השותפים משויכים — הכפתור פעיל ונבחר ״ללא שיוך״
await O.go('#/users');
assert.equal(await O.page.$eval('#ip', e => e.value), 'none');
assert.equal(await O.page.$eval('#ig', e => e.disabled), false);
await O.page.click('#ich button[data-v="email"]'); await O.page.fill('#ie', 'osher@example.com'); await O.page.fill('#in', 'אושר');
await O.page.click('#ig');
await O.page.waitForSelector('#io .ok-box');
await O.shot('invite-no-partner');
assert.ok(mail.last('osher@example.com'), 'נשלח דוא״ל הזמנה');
console.log('✓ ניהול משתמשים');

// ---------- הרשאות: צופה לא רואה פעולות עריכה, ושרת חוסם ----------
await O.api('POST', `/api/users/${danyId}/secondary`, { on: false });
await D.login('dani@example.com', 'DaniPass1234');
await D.go('#/customer/' + cid);
assert.equal(await D.page.$('#ec'), null);
assert.equal((await D.page.request.post(base + `/api/customers/${cid}/delete`, { headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: { reason: 'x' } })).status(), 403);
assert.equal((await D.page.request.get(base + '/api/bin')).status(), 403);
await D.shot('viewer-customer-card');
console.log('✓ הרשאות צופה');

// ---------- שותפים: אחוזים מתאריך תחילה ----------
await O.go('#/partners');
await O.page.fill(`[data-pct="${P['אבי']}"]`, '60');
await O.page.fill(`[data-pct="${P['דני']}"]`, '40');
await O.page.fill('#preason', 'הסכם חדש');
await O.page.click('#spct');
await O.reauth('avi@example.com');
await O.page.waitForSelector('text=היסטוריית אחוזים');
await O.shot('partners-pcts-history');
console.log('✓ אחוזים עם תאריך תחילה');

// ---------- מחשב ----------
await O2.go('#/customer/' + cid);
await O2.page.click('.row .kebab');
await O2.shot('desktop-customer-menu');
await O2.page.keyboard.press('Escape');
await O2.go('#/bin');
await O2.shot('desktop-bin');

// ---------- סיכום ----------
await browser.close(); server.close(); mail.close();
if (errors.length) { console.error('שגיאות בדפדפן:', errors); process.exit(1); }
console.log('הכול עבר. תצלומים ב־' + shots);

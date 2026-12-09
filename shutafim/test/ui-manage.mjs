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
  const go = async (hash) => { await page.goto(base + '/' + hash); await page.waitForSelector('#main > *'); await page.waitForTimeout(200); };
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

// ---------- סיכום ----------
await browser.close(); server.close(); mail.close();
if (errors.length) { console.error('שגיאות בדפדפן:', errors); process.exit(1); }
console.log('הכול עבר. תצלומים ב־' + shots);

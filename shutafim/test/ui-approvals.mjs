// בדיקת ממשק משני חשבונות נפרדים (מסך אייפון): רובי (מנהל ראשי) ושותף ב׳ (אדמין משני בפיקוח).
// קבלת תשלום → קבלה + PDF; השותף שולח גבייה והוצאת שליח לאישור; רובי מאשר ממרכז האישורים; מחוברים עכשיו; יומן פעילות.
// הרצה: node --no-warnings test/ui-approvals.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { todayIL } from '../server/util.js';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-shots-approvals');
fs.mkdirSync(shots, { recursive: true });
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';
process.env.SETUP_CODE = 'ui-setup-code';
process.env.PUSH_ALLOW_ANY = '1';
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-ui2-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;
const today = todayIL();

const browser = await chromium.launch();
const errors = [];
let n = 0;
async function phone(who) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], locale: 'he-IL', timezoneId: 'Asia/Jerusalem', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${who}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`); });
  const api = async (method, url, data) => {
    const r = await page.request.fetch(base + url, { method, headers: { 'X-Req': '1', 'Content-Type': 'application/json' }, data: data ? JSON.stringify(data) : undefined });
    const j = await r.json(); if (!r.ok()) throw new Error(url + ' ' + JSON.stringify(j)); return j;
  };
  const shot = async (name) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${who}-${name}.png`), fullPage: true }); };
  return { ctx, page, api, shot };
}
const ok = (c, msg) => { if (!c) throw new Error('נכשל: ' + msg); console.log('✓', msg); };

// ---- רובי: הקמה ונתוני בסיס ----
const R = await phone('rubi');
await R.page.goto(base + '/');
await R.api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'רובי', email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 160 });
{ const l = await R.api('POST', '/api/auth/login', { login: 'rubi@example.com', password: 'StrongPass123' }); await R.api('POST', '/api/auth/login/verify', { challenge: l.challenge, code: mail.codeOf(mail.last('rubi@example.com')) }); }
const me = await R.api('GET', '/api/me'); const P = Object.fromEntries(me.partners.map(p => [p.name, p.id]));
const locs = await R.api('GET', '/api/locations'); const L = Object.fromEntries(locs.map(l => [l.partnerId, l.id]));
const prod = (await R.api('GET', '/api/products'))[0].id;
await R.api('POST', '/api/settings', { businessName: 'מארזי רובי', businessPhone: '050-1111111' });
await R.api('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prod, date: today, qty: 100, unitCost: 107, buyerId: P['רובי'], locationId: L[P['רובי']], funding: [{ source: 'partner', partnerId: P['רובי'], amount: 10700 }] });
const sale = await R.api('POST', '/api/sales', { newCustomer: { name: 'מאור', phone: '052-3334444' }, productId: prod, date: today, qty: 100, unitPrice: 160, sellerId: P['רובי'], payMode: 'installments', down: { amount: 0 }, count: 4, firstDue: today, freq: 'month' });
const maor = sale.customerId;

// ---- רובי: קבלת תשלום מהטופס → "התשלום התקבל" → קבלה → PDF ----
await R.page.goto(base + '/?fresh=1#/customer/' + maor);
await R.page.waitForSelector('#nr');
await R.page.click('#nr');
await R.page.waitForSelector('#am');
await R.page.fill('#am', '4000');
await R.shot('receipt-form');
await R.page.click('#sv');
await R.page.waitForSelector('text=התשלום התקבל');
await R.shot('payment-received');
ok(await R.page.isVisible('#op') && await R.page.isVisible('#pdf') && await R.page.isVisible('#wa'), 'אחרי שמירה: פתיחת קבלה, הורדת PDF, שיתוף בוואטסאפ');
await R.page.click('#op');
await R.page.waitForSelector('.receipt');
const rtext = await R.page.textContent('.receipt');
ok(/מארזי רובי/.test(rtext) && /אישור קבלת תשלום מס׳/.test(rtext) && /מאור/.test(rtext), 'כותרת הקבלה: שם העסק, מספר, לקוח');
ok(/16,000/.test(rtext) && /4,000/.test(rtext) && /12,000/.test(rtext), 'קבלה: 16,000 / 4,000 / 12,000');
ok(!/10,700|5,300|רווח|עלות/.test(rtext), 'בקבלה אין עלות או רווח');
await R.shot('receipt');
const [dl] = await Promise.all([R.page.waitForEvent('download'), R.page.click('#pdf')]);
const pdfPath = path.join(shots, 'receipt.pdf'); await dl.saveAs(pdfPath);
const pdf = fs.readFileSync(pdfPath);
ok(pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 20000 && /%%EOF$/.test(pdf.toString('latin1').trim()), `קובץ PDF תקין (${Math.round(pdf.length / 1024)}KB)`);

// ---- השותף: הזמנה → הפעלה עם שם משתמש → אדמין משני בפיקוח ----
await R.api('POST', '/api/invites', { partnerId: P['שותף ב׳'], email: 'partner@example.com', name: 'שותף ב׳' });
const B = await phone('partner');
const pm = mail.last('partner@example.com');
await B.api('POST', `/api/join/${mail.tokenOf(pm)}/complete`, { code: mail.codeOf(pm), password: 'PartnerPass99', name: 'שותף ב׳', username: 'partner.b' });
const pu = (await R.api('GET', '/api/users')).find(u => u.role === 'partner');
{ const ra = await R.api('POST', '/api/auth/reauth/send', {}); await R.api('POST', '/api/auth/reauth', { challenge: ra.challenge, code: mail.codeOf(mail.last('rubi@example.com')) }); }
await R.api('POST', `/api/users/${pu.id}/secondary`, { on: true });

// ---- השותף: גבייה של 4,000 → "שלח לרובי לאישור" ----
// מצב הגבייה באישור מנהל (ברירת המחדל החדשה: גבייה נרשמת מיד והניתוב ממתין לאישור)
await R.api('POST', '/api/routing/settings', { receiptsDirect: false });
await B.page.goto(base + '/#/customer/' + maor);
await B.page.waitForSelector('#nr');
await B.page.click('#nr');
await B.page.waitForSelector('#am');
ok((await B.page.textContent('#sv')).includes('שלח לרובי לאישור'), 'כפתור השמירה אצל השותף: ״שלח לרובי לאישור״');
ok(await B.page.isVisible('text=שמירה בטיוטה'), 'אפשר לשמור בטיוטה');
await B.page.fill('#am', '4000');
await B.page.selectOption('#rb', 'p:' + P['שותף ב׳']);
await B.page.click('#sv');
await B.page.waitForSelector('text=נשלח לרובי לאישור');
await B.shot('sent-for-approval');
await B.page.click('#pc');
await B.page.reload(); await B.page.waitForSelector('.tile');
const ctext = await B.page.textContent('main');
ok(/חוב רשום/.test(ctext) && /גבייה ממתינה לאישור/.test(ctext), 'כרטיס לקוח: חוב רשום לצד גבייה ממתינה לאישור');
await B.shot('customer-pending');
// הוצאת שליח לעסקה מתוך הכרטיס
await B.page.click('[data-xe]');
await B.page.waitForSelector('#ty');
await B.page.click('#ty [data-t="משלוח / שליח"]');
await B.page.fill('#am', '75');
await B.shot('expense-for-sale');
await B.page.click('#sv');
await B.page.waitForSelector('text=נשלח לרובי לאישור');
await B.page.click('#pc');
await B.page.goto(base + '/#/requests');
await B.page.waitForSelector('.list');
await B.shot('my-requests');

// ---- רובי: מרכז האישורים ----
await R.page.goto(base + '/#/home');
await R.page.waitForSelector('text=ממתין לאישור שלי');
await R.page.waitForTimeout(400);
ok((await R.page.textContent('#rqc')).includes('2'), 'בית: ״ממתין לאישור שלי״ עם 2 בקשות');
await R.shot('home-pending');
await R.page.goto(base + '/#/requests');
await R.page.waitForSelector('[data-go]');
await R.shot('requests');
const reqs = await R.api('GET', '/api/requests?status=pending');
const payReq = reqs.find(r => r.title === 'גבייה');
await R.page.goto(base + '/#/requests/' + payReq.id);
await R.page.waitForSelector('#ok');
const rq = await R.page.textContent('main');
ok(/מאור שילם 4,000 ₪ לשותף ב׳\. לאחר אישור, יתרת החוב תרד מ־12,000 ₪ ל־8,000 ₪/.test(rq), 'סיכום במשפט אחד עם השפעה על החוב');
await R.shot('request-detail');
await R.page.click('#ok');
await R.page.waitForSelector('text=אושרה ובוצעה');
await R.shot('request-approved');
const expReq = reqs.find(r => r.title === 'הוצאה');
await R.page.goto(base + '/#/requests/' + expReq.id);
await R.page.waitForSelector('#ok'); await R.page.click('#ok');
await R.page.waitForSelector('text=אושרה ובוצעה');
await R.page.goto(base + '/#/customer/' + maor);
await R.page.waitForSelector('text=הרווח שלנו');
const card = (await R.page.textContent('main')).replace(/[\u2066-\u2069]/g, '');
ok(/חשבון הלקוח/.test(card) && /נשאר לגבות/.test(card) && /8,000/.test(card), 'בלוק ״חשבון הלקוח״: נשאר לגבות 8,000');
ok(/10,700/.test(card) && /5,300/.test(card) && /משלוח \/ שליח/.test(card) && /רווח לאחר הוצאות/.test(card) && /5,225/.test(card), 'בלוק ״הרווח שלנו״: 10,700 / 5,300 / משלוח 75 / 5,225');
ok(/סה״כ רווח מהלקוח לאחר הוצאות/.test(card), 'כרטיס לקוח: סה״כ רווח מהלקוח לאחר הוצאות');
ok((await R.page.$$('text=הצג קבלה')).length === 2, 'שתי קבלות עם ״הצג קבלה״');
await R.shot('customer-card');

// ---- מחוברים עכשיו, משתמשים, יומן פעילות, הגדרות ----
await B.api('POST', '/api/presence', { active: true });
await R.page.goto(base + '/#/online'); await R.page.waitForSelector('text=מחוברים עכשיו');
ok(/שותף ב׳/.test(await R.page.textContent('main')) && /אדמין משני בפיקוח/.test(await R.page.textContent('main')), 'מחוברים עכשיו: השותף מוצג עם התפקיד');
await R.shot('online');
await R.page.goto(base + '/#/users'); await R.page.waitForSelector('text=ניהול משתמשים והזמנות'); await R.shot('users');
await R.page.goto(base + '/#/audit'); await R.page.waitForSelector('#al li'); await R.shot('audit');
await R.page.goto(base + '/#/settings'); await R.page.waitForSelector('text=חיבור האייפון שלי'); await R.shot('settings');
await B.page.goto(base + '/#/requests'); await B.page.reload(); await B.page.waitForSelector('.list');
ok(/אושרה/.test(await B.page.textContent('main')), 'השותף רואה שהבקשות אושרו');
await B.page.goto(base + '/#/receipt/' + (await R.api('GET', `/api/customers/${maor}`)).receipts[0].id); await B.page.waitForSelector('.receipt');
await B.shot('receipt-approved');

await browser.close(); server.close();
if (errors.length) { console.error('שגיאות בדפדפן:\n' + errors.join('\n')); process.exit(1); }
console.log('הבדיקה עברה בלי שגיאות. תצלומים ב:', shots);

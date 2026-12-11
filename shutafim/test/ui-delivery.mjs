// בדיקת דפדפן (אייפון) למשלוח וגבייה — התרחיש המחייב:
// רובי רושם מכירה עם ״הוספת משלוח וגבייה״: שליח חדש מאור, אושר מנהל, דמי משלוח 100 מתוך הגבייה, הלקוח מסר 2,000.
// אושר (בטלפון שלו): ״רישום העברת כסף״ מאור → אושר 1,500, ואושר → רובי 1,200 (גם בלחיצה כפולה), ומציע ייעוד 1,200 להחזר מימון.
// רובי מאשר מהבית. בכל שלב: הסכומים בכרטיס המכירה, תשלום אחד בכרטיס הלקוח, ומסך היתרות לפי שליח ושותף.
// הרצה: node --no-warnings test/ui-delivery.mjs <תיקיית-תצלומים>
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
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-delivery-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uidl-'));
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
  return { page, api, go };
};
const shot = async (p, name, full = true) => { await p.waitForTimeout(300); await p.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: full }); };
const ok = (m) => console.log('✓ ' + m);
const login = async (api, login, pw) => { const k = mail.inbox.length; const r = await api('POST', '/api/auth/login', { login, password: pw }); const m = mail.inbox.slice(k).reverse().find(x => x.subject === 'קוד האימות שלך – חשבון שותפים'); await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) }); };
const ag = (x) => Math.round(x * 100);

const R = await mk();
await R.api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'רובי', email: 'r@example.com', password: 'StrongPass123', partnerName: 'אושר', productName: 'בלוגה', plannedPrice: 350 });
await login(R.api, 'r@example.com', 'StrongPass123');
const P = Object.fromEntries((await R.api('GET', '/api/me')).partners.map(p => [p.name, p.id]));
await R.api('POST', '/api/invites', { partnerId: P['אושר'], email: 'o@example.com', name: 'אושר', channel: 'email' });
const B = await mk();
{ const m = mail.last('o@example.com'); await B.api('POST', `/api/join/${mail.tokenOf(m)}/complete`, { code: mail.codeOf(m), password: 'OsherPass1234', name: 'אושר', username: 'osher' }); }
await login(B.api, 'osher', 'OsherPass1234');
const ou = (await R.api('GET', '/api/users')).find(u => u.role === 'partner');
{ const ra = await R.api('POST', '/api/auth/reauth/send', {}); await R.api('POST', '/api/auth/reauth', { challenge: ra.challenge, code: mail.codeOf(mail.last('r@example.com')) }); }
await R.api('POST', `/api/users/${ou.id}/secondary`, { on: true });
const prod = (await R.api('GET', '/api/products'))[0];
await R.api('POST', '/api/purchases', { newSupplier: { name: 'נאור' }, productId: prod.id, date: today, qty: 200, unitCost: 97, plannedPrice: 350, buyerId: P['רובי'], funding: [{ source: 'pocket', partnerId: P['רובי'], amount: 19400 }] });
const owedRubi = async () => (await R.api('GET', `/api/partners/${P['רובי']}/account`)).remaining.total;
const owed0 = await owedRubi();

// ---------- 1. רובי: מכירה חדשה עם ״הוספת משלוח וגבייה״ ----------
await R.go('#/home');
await R.page.click('[data-q="sale"]');
await R.page.waitForSelector('#qt');
await R.page.fill('#cn', 'לקוח המשלוח');
await R.page.fill('#qt', '10'); await R.page.fill('#up', '350');
await R.page.click('#pm [data-v="credit"]');
await R.page.waitForSelector('#dl-tg');
await R.page.click('#dl-tg');
await R.page.waitForSelector('#dl-c');
await R.page.selectOption('#dl-c', 'new'); await R.page.fill('#dl-cn', 'מאור');
await R.page.selectOption('#dl-m', String(P['אושר']));
await R.page.fill('#dl-cost', '100'); await R.page.selectOption('#dl-fm', 'collection');
await R.page.fill('#dl-col', '2000');
await R.page.waitForTimeout(200);
const calcTxt = await R.page.innerText('#dl-calc');
assert.ok(calcTxt.includes('נשאר אצל מאור למסירה') && calcTxt.includes('1,900'), calcTxt);
assert.ok(calcTxt.includes('נשאר ללקוח לשלם') && calcTxt.includes('1,500'), calcTxt);
await R.page.locator('#dlv').scrollIntoViewIfNeeded();
await shot(R.page, 'sale-form-delivery', false);
ok('טופס המכירה: שליח חדש, השותף המנהל, עלות 100 מתוך הגבייה, 2,000 שנמסרו → 1,900 אצל מאור, ללקוח נשאר 1,500');
await R.page.click('#sv');
await R.page.waitForFunction(() => /^#\/sale\/\d+/.test(location.hash));
const saleId = Number((await R.page.evaluate(() => location.hash)).split('/')[2]);
await R.page.waitForSelector('#sum');
let sumTxt = await R.page.innerText('#sum');
assert.ok(/נגבה[\s\S]*2,000/.test(sumTxt) && /הוצאת משלוח[\s\S]*100/.test(sumTxt) && /מאור[\s\S]*1,900/.test(sumTxt), sumTxt);
assert.ok(!/אושר[\s\S]*₪/.test(await R.page.innerText('#holders')), 'אצל אושר עוד אין כסף');
await shot(R.page, 'sale-card-collected');
ok('כרטיס המכירה: נגבה 2,000, הוצאת משלוח 100, אצל מאור 1,900');
const cust = (await R.api('GET', `/api/sales/${saleId}/card`)).customer.id;
const cu1 = await R.api('GET', `/api/customers/${cust}`);
assert.equal(cu1.receipts.length, 1); assert.equal(cu1.receipts[0].amount, ag(2000)); assert.equal(cu1.open, ag(1500));
ok('כרטיס הלקוח: תשלום אחד של 2,000, נשאר חוב 1,500');

// ---------- 2. אושר בטלפון שלו: מאור מסר לו 1,500 ----------
await B.go(`#/sale/${saleId}`);
await B.page.click('[data-tr]');
await B.page.waitForSelector('#fr');
assert.equal(await B.page.inputValue('#to'), `held:${P['אושר']}`, 'ברירת מחדל: לשותף שמנהל את המשלוח');
await B.page.fill('#am', '2000'); await B.page.waitForTimeout(150);
assert.ok((await B.page.innerText('#tc')).includes('אפשר להעביר עד'), 'מעל היתרה — אזהרה');
await B.page.fill('#am', '1500');
await shot(B.page, 'transfer-maor-to-osher', false);
await B.page.click('#sv');
await B.page.waitForSelector('text=ההעברה נרשמה');
await B.page.waitForTimeout(500);
let card = await R.api('GET', `/api/sales/${saleId}/card`);
const hv = (name) => card.summary.holders.find(x => x.name === name)?.amount || 0;
assert.equal(hv('מאור'), ag(400)); assert.equal(hv('אושר'), ag(1500));
ok('מאור → אושר 1,500: אצל מאור 400, אצל אושר 1,500');

// ---------- 3. אושר → רובי 1,200, בלחיצה כפולה ----------
await B.page.click('[data-tr]');
await B.page.waitForSelector('#fr');
await B.page.selectOption('#fr', `held:${P['אושר']}`); await B.page.waitForTimeout(100);
assert.equal(await B.page.inputValue('#to'), `held:${P['רובי']}`, 'ברירת מחדל: למממן המלאי');
await B.page.fill('#am', '1200');
await B.page.locator('#sv').dblclick();
await B.page.waitForSelector('text=ההעברה נרשמה');
await B.page.waitForTimeout(600);
card = await R.api('GET', `/api/sales/${saleId}/card`);
assert.equal(hv('מאור'), ag(400)); assert.equal(hv('אושר'), ag(300)); assert.equal(hv('רובי'), ag(1200));
assert.equal(card.deliveries[0].history.filter(x => x.kind === 'move').length, 2, 'לחיצה כפולה נרשמה פעם אחת');
await B.page.waitForSelector('[data-rt]');
await shot(B.page, 'sale-card-after-transfers');
ok('אושר → רובי 1,200 (לחיצה כפולה = העברה אחת): 400 אצל מאור, 300 אצל אושר, 1,200 אצל רובי');

// ---------- 4. אושר מציע: 1,200 להחזר מימון המלאי → ממתין לרובי ----------
await B.page.click('[data-rt]');
await B.page.waitForSelector('#pu');
assert.equal(await B.page.inputValue('#am'), '1200');
await shot(B.page, 'route-proposal', false);
await B.page.click('#sv');
await B.page.waitForSelector('text=נשלח לאישור המנהל הראשי');
assert.equal(await owedRubi(), owed0, 'לפני האישור החוב לרובי לא השתנה');
ok('אושר הציע 1,200 כהחזר מימון — ממתין לאישור רובי, החוב לא השתנה');

// ---------- 5. רובי מאשר מהבית ----------
await R.go('#/home');
await R.page.waitForSelector('#rtc-card [data-rt]');
assert.ok((await R.page.innerText('#rtc-card')).includes('לקוח המשלוח'));
await shot(R.page, 'owner-home-approval', false);
await R.page.click('#rtc-card [data-rt]');
await R.page.waitForSelector('[data-ok]');
await shot(R.page, 'owner-routing-request');
await R.page.click('[data-ok]');
await R.page.waitForTimeout(900);
assert.equal(owed0 - await owedRubi(), ag(1200), 'חוב העסק לרובי קטן ב־1,200');
await R.go(`#/sale/${saleId}`);
sumTxt = await R.page.innerText('#holders');
assert.ok(/התקבלו\D*1,200/.test(sumTxt) && /אושרו כהחזר מימון\D*1,200/.test(sumTxt), sumTxt);
await shot(R.page, 'sale-card-approved');
ok('רובי אישר: החוב לרובי קטן ב־1,200; בכרטיס: התקבלו 1,200, מתוכם אושרו כהחזר מימון 1,200');

// ---------- 6. יתרות לפי שליח ושותף ----------
await R.go('#/more');
await R.page.click('[data-go="#/couriers"]');
await R.page.waitForSelector('details');
const bt = await R.page.innerText('main');
assert.ok(/מאור[\s\S]*400/.test(bt) && /אושר[\s\S]*300/.test(bt), bt);
await R.page.click('details summary');
await R.page.waitForSelector('[data-go^="#/sale/"]');
await shot(R.page, 'balances');
await R.page.click('[data-go^="#/sale/"]');
await R.page.waitForSelector('#sum');
ok('מסך היתרות: מאור 400, אושר 300; לחיצה פותחת את המכירה');

// ---------- 7. אחרי רענון: הכול נשמר פעם אחת ----------
await R.page.reload(); await R.page.waitForSelector('#sum');
const cu2 = await R.api('GET', `/api/customers/${cust}`);
assert.equal(cu2.receipts.length, 1, 'עדיין קבלה אחת');
assert.equal((await R.api('GET', '/api/products'))[0].qty, 190, 'המלאי ירד ב־10 בלבד');
await R.go(`#/customer/${cust}`);
await R.page.waitForSelector('a[href^="#/sale/"]');
ok('אחרי רענון: קבלה אחת, המלאי ירד פעם אחת, קישור לכרטיס המכירה מכרטיס הלקוח');

await browser.close(); server.close();
if (errors.length) { console.error('שגיאות דפדפן:', errors); process.exit(1); }
console.log('הכול עבר. תצלומים ב־' + shots);
process.exit(0);

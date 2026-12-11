// בדיקת קבלה (אייפון) לבחירת ספק במסך ״רכישת מלאי״:
// נאור · בלוגה · 200 יח׳ × 97 ₪ = 19,400 ₪, ראובן שילם מכיסו.
// א. הקלדה (עם רווחים) ולחיצה ישירה על שמירה  ב. בחירה בהצעה בנגיעה  ג. ספק חדש: שגיאה ליד השדה, ״הוסף ספק בשם…״
// ד. שני ספקים באותו שם: בקשה לבחור מהרשימה  ה. שדה ריק.
// בכל שמירה: אחרי רענון הרכישה משויכת לספק, המלאי גדל ב־200 פעם אחת, ולזכות ראובן נרשם חוב אחד של 19,400 ₪.
// הרצה: node --no-warnings test/ui-supplier.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'חשבון שותפים <invites@test.local>';
process.env.SETUP_CODE = 'ui-setup-code';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-supplier-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uisup-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;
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
const shot = async (name, full = false) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: full }); };
const ok = (m) => console.log('✓ ' + m);

await api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'ראובן', email: 'r@example.com', password: 'StrongPass123', partnerName: 'אושר', productName: 'בלוגה', plannedPrice: 350 });
{ const k = mail.inbox.length; const r = await api('POST', '/api/auth/login', { login: 'r@example.com', password: 'StrongPass123' });
  const m = mail.inbox.slice(k).reverse().find(x => /קוד/.test(x.subject)); await api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) }); }
const P = Object.fromEntries((await api('GET', '/api/me')).partners.map(p => [p.name, p.id]));
const R = P['ראובן'];
const naor = await api('POST', '/api/suppliers', { name: 'נאור' });
await api('POST', '/api/suppliers', { name: 'נאורי יבוא' }); // שם דומה: ההצעות מציגות שני ספקים
const d1 = await api('POST', '/api/suppliers', { name: 'כפול' }), d2 = await api('POST', '/api/suppliers', { name: 'כפול זמני' });
await api('POST', `/api/suppliers/${d2.id}`, { name: 'כפול' }); // שני ספקים בשם זהה

const snap = async () => {
  const prod = (await api('GET', '/api/products')).find(p => p.name === 'בלוגה');
  const acc = await api('GET', `/api/partners/${R}/account`);
  const purchases = await api('GET', '/api/purchases');
  return { qty: prod.qty, paid: acc.paid.total, items: acc.paid.cats.reduce((a, c) => a + c.items.length, 0), owed: acc.remaining.total, purchases: purchases.length };
};
const openForm = async () => {
  await page.goto(base + '/#/stock'); await page.waitForSelector('#np'); await page.click('#np');
  await page.waitForSelector('#sup [data-q]');
};
const fillRest = async () => {
  await page.selectOption('#fund [data-k="source"]', 'pocket');
  await page.selectOption('#fund [data-k="partnerId"]', String(R));
  await page.fill('#qt', '200'); await page.fill('#uc', '97'); await page.fill('#pp', '350');
  await page.waitForTimeout(200);
  assert.equal(await page.inputValue('#fund [data-k="amount"]'), '19400');
};
// אחרי שמירה: רענון מלא ובדיקה מול השרת
const verify = async (before, supplierId, label) => {
  await page.waitForFunction(() => /^#\/purchase\/\d+/.test(location.hash), null, { timeout: 10000 });
  const id = Number((await page.evaluate(() => location.hash)).split('/')[2]);
  await page.reload(); await page.waitForSelector('#main > *'); await page.waitForTimeout(400);
  const pu = await api('GET', `/api/purchases/${id}`);
  const p = pu.purchase || pu;
  assert.equal(Number(p.supplier_id ?? p.supplierId), supplierId, label + ': הרכישה משויכת לספק');
  assert.ok((await page.textContent('main')).includes(p.supplier || p.supplierName || ''), label + ': שם הספק מוצג במסך הרכישה');
  const after = await snap();
  assert.equal(after.purchases - before.purchases, 1, label + ': נוספה רכישה אחת');
  assert.equal(after.qty - before.qty, 200, label + ': המלאי גדל ב־200 בדיוק');
  assert.equal(after.items - before.items, 1, label + ': נרשמה שורה אחת לזכות ראובן');
  const delta = after.paid - before.paid;
  assert.ok(delta === 19400 || delta === 1940000, label + ': 19,400 ₪ לזכות ראובן (' + delta + ')');
  assert.equal(after.owed - before.owed, delta, label + ': העסק חייב לראובן 19,400 ₪ נוספים');
  return { id, after };
};

// ---------- א. הקלדה עם רווחים ושמירה ישירה ----------
let before = await snap();
await openForm();
await page.fill('#sup [data-q]', '  נאור  ');
await page.waitForSelector('#sup [data-id]');
await fillRest();
await shot('a-typed-not-picked');
await page.click('#sv');
await verify(before, naor.id, 'א');
await shot('a-saved-purchase', true);
ok('א. ״ נאור ״ הוקלד ונשמר בלי לבחור בהצעה: הרכישה שויכה לנאור, +200 יח׳, 19,400 ₪ לזכות ראובן');

// ---------- ב. נגיעה בהצעה (אייפון), כולל אירוע הקלדה שהמקלדת שולחת ברגע הנגיעה ----------
before = await snap();
await openForm();
await page.fill('#sup [data-q]', 'נאור');
const sug = page.locator('#sup [data-id]', { hasText: /^נאור$/ });
await sug.waitFor(); await page.waitForTimeout(600);
await page.evaluate(() => { document.querySelector('#sup [data-id]').__mark = 1; document.querySelector('#sup [data-q]').dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForTimeout(600);
assert.equal(await page.evaluate(() => document.querySelector('#sup [data-id]').__mark), 1, 'הרשימה לא נבנית מחדש כשהתוצאות זהות');
ok('ב. אירוע הקלדה נוסף לא בונה מחדש את רשימת ההצעות (הלחיצה לא הולכת לאיבוד)');
await sug.tap();
await page.waitForSelector('#sup .picked');
assert.ok((await page.textContent('#sup .picked')).includes('נאור'));
await fillRest();
await shot('b-picked-by-tap');
await page.click('#sv');
await verify(before, naor.id, 'ב');
ok('ב. נגיעה בהצעה ״נאור״ בחרה את הספק; נשמר: +200 יח׳, 19,400 ₪ לזכות ראובן');

// ---------- ג. ספק חדש ----------
before = await snap();
await openForm();
await fillRest();
await page.fill('#nt', 'הערה שנשמרת'); await page.fill('#dn', 'INV-77');
await page.fill('#sup [data-q]', 'אבי סחר');
await page.waitForSelector('#sup [data-add]');
assert.ok((await page.textContent('#sup [data-add]')).includes('הוסף ספק בשם „אבי סחר”'));
await page.click('#sv');
await page.waitForSelector('#sup .sup-err');
const errTxt = await page.textContent('#sup .sup-err');
assert.ok(errTxt.includes('אין עדיין ספק בשם „אבי סחר”'), errTxt);
assert.equal(await page.locator('#sv').evaluate(b => b.previousElementSibling.textContent.trim()), '', 'אין הודעת שגיאה כפולה ליד כפתור השמירה');
await page.waitForFunction(() => { const r = document.querySelector('#sup .sup-err').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }, null, { timeout: 3000 }).catch(() => { throw new Error('המסך לא נגלל אל ההסבר ליד שדה הספק'); });
assert.equal((await snap()).purchases, before.purchases, 'לא נשמרה רכישה');
await shot('c-new-supplier-error');
ok('ג. שם חדש: הסבר ליד השדה, גלילה אליו, כפתור ״הוסף ספק בשם…״, לא נשמר כלום');
await page.locator('#sup [data-add]').tap();
await page.waitForSelector('#sup .picked');
assert.equal(await page.locator('#sup .sup-err').count(), 0, 'השגיאה הוסרה מיד אחרי הבחירה');
assert.equal(await page.inputValue('#qt'), '200'); assert.equal(await page.inputValue('#nt'), 'הערה שנשמרת'); assert.equal(await page.inputValue('#dn'), 'INV-77');
await shot('c-new-supplier-added');
const avi = (await api('GET', '/api/suppliers?q=' + encodeURIComponent('אבי סחר'))).find(x => x.name === 'אבי סחר');
await page.click('#sv');
await verify(before, avi.id, 'ג');
ok('ג. הספק נוסף ונבחר מיד, כל הפרטים נשמרו; הרכישה משויכת אליו');

// ---------- ד. שני ספקים באותו שם ----------
before = await snap();
await openForm();
await fillRest();
await page.fill('#sup [data-q]', 'כפול');
await page.waitForSelector('#sup [data-id]');
await page.click('#sv');
await page.waitForSelector('#sup .sup-err');
assert.ok((await page.textContent('#sup .sup-err')).includes('יש 2 ספקים בשם „כפול”'));
assert.equal(await page.locator('#sup [data-id]', { hasText: /^כפול$/ }).count(), 2);
await shot('d-two-matches');
await page.locator(`#sup [data-id="${d2.id}"]`).tap();
await page.waitForSelector('#sup .picked');
assert.equal(await page.locator('#sup .sup-err').count(), 0);
await page.click('#sv');
await verify(before, d2.id, 'ד');
ok('ד. שתי התאמות: התבקשה בחירה מהרשימה, והרכישה נשמרה לספק שנבחר');

// ---------- ה. שדה ריק ----------
await openForm();
await fillRest();
await page.click('#sv');
await page.waitForSelector('#sup .sup-err');
assert.ok((await page.textContent('#sup .sup-err')).includes('יש לבחור ממי נרכש המלאי'));
await page.fill('#sup [data-q]', 'נאור'); await page.waitForSelector('#sup [data-id]');
await page.locator('#sup [data-id]', { hasText: /^נאור$/ }).tap();
await page.waitForSelector('#sup .picked');
assert.equal(await page.locator('#sup .sup-err').count(), 0);
ok('ה. שדה ריק: הסבר ליד השדה, ונעלם מיד אחרי בחירה');

// לחיצה כפולה על שמירה: נרשמת רכישה אחת בלבד
before = await snap();
await page.locator('#sv').dblclick();
await verify(before, naor.id, 'לחיצה כפולה');
ok('לחיצה כפולה על ״שמירת הרכישה״: רכישה אחת בלבד');

await browser.close(); server.close();
if (errors.length) { console.error('שגיאות דפדפן:', errors); process.exit(1); }
console.log('הכול עבר. תצלומים ב־' + shots);
process.exit(0);

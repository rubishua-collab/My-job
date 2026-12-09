// בדיקת דפדפן מקצה לקצה לתיקון ההזמנות: מייל ההזמנה (אייפון ומחשב), פתיחת הקישור מהמייל, הדבקת קוד עם תווים נסתרים,
// הפעלה בלי קישור (״קיבלתי הזמנה – הפעלת חשבון״), קוד שגוי / ישן / חדש, קישור שנוצל או לא מזוהה, ומסך ההזמנות של המנהל.
// הרצה: node --no-warnings test/ui-activation.mjs <תיקיית-תצלומים>
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fakeMailbox } from './helpers.js';
const mail = await fakeMailbox();
process.env.RESEND_API_URL = mail.url; process.env.RESEND_API_KEY = 're_test_dummy'; process.env.MAIL_FROM = 'invites@test.local'; // כתובת בלבד — כמו בייצור
process.env.SETUP_CODE = 'ui-setup-code'; process.env.PUSH_ALLOW_ANY = '1';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const shots = process.argv[2] || path.join(os.tmpdir(), 'shutafim-act-shots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(process.env.TEST_TMP || os.tmpdir(), 'shutafim-uia-'));
const { createApp } = await import('../server/index.js');
const app = createApp({ dataDir });
const server = http.createServer((q, s) => app.handle(q, s));
await new Promise(f => server.listen(0, f));
const base = `http://localhost:${server.address().port}`;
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
  const shot = async (name, p = page) => { await p.waitForTimeout(250); await p.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-${name}.png`), fullPage: true }); };
  // הדבקה אמיתית מהלוח (אירוע paste עם הטקסט שהועתק מהמייל)
  const paste = (sel, text) => page.evaluate(([sel, text]) => {
    const el = document.querySelector(sel); el.focus();
    const dt = new DataTransfer(); dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, [sel, text]);
  return { ctx, page, api, shot, paste };
}
const codeLogin = async (U, login, password) => {
  const k = mail.inbox.length;
  const r = await U.api('POST', '/api/auth/login', { login, password });
  const m = mail.inbox.slice(k).reverse().find(x => x.subject === 'קוד האימות שלך – חשבון שותפים');
  await U.api('POST', '/api/auth/login/verify', { challenge: r.challenge, code: mail.codeOf(m) });
};

// ---------- מנהל: הקמה והזמנה ----------
const O = await newUser(devices['iPhone 13']);
await O.api('POST', '/api/setup', { setupCode: 'ui-setup-code', name: 'רובי', email: 'rubi@example.com', password: 'StrongPass123', partnerName: 'אושר', productName: 'מארז', plannedPrice: 90 });
await codeLogin(O, 'rubi@example.com', 'StrongPass123');
const P = Object.fromEntries((await O.api('GET', '/api/me')).partners.map(p => [p.name, p.id]));
const k0 = mail.inbox.length; const rr = await O.api('POST', '/api/auth/reauth/send', {});
await O.api('POST', '/api/auth/reauth', { challenge: rr.challenge, code: mail.codeOf(mail.inbox.slice(k0).reverse()[0]) });
const inv1 = await O.api('POST', '/api/invites', { email: 'osher@gmail.test', name: 'אושר', role: 'secondary', partnerId: P['אושר'] });
const m1 = mail.last('osher@gmail.test');

// ---------- 1. המייל עצמו: שם שולח, עברית מימין לשמאל, קוד משמאל לימין, כפתור וכתובת להעתקה ----------
assert.equal(m1.from, 'חשבון שותפים <invites@test.local>', 'שם השולח ״חשבון שותפים״ גם כש-MAIL_FROM הוא כתובת בלבד');
assert.equal(m1.subject, 'הזמנה אישית להצטרפות לחשבון שותפים');
const code1 = mail.codeOf(m1), token1 = mail.tokenOf(m1);
for (const [dev, name] of [[devices['iPhone 13'], 'iphone'], [{ viewport: { width: 1100, height: 900 } }, 'desktop']]) {
  const c = await browser.newContext({ ...dev, javaScriptEnabled: false }); const p = await c.newPage();
  await p.setContent(m1.html);
  const codeTxt = await p.locator('td[dir="ltr"]').first().innerText();
  assert.equal(codeTxt.replace(/\s/g, ''), code1, 'הספרות בסדר הנכון');
  const btn = p.locator('a:has-text("הפעלת החשבון")');
  assert.equal(await btn.getAttribute('href'), `${base}/join/${token1}`);
  const box = await btn.boundingBox(); assert.ok(box.height >= 40 && box.width >= 150, 'כפתור גדול ללחיצה');
  assert.ok((await p.content()).includes(`${base}/join/${token1}</td>`), 'הקישור המלא מוצג להעתקה');
  // העתקת הקוד מתוך המייל (בחירה של התא) — 6 ספרות בלבד
  const sel = await p.evaluate(() => { const td = document.querySelector('td[dir="ltr"]'); const r = document.createRange(); r.selectNodeContents(td); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); });
  assert.equal(sel.trim(), code1);
  await p.screenshot({ path: path.join(shots, `${String(++n).padStart(2, '0')}-mail-${name}.png`), fullPage: true });
  await c.close();
}

// ---------- 2. מסך הכניסה: כפתור ״קיבלתי הזמנה״ ----------
const U = await newUser(devices['iPhone 13']);
await U.page.goto(base + '/');
await U.page.waitForSelector('#act');
assert.equal(await U.page.locator('#act').innerText(), 'קיבלתי הזמנה – הפעלת חשבון');
await U.shot('login-with-activate-button');

// ---------- 3. פתיחת הקישור מהמייל באייפון (כמה פעמים), הדבקת קוד עם תווים נסתרים, הפעלה ----------
for (let k = 0; k < 2; k++) { await U.page.goto(`${base}/join/${token1}`); await U.page.waitForSelector('#vc'); }
assert.match(U.page.url(), new RegExp(`/#/join/${token1}$`), 'הכתובת הומרה לניתוב הפנימי');
await U.shot('join-step1-iphone');
// קוד שגוי (הקלדה ידנית) → הודעה מדויקת, אפשר לנסות שוב
const wrong = code1 === '000000' ? '111111' : '000000';
await U.page.fill('#vc', wrong);
await U.page.waitForSelector('#ae .err-box');
assert.match(await U.page.locator('#ae .err-box').innerText(), /קוד האימות שגוי, נסה שוב\. נותרו 4 ניסיונות/);
await U.shot('join-wrong-code');
// הדבקה של הקוד כפי שמועתק מאפליקציית דוא״ל בעברית: סימני כיוון, רווחים
await U.page.fill('#vc', '');
await U.paste('#vc', `‏ ${code1.slice(0, 3)} ${code1.slice(3)}‎\n`);
await U.page.waitForSelector('#un');
await U.shot('join-step2');
await U.page.fill('#un', 'osher');
await U.page.fill('#pw', 'OsherPass2026'); await U.page.fill('#pw2', 'OsherPass2026');
await U.page.click('#go');
await U.page.waitForSelector('nav.tabs');
const me = await U.api('GET', '/api/me');
assert.equal(me.me.username, 'osher'); assert.equal(me.me.supervised, true, 'אדמין משני בפיקוח — כפי שהוגדר בהזמנה');
await U.shot('activated-home');

// ---------- 4. אותו קישור אחרי ההפעלה → ״החשבון כבר הופעל״ + כפתור להתחברות; קישור לא מזוהה → ״קיבלתי הזמנה״ ----------
const V = await newUser(devices['iPhone 13']);
await V.page.goto(`${base}/join/${token1}`);
await V.page.waitForSelector('.err-box');
assert.match(await V.page.locator('h2').innerText(), /החשבון כבר הופעל/);
assert.ok(await V.page.locator('a:has-text("למסך ההתחברות")').count());
await V.shot('link-used');
await V.page.goto(`${base}/join/${'Z'.repeat(32)}`);
await V.page.waitForSelector('a:has-text("קיבלתי הזמנה – הפעלת חשבון")');
await V.shot('link-unknown');

// ---------- 5. במחשב: הפעלה בלי קישור — דוא״ל + קוד; קוד ישן אחרי קוד חדש; הודעות וכפתורי פעולה ----------
const inv2 = await O.api('POST', '/api/invites', { email: 'accountant@test.local', name: 'רואת חשבון', role: 'viewer', partnerId: 'none' });
const oldCode = mail.codeOf(mail.last('accountant@test.local'));
const D = await newUser({ viewport: { width: 1200, height: 900 } });
await D.page.goto(base + '/');
await D.page.click('#act');
await D.page.waitForSelector('#em');
await D.shot('activate-desktop');
await D.page.fill('#em', 'Accountant@Test.local');
app.db.prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 61e3, inv2.id); // עברה דקה מאז ההזמנה
await D.page.click('#rc');
await D.page.waitForSelector('#ae .ok-box');
assert.match(await D.page.locator('#ae .ok-box').innerText(), /אם קיימת הזמנה פעילה לכתובת הזו/);
assert.ok(await D.page.locator('#rc').isDisabled(), 'כפתור ״קוד חדש״ נעול 60 שניות');
assert.match(await D.page.locator('#rct').innerText(), /בעוד (59|60) שניות/);
await D.page.waitForTimeout(300);
const newCode = mail.codeOf(mail.last('accountant@test.local'));
assert.notEqual(newCode, oldCode);
await D.page.fill('#vc', oldCode);
await D.page.waitForSelector('#ae .err-box');
assert.match(await D.page.locator('#ae .err-box').innerText(), /נשלח קוד חדש יותר\. השתמש בקוד האחרון/);
await D.shot('activate-old-code');
await D.page.fill('#vc', '');
await D.page.type('#vc', newCode); // הקלדה ידנית
await D.page.waitForSelector('#un');
await D.page.fill('#un', 'accountant'); await D.page.fill('#pw', 'Account2026pass'); await D.page.fill('#pw2', 'Account2026pass');
await D.page.click('#go');
await D.page.waitForSelector('nav.tabs');
assert.equal((await D.api('GET', '/api/me')).me.canWrite, false, 'צפייה בלבד');

// ---------- 6. הזמנה שפגה: הודעה + אין כפתור הפעלה; המנהל מאריך ← עובד ----------
const inv3 = await O.api('POST', '/api/invites', { email: 'late@test.local', role: 'viewer', partnerId: 'none' });
const t3 = mail.tokenOf(mail.last('late@test.local'));
app.db.prepare('UPDATE invites SET expires_at=? WHERE id=?').run(Date.now() - 1, inv3.id);
const E = await newUser(devices['iPhone 13']);
await E.page.goto(`${base}/join/${t3}`);
await E.page.waitForSelector('.err-box');
assert.match(await E.page.locator('.err-box').innerText(), /תוקף ההזמנה פג\. פנה למנהל המערכת/);
await E.shot('invite-expired');

// ---------- 7. מסך ההזמנות של המנהל ----------
await O.page.goto(base + '/#/users');
await O.page.waitForSelector('.inv-stage');
const stages = await O.page.locator('.inv-stage').allInnerTexts();
assert.ok(stages.some(s => /🟢 החשבון הופעל/.test(s)) && stages.some(s => /🔴 ההזמנה פגה/.test(s)));
const html = await O.page.content();
assert.ok(!html.includes(newCode) && !html.includes(code1), 'קוד האימות לא מוצג למנהל');
await O.shot('owner-invites');
// הארכת תוקף מהתפריט
const row = O.page.locator('li', { has: O.page.locator('text=late@test.local') }).first();
await row.locator('.kebab').click();
await O.page.click('.kmenu button:has-text("הארכת תוקף")');
await O.page.waitForTimeout(600);
assert.equal((await O.api('GET', '/api/invites')).find(x => x.id === inv3.id).status, 'pending');
// היסטוריית ניסיונות
const row1 = O.page.locator('li', { has: O.page.locator('text=osher@gmail.test') }).first();
await row1.locator('.kebab').click();
await O.page.click('.kmenu button:has-text("היסטוריית ניסיונות")');
await O.page.waitForSelector('.sheet');
assert.match(await O.page.locator('.sheet').innerText(), /הזנת קוד אימות/);
await O.shot('owner-attempts');
await E.page.goto(`${base}/join/${t3}`); await E.page.reload();
await E.page.waitForSelector('#vc');

await browser.close(); server.close(); mail.close();
if (errors.length) { console.error('שגיאות בדפדפן:\n' + errors.join('\n')); process.exit(1); }
console.log('כל בדיקות הדפדפן של ההפעלה עברו. תצלומים:', shots);

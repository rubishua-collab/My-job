// בדיקות קבלה למנגנון ההזמנות והכניסה: הזמנה בדוא״ל עם קוד, הפעלה אטומית, סגירת נתיבים ציבוריים, הרשאות וחסימה.
// הדוא״ל נשלח לספק מדומה בממשק של Resend (תיבת בדיקה ייעודית) — לא נשלחות הזמנות לכתובות אמיתיות.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, client, codeLogin, reauthBy } from './helpers.js';
import { todayIL } from '../server/util.js';

const today = todayIL();
const TEST_BOX = 'qa-inbox@test.local';
let S, owner, anon, P = {}, L = {}, prodId, customerId, receiptId, fileId;
let tester, testerId;

const GENERIC = /הקישור אינו בתוקף/;
const join = (who, token, sub = '', body) => body === undefined ? who.get(`/api/join/${token}${sub}`) : who.post(`/api/join/${token}${sub}`, body);
const db = () => S.app.db;
const inviteRow = (id) => db().prepare('SELECT * FROM invites WHERE id=?').get(id);

before(async () => {
  S = await startServer();
  owner = client(S.base, { ip: '10.0.0.1' }); anon = client(S.base, { ip: '10.9.9.9' });
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 160 });
  await codeLogin(S, owner, 'rubi@example.com', 'StrongPass123');
  await reauthBy(S, owner);
  await owner.ok('POST', '/api/auth/username', { username: 'rubi' });
  for (const p of (await owner.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  for (const l of await owner.ok('GET', '/api/locations')) L[l.partnerId] = l.id;
  prodId = (await owner.ok('GET', '/api/products'))[0].id;
  // נתונים עסקיים אמיתיים במסד: לקוח, מכירה, קבלה ומסמך מצורף — כדי לוודא שגישה ישירה חסומה לפני החזרת נתונים
  await owner.ok('POST', '/api/purchases', { newSupplier: { name: 'ספק' }, productId: prodId, date: today, qty: 50, unitCost: 100, buyerId: P['רובי'], locationId: L[P['רובי']], funding: [{ source: 'partner', partnerId: P['רובי'], amount: 5000 }] });
  const s = await owner.ok('POST', '/api/sales', { newCustomer: { name: 'לקוחה סודית', phone: '052-7654321' }, productId: prodId, date: today, qty: 10, unitPrice: 160, sellerId: P['רובי'], payMode: 'installments', down: { amount: 0 }, count: 2, firstDue: today, freq: 'month' });
  customerId = s.customerId;
  receiptId = (await owner.ok('POST', '/api/receipts', { customerId, date: today, time: '09:00', amount: 400, method: 'מזומן', receivedBy: P['רובי'], dest: 'cash' })).receiptId;
  fileId = (await owner.ok('POST', '/api/files', { mime: 'application/pdf', name: 'חשבונית.pdf', data: Buffer.from('%PDF-1.4 secret-invoice').toString('base64') })).id;
});
after(() => { S.server.close(); S.mail.close(); });

test('1. מקצה לקצה: המנהל שולח הזמנה → הדוא״ל מגיע לתיבת הבדיקה → קוד → שם משתמש וסיסמה → כניסה חוזרת', async () => {
  const sentAt = Date.now();
  const inv = await owner.ok('POST', '/api/invites', { email: 'QA-Inbox@Test.local', role: 'viewer', name: 'בודק', partnerId: P['שותף ב׳'] });
  assert.equal(inv.email, TEST_BOX);
  assert.equal(inv.status, 'pending'); assert.equal(inv.statusLabel, 'ממתינה');
  assert.equal(inv.roleLabel, 'צפייה בלבד');
  assert.ok(Math.abs(inv.expiresAt - sentAt - 48 * 3600e3) < 5000, 'תוקף 48 שעות');
  assert.equal(inv.mail, 'sent'); assert.match(inv.mailLabel, /ממתין לאישור מסירה/, 'בלי אישור מסירה לא מוצג ״נמסר״');

  // ההודעה בתיבת הבדיקה: קישור + קוד בלבד, בלי נתונים עסקיים
  const m = S.mail.last(TEST_BOX);
  assert.ok(m, 'הדוא״ל הגיע לתיבת הבדיקה');
  assert.equal(m.subject, 'הזמנה אישית להצטרפות לחשבון שותפים');
  assert.equal(m.from, 'חשבון שותפים <invites@test.local>', 'שם שולח ברור');
  const c1 = S.mail.codeOf(m), token = S.mail.tokenOf(m);
  assert.match(c1, /^\d{6}$/);
  assert.match(m.text, /בתוקף למשך 10 דקות/); assert.match(m.text, /בתוקף למשך 48 שעות/);
  // הקישור בלי # (לא נחתך באפליקציות דוא״ל), כתובת מלאה להעתקה, הקוד בשורה משלו, והסבר על ״קיבלתי הזמנה״
  assert.match(m.text, new RegExp(`^${S.base}/join/${token}$`, 'm'));
  assert.match(m.text, new RegExp(`^${c1}$`, 'm'));
  assert.match(m.text, /קיבלתי הזמנה – הפעלת חשבון/);
  assert.match(m.html, /dir="rtl"/); assert.match(m.html, /הפעלת החשבון<\/a>/);
  assert.ok(m.html.includes(`>${S.base}/join/${token}<`), 'הקישור המלא מופיע גם כטקסט להעתקה');
  assert.doesNotMatch(m.html, /<script|<img|bit\.ly|tinyurl/i);
  // הקישור נפתח כדף האפליקציה (גם בלי JavaScript מוחזרת מעטפת בלבד)
  const page = await fetch(`${S.base}/join/${token}`);
  assert.equal(page.status, 200); assert.match(await page.text(), /<div id="app">/);
  // התשובה למנהל לא כוללת את הקוד או את הקישור
  assert.ok(!JSON.stringify(inv).includes(c1) && !JSON.stringify(inv).includes(token) && !/\/join\//.test(JSON.stringify(inv)));
  assert.doesNotMatch(m.text + m.html, /לקוחה סודית|מארז|יתרה|₪|רובי/, 'אין בדוא״ל שמות לקוחות, סכומים או שם העסק');

  // פתיחת הקישור בלבד לא מפעילה, גם כשהוא נפתח כמה פעמים (סורק אבטחה של שירות הדוא״ל + המשתמש): אין משתמש חדש ואין קוד חדש
  const B = client(S.base, { ip: '10.0.0.2' });
  const codeBefore = inviteRow(inv.id).code_hash;
  for (let k = 0; k < 4; k++) { await fetch(`${S.base}/join/${token}`, { headers: { 'User-Agent': 'Google-Safety; scanner' } }); await client(S.base, { ip: '66.249.0.' + k }).ok('GET', `/api/join/${token}`); }
  assert.equal(inviteRow(inv.id).code_hash, codeBefore, 'פתיחה או רענון לא יוצרים קוד חדש');
  const info = await B.ok('GET', `/api/join/${token}`);
  assert.equal(info.codeActive, true); assert.ok(info.codeLeftMs > 9 * 60e3 && info.codeLeftMs <= 10 * 60e3, 'זמן שנותר יחסי (לא תלוי בשעון המכשיר)');
  assert.equal(info.emailMasked, 'q••••••@t•••.local');
  assert.doesNotMatch(JSON.stringify(info), /qa-inbox|test\.local@/);
  assert.equal(db().prepare('SELECT COUNT(*) n FROM users').get().n, 1);
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id).status, 'pending');

  // הפעלה עם הקוד מתוך הדוא״ל
  const done = await B.ok('POST', `/api/join/${token}/complete`, { code: c1, username: 'qa.tester', password: 'TesterPass2026', name: 'בודק' });
  assert.equal(done.me.stage, 'full', 'הדוא״ל אומת בקוד ההזמנה — אין שלב הגדרה נוסף');
  const u = db().prepare('SELECT * FROM users WHERE username=?').get('qa.tester');
  assert.equal(u.email, TEST_BOX); assert.equal(u.role, 'partner'); assert.equal(u.secondary_admin, 0);
  testerId = u.id;
  const after = (await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id);
  assert.equal(after.status, 'used'); assert.equal(after.statusLabel, 'נוצלה');

  // כניסה חוזרת בחיבור חדש עם שם המשתמש והסיסמה שנבחרו
  tester = client(S.base, { ip: '10.0.0.3' });
  await codeLogin(S, tester, 'qa.tester', 'TesterPass2026');
  const me = await tester.ok('GET', '/api/me');
  assert.equal(me.me.username, 'qa.tester'); assert.equal(me.me.canWrite, false);

  // מצב מסירה: רק כשהספק מחזיר delivered מוצג ״נמסר״
  S.mail.events[m.id] = 'delivered';
  db().prepare('UPDATE invites SET mail_checked=0 WHERE id=?').run(inv.id);
  const del = (await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id);
  assert.equal(del.mail, 'delivered'); assert.equal(del.mailLabel, 'נמסר');

  // יומן: מי שלח, מי הפעיל, מתי
  const audit = await owner.ok('GET', '/api/audit');
  assert.ok(audit.some(a => a.action === 'שליחת הזמנה' && a.user_name === 'רובי'));
  assert.ok(audit.some(a => /הפעלת חשבון מהזמנה/.test(a.action) && a.user_name === 'בודק'));
  assert.ok(audit.some(a => a.action === 'מצב דוא״ל הזמנה: נמסר'));
  // המנהל הראשי ממשיך להיכנס עם שם המשתמש והסיסמה הקיימים
  const o2 = client(S.base, { ip: '10.0.0.4' });
  await codeLogin(S, o2, 'rubi', 'StrongPass123');
  assert.equal((await o2.ok('GET', '/api/me')).me.isOwner, true);
});

test('2. גלישה פרטית בלי הזמנה: אין הרשמה, ואין גישה ישירה לדפים פנימיים, ללקוחות, לקבלות, ל-PDF ולייצוא', async () => {
  const X = client(S.base, { ip: '10.6.6.6' });
  for (const [m, u] of [['POST', '/api/register'], ['POST', '/api/signup'], ['POST', '/api/auth/register'], ['POST', '/api/users'], ['POST', '/api/auth/oauth'], ['GET', '/api/auth/google']]) {
    const r = m === 'GET' ? await X.get(u) : await X.post(u, { email: 'x@y.co', password: 'Passw0rd123', username: 'hacker' });
    assert.ok([401, 403, 404].includes(r.status), `${u} → ${r.status}`);
  }
  assert.equal((await X.post('/api/setup', { setupCode: 'test-setup-1234', name: 'x', email: 'x@x.co', password: 'Passw0rd123' })).status, 403);
  assert.equal((await X.post('/api/join/abcdefghijklmnopqrstuvwxyz/complete', { code: '123456', username: 'hacker', password: 'Passw0rd12345' })).status, 404);
  // הנתיבים של המנגנון הקודם סגורים
  assert.equal((await X.post('/api/join/abcdefghijklmnopqrstuvwxyz/send', { contact: 'x@y.co' })).status, 404);
  assert.equal(db().prepare("SELECT COUNT(*) n FROM users WHERE username='hacker' OR email='x@y.co'").get().n, 0);

  // גישה ישירה: השרת עוצר ב-401 לפני שמוחזר מידע
  const secret = /לקוחה סודית|052-7654321|secret-invoice|1600|400/;
  for (const u of ['/api/customers', `/api/customers/${customerId}`, `/api/receipts/${receiptId}/doc`, `/api/receipts/${receiptId}/doc?download=1`, `/api/files/${fileId}`, '/api/journal.csv', '/api/dashboard', '/api/audit', '/api/users', '/api/invites', '/api/backups']) {
    const res = await fetch(S.base + u, { headers: { 'X-Forwarded-For': '10.6.6.6' } });
    const body = await res.text();
    assert.equal(res.status, 401, u);
    assert.doesNotMatch(body, secret, u);
  }
  // דף פנימי (#/customers) מחזיר רק את מעטפת האפליקציה — בלי נתונים
  const shell = await (await fetch(S.base + '/')).text();
  assert.doesNotMatch(shell, secret);
  // מסך הכניסה לא מציג שמות לקוחות, יתרות או פעילות
  const loginJs = await (await fetch(S.base + '/js/auth.js')).text();
  assert.doesNotMatch(loginJs, /לקוחה סודית|רובי/);
  // אין בקוד הדפדפן מפתחות דוא״ל או קודים
  for (const f of ['app.js', 'core.js', 'auth.js', 'requests.js', 'admin.js']) {
    const js = await (await fetch(S.base + '/js/' + f)).text();
    assert.doesNotMatch(js, /re_test_dummy|re_[A-Za-z0-9]{20,}/, f);
  }
});

test('3. קוד שגוי, קוד שפג, קוד ישן אחרי בקשת קוד חדש, הזמנה שבוטלה, הזמנה שנוצלה, לחיצה כפולה', async () => {
  // שותפים נוספים לבדיקה (כל משתמש משויך לשותף אחד)
  for (let k = 1; k <= 4; k++) db().prepare('INSERT INTO partners(name,profit_bp,sort,created_at) VALUES(?,0,?,?)').run('בדיקה ' + k, 10 + k, Date.now());
  const email = 'qa-2@test.local';
  const inv = await owner.ok('POST', '/api/invites', { email, role: 'secondary', name: 'בודק שני' });
  let m = S.mail.last(email); const token = S.mail.tokenOf(m), oldCode = S.mail.codeOf(m);
  const C = client(S.base, { ip: '10.0.0.20' });
  const body = (c) => ({ code: c, username: 'qa.second', password: 'SecondPass2026', name: 'בודק שני' });
  // קוד שגוי
  const wrong = oldCode === '000000' ? '111111' : '000000';
  const w = await join(C, token, '/complete', body(wrong));
  assert.equal(w.status, 400); assert.equal(w.data.error, 'קוד האימות שגוי, נסה שוב. נותרו 4 ניסיונות.'); assert.equal(w.data.kind, 'wrong');
  assert.equal(inviteRow(inv.id).code_tries, 1);
  // קוד חדש לפני שעברו 60 שניות — נחסם עם זמן המתנה מדויק
  const cd = await join(C, token, '/code', {});
  assert.equal(cd.status, 429); assert.equal(cd.data.kind, 'cooldown'); assert.ok(cd.data.resendIn > 50 && cd.data.resendIn <= 60);
  db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 45e3, inv.id);
  assert.equal((await join(C, token, '/code', {})).status, 429, 'גם אחרי 45 שניות');
  // בקשת קוד חדש: הקוד הקודם מפסיק לעבוד מיד, והמשתמש מקבל הודעה שרק הקוד האחרון תקף
  db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 61e3, inv.id);
  const nc = await C.ok('POST', `/api/join/${token}/code`, {});
  assert.match(nc.message, /השתמש בקוד האחרון/);
  m = S.mail.last(email); const newCode = S.mail.codeOf(m);
  assert.notEqual(newCode, oldCode);
  assert.equal(S.mail.tokenOf(m), token, 'הקישור נשאר; רק הקוד מתחדש');
  const o = await join(C, token, '/complete', body(oldCode));
  assert.equal(o.status, 400, 'קוד ישן אחרי בקשת קוד חדש נדחה'); assert.equal(o.data.kind, 'superseded'); assert.match(o.data.error, /השתמש בקוד האחרון/);
  // קוד שפג תוקפו (עברו 10 דקות) — ההזמנה עצמה לא מתבטלת
  db().prepare('UPDATE invite_codes SET expires_at=? WHERE invite_id=?').run(Date.now() - 1, inv.id);
  db().prepare('UPDATE invites SET code_expires=? WHERE id=?').run(Date.now() - 1, inv.id);
  const ex = await join(C, token, '/complete', body(newCode));
  assert.equal(ex.status, 400); assert.equal(ex.data.kind, 'code_expired'); assert.match(ex.data.error, /תוקף הקוד פג/);
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id).status, 'pending', 'פקיעת הקוד לא מבטלת את ההזמנה');
  // קוד חדש, ואז לחיצה כפולה במקביל: משתמש אחד בלבד
  db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 61e3, inv.id);
  await C.ok('POST', `/api/join/${token}/code`, {});
  const fresh = S.mail.codeOf(S.mail.last(email));
  const C2 = client(S.base, { ip: '10.0.0.21' });
  const [a, b] = await Promise.all([join(C, token, '/complete', body(fresh)), join(C2, token, '/complete', body(fresh))]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal([a, b].find(x => x.status === 409).data.kind, 'used', 'הלחיצה השנייה מקבלת ״החשבון כבר הופעל״');
  assert.equal(db().prepare('SELECT COUNT(*) n FROM users WHERE email=?').get(email).n, 1);
  assert.equal(db().prepare('SELECT secondary_admin FROM users WHERE email=?').get(email).secondary_admin, 1, 'התפקיד מההזמנה');
  // הזמנה שנוצלה: הקישור והקוד לא עובדים שוב, וההודעה מכוונת למסך ההתחברות
  const used = await join(anon, token, '/complete', body(fresh));
  assert.equal(used.status, 409); assert.equal(used.data.kind, 'used'); assert.match(used.data.error, /החשבון כבר הופעל, עבור למסך ההתחברות|החשבון כבר הופעל\. עבור למסך ההתחברות/);
  assert.equal((await join(anon, token)).data.kind, 'used');

  // הזמנה שבוטלה
  const e3 = 'qa-3@test.local';
  const i3 = await owner.ok('POST', '/api/invites', { email: e3 });
  const m3 = S.mail.last(e3), t3 = S.mail.tokenOf(m3);
  const rv = await owner.ok('POST', `/api/invites/${i3.id}/revoke`);
  assert.equal(rv.statusLabel, 'בוטלה');
  const r3 = await join(anon, t3, '/complete', { code: S.mail.codeOf(m3), username: 'qa.third', password: 'ThirdPass2026' });
  assert.equal(r3.status, 410); assert.equal(r3.data.kind, 'revoked'); assert.match(r3.data.error, /ההזמנה בוטלה/);
  // קישור שלא קיים: הודעה שמפנה להפעלה בלי קישור (לא חושפת כתובות)
  const unk = await join(anon, 'x'.repeat(32));
  assert.equal(unk.status, 404); assert.equal(unk.data.kind, 'unknown_link'); assert.match(unk.data.error, /קיבלתי הזמנה – הפעלת חשבון/);
  assert.doesNotMatch(JSON.stringify(unk.data), /@/);
  // בקשת קוד חדש מהזמנה שבוטלה — חסומה
  assert.equal((await join(anon, t3, '/code', {})).status, 410);
});

test('4. נעילת קוד אחרי 5 ניסיונות, הזמנה שפגה וחידוש שלה, כשל אצל ספק הדיוור ושליחה מחדש', async () => {
  const email = 'qa-4@test.local';
  const inv = await owner.ok('POST', '/api/invites', { email });
  const m = S.mail.last(email), token = S.mail.tokenOf(m), good = S.mail.codeOf(m);
  const bad = good === '999999' ? '888888' : '999999';
  for (let k = 0; k < 5; k++) await join(client(S.base, { ip: `10.4.0.${k}` }), token, '/complete', { code: bad, username: 'qa.fourth', password: 'FourthPass2026' });
  const locked = await join(client(S.base, { ip: '10.4.1.1' }), token, '/complete', { code: good, username: 'qa.fourth', password: 'FourthPass2026' });
  assert.equal(locked.status, 429, 'אחרי 5 ניסיונות שגויים גם הקוד הנכון נחסם — חייב קוד חדש');
  assert.equal(locked.data.kind, 'locked'); assert.match(locked.data.error, /בקש קוד חדש/);
  assert.equal(inviteRow(inv.id).code_hash, null);
  // הזמנה שפגה (48 שעות)
  db().prepare('UPDATE invites SET expires_at=? WHERE id=?').run(Date.now() - 1, inv.id);
  const lv = (await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id);
  assert.equal(lv.statusLabel, 'פגה'); assert.equal(lv.stageIcon, '🔴');
  const exp = await join(anon, token);
  assert.equal(exp.status, 410); assert.equal(exp.data.kind, 'expired'); assert.match(exp.data.error, /פנה למנהל המערכת/);
  // כשל אצל ספק הדיוור: סיבה ברורה + אפשרות לשלוח מחדש
  db().prepare('UPDATE invites SET code_at=0 WHERE id=?').run(inv.id);
  S.mail.fail(403, { name: 'validation_error', message: 'You can only send testing emails to your own email address (owner@x.com).' });
  const f = await owner.ok('POST', `/api/invites/${inv.id}/resend`);
  assert.equal(f.mail, 'failed'); assert.equal(f.mailLabel, 'השליחה נכשלה');
  assert.match(f.mailError, /הדומיין של השולח לא אומת/);
  assert.equal(f.canResend, true);
  db().prepare('UPDATE invites SET code_at=0 WHERE id=?').run(inv.id);
  const ok = await owner.ok('POST', `/api/invites/${inv.id}/resend`);
  assert.equal(ok.mail, 'sent'); assert.equal(ok.status, 'pending', 'חידוש: תוקף חדש של 48 שעות');
  const m2 = S.mail.last(email);
  assert.notEqual(S.mail.tokenOf(m2), token, 'קישור חדש');
  assert.equal((await join(anon, token)).status, 200, 'הקישור מהדוא״ל הקודם ממשיך לעבוד כל עוד ההזמנה בתוקף');
  const C = client(S.base, { ip: '10.4.2.2' });
  await C.ok('POST', `/api/join/${S.mail.tokenOf(m2)}/complete`, { code: S.mail.codeOf(m2), username: 'qa.fourth', password: 'FourthPass2026' });
  // דחייה מתיבת הנמען מוצגת עם סיבה
  S.mail.events[m2.id] = 'bounced';
  db().prepare('UPDATE invites SET mail_checked=0 WHERE id=?').run(inv.id);
  const bn = (await owner.ok('GET', '/api/invites')).find(x => x.id === inv.id);
  assert.equal(bn.mailLabel, 'נדחה בתיבת הנמען'); assert.match(bn.mailError, /דחתה/);
});

test('5. מכסת קודים: לכל הזמנה ולכל כתובת IP', async () => {
  const email = 'qa-5@test.local';
  const inv = await owner.ok('POST', '/api/invites', { email });
  const token = S.mail.tokenOf(S.mail.last(email));
  const C = client(S.base, { ip: '10.5.0.1' });
  let st = [];
  for (let k = 0; k < 6; k++) { db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 61e3, inv.id); st.push((await join(C, token, '/code', {})).status); }
  assert.deepEqual(st, [200, 200, 200, 200, 429, 429], 'עד 5 שליחות בשעה להזמנה (כולל השליחה הראשונה)');
  await owner.ok('POST', `/api/invites/${inv.id}/revoke`);
  // כתובת IP אחת מול כמה הזמנות: עד 10 בקשות קוד בשעה
  const ip = client(S.base, { ip: '10.5.9.9' }); st = [];
  for (const e of ['qa-5a@test.local', 'qa-5b@test.local', 'qa-5c@test.local']) {
    const x = await owner.ok('POST', '/api/invites', { email: e }); const t = S.mail.tokenOf(S.mail.last(e));
    for (let k = 0; k < 4; k++) { db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 61e3, x.id); st.push((await join(ip, t, '/code', {})).status); }
    await owner.ok('POST', `/api/invites/${x.id}/revoke`);
  }
  assert.deepEqual(st, [...Array(10).fill(200), 429, 429], 'מכסה לכתובת IP');
});

test('6. שותף לא יכול להזמין, לנהל הזמנות או להפוך את עצמו למנהל', async () => {
  const first = (await owner.ok('GET', '/api/invites'))[0];
  for (const [u, b] of [['/api/invites', { email: 'z@z.co', role: 'secondary' }], ['/api/invites', { email: 'z@z.co', role: 'owner' }], [`/api/invites/${first.id}/resend`, {}], [`/api/invites/${first.id}/revoke`, {}],
    [`/api/users/${testerId}/secondary`, { on: true }], [`/api/users/${testerId}/active`, { on: true }], ['/api/users/1/secondary', { on: false }]]) {
    assert.equal((await tester.post(u, b)).status, 403, u);
  }
  assert.equal((await tester.get('/api/invites')).status, 403);
  assert.equal((await tester.get('/api/users')).status, 403);
  // גם המנהל לא יכול לתת תפקיד ״מנהל ראשי״ בהזמנה
  assert.equal((await owner.post('/api/invites', { email: 'z@z.co', role: 'owner' })).status, 400);
  const u = db().prepare('SELECT role, secondary_admin FROM users WHERE id=?').get(testerId);
  assert.deepEqual({ ...u }, { role: 'partner', secondary_admin: 0 });
});

test('7. חשבונות שמקור האישור שלהם לא ברור מוצגים למנהל לבדיקה — בלי שינוי גישה אוטומטי', async () => {
  db().prepare("INSERT INTO users(name,email,login,role,pw,created_at,active) VALUES('ישן','old@x.co','old@x.co','partner','x',?,1)").run(Date.now());
  const users = await owner.ok('GET', '/api/users');
  const old = users.find(u => u.login === 'old@x.co');
  assert.equal(old.origin.review, true); assert.match(old.origin.label, /לא ידוע/);
  assert.equal(old.active, 1, 'הגישה לא שונתה אוטומטית');
  assert.equal(users.find(u => u.username === 'qa.tester').origin.review, false);
  assert.equal(users.find(u => u.role === 'owner').origin.review, false);
});

test('8. חסימת משתמש מחובר: הבקשה הבאה שלו לנתונים נחסמת', async () => {
  assert.equal((await tester.get('/api/customers')).status, 200);
  await owner.ok('POST', `/api/users/${testerId}/active`, { on: false });
  const r = await tester.get('/api/customers');
  assert.equal(r.status, 401);
  assert.doesNotMatch(JSON.stringify(r.data), /לקוחה סודית/);
  const again = await client(S.base, { ip: '10.8.0.1' }).post('/api/auth/login', { login: 'qa.tester', password: 'TesterPass2026' });
  assert.equal(again.status, 403);
  assert.ok((await owner.ok('GET', '/api/audit')).some(a => /השהיית הגישה וניתוק כל המכשירים/.test(a.action)));
});

test('9. אין קודים, סיסמאות או קישורי הפעלה במסד וביומן — רק ערך מוגן', async () => {
  const codes = S.mail.inbox.map(m => S.mail.codeOf(m)), tokens = S.mail.inbox.filter(m => /\/join\//.test(m.text)).map(m => S.mail.tokenOf(m));
  assert.ok(codes.length > 10);
  const dump = ['invites', 'audit', 'email_codes', 'sessions', 'users', 'invite_codes', 'invite_links', 'invite_attempts'].map(t => JSON.stringify(db().prepare(`SELECT * FROM ${t}`).all())).join('');
  for (const t of tokens) assert.ok(!dump.includes(t), 'קישור הפעלה מלא נשמר');
  for (const c of codes) assert.ok(!new RegExp(`(?<![0-9a-f])${c}(?![0-9a-f])`).test(dump), 'קוד גלוי נשמר: ' + c);
  assert.doesNotMatch(dump, /TesterPass2026|SecondPass2026|re_test_dummy/);
  const row = db().prepare('SELECT code_hash FROM invites WHERE code_hash IS NOT NULL LIMIT 1').get();
  if (row) assert.match(row.code_hash, /^[0-9a-f]{64}$/);
});

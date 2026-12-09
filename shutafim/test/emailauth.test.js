// אימות בדוא״ל בלבד: שם משתמש + סיסמה → קוד בן 6 ספרות לדוא״ל → כניסה. גם שחזור סיסמה, שינוי סיסמה/דוא״ל ואימות חוזר.
// הדוא״ל נשלח לספק מדומה בממשק של Resend (תיבת בדיקה ייעודית).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { startServer, client, codeLogin, reauthBy, inviteAndActivate } from './helpers.js';
import { totpNow, b32enc } from '../server/util.js';

let S, owner, P = {}, partner, partnerId;
const SUBJ = 'קוד האימות שלך – חשבון שותפים';
const db = () => S.app.db;
const lastCode = (to) => { const m = [...S.mail.inbox].reverse().find(x => x.subject === SUBJ && (!to || x.to === to)); return m && S.mail.codeOf(m); };
const ip = (n) => client(S.base, { ip: `10.20.0.${n}` });
const age = (sec) => db().prepare('UPDATE email_codes SET code_at=code_at-? WHERE used_at IS NULL').run(sec * 1000);

before(async () => {
  S = await startServer();
  owner = ip(1);
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'ראובן', email: 'owner@test.local', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 100 });
});
after(() => { S.server.close(); S.mail.close(); });
beforeEach(() => { if (S?.app) S.app.db.prepare('DELETE FROM code_sends').run(); });

test('1. כניסת מנהל: שם משתמש וסיסמה → קוד בדוא״ל → כניסה. בלי הקוד אין גישה למידע', async () => {
  const n = S.mail.inbox.length;
  const r = await owner.ok('POST', '/api/auth/login', { login: 'owner@test.local', password: 'StrongPass123' });
  assert.ok(r.challenge && !r.me);
  assert.equal(r.emailMasked, 'o••••@t•••.local');
  assert.equal(r.sent, true, '״נשלח״ רק אחרי אישור ספק הדיוור');
  assert.equal(r.codeMinutes, 5);
  assert.ok(Math.abs(r.expiresAt - Date.now() - 5 * 60e3) < 3000);
  assert.equal(S.mail.inbox.length, n + 1);
  const m = S.mail.inbox.at(-1);
  assert.equal(m.to, 'owner@test.local'); assert.equal(m.subject, SUBJ);
  assert.match(m.text, /^שלום ראובן,/); assert.match(m.text, /קוד האימות שלך הוא:\s*\d{6}/);
  assert.match(m.text, /תקף למשך 5 דקות ולשימוש חד-פעמי בלבד/); assert.match(m.text, /אין להעביר את הקוד לאדם אחר/);
  assert.match(m.text, /לדווח למנהל המערכת/); assert.match(m.text, /צוות חשבון שותפים/);
  assert.match(m.html, /dir="rtl"/);
  // לפני הקוד: אין מידע עסקי
  for (const u of ['/api/customers', '/api/dashboard', '/api/me']) { const x = await owner.get(u); assert.ok(x.status === 401 || x.data.me === null, u); }
  const ok = await owner.ok('POST', '/api/auth/login/verify', { challenge: r.challenge, code: S.mail.codeOf(m) });
  assert.equal(ok.me.isOwner, true); assert.equal(ok.me.emailVerified, true);
  assert.equal((await owner.get('/api/dashboard')).status, 200);
  for (const p of (await owner.ok('GET', '/api/me')).partners) P[p.name] = p.id;
  // סיסמה שגויה — לא נשלח קוד
  const k = S.mail.inbox.length;
  assert.equal((await ip(2).post('/api/auth/login', { login: 'owner@test.local', password: 'wrong-pass-1' })).status, 401);
  assert.equal(S.mail.inbox.length, k);
  // שם משתמש קבוע — דורש אימות חוזר בקוד מהדוא״ל
  const noRe = await owner.post('/api/auth/username', { username: 'reuven' });
  if (noRe.status === 403) { assert.equal(noRe.data.reauth, true); await reauthBy(S, owner); await owner.ok('POST', '/api/auth/username', { username: 'reuven' }); }
  await codeLogin(S, ip(3), 'reuven', 'StrongPass123');
});

test('2. כניסת שותף אחרי הזמנה, מאייפון וממחשב', async () => {
  const iphone = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' };
  const pc = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' };
  partner = ip(10);
  const { inv } = await inviteAndActivate(S, owner, partner, { email: 'partner@test.local', name: 'שותף ב׳', partnerId: P['שותף ב׳'], username: 'partner.b', password: 'PartnerPass2026' });
  assert.equal((await partner.ok('GET', '/api/me')).me.stage, 'full', 'אין שלב הגדרה של אפליקציה');
  partnerId = (await partner.ok('GET', '/api/me')).me.id;
  assert.equal(inv.status, 'pending');
  const a = ip(11), b = ip(12);
  await codeLogin(S, a, 'partner.b', 'PartnerPass2026', iphone);
  await codeLogin(S, b, 'partner@test.local', 'PartnerPass2026', pc);
  const devs = (await owner.ok('GET', '/api/online')).users.find(u => u.id === partnerId).sessions.map(s => s.device);
  assert.ok(devs.includes('אייפון · Safari') && devs.includes('מחשב Windows · Chrome'), devs.join());
  assert.equal(lastCode('partner@test.local')?.length, 6);
});

test('3. קוד שגוי, קוד שפג, קוד חדש מבטל את הקודם, שימוש חוזר, 5 ניסיונות', async () => {
  const c = ip(20);
  const r = await c.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'PartnerPass2026' });
  const first = lastCode('partner@test.local');
  const wrong = first === '000000' ? '111111' : '000000';
  const w = await c.post('/api/auth/login/verify', { challenge: r.challenge, code: wrong });
  assert.equal(w.status, 400); assert.match(w.data.error, /הקוד שגוי או שפג תוקפו\. נותרו 4 ניסיונות/);
  // שליחה חוזרת: רק אחרי 30 שניות
  const early = await c.post('/api/auth/login/resend', { challenge: r.challenge });
  assert.equal(early.status, 429); assert.match(early.data.error, /בעוד \d+ שניות/);
  age(31);
  const rs = await c.ok('POST', '/api/auth/login/resend', { challenge: r.challenge });
  assert.equal(rs.sent, true);
  const second = lastCode('partner@test.local');
  assert.notEqual(second, first);
  assert.equal((await c.post('/api/auth/login/verify', { challenge: r.challenge, code: first })).status, 400, 'הקוד הקודם בוטל');
  // קוד שפג תוקפו
  db().prepare('UPDATE email_codes SET expires_at=? WHERE used_at IS NULL AND user_id=?').run(Date.now() - 1, partnerId);
  const ex = await c.post('/api/auth/login/verify', { challenge: r.challenge, code: second });
  assert.equal(ex.status, 400); assert.match(ex.data.error, /פג תוקף/);
  age(31);
  await c.ok('POST', '/api/auth/login/resend', { challenge: r.challenge });
  const third = lastCode('partner@test.local');
  await c.ok('POST', '/api/auth/login/verify', { challenge: r.challenge, code: third });
  // שימוש חוזר באותו קוד — נדחה
  const again = await ip(21).post('/api/auth/login/verify', { challenge: r.challenge, code: third });
  assert.equal(again.status, 400);
  // 5 ניסיונות שגויים נועלים את הקוד, גם הקוד הנכון לא עובד אחרי זה
  const d = ip(22);
  const r2 = await d.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'PartnerPass2026' });
  const good = lastCode('partner@test.local'), bad = good === '999999' ? '888888' : '999999';
  for (let i = 0; i < 5; i++) await d.post('/api/auth/login/verify', { challenge: r2.challenge, code: bad });
  const locked = await d.post('/api/auth/login/verify', { challenge: r2.challenge, code: good });
  assert.equal(locked.status, 429); assert.equal((await d.get('/api/customers')).status, 401);
});

test('4. ניסיונות עקיפה: אתגר של פעולה אחרת, נתיבים ישנים, גישה ישירה, אין קוד קבוע', async () => {
  // קוד שנוצר לאימות חוזר לא פותח כניסה
  const re = await owner.ok('POST', '/api/auth/reauth/send', {});
  const x = await ip(30).post('/api/auth/login/verify', { challenge: re.challenge, code: lastCode('owner@test.local') });
  assert.equal(x.status, 400);
  // אתגר קשור לחיבור: חיבור אחר לא יכול להשתמש בו
  const p2 = await partner.post('/api/auth/reauth', { challenge: re.challenge, code: lastCode('owner@test.local') });
  assert.equal(p2.status, 400);
  // המנגנון הישן סגור
  for (const u of ['/api/auth/totp/start', '/api/auth/totp/confirm', '/api/auth/recovery', '/api/auth/reset', `/api/users/${partnerId}/reset-2fa`]) {
    const res = await owner.post(u, { code: '123456' });
    assert.equal(res.status, 404, u);
  }
  // כניסה עם קוד בשדה של הבקשה הראשונה לא עוקפת את שלב הדוא״ל
  const one = await ip(31).post('/api/auth/login', { login: 'partner.b', password: 'PartnerPass2026', code: '000000' });
  assert.ok(one.data.challenge && !one.data.me);
  // אין קוד ברירת מחדל: קודים נפוצים לא עובדים
  for (const c of ['000000', '123456']) if (c !== lastCode('partner@test.local')) assert.equal((await ip(31).post('/api/auth/login/verify', { challenge: one.data.challenge, code: c })).status, 400);
  // אתגר מזויף
  assert.equal((await ip(32).post('/api/auth/login/verify', { challenge: 'x'.repeat(32), code: '123456' })).status, 400);
  // כניסת מעבר עם אפליקציה לא זמינה לחשבון שהדוא״ל שלו אומת
  assert.equal((await ip(31).post('/api/auth/login/legacy', { challenge: one.data.challenge, code: '123456' })).status, 400);
  // בקוד הדפדפן אין קודים או מפתחות
  for (const f of ['auth.js', 'core.js', 'admin.js']) assert.doesNotMatch(await (await fetch(S.base + '/js/' + f)).text(), /re_test_dummy|totp\/start|otpauth/, f);
});

test('5. שחזור סיסמה בקוד מהדוא״ל; תשובה זהה לחשבון שלא קיים', async () => {
  const anon = ip(40);
  const n = S.mail.inbox.length;
  const ghost = await anon.ok('POST', '/api/auth/forgot', { login: 'nobody@test.local' });
  assert.equal(S.mail.inbox.length, n, 'לחשבון שלא קיים לא נשלח דבר');
  const real = await anon.ok('POST', '/api/auth/forgot', { login: 'partner.b' });
  assert.deepEqual(Object.keys(ghost).sort(), Object.keys(real).sort(), 'אותה תשובה — לא חושף אם החשבון קיים');
  assert.equal(ghost.note, real.note);
  assert.equal((await anon.post('/api/auth/forgot/confirm', { challenge: ghost.challenge, code: '123456', password: 'Whatever2026x' })).status, 400);
  const code = lastCode('partner@test.local');
  assert.equal((await anon.post('/api/auth/forgot/confirm', { challenge: real.challenge, code, password: 'short' })).status, 400, 'סיסמה חלשה נדחית בלי לנצל את הקוד');
  await anon.ok('POST', '/api/auth/forgot/confirm', { challenge: real.challenge, code, password: 'PartnerNew2026' });
  assert.equal((await partner.get('/api/customers')).status, 401, 'כל החיבורים נותקו');
  assert.equal((await ip(41).post('/api/auth/login', { login: 'partner.b', password: 'PartnerPass2026' })).status, 401);
  partner = ip(42); await codeLogin(S, partner, 'partner.b', 'PartnerNew2026');
  assert.equal((await partner.ok('GET', '/api/me')).me.role, 'partner', 'התפקיד נשמר');
});

test('6. שינוי סיסמה: סיסמה נוכחית + קוד בדוא״ל', async () => {
  const other = ip(50); await codeLogin(S, other, 'partner.b', 'PartnerNew2026');
  assert.equal((await partner.post('/api/auth/password', { current: 'wrong-pass-9', password: 'PartnerAlt2026' })).status, 400);
  const r = await partner.ok('POST', '/api/auth/password', { current: 'PartnerNew2026', password: 'PartnerAlt2026' });
  assert.ok(r.challenge);
  assert.equal((await ip(51).post('/api/auth/login', { login: 'partner.b', password: 'PartnerAlt2026' })).status, 401, 'בלי הקוד הסיסמה לא השתנתה');
  await partner.ok('POST', '/api/auth/password/confirm', { challenge: r.challenge, code: lastCode('partner@test.local') });
  assert.equal((await other.get('/api/customers')).status, 401, 'חיבורים אחרים נותקו');
  assert.equal((await partner.get('/api/customers')).status, 200);
  await codeLogin(S, ip(52), 'partner.b', 'PartnerAlt2026');
});

test('7. שינוי כתובת דוא״ל: קוד לכתובת הנוכחית וקוד לכתובת החדשה', async () => {
  assert.equal((await partner.post('/api/auth/email', { email: 'owner@test.local' })).status, 409, 'כתובת של חשבון אחר');
  const r = await partner.ok('POST', '/api/auth/email', { email: 'partner.new@test.local' });
  assert.equal(r.needOld, true); assert.ok(r.email2Masked);
  const cOld = lastCode('partner@test.local'), cNew = lastCode('partner.new@test.local');
  assert.ok(cOld && cNew && cOld !== cNew);
  assert.equal((await partner.post('/api/auth/email/confirm', { challenge: r.challenge, code: cOld, code2: cOld })).status, 400, 'שני הקודים נדרשים');
  await partner.ok('POST', '/api/auth/email/confirm', { challenge: r.challenge, code: cOld, code2: cNew });
  const me = (await partner.ok('GET', '/api/me')).me;
  assert.equal(me.emailVerified, true);
  const n = S.mail.inbox.length;
  await codeLogin(S, ip(60), 'partner.new@test.local', 'PartnerAlt2026');
  assert.equal(S.mail.inbox.at(-1).to, 'partner.new@test.local'); assert.equal(S.mail.inbox.length, n + 1);
  assert.equal((await ip(61).post('/api/auth/login', { login: 'partner@test.local', password: 'PartnerAlt2026' })).status, 401, 'הכתובת הישנה כבר לא משמשת לכניסה');
});

test('8. אימות חוזר לפני פעולה רגישה — בקוד מהדוא״ל', async () => {
  await new Promise(f => setTimeout(f, 2100)); // REAUTH_SECONDS=2 בבדיקות
  const x = await owner.post(`/api/users/${partnerId}/secondary`, { on: true });
  assert.equal(x.status, 403); assert.equal(x.data.reauth, true);
  await reauthBy(S, owner);
  await owner.ok('POST', `/api/users/${partnerId}/secondary`, { on: true });
});

test('9. משתמש שנחסם לא נכנס גם עם קוד תקף; שותף לא מזמין ולא מקבל תפקיד מנהל', async () => {
  const c = ip(70);
  const r = await c.ok('POST', '/api/auth/login', { login: 'partner.b', password: 'PartnerAlt2026' });
  const code = lastCode('partner.new@test.local');
  await owner.ok('POST', `/api/users/${partnerId}/active`, { on: false });
  const v = await c.post('/api/auth/login/verify', { challenge: r.challenge, code });
  assert.equal(v.status, 403); assert.equal((await c.get('/api/customers')).status, 401);
  assert.equal((await partner.get('/api/customers')).status, 401, 'גם המכשיר שכבר מחובר נחסם');
  await reauthBy(S, owner);
  await owner.ok('POST', `/api/users/${partnerId}/active`, { on: true });
  partner = ip(71); await codeLogin(S, partner, 'partner.b', 'PartnerAlt2026');
  assert.equal((await partner.post('/api/invites', { email: 'x@test.local' })).status, 403);
  assert.equal((await partner.post(`/api/users/${partnerId}/secondary`, { on: true })).status, 403);
});

test('10. כשל אצל ספק הדיוור: אין הודעת הצלחה ואין כניסה', async () => {
  S.mail.fail(500, { name: 'internal_server_error', message: 'boom' });
  const r = await ip(80).post('/api/auth/login', { login: 'reuven', password: 'StrongPass123' });
  assert.equal(r.status, 503); assert.match(r.data.error, /לא הצלחנו לשלוח/);
  assert.ok(!r.data.challenge && !r.data.sent);
  assert.ok((await owner.ok('GET', '/api/audit')).some(a => a.action === 'שליחת קוד אימות בדוא״ל נכשלה'));
});

test('11. מכסת שליחות לחשבון', async () => {
  db().prepare('DELETE FROM code_sends').run();
  let st = [];
  for (let i = 0; i < 11; i++) st.push((await ip(90 + (i % 5)).post('/api/auth/login', { login: 'partner.b', password: 'PartnerAlt2026' })).status);
  assert.deepEqual(st, [...Array(10).fill(200), 429]);
  db().prepare('DELETE FROM code_sends').run();
});

test('12. המעבר ממסד קיים: גיבוי לפני השינוי, מפתחות אפליקציה שלא הושלמו נמחקים, כניסת מעבר חד-פעמית, ואחריה האפליקציה מבוטלת', async () => {
  const d = S.app.db;
  const secret = b32enc(Buffer.from('12345678901234567890'));
  // מצב "לפני": מפתח שנחשף ולא הושלם, חיבור בשלב הגדרה, ומנהל עם אפליקציה פעילה בלי דוא״ל מאומת
  d.prepare("INSERT INTO users(name,email,login,role,pw,created_at,active,totp_secret,totp_on) VALUES('בודק','pending@test.local','pending@test.local','partner',?,?,1,'EXPOSEDSECRETAAAAAAAAAAAA',0)").run((await import('../server/util.js')).hashPassword('Pending2026x'), Date.now());
  const pend = d.prepare("SELECT id FROM users WHERE login='pending@test.local'").get().id;
  d.prepare("INSERT INTO sessions(id,user_id,stage,created_at,last_at) VALUES('enrollsess',?,'enroll',?,?)").run(pend, Date.now(), Date.now());
  d.prepare("UPDATE users SET totp_on=1, totp_secret=?, totp_step=0, email_verified_at=NULL WHERE role='owner'").run(secret);
  d.exec('DROP TABLE email_codes'); d.exec('DROP TABLE code_sends');
  // "הפעלה מחדש" של השרת עם הקוד החדש על אותו מסד
  S.server.close();
  const { createApp } = await import('../server/index.js?restart=' + Date.now());
  const app2 = createApp({ dataDir: S.dataDir });
  S.app = app2;
  S.server = http.createServer((q, s) => app2.handle(q, s)); await new Promise(f => S.server.listen(0, f));
  S.base = `http://localhost:${S.server.address().port}`;
  const files = fs.readdirSync(path.join(S.dataDir, 'rollback'));
  assert.ok(files.some(f => /^pre-email-auth-.*\.sqlite$/.test(f)), 'גיבוי לפני המעבר');
  const u = app2.db.prepare('SELECT totp_secret FROM users WHERE id=?').get(pend);
  assert.equal(u.totp_secret, null, 'המפתח שנחשף בוטל');
  assert.equal(app2.db.prepare("SELECT COUNT(*) n FROM sessions WHERE stage<>'full'").get().n, 0);
  // הנתונים העסקיים נשמרו
  assert.ok(app2.db.prepare('SELECT COUNT(*) n FROM partners').get().n >= 2);
  // המנהל (אפליקציה פעילה, דוא״ל לא מאומת) — יכול להיכנס פעם אחת עם האפליקציה אם הדוא״ל לא מגיע
  const c = client(S.base, { ip: '10.30.0.1' });
  const r = await c.ok('POST', '/api/auth/login', { login: 'reuven', password: 'StrongPass123' });
  assert.equal(r.legacyTotp, true);
  await c.ok('POST', '/api/auth/login/legacy', { challenge: r.challenge, code: totpNow(secret, Date.now() + 30000) });
  assert.equal((await c.get('/api/dashboard')).status, 200);
  // כניסה רגילה בקוד מהדוא״ל מאמתת את הכתובת ומבטלת את האפליקציה
  const c2 = client(S.base, { ip: '10.30.0.2' });
  await codeLogin(S, c2, 'reuven', 'StrongPass123');
  const o = app2.db.prepare("SELECT totp_on, totp_secret, email_verified_at FROM users WHERE role='owner'").get();
  assert.equal(o.totp_on, 0); assert.equal(o.totp_secret, null); assert.ok(o.email_verified_at);
  const r3 = await client(S.base, { ip: '10.30.0.3' }).ok('POST', '/api/auth/login', { login: 'reuven', password: 'StrongPass123' });
  assert.equal(r3.legacyTotp, false);
  assert.equal((await client(S.base, { ip: '10.30.0.3' }).post('/api/auth/login/legacy', { challenge: r3.challenge, code: totpNow(secret, Date.now() + 60000) })).status, 400);
  // אחרי הפעלה מחדש החיבורים הקיימים ממשיכים לעבוד
  owner = c2;
  assert.equal((await owner.get('/api/customers')).status, 200);
});

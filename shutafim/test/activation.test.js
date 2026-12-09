// בדיקות תיקון מערכת ההזמנות: הפעלה בלי קישור (״קיבלתי הזמנה״), הדבקת קוד עם תווים נסתרים, קוד שמתחיל באפס,
// אי-חשיפת כתובות, הפעלה מחדש של השרת, פעולות המנהל (קוד חדש, הארכה, היסטוריה) ודיווח מסירה חתום מספק הדיוור.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { startServer, client, codeLogin, reauthBy } from './helpers.js';

let S, owner, P = {};
const db = () => S.app.db;
const inv = (id) => db().prepare('SELECT * FROM invites WHERE id=?').get(id);
// קוד ידוע מראש (לבדיקת אפס מוביל): נרשם כקוד הפעיל של ההזמנה, כאילו נשלח בדוא״ל
function forceCode(id, code) {
  const h = crypto.createHmac('sha256', S.app.fileKey).update(`invite-code:${id}:${code}`).digest('hex'), now = Date.now();
  db().prepare("UPDATE invite_codes SET status='superseded' WHERE invite_id=? AND status='active'").run(id);
  db().prepare("INSERT INTO invite_codes(invite_id,code_hash,created_at,expires_at,status) VALUES(?,?,?,?,'active')").run(id, h, now, now + 10 * 60e3);
  db().prepare('UPDATE invites SET code_hash=?, code_at=?, code_expires=?, code_tries=0 WHERE id=?').run(h, now, now + 10 * 60e3, id);
}

before(async () => {
  S = await startServer();
  owner = client(S.base, { ip: '10.1.0.1' });
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 160 });
  await codeLogin(S, owner, 'rubi@example.com', 'StrongPass123');
  await reauthBy(S, owner);
  for (const p of (await owner.ok('GET', '/api/me')).partners) P[p.name] = p.id;
});
after(() => { S.server.close(); S.mail.close(); });

test('1. הפעלה בלי קישור: דוא״ל + קוד מהמייל → שם משתמש וסיסמה → כניסה, עם ההרשאות שהוגדרו בלבד', async () => {
  const email = 'osher@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, name: 'אושר', role: 'viewer', partnerId: P['שותף ב׳'] });
  assert.equal(i.stageIcon, '🔵'); assert.equal(i.stageLabel, 'המייל נשלח');
  const code = S.mail.codeOf(S.mail.last(email));
  // דף ״קיבלתי הזמנה״ זמין ישירות
  assert.equal((await fetch(S.base + '/activate')).status, 200);
  const U = client(S.base, { ip: '10.1.1.1' });
  // הכתובת באותיות גדולות ועם רווחים — מתקבלת
  const v = await U.ok('POST', '/api/activate/verify', { email: '  Osher@Test.Local ', code });
  assert.match(v.ticket, /^[A-Za-z0-9_-]{20,}$/); assert.equal(v.name, 'אושר');
  assert.equal(inv(i.id).used_at, null, 'אימות הקוד לבדו לא מנצל את ההזמנה');
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === i.id).stageIcon, '🟡', 'ממתין לאימות — המוזמן התחיל');
  // שם משתמש לא תקין / סיסמה חלשה — הכרטיס נשאר בתוקף ואפשר לתקן
  assert.equal((await U.post('/api/activate/complete', { ticket: v.ticket, username: 'א', password: 'OsherPass2026' })).data.kind, 'username');
  assert.equal((await U.post('/api/activate/complete', { ticket: v.ticket, username: 'osher', password: '123' })).status, 400);
  const done = await U.ok('POST', '/api/activate/complete', { ticket: v.ticket, username: 'osher', password: 'OsherPass2026', name: 'אושר' });
  assert.equal(done.me.stage, 'full'); assert.equal(done.me.canWrite, false, 'צפייה בלבד — כפי שהוגדר בהזמנה');
  // כרטיס לא עובד פעמיים, וההזמנה מנוצלת
  assert.equal((await U.post('/api/activate/complete', { ticket: v.ticket, username: 'osher2', password: 'OsherPass2026' })).status, 400);
  const iv = (await owner.ok('GET', '/api/invites')).find(x => x.id === i.id);
  assert.equal(iv.status, 'used'); assert.equal(iv.stageIcon, '🟢');
  // התחברות חוזרת בחיבור חדש: שם משתמש + סיסמה + קוד לדוא״ל
  const again = client(S.base, { ip: '10.1.1.2' });
  await codeLogin(S, again, 'osher', 'OsherPass2026');
  const me = await again.ok('GET', '/api/me');
  assert.equal(me.me.username, 'osher'); assert.equal(me.me.isOwner, false); assert.equal(me.me.partnerId, P['שותף ב׳']);
  assert.equal((await again.post('/api/expenses', { amount: 1, category: 'אחר' })).status, 403, 'אין הרשאת כתיבה');
  assert.equal((await again.get('/api/users')).status, 403);
  // אותו קוד שוב — ״החשבון כבר הופעל״
  const re = await client(S.base, { ip: '10.1.1.3' }).post('/api/activate/verify', { email, code });
  assert.equal(re.status, 409); assert.equal(re.data.kind, 'used');
});

test('2. אין חשיפה של כתובות: תשובה זהה לכתובת שהוזמנה ולכתובת שלא קיימת; אין הרשמה בלי הזמנה', async () => {
  const email = 'real@test.local';
  await owner.ok('POST', '/api/invites', { email, role: 'viewer', partnerId: 'none' });
  const X = client(S.base, { ip: '10.2.0.1' }), Y = client(S.base, { ip: '10.2.0.2' });
  const a = await X.post('/api/activate/code', { email: 'nobody@test.local' }), b = await Y.post('/api/activate/code', { email });
  assert.equal(a.status, b.status); assert.deepEqual(a.data, b.data);
  assert.match(a.data.message, /אם קיימת הזמנה פעילה לכתובת הזו/);
  const w1 = await X.post('/api/activate/verify', { email: 'nobody@test.local', code: '123456' });
  const w2 = await Y.post('/api/activate/verify', { email, code: '123456' === S.mail.codeOf(S.mail.last(email)) ? '654321' : '123456' });
  assert.equal(w1.status, w2.status); assert.equal(w1.data.error, w2.data.error); assert.equal(w1.data.kind, w2.data.kind);
  // אין הרשמה בלי הזמנה: כרטיס מומצא, נתיבים חופשיים
  assert.equal((await X.post('/api/activate/complete', { ticket: 'a'.repeat(32), username: 'hacker', password: 'HackerPass2026' })).data.kind, 'ticket');
  assert.equal(db().prepare("SELECT COUNT(*) n FROM users WHERE username='hacker'").get().n, 0);
  // ניחוש קודים בכמות — נחסם
  const Z = client(S.base, { ip: '10.2.0.9' });
  let last;
  for (let k = 0; k < 12; k++) last = await Z.post('/api/activate/verify', { email: 'nobody@test.local', code: String(100000 + k) });
  assert.equal(last.status, 429); assert.equal(last.data.kind, 'too_many');
});

test('3. הדבקת קוד: רווחים, סימני כיוון נסתרים, ספרות בכתב אחר — מתקבלים; קוד שמתחיל באפס נשמר; ספרה חסרה מקבלת הודעה ברורה', async () => {
  const email = 'paste@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, role: 'viewer', partnerId: 'none' });
  const token = S.mail.tokenOf(S.mail.last(email));
  forceCode(i.id, '012345');
  const U = client(S.base, { ip: '10.3.0.1' });
  // אפס מוביל שנחתך (12345) — הודעה על מספר הספרות, בלי לשרוף ניסיון
  const short = await U.post(`/api/join/${token}/verify`, { code: '12345' });
  assert.equal(short.data.kind, 'digits'); assert.equal(inv(i.id).code_tries, 0);
  // מספר כ-number (בלי אפס) — אותו דבר
  assert.equal((await U.post(`/api/join/${token}/verify`, { code: 12345 })).data.kind, 'digits');
  // הדבקה מהמייל בעברית: סימני RTL/LTR, רווח קשיח, רווחים ומקף
  const pasted = '‏‪ 012 345‬‎ ';
  const ok = await U.ok('POST', `/api/join/${token}/verify`, { code: pasted });
  assert.ok(ok.ticket);
  // ספרות בכתב ערבי-הודי (מקלדת אחרת) הופכות לספרות רגילות
  const j = await owner.ok('POST', '/api/invites', { email: 'paste2@test.local', role: 'viewer', partnerId: 'none' });
  forceCode(j.id, '098765');
  assert.ok((await client(S.base, { ip: '10.3.0.2' }).ok('POST', '/api/activate/verify', { email: 'paste2@test.local', code: '٠٩٨-٧٦٥' })).ticket);
});

test('4. קוד שפג: ההזמנה נשארת בתוקף, המוזמן מבקש קוד חדש בעצמו (בלי המנהל) ומפעיל; קוד ישן מקבל הודעה מדויקת', async () => {
  const email = 'late@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, role: 'secondary', partnerId: 'none' });
  const first = S.mail.codeOf(S.mail.last(email));
  db().prepare('UPDATE invite_codes SET expires_at=? WHERE invite_id=?').run(Date.now() - 1, i.id);
  db().prepare('UPDATE invites SET code_expires=?, code_at=? WHERE id=?').run(Date.now() - 1, Date.now() - 11 * 60e3, i.id);
  const U = client(S.base, { ip: '10.4.0.1' });
  const ex = await U.post('/api/activate/verify', { email, code: first });
  assert.equal(ex.data.kind, 'code_expired'); assert.match(ex.data.error, /תוקף הקוד פג/);
  const n0 = S.mail.inbox.length;
  await U.ok('POST', '/api/activate/code', { email });
  await new Promise(f => setTimeout(f, 150)); // השליחה ברקע
  assert.equal(S.mail.inbox.length, n0 + 1, 'נשלח קוד חדש');
  const second = S.mail.codeOf(S.mail.last(email));
  assert.equal((await U.post('/api/activate/verify', { email, code: first })).data.kind, 'superseded', 'הקוד הקודם — ״השתמש בקוד האחרון״');
  // בקשה נוספת מיד — לא נשלח קוד (60 שניות), אבל התשובה זהה
  await U.ok('POST', '/api/activate/code', { email });
  await new Promise(f => setTimeout(f, 100));
  assert.equal(S.mail.inbox.length, n0 + 1);
  const v = await U.ok('POST', '/api/activate/verify', { email, code: second });
  await U.ok('POST', '/api/activate/complete', { ticket: v.ticket, username: 'late.user', password: 'LateUserPass2026' });
  const u = db().prepare("SELECT secondary_admin, partner_id FROM users WHERE username='late.user'").get();
  assert.deepEqual({ ...u }, { secondary_admin: 1, partner_id: null }, 'התפקיד והשיוך — רק מההזמנה שבשרת');
});

test('5. הפעלה מחדש של השרת: ההזמנה, הקוד והקישור נשמרים במסד הקבוע וממשיכים לעבוד', async () => {
  const email = 'restart@test.local';
  await owner.ok('POST', '/api/invites', { email, role: 'viewer', partnerId: 'none' });
  const m = S.mail.last(email), token = S.mail.tokenOf(m), code = S.mail.codeOf(m);
  // שרת שני על אותה תיקיית נתונים (כמו אחרי פריסה או הפעלה מחדש ב-Render)
  const { createApp } = await import('../server/index.js?restart=' + Date.now());
  const app2 = createApp({ dataDir: S.dataDir });
  const srv = http.createServer((q, s) => app2.handle(q, s)); await new Promise(f => srv.listen(0, f));
  const B = client(`http://localhost:${srv.address().port}`, { ip: '10.5.0.1' });
  try {
    const info = await B.ok('GET', `/api/join/${token}`);
    assert.equal(info.codeActive, true);
    const v = await B.ok('POST', `/api/join/${token}/verify`, { code });
    await B.ok('POST', '/api/activate/complete', { ticket: v.ticket, username: 'after.restart', password: 'RestartPass2026' });
  } finally { srv.close(); }
  assert.ok(db().prepare("SELECT 1 FROM users WHERE username='after.restart'").get());
});

test('6. מסך המנהל: קוד חדש, הארכת תוקף, היסטוריית ניסיונות וסיבת כישלון — בלי להציג קוד', async () => {
  const email = 'admin-view@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, name: 'בודקת', role: 'viewer', partnerId: 'none' });
  const m = S.mail.last(email), token = S.mail.tokenOf(m), code = S.mail.codeOf(m);
  const U = client(S.base, { ip: '10.6.0.1' });
  await U.ok('GET', `/api/join/${token}`);
  await U.post(`/api/join/${token}/verify`, { code: code === '111111' ? '222222' : '111111' });
  let v = (await owner.ok('GET', '/api/invites')).find(x => x.id === i.id);
  assert.equal(v.stageIcon, '🟡'); assert.ok(v.lastAttemptAt); assert.equal(v.lastFail, 'קוד שגוי');
  assert.ok(v.leftMs > 47 * 3600e3); assert.equal(v.roleLabel, 'צפייה בלבד'); assert.equal(v.email, email);
  // שליחת קוד חדש מהמנהל: הקוד הקודם בוטל, הקישור נשאר
  db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 30e3, i.id);
  await owner.ok('POST', `/api/invites/${i.id}/code`, {});
  const m2 = S.mail.last(email);
  assert.notEqual(S.mail.codeOf(m2), code);
  assert.match(m2.text, /קיבלתי הזמנה – הפעלת חשבון/); assert.ok(m2.text.includes(S.base), 'כתובת האתר להפעלה בלי קישור');
  assert.equal((await U.get(`/api/join/${token}`)).status, 200, 'הקישור מהמייל הראשון ממשיך לעבוד');
  assert.equal((await U.post(`/api/join/${token}/verify`, { code })).data.kind, 'superseded');
  // הארכת תוקף להזמנה שפגה
  db().prepare('UPDATE invites SET expires_at=? WHERE id=?').run(Date.now() - 1, i.id);
  assert.equal((await U.get(`/api/join/${token}`)).data.kind, 'expired');
  v = await owner.ok('POST', `/api/invites/${i.id}/extend`, {});
  assert.equal(v.status, 'pending'); assert.ok(v.leftMs > 47 * 3600e3);
  assert.equal((await U.get(`/api/join/${token}`)).status, 200);
  // היסטוריה: ניסיונות וקודים, בלי הקודים עצמם
  const h = await owner.ok('GET', `/api/invites/${i.id}/attempts`);
  assert.ok(h.attempts.some(a => a.kind === 'open' && a.ok)); assert.ok(h.attempts.some(a => a.kind === 'verify' && !a.ok));
  assert.ok(h.codes.length >= 2 && h.codes.some(c => c.status === 'superseded'));
  const all = JSON.stringify([h, await owner.ok('GET', '/api/invites')]);
  for (const mm of S.mail.inbox.filter(x => x.to === email)) { assert.ok(!all.includes(S.mail.codeOf(mm))); if (/\/join\//.test(mm.text)) assert.ok(!all.includes(S.mail.tokenOf(mm))); }
  // שותף לא רואה ולא מפעיל את הפעולות האלה
  const partner = client(S.base, { ip: '10.6.0.9' });
  await codeLogin(S, partner, 'osher', 'OsherPass2026');
  for (const u of [`/api/invites/${i.id}/code`, `/api/invites/${i.id}/extend`]) assert.equal((await partner.post(u, {})).status, 403);
  assert.equal((await partner.get(`/api/invites/${i.id}/attempts`)).status, 403);
  // שליחה מחדש: הקישור הקודם ממשיך לעבוד; תיקון כתובת: הקישורים הקודמים בוטלו
  db().prepare('UPDATE invites SET code_at=? WHERE id=?').run(Date.now() - 30e3, i.id);
  await owner.ok('POST', `/api/invites/${i.id}/resend`, {});
  assert.equal((await U.get(`/api/join/${token}`)).status, 200);
  await owner.ok('POST', `/api/invites/${i.id}/edit`, { email: 'fixed@test.local' });
  assert.equal((await U.get(`/api/join/${token}`)).data.kind, 'unknown_link');
  assert.equal(S.mail.last('fixed@test.local').subject, 'הזמנה אישית להצטרפות לחשבון שותפים');
});

test('7. דיווח מסירה מספק הדיוור (Webhook חתום): ״נמסר״ / ״נדחה״; חתימה שגויה נדחית', async () => {
  const secretRaw = crypto.randomBytes(24); process.env.RESEND_WEBHOOK_SECRET = 'whsec_' + secretRaw.toString('base64');
  const email = 'hook@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, role: 'viewer', partnerId: 'none' });
  const mailId = inv(i.id).mail_id;
  const send = async (type, sign = true) => {
    const body = JSON.stringify({ type, data: { email_id: mailId } }), id = 'msg_' + crypto.randomUUID(), ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', sign ? secretRaw : crypto.randomBytes(24)).update(`${id}.${ts}.${body}`).digest('base64');
    const res = await fetch(S.base + '/api/mail/webhook', { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'svix-id': id, 'svix-timestamp': ts, 'svix-signature': 'v1,' + sig } });
    return res.status;
  };
  assert.equal(await send('email.delivered', false), 401);
  assert.equal(inv(i.id).mail_status, 'sent');
  assert.equal(await send('email.delivered'), 200);
  let v = (await owner.ok('GET', '/api/invites')).find(x => x.id === i.id);
  assert.equal(v.mailLabel, 'נמסר');
  assert.equal(await send('email.bounced'), 200);
  v = (await owner.ok('GET', '/api/invites')).find(x => x.id === i.id);
  assert.equal(v.stageIcon, '🟠'); assert.equal(v.stageLabel, 'שליחת המייל נכשלה'); assert.match(v.mailError, /דחתה/);
  delete process.env.RESEND_WEBHOOK_SECRET;
  assert.equal(await send('email.delivered'), 401, 'בלי סוד מוגדר — הנתיב סגור');
});

test('8. ביטול הזמנה: ⚫, הקוד לא עובד גם דרך ״קיבלתי הזמנה״, והודעה מדויקת', async () => {
  const email = 'cancel@test.local';
  const i = await owner.ok('POST', '/api/invites', { email, role: 'viewer', partnerId: 'none' });
  const code = S.mail.codeOf(S.mail.last(email));
  const v = await owner.ok('POST', `/api/invites/${i.id}/revoke`, {});
  assert.equal(v.stageIcon, '⚫');
  const r = await client(S.base, { ip: '10.8.0.1' }).post('/api/activate/verify', { email, code });
  assert.equal(r.status, 410); assert.equal(r.data.kind, 'revoked'); assert.match(r.data.error, /פנה למנהל המערכת/);
});

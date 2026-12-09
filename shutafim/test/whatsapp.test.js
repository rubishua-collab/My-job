// הזמנה בוואטסאפ ואימות בוואטסאפ או בדוא״ל: הפרדה בין ערוץ ההזמנה לערוץ האימות, מעבר אוטומטי לדוא״ל, מדיניות אימות,
// כתובת שהמוזמן מזין בעצמו (אישור מנהל), מניעת השתלטות דרך קישור מועבר, וביטול הקוד הקודם רק אחרי שליחה מוצלחת.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer, client, codeLogin, reauthBy } from './helpers.js';

let S, owner, P = {}, WA;
const db = () => S.app.db;
const inv = (id) => db().prepare('SELECT * FROM invites WHERE id=?').get(id);
const tokenOfShare = (sh) => /\/join\/([A-Za-z0-9_-]+)/.exec(sh.link)[1];
const back61 = (id) => db().prepare('UPDATE invites SET code_at=code_at-61000 WHERE id=?').run(id);
const ACC = { username: 'yossi', password: 'YossiPass2026', name: 'יוסי' };

// שירות WhatsApp Business מדומה (Meta Cloud API): שומר את ההודעות, ואפשר להכשיל אותו
async function fakeWhatsApp() {
  const sent = []; let fail = 0;
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const send = (st, o) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer wa_test') return send(401, { error: { code: 190 } });
    if (fail > 0) { fail--; return send(500, { error: { code: 131000 } }); }
    const m = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    sent.push({ to: m.to, code: m.template.components[0].parameters[0].text, path: req.url, template: m.template.name });
    send(200, { messages: [{ id: 'wamid.' + sent.length }] });
  });
  await new Promise(f => srv.listen(0, f)); srv.unref();
  return { url: `http://localhost:${srv.address().port}`, sent, failNext: (n = 1) => { fail = n; }, close: () => srv.close() };
}
const waOn = () => { process.env.WHATSAPP_API_URL = WA.url; process.env.WHATSAPP_TOKEN = 'wa_test'; process.env.WHATSAPP_PHONE_ID = '1234'; };
const waOff = () => { delete process.env.WHATSAPP_TOKEN; delete process.env.WHATSAPP_PHONE_ID; };

before(async () => {
  S = await startServer(); WA = await fakeWhatsApp();
  owner = client(S.base, { ip: '10.7.0.1' });
  await owner.ok('POST', '/api/setup', { setupCode: 'test-setup-1234', name: 'רובי', email: 'rubi@example.com', phone: '0501111111', password: 'StrongPass123', partnerName: 'שותף ב׳', productName: 'מארז', plannedPrice: 160 });
  await codeLogin(S, owner, 'rubi@example.com', 'StrongPass123');
  await reauthBy(S, owner);
  for (const p of (await owner.ok('GET', '/api/me')).partners) P[p.name] = p.id;
});
after(() => { S.server.close(); S.mail.close(); WA.close(); waOff(); });
beforeEach(async () => { waOff(); await owner.ok('POST', '/api/invites/policy', { policy: 'wa_fallback' }); });

test('1. ברירת מחדל: WhatsApp עם מעבר אוטומטי למייל; הגדרת המדיניות — רק למנהל הראשי', async () => {
  db().prepare("DELETE FROM kv WHERE k='verify_policy'").run();
  const pol = await owner.ok('GET', '/api/invites/policy');
  assert.equal(pol.policy, 'wa_fallback'); assert.equal(pol.options.length, 4); assert.equal(pol.waConfigured, false);
  assert.equal((await owner.post('/api/invites/policy', { policy: 'bogus' })).status, 400);
  const o = await owner.ok('POST', '/api/invites/policy', { policy: 'whatsapp' });
  assert.match(o.note, /בפועל הקוד יישלח בדוא״ל/, 'וואטסאפ לא מוגדר — המנהל מקבל הסבר');
  assert.equal((await client(S.base).get('/api/invites/policy')).status, 401);
});

test('2. הזמנה בוואטסאפ הפרטי של המנהל → הרשמה → קוד במייל (וואטסאפ לא זמין) → חשבון עם ההרשאות שהוגדרו', async () => {
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '052-123 4567', email: 'yossi@test.local', name: 'יוסי', role: 'secondary', partnerId: 'none' });
  assert.equal(i.channel, 'whatsapp'); assert.equal(i.phone, '0521234567'); assert.equal(i.stageLabel, 'ההזמנה הוכנה לשליחה בוואטסאפ');
  assert.match(i.share.waUrl, /^https:\/\/wa\.me\/972521234567\?text=/);
  const text = decodeURIComponent(i.share.waUrl.split('text=')[1]);
  assert.ok(text.includes(i.share.link)); assert.doesNotMatch(text, /\b\d{6}\b/, 'בהודעת הוואטסאפ אין קוד');
  assert.equal(S.mail.inbox.filter(m => m.to === 'yossi@test.local').length, 0, 'הזמנת וואטסאפ לא שולחת מייל עם קוד');
  assert.equal(inv(i.id).code_hash, null, 'עדיין לא נוצר קוד');
  const T = tokenOfShare(i.share), U = client(S.base, { ip: '10.7.1.1' });
  const info = await U.ok('GET', `/api/join/${T}`);
  assert.equal(info.channels.whatsapp, false); assert.equal(info.channels.waReason, 'not_configured'); assert.equal(info.channels.preferred, 'email');
  assert.equal(info.channels.needEmail, false); assert.equal(info.codeActive, false);
  // שלב 1: פרטי החשבון נבדקים לפני שליחת הקוד, בלי לשמור דבר
  assert.equal((await U.post(`/api/join/${T}/check`, { ...ACC, password: '123' })).data.kind, 'password');
  await U.ok('POST', `/api/join/${T}/check`, ACC);
  // שלב 2: בקשת קוד בוואטסאפ — לא זמין, ולכן נשלח מיד לדוא״ל שהמנהל הגדיר
  const sent = await U.ok('POST', `/api/join/${T}/code`, { channel: 'whatsapp' });
  assert.equal(sent.channel, 'email'); assert.equal(sent.fellBack, 'unavailable'); assert.match(sent.message, /נשלח לדוא״ל/);
  const code = S.mail.codeOf(S.mail.last('yossi@test.local'));
  // שלב 3: קוד → חשבון
  const done = await U.ok('POST', `/api/join/${T}/complete`, { ...ACC, code });
  assert.equal(done.me.canWrite, true, 'אדמין משני — כפי שהוגדר בהזמנה');
  const u = db().prepare('SELECT * FROM users WHERE username=?').get('yossi');
  assert.equal(u.email, 'yossi@test.local'); assert.ok(u.email_verified_at); assert.equal(u.phone, '972521234567'); assert.equal(u.partner_id, null);
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === i.id).stageIcon, '🟢');
});

test('3. הזמנה בוואטסאפ בלי כתובת: המוזמן מזין דוא״ל משלו → הקוד לשם → ההרשמה ממתינה לאישור המנהל → אישור → כניסה', async () => {
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0531112222', name: 'דנה', role: 'viewer', partnerId: 'none' });
  const T = tokenOfShare(i.share), U = client(S.base, { ip: '10.7.2.1' });
  const info = await U.ok('GET', `/api/join/${T}`);
  assert.equal(info.channels.needEmail, true); assert.equal(info.emailMasked, null);
  assert.equal((await U.post(`/api/join/${T}/check`, { username: 'dana', password: 'DanaPass2026' })).data.kind, 'need_email');
  assert.equal((await U.post(`/api/join/${T}/check`, { username: 'dana', password: 'DanaPass2026', email: 'rubi@example.com' })).data.kind, 'email_taken');
  await U.ok('POST', `/api/join/${T}/check`, { username: 'dana', password: 'DanaPass2026', email: 'dana@test.local' });
  await U.ok('POST', `/api/join/${T}/code`, { channel: 'email', email: 'Dana@Test.Local' });
  const code = S.mail.codeOf(S.mail.last('dana@test.local'));
  const o = await U.ok('POST', `/api/join/${T}/complete`, { username: 'dana', password: 'DanaPass2026', name: 'דנה', email: 'dana@test.local', code });
  assert.equal(o.awaitingApproval, true); assert.match(o.message, /ממתינה לאישור/);
  assert.equal(db().prepare('SELECT 1 FROM users WHERE username=?').get('dana'), undefined, 'אין חשבון לפני אישור המנהל');
  assert.equal(U.cookie, '', 'אין חיבור לפני האישור');
  // שם המשתמש שמור עד ההחלטה
  const other = await owner.ok('POST', '/api/invites', { email: 'x1@test.local', role: 'viewer', partnerId: 'none' });
  const ot = S.mail.tokenOf(S.mail.last('x1@test.local'));
  assert.equal((await client(S.base).post(`/api/join/${ot}/check`, { username: 'dana', password: 'DanaPass2026' })).data.kind, 'username_taken');
  await owner.ok('POST', `/api/invites/${other.id}/revoke`, {});
  // הקישור מציג ״ממתין לאישור״, ולא אפשר לשלוח קוד נוסף
  assert.equal((await U.ok('GET', `/api/join/${T}`)).awaitingApproval, true);
  assert.equal((await U.post(`/api/join/${T}/code`, { channel: 'email', email: 'evil@test.local' })).data.kind, 'awaiting_approval');
  const v = (await owner.ok('GET', '/api/invites')).find(x => x.id === i.id);
  assert.equal(v.stage, 'approval'); assert.equal(v.stageIcon, '🟣'); assert.equal(v.claimEmail, 'dana@test.local'); assert.equal(v.canApprove, true);
  assert.equal((await client(S.base).post(`/api/invites/${i.id}/approve`, {})).status, 401);
  await owner.ok('POST', `/api/invites/${i.id}/approve`, {});
  assert.match(S.mail.last('dana@test.local').subject, /אושר/);
  const u = db().prepare('SELECT * FROM users WHERE username=?').get('dana');
  assert.equal(u.email, 'dana@test.local'); assert.equal(u.secondary_admin, 0);
  const again = client(S.base, { ip: '10.7.2.2' });
  await codeLogin(S, again, 'dana', 'DanaPass2026');
  assert.equal((await again.ok('GET', '/api/me')).me.username, 'dana');
  assert.equal((await owner.ok('GET', '/api/invites')).find(x => x.id === i.id).stageIcon, '🟢');
});

test('4. מניעת השתלטות: מי שקיבל קישור מועבר לא יכול לקבל קוד לכתובת אחרת, ובקשה לכתובת שלו נדחית על ידי המנהל', async () => {
  // כשהמנהל הגדיר כתובת — הקוד נשלח רק אליה, גם אם המבקש מזין כתובת אחרת
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0541234000', email: 'real@test.local', role: 'viewer', partnerId: 'none' });
  const T = tokenOfShare(i.share), X = client(S.base, { ip: '10.7.3.1' });
  const n = S.mail.inbox.length;
  await X.ok('POST', `/api/join/${T}/code`, { channel: 'email', email: 'attacker@test.local' });
  assert.deepEqual(S.mail.inbox.slice(n).map(m => m.to), ['real@test.local']);
  // כשאין כתובת: הכתובת של המבקש מחייבת אישור; המנהל דוחה → הכול מתאפס
  const j = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0541234001', role: 'secondary', partnerId: 'none' });
  const T2 = tokenOfShare(j.share);
  await X.ok('POST', `/api/join/${T2}/code`, { channel: 'email', email: 'attacker@test.local' });
  const code = S.mail.codeOf(S.mail.last('attacker@test.local'));
  assert.equal((await X.ok('POST', `/api/join/${T2}/complete`, { username: 'attacker', password: 'AttackPass2026', code })).awaitingApproval, true);
  await owner.ok('POST', `/api/invites/${j.id}/reject`, {});
  assert.equal(inv(j.id).pending_user, null); assert.equal(inv(j.id).claim_email, null); assert.equal(inv(j.id).used_at, null);
  assert.equal(db().prepare('SELECT 1 FROM users WHERE username=?').get('attacker'), undefined);
  assert.equal((await X.post(`/api/join/${T2}/complete`, { username: 'attacker', password: 'AttackPass2026', code })).status, 400, 'הקוד הישן לא עובד אחרי הדחייה');
  assert.equal((await owner.post(`/api/invites/${j.id}/approve`, {})).status, 409);
  // הזמנה רגילה בדוא״ל: אין אפשרות לשנות את הכתובת
  await owner.ok('POST', '/api/invites', { email: 'mail1@test.local', role: 'viewer', partnerId: 'none' });
  const t3 = S.mail.tokenOf(S.mail.last('mail1@test.local'));
  back61(db().prepare("SELECT id FROM invites WHERE contact='mail1@test.local'").get().id);
  const m = S.mail.inbox.length;
  await X.ok('POST', `/api/join/${t3}/code`, { channel: 'email', email: 'attacker@test.local' });
  assert.deepEqual(S.mail.inbox.slice(m).map(x => x.to), ['mail1@test.local']);
});

test('5. שירות וואטסאפ מוגדר: קוד בוואטסאפ, ״לא קיבלתי קוד בוואטסאפ – שלח במייל״, והקוד הקודם בוטל רק אחרי שליחה מוצלחת', async () => {
  waOn();
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0551234567', email: 'wa1@test.local', role: 'viewer', partnerId: 'none' });
  const T = tokenOfShare(i.share), U = client(S.base, { ip: '10.7.4.1' });
  const info = await U.ok('GET', `/api/join/${T}`);
  assert.equal(info.channels.whatsapp, true); assert.equal(info.channels.preferred, 'whatsapp'); assert.match(info.channels.phoneMasked, /^\+972 .*567$/);
  const s1 = await U.ok('POST', `/api/join/${T}/code`, {});
  assert.equal(s1.channel, 'whatsapp'); assert.equal(WA.sent.at(-1).to, '972551234567'); assert.equal(WA.sent.at(-1).path, '/1234/messages');
  const waCode = WA.sent.at(-1).code;
  assert.match(waCode, /^\d{6}$/); assert.equal(s1.codeChannel, 'whatsapp');
  // ״לא קיבלתי קוד בוואטסאפ – שלח לי קוד במייל״ — אחרי 60 שניות
  assert.equal((await U.post(`/api/join/${T}/code`, { channel: 'email' })).data.kind, 'cooldown');
  back61(i.id);
  const s2 = await U.ok('POST', `/api/join/${T}/code`, { channel: 'email' });
  assert.equal(s2.channel, 'email');
  const mailCode = S.mail.codeOf(S.mail.last('wa1@test.local'));
  assert.equal((await U.post(`/api/join/${T}/complete`, { username: 'wa1', password: 'WaUserPass2026', code: waCode })).data.kind, 'superseded', 'הקוד מוואטסאפ בוטל אחרי שהמייל נשלח');
  // מעבר חזרה לוואטסאפ שנכשל: הקוד מהמייל נשאר תקף (מדיניות ״בחירה״ — בלי מעבר אוטומטי)
  await owner.ok('POST', '/api/invites/policy', { policy: 'choice' });
  back61(i.id); WA.failNext();
  const f = await U.post(`/api/join/${T}/code`, { channel: 'whatsapp' });
  assert.equal(f.status, 503); assert.equal(f.data.kind, 'wa_failed'); assert.equal(f.data.channels.email, true);
  const done = await U.ok('POST', `/api/join/${T}/complete`, { username: 'wa1', password: 'WaUserPass2026', code: mailCode });
  assert.equal(done.me.stage, 'full');
  const hist = await owner.ok('GET', `/api/invites/${i.id}/attempts`);
  assert.deepEqual(hist.codes.map(c => c.channel), ['email', 'whatsapp']);
  assert.ok(hist.attempts.some(a => a.reason === 'wa_failed'));
  assert.ok(!JSON.stringify(hist).includes(waCode) && !JSON.stringify(hist).includes(mailCode), 'קודים לא נחשפים למנהל');
});

test('6. וואטסאפ נכשל במדיניות ברירת המחדל → הקוד נשלח מיד בדוא״ל; אימות בוואטסאפ מאמת את הטלפון ומאפשר כתובת בלי אישור', async () => {
  waOn();
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0561234567', email: 'fb@test.local', role: 'viewer', partnerId: 'none' });
  const T = tokenOfShare(i.share), U = client(S.base, { ip: '10.7.5.1' });
  WA.failNext();
  const s = await U.ok('POST', `/api/join/${T}/code`, { channel: 'whatsapp' });
  assert.equal(s.channel, 'email'); assert.equal(s.fellBack, 'failed'); assert.match(s.message, /לא הצלחנו לשלוח את הקוד בוואטסאפ/);
  await U.ok('POST', `/api/join/${T}/complete`, { username: 'fbuser', password: 'FbUserPass2026', code: S.mail.codeOf(S.mail.last('fb@test.local')) });
  // הזמנה בלי כתובת + אימות בוואטסאפ: הכתובת שהמוזמן מזין נשמרת בלי אישור (הזהות אומתה בטלפון שהוזמן)
  const j = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0561234568', role: 'viewer', partnerId: 'none' });
  const T2 = tokenOfShare(j.share);
  await U.ok('POST', `/api/join/${T2}/code`, { channel: 'whatsapp' });
  const code = WA.sent.at(-1).code;
  assert.equal((await U.post(`/api/join/${T2}/complete`, { username: 'waonly', password: 'WaOnlyPass2026', code })).data.kind, 'need_email');
  const st = await U.post(`/api/join/${T2}/complete`, { username: 'waonly', password: 'WaOnlyPass2026', code, email: 'waonly@test.local' });
  assert.equal(st.status, 200, JSON.stringify(st.data)); assert.equal(st.data.me.stage, 'full');
  const u = db().prepare('SELECT * FROM users WHERE username=?').get('waonly');
  assert.equal(u.email, 'waonly@test.local'); assert.equal(u.email_verified_at, null, 'הדוא״ל יאומת בכניסה הראשונה בקוד');
  assert.equal(inv(j.id).verified_channel, 'whatsapp');
});

test('7. מדיניות: ״מייל בלבד״ שולח בדוא״ל גם כשמבקשים וואטסאפ; ״וואטסאפ בלבד״ — דוא״ל רק אחרי שקוד בוואטסאפ נשלח', async () => {
  waOn();
  await owner.ok('POST', '/api/invites/policy', { policy: 'email' });
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0571234567', email: 'pol@test.local', role: 'viewer', partnerId: 'none' });
  const T = tokenOfShare(i.share), U = client(S.base, { ip: '10.7.6.1' });
  assert.equal((await U.ok('GET', `/api/join/${T}`)).channels.waReason, 'policy');
  const n = WA.sent.length;
  assert.equal((await U.ok('POST', `/api/join/${T}/code`, { channel: 'whatsapp' })).channel, 'email');
  assert.equal(WA.sent.length, n, 'לא נשלח דבר בוואטסאפ');
  await owner.ok('POST', '/api/invites/policy', { policy: 'whatsapp' });
  const j = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0571234568', email: 'pol2@test.local', role: 'viewer', partnerId: 'none' });
  const T2 = tokenOfShare(j.share);
  assert.equal((await U.ok('GET', `/api/join/${T2}`)).channels.email, false);
  assert.equal((await U.post(`/api/join/${T2}/code`, { channel: 'email' })).data.kind, 'email_unavailable');
  await U.ok('POST', `/api/join/${T2}/code`, {});
  back61(j.id);
  assert.equal((await U.ok('POST', `/api/join/${T2}/code`, { channel: 'email' })).channel, 'email', 'אחרי קוד בוואטסאפ — ״לא קיבלתי קוד״ שולח במייל');
});

test('8. ניהול הזמנת וואטסאפ: שליחה מחדש מכינה קישור נוסף (הקודם עובד), תיקון טלפון מבטל קישורים, ואין קוד בדפדפן המנהל', async () => {
  const i = await owner.ok('POST', '/api/invites', { channel: 'whatsapp', phone: '0581234567', role: 'viewer', partnerId: 'none' });
  const T1 = tokenOfShare(i.share);
  assert.equal((await owner.post(`/api/invites/${i.id}/code`, {})).status, 409, 'אין כתובת — המנהל לא שולח קוד');
  const r = await owner.ok('POST', `/api/invites/${i.id}/resend`, {});
  const T2 = tokenOfShare(r.share);
  assert.notEqual(T1, T2);
  for (const t of [T1, T2]) assert.equal((await client(S.base).get(`/api/join/${t}`)).status, 200);
  const e = await owner.ok('POST', `/api/invites/${i.id}/edit`, { phone: '0581234999' });
  assert.equal(e.phone, '0581234999'); assert.ok(e.share.waUrl.includes('972581234999'));
  for (const t of [T1, T2]) assert.equal((await client(S.base).get(`/api/join/${t}`)).data.kind, 'unknown_link');
  assert.equal((await client(S.base).get(`/api/join/${tokenOfShare(e.share)}`)).status, 200);
  assert.equal((await owner.post('/api/invites', { channel: 'whatsapp', phone: '123', role: 'viewer' })).status, 400);
  const list = JSON.stringify(await owner.ok('GET', '/api/invites'));
  assert.doesNotMatch(list, /code_hash|"code":/);
  assert.equal((await owner.ok('GET', '/api/invites/meta')).policy, 'wa_fallback');
});

// יומן חשבון בוקר — שרת האפליקציה
import http from 'node:http';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bus, db, getDoc, listDocs, putDoc, deleteDoc, once, newId, now, logAudit, kvGet, kvSet, DATA_DIR, touchSaved } from './db.js';
import { Router, parseCookies, readBody, send, serveStatic, SECURITY_HEADERS } from './http.js';
import { login, verifyLogin, startSession, logout, sessionUser, createUser, can, ROLES, hashPassword, publicUser } from './auth.js';
import { listAccounts, filterForUser, search, clientCard, today, loansView, knownCollectors, clientIndex, KIND_NAMES, accTimes } from './data.js';
import { importBackup } from './importer.js';
import { reconcile, metrics, dbCols, dbFiles } from './reconcile.js';
import * as wa from './wa.js';
import { calcMorning, prevMorning, normStatus, collKey, cleanColl, ST_GOT, r2, normName, normTime, normHard, num } from '../public/js/calc.js';
import { normPhone, phoneProblem } from '../public/js/phone.js';
import { dayInfo } from './features/day-expense.js';
import { attachNotes } from './split-notes.js';
import { attachLoanReqs } from './features/loan-flow.js';
import { termsCheck, schedSnap } from '../public/js/loan-renew.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = +process.env.PORT || 8080;
const SECURE = process.env.COOKIE_SECURE !== '0' && !!process.env.PUBLIC_URL?.startsWith('https');
const r = new Router();
const err = (status, message) => Object.assign(new Error(message), { status });
const need = (ok, msg = 'אין לך הרשאה לפעולה הזו') => { if (!ok) throw err(403, msg); };

// ---- כניסה ----
const attempts = new Map();
r.post('/api/login', async (req, res, { body }) => {
  const ip = req.socket.remoteAddress; const a = attempts.get(ip) || { n: 0, t: 0 };
  if (a.n >= 8 && now() - a.t < 10 * 60e3) throw err(429, 'יותר מדי ניסיונות. נסה שוב בעוד כמה דקות');
  const u = verifyLogin(body.username, body.password);
  if (!u) { attempts.set(ip, { n: a.n + 1, t: now() }); throw err(401, 'שם משתמש או סיסמה שגויים'); }
  attempts.delete(ip);
  // בדיקות נוספות אחרי סיסמה נכונה: מכשיר של גובה (devices.js), קוד אימות למנהל (totp.js)
  const cookies = [];
  for (const gate of LOGIN_GATES) {
    const g = gate(u, req, body) || {}; cookies.push(...[].concat(g.cookies || []));
    if (g.block) return send(res, g.status || 403, g.body, cookies.length ? { 'Set-Cookie': cookies } : {});
  }
  const s = startSession(u, req.headers['user-agent']);
  logAudit({ user: s.user, action: 'כניסה' });
  send(res, 200, { user: s.user }, { 'Set-Cookie': [`sid=${s.token}; HttpOnly; Path=/; Max-Age=${s.maxAge}; SameSite=Lax${SECURE ? '; Secure' : ''}`, ...cookies] });
});
r.post('/api/logout', (req, res, { token }) => { logout(token); send(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax' }); });
r.get('/api/me', (req, res, { user }) => ({ user, can: { finance: can.finance(user), sensitive: can.sensitive(user), users: can.users(user), restore: can.restore(user), send: can.send(user), waConfig: can.waConfig(user), addEntry: can.addEntry(user) } }));

// ---- חשבונות ----
r.get('/api/accounts', (req, res, { user, q }) => listAccounts(user, q.get('kind')));
r.get('/api/accounts/:id', (req, res, { user, params }) => {
  let d = getDoc('accounts', params.id); if (!d || d.deleted) throw err(404, 'החשבון לא נמצא');
  // איסוף יום: ״גבייה מיוחדת״ מהפיצול של אותו תאריך (גם לחובות שנשמרו לפני התיקון) — server/features/sp-work.js
  if (d.data.kind === 'work' && featureCtx.spSync && featureCtx.spSync(d.data.date, null, d)) d = getDoc('accounts', params.id);
  const a = filterForUser(user, { id: d.id, ...d.data }); if (!a) throw err(403, 'אין לך הרשאה לחשבון הזה');
  const extra = {};
  if (a.kind === 'morning') { const p = prevMorning(listDocs('accounts').map(x => ({ id: x.id, ...x.data })), a.date, a.id); extra.prev = p; }
  if (a.kind === 'pmonth') { // החודש הקודם של אותו שותף (שרשרת הקרן — בתוך הקו המשותף בלבד)
    const p = listDocs('accounts', { partner: true }).map(x => ({ id: x.id, ...x.data })).filter(x => x.pid === a.pid && x.month < a.month).sort((x, y) => y.month.localeCompare(x.month))[0];
    extra.prev = p ? { id: p.id, date: p.date, month: p.month, final: calcMorning(p).final } : null;
    const ln = featureCtx.pmLine ? featureCtx.pmLine(a.id, d.data) : null; if (ln) extra._line = ln; // ״קרן הקו״ לפי השקעה מקורית (הקו עם צחי)
  }
  if (a.kind === 'work') attachNotes(listDocs, a); // הערות מהפיצול מתחת לשם הלקוח (תמיד מהנוסח העדכני)
  if (can.finance(user)) attachLoanReqs(listDocs, getDoc, a); // בקשות הלוואה שהועברו לתאריך הזה (לתצוגה בלבד)
  if (a.kind === 'split' && can.finance(user)) extra._day = dayInfo(listDocs, a.date); // הוצאות הגובים ו״נגבה בפועל״ מאיסוף היום של אותו תאריך
  if (a.kind === 'split' && can.finance(user)) {
    // שורה שהיא העתק זהה (אותו מזהה שנוצר באפליקציה, אותו שם וסכום) של שורה בחשבון פיצול אחר — הגיעה לכאן בטעות
    const long = (k) => typeof k === 'string' && k.length > 6;
    const others = new Map();
    for (const x of listDocs('accounts')) if (x.id !== a.id && x.data.kind === 'split') for (const r of x.data.records || []) if (r && long(r._k)) others.set(r._k, { date: x.data.date, n: r.n, a: r.a });
    const fx = (a.records || []).filter(r => r && long(r._k) && others.has(r._k) && others.get(r._k).n === r.n && +others.get(r._k).a === +r.a).map(r => ({ _k: r._k, n: r.n, a: r.a, c: r.c, from: others.get(r._k).date }));
    if (fx.length) extra._foreign = fx;
  }
  return { ...a, _version: d.version, _updatedAt: d.updated_at, _updatedBy: d.updated_by, _times: accTimes(d, d.data), ...extra };
});
// ״שמור״ בלי שינוי: מעדכן רק את מועד השמירה (בלי גרסה חדשה, בלי לגעת בנתונים)
r.post('/api/accounts/:id/saved', (req, res, { user, params, body }) => {
  need(can.finance(user) || user.role === 'collector');
  return once(body.opId, user, () => {
    const d = touchSaved('accounts', params.id, user); if (!d) throw err(404, 'החשבון לא נמצא');
    const row = getDoc('accounts', params.id); return { ok: true, times: accTimes(row, row.data) };
  });
});
r.post('/api/accounts', (req, res, { user, body }) => {
  need(can.finance(user));
  return once(body.opId, user, () => {
    const kind = body.kind; if (!KIND_NAMES[kind]) throw err(400, 'סוג חשבון לא מוכר');
    if (kind === 'pmonth') throw err(400, 'חשבון חודשי עם שותף נפתח מהלשונית של השותף');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : new Date().toISOString().slice(0, 10);
    const id = newId('a');
    const base = { kind, date, title: KIND_NAMES[kind] + ' ' + date.split('-').reverse().join('.'), createdAt: now(), v: 1 };
    let doc;
    if (kind === 'morning') {
      // הקרן הקיימת = הקרן הסופית של חשבון הבוקר הקודם (כמו בתוכנה המקורית), כדי שהקרן תירשם פעם אחת בלבד
      const prev = prevMorning(listDocs('accounts').map(x => ({ id: x.id, ...x.data })), date, null);
      doc = { ...base, rows: [], loans: [], courier: 0, keren: prev ? prev.final : 0 };
      doc.finalKeren = calcMorning(doc).final;
    } else if (kind === 'collectors') doc = { ...base, entries: [] };
    else if (kind === 'split') doc = { ...base, records: [], phones: ['סמיילי', 'גובאני', 'שילו'] };
    else doc = { ...base, entries: [], expenses: [] };
    putDoc('accounts', id, doc, { user });
    return { id };
  });
});
r.put('/api/accounts/:id', (req, res, { user, params, body }) => {
  need(can.finance(user));
  return once(body.opId, user, () => {
    const d = body.data; if (!d || !KIND_NAMES[d.kind]) throw err(400, 'נתונים חסרים');
    const keyed = ensureKeys(d); delete keyed._line; delete keyed._stl; // ״קרן הקו״ מחושבת — לא נשמרת בחשבון
    // שיוך לקו נקבע ביצירה ולא משתנה: חשבון של הקו המשותף נשאר שלו (שותף + חודש), וחשבון פרטי לא יכול להפוך לחשבון שותף
    const cur0 = getDoc('accounts', params.id);
    if (cur0 && !cur0.deleted && ((cur0.data.kind === 'pmonth') !== (keyed.kind === 'pmonth'))) throw err(400, 'אי אפשר להעביר חשבון בין הקו הפרטי לקו המשותף');
    if (cur0 && cur0.data.kind === 'pmonth') for (const f of ['pid', 'partner', 'month', 'date', 'title', 'uploads', 'uploadedAt', 'createdAt']) { if (cur0.data[f] !== undefined) keyed[f] = cur0.data[f]; }
    if (keyed.kind === 'pmonth') { if (keyed.ss === '' ) keyed.ss = null; if (keyed.ss != null) { const s = +keyed.ss; if (!isFinite(s) || s < 0 || s > 100) throw err(400, 'יחס המשכורות בין רובי לשותף צריך להיות בין 0 ל־100'); keyed.ss = Math.round(s * 100) / 100; }
      keyed.worker = Math.round((+keyed.worker || 0) * 100) / 100; keyed.workerIn = !!keyed.workerIn; }
    if (keyed.kind === 'pmonth') { const v = +keyed.rp; if (keyed.rp == null || keyed.rp === '' || !isFinite(v) || v < 0 || v > 100) throw err(400, 'בחר יחס בסרגל ״חלוקת הריבית״ לפני שמירת חישוב חדש'); }
    if (keyed.kind === 'morning' || keyed.kind === 'pmonth') keyed.finalKeren = calcMorning(keyed).final;
    if (keyed.kind === 'pmonth' && featureCtx.pmLine) { const ln = featureCtx.pmLine(params.id, keyed); if (ln) keyed.finalKeren = ln.close; }
    keyed.updatedAt = now(); keyed.edits = (keyed.edits || 0) + 1;
    const out = putDoc('accounts', params.id, keyed, { user, baseVersion: body.baseVersion, note: body.note });
    if (keyed.kind === 'pmonth' && featureCtx.pmRecalc) featureCtx.pmRecalc(keyed.pid, user);
    // חודש שומר את האחוזים שלו בלבד — ברירת המחדל של השותף משתנה רק ב״הגדרות השותף״ // יחס המשכורות נשמר גם כברירת מחדל לחודשים הבאים // החודשים שאחריו
    return { id: params.id, version: out.version, times: accTimes(out, out.data) };
  });
});
r.del('/api/accounts/:id', (req, res, { user, params }) => { need(user.role === 'owner', 'רק בעל התוכנה יכול למחוק חשבונות'); deleteDoc('accounts', params.id, { user }); return { ok: true }; });
function ensureKeys(d) {
  for (const f of ['rows', 'entries', 'records', 'expenses', 'loans']) if (Array.isArray(d[f])) d[f].forEach(x => { if (x && typeof x === 'object' && !x._k) x._k = f[0] + newId(); });
  return d;
}

// סימון איסוף / תיקון סימון שגוי. כל שינוי נרשם: מי, מתי, מה היה ומה נהיה. שליחת הודעה לא נוגעת כאן ולא משנה יתרה
r.post('/api/accounts/:id/mark', (req, res, { user, params, body }) => once(body.opId, user, () => {
  const d = getDoc('accounts', params.id); if (!d || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
  const e = (d.data.entries || []).find(x => x._k === body.key); if (!e) throw err(404, 'השורה לא נמצאה');
  if (!can.finance(user)) need(collKey(cleanColl(e.c)) === collKey(user.collector_name), 'אפשר לסמן רק איסופים שלך');
  const before = { s: e.s || '', by: e.by || '', ga: e.ga ?? '', pmt: e.pmt || '', nt: e.nt || '' };
  const fin = can.finance(user), gOf = (x) => x.s === 'נאסף' ? (x.ga != null && x.ga !== '' ? r2(num(x.ga)) : r2(num(x.a))) : 0, g0 = gOf(e);
  if (!fin && e.s === 'נאסף' && featureCtx.collLocked && featureCtx.collLocked(d.id, e)) { // גבייה שהמשרד בדק: ביטול / הקטנה — רק בבקשת תיקון
    const g1 = body.s === 'נאסף' ? (body.ga != null && body.ga !== '' ? r2(num(body.ga)) : r2(num(e.a))) : body.s === undefined ? g0 : 0;
    if (g1 < g0) throw err(409, featureCtx.collLockMsg);
  }
  if (!fin) body.by = ''; // גובה מחובר: ״אסף בפועל״ = הגובה עצמו (השורה שלו) — לא שם של מישהו אחר
  // מניעת דריסה שקטה (״איסוף כללי״): אם נשלח הסכום שנגבה כפי שהיה במסך, והוא השתנה בינתיים (למשל הגובה רשם גבייה חלקית) — לא שומרים
  if (body.base && body.base.g !== undefined) { const g0 = e.s === 'נאסף' ? (e.ga != null && e.ga !== '' ? r2(num(e.ga)) : r2(num(e.a))) : 0;
    if (r2(num(body.base.g)) !== g0) { const x = err(409, `הסכום שנגבה אצל ${e.n} שונה בינתיים ל-${g0.toLocaleString('he-IL')} ₪ (במסך שלך היה ${r2(num(body.base.g)).toLocaleString('he-IL')} ₪). הסימון לא נשמר כדי לא לדרוס — בדוק ושמור שוב.`); x.fields = ['g']; throw x; } }
  const s = ['', 'נאסף', 'לא נאסף', 'לעבור', 'לא ענו'].includes(body.s) ? body.s : before.s;
  e.s = s;
  if (body.by !== undefined) { if (body.by) e.by = String(body.by).trim(); else delete e.by; }
  if (body.ga !== undefined) { if (body.ga === '' || body.ga == null || s !== 'נאסף') delete e.ga; else e.ga = r2(+body.ga || 0); }
  if (body.pmt !== undefined) { if (body.pmt) e.pmt = String(body.pmt); else delete e.pmt; }
  if (body.nt !== undefined) { if (body.nt) e.nt = String(body.nt); else delete e.nt; }
  e.mk = { u: user.name, at: now() };
  const after = { s: e.s || '', by: e.by || '', ga: e.ga ?? '', pmt: e.pmt || '', nt: e.nt || '' };
  d.data.updatedAt = now();
  const out = putDoc('accounts', params.id, d.data, { user, action: before.s && before.s !== s ? 'תיקון סימון איסוף' : 'סימון איסוף', item: e.n + ' (' + body.key + ')', note: body.reason || '' });
  logAudit({ user, action: 'שינוי סטטוס', col: 'accounts', doc_id: params.id, item: body.key, before, after, note: e.n });
  if (!fin && featureCtx.collEv && (before.s !== after.s || String(before.ga) !== String(after.ga))) {
    const g1 = gOf(e), a = r2(num(e.a)), c = cleanColl(e.c), t = now(), Fm = (v) => v.toLocaleString('he-IL') + ' ₪';
    const kind = e.s === 'נאסף' ? (g1 < a ? 'partial' : g1 > a ? 'over' : 'mark') : 'unmark';
    const text = e.s === 'נאסף' ? (g1 === a ? `${c} סימן ״נאסף״: ${Fm(a)}` : `${c} רשם נגבה ${Fm(g1)} מתוך ${Fm(a)}`) : `${c} שינה סטטוס: ${before.s || 'ממתין'} ← ${e.s || 'ממתין'}${g0 ? ` (היה נגבה ${Fm(g0)})` : ''}`;
    featureCtx.collEv({ at: t, work: d.id, date: d.data.date, c, key: e._k, n: e.n || '', kind, before: { s: before.s, g: g0 }, after: { s: e.s || '', g: g1 }, text: text + ' (מתוך התוכנה)', by: user.name });
  }
  return { ok: true, version: out.version, entry: e };
}));
// ״פיצול / תשלום חלקי״ באיסוף יום. כל חוב שנחלק נשמר כחלקים תחת אותו מזהה חוב (dg), כל חלק שורה רגילה:
// תשלום חלקי = חלק ״נאסף״ על שם מי שגבה + החלק הפתוח (היתרה) אצל הגובה שנבחר; פיצול = שני חלקים פתוחים אצל שני גובים.
// כך ״צפוי״ (סכום החלקים) נשאר החוב המקורי ונספר פעם אחת, ו״נגבה״ / ״נשאר״ וחשבון כל גובה מתעדכנים בלי חישוב חדש.
// opId: לחיצה חוזרת על שמירה לא רושמת פעמיים; סכום מעל היתרה הפתוחה נדחה.
r.post('/api/accounts/:id/part', (req, res, { user, params, body }) => {
  return once(body.opId, user, () => {
    const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
    const list = d.data.entries || [];
    const i = list.findIndex(x => x && x._k === body.key); if (i < 0) throw err(404, 'השורה לא נמצאה (אולי נמחקה). רענן את המסך.');
    const e = list[i];
    const mine = collKey(cleanColl(e.c)) === collKey(user.collector_name || '');
    if (!can.finance(user)) need(body.op === 'pay' && mine, 'אפשר לרשום תשלום רק על חלק שלך');
    if (normStatus(e.s) === ST_GOT) throw err(409, 'החלק הזה כבר סומן ״נאסף״. רענן את המסך.');
    const open = r2(num(e.a)), x = r2(num(body.amount));
    if (!(x > 0)) throw err(400, 'הזן סכום גדול מ-0');
    const clean = (v) => { const c = cleanColl(v); if (!c || c === 'לשנות' || c === 'ללא גובה') throw err(400, 'בחר גובה מהרשימה'); return c; };
    const t = now(), dg = e.dg || ('d' + newId()), dgA = e.dgA != null ? e.dgA : open;
    const base = { n: e.n, ...(e.p ? { p: e.p } : {}), ...(e.t ? { t: e.t } : {}), ...(e.h ? { h: e.h } : {}), ...(e.sid ? { sid: e.sid, spl: e.spl } : {}), ...(e.pg ? { pg: e.pg, pp: e.pp } : {}), ...(Array.isArray(e.sn) ? { sn: e.sn } : {}), ...(e.sp ? { sp: 1, spk: e.spk || e._k } : {}), dg, dgA }; // גבייה מיוחדת: החלק החדש נשאר במקטע של אותו לקוח
    let note, added = null;
    if (body.op === 'pay') {
      if (x > open) throw err(400, `הסכום גבוה מהיתרה הפתוחה (${open.toLocaleString('he-IL')} ₪)`);
      const by = can.finance(user) ? clean(body.by) : cleanColl(e.c);
      if (x === open) { // התשלום סוגר את החלק — ״נאסף״ על שם מי שגבה
        e.s = 'נאסף'; e.ga = x; e.by = collKey(by) === collKey(cleanColl(e.c)) ? '@' : by;
        e.mk = { u: user.name, at: t }; note = `${by} גבה ${x} ₪ — נסגר`;
      } else {
        added = { ...base, _k: 'e' + newId(), a: x, c: by, s: 'נאסף', ga: x, by: '@', pay: 1, mk: { u: user.name, at: t } };
        e.a = r2(open - x); e.dg = dg; e.dgA = dgA;
        if (body.rest !== undefined && String(body.rest).trim()) e.c = can.finance(user) ? clean(body.rest) : e.c; // היתרה אצל הגובה שנבחר
        note = `${by} גבה ${x} ₪ · נשאר ${e.a} ₪ אצל ${cleanColl(e.c)}`;
      }
    } else if (body.op === 'split') {
      need(can.finance(user), 'רק בעלים או מנהל יכולים לפצל חוב');
      if (x >= open) throw err(400, `הסכום לגובה הראשון צריך להיות קטן מהיתרה הפתוחה (${open.toLocaleString('he-IL')} ₪)`);
      const c1 = clean(body.c1), c2 = clean(body.c2); if (collKey(c1) === collKey(c2)) throw err(400, 'בחר שני גובים שונים');
      e.a = x; e.c = c1; e.dg = dg; e.dgA = dgA;
      added = { ...base, _k: 'e' + newId(), a: r2(open - x), c: c2 };
      note = `פוצל: ${c1} ${x} ₪ · ${c2} ${added.a} ₪`;
    } else throw err(400, 'פעולה לא מוכרת');
    if (added) list.splice(i + 1, 0, added);
    d.data.entries = list; d.data.updatedAt = t;
    const out = putDoc('accounts', params.id, d.data, { user, action: body.op === 'pay' ? 'תשלום חלקי' : 'פיצול חוב', item: e.n + ' (' + body.key + ')', note });
    if (!can.finance(user) && body.op === 'pay' && featureCtx.collEv) featureCtx.collEv({ at: t, work: d.id, date: d.data.date, c: cleanColl(e.c), key: body.key, n: e.n || '', kind: x === open ? 'mark' : 'partial', before: { a: open }, after: { g: x }, text: `${cleanColl(e.c)} רשם תשלום ${x.toLocaleString('he-IL')} ₪ מתוך ${open.toLocaleString('he-IL')} ₪ (מתוך התוכנה)`, by: user.name });
    logAudit({ user, action: body.op === 'pay' ? 'תשלום חלקי' : 'פיצול חוב', col: 'accounts', doc_id: params.id, item: body.key, after: { amount: x, by: body.by, rest: body.rest, c1: body.c1, c2: body.c2 }, note: e.n + ' · ' + note });
    return { ok: true, version: out.version, entry: e, added, dg };
  });
});
// העברת שורה אחת לגובה אחר (בתוך המסמך, בלי שמירה): שולם חלקית — החלק שנגבה נשאר שורה ״נאסף״ אצל מי שגבה ורק היתרה עוברת;
// נגבה במלואו — נרשם במפורש ״אסף בפועל״ כדי שהכסף יישאר בחשבון שלו. משמש את ״שייך לגובה״ ואת ״העבר את כל הלקוחות״
function assignEntry(d, e, c, user) {
  const before = cleanColl(e.c) || '';
  let added = null, note = (before || 'ללא גובה') + ' ← ' + c;
  const moving = before && collKey(before) !== collKey(c) && normStatus(e.s) === ST_GOT;
  const paid = moving ? r2(e.ga != null && e.ga !== '' ? num(e.ga) : num(e.a)) : 0, due = r2(num(e.a));
  if (moving && paid > 0 && paid < due) {
    // שולם חלקית ואז הועבר: כמו ״תשלום חלקי״ הקיים (dg) — החלק שנגבה נשאר שורה ״נאסף״ אצל מי שגבה, ורק היתרה עוברת לגובה החדש
    const t = now(), dg = e.dg || ('d' + newId()), dgA = e.dgA != null ? e.dgA : due, byP = e.by && e.by !== '@' ? e.by : '@';
    added = { n: e.n, ...(e.p ? { p: e.p } : {}), ...(e.t ? { t: e.t } : {}), ...(e.h ? { h: e.h } : {}), ...(e.sid ? { sid: e.sid, spl: e.spl } : {}), ...(e.pg ? { pg: e.pg, pp: e.pp } : {}), ...(Array.isArray(e.sn) ? { sn: e.sn } : {}),
      dg, dgA, _k: 'e' + newId(), a: paid, c: before, s: 'נאסף', ga: paid, by: byP, pay: 1, mk: e.mk || { u: user.name, at: t } };
    e.a = r2(due - paid); e.s = ''; delete e.ga; delete e.by; delete e.mk; e.dg = dg; e.dgA = dgA;
    const list = d.data.entries; list.splice(list.indexOf(e), 0, added);
    note = `נגבו ${paid} ₪ אצל ${before} (נשאר אצלו) · היתרה ${e.a} ₪ עברה ל${c}`;
  } else if (moving && (!e.by || e.by === '@')) e.by = before; // נגבה במלואו: נרשם במפורש מי אסף בפועל, כדי שהכסף יישאר בחשבון שלו
  e.c = c; e.ca = { u: user.name, at: now() };
  return { added, note, before };
}
// ״שייך לגובה״ / ״העבר לגובה אחר״: משנה רק את הגובה האחראי על השורה (c). ״אסף בפועל״ (by), הסטטוס והסכום שנגבה לא משתנים
r.post('/api/accounts/:id/assign', (req, res, { user, params, body }) => {
  need(can.finance(user), 'רק בעלים או מנהל יכולים לשייך לגובה');
  return once(body.opId, user, () => {
    const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
    const e = (d.data.entries || []).find(x => x && x._k === body.key); if (!e) throw err(404, 'השורה לא נמצאה (אולי נמחקה). רענן את המסך.');
    const c = cleanColl(body.c); if (!c || c === 'לשנות' || c === 'ללא גובה') throw err(400, 'בחר גובה מהרשימה');
    const before = cleanColl(e.c) || '';
    // מהדף הכללי נשלח גם הגובה שהיה במסך (from): אם בינתיים השורה כבר שויכה למישהו אחר — לא מעבירים בשקט
    if (body.from !== undefined && collKey(cleanColl(body.from)) !== collKey(before)) { const x = err(409, `${e.n} כבר משויך ל${before || 'ללא גובה'} (במסך שלך היה ${cleanColl(body.from) || 'ללא גובה'}). רענן ובדוק.`); x.current = { c: before }; throw x; }
    if (body.from !== undefined && collKey(before) === collKey(c)) throw err(400, `${e.n} כבר אצל ${c}`);
    const { added, note } = assignEntry(d, e, c, user);
    d.data.updatedAt = now();
    const out = putDoc('accounts', params.id, d.data, { user, action: 'שיוך לגובה', item: e.n + ' (' + body.key + ')', note });
    logAudit({ user, action: 'שינוי גובה אחראי', col: 'accounts', doc_id: params.id, item: body.key, before: { c: before }, after: { c }, note: e.n });
    return { ok: true, version: out.version, entry: e, ...(added ? { added } : {}) };
  });
});
// עריכה בתוך השורה (״ערוך גבייה״ / לחיצה על שעה או סכום): מעדכן רק את השורה שנבחרה לפי המזהה שלה (_k).
// שדות: שם, טלפון, סכום, שעה, קושי וגובה — אותם שדות שבעריכה הרגילה. הסטטוס, ״אסף בפועל״ והסכום שנגבה לא משתנים כאן.
r.post('/api/accounts/:id/entry', (req, res, { user, params, body }) => {
  need(can.finance(user), 'רק בעלים או מנהל יכולים לערוך גבייה');
  return once(body.opId, user, () => {
    const d = getDoc('accounts', params.id); if (!d || d.deleted || d.data.kind !== 'work') throw err(404, 'רשימת האיסוף לא נמצאה');
    const e = (d.data.entries || []).find(x => x && x._k === body.key); if (!e) throw err(404, 'הגבייה לא נמצאה (אולי נמחקה). רענן את המסך.');
    const set = body.set && typeof body.set === 'object' ? body.set : {};
    const nv = {};
    if ('n' in set) { const v = String(set.n ?? '').replace(/\s+/g, ' ').trim(); if (!v) throw err(400, 'שם הלקוח לא יכול להיות ריק'); nv.n = v; }
    if ('p' in set) nv.p = String(set.p ?? '').trim();
    if ('a' in set) { const raw = String(set.a ?? '').trim(); const v = r2(num(raw)); if (raw === '' || !isFinite(v) || v < 0 || !/\d/.test(raw)) throw err(400, 'הסכום לא מובן. כתוב מספר, למשל 12,000'); nv.a = v; }
    if ('t' in set) { const raw = String(set.t ?? '').trim(); const v = raw ? normTime(raw) : ''; if (raw && !v) throw err(400, 'השעה לא מובנת. בחר שעה, למשל 18:30'); nv.t = v; }
    if ('h' in set) nv.h = normHard(set.h);
    if ('c' in set) nv.c = cleanColl(set.c);
    if ('cn' in set) nv.cn = String(set.cn ?? '').replace(/\r/g, '').trim().slice(0, 500); // ״הערה לגובה״ — לשורה הזו בלבד (לפי המזהה שלה); ריק = נמחקת
    // ״נגבה בפועל״ (g): 0 / ריק — לא נאסף; פחות מהסכום — גבייה חלקית; שווה לסכום — נאסף במלואו
    const gOf = (x) => (x.s === 'נאסף' ? (x.ga != null && x.ga !== '' ? r2(num(x.ga)) : r2(num(x.a))) : 0);
    if ('g' in set) { const raw = String(set.g ?? '').trim(); const v = raw === '' ? 0 : r2(num(raw)); if (!isFinite(v) || v < 0 || (raw !== '' && !/\d/.test(raw))) throw err(400, 'הסכום שנגבה לא מובן. כתוב מספר, למשל 450'); nv.g = v; }
    // מניעת דריסה שקטה: לכל שדה שנשלח — הערך שהיה במסך כשהתחילה העריכה (base). אם בינתיים מישהו אחר (למשל הגובה) שינה
    // את אותו שדה — לא שומרים אותו ומודיעים. שינויים בשדות אחרים נשמרים כרגיל (כל שדה מתעדכן על הגרסה העדכנית של השורה).
    if (body.base && typeof body.base === 'object') {
      const cur = { n: e.n ?? '', p: e.p ?? '', a: String(r2(num(e.a))), t: normTime(e.t) || '', h: e.h ?? '', c: cleanColl(e.c), g: String(gOf(e)), cn: e.cn ?? '' };
      const norm = (k, v) => k === 'a' || k === 'g' ? String(r2(num(v))) : k === 't' ? (normTime(v) || '') : k === 'c' ? cleanColl(v) : String(v ?? '');
      const FN = { n: 'השם', p: 'הטלפון', a: 'הסכום הצפוי', t: 'השעה', h: 'הקושי', c: 'הגובה', g: 'הסכום שנגבה', cn: 'ההערה לגובה' };
      const clash = Object.keys(nv).filter(k => k in body.base && norm(k, body.base[k]) !== norm(k, cur[k]) && norm(k, nv[k]) !== norm(k, cur[k]));
      if (clash.length) { const x = err(409, clash.map(k => `${FN[k]} שונה בינתיים ל-${cur[k] || '—'} (במסך שלך היה ${norm(k, body.base[k]) || '—'})`).join(' · ') + '. השינוי שלך באותו שדה לא נשמר כדי לא לדרוס — בדוק ושמור שוב.'); x.fields = clash; x.current = cur; throw x; }
    }
    const before = {}, after = {};
    if ('g' in nv) {
      const g0 = gOf(e), a1 = 'a' in nv ? nv.a : r2(num(e.a)), g = nv.g; delete nv.g;
      // סכום גבוה מהצפוי = הלקוח שילם יותר (״שולם מעבר למתוכנן״); הסכום הצפוי נשמר בנפרד
      if (g !== g0) { before.g = g0; after.g = g; if (g > 0) { e.s = 'נאסף'; if (g !== a1) e.ga = g; else delete e.ga; } else { if (e.s === 'נאסף') e.s = ''; delete e.ga; } }
    }
    for (const k of Object.keys(nv)) { const old = e[k] ?? ''; if (String(old) !== String(nv[k])) { before[k] = old; after[k] = nv[k]; e[k] = nv[k]; if (nv[k] === '' && k !== 'n') delete e[k]; } }
    if ('a' in after && !('g' in after) && e.ga != null && num(e.ga) === num(e.a)) delete e.ga; // הסכום הצפוי שווה לסכום שנגבה — נגבה במלואו
    if (!Object.keys(after).length) return { ok: true, version: d.version, entry: e, same: true };
    e.ed = { u: user.name, at: now() };
    d.data.updatedAt = now();
    const out = putDoc('accounts', params.id, d.data, { user, action: 'עריכת גבייה', item: e.n + ' (' + body.key + ')' });
    logAudit({ user, action: 'עריכת גבייה', col: 'accounts', doc_id: params.id, item: body.key, before: { ...before, _e: 1 }, after: { ...after, _e: 1 }, note: e.n });
    return { ok: true, version: out.version, entry: e };
  });
});
r.get('/api/accounts/:id/history',(req, res, { user, params }) => {
  // רק שינויים בשורות (לא רישום השמירה הכללי של המסמך, שכולל רק שדות מערכת כמו changedAt)
  const rows = db.prepare("SELECT id,at,user_name,action,item,before,after,note FROM audit WHERE col='accounts' AND doc_id=? AND action IN ('שינוי סטטוס','שינוי גובה אחראי','עריכת גבייה','מחיקת גבייה') ORDER BY id DESC LIMIT 500").all(params.id)
    .filter(x => !/"(changedAt|updatedAt|savedAt)"/.test(x.after || ''));
  if (!can.finance(user)) { const d = getDoc('accounts', params.id); const keys = new Set((d?.data?.entries || []).filter(e => collKey(cleanColl(e.c)) === collKey(user.collector_name)).map(e => e._k)); return rows.filter(x => keys.has(x.item)); }
  return rows;
});

// ---- היום, חיפוש, לקוחות ----
r.get('/api/today', (req, res, { user, q }) => today(user, q.get('date') || new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' })));
r.get('/api/search', (req, res, { user, q }) => search(user, Object.fromEntries(q)));
r.get('/api/clients/:key', (req, res, { user, params }) => { const c = clientCard(user, params.key); if (!c) throw err(404, 'הלקוח לא נמצא'); return c; });
r.get('/api/collectors', () => knownCollectors());

// ---- הלוואות, בקשות, חוזים, קבצים (מידע רגיש) ----
r.get('/api/loans', (req, res, { user }) => { need(can.finance(user)); return loansView(); });
r.get('/api/loan_requests', (req, res, { user }) => { need(can.finance(user)); return listDocs('loan_requests').map(x => ({ id: x.id, version: x.version, ...x.data })); });
r.get('/api/contracts', (req, res, { user }) => {
  need(can.sensitive(user), 'חוזים ותעודות זהות זמינים רק לבעלים ולמנהל');
  const files = db.prepare('SELECT id,name,mime,size,owner_id,field FROM files').all();
  return listDocs('contracts').map(x => ({ id: x.id, status: x.data.status, created: x.data.created, signedAt: x.data.signedAt, sentAt: x.data.sentAt, d: x.data.d, signer: x.data.signer, gs: x.data.gs, idc: x.data.idc, files: files.filter(f => f.owner_id === x.id) }));
});
r.get('/api/files/:id', (req, res, { user, params }) => {
  need(can.sensitive(user), 'קבצים רגישים זמינים רק לבעלים ולמנהל');
  const f = db.prepare('SELECT * FROM files WHERE id=?').get(params.id); if (!f) throw err(404, 'הקובץ לא נמצא');
  logAudit({ user, action: 'צפייה בקובץ רגיש', item: f.name });
  res.writeHead(200, { 'Content-Type': f.mime, 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'Cache-Control': 'private, no-store', ...SECURITY_HEADERS });
  fs.createReadStream(path.join(DATA_DIR, f.path)).pipe(res);
});
r.get('/api/audit', (req, res, { user, q }) => { need(can.finance(user)); return db.prepare('SELECT id,at,user_name,action,col,doc_id,item,note FROM audit ORDER BY id DESC LIMIT ?').all(Math.min(+q.get('limit') || 200, 2000)); });

// ---- גיבוי, ייבוא ודוח התאמה ----
r.get('/api/backup', (req, res, { user }) => {
  need(user.role === 'owner', 'רק בעל התוכנה יכול להוריד גיבוי מלא');
  const cols = {}; for (const x of db.prepare('SELECT col,id,data,version FROM docs WHERE deleted=0').all()) (cols[x.col] ||= []).push({ id: x.id, data: JSON.parse(x.data), version: x.version });
  const files = db.prepare('SELECT * FROM files').all().map(f => ({ sourceId: f.source_id || f.id, source: f.source, owner: (f.owner_col || '') + '/' + (f.owner_id || ''), field: f.field, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, base64: fs.readFileSync(path.join(DATA_DIR, f.path)).toString('base64') }));
  const extra = { audit: db.prepare('SELECT * FROM audit').all(), wa_consent: db.prepare('SELECT * FROM wa_consent').all(), wa_batches: db.prepare('SELECT * FROM wa_batches').all(), wa_messages: db.prepare('SELECT * FROM wa_messages').all(), kv: db.prepare('SELECT * FROM kv').all() };
  logAudit({ user, action: 'הורדת גיבוי מלא' });
  const name = 'yoman-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  send(res, 200, JSON.stringify({ format: 'yoman-app-backup', formatVersion: 1, createdAt: new Date().toISOString(), collections: cols, files, extra }), { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
});
r.post('/api/backup/import', async (req, res, { user, raw, q }) => {
  need(can.restore(user), 'רק בעל התוכנה יכול לייבא גיבוי');
  return importBackup(raw.toString('utf8'), { user, dryRun: q.get('dry') === '1' });
});
r.get('/api/migration', (req, res, { user }) => {
  need(can.finance(user));
  const runs = db.prepare('SELECT id,at,file_sha256,by,report FROM import_runs ORDER BY at').all().map(x => ({ ...x, report: JSON.parse(x.report) }));
  return { runs, current: metrics(dbCols(), dbFiles()) };
});

// ---- משתמשים ----
r.get('/api/users', (req, res, { user }) => { need(can.users(user)); return db.prepare('SELECT * FROM users ORDER BY created_at').all().map(publicUser); });
r.post('/api/users', (req, res, { user, body }) => { need(can.users(user)); const u = createUser(body); logAudit({ user, action: 'יצירת משתמש', item: u.username, note: ROLES[u.role] }); return u; });
r.patch('/api/users/:id', (req, res, { user, params, body }) => {
  need(can.users(user));
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(params.id); if (!u) throw err(404, 'המשתמש לא נמצא');
  if (body.password) { if (String(body.password).length < 8) throw err(400, 'סיסמה של 8 תווים לפחות'); db.prepare('UPDATE users SET pass_hash=? WHERE id=?').run(hashPassword(body.password), u.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); }
  if (body.disabled !== undefined) { if (u.id === user.id) throw err(400, 'אי אפשר לחסום את עצמך'); db.prepare('UPDATE users SET disabled=? WHERE id=?').run(body.disabled ? 1 : 0, u.id); if (body.disabled) db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id); }
  if (body.collector_name !== undefined) db.prepare('UPDATE users SET collector_name=? WHERE id=?').run(body.collector_name || null, u.id);
  if (body.role && ROLES[body.role] && u.id !== user.id) db.prepare('UPDATE users SET role=? WHERE id=?').run(body.role, u.id);
  logAudit({ user, action: 'עדכון משתמש', item: u.username });
  return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id));
});

// ---- וואטסאפ ----
r.get('/api/wa/status', async (req, res, { user }) => { need(can.send(user)); return { ...(await wa.waStatus({ live: true })), sender: await wa.senderInfo(), requireOptIn: kvGet('wa_require_opt_in', true), maps: kvGet('wa_template_maps', {}), vars: wa.VARS }; });
r.post('/api/wa/settings', (req, res, { user, body }) => { need(can.waConfig(user)); if (body.requireOptIn !== undefined) { kvSet('wa_require_opt_in', !!body.requireOptIn); logAudit({ user, action: 'הגדרת חובת הסכמה', note: String(!!body.requireOptIn) }); } return { ok: true }; });
r.post('/api/wa/phone/register', async (req, res, { user, body }) => { need(can.waConfig(user)); const out = await wa.registerPhone(body.pin); logAudit({ user, action: 'רישום המספר העסקי בוואטסאפ' }); return out; });
r.post('/api/wa/webhooks/subscribe', async (req, res, { user }) => { need(can.waConfig(user)); const out = await wa.subscribeWebhooks(); logAudit({ user, action: 'רישום לדיווחי וואטסאפ', note: out.fields.join(',') }); return out; });
r.get('/api/wa/webhooks', async (req, res, { user }) => { need(can.send(user)); try { return await wa.webhookStatus(); } catch (e) { return { error: e.message }; } });
r.post('/api/wa/templates/sync', async (req, res, { user }) => { need(can.send(user)); return { count: await wa.syncTemplates() }; });
r.post('/api/wa/templates', async (req, res, { user, body }) => { need(can.waConfig(user)); return wa.submitTemplate({ ...body, user }); });
r.post('/api/wa/templates/map', (req, res, { user, body }) => { need(can.waConfig(user)); wa.setTemplateOrder(body.name, body.language, body.order || []); return { ok: true }; });
// המספר השולח בפועל (נבדק מול Meta) — מוצג ליד כפתור השליחה
r.get('/api/wa/sender', async (req, res, { user, q }) => { need(can.send(user)); return wa.senderInfo({ fresh: q.get('fresh') === '1' }); });
r.post('/api/wa/sender/expected', (req, res, { user, body }) => { need(can.waConfig(user)); return { expected: wa.setExpectedSender(body.phone, user) }; });
// תיקון מספר ליד שם הלקוח במסך השליחה: נשמר לפי שם הלקוח ומשמש בכל שליחה הבאה (לא משנה שום שורה כספית)
r.post('/api/wa/phone-fix', (req, res, { user, body }) => {
  need(can.send(user));
  const name = normName(body.name); if (!name) throw err(400, 'חסר שם לקוח');
  const raw = String(body.phone || '').trim(); const prob = phoneProblem(raw); if (prob) throw err(400, prob + ' — כתוב נייד, למשל 054-1234567 או ‎+972541234567');
  const map = kvGet('wa_phone_fix', {}); map[name] = normPhone(raw); kvSet('wa_phone_fix', map);
  logAudit({ user, action: 'תיקון טלפון לשליחת וואטסאפ', item: body.name, note: normPhone(raw) });
  return { ok: true, phone: normPhone(raw) };
});
// נמענים: נוסח חופשי (text) — רק ללקוחות שחלון השירות שלהם פתוח; השאר מסומנים מראש ״דורש תבנית מאושרת״
function recipientsFor(body) {
  const out = wa.buildRecipients({ items: resolvePhones(body.items), merge: body.merge !== false, phoneIndex: phoneNames() });
  if (body.text != null) { const win = wa.openWindows(); out.recipients.forEach(x => { x.window = win.has(x.phone); x.preview = wa.renderText(body.text, x.vars); }); }
  return out;
}
r.post('/api/wa/prepare', async (req, res, { user, body }) => {
  need(can.send(user));
  const out = recipientsFor(body);
  const t = body.text == null && body.template ? db.prepare('SELECT * FROM wa_templates WHERE name=? AND language=?').get(body.template, body.language || 'he') : null;
  if (t) { const order = wa.templateOrder(t.name, t.language); out.recipients.forEach(x => { x.preview = wa.renderBody(t.body, order, x.vars); }); out.template = { ...t, order }; }
  if (body.sender) out.sender = await wa.senderInfo();
  return out;
});
function phoneNames() { const I = clientIndex(); return I.byPhone; }
// שורות בלי טלפון (חשבון בוקר / חשבון גובים): המספר נלקח מהיסטוריית הלקוח רק אם יש לו מספר אחד בלבד
function resolvePhones(items) {
  const I = clientIndex();
  const fix = kvGet('wa_phone_fix', {});
  return (items || []).slice(0, 2000).map(it => {
    const f = fix[normName(it.name)];
    if (f && phoneProblem(it.phone)) return { ...it, phone: f, fixed: true }; // מספר שתוקן במסך השליחה
    if (String(it.phone || '').trim()) return it;
    const c = I.byName.get(normName(it.name));
    if (c && c.phones.size === 1) return { ...it, phone: [...c.phones][0], resolved: true };
    return { ...it, phone: '', reasonHint: c && c.phones.size > 1 ? 'ללקוח יש כמה מספרים בהיסטוריה' : '' };
  });
}
r.post('/api/wa/batches', async (req, res, { user, body }) => {
  need(can.send(user));
  if (body.batchId && db.prepare('SELECT 1 FROM wa_batches WHERE id=?').get(String(body.batchId))) return { id: body.batchId, existing: true }; // לחיצה כפולה / ניסיון חוזר
  // בדיקה מראש — לפני שנוצר משלוח: אם המספר השולח הוא מספר בדיקה / לא מחובר / שונה מהמוגדר, עוצרים עם הסבר אחד
  const sender = await wa.senderInfo({ fresh: true });
  if (!sender.ok) { const e = err(409, sender.problems[0]?.text || 'המספר השולח לא מוכן'); e.sender = sender; throw e; }
  const prep = recipientsFor(body);
  const excluded = new Set(body.exclude || []);
  let recips = prep.recipients.filter(x => !x.optOut && !excluded.has(x.phone) && !x.needsOptIn);
  if (body.text != null) recips = recips.filter(x => x.window);
  if (!recips.length) throw err(400, body.text != null ? 'לאף אחד מהלקוחות שנבחרו אין שיחה פתוחה מ-24 השעות האחרונות — שלח בתבנית מאושרת' : 'אין נמענים שאפשר לשלוח אליהם');
  return wa.createBatch({ batchId: body.batchId, template: body.template, language: body.language || 'he', recipients: recips, source: body.source, user, text: body.text != null ? String(body.text) : undefined, sender });
});
r.get('/api/wa/batches', (req, res, { user }) => { need(can.send(user)); return db.prepare('SELECT id FROM wa_batches ORDER BY created_at DESC LIMIT 100').all().map(b => wa.batchSummary(b.id)); });
r.get('/api/wa/batches/:id', (req, res, { user, params }) => {
  need(can.send(user)); const b = wa.batchSummary(params.id); if (!b) throw err(404, 'המשלוח לא נמצא');
  b.messages = db.prepare('SELECT id,phone,client_name,preview,status,error_code,error_text,attempts,updated_at FROM wa_messages WHERE batch_id=? ORDER BY client_name').all(params.id);
  return b;
});
r.post('/api/wa/batches/:id/retry', async (req, res, { user, params, body }) => {
  need(can.send(user));
  const sender = await wa.senderInfo({ fresh: true }); if (!sender.ok) { const e = err(409, sender.problems[0]?.text || 'המספר השולח לא מוכן'); e.sender = sender; throw e; }
  return once(body.opId, user, () => ({ requeued: wa.retryFailed(params.id, user, { unknown: !!body.unknown }) }));
});
r.get('/api/wa/consent', (req, res, { user }) => { need(can.send(user)); return db.prepare('SELECT * FROM wa_consent ORDER BY at DESC').all(); });
r.post('/api/wa/consent', (req, res, { user, body }) => {
  need(can.send(user));
  if (!['opt_in', 'opt_out'].includes(body.status)) throw err(400, 'סטטוס לא תקין');
  if (body.status === 'opt_in' && !String(body.source || '').trim()) throw err(400, 'כדי לתעד הסכמה צריך לכתוב איך התקבלה (למשל: אישר בעל-פה / בחוזה)');
  const phones = (body.phones || []).map(normPhone).filter(Boolean);
  for (const p of phones) wa.setConsent(p, body.status, body.source, body.note, user);
  return { count: phones.length };
});
r.post('/api/wa/phone-owner', (req, res, { user, body }) => {
  need(can.send(user)); const p = normPhone(body.phone); if (!p) throw err(400, 'מספר לא תקין');
  const m = kvGet('phone_owner_ok', {}); if (body.name) m[p] = normName(body.name); else delete m[p]; kvSet('phone_owner_ok', m);
  logAudit({ user, action: 'אישור שיוך מספר ללקוח', item: p, note: body.name || 'בוטל' }); return { ok: true };
});

// Webhook של Meta: אימות + דיווחי מסירה + בקשות הסרה
r.get('/webhooks/whatsapp', (req, res, { q }) => { const c = wa.verifyChallenge(q); if (c == null) return send(res, 403, 'forbidden'); send(res, 200, String(c)); });
r.post('/webhooks/whatsapp', (req, res, { raw }) => {
  if (!wa.verifySignature(raw, req.headers['x-hub-signature-256'])) return send(res, 401, 'bad signature');
  try { wa.handleWebhook(JSON.parse(raw.toString('utf8'))); } catch (e) { console.error('webhook', e); }
  send(res, 200, 'ok');
});

// עדכונים חיים: כשמכשיר אחד שומר, המכשירים האחרים מתעדכנים מיד
r.get('/api/events', (req, res, { user }) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 3000\n\n');
  const on = (e) => res.write('data: ' + JSON.stringify(e) + '\n\n');
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  bus.on('change', on); req.on('close', () => { bus.off('change', on); clearInterval(ping); });
});
// מזהה גרסה: טביעה של קבצי האפליקציה. משתנה רק כשהקוד משתנה, והאפליקציה הפתוחה בטלפון מתרעננת לבד כשהוא משתנה
const BUILD = (() => { const h = createHash('sha256'); const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const fp = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== 'vendor') walk(fp); } else if (/\.(js|css|html)$/.test(f.name)) h.update(f.name).update(fs.readFileSync(fp)); } }; try { walk(ROOT); } catch { h.update(String(Date.now())); } return h.digest('hex').slice(0, 12); })();
r.get('/api/health', () => ({ ok: true, at: new Date().toISOString(), build: BUILD }));

// ---- אוספים כלליים: יכולות נוספות שומרות מסמכים דרך כאן, עם הרשאה לכל אוסף ----
export const COLLECTIONS = {
  loans: { read: can.finance, write: can.finance }, loan_requests: { read: can.finance, write: can.finance },
  clients: { read: can.finance, write: can.finance }, contracts: { read: can.sensitive, write: can.sensitive },
  settings: { read: can.finance, write: can.finance },
};
// בדיקת תנאי הלוואה בשרת (אותה בדיקה כמו במסך): בקשה / הלוואה חדשה או שתנאיה השתנו — ריבית חובה, החזר שמכסה את הריבית, לוח מאוזן עד האגורה.
// מסמך שהתנאים שלו לא השתנו (כולל בקשות והלוואות ישנות) נשמר כמו שהוא. בבקשה — הלוח השמור מחושב מחדש בשרת, כדי שיתאים תמיד לתנאים.
const LOAN_KEYS = ['amount', 'rate', 'type', 'mode', 'payAmt', 'n', 'first', 'date'];
function docCheck(col, data, old) {
  if (col === 'loan_requests') {
    if (data.given || !data.terms) return;
    const same = old && JSON.stringify(old.terms || null) === JSON.stringify(data.terms) && +old.amount === +data.amount;
    if (same) return;
    if (data.terms.auto && !(old && old.terms && old.terms.auto)) throw err(400, 'שיטת החישוב הישנה (החזר + מספר תשלומים) הוחלפה. רענן את האפליקציה ומלא ריבית והחזר קבוע.');
    const C = termsCheck(data.terms, { amount: +data.amount, name: data.name, date: data.terms.date || data.date });
    if (C.err) throw err(400, 'תנאי ההלוואה: ' + C.err);
    data.sched = schedSnap(C.L);
  } else if (col === 'loans') {
    if (old && LOAN_KEYS.every(k => String(old[k] ?? '') === String(data[k] ?? ''))) return;
    if (data.auto && data.payN) return; // הלוואה שנפתחה מבקשה ישנה — הלוח לפי מספר התשלומים שנקבע
    const t = { type: data.type, mode: data.mode, rate: data.rate == null ? '' : String(data.rate), first: data.first || '', ...(data.mode === 'pay' ? { payAmt: data.payAmt } : { n: data.n == null ? '' : String(data.n) }) };
    const C = termsCheck(t, { amount: +data.amount, date: data.date });
    if (C.err) throw err(400, 'תנאי ההלוואה: ' + C.err);
  }
}
const colRule = (col, mode, user) => { const c = COLLECTIONS[col]; if (!c) throw err(404, 'אוסף לא מוכר'); need(c[mode](user)); };
r.get('/api/docs/:col', (req, res, { user, params }) => { colRule(params.col, 'read', user); return listDocs(params.col).map(x => ({ id: x.id, _version: x.version, _updatedAt: x.updated_at, _updatedBy: x.updated_by, ...x.data })); });
r.get('/api/docs/:col/:id', (req, res, { user, params }) => { colRule(params.col, 'read', user); const d = getDoc(params.col, params.id); if (!d || d.deleted) throw err(404, 'לא נמצא'); return { id: d.id, _version: d.version, ...d.data }; });
// מסמכים שרק בעל התוכנה משנה, גם דרך הנתיב הכללי (״ניהול גובים בדף היומי״)
const ownerDoc = (col, id, user) => { if (col === 'settings' && id === 'coll_page') need(user && user.role === 'owner', 'רק בעל התוכנה יכול לנהל את הגובים בדף היומי'); };
r.put('/api/docs/:col/:id', (req, res, { user, params, body }) => { colRule(params.col, 'write', user); ownerDoc(params.col, params.id, user); return once(body.opId, user, () => { const data = { ...body.data }; ['id', '_version', '_updatedAt', '_updatedBy'].forEach(k => delete data[k]); { const o = getDoc(params.col, params.id); docCheck(params.col, data, o && !o.deleted ? o.data : null); } const out = putDoc(params.col, params.id, data, { user, baseVersion: body.baseVersion, note: body.note, action: body.action }); return { id: params.id, version: out.version }; }); });
r.post('/api/docs/:col', (req, res, { user, params, body }) => { colRule(params.col, 'write', user); return once(body.opId, user, () => { const id = body.id || newId(params.col[0].toUpperCase()); ownerDoc(params.col, String(id), user); const data = { ...body.data }; delete data.id; { const o = getDoc(params.col, id); docCheck(params.col, data, o && !o.deleted ? o.data : null); } const out = putDoc(params.col, id, data, { user }); return { id, version: out.version }; }); });
r.del('/api/docs/:col/:id', (req, res, { user, params }) => { colRule(params.col, 'write', user); need(user.role === 'owner', 'רק בעל התוכנה יכול למחוק'); deleteDoc(params.col, params.id, { user }); return { ok: true }; });

// ---- טעינת יכולות נוספות מהתיקייה server/features ----
const GUARDS = [], LOGIN_GATES = []; // בדיקות גישה נוספות לפני כל בקשה (devices.js: כניסת גובים)
export const featureCtx = { assignEntry, guards: GUARDS, loginGates: LOGIN_GATES, SECURE, startSession, r, err, need, can, db, getDoc, listDocs, putDoc, deleteDoc, once, newId, now, logAudit, kvGet, kvSet, DATA_DIR, COLLECTIONS, wa, send, bus };
const FDIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'features');
if (fs.existsSync(FDIR)) for (const f of fs.readdirSync(FDIR).filter(f => f.endsWith('.js')).sort()) {
  const m = await import(path.join(FDIR, f)); if (m.register) await m.register(featureCtx);
}

// ---- שרת ----
const PUBLIC_API = new Set(['/api/login', '/api/health', '/webhooks/whatsapp']);
export const isPublic = (p) => PUBLIC_API.has(p) || p.startsWith('/api/public/');
export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/webhooks/')) {
      const m = r.match(req.method, url.pathname); if (!m) return send(res, 404, { error: 'לא נמצא' });
      const token = parseCookies(req).sid; const user = sessionUser(token);
      if (!user && !isPublic(url.pathname)) return send(res, 401, { error: 'צריך להתחבר' });
      for (const g of GUARDS) { const o = g(req, url, user); if (o) return send(res, o.status || 401, o.body, o.headers || {}); }
      if (req.method !== 'GET' && !url.pathname.startsWith('/webhooks/')) {
        // הגנה מ-CSRF: בקשות שינוי רק מאותו מקור
        const origin = req.headers.origin; if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'מקור לא מורשה' });
      }
      const raw = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req);
      let body = {}; if (raw.length && !url.pathname.startsWith('/webhooks/') && url.pathname !== '/api/backup/import') { try { body = JSON.parse(raw.toString('utf8')); } catch { return send(res, 400, { error: 'בקשה לא תקינה' }); } }
      const out = await m.handler(req, res, { user, token, params: m.params, q: url.searchParams, body, raw });
      if (out !== undefined && !res.headersSent) send(res, 200, out);
      return;
    }
    if (serveStatic(req, res, ROOT, url.pathname)) return;
    serveStatic(req, res, ROOT, '/index.html') || send(res, 404, 'not found');
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'שגיאה בשרת. הפעולה לא נשמרה — אפשר לנסות שוב', current: e.current, ...(e.status && e.extra ? e.extra : {}) });
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // משתמש ראשון: נוצר מהגדרות הסביבה אם אין עדיין משתמשים
  if (!db.prepare('SELECT COUNT(*) n FROM users').get().n && process.env.OWNER_USERNAME && process.env.OWNER_PASSWORD) {
    createUser({ username: process.env.OWNER_USERNAME, name: process.env.OWNER_NAME || 'בעל התוכנה', role: 'owner', password: process.env.OWNER_PASSWORD });
    console.log('נוצר משתמש בעלים:', process.env.OWNER_USERNAME);
  }
  if (process.env.IMPORT_ON_START && fs.existsSync(process.env.IMPORT_ON_START)) {
    const rep = importBackup(fs.readFileSync(process.env.IMPORT_ON_START, 'utf8'), {});
    console.log('ייבוא בהפעלה:', JSON.stringify(Object.fromEntries(Object.entries(rep.cols).map(([k, v]) => [k, v.added + '+/' + v.same + '=']))), 'diffs:', rep.reconcile.diffs.length);
  }
  wa.recoverOnStart();
  server.listen(PORT, () => console.log(`יומן חשבון בוקר פועל על http://localhost:${PORT}`));
}

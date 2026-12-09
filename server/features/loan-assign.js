// בקשות להלוואה ← עובד/גובה שמוסר את הכסף.
// השיוך (asg) נשמר על הבקשה עצמה — אותו מזהה, בלי בקשה חדשה ובלי הלוואה חדשה. לשיוך לבדו אין השפעה כספית:
// הרישום הכספי (״מתן הלוואה״) נעשה רק באישור המסירה (loan-flow.js), לפי מי שמסר ומאיזה כסף.
// כל פעולה נרשמת בהיסטוריה של הבקשה (lh): מי, מתי (שעון ישראל), מאיזה חשבון/עובד לאיזה, סכום ההלוואה וסכום המסירה.
// כל הפעולות כאן — לבעלים ולמנהל בלבד (נבדק בשרת). עובד רואה רק את הבקשות ששויכו אליו (דף הגבייה שלו / /api/loan-req/mine).
import { num, r2, sum, cleanColl, collKey, CHANGE, NOC_SP } from '../../public/js/calc.js';
import { KIND_NAMES } from '../data.js';
import { dstOf, DST, posOf, hpush, mkXfer, LOAN_EXP } from './loan-flow.js';
import { mainWork } from './day-expense.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const todayIL = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
const dmyT = (d) => String(d || '').split('-').reverse().join('.');

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, newId, now, logAudit } = ctx;
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  const reqOf = (id) => { const d = getDoc('loan_requests', String(id || '')); if (!d || d.deleted) throw err(404, 'הבקשה לא נמצאה (אולי נמחקה). רענן את המסך.'); return d; };
  const mgr = (user, what) => need(can.finance(user), 'רק בעלים או מנהל יכולים ' + what);
  const S = () => { const d = getDoc('settings', 'coll'); return (d && d.data) || {}; };
  const isOff = (s, c) => (s.off || []).some(x => collKey(x) === collKey(c));
  const closed = (c, date) => { try { return !!(ctx.betweenIsClosed && ctx.betweenIsClosed(collKey(c), date)); } catch { return false; } };
  const closedWarn = (c, date) => closed(c, date) ? 'שים לב: היום של ' + c + ' ב-' + dmyT(date) + ' כבר נסגר ב״החשבון בינינו״. המסירה תופיע כשינוי אחרי הסגירה.' : '';
  // עובד קיים בלבד (מהרשימה הקיימת של הגובים — אין רשימה נפרדת)
  const worker = (v) => {
    const c = cleanColl(v); if (!c || c === CHANGE || c === NOC_SP) throw err(400, 'בחר עובד/גובה');
    const hit = ctx.collAllNames ? ctx.collAllNames().get(collKey(c)) : c;
    if (!hit) throw err(404, 'העובד ״' + c + '״ לא נמצא ברשימת העובדים והגובים. הוסף אותו קודם.');
    if (isOff(S(), hit)) throw err(409, hit + ' מסומן כלא פעיל. החזר אותו לפעילות ב״גובים״ או בחר עובד אחר.');
    return hit;
  };

  // ---- בוחר העובדים: עובדים וגובים אמיתיים מהרשימה הקיימת, עם תפקיד, טלפון, פעיל ומה יש להם בתאריך העבודה ----
  r.get('/api/loan-req/workers', (req, res, { user, q }) => {
    mgr(user, 'לראות את רשימת העובדים');
    const date = ISO.test(q.get('date') || '') ? q.get('date') : todayIL();
    const s = S(), info = s.info || {}, phones = s.phones || {};
    const W = mainWork(listDocs, date), rows = new Map();
    for (const e of (W && W.data.entries) || []) if (e && e.c) { const k = collKey(cleanColl(e.c)); rows.set(k, (rows.get(k) || 0) + 1); }
    const open = new Map();
    for (const x of listDocs('loan_requests')) { const st = dstOf(x.data); if ((st === 'asg' || st === 'part') && x.data.asg && x.data.asg.c) { const k = collKey(x.data.asg.c); open.set(k, (open.get(k) || 0) + 1); } }
    const names = ctx.collAllNames ? [...ctx.collAllNames().values()] : [];
    return { date, workId: W ? W.id : null, list: names.sort((a, b) => a.localeCompare(b, 'he')).map(c => { const k = collKey(c), I = info[k] || {}; return { name: c, key: k, active: !isOff(s, c), phone: phones[k] || '', role: I.role || '', nick: I.nick || '', email: I.email || '', note: I.note || '', rows: rows.get(k) || 0, open: open.get(k) || 0, closed: closed(c, date) }; }) };
  });

  // ---- ״העבר לעובד/גובה״: שיוך הבקשה לעובד שמוסר. אם נבחר תאריך אחר (או שהבקשה עוד לא הועברה) — הבקשה עוברת לאיסוף היום של התאריך הזה.
  // אם כבר נבחר חשבון יעד באותו תאריך — הוא נשמר, והעובד משויך בתוכו.
  r.post('/api/loan-req/assign', (req, res, { user, body }) => {
    mgr(user, 'להעביר בקשות לעובדים');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), q0 = d.data, st = dstOf(q0);
      if (st === 'done') throw err(409, 'ההלוואה כבר נמסרה ללקוח. שינוי אחרי מסירה — דרך ״תיקון מסירה״.');
      const c = worker(body.c), old = q0.xfer || null, t = now();
      const date = ISO.test(body.date || '') ? body.date : (old && old.date) || todayIL();
      const q = { ...q0, updated: new Date(t).toISOString() };
      let created = false;
      if (!old || old.date !== date) {
        if (q0.given) throw err(409, 'כבר נרשמה מסירה חלקית בתאריך ' + dmyT(old.date) + '. את היתרה אפשר למסור רק באותו תאריך.');
        let W = mainWork(listDocs, date), accId = W && W.id;
        if (!accId) { accId = newId('a'); created = true; putDoc('accounts', accId, { kind: 'work', date, title: KIND_NAMES.work + ' ' + dmyT(date), createdAt: t, v: 1, entries: [], expenses: [] }, { user, action: 'פתיחת איסוף יום לבקשת הלוואה' }); }
        q.xfer = mkXfer('work', accId, date, t, user, old);
      }
      const prevC = q0.asg && q0.asg.c ? q0.asg.c : '';
      if (prevC && collKey(prevC) === collKey(c) && old && old.date === date) return { ok: true, already: true, asg: q0.asg, xfer: q0.xfer, version: d.version };
      q.asg = { c, date, at: t, by: user.name };
      if (q.dst) delete q.dst; // בוטלה / הוחזרה ← שיוך חדש מחזיר לטיפול
      hpush(q, { act: prevC ? 'reasg' : 'asg', at: t, by: user.name, from: old || prevC ? posOf(old, q0.asg) : null, to: posOf(q.xfer, q.asg), loanA: r2(num(q.amount)) });
      const out = putDoc('loan_requests', d.id, q, { user, action: prevC ? 'החלפת עובד לבקשה' : 'העברה לעובד', item: q.name, note: (prevC ? prevC + ' ← ' : '') + c + ' · ' + dmyT(date) });
      logAudit({ user, action: prevC ? 'החלפת עובד לבקשת הלוואה' : 'העברת בקשת הלוואה לעובד', col: 'loan_requests', doc_id: d.id, item: q.name, before: { c: prevC, xfer: old }, after: { c, xfer: q.xfer } });
      return { ok: true, asg: q.asg, xfer: q.xfer, version: out.version, created, warn: closedWarn(c, date) };
    }));
  });

  // ---- ביטול שיוך לעובד (הבקשה נשארת בחשבון שנבחר, חוזרת ל״ממתינה למסירה״) ----
  r.post('/api/loan-req/unassign', (req, res, { user, body }) => {
    mgr(user, 'לבטל שיוך');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), q0 = d.data;
      if (!q0.asg) return { ok: true, already: true, version: d.version };
      if (q0.given) throw err(409, 'כבר נרשמה מסירה — אי אפשר לבטל את השיוך. אפשר להחליף עובד ליתרה.');
      const t = now(), q = { ...q0, updated: new Date(t).toISOString() }; delete q.asg;
      hpush(q, { act: 'unasg', at: t, by: user.name, from: posOf(q0.xfer, q0.asg), to: posOf(q0.xfer, null), loanA: r2(num(q.amount)) });
      const out = putDoc('loan_requests', d.id, q, { user, action: 'ביטול שיוך לעובד', item: q.name, note: q0.asg.c });
      return { ok: true, version: out.version };
    }));
  });

  // ---- ״בטל העברה אחרונה״ (undo — רק את ההעברה שבוצעה עכשיו: לפי זמן ההעברה) / ״בטל העברה״ (cancel — הבקשה חוזרת להיות לא מועברת) ----
  r.post('/api/loan-req/unxfer', (req, res, { user, body }) => {
    mgr(user, 'לבטל העברות');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), q0 = d.data, X = q0.xfer;
      if (!X) return { ok: true, already: true, version: d.version };
      if (q0.given) throw err(409, 'ההלוואה כבר נמסרה (או נמסרה חלקית) — אי אפשר לבטל את ההעברה. תיקון — דרך ״תיקון מסירה״.');
      const undo = body.mode === 'undo';
      if (undo && body.at && +body.at !== +X.at) throw err(409, 'הבקשה הועברה שוב בינתיים — אין מה לבטל. רענן את המסך.');
      const t = now(), q = { ...q0, updated: new Date(t).toISOString() }, H = X.hist || [];
      if (undo && H.length) {
        const p = H[H.length - 1], kind = p.kind || 'split';
        let A = p.accId ? getDoc('accounts', p.accId) : null; if (A && (A.deleted || A.data.kind !== kind || A.data.date !== p.date)) A = null;
        q.xfer = { kind, accId: A ? A.id : p.accId, date: p.date, at: p.at, by: p.by || X.by, ...(kind === 'split' ? { splitId: A ? A.id : p.accId } : {}), ...(kind === 'work' ? { workId: A ? A.id : p.accId } : {}), hist: H.slice(0, -1) };
        if (q.asg && q.asg.date !== p.date) q.asg = { ...q.asg, date: p.date };
      } else { delete q.xfer; delete q.asg; }
      hpush(q, { act: undo ? 'undo' : 'unxfer', at: t, by: user.name, from: posOf(X, q0.asg), to: q.xfer ? posOf(q.xfer, q.asg) : null, loanA: r2(num(q.amount)) });
      const out = putDoc('loan_requests', d.id, q, { user, action: undo ? 'ביטול העברה אחרונה' : 'ביטול העברה', item: q.name, note: KIND_NAMES[X.kind || 'split'] + ' ' + dmyT(X.date) + (q.xfer ? ' ← ' + KIND_NAMES[q.xfer.kind] + ' ' + dmyT(q.xfer.date) : '') });
      return { ok: true, xfer: q.xfer || null, asg: q.asg || null, version: out.version };
    }));
  });

  // ---- סטטוס: בוטלה / הוחזרה למנהל / חזרה ל״ממתינה למסירה״ (רק לפני מסירה) ----
  r.post('/api/loan-req/status', (req, res, { user, body }) => {
    mgr(user, 'לשנות סטטוס');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), q0 = d.data, st = String(body.st || '');
      if (!['cancel', 'ret', 'wait'].includes(st)) throw err(400, 'סטטוס לא מוכר');
      if (q0.given) throw err(409, 'כבר נרשמה מסירה — אי אפשר לשנות את הסטטוס. תיקון — דרך ״תיקון מסירה״.');
      const was = dstOf(q0), t = now(), q = { ...q0, updated: new Date(t).toISOString() };
      if (st === 'wait') delete q.dst; else q.dst = st;
      const note = String(body.note || '').trim().slice(0, 300);
      hpush(q, { act: 'st', at: t, by: user.name, st, was, note, from: posOf(q0.xfer, q0.asg), to: posOf(q0.xfer, q.asg), loanA: r2(num(q.amount)) });
      const out = putDoc('loan_requests', d.id, q, { user, action: 'סטטוס בקשה: ' + (st === 'wait' ? DST.wait : DST[st]), item: q.name, note });
      return { ok: true, dst: dstOf(q), version: out.version };
    }));
  });

  // ---- תיקון מסירה שאושרה (מנהל בלבד, עם סיבה): סכום / מי מסר. ההוצאה הקיימת מתעדכנת במקום (לא נמחקת, לא נוספת שנייה);
  // ההלוואה עצמה (קרן, לוח, תנאים) לא משתנה ----
  r.post('/api/loan-req/give-fix', (req, res, { user, body }) => {
    mgr(user, 'לתקן מסירה שאושרה');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), q0 = d.data, G = q0.given;
      if (!G) throw err(409, 'אין מסירה מאושרת לתקן');
      const reason = String(body.reason || '').trim().slice(0, 300); if (!reason) throw err(400, 'כתוב את סיבת התיקון');
      const parts = (G.parts || [{ a: r2(num(G.a)), c: G.c, at: G.at, t: G.t, by: G.by, src: 'worker', xk: G.xk || null, workId: G.workId }]).map(p => ({ ...p }));
      const i = +body.i || 0, p = parts[i]; if (!p) throw err(404, 'המסירה לא נמצאה');
      const hand = r2(num(G.hand != null ? G.hand : G.a)), others = r2(sum(parts.filter((_, j) => j !== i).map(x => num(x.a))));
      const a = body.a === undefined || body.a === '' ? num(p.a) : r2(num(body.a));
      if (!(a > 0)) throw err(400, 'סכום המסירה חייב להיות גדול מ-0');
      if (a > r2(hand - others) + 0.005) throw err(400, 'הסכום גדול מהסכום למסירה ללקוח (' + r2(hand - others).toLocaleString('he-IL') + ' ₪)');
      const c = body.c ? worker(body.c) : p.c, t = now();
      if (p.xk) {
        for (const A of listDocs('accounts')) {
          if (A.data.kind === 'work' && (A.data.expenses || []).some(x => x && x._k === p.xk)) putDoc('accounts', A.id, { ...A.data, expenses: A.data.expenses.map(x => x && x._k === p.xk ? { ...x, a, c, fixAt: t, fixBy: user.name } : x), updatedAt: t }, { user, action: 'תיקון מסירת הלוואה', item: c + ' · ' + q0.name, note: p.a + ' ← ' + a + ' ₪ · ' + reason });
          if (A.data.kind === 'collectors' && (A.data.entries || []).some(x => x && x.xk === p.xk)) putDoc('accounts', A.id, { ...A.data, entries: A.data.entries.map(x => x && x.xk === p.xk ? { ...x, a, c } : x), updatedAt: t }, { user, action: 'תיקון מסירת הלוואה', item: c + ' · ' + q0.name, note: reason });
        }
      }
      const was = { a: p.a, c: p.c };
      parts[i] = { ...p, a, c, fix: ((p.fix && Array.isArray(p.fix) ? p.fix : []).concat([{ at: t, by: user.name, reason, was }])).slice(-20) };
      const tot = r2(sum(parts.map(x => num(x.a)))), left = r2(hand - tot);
      const given = { ...G, parts, a: tot, left: left > 0.005 ? left : 0, hand, ...(i === 0 ? { c } : {}) };
      const q = { ...q0, given, updated: new Date(t).toISOString() };
      hpush(q, { act: 'fix', at: t, by: user.name, from: { ...posOf(q0.xfer, null), c: was.c }, to: { ...posOf(q0.xfer, null), c }, loanA: r2(num(G.loanA)), a, was: was.a, note: reason });
      const out = putDoc('loan_requests', d.id, q, { user, action: 'תיקון מסירת הלוואה', item: q0.name, note: was.c + ' ' + was.a + ' ← ' + c + ' ' + a + ' · ' + reason });
      logAudit({ user, action: 'תיקון מסירת הלוואה', col: 'loan_requests', doc_id: d.id, item: q0.name, before: was, after: { a, c }, note: reason });
      return { ok: true, given, version: out.version };
    }));
  });

  // ---- היסטוריית ההעברות של בקשה (מנהל בלבד) ----
  r.get('/api/loan-req/hist', (req, res, { user, q }) => {
    mgr(user, 'לראות היסטוריית העברות');
    const d = reqOf(q.get('id'));
    return { id: d.id, name: d.data.name, list: (d.data.lh || []).slice().reverse() };
  });

  // ---- ״הלוואות למסירה״ של עובד: רק הבקשות ששויכו אליו ועוד לא נמסרו במלואן ----
  const mine = (ck, date) => listDocs('loan_requests').filter(x => { const Q = x.data, st = dstOf(Q); return (st === 'asg' || st === 'part') && Q.asg && collKey(Q.asg.c) === ck && (!date || !Q.asg.date || Q.asg.date <= date); })
    .map(x => { const Q = x.data, G = Q.given; return { id: x.id, name: Q.name || '', phone: Q.phone || '', date: Q.asg.date || (Q.xfer && Q.xfer.date) || '', st: dstOf(Q), stName: DST[dstOf(Q)], amount: r2(num(Q.amount)), left: G ? r2(num(G.left)) : null, given: G ? r2(num(G.a)) : 0, note: String(Q.note || '').slice(0, 300) }; })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  ctx.loansToGive = (c, date) => mine(collKey(c), date);
  r.get('/api/loan-req/mine', (req, res, { user }) => {
    if (can.finance(user)) return [];
    need(user.role === 'collector' && user.collector_name, 'אין לך הרשאה');
    return mine(collKey(user.collector_name), todayIL());
  });
  ctx.LOAN_EXP = LOAN_EXP;
}

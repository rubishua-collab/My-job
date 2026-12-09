// בקשות להלוואה ← פיצול ← איסוף יום.
// ״העבר ללשונית פיצול״: הבקשה מקושרת לפיצול ולאיסוף היום של תאריך העבודה (xfer). היא לא נכתבת לתוך השורות של
// הפיצול או של האיסוף, ולכן לא נספרת בגביות ובהוצאות — שני המסכים מציגים אותה מתוך הבקשה עצמה (_lreq).
// ״אשר שההלוואה ניתנה ללקוח״: באותה טרנזקציה — סימון המסירה בבקשה (given) והוצאה אחת ״מתן הלוואה״ על שם הגובה,
// באיסוף היום ובחשבון הגובים (עותק מקושר xk), כמו ״הוסף הוצאה״. מזהה ההוצאה נגזר ממזהה הבקשה (xL + מזהה),
// כך שלחיצה כפולה, ניסיון חוזר אחרי ניתוק או פתיחה משני מכשירים לא יוצרים הוצאה נוספת.
import { num, r2, sum, cleanColl, CHANGE, NOC_SP } from '../../public/js/calc.js';
import { loanOwe, renewCalc, termsFrom, solveRate, loanFromTerms } from '../../public/js/loan-renew.js';
import { lnSchedule } from '../../public/js/calc.js';
import { mainWork } from './day-expense.js';
import { KIND_NAMES } from '../data.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const hhmmIL = (t) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
const dmyT = (d) => String(d).split('-').reverse().join('.');
export const LOAN_EXP = 'מתן הלוואה';
export const expKey = (reqId) => 'xL' + reqId;

// מה שמוצג בפיצול ובאיסוף היום (לתצוגה בלבד — לא נשמר בחשבון)
let LOANS = () => []; // נקבע ב-register (getDoc) — לחישוב יתרת ההלוואה הקודמת בחידוש
const view = (x) => { const R = renewCalc({ ...x.data, id: x.id }, LOANS); return { id: x.id, name: x.data.name, amount: r2(num(x.data.amount)), date: x.data.date || '', note: x.data.note || '', phone: x.data.phone || '', chk: x.data.chk ?? '', lk: x.data.lk || 'new', prevLoan: x.data.prevLoan || '', offset: R.offset, hand: R.hand, xfer: x.data.xfer, given: x.data.given || null, asg: x.data.asg || null, dst: dstOf(x.data) }; };
export const chkOk = (v) => /^\d+$/.test(String(v ?? '').trim()) && +v >= 1 && +v <= 999;
// לאיזו לשונית הבקשה שובצה (xfer.kind; בקשה ישנה בלי kind = פיצול). הבקשה מוצגת רק בלשונית שנבחרה (בחשבון שנבחר, או בחשבון העדכני של אותו סוג ותאריך אם הוא נמחק).
// אחרי אישור המסירה, איסוף היום שבו נרשמה הוצאת ״מתן הלוואה״ מציג אותה גם (המסירה והרישום הכספי שם).
export function attachLoanReqs(listDocs, getDoc, a) {
  if (!a || !KIND_NAMES[a.kind]) return;
  const all = listDocs('loan_requests').filter(x => x.data && x.data.xfer);
  const lrs = a.kind === 'work' ? new Set((a.expenses || []).map(x => x && x.lr).filter(Boolean)) : new Set();
  const out = all.filter(x => {
    const X = x.data.xfer;
    if (a.kind === 'work' && (lrs.has(x.id) || (x.data.given && x.data.given.workId === a.id))) return true;
    const kind = X.kind || 'split', acc = X.accId || (kind === 'split' ? X.splitId : null); // בקשה ישנה בלי kind = ״הועברה לפיצול״
    if (kind !== a.kind) return false;
    return acc === a.id || (X.date === a.date && !liveDoc(getDoc, acc, a.kind, a.date) && isNewest(listDocs, a));
  });
  a._lreq = out.map(view).sort((p, q) => String(p.xfer.at || '').localeCompare(String(q.xfer.at || '')));
}
function liveDoc(getDoc, id, kind, date) { const d = id ? getDoc('accounts', id) : null; return !!(d && !d.deleted && d.data.kind === kind && d.data.date === date); }
const newestOf = (listDocs, kind, date) => kind === 'work' ? mainWork(listDocs, date) : listDocs('accounts').filter(x => x.data.kind === kind && x.data.date === date).sort((p, q) => (q.data.updatedAt || q.data.createdAt || 0) - (p.data.updatedAt || p.data.createdAt || 0))[0] || null;
const newestSplit = (listDocs, date) => newestOf(listDocs, 'split', date);
const isNewest = (listDocs, a) => { const s = newestOf(listDocs, a.kind, a.date); return !!s && s.id === a.id; };

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, newId, now, logAudit } = ctx;
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  LOANS = (id) => { const d = getDoc('loans', String(id || '')); return d && !d.deleted ? { id: d.id, ...d.data } : null; };
  const reqOf = (id) => { const d = getDoc('loan_requests', String(id || '')); if (!d || d.deleted) throw err(404, 'הבקשה לא נמצאה (אולי נמחקה). רענן את המסך.'); return d; };

  // הלשוניות שאפשר לשבץ אליהן בקשה — בשמות שמופיעים בתוכנה (KIND_NAMES), כך שהרשימה מתעדכנת עם התוכנה
  r.get('/api/loan-req/targets', (req, res, { user }) => { need(can.finance(user)); return Object.entries(KIND_NAMES).map(([kind, name]) => ({ kind, name })); });

  // ״העבר ללשונית״ / ״שנה לשונית״: שיבוץ הבקשה לחשבון ולתאריך שנבחרו. שינוי יעד מעביר את אותה בקשה (שדה אחד) — אין כפילות.
  // חשבון שנבחר במפורש (accId) — רק הוא; אם הוא נמחק או שונה, הפעולה נעצרת (לא בוחרים חשבון אחר במקומו).
  // השיוך לעובד (asg) נשמר; הסטטוס לא משתנה; הרישום הכספי רק באישור המסירה.
  r.post('/api/loan-req/xfer', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים להעביר בקשות');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id), old = d.data.xfer || null;
      const kind = body.kind ? String(body.kind) : (old ? null : 'split');
      if (!kind) return { ok: true, already: true, xfer: old, version: d.version }; // קריאה ישנה בלי לשונית לבקשה שכבר הועברה
      if (!KIND_NAMES[kind]) throw err(400, 'לשונית לא מוכרת');
      const date = ISO.test(body.date || '') ? body.date : (old && old.date) || null; if (!date) throw err(400, 'בחר תאריך עבודה');
      let A = body.accId ? getDoc('accounts', String(body.accId)) : null;
      if (body.accId && (!A || A.deleted || A.data.kind !== kind || A.data.date !== date)) throw err(409, 'החשבון שנבחר כבר לא קיים או שהשתנה. רענן את הרשימה ובחר שוב.');
      if (!A && !body.newAcc) A = newestOf(listDocs, kind, date);
      if (old && old.kind === kind && old.date === date && A && old.accId === A.id) return { ok: true, already: true, xfer: old, version: d.version, name: KIND_NAMES[kind] };
      const t = now(); let accId = A && A.id;
      if (!accId) {
        if (kind === 'morning' || kind === 'pmonth') throw err(400, 'אין עדיין ' + KIND_NAMES[kind] + ' לתאריך ' + dmyT(date) + '. פתח אותו קודם, ואז העבר.');
        accId = newId('a');
        const base = { kind, date, title: KIND_NAMES[kind] + ' ' + dmyT(date), createdAt: t, v: 1 };
        putDoc('accounts', accId, kind === 'split' ? { ...base, records: [], phones: ['סמיילי', 'גובאני', 'שילו'] } : kind === 'work' ? { ...base, entries: [], expenses: [] } : { ...base, entries: [] }, { user, action: 'פתיחת ' + KIND_NAMES[kind] + ' לבקשת הלוואה' });
      }
      const xfer = mkXfer(kind, accId, date, t, user, old);
      const q = { ...d.data, xfer, updated: new Date(t).toISOString() };
      if (q.asg && q.asg.date !== date) q.asg = { ...q.asg, date };
      hpush(q, { act: old ? 'move' : 'xfer', at: t, by: user.name, from: old ? posOf(old, d.data.asg) : null, to: posOf(xfer, q.asg), loanA: r2(num(q.amount)) });
      const out = putDoc('loan_requests', d.id, q, { user, action: old ? 'שינוי לשונית לבקשה' : 'העברה ללשונית', item: d.data.name, note: (old ? (KIND_NAMES[old.kind || 'split'] + ' ' + dmyT(old.date) + ' ← ') : '') + KIND_NAMES[kind] + ' · ' + dmyT(date) });
      return { ok: true, xfer, asg: q.asg || null, version: out.version, name: KIND_NAMES[kind], moved: !!old, created: !A };
    }));
  });

  // ״אשר שההלוואה ניתנה ללקוח״ — מסירה מלאה או חלקית. כל מסירה = הוצאה אחת ״מתן הלוואה״ על שם העובד שמסר (מזהה קבוע לפי הבקשה ומספר המסירה),
  // כך שלחיצה כפולה / ניסיון חוזר לא רושמים פעמיים. כסף שהמנהל מסר ישירות (src=mgr) — לא נרשם כהוצאה של העובד ולא מנוכה ממנו.
  // ההלוואה עצמה (קרן, לוח, תנאים) נפתחת פעם אחת, במסירה הראשונה, לפי התנאים שבבקשה — כמו קודם.
  r.post('/api/loan-req/give', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לאשר מסירה');
    return tx(() => once(body.opId, user, () => {
      const d = reqOf(body.id); const q = d.data;
      if (!q.xfer) throw err(409, 'הבקשה עוד לא הועברה לחשבון');
      const st0 = dstOf(q);
      if (st0 === 'cancel' || st0 === 'ret') throw err(409, 'הבקשה ' + DST[st0] + ' — אי אפשר לאשר מסירה. החזר אותה ל״ממתינה למסירה״ קודם.');
      const G0 = q.given || null;
      if (G0 && !(num(G0.left) > 0.005)) return { ok: true, already: true, given: G0, version: d.version }; // כבר נמסרה במלואה — אין הוצאה נוספת
      // מספר השיקים חובה לסגירת הבקשה: מהשדה שנשלח עם האישור, אחרת מה שכבר שמור בבקשה. בלי מספר תקין — לא נרשם כלום
      const chk = body.chk !== undefined && String(body.chk).trim() !== '' ? String(body.chk).trim() : String(q.chk ?? '').trim();
      if (!chkOk(chk)) { const e = err(400, 'כדי לסגור את הבקשה, יש להזין לכמה שיקים חולקה ההלוואה'); e.field = 'chk'; throw e; }
      const c = cleanColl(body.c || (q.asg && q.asg.c) || ''); if (!c || c === CHANGE || c === NOC_SP) throw err(400, 'בחר איזה עובד/גובה מסר את הכסף');
      const src = body.src === 'mgr' ? 'mgr' : 'worker', note = String(body.note || '').trim().slice(0, 300);
      const loanA = G0 ? r2(num(G0.loanA)) : r2(num(q.amount)); if (!(loanA > 0)) throw err(400, 'אין סכום הלוואה בבקשה');
      // חידוש: יתרת החוב של ההלוואה הקודמת (לפי התשלומים ששולמו בפועל) מקוזזת; ללקוח נמסר ההפרש. במסירה נוספת — לפי מה שנקבע במסירה הראשונה
      const R = G0 ? null : renewCalc({ ...q, id: d.id }, LOANS);
      if (R && R.err) throw err(400, R.err);
      const hand = G0 ? r2(num(G0.hand != null ? G0.hand : G0.a)) : R.hand, offset = G0 ? num(G0.offset) : R.offset;
      const parts0 = G0 ? (G0.parts || [{ a: r2(num(G0.a)), c: G0.c, at: G0.at, t: G0.t, by: G0.by, src: 'worker', xk: G0.xk || null, workId: G0.workId }]) : [];
      const rem = r2(hand - sum(parts0.map(p => num(p.a))));
      const raw = body.a, a = raw === undefined || raw === null || String(raw).trim() === '' ? rem : r2(num(raw));
      if (rem > 0 && !(a > 0)) throw err(400, 'הזן כמה נמסר ללקוח בפועל');
      if (a > rem + 0.005) throw err(400, 'הסכום שנמסר (' + a.toLocaleString('he-IL') + ' ₪) גדול מהיתרה למסירה (' + rem.toLocaleString('he-IL') + ' ₪)');
      const date = q.xfer.date, t = now(), hh = hhmmIL(t), idx = parts0.length, xk = idx ? expKey(d.id) + '-' + (idx + 1) : expKey(d.id);
      const n = LOAN_EXP + ' — ' + String(q.name || '').trim() + (idx || a < rem - 0.005 ? ' (מסירה ' + (idx + 1) + ')' : '');
      let W = G0 && G0.workId ? getDoc('accounts', G0.workId) : (q.xfer.workId ? getDoc('accounts', q.xfer.workId) : null);
      if (W && (W.deleted || W.data.kind !== 'work' || W.data.date !== date)) W = null;
      if (!W) W = mainWork(listDocs, date);
      let workId = W && W.id;
      const paysWorker = a > 0 && src === 'worker';
      const x = { _k: xk, n, a, c, t: hh, at: t, by: user.name, lr: d.id, lk: LOAN_EXP, ...(note ? { lnote: note } : {}) };
      if (!paysWorker) { /* חידוש שכל הסכום שלו מקוזז, או כסף שהמנהל מסר בעצמו — אין כסף שיוצא מהעובד, אין הוצאה */ }
      else if (W) {
        if (!(W.data.expenses || []).some(e => e && e._k === xk)) {
          const data = { ...W.data, expenses: (W.data.expenses || []).concat([x]), updatedAt: t };
          putDoc('accounts', W.id, data, { user, action: 'מתן הלוואה', item: c + ' · ' + q.name, note: a + ' ₪' });
        }
      } else {
        workId = newId('a');
        putDoc('accounts', workId, { kind: 'work', date, title: 'איסוף יום ' + dmyT(date), createdAt: t, v: 1, entries: [], expenses: [x] }, { user, action: 'מתן הלוואה', item: c + ' · ' + q.name });
      }
      const newLoanId = 'LR' + d.id;
      if (!G0) {
        // ההלוואה החדשה (מזהה לפי הבקשה — לחיצה חוזרת לא יוצרת שנייה): הסכום שנרשם, ותנאי ההחזר מהפירוט (״750 כפול 10״) או ממספר השיקים
        if (!getDoc('loans', newLoanId)) {
          // לפי הלוח ששמרת בבקשה (אותם תנאים ותאריכים → אותו לוח); בלי לוח שמור — מהפירוט / ממספר השיקים
          const LT = q.terms ? loanFromTerms(q.terms, { amount: loanA, name: String(q.name || '').trim(), phone: q.phone || '', date: q.terms.date || date }) : null;
          const T = LT && !isNaN(LT.rate) && lnSchedule(LT) ? null : termsFrom(q, loanA);
          const base = LT && !T ? { ...LT } : { name: String(q.name || '').trim(), phone: q.phone || '', amount: loanA, rate: T.rate, n: T.n, type: 'month', date, mode: 'n', ...(T.need ? { needTerms: 1 } : {}) };
          const L = { ...base, paid: {}, created: new Date(t).toISOString(), fromReq: d.id, ...(R.prev ? { renewOf: R.prev.id, offsetIn: offset } : {}), note: q.note || '' };
          putDoc('loans', newLoanId, L, { user, action: R.prev ? 'הלוואה חדשה (חידוש)' : 'הלוואה חדשה', item: L.name, note: loanA + ' ₪' });
        }
        // ההלוואה הקודמת: היתרה ״קוזזה בחידוש״ — כל תשלום פתוח מסומן כסגור, כדי שלא יישאר לגבייה
        if (R.prev) {
          const P = getDoc('loans', R.prev.id), L = { ...P.data };
          if (!(L.offsetBy && L.offsetBy.req === d.id)) {
            const paid = { ...(L.paid || {}) }, hist = Array.isArray(L.hist) ? L.hist.slice() : [], day = date, now2 = new Date(t).toISOString();
            for (const row of R.rows) { paid[row.i] = day; hist.push({ t: 'offset', i: row.i, a: row.left, d: day, at: now2, n: 'קוזזה בחידוש', req: d.id }); }
            L.paid = paid; L.hist = hist.slice(-500); L.offsetBy = { req: d.id, newLoan: newLoanId, a: offset, at: t, by: user.name };
            putDoc('loans', P.id, L, { user, action: 'קיזוז בחידוש', item: L.name, note: offset + ' ₪ קוזזו בהלוואה ' + newLoanId });
          }
        }
      }
      // אותה הוצאה בחשבון הגובים של התאריך (אם יש) — עותק מקושר, כמו ״הוסף הוצאה״
      const C = collsOf(date);
      if (paysWorker && C && !(C.data.entries || []).some(e => e && e.xk === xk)) {
        putDoc('accounts', C.id, { ...C.data, entries: (C.data.entries || []).concat([{ k: 'e', n, a, c, t: hh, xk }]), updatedAt: t }, { user, action: 'מתן הלוואה', item: c + ' · ' + q.name, note: a + ' ₪' });
      }
      const part = { a, c, at: t, t: hh, by: user.name, src, xk: paysWorker ? xk : null, workId: paysWorker ? workId : null, ...(note ? { note } : {}) };
      const parts = parts0.concat([part]), tot = r2(sum(parts.map(p => num(p.a)))), left = r2(hand - tot);
      const first = G0 || { c, at: t, t: hh, by: user.name, xk: paysWorker ? xk : null, workId };
      const given = { ...first, a: tot, loanA, offset, hand, left: left > 0.005 ? left : 0, parts, newLoan: newLoanId, ...((G0 && G0.prevLoan) || (R && R.prev) ? { prevLoan: (G0 && G0.prevLoan) || R.prev.id } : {}), ...(first.workId ? {} : { workId }) };
      const q2 = { ...q, chk: +chk, given, updated: new Date(t).toISOString() };
      if (q2.dst) delete q2.dst;
      hpush(q2, { act: left > 0.005 ? 'part' : 'give', at: t, by: user.name, to: posOf(q.xfer, { c }), loanA, a, src, note, left: given.left });
      const out = putDoc('loan_requests', d.id, q2, { user, action: left > 0.005 ? 'מסירה חלקית של הלוואה' : 'אישור מסירת הלוואה', item: q.name, note: c + ' · ' + a + ' ₪' + (src === 'mgr' ? ' (מהמנהל)' : '') });
      logAudit({ user, action: 'מתן הלוואה', col: 'loan_requests', doc_id: d.id, item: q.name, after: part, note: c });
      return { ok: true, given, part, chk: +chk, workId, version: out.version };
    }));
  });
  const collsOf = (date) => listDocs('accounts').filter(z => z.data.kind === 'collectors' && z.data.date === date).sort((p, o) => (o.data.updatedAt || o.data.createdAt || 0) - (p.data.updatedAt || p.data.createdAt || 0))[0] || null;
  ctx.lrq = { tx, reqOf, collsOf, newestOf: (k, d) => newestOf(listDocs, k, d) };
}

// ---- עזרים משותפים (גם ל-loan-assign.js) ----
export const DST = { wait: 'ממתינה למסירה', asg: 'הועברה לעובד', done: 'נמסרה ללקוח', part: 'מסירה חלקית', cancel: 'בוטלה', ret: 'הוחזרה למנהל' };
export function dstOf(q) {
  if (q.given) return num(q.given.left) > 0.005 ? 'part' : 'done';
  if (q.dst === 'cancel' || q.dst === 'ret') return q.dst;
  return q.asg && q.asg.c ? 'asg' : 'wait';
}
export const posOf = (x, asg) => x ? { kind: x.kind || 'split', accId: x.accId || x.splitId || null, date: x.date || '', c: (asg && asg.c) || '' } : { kind: '', accId: null, date: '', c: (asg && asg.c) || '' };
export function hpush(q, e) { q.lh = (Array.isArray(q.lh) ? q.lh : []).concat([e]).slice(-300); }
export function mkXfer(kind, accId, date, t, user, old) {
  return { kind, accId, date, at: t, by: user.name, ...(kind === 'split' ? { splitId: accId } : {}), ...(kind === 'work' ? { workId: accId } : (old && old.workId && old.date === date ? { workId: old.workId } : {})),
    hist: ((old && old.hist) || []).concat(old ? [{ kind: old.kind || 'split', accId: old.accId || old.splitId || null, date: old.date, at: old.at, by: old.by || '' }] : []).slice(-20) };
}

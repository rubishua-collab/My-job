// ״חשבון חודשי עם שותף״: קו נוסף שמתחשבנים בו פעם בחודש. כל חשבון הוא ״חשבון בוקר״ רגיל (אותם שדות וחישובים)
// מסוג 'pmonth', ששייך לשותף ולחודש מרגע היצירה. חשבון אחד בלבד לכל שותף וחודש — העלאה נוספת לאותו חודש מעדכנת אותו
// (מחליפה את השורות, לא מוסיפה), אחרי שהמנהל ראה את השינויים ואישר. הנתונים לא נכנסים לשום רשימה או סיכום של הקו הפרטי.
import { putHooks } from '../db.js';
import { calcMorning, mRp, num, r2 } from '../../public/js/calc.js';

const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const monthHe = (ym) => { const m = /^(\d{4})-(\d{2})$/.exec(ym || ''); return m ? MONTHS[+m[2] - 1] + ' ' + m[1] : ''; };
const okMonth = (ym) => /^(\d{4})-(0[1-9]|1[0-2])$/.test(String(ym || '')) && +ym.slice(0, 4) >= 2000 && +ym.slice(0, 4) <= 2100;
const pct = (v) => { const n = +String(v ?? '').replace(',', '.'); return String(v ?? '').trim() !== '' && isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null; };
const cleanRows = (rows) => (Array.isArray(rows) ? rows : []).map(r => ({ n: String(r && r.n || '').trim().slice(0, 120), i: r2(num(r && r.i)), p: r2(num(r && r.p)) })).filter(r => r.n || r.i || r.p).slice(0, 5000);

export async function register(ctx) {
  const { r, err, need, can, getDoc, listDocs, putDoc, once, newId, now } = ctx;
  const partners = () => listDocs('partners').map(x => ({ id: x.id, version: x.version, ...x.data }));
  const months = (pid) => listDocs('accounts', { partner: true }).filter(x => x.data.pid === pid);
  const titleOf = (name, ym) => `חשבון עם ${name} · ${monthHe(ym)}`;
  const summary = (x) => { const a = x.data, c = calcMorning(a); return { id: x.id, version: x.version, month: a.month, label: monthHe(a.month), title: a.title, final: c.final, interest: c.interest, principal: c.principal, rows: (a.rows || []).length, rp: mRp(a), updatedAt: a.changedAt || a.updatedAt || x.updated_at, uploadedAt: a.uploadedAt || null, file: (a.uploads || []).slice(-1)[0]?.file || '' }; };

  // השותפים + אחוזי החלוקה שהוגדרו לקו המשותף
  r.get('/api/partners', (req, res, { user }) => {
    need(can.finance(user));
    return partners().map(p => { const M = months(p.id).map(summary).sort((x, y) => y.month.localeCompare(x.month)); return { id: p.id, name: p.name, rp: p.rp ?? null, count: M.length, last: M[0] || null }; }).sort((x, y) => x.name.localeCompare(y.name, 'he'));
  });
  r.post('/api/partners', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const name = String(body.name || '').trim().slice(0, 60); const rp = body.rp == null || body.rp === '' ? null : pct(body.rp);
      if (body.rp != null && body.rp !== '' && rp == null) throw err(400, 'אחוז לא תקין (0 עד 100)');
      if (body.id) { // עדכון אחוזים לשותף קיים
        const d = getDoc('partners', body.id); if (!d || d.deleted) throw err(404, 'השותף לא נמצא');
        putDoc('partners', body.id, { ...d.data, rp }, { user, note: 'אחוזי חלוקה לקו המשותף' }); return { id: body.id, name: d.data.name, rp };
      }
      if (!name) throw err(400, 'כתוב את שם השותף');
      const ex = partners().find(p => p.name.replace(/\s+/g, ' ') === name.replace(/\s+/g, ' '));
      if (ex) { if (rp != null && ex.rp == null) putDoc('partners', ex.id, { name: ex.name, rp, createdAt: ex.createdAt }, { user }); return { id: ex.id, name: ex.name, rp: ex.rp ?? rp, existed: true }; }
      const id = newId('P'); putDoc('partners', id, { name, rp, createdAt: now() }, { user, action: 'שותף חדש' }); return { id, name, rp };
    });
  });

  // ההיסטוריה של שותף: חודש אחד לכל חשבון, מהחדש לישן
  r.get('/api/pmonths', (req, res, { user, q }) => {
    need(can.finance(user));
    const pid = q.get('p') || ''; const M = months(pid).map(summary).sort((x, y) => y.month.localeCompare(x.month));
    return { items: M, total: { final: r2(M.reduce((s, x) => s + x.final, 0)), interest: r2(M.reduce((s, x) => s + x.interest, 0)), principal: r2(M.reduce((s, x) => s + x.principal, 0)) } };
  });

  // חשבון חודשי חדש (ריק, או מקובץ). חשבון שכבר קיים לאותו שותף וחודש — 409 עם המזהה שלו; עדכון רק עם replace + baseVersion
  r.post('/api/pmonths', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const P = getDoc('partners', body.pid); if (!P || P.deleted) throw err(400, 'בחר שותף');
      if (!okMonth(body.month)) throw err(400, 'בחר חודש ושנה לחשבון');
      const ym = body.month, fromFile = Array.isArray(body.rows);
      let rp = P.data.rp; const rpIn = body.rp == null || body.rp === '' ? null : pct(body.rp);
      if (rp == null) { if (rpIn == null) throw err(400, 'עוד לא הוגדרו אחוזי חלוקה לקו המשותף — הזן אותם'); rp = rpIn; putDoc('partners', P.id, { ...P.data, rp }, { user, note: 'אחוזי חלוקה לקו המשותף' }); }
      const upload = fromFile ? { at: now(), file: String(body.file || '').slice(0, 200), by: user.name || '', rows: cleanRows(body.rows).length, detected: okMonth(body.detected) ? body.detected : null } : null;
      const ex = months(P.id).find(x => x.data.month === ym);
      if (ex) {
        if (!body.replace || body.replace !== ex.id) { const e = err(409, `החשבון של ${monthHe(ym)} עם ${P.data.name} כבר קיים`); e.current = ex.version; e.extra = { exists: ex.id }; throw e; }
        if (!fromFile) throw err(400, 'אין שורות לעדכון');
        const data = { ...ex.data, rows: cleanRows(body.rows).map(x => ({ ...x, _k: 'r' + newId() })), uploads: (ex.data.uploads || []).concat([upload]).slice(-30), uploadedAt: upload.at, updatedAt: now(), edits: (ex.data.edits || 0) + 1 };
        data.finalKeren = calcMorning(data).final;
        const out = putDoc('accounts', ex.id, data, { user, baseVersion: body.baseVersion, action: 'עדכון מקובץ', note: `${monthHe(ym)} · ${upload.file}` });
        return { id: ex.id, updated: true, version: out.version };
      }
      // הקרן הקיימת = הקרן הסופית של החודש הקודם של אותו שותף (שרשרת בתוך הקו המשותף בלבד)
      const prev = months(P.id).map(x => ({ id: x.id, ...x.data })).filter(x => x.month < ym).sort((x, y) => y.month.localeCompare(x.month))[0];
      const id = newId('a');
      const doc = { kind: 'pmonth', pid: P.id, partner: P.data.name, month: ym, date: ym + '-01', title: titleOf(P.data.name, ym), createdAt: now(), v: 1,
        rows: fromFile ? cleanRows(body.rows).map(x => ({ ...x, _k: 'r' + newId() })) : [], loans: [], courier: 0, keren: prev ? calcMorning(prev).final : 0, rp,
        uploads: upload ? [upload] : [], uploadedAt: upload ? upload.at : null };
      doc.finalKeren = calcMorning(doc).final;
      putDoc('accounts', id, doc, { user, action: fromFile ? 'חשבון חודשי מקובץ' : 'חשבון חודשי חדש' });
      return { id, created: true };
    });
  });

  // שינוי אחוזי החלוקה בתוך חשבון של השותף — נשמר גם כאחוזים של הקו המשותף (לחודשים הבאים)
  putHooks.push((col, id, before, after, user) => {
    if (col !== 'accounts' || !after || after.kind !== 'pmonth' || !before || before.rp === after.rp || after.rp == null) return;
    try { const P = getDoc('partners', after.pid); if (P && !P.deleted && P.data.rp !== after.rp) putDoc('partners', P.id, { ...P.data, rp: after.rp }, { user, note: 'אחוזי חלוקה לקו המשותף' }); } catch (e) { console.error('partner rp', e); }
  });
}

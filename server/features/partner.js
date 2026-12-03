// ״חשבון חודשי עם שותף״: קו נוסף שמתחשבנים בו פעם בחודש. כל חשבון הוא ״חשבון בוקר״ רגיל (אותם שדות וחישובים)
// מסוג 'pmonth', ששייך לשותף ולחודש מרגע היצירה. חשבון אחד בלבד לכל שותף וחודש — העלאה נוספת לאותו חודש מעדכנת אותו
// (מחליפה את השורות, לא מוסיפה), אחרי שהמנהל ראה את השינויים ואישר. הנתונים לא נכנסים לשום רשימה או סיכום של הקו הפרטי.
import { calcMorning, mRp, num, r2, pLineChain } from '../../public/js/calc.js';
// הקו המשותף עם צחי: השקעה מקורית 200,000 ₪ (כפי שבעל התוכנה ביקש) — ״קרן הקו״ מחושבת לפי השקעה + הפרשות חודשיות, בלי החזרי הקרן
const INVEST_LINES = { 'צחי': 200000 };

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
  // ״קרן הקו״ לשותף שהוגדרה לו השקעה מקורית: שרשרת החודשים (כל חודש עם האחוז השמור שלו), מחושבת מחדש מהמקור בכל קריאה
  const invOf = (pid) => { const P = getDoc('partners', pid); return P && !P.deleted && P.data.inv && +P.data.inv.amount > 0 ? P.data.inv : null; };
  const chainFor = (pid, over) => { const inv = invOf(pid); if (!inv) return null; const L = months(pid).map(x => ({ id: x.id, ...(over && over.id === x.id ? over.data : x.data) })); if (over && !L.some(a => a.id === over.id)) L.push({ id: over.id, ...over.data }); return { inv, map: pLineChain(L, inv) }; };
  const lineOf = (id, data) => { const pid = data && data.pid; if (!pid) return null; const ch = chainFor(pid, { id, data }); if (!ch) return null; const c = ch.map.get(id); if (!c) return null;
    const L = [...ch.map.entries()]; const i = L.findIndex(([k]) => k === id); const P = getDoc('partners', pid); return { inv: r2(ch.inv.amount), ssDef: P && P.data.ss != null ? P.data.ss : null, open: c.open, close: c.close, growth: c.growth, first: c.first, needOpen: c.needOpen, prevId: i > 0 ? L[i - 1][0] : null }; };
  ctx.pmLine = (id, data) => lineOf(id, data);
  // אחרי שינוי בחודש (ריבית, אחוז, משלוחים) — יתרות הפתיחה והסגירה של החודשים שאחריו מתעדכנות לפי הסדר
  const recalc = (pid, user) => { const ch = chainFor(pid); if (!ch) return; for (const x of months(pid).sort((a, b) => a.data.month.localeCompare(b.data.month))) { const c = ch.map.get(x.id); if (c && x.data.finalKeren !== c.close) putDoc('accounts', x.id, { ...x.data, finalKeren: c.close }, { user, action: 'עדכון קרן הקו', note: 'חישוב מחדש אחרי שינוי בחודש קודם' }); } };
  ctx.pmRecalc = recalc;
  // יחס המשכורות (האחוז של רובי מתוך יתרת הריבית): נשמר בחודש, וגם אצל השותף כנקודת פתיחה לחודשים הבאים
  ctx.pmSs = (pid, ss, user) => { const d = getDoc('partners', pid); if (d && !d.deleted && d.data.ss !== ss) putDoc('partners', pid, { ...d.data, ss }, { user, note: `יחס משכורות: רובי ${ss}%` }); };
  const summary = (x, ch) => { const a = x.data, c = ch ? ch.map.get(x.id) : calcMorning(a); return { id: x.id, version: x.version, month: a.month, label: monthHe(a.month), title: a.title, final: c.final, interest: c.interest, principal: c.principal, rows: (a.rows || []).length, rp: mRp(a), line: ch ? { open: c.open, growth: c.growth, close: c.close, line: c.line, courier: c.courier, needOpen: c.needOpen } : null, updatedAt: a.changedAt || a.updatedAt || x.updated_at, uploadedAt: a.uploadedAt || null, file: (a.uploads || []).slice(-1)[0]?.file || '' }; };

  // השותפים + אחוזי החלוקה שהוגדרו לקו המשותף
  r.get('/api/partners', (req, res, { user }) => {
    need(can.finance(user));
    return partners().map(p => { const ch = chainFor(p.id); const M = months(p.id).map(x => summary(x, ch)).sort((x, y) => y.month.localeCompare(x.month)); return { id: p.id, name: p.name, rp: p.rp ?? null, inv: p.inv || null, ss: p.ss ?? null, count: M.length, last: M[0] || null }; }).sort((x, y) => x.name.localeCompare(y.name, 'he'));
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
      if (ex) { if (rp != null && ex.rp == null) { const d = getDoc('partners', ex.id); putDoc('partners', ex.id, { ...d.data, rp }, { user }); } return { id: ex.id, name: ex.name, rp: ex.rp ?? rp, existed: true }; }
      const id = newId('P'); const inv = INVEST_LINES[name] ? { amount: INVEST_LINES[name] } : undefined;
      putDoc('partners', id, { name, rp, createdAt: now(), ...(inv ? { inv } : {}) }, { user, action: 'שותף חדש' }); return { id, name, rp };
    });
  });

  // השקעה מקורית בקו (ברירת מחדל לצחי — 200,000 ₪) ואישור קרן הפתיחה של החודש הראשון כשבחשבון הישן רשומה ״קרן קיימת״ אחרת
  for (const p of partners()) if (INVEST_LINES[p.name] && !p.inv) { const d = getDoc('partners', p.id); putDoc('partners', p.id, { ...d.data, inv: { amount: INVEST_LINES[p.name] } }, { user: { id: 'system', name: 'מערכת' }, note: 'השקעה מקורית בקו המשותף' }); }
  // אושר ע״י בעל התוכנה (3.12.2026): קרן הפתיחה של נובמבר 2026 בקו עם צחי = 211,371 ₪ — השקעה 200,000 + גידול מהריבית 11,371 מהחודש הקודם
  for (const p of partners()) if (p.name === 'צחי' && p.inv && !p.inv.open) { const nov = months(p.id).find(x => x.data.month === '2026-11');
    const first = months(p.id).map(x => x.data.month).sort()[0];
    if (nov && first === '2026-11' && r2(num(nov.data.keren)) === 211371) { const d = getDoc('partners', p.id); const SYS = { id: 'system', name: 'מערכת' };
      putDoc('partners', p.id, { ...d.data, inv: { ...d.data.inv, open: { month: '2026-11', amount: 211371, at: now(), by: 'אישור בעל התוכנה: 200,000 השקעה + 11,371 גידול מהריבית' } } }, { user: SYS, note: 'קרן פתיחה לנובמבר 2026: 211,371' });
      recalc(p.id, SYS); } }
  // יחס המשכורות בין רובי לשותף: בלי יחס שמור — חצי־חצי (באישור בעל התוכנה), גם בחודשים שכבר שמורים
  for (const p of partners()) if (p.inv) { const SYS = { id: 'system', name: 'מערכת' };
    if (p.ss == null) { const d = getDoc('partners', p.id); putDoc('partners', p.id, { ...d.data, ss: 50 }, { user: SYS, note: 'יחס משכורות ברירת מחדל: חצי־חצי' }); }
    for (const x of months(p.id)) if (x.data.ss == null) putDoc('accounts', x.id, { ...x.data, ss: 50 }, { user: SYS, action: 'יחס משכורות', note: 'ברירת מחדל: חצי־חצי' }); }
  r.post('/api/partners/open', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const d = getDoc('partners', body.id); if (!d || d.deleted || !d.data.inv) throw err(404, 'לא הוגדרה השקעה מקורית לקו הזה');
      const amount = r2(num(body.amount)); if (!(amount > 0)) throw err(400, 'קרן פתיחה לא תקינה');
      if (!okMonth(body.month)) throw err(400, 'חודש לא תקין');
      putDoc('partners', d.id, { ...d.data, inv: { ...d.data.inv, open: { month: body.month, amount, at: now(), by: user.name || '' } } }, { user, note: `קרן פתיחה ל${monthHe(body.month)}: ${amount}` });
      // מעדכנים את ״קרן הקו בסוף החודש״ השמורה בכל החודשים לפי הסדר
      recalc(d.id, user);
      return { ok: true };
    });
  });

  // ההיסטוריה של שותף: חודש אחד לכל חשבון, מהחדש לישן
  r.get('/api/pmonths', (req, res, { user, q }) => {
    need(can.finance(user));
    const pid = q.get('p') || ''; const ch = chainFor(pid); const M = months(pid).map(x => summary(x, ch)).sort((x, y) => y.month.localeCompare(x.month));
    const total = { final: r2(M.reduce((s, x) => s + x.final, 0)), interest: r2(M.reduce((s, x) => s + x.interest, 0)), principal: r2(M.reduce((s, x) => s + x.principal, 0)) };
    if (ch) { const last = M[0]; total.line = { invest: r2(ch.inv.amount), close: last ? last.final : r2(ch.inv.amount), acc: last ? r2(last.final - ch.inv.amount) : 0, needOpen: (M[M.length - 1] || {}).line?.needOpen || null }; }
    return { items: M, total };
  });

  // חשבון חודשי חדש (ריק, או מקובץ). חשבון שכבר קיים לאותו שותף וחודש — 409 עם המזהה שלו; עדכון רק עם replace + baseVersion
  r.post('/api/pmonths', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const P = getDoc('partners', body.pid); if (!P || P.deleted) throw err(400, 'בחר שותף');
      if (!okMonth(body.month)) throw err(400, 'בחר חודש ושנה לחשבון');
      const ym = body.month, fromFile = Array.isArray(body.rows);
      let rp = P.data.rp; const rpIn = body.rp == null || body.rp === '' ? null : pct(body.rp);
      // החלוקה של החודש: מה שנבחר בסרגל ביצירה; אחרת — מה שהוגדר לקו השותף; אחרת 75% לקרן / 25% ליתרת הריבית (נקודת פתיחה)
      if (rp == null && rpIn != null) putDoc('partners', P.id, { ...P.data, rp: rpIn }, { user, note: 'אחוזי חלוקה לקו המשותף (הגדרה ראשונה)' });
      rp = rpIn ?? rp ?? 25;
      const upload = fromFile ? { at: now(), file: String(body.file || '').slice(0, 200), by: user.name || '', rows: cleanRows(body.rows).length, detected: okMonth(body.detected) ? body.detected : null } : null;
      const ex = months(P.id).find(x => x.data.month === ym);
      if (ex) {
        if (!body.replace || body.replace !== ex.id) { const e = err(409, `החשבון של ${monthHe(ym)} עם ${P.data.name} כבר קיים`); e.current = ex.version; e.extra = { exists: ex.id }; throw e; }
        if (!fromFile) throw err(400, 'אין שורות לעדכון');
        const data = { ...ex.data, rows: cleanRows(body.rows).map(x => ({ ...x, _k: 'r' + newId() })), uploads: (ex.data.uploads || []).concat([upload]).slice(-30), uploadedAt: upload.at, updatedAt: now(), edits: (ex.data.edits || 0) + 1 };
        data.finalKeren = calcMorning(data).final; { const ln = lineOf(ex.id, data); if (ln) data.finalKeren = ln.close; }
        const out = putDoc('accounts', ex.id, data, { user, baseVersion: body.baseVersion, action: 'עדכון מקובץ', note: `${monthHe(ym)} · ${upload.file}` }); recalc(P.id, user);
        return { id: ex.id, updated: true, version: out.version };
      }
      // הקרן הקיימת = הקרן הסופית של החודש הקודם של אותו שותף (שרשרת בתוך הקו המשותף בלבד)
      const prev = months(P.id).map(x => ({ id: x.id, ...x.data })).filter(x => x.month < ym).sort((x, y) => y.month.localeCompare(x.month))[0];
      const id = newId('a');
      const doc = { kind: 'pmonth', pid: P.id, partner: P.data.name, month: ym, date: ym + '-01', title: titleOf(P.data.name, ym), createdAt: now(), v: 1,
        rows: fromFile ? cleanRows(body.rows).map(x => ({ ...x, _k: 'r' + newId() })) : [], loans: [], courier: 0, keren: prev ? calcMorning(prev).final : 0, rp,
        uploads: upload ? [upload] : [], uploadedAt: upload ? upload.at : null };
      doc.finalKeren = calcMorning(doc).final; { const ln = lineOf(id, doc); if (ln) doc.finalKeren = ln.close; }
      putDoc('accounts', id, doc, { user, action: fromFile ? 'חשבון חודשי מקובץ' : 'חשבון חודשי חדש' }); recalc(P.id, user);
      return { id, created: true };
    });
  });

  // שינוי החלוקה בתוך חשבון חודשי חל על אותו חודש בלבד (לא משנה את ברירת המחדל של השותף ולא חודשים אחרים)
}

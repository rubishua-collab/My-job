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
  const invOf = (pid) => { const P = getDoc('partners', pid); return P && !P.deleted && P.data.inv ? P.data.inv : null; };
  // נתונים חסרים להשלמה (מוצגים למנהל): השקעה מקורית, קרן פתיחה שלא אושרה, אחוזי חלוקה בחודש
  const needOf = (pid, ch) => { const inv = invOf(pid), N = []; if (!inv || !(+inv.amount > 0)) N.push('השקעה מקורית בקו (ובהגדרות השותף — גידול שכבר הצטבר, אם יש)');
    if (ch) for (const [id, c] of ch.map) { if (c.needOpen) N.push(`קרן הפתיחה של ${monthHe(c.needOpen.month)} (השקעה מקורית או השקעה + גידול קודם)`); const d = getDoc('accounts', id); if (d && d.data.rp == null) N.push(`אחוזי חלוקת הריבית ל${monthHe(d.data.month)}`); }
    return N; };
  const chainFor = (pid, over) => { const inv = invOf(pid); if (!inv) return null; const L = months(pid).map(x => ({ id: x.id, ...(over && over.id === x.id ? over.data : x.data) })); if (over && !L.some(a => a.id === over.id)) L.push({ id: over.id, ...over.data }); return { inv, map: pLineChain(L, inv) }; };
  const lineOf = (id, data) => { const pid = data && data.pid; if (!pid) return null; const ch = chainFor(pid, { id, data }); if (!ch) return null; const c = ch.map.get(id); if (!c) return null;
    const L = [...ch.map.entries()]; const i = L.findIndex(([k]) => k === id); const P = getDoc('partners', pid);
    return { inv: r2(+ch.inv.amount || 0), prior: ch.inv.growth != null ? r2(+ch.inv.growth || 0) : null, src: ch.inv.src || null, ssDef: P && P.data.ss != null ? P.data.ss : null, open: c.open, close: c.close, growth: c.growth, first: c.first, needOpen: c.needOpen,
      prevId: i > 0 ? L[i - 1][0] : null, later: L.length - 1 - i, need: needOf(pid, ch) }; };
  ctx.pmLine = (id, data) => lineOf(id, data);
  // אחרי שינוי בחודש (ריבית, אחוז, משלוחים) — יתרות הפתיחה והסגירה של החודשים שאחריו מתעדכנות לפי הסדר
  // מחושב מחדש מהמקור (שורות הגבייה + האחוזים של כל חודש + הגדרות השותף) — שמירה חוזרת מחזירה בדיוק את אותה תוצאה.
  // נשמרים: קרן הפתיחה (keren) וקרן הסגירה (finalKeren). שורות הגבייה והאחוזים לא משתנים.
  const recalc = (pid, user, note) => { const ch = chainFor(pid); if (!ch) return 0; let n = 0;
    for (const x of months(pid).sort((a, b) => a.data.month.localeCompare(b.data.month))) { const c = ch.map.get(x.id); if (!c) continue;
      const keren = c.needOpen ? x.data.keren : c.open; // קרן פתיחה שעוד לא אושרה — הנתון הישן נשאר לבחירה
      if (x.data.finalKeren !== c.close || r2(num(x.data.keren)) !== r2(num(keren))) { putDoc('accounts', x.id, { ...x.data, keren, finalKeren: c.close }, { user, action: 'עדכון קרן הקו', note: note || 'חישוב מחדש של קרן הפתיחה והסגירה לפי סדר החודשים' }); n++; } }
    return n; };
  ctx.pmRecalc = recalc;
  // יחס המשכורות (האחוז של רובי מתוך יתרת הריבית): נשמר בחודש, וגם אצל השותף כנקודת פתיחה לחודשים הבאים
  ctx.pmSs = (pid, ss, user) => { const d = getDoc('partners', pid); if (d && !d.deleted && d.data.ss !== ss) putDoc('partners', pid, { ...d.data, ss }, { user, note: `יחס משכורות: רובי ${ss}%` }); };
  const summary = (x, ch) => { const a = x.data, c = ch ? ch.map.get(x.id) : calcMorning(a); return { id: x.id, version: x.version, month: a.month, label: monthHe(a.month), title: a.title, final: c.final, interest: c.interest, principal: c.principal, rows: (a.rows || []).length, rp: mRp(a), line: ch ? { open: c.open, growth: c.growth, close: c.close, line: c.line, robi: c.robi, courier: c.courier, expenses: c.expenses, robiPay: c.pay ? c.pay.robiPay : 0, partnerPay: c.pay ? c.pay.partnerPay : 0, rp: c.rp, lp: c.lp, ss: c.pay ? c.pay.ss : null, needOpen: c.needOpen } : null, updatedAt: a.changedAt || a.updatedAt || x.updated_at, uploadedAt: a.uploadedAt || null, file: (a.uploads || []).slice(-1)[0]?.file || '' }; };

  // השותפים + אחוזי החלוקה שהוגדרו לקו המשותף
  r.get('/api/partners', (req, res, { user }) => {
    need(can.finance(user));
    return partners().map(p => { const ch = chainFor(p.id); const M = months(p.id).map(x => summary(x, ch)).sort((x, y) => y.month.localeCompare(x.month)); return { id: p.id, name: p.name, rp: p.rp ?? null, inv: p.inv || null, ss: p.ss ?? null, courier: p.courier ?? 0, worker: p.worker ?? 0, count: M.length, last: M[0] || null, need: needOf(p.id, ch) }; }).sort((x, y) => x.name.localeCompare(y.name, 'he'));
  });
  // הגדרות השותף (המנהל קובע מראש): שם, השקעה מקורית, גידול שכבר הצטבר, אחוז לקרן הקו / למשכורות, רובי / השותף, הוצאות עובד ומשלוחים לחודש.
  // כל זוג אחוזים חייב להסתכם ב־100%. האחוזים הם ברירת מחדל לחודשים חדשים — חודש שכבר נשמר שומר את האחוזים שחלו עליו.
  const money0 = (v, label) => { if (v == null || v === '') return 0; const n = r2(num(v)); if (!isFinite(n) || n < 0) throw err(400, `${label} לא תקין`); return n; };
  const pair = (a, b, label) => { const x = a == null || a === '' ? null : pct(a), y = b == null || b === '' ? null : pct(b);
    if ((a != null && a !== '' && x == null) || (b != null && b !== '' && y == null)) throw err(400, `${label}: אחוז לא תקין (0 עד 100)`);
    if (x != null && y != null && r2(x + y) !== 100) throw err(400, `${label}: שני האחוזים צריכים להסתכם ב־100% (עכשיו ${r2(x + y)}%)`);
    return x != null ? x : (y != null ? r2(100 - y) : null); };
  r.post('/api/partners', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const name = String(body.name || '').trim().slice(0, 60);
      const rp = body.lp != null && body.lp !== '' ? pair(body.rp, body.lp, 'חלוקת הריבית בין קרן הקו למשכורות') : (body.rp == null || body.rp === '' ? null : pct(body.rp));
      if (body.rp != null && body.rp !== '' && rp == null) throw err(400, 'אחוז לא תקין (0 עד 100)');
      const ssIn = body.ss !== undefined || body.ssP !== undefined ? pair(body.ss, body.ssP, 'חלוקת המשכורות בין רובי לשותף') : undefined;
      const full = body.invest !== undefined; // טופס ההגדרות המלא
      const set = (d) => { const o = { ...d };
        if (rp != null) o.rp = rp; if (ssIn !== undefined && ssIn != null) o.ss = ssIn;
        if (body.courier !== undefined) o.courier = money0(body.courier, 'סכום המשלוחים');
        if (body.worker !== undefined) o.worker = money0(body.worker, 'הוצאות העובד');
        if (full) { const amount = money0(body.invest, 'סכום ההשקעה המקורית'); const growth = r2(num(body.growth || 0)); if (!isFinite(growth)) throw err(400, 'הגידול שהצטבר לא תקין');
          if (!(amount > 0)) throw err(400, 'כתוב את ההשקעה המקורית בקו');
          o.inv = { ...(d.inv || {}), amount, growth }; delete o.inv.missing; delete o.inv.src; }
        return o; };
      if (body.id) {
        const d = getDoc('partners', body.id); if (!d || d.deleted) throw err(404, 'השותף לא נמצא');
        const data = set(d.data); if (name && full) data.name = d.data.name; // השם נשמר כמו שהוא (מקושר לחשבונות שכבר נשמרו)
        putDoc('partners', body.id, data, { user, note: full ? 'הגדרות הקו המשותף' : 'אחוזי חלוקה לקו המשותף' });
        const n = full ? recalc(body.id, user, 'הגדרות השותף עודכנו — חישוב מחדש של כל החודשים') : 0;
        return { id: body.id, name: d.data.name, rp: data.rp ?? null, recalculated: n };
      }
      if (!name) throw err(400, 'כתוב את שם השותף');
      const ex = partners().find(p => p.name.replace(/\s+/g, ' ') === name.replace(/\s+/g, ' '));
      if (ex) { if (full) throw err(409, `השותף ${ex.name} כבר קיים — פתח את ההגדרות שלו`); if (rp != null && ex.rp == null) { const d = getDoc('partners', ex.id); putDoc('partners', ex.id, { ...d.data, rp }, { user }); } return { id: ex.id, name: ex.name, rp: ex.rp ?? rp, existed: true }; }
      const id = newId('P');
      const base = { name, rp, createdAt: now(), ss: 50 };
      if (!full) base.inv = INVEST_LINES[name] ? { amount: INVEST_LINES[name] } : { amount: 0, missing: true }; // גידול קודם לא ידוע — אם ב״קרן קיימת״ רשום סכום אחר, מבקשים אישור
      putDoc('partners', id, set(base), { user, action: 'שותף חדש' }); return { id, name, rp };
    });
  });

  // השקעה מקורית בקו (ברירת מחדל לצחי — 200,000 ₪)
  for (const p of partners()) if (INVEST_LINES[p.name] && !p.inv) { const d = getDoc('partners', p.id); putDoc('partners', p.id, { ...d.data, inv: { amount: INVEST_LINES[p.name] } }, { user: { id: 'system', name: 'מערכת' }, note: 'השקעה מקורית בקו המשותף' }); }
  // אושר ע״י בעל התוכנה (3.12.2026): קרן הפתיחה של נובמבר 2026 בקו עם צחי = 211,371 ₪ — השקעה 200,000 + גידול מהריבית 11,371 מהחודש הקודם
  for (const p of partners()) if (p.name === 'צחי' && p.inv && !p.inv.open && p.inv.growth == null) { const nov = months(p.id).find(x => x.data.month === '2026-11');
    const first = months(p.id).map(x => x.data.month).sort()[0];
    if (nov && first === '2026-11' && r2(num(nov.data.keren)) === 211371) { const d = getDoc('partners', p.id); const SYS = { id: 'system', name: 'מערכת' };
      putDoc('partners', p.id, { ...d.data, inv: { ...d.data.inv, open: { month: '2026-11', amount: 211371, at: now(), by: 'אישור בעל התוכנה: 200,000 השקעה + 11,371 גידול מהריבית' } } }, { user: SYS, note: 'קרן פתיחה לנובמבר 2026: 211,371' }); } }
  // תבנית אחת לכל השותפים (בקשת בעל התוכנה, 6.12.2026 — ״החשבון עם צחי הוא התבנית״): לכל שותף הגדרות קו —
  // השקעה מקורית + גידול שכבר הצטבר. שותף בלי הגדרות: ה״קרן הקיימת״ של החודש הראשון שלו היא ההשקעה המקורית (מסומן — אפשר לתקן בהגדרות).
  // קרן פתיחה שאושרה ידנית בחודש הראשון = השקעה + גידול קודם. אחר כך — חישוב מחדש של כל החודשים לפי הסדר (מתקן יתרות מנופחות).
  { const SYS = { id: 'system', name: 'מערכת' };
    for (const p of partners()) { const d = getDoc('partners', p.id); const M = months(p.id).sort((a, b) => a.data.month.localeCompare(b.data.month)); const first = M[0]; let inv = d.data.inv; let note = '';
      if (!inv) { const legacy = first ? r2(num(first.data.keren)) : 0;
        inv = legacy > 0 ? { amount: legacy, growth: 0, src: { month: first.data.month, note: '״קרן קיימת״ של החודש הראשון' } } : { amount: 0, growth: 0, missing: true };
        note = legacy > 0 ? `השקעה מקורית לפי ״קרן קיימת״ של ${monthHe(first.data.month)}: ${legacy}` : 'חסרה השקעה מקורית'; }
      else if (inv.growth == null) {
        if (inv.open && first && inv.open.month === first.data.month) { inv = { ...inv, growth: r2(inv.open.amount - inv.amount) }; note = `גידול קודם ${inv.growth} (מקרן הפתיחה שאושרה)`; }
        else if (!first || !r2(num(first.data.keren)) || r2(num(first.data.keren)) === r2(+inv.amount)) { inv = { ...inv, growth: 0 }; note = 'גידול קודם: 0'; } }
      const ss = d.data.ss != null ? d.data.ss : 50;
      if (inv !== d.data.inv || d.data.ss == null) putDoc('partners', p.id, { ...d.data, inv, ss }, { user: SYS, note: 'הגדרות הקו המשותף (תבנית אחידה)' + (note ? ' — ' + note : '') });
      for (const x of M) if (x.data.ss == null) putDoc('accounts', x.id, { ...x.data, ss }, { user: SYS, action: 'יחס משכורות', note: 'ברירת מחדל: חצי־חצי' });
      recalc(p.id, SYS, 'תבנית אחידה לכל השותפים — החזרי קרן לפירוט בלבד, חישוב מחדש לפי סדר החודשים'); } }
  r.post('/api/partners/open', (req, res, { user, body }) => {
    need(can.finance(user));
    return once(body.opId, user, () => {
      const d = getDoc('partners', body.id); if (!d || d.deleted || !d.data.inv) throw err(404, 'לא הוגדרה השקעה מקורית לקו הזה');
      const amount = r2(num(body.amount)); if (!(amount > 0)) throw err(400, 'קרן פתיחה לא תקינה');
      if (!okMonth(body.month)) throw err(400, 'חודש לא תקין');
      putDoc('partners', d.id, { ...d.data, inv: { ...d.data.inv, growth: r2(amount - (+d.data.inv.amount || 0)), open: { month: body.month, amount, at: now(), by: user.name || '' } } }, { user, note: `קרן פתיחה ל${monthHe(body.month)}: ${amount}` });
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
    // סיכום כמה חודשים: יתרת הקו = קרן הסגירה של החודש האחרון (לא סכום של יתרות חודשיות — זה היה סופר את אותה השקעה כמה פעמים)
    if (ch) { const last = M[0], inv0 = r2(+ch.inv.amount || 0), open0 = r2(inv0 + r2(+ch.inv.growth || 0)), S = (k) => r2(M.reduce((s, x) => s + (x.line ? x.line[k] : 0), 0));
      total.final = last ? last.final : open0;
      total.line = { invest: inv0, prior: r2(+ch.inv.growth || 0), close: last ? last.final : open0, acc: last ? r2(last.final - inv0) : r2(open0 - inv0), growth: S('growth'), robiPay: S('robiPay'), partnerPay: S('partnerPay'), expenses: S('expenses'), needOpen: (M[M.length - 1] || {}).line?.needOpen || null }; }
    return { items: M, total, need: needOf(pid, ch) };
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
        rows: fromFile ? cleanRows(body.rows).map(x => ({ ...x, _k: 'r' + newId() })) : [], loans: [], courier: r2(+P.data.courier || 0), worker: r2(+P.data.worker || 0), ss: P.data.ss ?? 50, keren: prev ? (prev.finalKeren ?? calcMorning(prev).final) : 0, rp,
        uploads: upload ? [upload] : [], uploadedAt: upload ? upload.at : null };
      doc.finalKeren = calcMorning(doc).final; { const ln = lineOf(id, doc); if (ln) doc.finalKeren = ln.close; }
      putDoc('accounts', id, doc, { user, action: fromFile ? 'חשבון חודשי מקובץ' : 'חשבון חודשי חדש' }); recalc(P.id, user);
      return { id, created: true };
    });
  });

  // ״מחק חשבון״ (מנהל): מוחק רק את החשבון החודשי שנבחר — השותף, הלקוחות, ההלוואות ורישומי הגבייה המקוריים נשארים.
  // החודשים שאחריו מחושבים מחדש (קרן הפתיחה שלהם = קרן הסגירה של החודש שלפניהם). המחיקה ניתנת לשחזור (יומן שינויים).
  r.del('/api/pmonths/:id', (req, res, { user, params }) => {
    need(can.finance(user), 'רק מנהל יכול למחוק חשבון חודשי');
    const d = getDoc('accounts', params.id); if (!d || d.deleted) return { ok: true, gone: true };
    if (d.data.kind !== 'pmonth') throw err(400, 'זה לא חשבון חודשי עם שותף');
    const later = months(d.data.pid).filter(x => x.data.month > d.data.month).length;
    ctx.deleteDoc('accounts', d.id, { user, note: `מחיקת החשבון של ${d.data.partner || ''} ל${monthHe(d.data.month)}` });
    const n = recalc(d.data.pid, user, `חישוב מחדש אחרי מחיקת ${monthHe(d.data.month)}`);
    return { ok: true, later, recalculated: n };
  });

  // שינוי החלוקה בתוך חשבון חודשי חל על אותו חודש בלבד (לא משנה את ברירת המחדל של השותף ולא חודשים אחרים)
}

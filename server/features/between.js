// ״החשבון בינינו״ ו״ניהול גבייה יומית״ — כמה כסף נמצא אצל כל גובה וצריך להימסר למנהל, מאותו מקור נתונים לשני הצדדים.
// אין עותק נפרד של הגביות או ההוצאות: הכול מחושב בכל קריאה מרשימות האיסוף וחשבונות הגובים הקיימים, דרך החישוב של
// ״יומן גובים ושליחים״ (buildLedger) — כך גבייה או הוצאה שמופיעה גם באיסוף היום וגם בחשבון הגובים נספרת פעם אחת.
// חדש כאן רק: מסירות כסף (טבלה handovers — דיווח של הגובה ⟵ אישור קבלה של המנהל), ותאריך התחלה + יתרת פתיחה לכל גובה.
//
// יתרה למסירה = יתרת פתיחה + גביות שהגובה קיבל בפועל + העברות משליחים אליו
//              − הוצאות שאושרו ושולמו מכספי הגבייה − העברות ממנו − מסירות שהמנהל אישר שקיבל.
// הוצאה של גובה שעוד לא סומנה ״בדקתי״ — ״ממתינה לאישור״ ולא מנוכה. הוצאה ששילם המנהל (״לא מכספי האיסוף״, nf) — לא מנוכה.
// מסירה שדווחה ועוד לא אושרה — ״ממתינה לאישור״ ולא מנוכה. החישובים הקיימים (״נטו למסירה״ ליום) לא השתנו.
import { buildLedger, LG_SELF } from '../../public/js/features/ledger-calc.js';
import { r2, num, sum, collKey, cleanColl, stripInv } from '../../public/js/calc.js';
import { knownCollectors } from '../data.js';
import { todayIL } from '../clock.js';
import { verifyDay, verifyMsg, dayCalc, gotAg, ag } from '../../public/js/day-calc.js';
import { normName } from '../../public/js/calc.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const F = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, newId, now, logAudit, kvGet, kvSet, bus } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS handovers(id TEXT PRIMARY KEY, ck TEXT NOT NULL, c TEXT NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, note TEXT,
    status TEXT NOT NULL, src TEXT, by TEXT, at INTEGER NOT NULL, dec_by TEXT, dec_at INTEGER, dec_note TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS handovers_ck ON handovers(ck, date)');
  // שלב 3: בקשות תיקון מהגובה (לא משנות שום סכום — המנהל מתקן בעצמו במקום המתאים ומסמן ״טופל״), וסגירת יום לכל גובה
  db.exec(`CREATE TABLE IF NOT EXISTS corrections(id TEXT PRIMARY KEY, ck TEXT NOT NULL, c TEXT NOT NULL, date TEXT NOT NULL, ref_kind TEXT, ref_key TEXT, ref_text TEXT, ref_a REAL,
    want_a REAL, note TEXT NOT NULL, status TEXT NOT NULL, src TEXT, by TEXT, at INTEGER NOT NULL, dec_by TEXT, dec_at INTEGER, dec_note TEXT)`);
  db.exec(`CREATE TABLE IF NOT EXISTS dayclose(ck TEXT NOT NULL, date TEXT NOT NULL, c TEXT, status TEXT NOT NULL, at INTEGER, by TEXT, snap TEXT,
    reopen_by TEXT, reopen_at INTEGER, reopen_note TEXT, PRIMARY KEY(ck, date))`);
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const out = fn(); db.exec('COMMIT'); return out; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  const ping = () => { try { bus.emit('change', { col: 'handovers', id: '' }); } catch { /* */ } };

  // ---- הגדרות: תאריך התחלה ויתרת פתיחה לכל גובה (נקבעות רק על ידי המנהל). תאריך ההתחלה הראשוני = היום שבו המודול הופעל ----
  const cfg = () => {
    let c = kvGet('between_cfg', null);
    if (!c) { c = { start: todayIL(), open: {}, at: now() }; kvSet('between_cfg', c); }
    c.open = c.open || {};
    return c;
  };

  // ---- מקור הנתונים: אותו חישוב של ״יומן גובים ושליחים״ ----
  // הספר נבנה מחדש רק כשמשהו במאגר השתנה (אותה תוצאה — פחות עבודה בכל פתיחה של איסוף יום)
  let SRC = null, SRCv = '';
  const source = () => { const v = db.prepare('SELECT COALESCE(MAX(updated_at),0) m, COUNT(*) n, COALESCE(SUM(version),0) s FROM docs').get(); const k = v.m + ':' + v.n + ':' + v.s; if (SRC && SRCv === k) return SRC; SRC = source0(); SRCv = k; return SRC; };
  const source0 = () => {
    const accounts = listDocs('accounts').filter(x => !x.deleted && (x.data.kind === 'work' || x.data.kind === 'collectors')).map(x => ({ id: x.id, ...x.data }));
    const t = getDoc('settings', 'transfers');
    const transfers = t && !t.deleted && Array.isArray(t.data.list) ? t.data.list : [];
    const L = buildLedger(accounts, transfers);
    const byId = new Map(accounts.map(a => [a.id, a]));
    return { L, byId };
  };
  // מזהה ההוצאה (_k ברשימת האיסוף / xk בחשבון הגובים) — כדי לדעת אם הגובה רשם אותה ועוד לא סומנה ״בדקתי״
  const expKeyOf = (x, byId) => {
    for (const ref of x.refs || []) {
      const a = byId.get(ref.id); if (!a) continue;
      const it = (ref.arr === 'expenses' ? a.expenses : a.entries || [])[ref.i];
      if (it) { if (ref.arr === 'expenses' && it._k) return { key: it._k, work: a.id, date: a.date }; if (it.xk) return { key: it.xk, work: null, date: a.date }; }
    }
    return { key: '', work: null, date: x.date };
  };
  const pendingExpKeys = () => new Set(db.prepare("SELECT key FROM cev WHERE kind='exp' AND seen=0").all().map(x => x.key));
  const recDate = (rc) => (rc.dates && rc.dates.length ? [...rc.dates].sort()[0] : rc.date) || '';
  // v113 — הטבלה היא המקור: שורה מ״חשבון גובים״ נספרת לפי השורה התואמת ברשימת האיסוף (סטטוס, סכום שנגבה בפועל, הגובה האחראי
  // ו״מי אסף״), ולא כאילו נאספה במלואה. שורה מ״חשבון גובים״ שאין לה שורה בטבלה, ביום שיש לו רשימת איסוף — לא נספרת (אין שורה גלויה).
  // ימים בלי רשימת איסוף בכלל (היסטוריה שנרשמה רק ב״חשבון גובים״) — נספרים כמו קודם. הספר המקורי (ledger-calc.js) לא השתנה.
  const tableDays = (L) => L._td || (L._td = new Set([...L.srcs.filter(s => s.k === 'w' && !s.skip).map(s => s.date), ...(L.notes.pair || []).map(p => p.c)]));
  function effRec(rc, L) {
    if (rc.srcs[0] !== 'c') return rc;                           // שורה מרשימת האיסוף — כמו שהיא
    const w = rc.pairW;
    if (!w) return tableDays(L).has(rc.date) ? null : rc;         // רק ב״חשבון גובים״: ביום עם טבלה — לא נספרת; בלי טבלה — כמו קודם
    const by = w.byk ? w : rc;                                     // ״מי אסף״ מהטבלה, ואם לא צוין שם — מחשבון הגובים
    return { ...rc, got: w.got, due: w.due, st: w.st, rc: w.rc, rck: w.rck, by: by.by, byk: by.byk, date: w.date, dates: [w.date] };
  }

  // כל התנועות של גובה אחד (מתאריך ההתחלה). מחזיר רשימה ממוינת, כל תנועה עם השפעה על היתרה (eff) — 0 לממתינות / לא נכללות.
  function movesOf(ck, S, C) {
    const { L, byId } = S, start = C.start, pend = pendingExpKeys(), out = [];
    for (const rc0 of L.recs) {
      const rc = effRec(rc0, L); if (!rc || !(rc.got > 0.005)) continue;
      const d = recDate(rc); if (!d || d < start) continue;
      // מי מחזיק את הכסף: ״הגובה עצמו״ / לא צוין ⟵ הגובה האחראי; שם של גובה אחר ⟵ אותו גובה; שליח ⟵ אצל השליח (עד העברה)
      let holder = '', note = '';
      if (rc.byk === LG_SELF) holder = rc.rck;
      else if (!rc.byk) { holder = rc.rck; note = 'לא צוין מי אסף — נספר אצל הגובה האחראי'; }
      else holder = collKey(stripInv(rc.by));
      if (holder !== ck) continue;
      const partial = rc.st === 'part';
      out.push({ kind: 'got', date: d, t: rc.t || '', n: rc.n, a: rc.got, eff: rc.got, refs: (rc.refs || []).map(r => ({ k: r.k, id: r.id, date: r.date })), note: [rc.rck !== ck ? 'עבור ' + (rc.rc || 'ללא גובה') : '', partial ? `חלקי מתוך ${F(rc.due)}` : '', note].filter(Boolean).join(' · ') });
    }
    for (const t of L.trs) {
      const d = t.date || ''; if (!d || d < start) continue;
      if (t.tok === ck) out.push({ kind: 'trin', date: d, t: t.t || '', n: 'העברה משליח ' + t.from, a: t.a, eff: t.a, note: t.nt || '' });
      if (collKey(stripInv(t.from)) === ck) out.push({ kind: 'trout', date: d, t: t.t || '', n: 'העברה ל' + t.to, a: t.a, eff: -t.a, note: t.nt || '' });
    }
    for (const x of L.exps) {
      if (x.hidden || x.rck !== ck) continue;
      const d = x.date || ''; if (!d || d < start) continue;
      const k = expKeyOf(x, byId);
      const pending = !!k.key && pend.has(k.key);
      // v114: הוצאה שרשומה רק ב״חשבון גובים״ ביום שיש לו רשימת איסוף — ממשיכה להיות מנוכה, ומסומנת לבדיקת המנהל
      const jo = x.srcs[0] === 'c' && !x.pairW && tableDays(L).has(x.date);
      out.push({ kind: x.nf ? 'xmgr' : pending ? 'xpend' : 'exp', date: d, n: x.n, a: x.a, refs: (x.refs || []).map(r => ({ k: r.k, id: r.id, date: r.date })), ...(x.lk ? { lk: x.lk } : {}), ...(jo ? { jo: 1 } : {}), eff: x.nf || pending ? 0 : -x.a, key: k.key, work: k.work,
        note: x.nf ? 'שולם על ידי המנהל — לא מנוכה' : pending ? 'ממתינה לאישור — עוד לא נוכתה' : '' });
    }
    for (const h of db.prepare('SELECT * FROM handovers WHERE ck=? AND date>=? ORDER BY at').all(ck, start)) {
      if (h.status === 'rejected') { out.push({ kind: 'hrej', id: h.id, date: h.date, n: 'מסירת כסף שנדחתה', a: h.amount, eff: 0, note: [h.note, h.dec_note].filter(Boolean).join(' · '), by: h.by, at: h.at, decBy: h.dec_by, decAt: h.dec_at }); continue; }
      const ok = h.status === 'approved';
      out.push({ kind: ok ? 'hand' : 'hpend', id: h.id, date: h.date, n: ok ? 'מסירת כסף — התקבלה' : 'מסירת כסף — ממתינה לאישור', a: h.amount, eff: ok ? -h.amount : 0, note: h.note || '', by: h.by, at: h.at, decBy: h.dec_by, decAt: h.dec_at, src: h.src });
    }
    const ord = { got: 0, trin: 1, exp: 2, xpend: 2, xmgr: 2, trout: 3, hand: 4, hpend: 4, hrej: 5 };
    out.sort((p, q) => p.date.localeCompare(q.date) || (ord[p.kind] - ord[q.kind]) || String(p.t || '').localeCompare(String(q.t || '')) || ((p.at || 0) - (q.at || 0)));
    return out;
  }
  // ״נותר לאסוף מלקוחות״ — לפי השורות שהגובה אחראי עליהן (לא קשור לכסף שאצלו)
  function leftOf(ck, S, from, to) {
    const rs = S.L.recs.map(rc => effRec(rc, S.L)).filter(rc => rc && rc.rck === ck && (rc.dates || [rc.date]).some(d => d >= from && d <= to));
    return { due: r2(sum(rs.map(x => x.due))), left: r2(sum(rs.map(x => Math.max(0, r2(x.due - x.got))))), n: rs.length };
  }
  // הלוואות שהמנהל מסר ישירות ללקוח (מסירה ״מכספי המנהל״) ע״י העובד — לתצוגה בלבד, לא מנוכות מהעובד (אין הוצאה)
  function loanMgrOf(ck, from, to) {
    let t = 0;
    for (const x of listDocs('loan_requests')) { const G = x.data.given, X = x.data.xfer; if (!G || !X || X.date < from || X.date > to) continue; for (const p of G.parts || []) if (p.src === 'mgr' && collKey(cleanColl(p.c)) === ck) t += num(p.a); }
    return r2(t);
  }
  function account(cName, from, to, S = source(), Cx = null) {
    const C = Cx || cfg(), ck = collKey(cleanColl(cName)), today = todayIL();
    if (!ck) throw err(400, 'חסר שם גובה');
    to = ISO.test(to || '') ? to : today; from = ISO.test(from || '') ? from : to; if (from > to) [from, to] = [to, from];
    const o = C.open[ck] || null, open = r2(num(o && o.a));
    const all = movesOf(ck, S, C);
    const bal = (pred) => r2(open + sum(all.filter(pred).map(m => m.eff)));
    const before = bal(m => m.date < from), after = bal(m => m.date <= to), nowBal = bal(() => true);
    const pendHand = r2(sum(all.filter(m => m.kind === 'hpend').map(m => m.a))), pendExp = r2(sum(all.filter(m => m.kind === 'xpend').map(m => m.a)));
    const inR = all.filter(m => m.date >= from && m.date <= to);
    const T = (k) => r2(sum(inR.filter(m => k.includes(m.kind)).map(m => m.a)));
    return {
      c: cleanColl(cName), ck, start: C.start, open, openSet: !!o, from, to, today,
      now: { toHand: nowBal, pendingHand: pendHand, afterPending: r2(nowBal - pendHand), pendingExp: pendExp, left: leftOf(ck, S, today, today).left },
      period: { before, after, loan: r2(sum(inR.filter(m => m.kind === 'exp' && m.lk === 'מתן הלוואה').map(m => m.a))), loanMgr: loanMgrOf(ck, from, to), got: T(['got']), trin: T(['trin']), trout: T(['trout']), exp: T(['exp']), xpend: T(['xpend']), xmgr: T(['xmgr']), hand: T(['hand']), hpend: T(['hpend']), jo: r2(sum(inR.filter(m => m.jo && m.kind === 'exp').map(m => m.a))), joN: inR.filter(m => m.jo && m.kind === 'exp').length, ...leftOf(ck, S, from, to) },
      moves: inR,
      closes: db.prepare('SELECT * FROM dayclose WHERE ck=? AND date>=? AND date<=? ORDER BY date').all(ck, from, to).map(x => closeInfo(x, all, open)),
      corrections: db.prepare("SELECT * FROM corrections WHERE ck=? AND (status='pending' OR (date>=? AND date<=?)) ORDER BY at").all(ck, from, to).map(pubCorr),
    };
  }
  ctx.betweenAccount = account;

  // ---- ״סיכום חשבון״ של גובה ליום אחד (דף האיסוף, דף הגובה, PDF): אותו חישוב בדיוק של ״החשבון בינינו״ (account) — מנגנון אחד.
  // יתרה סופית = יתרה קודמת + נאסף בפועל אצל הגובה + העברות משליחים − הוצאות שאושרו (כולל הלוואות מכספי הגבייה) − העברות לאחרים − מסירות למנהל.
  // יום שלפני תחילת ״החשבון בינינו״ (דוח היסטורי): אותן תנועות של אותו יום בלבד, בלי יתרה קודמת (pre) — לא משנים נתונים שמורים.
  function daySettle(cName, date, S = source()) {
    const C = cfg(), pre = date < C.start;
    const A = account(cName, date, date, S, pre ? { ...C, start: date, open: {} } : null), P = A.period;
    const xs = A.moves.filter(m => m.kind === 'exp' || m.kind === 'xmgr' || m.kind === 'xpend').map(m => ({ n: m.n, a: m.a, kind: m.kind, loan: m.lk === 'מתן הלוואה' }));
    const cl = (A.closes || []).find(x => x.date === date);
    return { c: A.c, ck: A.ck, date, pre, start: C.start, openSet: A.openSet, before: P.before, got: P.got, trin: P.trin, trout: P.trout, exp: r2(P.exp - P.loan), loan: P.loan, loanMgr: P.loanMgr, xmgr: P.xmgr, xpend: P.xpend, hand: P.hand, hpend: P.hpend, after: P.after, xs, closed: !!(cl && cl.status === 'closed') };
  }
  ctx.daySettle = (c, date) => daySettle(c, date);
  const mgrName = () => { try { const u = db.prepare("SELECT name FROM users WHERE role='owner' ORDER BY id LIMIT 1").get(); return (u && u.name) || 'המנהל'; } catch { return 'המנהל'; } };
  ctx.mgrName = mgrName;
  // כל הגובים של התאריך: מי שיש לו שורות או הוצאות באיסוף היום, ומי שאסף בפועל (״אסף בפועל״) באותו יום
  // ״סיכום סוף יום״ מהשרת — אותו חישוב בדיוק של המסכים וה-PDF (day-calc.js) על רשימת האיסוף של התאריך. גובה — רק שלו.
  r.get('/api/settle/day', (req, res, { user, q }) => {
    const date = ISO.test(q.get('date') || '') ? q.get('date') : todayIL();
    const Ws = listDocs('accounts').filter(x => !x.deleted && x.data.kind === 'work' && x.data.date === date);
    const out = Ws.map(W => { const D = dayCalc(W.data); return { id: W.id, title: W.data.title || '', tot: D.tot, list: D.list, verify: verifyDay(W.data, D) }; });
    if (can.finance(user)) return { date, accounts: out };
    need(user.role === 'collector' && user.collector_name, 'אין הרשאה');
    const k = collKey(cleanColl(user.collector_name));
    return { date, accounts: out.map(a => ({ id: a.id, list: a.list.filter(g => g.k === k), verify: a.verify.filter(e => collKey(cleanColl(e.c)) === k) })) };
  });
  // ---- סריקה רטרואקטיבית: כל רשימות האיסוף, כל הגובים וכל התאריכים. קריאה בלבד — לא משנה שום נתון ----
  // ״הסכום שהוצג״ = מה שהציגה תיבת סוף היום בגרסאות 107–108 (מחשבון ״החשבון בינינו״): נאסף אצל הגובה + העברות משליחים
  //   − הוצאות והלוואות − העברות לאחרים − מסירות למנהל. ״הסכום הנכון״ = מהשורות של הטבלה (day-calc.js). לכל הפרש — הרשומות שגרמו לו.
  r.get('/api/settle/audit', (req, res, { user }) => { need(can.finance(user)); return auditAll(); });
  ctx.settleAudit = () => auditAll();
  function auditAll() {
    const Src = source(), byDate = new Map();
    for (const W of listDocs('accounts')) { if (W.deleted || W.data.kind !== 'work' || !ISO.test(W.data.date || '')) continue; (byDate.get(W.data.date) || byDate.set(W.data.date, []).get(W.data.date)).push(W); }
    const rows = [], verify = [], dups = [];
    const F2 = (a) => (Math.round(a) / 100);
    const srcOf = (m) => { const L2 = (m.refs || []).map(r => (r.k === 'c' ? 'חשבון גובים' : 'רשימת איסוף') + ' ' + String(r.date || '').split('-').reverse().join('.') + (r.id ? ' [' + r.id + ']' : '')); return L2.length ? ' — מקור: ' + L2.join(' + ') : ''; };
    for (const [date, Ws] of [...byDate.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
      if (Ws.length > 1) dups.push({ date, ids: Ws.map(W => W.id), titles: Ws.map(W => W.data.title || '') });
      const G = new Map(); // לפי גובה, מכל רשימות התאריך
      for (const W of Ws) {
        const D = dayCalc(W.data); verifyDay(W.data, D).forEach(e => verify.push({ date, work: W.id, ...e }));
        for (const g of D.list) { if (!g.real) continue; const t = G.get(g.k) || { c: g.c, got: 0, exp: 0, rowsGot: [], xs: [] }; t.got += g._ag.got; t.exp += g._ag.exp; t.xs.push(...g.x);
          for (const e of (W.data.entries || [])) if (e && collKey(cleanColl(e.c)) === g.k && gotAg(e) > 0) t.rowsGot.push({ n: String(e.n || '').trim(), a: gotAg(e), by: e.by && e.by !== '@' ? cleanColl(e.by) : '' });
          G.set(g.k, t); }
      }
      for (const [k, t] of G) {
        let A; try { const C = cfg(); A = account(t.c, date, date, Src, date < C.start ? { ...C, start: date, open: {} } : null); } catch { continue; }
        const P = A.period, mv = A.moves;
        const shownGot = ag(P.got) + ag(P.trin), shownExp = ag(P.exp), shownEnd = shownGot - shownExp - ag(P.trout) - ag(P.hand), end = t.got - t.exp;
        if (shownGot === t.got && shownEnd === end && shownExp === t.exp) continue;
        const causes = [];
        // גביות: מה שנספר ב״החשבון בינינו״ מול השורות של הגובה בטבלה (לפי שם וסכום)
        const pool = t.rowsGot.map(x => ({ ...x, used: false }));
        for (const m of mv.filter(m => m.kind === 'got')) { const hit = pool.find(x => !x.used && normName(x.n) === normName(m.n) && x.a === ag(m.a)); if (hit) { hit.used = true; continue; }
          causes.push({ kind: 'extra-got', a: F2(ag(m.a)), text: `נספר אצל ${t.c} אך אין שורה כזו שלו בטבלה: ״${m.n}״ ${F2(ag(m.a)).toLocaleString('he-IL')} ₪` + (m.note ? ` (${m.note})` : '') + srcOf(m), src: m.refs }); }
        for (const x of pool.filter(x => !x.used)) causes.push({ kind: 'missing-got', a: -F2(x.a), text: `שורה של ${t.c} בטבלה שלא נספרה אצלו: ״${x.n}״ ${F2(x.a).toLocaleString('he-IL')} ₪` + (x.by ? ` — אסף בפועל ${x.by}` : '') });
        if (P.trin) causes.push({ kind: 'trin', a: P.trin, text: `העברות משליחים שנוספו: ${P.trin.toLocaleString('he-IL')} ₪` });
        if (P.trout) causes.push({ kind: 'trout', a: -P.trout, text: `העברות לגובים אחרים שנוכו: ${P.trout.toLocaleString('he-IL')} ₪` });
        if (P.hand) causes.push({ kind: 'hand', a: -P.hand, text: `מסירות כסף למנהל שנוכו באותו יום: ${P.hand.toLocaleString('he-IL')} ₪` });
        // הוצאות
        const xp = t.xs.map(x => ({ ...x, used: false }));
        for (const m of mv.filter(m => m.kind === 'exp')) { const hit = xp.find(x => !x.used && normName(x.n) === normName(m.n) && ag(x.a) === ag(m.a)); if (hit) { hit.used = true; continue; }
          causes.push({ kind: 'extra-exp', a: -m.a, text: `הוצאה שנוכתה ואינה ברשימת ההוצאות של ${t.c} באותו יום (או נוכתה פעם נוספת): ״${m.n}״ ${m.a.toLocaleString('he-IL')} ₪` + srcOf(m), src: m.refs }); }
        for (const x of xp.filter(x => !x.used)) causes.push({ kind: 'missing-exp', a: x.a, text: `הוצאה ברשימה שלא נוכתה: ״${x.n}״ ${x.a.toLocaleString('he-IL')} ₪` + (mv.some(m => (m.kind === 'xpend' || m.kind === 'xmgr') && normName(m.n) === normName(x.n)) ? ' (סומנה ״ממתינה לאישור״ / ״שולם ע״י המנהל״)' : '') });
        rows.push({ date, works: Ws.map(W => W.id), c: t.c, shownGot: F2(shownGot), got: F2(t.got), shownExp: F2(shownExp), exp: F2(t.exp), shownEnd: F2(shownEnd), end: F2(end), diff: F2(shownEnd - end), causes });
      }
    }
    const sumDiff = rows.reduce((s2, x) => s2 + ag(x.diff), 0), sumAbs = rows.reduce((s2, x) => s2 + Math.abs(ag(x.diff)), 0);
    return { at: now(), dates: byDate.size, rows, verify, dups, totals: { n: rows.length, colls: new Set(rows.map(x => x.c)).size, sumDiff: F2(sumDiff), sumAbs: F2(sumAbs) } };
  }
  ctx.settleAll = (date, user) => settleAll(date, user);
  function settleAll(date, user) {
    const S = source(), names = new Map();
    const addN = (v) => { const c = cleanColl(stripInv(v || '')); const k = collKey(c); if (k && c !== 'לשנות' && c !== 'ללא גובה' && !names.has(k)) names.set(k, c); };
    for (const x of listDocs('accounts')) { if (x.deleted || x.data.kind !== 'work' || x.data.date !== date) continue; for (const e of x.data.entries || []) { if (!e) continue; addN(e.c); if (e.by && e.by !== '@') addN(e.by); } for (const e of x.data.expenses || []) if (e) addN(e.c); }
    if (!can.finance(user)) {
      need(user.role === 'collector' && user.collector_name, 'אין הרשאה');
      return { date, mgr: mgrName(), list: [daySettle(user.collector_name, date, S)] };
    }
    return { date, mgr: mgrName(), list: [...names.values()].sort((a, b) => a.localeCompare(b, 'he')).map(c => daySettle(c, date, S)) };
  }

  // ---- סגירת יום: צילום של מספרי היום לגובה. אחרי הסגירה — אין דיווחי מסירה ליום הזה; שינוי בנתונים מוצג כ״שונה אחרי הסגירה״ ----
  const dayFig = (all, open, d) => {
    const inD = all.filter(m => m.date === d), T = (k) => r2(sum(inD.filter(m => k.includes(m.kind)).map(m => m.a)));
    return { before: r2(open + sum(all.filter(m => m.date < d).map(m => m.eff))), got: T(['got']), trin: T(['trin']), exp: T(['exp']), trout: T(['trout']), hand: T(['hand']), after: r2(open + sum(all.filter(m => m.date <= d).map(m => m.eff))) };
  };
  const FIG_L = { before: 'יתרה מהימים הקודמים', got: 'נגבה מלקוחות', trin: 'העברות משליחים', exp: 'הוצאות שאושרו', trout: 'העברות לאחרים', hand: 'מסירות שהתקבלו', after: 'יתרה בסוף היום' };
  function closeInfo(x, all, open) {
    const out = { date: x.date, status: x.status, at: x.at, by: x.by, reopenBy: x.reopen_by, reopenAt: x.reopen_at, reopenNote: x.reopen_note, changes: [] };
    if (x.status === 'closed') { const snap = JSON.parse(x.snap || '{}'), cur = dayFig(all, open, x.date); out.snap = snap; out.changes = Object.keys(FIG_L).filter(k => Math.abs(num(snap[k]) - num(cur[k])) > 0.004).map(k => ({ k, l: FIG_L[k], was: num(snap[k]), now: cur[k] })); }
    return out;
  }
  const isClosed = (ck, d) => !!db.prepare("SELECT 1 FROM dayclose WHERE ck=? AND date=? AND status='closed'").get(ck, d);
  ctx.betweenIsClosed = isClosed;
  // מה מונע סגירה: דברים שממתינים להחלטה של המנהל עד התאריך הזה (כדי שהמספרים שנסגרים יהיו סופיים)
  const blockersOf = (ck, d, all) => {
    const b = [];
    const hp = all.filter(m => m.kind === 'hpend' && m.date <= d); if (hp.length) b.push(`${hp.length} דיווחי מסירה ממתינים לאישור (${F(sum(hp.map(m => m.a)))})`);
    const xp = all.filter(m => m.kind === 'xpend' && m.date <= d); if (xp.length) b.push(`${xp.length} הוצאות ממתינות ל״בדקתי״ (${F(sum(xp.map(m => m.a)))})`);
    const cr = db.prepare("SELECT COUNT(*) n FROM corrections WHERE ck=? AND status='pending' AND date<=?").get(ck, d).n; if (cr) b.push(`${cr} בקשות תיקון פתוחות`);
    return b;
  };
  const closeDay = (cName, d, user, S) => {
    const C = cfg(), ck = collKey(cleanColl(cName)); if (!ck) throw err(400, 'חסר שם גובה');
    if (!ISO.test(d || '') || d > todayIL()) throw err(400, 'אפשר לסגור רק יום שכבר התחיל');
    if (d < C.start) throw err(400, 'התאריך לפני תחילת החשבון');
    if (isClosed(ck, d)) return { ok: true, already: true };
    // בקרה חשבונאית לפני סגירה: רשימת האיסוף של היום — שורות מול סיכום, אגורה אחת אי התאמה = לא סוגרים
    for (const W of listDocs('accounts').filter(x => !x.deleted && x.data.kind === 'work' && x.data.date === d)) {
      const E = verifyDay(W.data, undefined, cName); if (E.length) throw Object.assign(err(409, verifyMsg(E, d)), { extra: { verify: E, work: W.id } });
    }
    const o = C.open[ck] || null, open = r2(num(o && o.a)), all = movesOf(ck, S, C);
    const bl = blockersOf(ck, d, all);
    if (bl.length) throw Object.assign(err(409, `אי אפשר לסגור את ${dmyS(d)} ל${cleanColl(cName)}: ` + bl.join(' · ') + '. קודם מטפלים בהם.'), { extra: { blockers: bl } });
    const snap = dayFig(all, open, d);
    db.prepare(`INSERT INTO dayclose(ck,date,c,status,at,by,snap) VALUES(?,?,?,'closed',?,?,?) ON CONFLICT(ck,date) DO UPDATE SET status='closed', at=excluded.at, by=excluded.by, snap=excluded.snap, c=excluded.c`)
      .run(ck, d, cleanColl(cName), now(), user.name, JSON.stringify(snap));
    logAudit({ user, action: 'סגירת יום לגובה', col: 'dayclose', doc_id: ck + '|' + d, item: cleanColl(cName), after: snap, note: dmyS(d) + ' · יתרה בסוף היום ' + F(snap.after) });
    return { ok: true, snap };
  };
  const dmyS = (d) => String(d || '').split('-').reverse().join('.');

  // ---- בקשות תיקון ----
  const pubCorr = (x) => ({ id: x.id, c: x.c, date: x.date, refKind: x.ref_kind, refKey: x.ref_key, refText: x.ref_text, refA: x.ref_a, want: x.want_a, note: x.note, status: x.status, by: x.by, at: x.at, decBy: x.dec_by, decAt: x.dec_at, decNote: x.dec_note });
  const addCorrection = ({ id, c, body, user, src }) => {
    const ck = collKey(cleanColl(c)); if (!ck) throw err(400, 'חסר שם גובה');
    const note = String(body.note || '').trim().slice(0, 400); if (note.length < 3) throw err(400, 'כתוב מה לא נכון ומה צריך לתקן');
    const ref = body.ref || {}, date = ISO.test(ref.date || '') ? ref.date : todayIL();
    if (date > todayIL()) throw err(400, 'תאריך לא תקין');
    const wantRaw = String(body.want ?? '').trim(), want = wantRaw === '' ? null : r2(num(wantRaw));
    if (want != null && (!isFinite(want) || want < 0 || want > 1e6)) throw err(400, 'הסכום הנכון לא מובן');
    const cid = id || 'cr' + newId();
    const ex = db.prepare('SELECT * FROM corrections WHERE id=?').get(cid); if (ex) return { ok: true, id: cid, existing: true, status: ex.status };
    db.prepare('INSERT INTO corrections(id,ck,c,date,ref_kind,ref_key,ref_text,ref_a,want_a,note,status,src,by,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(cid, ck, cleanColl(c), date, String(ref.kind || '').slice(0, 20), String(ref.id || ref.key || '').slice(0, 80), String(ref.n || '').slice(0, 120), ref.a == null ? null : r2(num(ref.a)), want, note, 'pending', src, user.name, now());
    logAudit({ user, action: 'בקשת תיקון מגובה', col: 'corrections', doc_id: cid, item: cleanColl(c), after: { ref: ref.n || '', a: ref.a ?? null, want }, note: dmyS(date) + ' · ' + note });
    ping();
    return { ok: true, id: cid, status: 'pending' };
  };

  // ---- מסירות כסף ----
  const addHandover = ({ c, amount, note, date, src, user, status, id }) => {
    const ck = collKey(cleanColl(c)); if (!ck) throw err(400, 'חסר שם גובה');
    const a = r2(num(amount)); if (!(a > 0)) throw err(400, 'כתוב סכום למסירה בש״ח'); if (a > 1e6) throw err(400, 'הסכום גבוה מדי — בדוק את המספר');
    const d = ISO.test(date || '') ? date : todayIL(); if (d > todayIL()) throw err(400, 'אי אפשר לרשום מסירה לתאריך עתידי');
    if (d < cfg().start) throw err(400, `החשבון מתחיל ב-${cfg().start.split('-').reverse().join('.')} — אי אפשר לרשום לפני`);
    const t = now(), hid = id || 'h' + newId();
    const ex = db.prepare('SELECT * FROM handovers WHERE id=?').get(hid); if (ex) return { ok: true, id: hid, existing: true, status: ex.status };
    if (isClosed(ck, d)) throw err(409, src === 'collector' ? `המשרד סגר את ${dmyS(d)} — אי אפשר לדווח עוד מסירה ליום הזה. פנה למשרד.` : `היום ${dmyS(d)} סגור לגובה הזה. כדי לרשום — בעל התוכנה צריך לפתוח אותו מחדש.`);
    db.prepare('INSERT INTO handovers(id,ck,c,date,amount,note,status,src,by,at,dec_by,dec_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(hid, ck, cleanColl(c), d, a, String(note || '').trim().slice(0, 200), status, src, user.name, t, status === 'approved' ? user.name : null, status === 'approved' ? t : null);
    logAudit({ user, action: status === 'approved' ? 'קבלת כסף מגובה' : 'דיווח מסירת כסף', col: 'handovers', doc_id: hid, item: cleanColl(c), before: {}, after: { a, date: d, status }, note: F(a) + (note ? ' · ' + note : '') });
    ping();
    return { ok: true, id: hid, status };
  };
  const decide = (id, approve, note, user) => {
    const h = db.prepare('SELECT * FROM handovers WHERE id=?').get(String(id)); if (!h) throw err(404, 'הדיווח לא נמצא');
    if (h.status !== 'pending') return { ok: true, already: true, status: h.status };
    const st = approve ? 'approved' : 'rejected', t = now();
    db.prepare('UPDATE handovers SET status=?, dec_by=?, dec_at=?, dec_note=? WHERE id=? AND status=?').run(st, user.name, t, String(note || '').trim().slice(0, 200), h.id, 'pending');
    logAudit({ user, action: approve ? 'אישור קבלת כסף מגובה' : 'דחיית דיווח מסירה', col: 'handovers', doc_id: h.id, item: h.c, before: { status: 'pending' }, after: { status: st }, note: `${F(h.amount)} · דיווח: ${h.by}` + (note ? ' · ' + note : '') });
    ping();
    return { ok: true, status: st };
  };

  // ---- נקודות קצה למנהל ----
  r.get('/api/between/summary', (req, res, { user, q }) => {
    need(can.finance(user));
    const date = ISO.test(q.get('date') || '') ? q.get('date') : todayIL(), S = source(), C = cfg();
    const keys = new Map(knownCollectors().map(c => [collKey(c), c]));
    S.L.recs.forEach(rc => { if (rc.rck && (rc.dates || [rc.date]).includes(date) && !keys.has(rc.rck)) keys.set(rc.rck, rc.rc); });
    db.prepare('SELECT DISTINCT ck, c FROM handovers').all().forEach(h => { if (!keys.has(h.ck)) keys.set(h.ck, h.c); });
    const rows = [...keys.values()].map(c => { const A = account(c, date, date, S); const cl = A.closes.find(x => x.date === date) || null;
      return { c: A.c, ck: A.ck, due: A.period.due, n: A.period.n, got: A.period.got, left: A.period.left, exp: A.period.exp, xpend: A.period.xpend, hand: A.period.hand, hpend: A.period.hpend, bal: A.period.after, toHand: A.now.toHand, pendingHand: A.now.pendingHand, open: A.open, openSet: A.openSet,
        close: cl, blockers: cl && cl.status === 'closed' ? [] : blockersOf(A.ck, date, movesOf(A.ck, S, C)), corr: A.corrections.filter(x => x.status === 'pending').length }; })
      .filter(x => x.n || x.got || x.exp || x.xpend || x.hand || x.hpend || Math.abs(x.toHand) > 0.004 || x.openSet || x.close || x.corr)
      .sort((p, q) => (q.due - p.due) || p.c.localeCompare(q.c, 'he'));
    const T = {}; ['due', 'got', 'left', 'exp', 'xpend', 'hand', 'hpend', 'bal'].forEach(k => { T[k] = r2(sum(rows.map(x => x[k]))); });
    const handPend = db.prepare("SELECT * FROM handovers WHERE status='pending' ORDER BY at").all().map(h => ({ id: h.id, c: h.c, date: h.date, a: h.amount, note: h.note, by: h.by, at: h.at }));
    const ev = db.prepare("SELECT id, at, date, c, kind, text, after, key, work FROM cev WHERE (kind='exp' AND seen=0) OR (kind IN ('req','delreq','xreq','xdel') AND status='pending') ORDER BY id").all()
      .map(x => ({ id: x.id, at: x.at, date: x.date, c: x.c, kind: x.kind, text: x.text, a: (() => { try { return num(JSON.parse(x.after || '{}').a); } catch { return 0; } })(), key: x.key, work: x.work }));
    const works = listDocs('accounts').filter(x => !x.deleted && x.data.kind === 'work' && x.data.date === date).sort((p, q) => ((q.data.entries || []).length - (p.data.entries || []).length) || ((q.data.updatedAt || 0) - (p.data.updatedAt || 0)));
    return { date, today: todayIL(), start: C.start, work: works[0] ? works[0].id : null, rows, T, pending: { handovers: handPend, expenses: ev.filter(x => x.kind === 'exp'), requests: ev.filter(x => x.kind !== 'exp'), devices: ctx.devPending ? ctx.devPending() : [],
      corrections: db.prepare("SELECT * FROM corrections WHERE status='pending' ORDER BY at").all().map(pubCorr), unknownBy: unknownBy(S, C).length } };
  });

  // ---- ״מי אסף״ שלא צוין: רשימה לתיקון. המנהל בוחר מי אסף בפועל — נשמר בשורה המקורית (שדה by), אותו שדה שקיים היום ----
  const unknownBy = (S, C, from, to) => S.L.recs.map(rc => effRec(rc, S.L)).filter(rc => rc && rc.got > 0.005 && !rc.byk).map(rc => {
    const d = recDate(rc); if (!d || d < C.start || (from && d < from) || (to && d > to)) return null;
    const refs = (rc.refs || []).map(ref => { const a = S.byId.get(ref.id); const e = a && (a[ref.arr] || [])[ref.i]; return e ? { id: ref.id, i: ref.i, k: e._k || '', kind: a.kind } : null; }).filter(Boolean);
    return refs.length ? { date: d, n: rc.n, c: rc.rc, ck: rc.rck, got: rc.got, due: rc.due, t: rc.t || '', refs } : null;
  }).filter(Boolean).sort((p, q) => q.date.localeCompare(p.date) || p.c.localeCompare(q.c, 'he') || String(p.t).localeCompare(String(q.t)));
  r.get('/api/between/unknown-by', (req, res, { user, q }) => {
    need(can.finance(user));
    const S = source(), C = cfg();
    const items = unknownBy(S, C, q.get('from'), q.get('to'));
    // שמות לבחירה: כל הגובים + שליחים שכבר הופיעו ב״מי אסף״
    const names = new Map(knownCollectors().map(c => [collKey(c), cleanColl(c)]));
    S.L.recs.forEach(rc => { if (rc.byk && rc.byk !== LG_SELF && rc.by && !names.has(collKey(stripInv(rc.by)))) names.set(collKey(stripInv(rc.by)), stripInv(rc.by)); });
    return { start: C.start, items, names: [...names.values()].filter(Boolean).sort((a, b) => a.localeCompare(b, 'he')) };
  });
  r.post('/api/between/set-by', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לקבוע מי אסף');
    return tx(() => once(body.opId, user, () => {
      const raw = String(body.by || '').trim(); if (!raw) throw err(400, 'בחר מי אסף');
      if (raw.length > 40) throw err(400, 'השם ארוך מדי');
      let done = 0; const items = [];
      for (const g of [].concat(body.items || [])) {
        for (const ref of [].concat(g.refs || [])) {
          const d = getDoc('accounts', String(ref.id || '')); if (!d || d.deleted) continue;
          const data = JSON.parse(JSON.stringify(d.data)), arr = data.entries || [];
          const e = (ref.k && arr.find(x => x && x._k === ref.k)) || arr[ref.i]; if (!e) continue;
          if (String(e.by || '').trim()) continue; // כבר צוין בינתיים — לא דורסים
          const self = raw === LG_SELF || collKey(raw) === collKey(cleanColl(e.c));
          e.by = self ? LG_SELF : raw; data.updatedAt = now();
          putDoc('accounts', d.id, data, { user, action: 'מי אסף — תיקון', item: e.n });
          items.push(`${e.n} (${dmyS(d.data.date)}) ← ${self ? 'הגובה עצמו (' + cleanColl(e.c) + ')' : raw}`); done++;
        }
      }
      if (done) { logAudit({ user, action: 'קביעת ״מי אסף״ לגביות שלא צוין בהן', col: 'accounts', item: items.length + ' שורות', after: { by: raw }, note: items.slice(0, 20).join(' · ') }); ping(); }
      return { ok: true, changed: done };
    }));
  });

  // ---- סגירת יום (מנהל) / פתיחה מחדש (בעל התוכנה בלבד, עם סיבה) ----
  r.post('/api/between/close', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לסגור יום');
    return tx(() => once(body.opId, user, () => { const out = closeDay(body.c, body.date, user, source()); ping(); return out; }));
  });
  r.post('/api/between/close-all', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לסגור יום');
    const d = String(body.date || ''), S = source();
    return tx(() => once(body.opId, user, () => {
      const closed = [], skipped = [];
      for (const c of [].concat(body.cs || [])) { try { const o = closeDay(c, d, user, S); if (!o.already) closed.push(cleanColl(c)); } catch (e) { if (!e.status) throw e; skipped.push({ c: cleanColl(c), why: e.message }); } }
      ping(); return { ok: true, closed, skipped };
    }));
  });
  r.post('/api/between/reopen', (req, res, { user, body }) => {
    need(can.users(user), 'רק בעל התוכנה יכול לפתוח מחדש יום סגור');
    const ck = collKey(cleanColl(body.c)), d = String(body.date || ''), note = String(body.note || '').trim().slice(0, 200);
    if (note.length < 3) throw err(400, 'כתוב למה פותחים מחדש את היום');
    const x = db.prepare('SELECT * FROM dayclose WHERE ck=? AND date=?').get(ck, d); if (!x || x.status !== 'closed') return { ok: true, already: true };
    db.prepare("UPDATE dayclose SET status='reopened', reopen_by=?, reopen_at=?, reopen_note=? WHERE ck=? AND date=?").run(user.name, now(), note, ck, d);
    logAudit({ user, action: 'פתיחה מחדש של יום סגור', col: 'dayclose', doc_id: ck + '|' + d, item: x.c, before: JSON.parse(x.snap || '{}'), note: dmyS(d) + ' · ' + note });
    ping(); return { ok: true };
  });

  // ---- בקשות תיקון: הגובה מבקש, המנהל מסמן ״טופל״ (אחרי שתיקן במקום המתאים) או ״נדחה״ עם הסבר ----
  r.post('/api/between/correction', (req, res, { user, body }) => {
    if (user.role === 'collector' && user.collector_name) return tx(() => once(body.opId, user, () => addCorrection({ c: user.collector_name, body, user, src: 'collector' })));
    throw err(403, 'בקשת תיקון נשלחת מהגובה');
  });
  r.post('/api/between/correction/:id/decide', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לטפל בבקשת תיקון');
    return tx(() => once(body.opId, user, () => {
      const x = db.prepare('SELECT * FROM corrections WHERE id=?').get(params.id); if (!x) throw err(404, 'הבקשה לא נמצאה');
      if (x.status !== 'pending') return { ok: true, already: true, status: x.status };
      const st = body.done ? 'done' : 'rejected', note = String(body.note || '').trim().slice(0, 300);
      if (!body.done && note.length < 2) throw err(400, 'כתוב לגובה למה הבקשה נדחתה');
      db.prepare('UPDATE corrections SET status=?, dec_by=?, dec_at=?, dec_note=? WHERE id=?').run(st, user.name, now(), note, x.id);
      logAudit({ user, action: body.done ? 'בקשת תיקון — טופלה' : 'בקשת תיקון — נדחתה', col: 'corrections', doc_id: x.id, item: x.c, before: { status: 'pending' }, after: { status: st }, note: x.note + (note ? ' · ' + note : '') });
      ping(); return { ok: true, status: st };
    }));
  });
  r.get('/api/between/account', (req, res, { user, q }) => {
    if (can.finance(user)) return account(q.get('c') || '', q.get('from'), q.get('to'));
    if (user.role === 'collector' && user.collector_name) return account(user.collector_name, q.get('from'), q.get('to')); // גובה מחובר — רק החשבון שלו, לא משנה מה נשלח בכתובת
    throw err(403, 'אין הרשאה');
  });
  r.post('/api/between/handover', (req, res, { user, body }) => {
    if (can.finance(user)) return tx(() => once(body.opId, user, () => addHandover({ c: body.c, amount: body.a, note: body.note, date: body.date, src: 'manager', user, status: 'approved' })));
    if (user.role === 'collector' && user.collector_name) return tx(() => once(body.opId, user, () => addHandover({ c: user.collector_name, amount: body.a, note: body.note, date: todayIL(), src: 'collector', user, status: 'pending' })));
    throw err(403, 'אין הרשאה');
  });
  r.post('/api/between/handover/:id/decide', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לאשר קבלת כסף');
    return tx(() => once(body.opId, user, () => decide(params.id, !!body.approve, body.note, user)));
  });
  // ״שולם על ידי המנהל״ — אותו סימון שקיים ביומן גובים (״שולם מתוך כספי האיסוף״ לא מסומן = nf), ברשימת האיסוף ובעותק המקושר
  r.post('/api/between/expense-paid', (req, res, { user, body }) => {
    need(can.finance(user));
    return tx(() => once(body.opId, user, () => {
      const key = String(body.key || ''), date = String(body.date || ''), nf = !!body.byManager; if (!key || !ISO.test(date)) throw err(400, 'חסרים פרטים');
      let n = 0, item = '';
      for (const d of listDocs('accounts').filter(x => !x.deleted && x.data.date === date && (x.data.kind === 'work' || x.data.kind === 'collectors'))) {
        const data = JSON.parse(JSON.stringify(d.data)); let ch = false;
        const set = (x) => { if (!!x.nf === nf) return; if (nf) x.nf = 1; else delete x.nf; ch = true; item = item || (x.c + ' · ' + x.n + ' ' + F(x.a)); };
        if (d.data.kind === 'work') (data.expenses || []).forEach(x => { if (x && x._k === key) set(x); });
        else (data.entries || []).forEach(x => { if (x && x.k === 'e' && (x.xk === key || x._k === key)) set(x); });
        if (ch) { data.updatedAt = now(); putDoc('accounts', d.id, data, { user, action: nf ? 'הוצאה ששולמה על ידי המנהל' : 'הוצאה מכספי הגבייה', item }); n++; }
      }
      if (n) logAudit({ user, action: nf ? 'סימון הוצאה כשולמה על ידי המנהל' : 'ביטול סימון ״שולמה על ידי המנהל״', col: 'accounts', item: key, before: { nf: !nf }, after: { nf }, note: item });
      return { ok: true, changed: n };
    }));
  });
  r.get('/api/between/config', (req, res, { user }) => { need(can.finance(user)); return cfg(); });
  r.post('/api/between/config', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לשנות יתרת פתיחה');
    return once(body.opId, user, () => {
      const C = cfg(), before = JSON.parse(JSON.stringify(C));
      if (body.start !== undefined) { if (!ISO.test(body.start)) throw err(400, 'תאריך לא תקין'); C.start = body.start; }
      if (body.c !== undefined) {
        const ck = collKey(cleanColl(body.c)); if (!ck) throw err(400, 'חסר שם גובה');
        const raw = String(body.open ?? '').trim();
        if (raw === '') delete C.open[ck]; else { const a = r2(num(raw)); if (!isFinite(a) || !/\d/.test(raw)) throw err(400, 'הסכום לא מובן'); C.open[ck] = { a, c: cleanColl(body.c), by: user.name, at: now() }; }
      }
      C.at = now(); kvSet('between_cfg', C);
      logAudit({ user, action: 'החשבון בינינו — הגדרות', col: 'kv', doc_id: 'between_cfg', item: body.c ? cleanColl(body.c) : 'תאריך התחלה', before: body.c ? { open: before.open[collKey(cleanColl(body.c))]?.a ?? null } : { start: before.start }, after: body.c ? { open: C.open[collKey(cleanColl(body.c))]?.a ?? null } : { start: C.start } });
      ping();
      return C;
    });
  });

  // ---- דף הגבייה של הגובה (קישור אישי): אותו חשבון, רק של הגובה של הקישור ----
  const linkUser = (token) => {
    if (!ctx.collByTok) throw err(503, 'נסה שוב בעוד רגע');
    const B = ctx.collByTok(token);
    return { B, who: { id: 'clink:' + String(token).slice(0, 8), name: B.L.data.c + ' (דף הגבייה)' } };
  };
  r.get('/api/public/coll/:token/between', (req, res, { params, q }) => {
    const { B } = linkUser(params.token);
    return account(B.L.data.c, q.get('from'), q.get('to'));
  });
  r.post('/api/public/coll/:token/handover', (req, res, { params, body }) => {
    const { B, who } = linkUser(params.token);
    if (!B.perm && B.date && B.date < todayIL()) throw err(403, 'זה קישור של יום שעבר — לצפייה בלבד. לדיווח מסירה פתח את ״הגבייה שלי״ או פנה למשרד.');
    const id = body.opId ? 'hl' + String(params.token).slice(0, 8) + String(body.opId).replace(/[^\w-]/g, '').slice(0, 60) : undefined;
    return tx(() => addHandover({ id, c: B.L.data.c, amount: body.a, note: body.note, date: todayIL(), src: 'collector', user: who, status: 'pending' }));
  });
  r.post('/api/public/coll/:token/correction', (req, res, { params, body }) => {
    const { B, who } = linkUser(params.token);
    if (!B.perm && B.date && B.date < todayIL()) throw err(403, 'זה קישור של יום שעבר — לצפייה בלבד. לבקשת תיקון פתח את ״הגבייה שלי״ או פנה למשרד.');
    const id = body.opId ? 'cl' + String(params.token).slice(0, 8) + String(body.opId).replace(/[^\w-]/g, '').slice(0, 60) : undefined;
    return tx(() => addCorrection({ id, c: B.L.data.c, body, user: who, src: 'collector' }));
  });
}

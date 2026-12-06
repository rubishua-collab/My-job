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

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const F = (n) => (Math.round((+n || 0) * 100) / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪';

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, newId, now, logAudit, kvGet, kvSet, bus } = ctx;
  db.exec(`CREATE TABLE IF NOT EXISTS handovers(id TEXT PRIMARY KEY, ck TEXT NOT NULL, c TEXT NOT NULL, date TEXT NOT NULL, amount REAL NOT NULL, note TEXT,
    status TEXT NOT NULL, src TEXT, by TEXT, at INTEGER NOT NULL, dec_by TEXT, dec_at INTEGER, dec_note TEXT)`);
  db.exec('CREATE INDEX IF NOT EXISTS handovers_ck ON handovers(ck, date)');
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
  const source = () => {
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

  // כל התנועות של גובה אחד (מתאריך ההתחלה). מחזיר רשימה ממוינת, כל תנועה עם השפעה על היתרה (eff) — 0 לממתינות / לא נכללות.
  function movesOf(ck, S, C) {
    const { L, byId } = S, start = C.start, pend = pendingExpKeys(), out = [];
    for (const rc of L.recs) {
      if (!(rc.got > 0.005)) continue;
      const d = recDate(rc); if (!d || d < start) continue;
      // מי מחזיק את הכסף: ״הגובה עצמו״ / לא צוין ⟵ הגובה האחראי; שם של גובה אחר ⟵ אותו גובה; שליח ⟵ אצל השליח (עד העברה)
      let holder = '', note = '';
      if (rc.byk === LG_SELF) holder = rc.rck;
      else if (!rc.byk) { holder = rc.rck; note = 'לא צוין מי אסף — נספר אצל הגובה האחראי'; }
      else holder = collKey(stripInv(rc.by));
      if (holder !== ck) continue;
      const partial = rc.st === 'part';
      out.push({ kind: 'got', date: d, t: rc.t || '', n: rc.n, a: rc.got, eff: rc.got, note: [rc.rck !== ck ? 'עבור ' + (rc.rc || 'ללא גובה') : '', partial ? `חלקי מתוך ${F(rc.due)}` : '', note].filter(Boolean).join(' · ') });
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
      out.push({ kind: x.nf ? 'xmgr' : pending ? 'xpend' : 'exp', date: d, n: x.n, a: x.a, eff: x.nf || pending ? 0 : -x.a, key: k.key, work: k.work,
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
    const rs = S.L.recs.filter(rc => rc.rck === ck && (rc.dates || [rc.date]).some(d => d >= from && d <= to));
    return { due: r2(sum(rs.map(x => x.due))), left: r2(sum(rs.map(x => Math.max(0, r2(x.due - x.got))))), n: rs.length };
  }
  function account(cName, from, to, S = source()) {
    const C = cfg(), ck = collKey(cleanColl(cName)), today = todayIL();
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
      period: { before, after, got: T(['got']), trin: T(['trin']), trout: T(['trout']), exp: T(['exp']), xpend: T(['xpend']), xmgr: T(['xmgr']), hand: T(['hand']), hpend: T(['hpend']), ...leftOf(ck, S, from, to) },
      moves: inR,
    };
  }
  ctx.betweenAccount = account;

  // ---- מסירות כסף ----
  const addHandover = ({ c, amount, note, date, src, user, status, id }) => {
    const ck = collKey(cleanColl(c)); if (!ck) throw err(400, 'חסר שם גובה');
    const a = r2(num(amount)); if (!(a > 0)) throw err(400, 'כתוב סכום למסירה בש״ח'); if (a > 1e6) throw err(400, 'הסכום גבוה מדי — בדוק את המספר');
    const d = ISO.test(date || '') ? date : todayIL(); if (d > todayIL()) throw err(400, 'אי אפשר לרשום מסירה לתאריך עתידי');
    if (d < cfg().start) throw err(400, `החשבון מתחיל ב-${cfg().start.split('-').reverse().join('.')} — אי אפשר לרשום לפני`);
    const t = now(), hid = id || 'h' + newId();
    const ex = db.prepare('SELECT * FROM handovers WHERE id=?').get(hid); if (ex) return { ok: true, id: hid, existing: true, status: ex.status };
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
    const rows = [...keys.values()].map(c => { const A = account(c, date, date, S); return { c: A.c, ck: A.ck, due: A.period.due, n: A.period.n, got: A.period.got, left: A.period.left, exp: A.period.exp, xpend: A.period.xpend, hand: A.period.hand, hpend: A.period.hpend, bal: A.period.after, toHand: A.now.toHand, pendingHand: A.now.pendingHand, open: A.open, openSet: A.openSet }; })
      .filter(x => x.n || x.got || x.exp || x.xpend || x.hand || x.hpend || Math.abs(x.toHand) > 0.004 || x.openSet)
      .sort((p, q) => (q.due - p.due) || p.c.localeCompare(q.c, 'he'));
    const T = {}; ['due', 'got', 'left', 'exp', 'xpend', 'hand', 'hpend', 'bal'].forEach(k => { T[k] = r2(sum(rows.map(x => x[k]))); });
    const handPend = db.prepare("SELECT * FROM handovers WHERE status='pending' ORDER BY at").all().map(h => ({ id: h.id, c: h.c, date: h.date, a: h.amount, note: h.note, by: h.by, at: h.at }));
    const ev = db.prepare("SELECT id, at, date, c, kind, text, after, key, work FROM cev WHERE (kind='exp' AND seen=0) OR (kind IN ('req','delreq','xreq','xdel') AND status='pending') ORDER BY id").all()
      .map(x => ({ id: x.id, at: x.at, date: x.date, c: x.c, kind: x.kind, text: x.text, a: (() => { try { return num(JSON.parse(x.after || '{}').a); } catch { return 0; } })(), key: x.key, work: x.work }));
    const works = listDocs('accounts').filter(x => !x.deleted && x.data.kind === 'work' && x.data.date === date).sort((p, q) => ((q.data.entries || []).length - (p.data.entries || []).length) || ((q.data.updatedAt || 0) - (p.data.updatedAt || 0)));
    return { date, today: todayIL(), start: C.start, work: works[0] ? works[0].id : null, rows, T, pending: { handovers: handPend, expenses: ev.filter(x => x.kind === 'exp'), requests: ev.filter(x => x.kind !== 'exp'), devices: ctx.devPending ? ctx.devPending() : [] } };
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
}

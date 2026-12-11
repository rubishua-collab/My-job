// ניתוב כספים וחשבון שותף מפורט.
// כל תקבול מלקוח נרשם מיד (חוב הלקוח יורד). לאן הכסף מיועד — החזר מלאי, החזר הוצאות לפי קטגוריה, החזר השקעה, תשלום רווח שאושר,
// הפקדה לקופה או לבנק — נקבע בניתוב. שותף מציע; רק המנהל הראשי מאשר, משנה, דוחה או מבטל (נאכף גם במסד הנתונים).
// החוב של העסק לשותף יורד רק בסכום שנותב, אושר ובוצע בפועל. כסף שאצל שותף אחד ומיועד לאחר נשאר ״ממתין להעברה״ עד שהועבר.
// כל הסכומים באגורות שלמות.
import { err, toAg, ils, todayIL, clean, dmy, hhmm } from './util.js';
import { splitBy } from './capital.js';

export const STOCK_CAT = 'רכישת מלאי';
export const PURPOSE = { stock: 'החזר רכישת מלאי', expense: 'החזר הוצאות ששולמו מהכיס', capital: 'החזר השקעה', profit: 'תשלום רווח שאושר', cash: 'הפקדה לקופת העסק', bank: 'הפקדה לחשבון הבנק' };
const PAYOUT_KIND = { stock: 'reimburse', expense: 'reimburse', capital: 'capital_return', profit: 'withdrawal' };
const ORDER = ['stock', 'expense', 'capital', 'profit'];
const ORDER_LABEL = { stock: 'החזר עלות רכישת המלאי', expense: 'החזר יתר ההוצאות', capital: 'החזר השקעות שטרם הוחזרו', profit: 'חלוקת רווחים לפי האחוזים' };
const LINE_STATE = { proposed: 'מוצע', done: 'בוצע', awaiting: 'אושר · ממתין להעברה בפועל', transferred: 'הועבר בפועל', void: 'בוטל' };

export function registerRouting(app) {
  const { db, r, act, ledger, kvGet, kvSet, isOwner } = app;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const partners = () => all('SELECT * FROM partners ORDER BY sort, id');
  const ownerName = () => one("SELECT name FROM users WHERE role='owner' AND deleted_at IS NULL ORDER BY id LIMIT 1")?.name || 'המנהל הראשי';
  const since = () => Number(JSON.parse(one("SELECT v FROM kv WHERE k='routing_since'")?.v || '0'));
  const settings = () => kvGet('settings') || {};
  const order = () => { const o = settings().routingOrder; return Array.isArray(o) && o.length === 4 && ORDER.every(k => o.includes(k)) ? o : ORDER; };
  app.receiptsDirect = () => settings().receiptsDirect !== false;
  const statusLabel = (s) => ({ pending: `🟠 ממתין לאישור ${ownerName()}`, approved: `🟢 אושר על ידי ${ownerName()}`, rejected: `🔴 נדחה על ידי ${ownerName()}`, cancelled: '⚪ בוטל לפני החלטה', reversed: '↩️ בוטל בתנועת תיקון' })[s] || s;
  const custName = (id) => one('SELECT name FROM customers WHERE id=?', id)?.name || '';
  // מי מחליט: המנהל הראשי עצמו, או המנהל שאישר בקשה של שותף (מנגנון הבקשות הקיים)
  const deciderOf = (c) => isOwner(c.user) ? { id: c.user.id, name: c.user.name } : c.approval?.by ? { id: c.approval.by, name: c.approval.name } : null;

  // התראות נשלחות רק אחרי שהפעולה נשמרה
  const notes = [];
  app.onAfterAct(() => { const q = notes.splice(0); for (const f of q) { try { f(); } catch (e) { console.error(e); } } });
  const later = (c, f) => { if (!c.approval?.simulate) notes.push(f); };

  // ---------- הוצאות ששותף שילם מכיסו, לפי קטגוריה, וכמה מכל אחת הוחזר ----------
  function itemOf(t, pid) {
    const amount = -t.amount;
    const base = { txn: t.id, date: t.date, time: hhmm(t.created_at), amount, paidBy: app.pname(pid), kind: t.kind };
    if (t.ref_type === 'expense') {
      const e = one('SELECT * FROM expenses WHERE id=?', t.ref_id) || {};
      return { ...base, refType: 'expense', refId: t.ref_id, category: clean(e.category, 40) || 'הוצאה אחרת', date: e.date || t.date, time: e.time || base.time, description: e.description || '',
        payee: e.payee || '', method: e.method || '', customer: e.customer_id ? custName(e.customer_id) : '', customerId: e.customer_id || null, attachment: e.attachment || null, link: `#/expenses?id=${t.ref_id}` };
    }
    if (t.ref_type === 'purchase') {
      const p = one('SELECT pu.*, pr.name product, s.name supplier FROM purchases pu LEFT JOIN products pr ON pr.id=pu.product_id LEFT JOIN suppliers s ON s.id=pu.supplier_id WHERE pu.id=?', t.ref_id) || {};
      return { ...base, refType: 'purchase', refId: t.ref_id, category: STOCK_CAT, description: `רכישה ${t.ref_id}: ${p.qty || ''} יח׳ ${p.product || ''}${p.doc_no ? ` · אסמכתה ${p.doc_no}` : ''}`, payee: p.supplier || '',
        customer: '', attachment: p.attachment || null, link: `#/purchase/${t.ref_id}` };
    }
    if (t.ref_type === 'supplier_payment') {
      const x = one('SELECT sp.*, s.name supplier FROM supplier_payments sp LEFT JOIN suppliers s ON s.id=sp.supplier_id WHERE sp.id=?', t.ref_id) || {};
      return { ...base, refType: 'supplier_payment', refId: t.ref_id, category: STOCK_CAT, description: `תשלום לספק${x.note ? ': ' + x.note : ''}`, payee: x.supplier || '', method: x.method || '', customer: '', attachment: x.attachment || null, link: x.supplier_id ? `#/supplier/${x.supplier_id}` : '' };
    }
    return { ...base, refType: t.ref_type, refId: t.ref_id, category: 'אחר', description: t.memo || '', payee: '', customer: '', attachment: null, link: '' };
  }
  function pocketOf(pid) {
    const rows = all(`SELECT t.id, t.kind, t.date, t.created_at, t.ref_type, t.ref_id, t.memo, e.amount FROM entries e JOIN txns t ON t.id=e.txn_id
      WHERE e.account=? AND t.reverses IS NULL AND NOT EXISTS (SELECT 1 FROM txns x WHERE x.reverses=t.id) ORDER BY t.date, t.id`, `pay:${pid}`);
    const items = rows.filter(x => x.amount < 0).map(x => ({ ...itemOf(x, pid), reimbursed: 0 }));
    const reimbs = rows.filter(x => x.amount > 0).map(x => {
      const p = x.ref_type === 'payout' ? one('SELECT * FROM payouts WHERE id=?', x.ref_id) : null;
      const g = p?.routing_line_id ? one('SELECT g.id, g.receipt_id FROM routing_lines l JOIN routings g ON g.id=l.routing_id WHERE l.id=?', p.routing_line_id) : null;
      return { txn: x.id, date: x.date, amount: x.amount, category: p?.category || null, payoutId: p?.id || null, source: p ? app.srcName(p.source) : '', routingId: g?.id || null, receiptId: g?.receipt_id || null, note: p?.note || x.memo || '', cover: [] };
    });
    const left = (it) => it.amount - it.reimbursed;
    // החזר עם קטגוריה מכסה קודם את אותה קטגוריה (מהוותיק לחדש); החזר כללי (מלפני השדרוג) — מהוותיק לחדש בכל הקטגוריות
    for (const rb of reimbs) {
      let a = rb.amount;
      const take = (pool) => { for (const it of pool) { if (!a) break; const x = Math.min(a, left(it)); if (x > 0) { it.reimbursed += x; a -= x; const c = rb.cover.find(z => z.category === it.category); if (c) c.amount += x; else rb.cover.push({ category: it.category, amount: x }); } } };
      if (rb.category) take(items.filter(i => i.category === rb.category));
      take(items);
      if (a > 0) rb.cover.push({ category: 'אחר', amount: a });
    }
    items.forEach(i => { i.left = left(i); });
    const cats = new Map();
    const cat = (k) => { if (!cats.has(k)) cats.set(k, { category: k, paid: 0, reimbursed: 0, left: 0, items: [], reimbs: [] }); return cats.get(k); };
    for (const i of items) { const c = cat(i.category); c.paid += i.amount; c.reimbursed += i.reimbursed; c.left += i.left; c.items.push(i); }
    for (const rb of reimbs) for (const cv of rb.cover) { const c = cat(cv.category); if (cv.category === 'אחר' && !c.items.length) c.reimbursed += cv.amount; c.reimbs.push({ ...rb, portion: cv.amount }); }
    // מלאי קודם, אחר כך לפי הסכום
    const list = [...cats.values()].sort((a, b) => (b.category === STOCK_CAT) - (a.category === STOCK_CAT) || b.paid - a.paid);
    return { items, reimbs, cats: list, paid: items.reduce((s, i) => s + i.amount, 0), reimbursed: reimbs.reduce((s, x) => s + x.amount, 0), left: items.reduce((s, i) => s + i.left, 0) };
  }
  app.pocketOf = pocketOf;

  // ---------- כמה עוד מגיע לכל שותף, לפי מטרה וקטגוריה (בניכוי ניתובים ממתינים ומאושרים שטרם הועברו) ----------
  const keyOf = (purpose, pid, cat) => `${purpose}|${pid || ''}|${purpose === 'expense' ? cat : ''}`;
  function reserved(exclude = 0) {
    const m = new Map();
    for (const l of all(`SELECT l.* FROM routing_lines l JOIN routings g ON g.id=l.routing_id WHERE g.kind='route' AND g.id<>?
      AND ((g.status='pending' AND l.state='proposed') OR (g.status='approved' AND l.state='awaiting'))`, exclude)) {
      const k = keyOf(l.purpose, l.partner_id, l.category); m.set(k, (m.get(k) || 0) + l.amount);
    }
    return m;
  }
  function needs(exclude = 0) {
    const R = reserved(exclude), res = (k) => R.get(k) || 0;
    return partners().map(p => {
      const po = pocketOf(p.id);
      const st = po.cats.find(c => c.category === STOCK_CAT);
      const stock = { left: st?.left || 0, reserved: res(keyOf('stock', p.id)) };
      const expenses = po.cats.filter(c => c.category !== STOCK_CAT && c.left > 0).map(c => ({ category: c.category, left: c.left, reserved: res(keyOf('expense', p.id, c.category)) }));
      const cp = app.capitalOf(p.id) || { invested: 0, returned: 0, due: 0 };
      const capital = { invested: cp.invested, returned: cp.returned, outstanding: Math.max(0, cp.invested - cp.returned), due: cp.due, reserved: res(keyOf('capital', p.id)) };
      const profit = { due: Math.max(0, -app.bal(`dist:${p.id}`)), reserved: res(keyOf('profit', p.id)) };
      for (const x of [stock, ...expenses]) x.avail = Math.max(0, x.left - x.reserved);
      capital.avail = Math.max(0, Math.min(capital.due, capital.outstanding) - capital.reserved);
      profit.avail = Math.max(0, profit.due - profit.reserved);
      const pocketLeft = po.left;
      return { id: p.id, name: p.name, pct: p.profit_bp / 100, stock, expenses, capital, profit, pocketLeft, owed: pocketLeft + capital.outstanding };
    });
  }
  app.routingNeeds = needs;

  // ---------- הצעה אוטומטית לפי סדר העדיפויות ----------
  function suggest(amount, src, exclude = 0) {
    const N = needs(exclude), ord = order();
    const held = /^held:(\d+)$/.exec(src || '');
    // קודם החובות לשותף שהכסף כבר אצלו (קיזוז בלי להעביר כסף), אחר כך שאר השותפים
    const ps = held ? [...N.filter(p => p.id === Number(held[1])), ...N.filter(p => p.id !== Number(held[1]))] : N;
    const lines = []; let left = amount;
    const add = (purpose, pid, category, need) => { const a = Math.min(left, Math.max(0, need)); if (a > 0) { lines.push({ purpose, partnerId: pid, category, amount: a }); left -= a; } };
    const debtLeft = () => N.reduce((s, p) => s + p.stock.avail + p.expenses.reduce((a, e) => a + e.avail, 0), 0) - lines.filter(l => l.purpose === 'stock' || l.purpose === 'expense').reduce((s, l) => s + l.amount, 0);
    let profitBlocked = false;
    for (const k of ord) for (const p of ps) {
      if (k === 'stock') add('stock', p.id, STOCK_CAT, p.stock.avail);
      if (k === 'expense') for (const e of p.expenses) add('expense', p.id, e.category, e.avail);
      if (k === 'capital') add('capital', p.id, null, p.capital.avail);
      // אין חלוקת רווחים אוטומטית כל עוד לא הוחזרו המלאי וההוצאות
      if (k === 'profit') { if (debtLeft() > 0) { profitBlocked = profitBlocked || p.profit.avail > 0; continue; } add('profit', p.id, null, p.profit.avail); }
    }
    if (left > 0 && (src === 'cash' || src === 'bank')) { lines.push({ purpose: src, partnerId: null, category: null, amount: left }); left = 0; }
    return { lines, unrouted: left, order: ord, profitBlocked };
  }

  // ---------- כמה מהקבלה כבר נותב ----------
  const routedOf = (receiptId, exclude = 0) => one(`SELECT COALESCE(SUM(l.amount),0) s FROM routing_lines l JOIN routings g ON g.id=l.routing_id
    WHERE g.receipt_id=? AND g.kind='route' AND g.status IN ('pending','approved') AND l.state<>'void' AND g.id<>?`, receiptId, exclude).s;
  const pendingOf = (receiptId) => one(`SELECT COALESCE(SUM(l.amount),0) s FROM routing_lines l JOIN routings g ON g.id=l.routing_id
    WHERE g.receipt_id=? AND g.kind='route' AND g.status='pending' AND l.state<>'void'`, receiptId).s;

  // ---------- בדיקת שורות ניתוב: כל שורה מול היתרה שעוד מגיעה, והסך מול מה שהתקבל ----------
  function validate(input, { receipt, src, exclude = 0 }) {
    if (!Array.isArray(input) || !input.length) throw err(400, 'יש להזין לפחות שורת ניתוב אחת');
    if (input.length > 60) throw err(400, 'יותר מדי שורות ניתוב');
    const N = needs(exclude);
    const merged = new Map();
    for (const raw of input) {
      const purpose = String(raw.purpose || '');
      if (!PURPOSE[purpose]) throw err(400, 'מטרת ניתוב לא תקינה');
      const amount = typeof raw.agorot === 'number' ? raw.agorot : toAg(raw.amount);
      if (!Number.isInteger(amount) || amount < 0) throw err(400, 'סכום ניתוב לא תקין');
      if (!amount) continue;
      let pid = null, category = null;
      if (PAYOUT_KIND[purpose]) { pid = app.partner(raw.partnerId).id; }
      if (purpose === 'stock') category = STOCK_CAT;
      if (purpose === 'expense') { category = clean(raw.category, 40); if (!category) throw err(400, 'יש לבחור את סוג ההוצאה להחזר'); }
      const k = keyOf(purpose, pid, category);
      const prev = merged.get(k);
      merged.set(k, { purpose, partnerId: pid, category, amount: (prev?.amount || 0) + amount, doneNow: !!(raw.doneNow || prev?.doneNow) });
    }
    const lines = [...merged.values()];
    if (!lines.length) throw err(400, 'יש להזין סכום לניתוב');
    for (const l of lines) {
      if (!PAYOUT_KIND[l.purpose]) continue;
      const p = N.find(x => x.id === l.partnerId);
      const who = p.name;
      if (l.purpose === 'stock' && l.amount > p.stock.avail) throw err(409, `החזר רכישת מלאי ל${who}: נותרו להחזר ${ils(p.stock.avail)}${p.stock.reserved ? ` (עוד ${ils(p.stock.reserved)} כבר בניתוב אחר)` : ''}. אי אפשר להחזיר יותר מהיתרה.`, { kind: 'over_repay' });
      if (l.purpose === 'expense') {
        const e = p.expenses.find(x => x.category === l.category);
        if (!e || l.amount > e.avail) throw err(409, `החזר ״${l.category}״ ל${who}: נותרו להחזר ${ils(e?.avail || 0)}. אי אפשר להחזיר יותר מהיתרה.`, { kind: 'over_repay' });
      }
      if (l.purpose === 'capital' && l.amount > p.capital.avail) throw err(409, `החזר השקעה ל${who}: אפשר עכשיו עד ${ils(p.capital.avail)} (השקעה שטרם הוחזרה ${ils(p.capital.outstanding)}; ההחזר משתחרר רק לפי מה שהתקבולים כבר החזירו מעלות הסחורה).`, { kind: 'over_repay' });
      if (l.purpose === 'profit' && l.amount > p.profit.avail) throw err(409, `תשלום רווח ל${who}: רווח שאושר וטרם שולם ${ils(p.profit.avail)}. רווח חדש מאשרים קודם בהתחשבנות השותפים.`, { kind: 'over_repay' });
    }
    const total = lines.reduce((s, l) => s + l.amount, 0);
    if (receipt) {
      const free = receipt.amount - routedOf(receipt.id, exclude);
      if (total > free) throw err(409, `אי אפשר לנתב יותר מהסכום שהתקבל: התקבלו ${ils(receipt.amount)}, ${free < receipt.amount ? `כבר נותבו ${ils(receipt.amount - free)}, ` : ''}נשארו לניתוב ${ils(free)} וביקשת ${ils(total)}.`, { kind: 'over_route' });
    }
    void src;
    return { lines, total };
  }

  // ---------- לפני ואחרי: החוב לכל שותף שמושפע ----------
  function impact(lines, exclude = 0) {
    const N = needs(exclude);
    const ids = [...new Set(lines.filter(l => l.partnerId).map(l => Number(l.partnerId)))];
    return ids.map(id => {
      const p = N.find(x => x.id === id);
      const mine = lines.filter(l => Number(l.partnerId) === id);
      const sum = (pur, cat) => mine.filter(l => l.purpose === pur && (!cat || l.category === cat)).reduce((s, l) => s + l.amount, 0);
      const cats = [{ category: STOCK_CAT, before: p.stock.left }, ...p.expenses.map(e => ({ category: e.category, before: e.left }))]
        .map(c => ({ ...c, routed: c.category === STOCK_CAT ? sum('stock') : sum('expense', c.category) })).filter(c => c.before || c.routed).map(c => ({ ...c, after: c.before - c.routed }));
      const capR = sum('capital'), proR = sum('profit');
      const before = p.owed, routed = cats.reduce((s, c) => s + c.routed, 0) + capR;
      return { id, name: p.name, cats, capital: { before: p.capital.outstanding, routed: capR, after: p.capital.outstanding - capR }, profit: { before: p.profit.due, routed: proR, after: p.profit.due - proR },
        before, after: before - routed };
    });
  }

  // ---------- ביצוע שורה שאושרה ----------
  function execLine(c, g, l, { force = false } = {}) {
    const date = todayIL();
    const note = `ניתוב כספים ${g.id}${g.receipt_id ? ` · קבלה ${one('SELECT id FROM receipt_docs WHERE receipt_id=?', g.receipt_id)?.id || g.receipt_id}` : ''}`;
    const setState = (state, extra = {}) => db.prepare('UPDATE routing_lines SET state=?, payout_id=COALESCE(?,payout_id), move_id=COALESCE(?,move_id), done_at=? WHERE id=?')
      .run(state, extra.payout ?? null, extra.move ?? null, state === 'awaiting' ? null : Date.now(), l.id);
    const finalState = force ? 'transferred' : 'done';
    if (l.purpose === 'cash' || l.purpose === 'bank') {
      if (g.src_acc === l.purpose) return setState('done');
      if (!l.done_now && !force) return setState('awaiting');
      const mv = app.recordMove(c, { from: g.src_acc, to: l.purpose, amount: l.amount / 100, date, note });
      db.prepare('UPDATE money_moves SET routing_line_id=? WHERE id=?').run(l.id, mv.id);
      return setState(finalState, { move: mv.id });
    }
    const self = g.src_acc === `held:${l.partner_id}`;
    if (!self && !l.done_now && !force) return setState('awaiting');
    const x = app.recordPayout(c, { kind: PAYOUT_KIND[l.purpose], partnerId: l.partner_id, amount: l.amount / 100, date, source: g.src_acc, note: `${PURPOSE[l.purpose]}${l.category && l.purpose === 'expense' ? ` (${l.category})` : ''} · ${note}` });
    db.prepare('UPDATE payouts SET category=?, routing_line_id=? WHERE id=?').run(l.purpose === 'stock' ? STOCK_CAT : l.purpose === 'expense' ? l.category : null, l.id, x.id);
    return setState(finalState, { payout: x.id });
  }

  const linesOf = (gid) => all('SELECT * FROM routing_lines WHERE routing_id=? ORDER BY id', gid);
  const liveLines = (gid) => linesOf(gid).filter(l => l.state !== 'void');
  const asIn = (l) => ({ purpose: l.purpose, partnerId: l.partner_id, category: l.category, amount: l.amount, doneNow: !!l.done_now });
  const lineText = (l) => `${PURPOSE[l.purpose]}${l.partnerId || l.partner_id ? ` ל${app.pname(l.partnerId || l.partner_id)}` : ''}${l.purpose === 'expense' ? ` (${l.category})` : ''}: ${ils(l.amount)}`;

  function insertLines(gid, lines) {
    const ins = db.prepare('INSERT INTO routing_lines(routing_id,purpose,partner_id,category,amount,done_now) VALUES(?,?,?,?,?,?)');
    for (const l of lines) ins.run(gid, l.purpose, l.partnerId, l.category, l.amount, l.doneNow ? 1 : 0);
  }

  // אישור: (שינוי אם צריך) → סטטוס מאושר → ביצוע השורות. הכול בטרנזקציה אחת של הפעולה.
  function approve(c, g, { lines: edited = null, note = '' } = {}) {
    const dec = deciderOf(c); if (!dec) throw err(403, 'רק המנהל הראשי מאשר ניתוב כספים');
    if (g.status !== 'pending') throw err(409, `הבקשה כבר טופלה (${statusLabel(g.status)})`, { already: g.status });
    const receipt = g.receipt_id ? one('SELECT * FROM receipts WHERE id=?', g.receipt_id) : null;
    if (receipt?.voided_at) throw err(409, 'הקבלה בוטלה. אי אפשר לאשר את הניתוב.');
    let original = null;
    if (edited) {
      const v = validate(edited, { receipt, src: g.src_acc, exclude: g.id });
      original = JSON.stringify(liveLines(g.id).map(asIn));
      db.prepare("UPDATE routing_lines SET state='void' WHERE routing_id=? AND state='proposed'").run(g.id);
      insertLines(g.id, v.lines);
      db.prepare('UPDATE routings SET amount=? WHERE id=?').run(v.total, g.id);
    } else validate(liveLines(g.id).map(asIn).map(l => ({ ...l, agorot: l.amount })), { receipt, src: g.src_acc, exclude: g.id });
    const lines = liveLines(g.id);
    const before = impact(lines.map(asIn), g.id);
    db.prepare("UPDATE routings SET status='approved', decided_by=?, decided_name=?, decided_at=?, decision_note=?, original=COALESCE(?,original), before_snap=?, version=version+1 WHERE id=?")
      .run(dec.id, dec.name, Date.now(), clean(note, 300) || null, original, JSON.stringify(before), g.id);
    for (const l of lines) execLine(c, g, l);
    const after = needs().filter(x => before.some(b => b.id === x.id)).map(x => ({ id: x.id, name: x.name, owed: x.owed, profitDue: x.profit.due }));
    db.prepare('UPDATE routings SET after_snap=? WHERE id=?').run(JSON.stringify(after), g.id);
    const fresh = liveLines(g.id);
    c.audit({ action: original ? 'שינוי ואישור ניתוב כספים' : 'אישור ניתוב כספים', entity: 'routing', id: g.id, customerId: receipt?.customer_id, link: `#/routing/${g.id}`,
      before: { status: 'pending', lines: original ? JSON.parse(original) : fresh.map(asIn), balances: before }, after: { status: 'approved', lines: fresh.map(l => ({ ...asIn(l), state: l.state })), balances: after, by: dec.name } });
    if (g.proposed_by !== dec.id && g.proposed_by !== c.user.id) later(c, () => app.notifyUser(g.proposed_by, { short: original ? 'הניתוב שלך שונה ואושר' : 'הניתוב שלך אושר', detail: `ניתוב ${g.id}${receipt ? ` (${custName(receipt.customer_id)}, ${ils(receipt.amount)})` : ''}: ${fresh.map(lineText).join(' · ')}`, kind: 'request', link: `#/routing/${g.id}` }));
    return { id: g.id, status: 'approved', lines: fresh.map(l => ({ id: l.id, state: l.state })) };
  }

  // יצירת ניתוב (הצעה). מנהל ראשי — מאושר ומבוצע מיד. שותף — ממתין לאישור, והמנהל מקבל התראה.
  function create(c, { receiptId = null, src, lines, note = '', idem = null, kind = 'route', lineId = null }) {
    if (idem) { const prev = one('SELECT id, status FROM routings WHERE idem=?', String(idem).slice(0, 80)); if (prev) return { id: prev.id, status: prev.status, replayed: true }; }
    const receipt = receiptId ? one('SELECT * FROM receipts WHERE id=?', receiptId) : null;
    if (receiptId && !receipt) throw err(404, 'הקבלה לא נמצאה');
    if (receipt?.voided_at) throw err(409, 'הקבלה בוטלה');
    let v = { lines: [], total: 0 };
    if (kind === 'route') v = validate(lines, { receipt, src });
    else { const l = one('SELECT * FROM routing_lines WHERE id=?', lineId); v = { lines: [], total: l.amount }; }
    const id = Number(db.prepare('INSERT INTO routings(receipt_id,kind,line_id,src_acc,amount,status,proposed_by,proposed_name,proposed_at,note,idem) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(receipt?.id ?? null, kind, lineId, src, v.total, 'pending', c.user.id, c.user.name, Date.now(), clean(note, 300) || null, idem ? String(idem).slice(0, 80) : null).lastInsertRowid);
    insertLines(id, v.lines);
    const g = one('SELECT * FROM routings WHERE id=?', id);
    const preview = kind === 'route' ? impact(v.lines, id) : [];
    c.audit({ action: kind === 'route' ? 'הצעת ניתוב כספים' : 'דיווח על העברה בפועל', entity: 'routing', id, customerId: receipt?.customer_id, link: `#/routing/${id}`,
      after: { receiptId: receipt?.id, src, lines: v.lines, balancesPreview: preview } });
    if (deciderOf(c)) return kind === 'route' ? approve(c, g) : approveTransfer(c, g);
    later(c, () => app.notifyOwner({ short: kind === 'route' ? 'ניתוב כספים ממתין לאישורך' : 'העברה בפועל ממתינה לאישורך',
      detail: kind === 'route' ? `${c.user.name}${receipt ? ` · ${custName(receipt.customer_id)} · קבלה ${one('SELECT id FROM receipt_docs WHERE receipt_id=?', receipt.id)?.id || ''} · התקבלו ${ils(receipt.amount)}` : ''} · הכסף ${app.accName(src)}\n${v.lines.map(lineText).join('\n')}`
        : `${c.user.name} מדווח שההעברה בוצעה: ${lineText(asIn(one('SELECT * FROM routing_lines WHERE id=?', lineId)))}`,
      kind: 'request', link: `#/routing/${id}` }));
    return { id, status: 'pending' };
  }
  app.routingCreate = create;
  app.routingPurpose = PURPOSE;

  // העברה בפועל של שורה שאושרה וממתינה (למשל: הכסף אצל דני ומיועד להחזר לרובי)
  function approveTransfer(c, g) {
    const dec = deciderOf(c); if (!dec) throw err(403, 'רק המנהל הראשי מאשר');
    if (g.status !== 'pending') throw err(409, `הבקשה כבר טופלה (${statusLabel(g.status)})`, { already: g.status });
    const l = one('SELECT * FROM routing_lines WHERE id=?', g.line_id);
    if (!l || l.state !== 'awaiting') throw err(409, 'השורה כבר לא ממתינה להעברה');
    const parent = one('SELECT * FROM routings WHERE id=?', l.routing_id);
    db.prepare("UPDATE routings SET status='approved', decided_by=?, decided_name=?, decided_at=?, version=version+1 WHERE id=?").run(dec.id, dec.name, Date.now(), g.id);
    execLine(c, parent, l, { force: true });
    c.audit({ action: 'אישור העברה בפועל של כסף שנותב', entity: 'routing', id: parent.id, link: `#/routing/${parent.id}`, before: { line: l.id, state: 'awaiting' }, after: { state: 'transferred', by: dec.name } });
    if (g.proposed_by !== dec.id) later(c, () => app.notifyUser(g.proposed_by, { short: 'ההעברה אושרה', detail: lineText(asIn(l)), kind: 'request', link: `#/routing/${parent.id}` }));
    return { id: g.id, status: 'approved' };
  }

  function reject(c, g, { reason, note }) {
    const dec = deciderOf(c); if (!dec) throw err(403, 'רק המנהל הראשי דוחה ניתוב כספים');
    if (g.status !== 'pending') throw err(409, `הבקשה כבר טופלה (${statusLabel(g.status)})`, { already: g.status });
    const why = clean(reason, 300); if (!why) throw err(400, 'יש לכתוב סיבת דחייה');
    db.prepare("UPDATE routings SET status='rejected', decided_by=?, decided_name=?, decided_at=?, reason=?, decision_note=?, version=version+1 WHERE id=?").run(dec.id, dec.name, Date.now(), why, clean(note, 300) || null, g.id);
    const receipt = g.receipt_id ? one('SELECT * FROM receipts WHERE id=?', g.receipt_id) : null;
    c.audit({ action: 'דחיית ניתוב כספים', entity: 'routing', id: g.id, customerId: receipt?.customer_id, link: `#/routing/${g.id}`, before: { status: 'pending', lines: liveLines(g.id).map(asIn) }, after: { status: 'rejected', reason: why, note: clean(note, 300) || null } });
    later(c, () => app.notifyUser(g.proposed_by, { short: g.kind === 'route' ? 'הניתוב שלך נדחה' : 'דיווח ההעברה נדחה', detail: `ניתוב ${g.id}: ${why}. הקבלה נשארת בתוקף והכסף נשאר ${app.accName(g.src_acc)} עד לניתוב חדש.`, kind: 'request', link: `#/routing/${g.id}` }));
    return { id: g.id, status: 'rejected' };
  }

  // ביטול ניתוב שאושר: תנועות נגדיות מתועדות לכל מה שבוצע. הקבלה עצמה לא משתנה.
  function reverse(c, g, why) {
    const dec = deciderOf(c); if (!dec) throw err(403, 'רק המנהל הראשי מבטל ניתוב שאושר');
    if (g.status !== 'approved' || g.kind !== 'route') throw err(409, 'אפשר לבטל רק ניתוב שאושר');
    const lines = liveLines(g.id);
    for (const l of lines) {
      if (l.payout_id) { const p = one('SELECT * FROM payouts WHERE id=?', l.payout_id); if (p && !p.voided_at) { ledger.reverse(p.txn_id, { by: c.user.id, reason: `ביטול ניתוב ${g.id}: ${why}` }); db.prepare('UPDATE payouts SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), `ביטול ניתוב ${g.id}: ${why}`, p.id); } }
      if (l.move_id) {
        const m = one('SELECT * FROM money_moves WHERE id=?', l.move_id);
        if (m && !m.voided_at) { if (app.bal(m.to_acc) < m.amount) throw err(409, `אי אפשר לבטל: הכסף שהופקד ל${app.accName(m.to_acc)} כבר יצא משם.`); ledger.reverse(m.txn_id, { by: c.user.id, reason: `ביטול ניתוב ${g.id}: ${why}` }); db.prepare('UPDATE money_moves SET voided_at=?, void_reason=? WHERE id=?').run(Date.now(), `ביטול ניתוב ${g.id}: ${why}`, m.id); }
      }
      db.prepare("UPDATE routing_lines SET state='void' WHERE id=?").run(l.id);
    }
    // דיווחי העברה ממתינים על שורות הניתוב — מבוטלים
    for (const t of all("SELECT id FROM routings WHERE kind='transfer' AND status='pending' AND line_id IN (SELECT id FROM routing_lines WHERE routing_id=?)", g.id)) db.prepare("UPDATE routings SET status='cancelled' WHERE id=?").run(t.id);
    db.prepare("UPDATE routings SET status='reversed', reversed_by=?, reversed_at=?, reverse_reason=?, version=version+1 WHERE id=?").run(dec.id, Date.now(), why, g.id);
    c.audit({ action: 'ביטול ניתוב כספים בתנועת תיקון', entity: 'routing', id: g.id, link: `#/routing/${g.id}`, before: { status: 'approved', lines: lines.map(l => ({ ...asIn(l), state: l.state })) }, after: { status: 'reversed', reason: why } });
    if (g.proposed_by !== dec.id) later(c, () => app.notifyUser(g.proposed_by, { short: 'ניתוב בוטל', detail: `ניתוב ${g.id} בוטל בתנועת תיקון: ${why}`, kind: 'request', link: `#/routing/${g.id}` }));
    return { id: g.id, status: 'reversed' };
  }

  // ביטול/תיקון קבלה: ניתוב ממתין מתבטל; ניתוב שבוצע בפועל צריך קודם ביטול מתועד
  app.routingGuard = (c, receiptId) => {
    for (const g of all("SELECT * FROM routings WHERE receipt_id=? AND kind='route' AND status IN ('pending','approved')", receiptId)) {
      if (g.status === 'pending') { db.prepare("UPDATE routings SET status='cancelled', reason=? WHERE id=?").run('הקבלה בוטלה או תוקנה', g.id); continue; }
      const done = liveLines(g.id).some(l => l.payout_id || l.move_id);
      if (done) throw err(409, `לקבלה יש ניתוב כספים שבוצע (ניתוב ${g.id}). יש לבטל קודם את הניתוב בתנועת תיקון, ורק אז את הקבלה.`, { routing: g.id });
      const dec = deciderOf(c); if (!dec) throw err(403, 'רק המנהל הראשי מבטל קבלה שנותבה');
      for (const l of liveLines(g.id)) db.prepare("UPDATE routing_lines SET state='void' WHERE id=?").run(l.id);
      db.prepare("UPDATE routings SET status='reversed', reversed_by=?, reversed_at=?, reverse_reason=? WHERE id=?").run(dec.id, Date.now(), 'הקבלה בוטלה או תוקנה', g.id);
    }
  };

  // ---------- תצוגה ----------
  function view(g, { full = false } = {}) {
    const receipt = g.receipt_id ? one('SELECT * FROM receipts WHERE id=?', g.receipt_id) : null;
    const doc = receipt ? one('SELECT id FROM receipt_docs WHERE receipt_id=?', receipt.id) : null;
    const lines = (full ? linesOf(g.id) : liveLines(g.id)).map(l => ({ id: l.id, purpose: l.purpose, purposeLabel: PURPOSE[l.purpose], partnerId: l.partner_id, partnerName: l.partner_id ? app.pname(l.partner_id) : '',
      category: l.category, amount: l.amount, state: l.state, stateLabel: l.purpose === 'cash' && g.src_acc === 'cash' && l.state === 'done' ? 'נשאר בקופה' : l.purpose === 'bank' && g.src_acc === 'bank' && l.state === 'done' ? 'נשאר בבנק' : LINE_STATE[l.state],
      doneNow: !!l.done_now, payoutId: l.payout_id, moveId: l.move_id, doneAt: l.done_at,
      transferPending: l.state === 'awaiting' ? !!one("SELECT 1 FROM routings WHERE kind='transfer' AND status='pending' AND line_id=?", l.id) : false }));
    const tline = g.kind === 'transfer' ? one('SELECT * FROM routing_lines WHERE id=?', g.line_id) : null;
    const out = {
      id: g.id, kind: g.kind, status: g.status, statusLabel: statusLabel(g.status), receiptId: receipt?.id || null, receiptNo: doc?.id || null, receiptAmount: receipt?.amount || 0, receiptDate: receipt?.date,
      receiptVoided: !!receipt?.voided_at, customerId: receipt?.customer_id || null, customer: receipt ? custName(receipt.customer_id) : '', method: receipt?.method || '',
      collector: receipt ? collectorName(receipt) : '',
      src: g.src_acc, srcName: app.accName(g.src_acc), amount: g.amount, proposedBy: g.proposed_name, proposedById: g.proposed_by, proposedAt: g.proposed_at, note: g.note,
      decidedBy: g.decided_name, decidedAt: g.decided_at, reason: g.reason, decisionNote: g.decision_note, reversedAt: g.reversed_at, reverseReason: g.reverse_reason,
      original: g.original ? JSON.parse(g.original).map(l => ({ ...l, purposeLabel: PURPOSE[l.purpose], partnerName: l.partnerId ? app.pname(l.partnerId) : '' })) : null,
      lines, version: g.version,
      unrouted: receipt ? receipt.amount - routedOf(receipt.id) : 0,
      transferLine: tline ? { id: tline.id, routingId: tline.routing_id, text: lineText(asIn(tline)) } : null,
    };
    if (full || g.status === 'pending') out.impact = g.status === 'pending' && g.kind === 'route' ? impact(liveLines(g.id).map(asIn), g.id) : (g.before_snap ? JSON.parse(g.before_snap) : []);
    if (full) {
      out.after = g.after_snap ? JSON.parse(g.after_snap) : null;
      out.history = all("SELECT at, user_name, action, before, after, approved_name FROM audit WHERE entity='routing' AND entity_id=? ORDER BY id", g.id)
        .map(a => ({ at: a.at, user: a.user_name, action: a.action, before: a.before ? JSON.parse(a.before) : null, after: a.after ? JSON.parse(a.after) : null, approvedBy: a.approved_name }));
      out.transfers = all("SELECT * FROM routings WHERE kind='transfer' AND line_id IN (SELECT id FROM routing_lines WHERE routing_id=?) ORDER BY id", g.id).map(t => ({ id: t.id, status: t.status, statusLabel: statusLabel(t.status), by: t.proposed_name, at: t.proposed_at, decidedBy: t.decided_name, decidedAt: t.decided_at, reason: t.reason, lineId: t.line_id }));
    }
    return out;
  }
  function collectorName(x) { const k = x.collector || (x.received_by ? `p:${x.received_by}` : ''); return k.startsWith('p:') ? app.pname(k.slice(2)) : k.startsWith('h:') ? app.hname(k.slice(2)) : ''; }
  const getG = (id) => { const g = one('SELECT * FROM routings WHERE id=?', Number(id)); if (!g) throw err(404, 'הניתוב לא נמצא'); return g; };

  // ---------- נתיבים ----------
  const owner = (c) => { if (!isOwner(c.user) && !c.approval?.by) throw err(403, 'הפעולה הזו שמורה למנהל הראשי'); };
  const srcOfReceipt = (x) => x.dest_acc || (x.dest === 'held' ? `held:${x.received_by}` : 'cash');
  r.get('/api/routing/needs', () => ({ partners: needs(), order: order(), orderLabels: ORDER_LABEL, purposes: PURPOSE, stockCat: STOCK_CAT }));
  r.get('/api/routing/suggest', (c) => {
    const receiptId = Number(c.q.get('receiptId')) || null;
    let amount = toAg(c.q.get('amount')), src = String(c.q.get('src') || 'cash');
    if (receiptId) { const x = one('SELECT * FROM receipts WHERE id=?', receiptId); if (!x) throw err(404, 'הקבלה לא נמצאה'); src = srcOfReceipt(x); amount = x.amount - routedOf(x.id); }
    if (!/^(cash|bank|held:\d+|hold:\d+)$/.test(src)) throw err(400, 'מקור הכסף לא תקין');
    return { ...suggest(Math.max(0, amount), src), amount, src, srcName: app.accName(src) };
  });
  r.get('/api/routing/preview', (c) => {
    // לפני ואחרי, לפי שורות שהמשתמש ערך (JSON בפרמטר lines)
    let lines = []; try { lines = JSON.parse(c.q.get('lines') || '[]'); } catch { throw err(400, 'שורות לא תקינות'); }
    const L = (Array.isArray(lines) ? lines : []).map(l => ({ purpose: l.purpose, partnerId: Number(l.partnerId) || null, category: l.category || null, amount: toAg(l.amount) }));
    return { impact: impact(L) };
  });
  r.get('/api/routing/settings', () => ({ order: order(), labels: ORDER_LABEL, receiptsDirect: app.receiptsDirect() }));
  r.post('/api/routing/settings', act({ owner: true }, (c) => {
    const st = settings(), b = c.body, next = { ...st };
    if (b.order !== undefined) { const o = Array.isArray(b.order) ? b.order.map(String) : []; if (o.length !== 4 || !ORDER.every(k => o.includes(k))) throw err(400, 'סדר העדיפויות לא תקין'); next.routingOrder = o; }
    if (b.receiptsDirect !== undefined) next.receiptsDirect = !!b.receiptsDirect;
    kvSet('settings', next);
    c.audit({ action: 'שינוי הגדרות ניתוב כספים', entity: 'settings', before: { order: order(), receiptsDirect: st.receiptsDirect !== false }, after: { order: next.routingOrder || ORDER, receiptsDirect: next.receiptsDirect !== false } });
    return { ok: true };
  }));

  r.get('/api/routings', (c) => {
    const st = String(c.q.get('status') || 'pending');
    const cond = [], args = [];
    if (st !== 'all') { cond.push('status=?'); args.push(st); }
    if (c.q.get('mine') === '1') { cond.push('proposed_by=?'); args.push(c.user.id); }
    if (c.q.get('receipt')) { cond.push('receipt_id=?'); args.push(Number(c.q.get('receipt'))); }
    return all(`SELECT * FROM routings ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`, ...args).map(g => view(g));
  });
  r.get('/api/routings/count', (c) => ({ pending: one("SELECT COUNT(*) n FROM routings WHERE status='pending'").n, mine: one("SELECT COUNT(*) n FROM routings WHERE status='pending' AND proposed_by=?", c.user.id).n,
    awaiting: one("SELECT COUNT(*) n FROM routing_lines l JOIN routings g ON g.id=l.routing_id WHERE g.status='approved' AND l.state='awaiting'").n }));
  r.get('/api/routings/:id', (c) => view(getG(c.params.id), { full: true }));

  const direct = { direct: true };
  // ניתוב (או ניתוב נוסף) לקבלה קיימת
  r.post('/api/receipts/:id/route', act(direct, (c) => {
    const x = one('SELECT * FROM receipts WHERE id=?', Number(c.params.id)); if (!x) throw err(404, 'הקבלה לא נמצאה');
    return create(c, { receiptId: x.id, src: srcOfReceipt(x), lines: c.body.lines, note: c.body.note, idem: c.idemKey || c.body.idem });
  }));
  r.post('/api/routings/:id/approve', act({ owner: true }, (c) => {
    const g = getG(c.params.id);
    if (g.status === 'approved') return { id: g.id, status: 'approved', already: true }; // לחיצה כפולה — בלי פעולה נוספת
    if (c.body.version && Number(c.body.version) !== g.version) throw err(409, 'הבקשה עודכנה בינתיים. רענן ונסה שוב.', { stale: true });
    return g.kind === 'transfer' ? approveTransfer(c, g) : approve(c, g, { lines: Array.isArray(c.body.lines) ? c.body.lines : null, note: c.body.note });
  }));
  r.post('/api/routings/:id/reject', act({ owner: true }, (c) => { const g = getG(c.params.id); if (g.status === 'rejected') return { id: g.id, status: 'rejected', already: true }; return reject(c, g, c.body); }));
  r.post('/api/routings/:id/reverse', act({ owner: true }, (c) => {
    const g = getG(c.params.id); if (g.status === 'reversed') return { id: g.id, status: 'reversed', already: true };
    const why = clean(c.body.reason, 300); if (!why) throw err(400, 'יש לכתוב סיבה לביטול');
    return reverse(c, g, why);
  }));
  r.post('/api/routings/:id/cancel', act(direct, (c) => {
    const g = getG(c.params.id);
    if (g.proposed_by !== c.user.id && !isOwner(c.user)) throw err(403, 'רק מי שהציע את הניתוב יכול לבטל אותו');
    if (g.status !== 'pending') throw err(409, `הבקשה כבר טופלה (${statusLabel(g.status)})`);
    db.prepare("UPDATE routings SET status='cancelled', reason=?, version=version+1 WHERE id=?").run('בוטל על ידי המציע', g.id);
    c.audit({ action: 'ביטול הצעת ניתוב', entity: 'routing', id: g.id, before: { status: 'pending' }, after: { status: 'cancelled' } });
    return { id: g.id, status: 'cancelled' };
  }));
  // דיווח שההעברה בוצעה בפועל: מנהל — מבוצע מיד; שותף — ממתין לאישור
  r.post('/api/routing-lines/:id/transfer', act(direct, (c) => {
    const l = one('SELECT * FROM routing_lines WHERE id=?', Number(c.params.id)); if (!l) throw err(404, 'השורה לא נמצאה');
    if (l.state !== 'awaiting') throw err(409, 'השורה לא ממתינה להעברה');
    const prev = one("SELECT id FROM routings WHERE kind='transfer' AND status='pending' AND line_id=?", l.id);
    if (prev) { if (deciderOf(c)) return approveTransfer(c, getG(prev.id)); return { id: prev.id, status: 'pending', already: true }; }
    const parent = getG(l.routing_id);
    return create(c, { kind: 'transfer', lineId: l.id, src: parent.src_acc, receiptId: parent.receipt_id, note: c.body.note, idem: c.idemKey });
  }));

  // ---------- קבלה פנימית: כל פרטי הניתוב (לא מוצג ללקוח) ----------
  app.routingOfReceipt = (receiptId) => {
    const x = one('SELECT * FROM receipts WHERE id=?', receiptId); if (!x) return null;
    const list = all('SELECT * FROM routings WHERE receipt_id=? AND kind=\'route\' ORDER BY id', receiptId);
    const legacy = (x.created_at || 0) < since() && !list.length;
    const routed = routedOf(receiptId), pend = pendingOf(receiptId);
    const unrouted = x.voided_at || legacy ? 0 : x.amount - routed;
    const st = legacy ? 'legacy' : x.voided_at ? 'voided' : pend ? 'pending' : unrouted > 0 ? (routed ? 'partial' : 'none') : 'done';
    const label = { legacy: 'נרשם לפני מנגנון הניתוב', voided: 'הקבלה בוטלה', pending: statusLabel('pending'), partial: `נותב חלקית · ${ils(unrouted)} ממתינים לניתוב`, none: 'ממתין לניתוב', done: 'נותב במלואו' }[st];
    return { status: st, label, unrouted, routed, pending: pend, src: srcOfReceipt(x), srcName: app.accName(srcOfReceipt(x)) };
  };
  r.get('/api/receipts/:id/internal', (c) => {
    const x = one('SELECT * FROM receipts WHERE id=?', Number(c.params.id)); if (!x) throw err(404, 'הקבלה לא נמצאה');
    const doc = app.receiptDoc(x.id);
    const list = all('SELECT * FROM routings WHERE receipt_id=? ORDER BY id', x.id).map(g => view(g, { full: false }));
    return { receiptId: x.id, receiptNo: doc?.no, customer: doc?.customer?.name, customerId: x.customer_id, amount: x.amount, before: doc?.customerBefore, after: doc?.customerAfter, method: x.method,
      collector: collectorName(x), where: app.accName(srcOfReceipt(x)), recordedBy: doc?.recordedBy, date: x.date, time: doc?.time,
      routing: app.routingOfReceipt(x.id), routings: list, canRoute: !x.voided_at };
  });

  // ---------- חשבון שותף מפורט ----------
  const rowR = (date, kind, memo, amount, link = '') => ({ date, kind, memo, amount, link });
  r.get('/api/partners/:id/account', (c) => {
    const p = app.partner(c.params.id), pid = p.id;
    const po = pocketOf(pid);
    const N = needs().find(x => x.id === pid);
    const B = ledger.balances();
    const D = app.distributable();
    const pct = p.profit_bp / 100;
    const P = partners();
    const avail = splitBy(D.amount, P.map(x => x.profit_bp))[P.findIndex(x => x.id === pid)] || 0;
    // כספים שהגיעו לידיו מלקוחות
    const recs = all("SELECT * FROM receipts WHERE voided_at IS NULL AND (collector=? OR (collector IS NULL AND received_by=?)) ORDER BY date DESC, id DESC", `p:${pid}`, pid);
    const docNo = (rid) => one('SELECT id FROM receipt_docs WHERE receipt_id=?', rid)?.id;
    const received = recs.map(x => rowR(x.date, 'תקבול מלקוח', `${custName(x.customer_id)} · ${x.method || ''} · קבלה ${docNo(x.id) || ''}`, x.amount, `#/receipt/${x.id}`));
    const linesFor = (states, statuses) => recs.flatMap(x => all(`SELECT l.*, g.id gid, g.status gst FROM routing_lines l JOIN routings g ON g.id=l.routing_id WHERE g.receipt_id=? AND g.kind='route' AND g.status IN (${statuses.map(() => '?').join(',')}) AND l.state IN (${states.map(() => '?').join(',')})`, x.id, ...statuses, ...states)
      .map(l => rowR(x.date, PURPOSE[l.purpose], `${l.partner_id ? app.pname(l.partner_id) + ' · ' : ''}${l.purpose === 'expense' ? l.category + ' · ' : ''}${custName(x.customer_id)} · ניתוב ${l.gid}`, l.amount, `#/routing/${l.gid}`)));
    const routed = linesFor(['done', 'transferred'], ['approved']).filter(z => ![PURPOSE.cash, PURPOSE.bank].includes(z.kind));
    const pendingAppr = linesFor(['proposed'], ['pending']);
    const awaiting = linesFor(['awaiting'], ['approved']);
    const toCash = [
      ...all('SELECT * FROM transfers WHERE partner_id=? AND voided_at IS NULL ORDER BY date DESC', pid).map(t => rowR(t.date, 'העברה לקופה', t.note || '', t.amount, '#/partners')),
      ...all("SELECT * FROM money_moves WHERE voided_at IS NULL AND from_acc=? AND to_acc IN ('cash','bank') ORDER BY date DESC", `held:${pid}`).map(m => rowR(m.date, m.to_acc === 'cash' ? 'הפקדה לקופה' : 'הפקדה לבנק', m.note || '', m.amount, '#/settle')),
    ];
    const s0 = since();
    const unrouted = recs.filter(x => (x.created_at || 0) >= s0 || one("SELECT 1 FROM routings WHERE receipt_id=?", x.id)).map(x => ({ x, left: x.amount - routedOf(x.id) })).filter(z => z.left > 0)
      .map(z => rowR(z.x.date, 'ממתין לניתוב', `${custName(z.x.customer_id)} · קבלה ${docNo(z.x.id) || ''} · מתוך ${ils(z.x.amount)}`, z.left, `#/receipt/${z.x.id}`));
    const sum = (rows) => rows.reduce((s, x) => s + x.amount, 0);
    const itemRow = (i) => ({ ...i, link: i.link });
    const allocated = -B.k(`dist:${pid}`, 'allocation'), withdrawn = B.k(`dist:${pid}`, 'withdrawal');
    return {
      partner: { id: pid, name: p.name, pct },
      paid: { cats: po.cats.filter(x => x.paid > 0).map(x => ({ category: x.category, amount: x.paid, items: x.items.map(itemRow) })), total: po.paid },
      reimbursed: { cats: po.cats.filter(x => x.reimbursed > 0).map(x => ({ category: x.category, amount: x.reimbursed, rows: x.reimbs.map(rb => rowR(rb.date, x.category === STOCK_CAT ? 'החזר מלאי' : `החזר ${x.category}`, `${rb.source ? 'מ' + rb.source : ''}${rb.routingId ? ` · ניתוב ${rb.routingId}` : ''}${!rb.category ? ' · החזר כללי שהוקצה לפי הוותק' : ''}`, rb.portion, rb.routingId ? `#/routing/${rb.routingId}` : '#/partners')) })), total: po.reimbursed },
      remaining: { cats: po.cats.filter(x => x.paid > 0).map(x => ({ category: x.category, amount: x.left, items: x.items.filter(i => i.left > 0).map(itemRow) })), pocket: po.left,
        capital: { invested: N.capital.invested, returned: N.capital.returned, outstanding: N.capital.outstanding }, total: N.owed },
      money: { received: { amount: sum(received), rows: received }, routed: { amount: sum(routed), rows: routed }, toCash: { amount: sum(toCash), rows: toCash },
        unrouted: { amount: sum(unrouted), rows: unrouted }, pendingApproval: { amount: sum(pendingAppr), rows: pendingAppr }, awaiting: { amount: sum(awaiting), rows: awaiting }, held: B.get(`held:${pid}`) },
      profit: { accrued: Math.round(D.cumProfit * pct / 100), pct, undistributed: Math.round(D.unallocated * pct / 100), approved: allocated, paid: withdrawn, due: allocated - withdrawn, available: avail, why: D.why },
    };
  });
  void dmy;
}

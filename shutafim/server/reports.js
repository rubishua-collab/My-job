// חישובים: מסך הבית, פירוט כל סכום עד לתנועות שמרכיבות אותו, כרטיס שותף, דוח תקופה וכסף זמין לחלוקה.
import { err, todayIL, addDays, periodOf, isDate, ils, dmy, needDate, clean } from './util.js';
import { KIND_LABEL } from './ledger.js';

export function registerReports(app) {
  const { db, r, ledger, kvGet } = app;
  const settings = () => kvGet('settings') || { periodType: 'week', weekStart: 0, reserve: 0 };
  const partners = () => db.prepare('SELECT * FROM partners ORDER BY sort').all();

  function rangeOf(q) {
    const s = settings();
    let from = q.get('from'), to = q.get('to');
    if (!isDate(from) || !isDate(to)) {
      const type = q.get('type') || s.periodType;
      const p = periodOf(isDate(q.get('date')) ? q.get('date') : todayIL(), type, s.weekStart);
      from = p.start; to = p.end;
    }
    if (from > to) throw err(400, 'טווח תאריכים לא תקין');
    return { from, to };
  }

  // מצב השותף עד תאריך
  function partnerState(B, p) {
    const k = B.k;
    const invested = -(k(`cap:${p.id}`, 'invest') + k(`cap:${p.id}`, 'purchase') + k(`cap:${p.id}`, 'supplier_payment'));
    const returned = k(`cap:${p.id}`, 'capital_return');
    const pocket = -(k(`pay:${p.id}`, 'expense') + k(`pay:${p.id}`, 'purchase') + k(`pay:${p.id}`, 'supplier_payment')), reimbursed = k(`pay:${p.id}`, 'reimburse');
    const allocated = -k(`dist:${p.id}`, 'allocation'), withdrawn = k(`dist:${p.id}`, 'withdrawal');
    const held = B.get(`held:${p.id}`);
    return { id: p.id, name: p.name, profitPct: p.profit_bp / 100, invested, returned, capital: invested - returned, pocket, reimbursed, expenseDue: pocket - reimbursed,
      allocated, withdrawn, profitDue: allocated - withdrawn, due: pocket - reimbursed + allocated - withdrawn, held };
  }

  // כסף זמין לחלוקה = המינימום בין רווח מצטבר שטרם הוקצה לבין מזומן פנוי (אחרי התחייבויות, סכומים שהוקצו ורזרבה)
  function distributable(to = null) {
    const B = ledger.balances({ to });
    const cumProfit = -(B.get('rev') + B.get('cogs') + B.sumPrefix('exp:'));
    const allocatedTotal = B.get('alloc');
    const unallocated = cumProfit - allocatedTotal;
    const cash = B.get('cash'), held = B.sumPrefix('held:'), bank = B.get('bank'), hold = B.sumPrefix('hold:');
    const expenseOwed = -B.sumPrefix('pay:'), profitOwed = -B.sumPrefix('dist:');
    const reserve = settings().reserve || 0;
    // כסף שעדיין שייך למשקיעים (השקעה שטרם הוחזרה) ולספקים — אינו זמין לחלוקה
    const capitalOwed = Math.max(0, -B.sumPrefix('cap:'));
    const supplierOwed = Object.keys(B.acc).filter(a => a.startsWith('ap:')).reduce((s, a) => s + Math.max(0, -B.acc[a]), 0);
    const freeCash = cash + bank + held + hold - expenseOwed - profitOwed - reserve - capitalOwed - supplierOwed;
    // העיקרון: קודם מחזירים מהתקבולים את מלוא עלות הסחורה, אחר כך מכסים הוצאות, ורק מהיתרה שהתקבלה בפועל מחלקים
    const W = app.waterfall ? app.waterfall(to) : { available: Infinity, toRecover: 0, expensesUncovered: 0, allocated: allocatedTotal };
    const amount = Math.max(0, Math.min(unallocated, freeCash, W.available));
    let why = '';
    const lock = app.lockInfo ? app.lockInfo(W, amount) : null;
    if (amount === 0 && lock && W.available <= 0) why = lock.text;
    else if (amount === 0) {
      if (unallocated <= 0) why = unallocated < 0 ? `העסק בהפסד מצטבר של ${ils(-unallocated)} (או שכל הרווח כבר הוקצה). אין רווח לחלק.` : 'כל הרווח שנצבר כבר הוקצה לחלוקה. אין רווח חדש לחלק.';
      else why = `יש רווח מהתקבולים, אבל אין מזומן פנוי: כסף בידי העסק ${ils(cash + bank + held + hold)}, השקעה שטרם הוחזרה ${ils(capitalOwed)}, חוב לספקים ${ils(supplierOwed)}, החזרי הוצאות לשותפים ${ils(expenseOwed)}, רווח שהוקצה וטרם הועבר ${ils(profitOwed)}, רזרבה ${ils(reserve)}.`;
    } else if (amount < W.available) why = `ההשקעה כוסתה במלואה. מוגבל לפי המזומן הפנוי: ${ils(W.available - amount)} מהרווח עדיין לא זמינים.`;
    else why = 'ההשקעה כוסתה במלואה. ניתן לבצע חלוקת רווחים בהתאם ליתרה הזמינה.';
    return { amount, cumProfit, allocatedTotal, unallocated, cash, bank, held, hold, expenseOwed, profitOwed, reserve, capitalOwed, supplierOwed, freeCash, why,
      waterfall: { cost: W.cost, collected: W.collected, recovered: W.recovered, toRecover: W.toRecover, expenses: W.expenses, pool: W.pool, available: W.available, pct: W.pct }, lock };
  }
  app.distributable = distributable;

  function overdueAt(ref) {
    return db.prepare('SELECT id FROM sales').all().flatMap(s => app.instRows(s.id)).filter(i => i.open > 0 && i.due_date < ref).reduce((a, i) => a + i.open, 0);
  }

  // דוח מלא לתקופה (משמש גם את מסך הבית וגם את סגירת החשבון)
  function periodReport(from, to) {
    const now = todayIL();
    const Bend = ledger.balances({ to }), Bper = ledger.balances({ from, to }), Bopen = ledger.balances({ to: addDays(from, -1) });
    const P = partners();
    const prods = db.prepare('SELECT * FROM products ORDER BY id').all().map(p => {
      const s = ledger.stock(p.id, to);
      return { id: p.id, name: p.name, qty: s.qty, value: s.value, avg: s.avg, planned: p.planned_price, forecast: Math.round(s.qty * (p.planned_price - s.avg)) };
    });
    const invRow = (kind, range) => db.prepare(`SELECT COALESCE(SUM(m.qty),0) n FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE t.kind IN (${kind}) ${range ? 'AND t.date BETWEEN ? AND ?' : 'AND t.date<=?'}`).get(...(range ? [from, to] : [to])).n;
    const boughtAll = invRow("'purchase'"), soldAll = -invRow("'sale','sale_return'"), leftAll = db.prepare('SELECT COALESCE(SUM(m.qty),0) n FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE t.date<=?').get(to).n;
    const salesRows = db.prepare('SELECT * FROM sales WHERE date BETWEEN ? AND ?').all(from, to).map(app.saleView);
    const sales = -Bper.get('rev'), cogs = Bper.get('cogs'), expenses = Bper.sumPrefix('exp:');
    const location = (B) => ({ cash: B.get('cash'), bank: B.get('bank'), held: Object.fromEntries(P.map(p => [p.id, B.get(`held:${p.id}`)])), hold: B.sumPrefix('hold:'), total: B.get('cash') + B.get('bank') + B.sumPrefix('held:') + B.sumPrefix('hold:') });
    const ref = to < now ? to : now;
    return {
      from, to,
      units: { bought: boughtAll, sold: soldAll, left: leftAll, adjusted: leftAll - boughtAll + soldAll, boughtPeriod: invRow("'purchase'", true), soldPeriod: -invRow("'sale','sale_return'", true) },
      partners: P.map(p => partnerState(Bend, p)),
      partnersPeriod: P.map(p => ({ id: p.id, invested: -(Bper.k(`cap:${p.id}`, 'invest') + Bper.k(`cap:${p.id}`, 'purchase') + Bper.k(`cap:${p.id}`, 'supplier_payment')) })),
      sales, salesGross: salesRows.reduce((a, s) => a + s.gross, 0), discounts: salesRows.reduce((a, s) => a + s.discount, 0), returns: Bper.k('rev', 'sale_return'),
      salesOpenCredit: salesRows.reduce((a, s) => a + s.open, 0),
      collected: -Bper.k('ar', 'receipt'), ar: Bend.get('ar'), overdue: overdueAt(ref),
      expenses, cogs, profit: sales - cogs - expenses,
      purchases: Bper.sumPrefixKind('inv:', ['purchase']),
      investments: -(Bper.sumPrefixKind('cap:', ['invest', 'purchase', 'supplier_payment'])),
      payouts: { reimburse: Bper.sumPrefixKind('pay:', ['reimburse']), capital_return: Bper.sumPrefixKind('cap:', ['capital_return']), withdrawal: Bper.sumPrefixKind('dist:', ['withdrawal']) },
      opening: location(Bopen), closing: location(Bend),
      inventoryValue: Bend.sumPrefix('inv:'), forecast: prods.reduce((a, p) => a + p.forecast, 0), products: prods,
      liabilities: { expenses: -Bend.sumPrefix('pay:'), profit: -Bend.sumPrefix('dist:') },
    };
  }
  app.periodReport = periodReport;

  r.get('/api/dashboard', (c) => {
    const { from, to } = rangeOf(c.q);
    const rep = periodReport(from, to);
    const D = distributable();
    const s = settings();
    const closing = db.prepare('SELECT id,status,version FROM closings WHERE start<=? AND end>=?').get(to, from);
    return { ...rep, distributable: D, period: { from, to, type: s.periodType, weekStart: s.weekStart }, closingRecord: closing };
  });

  // כרטיס שותף: הון, כיס, כספי לקוחות שקיבל, העברות לקופה, החזרים, מלאי שבידיו — ומי צריך להעביר כסף למי
  function partnersFull() {
    const B = ledger.balances();
    const st = partners().map(p => partnerState(B, p));
    const totalCap = st.reduce((a, p) => a + p.invested, 0);
    const D = distributable();
    const stockAll = db.prepare('SELECT id FROM products').all().map(pr => ({ id: pr.id, avg: ledger.stock(pr.id).avg }));
    const one = (sql, ...a) => db.prepare(sql).get(...a).s;
    const list = st.map(p => {
      const loc = app.stock.locOfPartner(p.id);
      const units = stockAll.map(pr => ({ q: app.stock.qtyAt(pr.id, loc), avg: pr.avg }));
      const pocketPurch = -(B.k(`pay:${p.id}`, 'purchase') + B.k(`pay:${p.id}`, 'supplier_payment'));
      const capPurch = -(B.k(`cap:${p.id}`, 'purchase') + B.k(`cap:${p.id}`, 'supplier_payment'));
      return { ...p, investPct: totalCap ? Math.round((p.invested / totalCap) * 1000) / 10 : 0,
        user: db.prepare('SELECT id,name,secondary_admin,active FROM users WHERE partner_id=?').get(p.id) || null,
        locId: loc, stockUnits: units.reduce((a, x) => a + x.q, 0), stockValue: Math.round(units.reduce((a, x) => a + x.q * x.avg, 0)),
        paidForBusiness: p.pocket + capPurch, paidForStock: capPurch + pocketPurch, pocketExpenses: p.pocket - pocketPurch,
        receivedFromCustomers: one('SELECT COALESCE(SUM(amount),0) s FROM receipts WHERE received_by=? AND voided_at IS NULL', p.id),
        transferredToCash: one('SELECT COALESCE(SUM(amount),0) s FROM transfers WHERE partner_id=? AND voided_at IS NULL', p.id),
        refundsReceived: one("SELECT COALESCE(SUM(amount),0) s FROM payouts WHERE partner_id=? AND voided_at IS NULL", p.id),
        // נטו מיידי: מה שהעסק חייב לו עכשיו (החזרי הוצאות + רווח שהוקצה) פחות כספי העסק שבידיו
        net: p.expenseDue + p.profitDue - p.held,
        profitShare: Math.round(D.unallocated * p.profitPct / 100) };
    });
    return { partners: list, settlement: settle(list, B), unallocated: D.unallocated };
  }
  // התחשבנות: מי צריך להעביר כסף למי, וכמה (בלי לגעת בהון — החזר השקעה הוא החלטה נפרדת)
  function settle(list, B) {
    const out = [];
    const payers = list.filter(p => p.net < 0).map(p => ({ p, left: -p.net })), getters = list.filter(p => p.net > 0).map(p => ({ p, left: p.net }));
    for (const g of getters) for (const y of payers) {
      const a = Math.min(g.left, y.left); if (!a) continue;
      out.push({ from: y.p.id, fromName: y.p.name, to: g.p.id, toName: g.p.name, amount: a, kind: g.p.expenseDue > 0 ? 'reimburse' : 'withdrawal',
        text: `${y.p.name} מעביר ל${g.p.name} ${ils(a)}`, why: `${g.p.name} זכאי ל־${ils(g.p.expenseDue + g.p.profitDue)} (החזר הוצאות ורווח שהוקצה), ו${y.p.name} מחזיק כספי עסק` });
      g.left -= a; y.left -= a;
    }
    for (const y of payers) if (y.left > 0) {
      const own = y.p.expenseDue + y.p.profitDue;
      const capTo = list.filter(p => p.id !== y.p.id && p.capital > 0).sort((a, b) => b.capital - a.capital)[0];
      out.push({ from: y.p.id, fromName: y.p.name, to: null, toName: 'קופת העסק', amount: y.left, kind: 'transfer', ownDue: own, ownKind: y.p.expenseDue > 0 ? 'reimburse' : 'withdrawal',
        alt: capTo ? { to: capTo.id, toName: capTo.name, kind: 'capital_return', max: Math.min(y.left, capTo.capital) } : null,
        text: `${y.p.name} מעביר לקופת העסק ${ils(y.left)}`,
        why: `${y.p.name} מחזיק ${ils(y.p.held)} של העסק${own ? `, ומגיעים לו ${ils(own)} — הם מקוזזים מהסכום` : ''}` });
    }
    const cash = B.get('cash');
    for (const g of getters) if (g.left > 0) out.push({ from: null, fromName: 'קופת העסק', to: g.p.id, toName: g.p.name, amount: g.left, kind: g.p.expenseDue > 0 ? 'reimburse' : 'withdrawal',
      text: `העסק משלם ל${g.p.name} ${ils(g.left)}`, why: `${g.p.name} זכאי להחזר הוצאות או לרווח שהוקצה${cash < g.left ? ` (בקופה יש כרגע ${ils(cash)})` : ''}` });
    return out;
  }
  app.partnersFull = partnersFull;
  r.get('/api/partners', () => partnersFull().partners);
  r.get('/api/partners/full', () => partnersFull());

  // אחוזי חלוקת רווחים (ברירת מחדל לכל סגירה) — נפרד מאחוז ההשקעה.
  // לכל שינוי יש תאריך תחילה: כל סגירה משתמשת באחוזים שבתוקף בתחילת התקופה שלה. תקופות שכבר נסגרו לא משתנות.
  function pctsAt(date) {
    const h = db.prepare('SELECT pcts FROM pct_history WHERE from_date<=? ORDER BY from_date DESC, id DESC LIMIT 1').get(date);
    if (h) return JSON.parse(h.pcts);
    return Object.fromEntries(partners().map(p => [p.id, p.profit_bp / 100]));
  }
  app.pctsAt = pctsAt;
  // שינוי שנקבע לתאריך עתידי נכנס לתוקף מעצמו: האחוזים ״הנוכחיים״ מסונכרנים להיסטוריה בהפעלה ופעם בשעה
  function syncPcts() {
    if (!db.prepare('SELECT 1 FROM pct_history').get()) return;
    const now = pctsAt(todayIL());
    for (const p of partners()) { const bp = Math.round(Number(now[p.id] ?? p.profit_bp / 100) * 100); if (bp !== p.profit_bp) db.prepare('UPDATE partners SET profit_bp=? WHERE id=?').run(bp, p.id); }
  }
  try { syncPcts(); } catch (e) { console.error(e); }
  setInterval(() => { try { syncPcts(); } catch (e) { console.error(e); } }, 3600e3).unref();
  r.get('/api/partners/pcts/history', () => db.prepare('SELECT * FROM pct_history ORDER BY from_date DESC, id DESC').all().map(h => ({ id: h.id, from: h.from_date, pcts: JSON.parse(h.pcts), reason: h.reason, by: h.created_name, at: h.created_at })));
  r.post('/api/partners/pcts', app.act({ kind: 'pcts' }, (c) => {
    const P = partners(); const map = c.body.pcts || {};
    const bp = P.map(p => Math.round(Number(map[p.id]) * 100));
    if (bp.some(x => !Number.isFinite(x) || x < 0)) throw err(400, 'אחוז לא תקין');
    if (bp.reduce((a, x) => a + x, 0) !== 10000) throw err(400, 'סכום האחוזים חייב להיות 100%');
    // בלי תאריך: מהיום, או מהיום שאחרי החשבון הסגור האחרון אם היום כבר בתוך תקופה סגורה
    const lastEnd = db.prepare("SELECT MAX(end) e FROM closings WHERE status='closed'").get().e;
    const from = c.body.from ? needDate(c.body.from, 'תאריך התחילה') : (lastEnd && lastEnd >= todayIL() ? addDays(lastEnd, 1) : todayIL());
    const closed = db.prepare("SELECT * FROM closings WHERE status='closed' AND end>=?").get(from);
    if (closed) throw err(409, `מהתאריך ${dmy(from)} יש חשבון שכבר נסגר (${dmy(closed.start)}–${dmy(closed.end)}). האחוזים בחשבון סגור לא משתנים אוטומטית — בחר תאריך אחרי ${dmy(closed.end)}, או פתח את החשבון לתיקון.`, { closed: closed.id });
    const before = pctsAt(from);
    // רישום ההיסטוריה (פעם ראשונה: גם האחוזים הקודמים, כדי שתקופות קודמות ישמרו עליהם)
    if (!db.prepare('SELECT 1 FROM pct_history').get()) db.prepare('INSERT INTO pct_history(from_date,pcts,reason,created_by,created_name,created_at) VALUES(?,?,?,?,?,?)').run('0000-01-01', JSON.stringify(Object.fromEntries(P.map(p => [p.id, p.profit_bp / 100]))), 'האחוזים לפני השינוי הראשון', c.user.id, c.user.name, Date.now());
    const next = Object.fromEntries(P.map((p, i) => [p.id, bp[i] / 100]));
    db.prepare('INSERT INTO pct_history(from_date,pcts,reason,created_by,created_name,created_at) VALUES(?,?,?,?,?,?)').run(from, JSON.stringify(next), clean(c.body.reason, 200) || null, c.user.id, c.user.name, Date.now());
    // האחוזים ״הנוכחיים״ (ברירת מחדל בטפסים) = מה שבתוקף היום
    const now = pctsAt(todayIL());
    P.forEach(p => db.prepare('UPDATE partners SET profit_bp=? WHERE id=?').run(Math.round(now[p.id] * 100), p.id));
    const changes = [];
    P.forEach((p, i) => { if (Math.round((before[p.id] ?? 0) * 100) !== bp[i]) changes.push({ label: `אחוז חלוקת רווח של ${p.name} (מ־${dmy(from)})`, from: (before[p.id] ?? 0) + '%', to: bp[i] / 100 + '%' }); });
    c.audit({ action: `שינוי אחוזי חלוקת רווחים בתוקף מ־${dmy(from)}`, entity: 'partners', before: Object.fromEntries(P.map(p => [p.name, before[p.id]])), after: Object.fromEntries(P.map((p, i) => [p.name, bp[i] / 100])) });
    if (changes.length) c.event({ short: `${c.user.name} שינה אחוזי חלוקה`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n'), changes, link: '#/partners' });
    return { ok: true, from };
  }));

  r.get('/api/partners/:id/ledger', (c) => {
    const id = Number(c.params.id);
    const rows = db.prepare(`SELECT t.*, e.account, e.amount FROM entries e JOIN txns t ON t.id=e.txn_id WHERE e.account IN (?,?,?,?) ORDER BY t.date DESC, t.id DESC`)
      .all(`cap:${id}`, `pay:${id}`, `dist:${id}`, `held:${id}`);
    return rows.map(x => rowOf(x, x.account.startsWith('held:') ? 1 : -1, { account: x.account }));
  });

  // ---------- פירוט: התנועות שמרכיבות כל סכום ----------
  const linkOf = (t) => {
    if (['sale', 'receipt', 'sale_return'].includes(t.ref_type || t.kind)) {
      const cust = t.ref_type === 'sale' ? db.prepare('SELECT customer_id c FROM sales WHERE id=?').get(t.ref_id)
        : t.ref_type === 'receipt' ? db.prepare('SELECT customer_id c FROM receipts WHERE id=?').get(t.ref_id)
          : db.prepare('SELECT s.customer_id c FROM sale_returns r JOIN sales s ON s.id=r.sale_id WHERE r.id=?').get(t.ref_id);
      return cust ? `#/customer/${cust.c}` : '';
    }
    if (t.ref_type === 'expense') { const e = db.prepare('SELECT customer_id FROM expenses WHERE id=?').get(t.ref_id); if (e?.customer_id) return `#/customer/${e.customer_id}`; }
    if (t.ref_type === 'supplier_payment') { const x = db.prepare('SELECT supplier_id FROM supplier_payments WHERE id=?').get(t.ref_id); if (x) return `#/supplier/${x.supplier_id}`; }
    if (t.ref_type === 'supplier_return') { const x = db.prepare('SELECT purchase_id FROM supplier_returns WHERE id=?').get(t.ref_id); if (x) return `#/purchase/${x.purchase_id}`; }
    if (t.ref_type === 'stock_op') return '#/activity?view=stock';
    return { expense: `#/expenses?id=${t.ref_id}`, purchase: `#/purchase/${t.ref_id}`, investment: '#/partners', payout: '#/partners', transfer: '#/partners', closing: `#/closing/${t.ref_id}` }[t.ref_type] || '';
  };
  const custName = (t) => {
    const q = t.ref_type === 'sale' ? 'SELECT c.name FROM sales s JOIN customers c ON c.id=s.customer_id WHERE s.id=?'
      : t.ref_type === 'receipt' ? 'SELECT c.name FROM receipts r JOIN customers c ON c.id=r.customer_id WHERE r.id=?'
        : t.ref_type === 'sale_return' ? 'SELECT c.name FROM sale_returns x JOIN sales s ON s.id=x.sale_id JOIN customers c ON c.id=s.customer_id WHERE x.id=?' : null;
    return q ? db.prepare(q).get(t.ref_id)?.name || '' : '';
  };
  function rowOf(t, sign, extra = {}) {
    const cn = custName(t);
    return { txn: t.id, date: t.date, kind: KIND_LABEL[t.kind] || t.kind, memo: (t.reverses ? '↩︎ ' : '') + (t.memo || '') + (cn ? ` · ${cn}` : ''), amount: sign * t.amount, reversal: !!t.reverses, reason: t.reason || '', link: linkOf(t), ...extra };
  }
  function entriesOf({ accounts = [], prefix = [], kinds = null, from = null, to = null }, sign) {
    const cond = [], args = [];
    const accCond = [...accounts.map(() => 'e.account=?'), ...prefix.map(() => 'e.account LIKE ?')];
    args.push(...accounts, ...prefix.map(p => p + '%'));
    cond.push('(' + accCond.join(' OR ') + ')');
    if (kinds) { cond.push(`t.kind IN (${kinds.map(() => '?').join(',')})`); args.push(...kinds); }
    if (from) { cond.push('t.date>=?'); args.push(from); }
    if (to) { cond.push('t.date<=?'); args.push(to); }
    return db.prepare(`SELECT t.*, e.amount, e.account FROM entries e JOIN txns t ON t.id=e.txn_id WHERE ${cond.join(' AND ')} ORDER BY t.date DESC, t.id DESC LIMIT 1000`).all(...args).map(t => rowOf(t, sign));
  }
  app.txnRow = (t) => rowOf(t, 1);
  r.get('/api/drill', (c) => {
    const key = String(c.q.get('key') || ''); const { from, to } = rangeOf(c.q);
    const [k, pid] = key.split(':');
    const out = (title, rows, note = '') => ({ title, rows, total: rows.reduce((a, x) => a + (x.amount || 0), 0), note, from, to });
    const instList = (filter) => db.prepare('SELECT s.id, s.customer_id, c.name FROM sales s JOIN customers c ON c.id=s.customer_id').all()
      .flatMap(s => app.instRows(s.id).map(i => ({ ...i, customer: s.name, customerId: s.customer_id }))).filter(filter)
      .sort((a, b) => a.due_date.localeCompare(b.due_date)).map(i => ({ date: i.due_date, kind: i.status === 'overdue' ? 'בפיגור' : 'מתוכנן', memo: `${i.customer} · ${i.is_down ? 'מקדמה' : 'תשלום ' + i.seq}`, amount: i.open, link: `#/customer/${i.customerId}` }));
    const unitRows = (kinds, range) => db.prepare(`SELECT t.*, m.qty FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE t.kind IN (${kinds.map(() => '?').join(',')}) ${range ? 'AND t.date BETWEEN ? AND ?' : 'AND t.date<=?'} ORDER BY t.date DESC`)
      .all(...kinds, ...(range ? [from, to] : [to])).map(t => ({ ...rowOf(t, 1), amount: undefined, units: kinds.includes('purchase') ? t.qty : -t.qty }));
    switch (k) {
      case 'units_bought': { const rows = unitRows(['purchase'], false); return { title: 'יחידות שנקנו (מצטבר)', rows, units: rows.reduce((a, x) => a + x.units, 0), from, to }; }
      case 'units_sold': { const rows = unitRows(['sale', 'sale_return'], false); return { title: 'יחידות שנמכרו (מצטבר, אחרי החזרות)', rows, units: rows.reduce((a, x) => a + x.units, 0), from, to }; }
      case 'units_left': { const rows = db.prepare('SELECT t.*, m.qty FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE t.date<=? ORDER BY t.date DESC').all(to).map(t => ({ ...rowOf(t, 1), amount: undefined, units: t.qty })); return { title: 'תנועות מלאי (נשאר במלאי)', rows, units: rows.reduce((a, x) => a + x.units, 0), from, to }; }
      case 'invested': return out(`השקעות של ${app.pname(pid)} (מצטבר)`, entriesOf({ accounts: [`cap:${pid}`], kinds: ['invest', 'purchase', 'supplier_payment'], to }, -1));
      case 'paid_business': return out(`מה ש${app.pname(pid)} שילם מכיסו עבור העסק`, entriesOf({ accounts: [`cap:${pid}`, `pay:${pid}`], kinds: ['purchase', 'supplier_payment', 'expense'], to }, -1), 'רכישות ותשלומים לספק מכיסו (השקעה או הלוואה), והוצאות ששילם מכיסו.');
      case 'received': return out(`כספי לקוחות ש${app.pname(pid)} קיבל`, db.prepare(`SELECT t.*, e.amount, e.account FROM entries e JOIN txns t ON t.id=e.txn_id WHERE t.kind='receipt' AND e.account='ar' AND t.ref_id IN (SELECT id FROM receipts WHERE received_by=?) AND t.date<=? ORDER BY t.date DESC, t.id DESC`).all(Number(pid), to).map(t => rowOf(t, -1)), 'כולל תשלומים שהופקדו ישירות בקופה ונרשם שהוא קיבל אותם.');
      case 'transferred': return out(`העברות של ${app.pname(pid)} לקופה`, entriesOf({ accounts: [`held:${pid}`], kinds: ['transfer'], to }, -1));
      case 'refunds': return out(`החזרים ומשיכות ש${app.pname(pid)} קיבל`, entriesOf({ accounts: [`pay:${pid}`, `cap:${pid}`, `dist:${pid}`], kinds: ['reimburse', 'capital_return', 'withdrawal'], to }, 1));
      case 'settle': return out(`היתרה השוטפת של ${app.pname(pid)} מול העסק`, entriesOf({ accounts: [`pay:${pid}`, `dist:${pid}`, `held:${pid}`], to }, -1), 'סכום חיובי = העסק חייב לו. כספי עסק שבידיו מוצגים בשלילה.');
      case 'returned': return out(`החזרי השקעה ל${app.pname(pid)}`, entriesOf({ accounts: [`cap:${pid}`], kinds: ['capital_return'], to }, 1));
      case 'pocket': return out(`הוצאות ש${app.pname(pid)} שילם מכיסו`, entriesOf({ accounts: [`pay:${pid}`], kinds: ['expense', 'purchase', 'supplier_payment'], to }, -1));
      case 'reimbursed': return out(`החזרי הוצאות ל${app.pname(pid)}`, entriesOf({ accounts: [`pay:${pid}`], kinds: ['reimburse'], to }, 1));
      case 'allocated': return out(`רווח שהוקצה ל${app.pname(pid)}`, entriesOf({ accounts: [`dist:${pid}`], kinds: ['allocation'], to }, -1));
      case 'withdrawn': return out(`רווח ש${app.pname(pid)} משך`, entriesOf({ accounts: [`dist:${pid}`], kinds: ['withdrawal'], to }, 1));
      case 'held': return out(`כספי העסק המוחזקים אצל ${app.pname(pid)}`, entriesOf({ accounts: [`held:${pid}`], to }, 1));
      case 'sales': return out('מכירות בתקופה (אחרי הנחות והחזרות)', entriesOf({ accounts: ['rev'], from, to }, -1));
      case 'collected': return out('גבייה בפועל בתקופה', entriesOf({ accounts: ['ar'], kinds: ['receipt'], from, to }, -1), 'העברות פנימיות מהשותף לקופה אינן נספרות כגבייה.');
      case 'ar': return out('יתרת חובות לקוחות', instList(i => i.open > 0));
      case 'overdue': { const ref = to < todayIL() ? to : todayIL(); return out('חובות בפיגור', instList(i => i.open > 0 && i.due_date < ref)); }
      case 'expenses': return out('הוצאות התקופה', entriesOf({ prefix: ['exp:'], from, to }, 1));
      case 'cogs': return out('עלות היחידות שנמכרו בתקופה', entriesOf({ accounts: ['cogs'], from, to }, 1));
      case 'profit': return out('רווח ממכירות התקופה = מכירות − עלות יחידות − הוצאות', entriesOf({ accounts: ['rev', 'cogs'], prefix: ['exp:'], from, to }, -1));
      case 'cash': return out('קופת העסק', entriesOf({ accounts: ['cash'], to }, 1));
      case 'cash_all': return out('מזומן: קופה + כספי עסק אצל השותפים', entriesOf({ accounts: ['cash'], prefix: ['held:'], to }, 1));
      case 'forecast': {
        const rows = db.prepare('SELECT * FROM products').all().map(p => { const s = ledger.stock(p.id); return { kind: p.name, memo: `${s.qty} יח׳ × (${ils(p.planned_price)} − ${ils(Math.round(s.avg))})`, amount: Math.round(s.qty * (p.planned_price - s.avg)), link: '#/stock' }; });
        return out('צפי רווח גולמי מהמלאי שנותר', rows, 'כמות שנותרה × (מחיר מכירה מתוכנן − עלות ממוצעת ליחידה)');
      }
      case 'unallocated': return out('רווח מצטבר וההקצאות שכבר בוצעו', entriesOf({ accounts: ['rev', 'cogs', 'alloc'], prefix: ['exp:'] }, -1));
      case 'distributable': {
        const D = distributable();
        const rows = [
          { kind: 'רווח מצטבר', memo: 'מכירות − עלות יחידות − הוצאות, מתחילת הפעילות', amount: D.cumProfit, link: '#/drill/unallocated' },
          { kind: 'הוקצה כבר לחלוקה', memo: 'בסגירות קודמות', amount: -D.allocatedTotal },
          { kind: '= רווח שטרם הוקצה', memo: '', amount: D.unallocated, sub: true },
          { kind: 'קופת העסק', memo: '', amount: D.cash, link: '#/drill/cash' },
          { kind: 'כספי עסק אצל השותפים', memo: '', amount: D.held },
          ...(D.bank ? [{ kind: 'חשבון הבנק', memo: '', amount: D.bank }] : []),
          ...(D.hold ? [{ kind: 'כספי עסק אצל עובדים / אחרים', memo: '', amount: D.hold }] : []),
          { kind: 'השקעה שטרם הוחזרה לשותפים', memo: 'שייך למשקיעים', amount: -D.capitalOwed },
          ...(D.supplierOwed ? [{ kind: 'חוב לספקים', memo: 'התחייבות', amount: -D.supplierOwed }] : []),
          { kind: 'החזרי הוצאות שמגיעים לשותפים', memo: 'התחייבות', amount: -D.expenseOwed },
          { kind: 'רווח שהוקצה וטרם הועבר', memo: 'התחייבות', amount: -D.profitOwed },
          { kind: 'רזרבה שהמנהל קבע', memo: '', amount: -D.reserve },
          { kind: '= מזומן פנוי', memo: '', amount: D.freeCash, sub: true },
        ];
        const W = D.waterfall;
        rows.push({ kind: 'תקבולים בפועל מלקוחות', memo: 'מתחילת הפעילות, אחרי החזרים ללקוחות', amount: W.collected },
          { kind: 'החזר עלות כל הסחורה שנרכשה', memo: `${ils(W.recovered)} מתוך ${ils(W.cost)} (${W.pct}%)`, amount: -W.recovered },
          { kind: 'כיסוי הוצאות', memo: '', amount: -Math.min(W.expenses, Math.max(0, W.collected - W.recovered)) },
          { kind: 'חולק כבר', memo: '', amount: -D.allocatedTotal },
          { kind: '= רווח מהתקבולים שזמין לחלוקה', memo: W.toRecover ? `נותרו ${ils(W.toRecover)} להחזר ההשקעה` : '', amount: W.available, sub: true });
        return { title: 'כסף זמין לחלוקה = הנמוך מבין: רווח שטרם הוקצה, מזומן פנוי, ורווח מהתקבולים אחרי החזר ההשקעה וההוצאות', rows, total: D.amount, note: D.why, from, to };
      }
      default: throw err(404, 'פירוט לא מוכר');
    }
  });

  // ---------- פעילות אחרונה ויומן ביקורת ----------
  r.get('/api/txns', (c) => {
    const from = c.q.get('from') || '0000-01-01', to = c.q.get('to') || '9999-12-31';
    return db.prepare('SELECT t.*, (SELECT SUM(ABS(amount))/2 FROM entries WHERE txn_id=t.id) amount, u.name by_name FROM txns t LEFT JOIN users u ON u.id=t.created_by WHERE t.date BETWEEN ? AND ? ORDER BY t.id DESC LIMIT 500').all(from, to)
      .map(t => ({ ...rowOf(t, 1), by: t.by_name, at: t.created_at, reversed: !!db.prepare('SELECT 1 FROM txns WHERE reverses=?').get(t.id) }));
  });
  r.get('/api/audit', (c) => {
    app.need(app.isOwner(c.user), 'יומן הביקורת המלא זמין למנהל הראשי');
    const q = String(c.q.get('q') || ''), cond = [], args = [];
    if (q) { cond.push('(action LIKE ? OR user_name LIKE ?)'); args.push('%' + q + '%', '%' + q + '%'); }
    if (c.q.get('user')) { cond.push('user_id=?'); args.push(Number(c.q.get('user'))); }
    if (c.q.get('customer')) { cond.push('customer_id=?'); args.push(Number(c.q.get('customer'))); }
    if (c.q.get('action')) { cond.push('action LIKE ?'); args.push('%' + c.q.get('action') + '%'); }
    if (c.q.get('from')) { cond.push('at>=?'); args.push(Date.parse(c.q.get('from') + 'T00:00:00+03:00')); }
    if (c.q.get('to')) { cond.push('at<=?'); args.push(Date.parse(c.q.get('to') + 'T23:59:59+02:00')); }
    return db.prepare(`SELECT * FROM audit ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`).all(...args)
      .map(a => ({ ...a, before: a.before ? JSON.parse(a.before) : null, after: a.after ? JSON.parse(a.after) : null }));
  });

  void dmy;
}

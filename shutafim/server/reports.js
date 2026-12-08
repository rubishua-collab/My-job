// חישובים: מסך הבית, פירוט כל סכום עד לתנועות שמרכיבות אותו, כרטיס שותף, דוח תקופה וכסף זמין לחלוקה.
import { err, todayIL, addDays, periodOf, isDate, ils, dmy } from './util.js';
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
    const invested = -(k(`cap:${p.id}`, 'invest') + k(`cap:${p.id}`, 'purchase'));
    const returned = k(`cap:${p.id}`, 'capital_return');
    const pocket = -k(`pay:${p.id}`, 'expense'), reimbursed = k(`pay:${p.id}`, 'reimburse');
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
    const cash = B.get('cash'), held = B.sumPrefix('held:');
    const expenseOwed = -B.sumPrefix('pay:'), profitOwed = -B.sumPrefix('dist:');
    const reserve = settings().reserve || 0;
    const freeCash = cash + held - expenseOwed - profitOwed - reserve;
    const amount = Math.max(0, Math.min(unallocated, freeCash));
    let why = '';
    if (amount === 0) {
      if (unallocated <= 0) why = unallocated < 0 ? `העסק בהפסד מצטבר של ${ils(-unallocated)} (או שכל הרווח כבר הוקצה). אין רווח לחלק.` : 'כל הרווח שנצבר כבר הוקצה לחלוקה. אין רווח חדש לחלק.';
      else why = `יש רווח של ${ils(unallocated)} שטרם הוקצה, אבל אין מזומן פנוי: בקופה ואצל השותפים ${ils(cash + held)}, החזרי הוצאות לשותפים ${ils(expenseOwed)}, רווח שהוקצה וטרם הועבר ${ils(profitOwed)}, רזרבה ${ils(reserve)}. הרווח נמצא כרגע בחובות לקוחות או במלאי.`;
    } else if (amount < unallocated) why = `מוגבל לפי המזומן הפנוי. ${ils(unallocated - amount)} מהרווח עדיין בחובות לקוחות או במלאי.`;
    else why = 'כל הרווח שטרם הוקצה זמין במזומן.';
    return { amount, cumProfit, allocatedTotal, unallocated, cash, held, expenseOwed, profitOwed, reserve, freeCash, why };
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
    const boughtAll = invRow("'purchase'"), soldAll = -invRow("'sale','sale_return'");
    const salesRows = db.prepare('SELECT * FROM sales WHERE date BETWEEN ? AND ?').all(from, to).map(app.saleView);
    const sales = -Bper.get('rev'), cogs = Bper.get('cogs'), expenses = Bper.sumPrefix('exp:');
    const location = (B) => ({ cash: B.get('cash'), held: Object.fromEntries(P.map(p => [p.id, B.get(`held:${p.id}`)])), total: B.get('cash') + B.sumPrefix('held:') });
    const ref = to < now ? to : now;
    return {
      from, to,
      units: { bought: boughtAll, sold: soldAll, left: boughtAll - soldAll, boughtPeriod: invRow("'purchase'", true), soldPeriod: -invRow("'sale','sale_return'", true) },
      partners: P.map(p => partnerState(Bend, p)),
      partnersPeriod: P.map(p => ({ id: p.id, invested: -(Bper.k(`cap:${p.id}`, 'invest') + Bper.k(`cap:${p.id}`, 'purchase')) })),
      sales, salesGross: salesRows.reduce((a, s) => a + s.gross, 0), discounts: salesRows.reduce((a, s) => a + s.discount, 0), returns: Bper.k('rev', 'sale_return'),
      salesOpenCredit: salesRows.reduce((a, s) => a + s.open, 0),
      collected: -Bper.k('ar', 'receipt'), ar: Bend.get('ar'), overdue: overdueAt(ref),
      expenses, cogs, profit: sales - cogs - expenses,
      purchases: Bper.sumPrefixKind('inv:', ['purchase']),
      investments: -(Bper.sumPrefixKind('cap:', ['invest', 'purchase'])),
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

  r.get('/api/partners', () => {
    const B = ledger.balances();
    const st = partners().map(p => partnerState(B, p));
    const totalCap = st.reduce((a, p) => a + p.invested, 0);
    return st.map(p => ({ ...p, investPct: totalCap ? Math.round((p.invested / totalCap) * 1000) / 10 : 0,
      user: db.prepare('SELECT id,name,secondary_admin,active FROM users WHERE partner_id=?').get(p.id) || null }));
  });

  // אחוזי חלוקת רווחים קבועים (ברירת מחדל לכל סגירה) — נפרד מאחוז ההשקעה
  r.post('/api/partners/pcts', app.act({ kind: 'pcts' }, (c) => {
    const P = partners(); const map = c.body.pcts || {};
    const bp = P.map(p => Math.round(Number(map[p.id]) * 100));
    if (bp.some(x => !Number.isFinite(x) || x < 0)) throw err(400, 'אחוז לא תקין');
    if (bp.reduce((a, x) => a + x, 0) !== 10000) throw err(400, 'סכום האחוזים חייב להיות 100%');
    const changes = [];
    P.forEach((p, i) => { if (p.profit_bp !== bp[i]) { changes.push({ label: `אחוז חלוקת רווח של ${p.name}`, from: p.profit_bp / 100 + '%', to: bp[i] / 100 + '%' }); db.prepare('UPDATE partners SET profit_bp=? WHERE id=?').run(bp[i], p.id); } });
    c.audit({ action: 'שינוי אחוזי חלוקת רווחים', entity: 'partners', before: Object.fromEntries(P.map(p => [p.name, p.profit_bp / 100])), after: Object.fromEntries(P.map((p, i) => [p.name, bp[i] / 100])) });
    if (changes.length) c.event({ short: `${c.user.name} שינה אחוזי חלוקה`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n'), changes, link: '#/partners' });
    return { ok: true };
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
    return { expense: `#/expenses?id=${t.ref_id}`, purchase: '#/stock', investment: '#/partners', payout: '#/partners', transfer: '#/partners', closing: `#/closing/${t.ref_id}` }[t.ref_type] || '';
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
      case 'invested': return out(`השקעות של ${app.pname(pid)} (מצטבר)`, entriesOf({ accounts: [`cap:${pid}`], kinds: ['invest', 'purchase'], to }, -1));
      case 'returned': return out(`החזרי השקעה ל${app.pname(pid)}`, entriesOf({ accounts: [`cap:${pid}`], kinds: ['capital_return'], to }, 1));
      case 'pocket': return out(`הוצאות ש${app.pname(pid)} שילם מכיסו`, entriesOf({ accounts: [`pay:${pid}`], kinds: ['expense'], to }, -1));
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
          { kind: 'החזרי הוצאות שמגיעים לשותפים', memo: 'התחייבות', amount: -D.expenseOwed },
          { kind: 'רווח שהוקצה וטרם הועבר', memo: 'התחייבות', amount: -D.profitOwed },
          { kind: 'רזרבה שהמנהל קבע', memo: '', amount: -D.reserve },
          { kind: '= מזומן פנוי', memo: '', amount: D.freeCash, sub: true },
        ];
        return { title: 'כסף זמין לחלוקה = הנמוך מבין הרווח שטרם הוקצה לבין המזומן הפנוי', rows, total: D.amount, note: D.why, from, to };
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
    const q = String(c.q.get('q') || '');
    return db.prepare(`SELECT * FROM audit ${q ? 'WHERE action LIKE ? OR user_name LIKE ?' : ''} ORDER BY id DESC LIMIT 500`).all(...(q ? ['%' + q + '%', '%' + q + '%'] : []))
      .map(a => ({ ...a, before: a.before ? JSON.parse(a.before) : null, after: a.after ? JSON.parse(a.after) : null }));
  });

  void dmy;
}

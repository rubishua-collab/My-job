// החזר השקעה והתחשבנות: מחזורי השקעה, מפל הכספים (קודם החזר עלות כל הסחורה, אחר כך הוצאות, ורק אז רווח),
// השקעה לפי שותף, מי מחזיק כסף (שותפים, עובדים, קופה, בנק), העברות כסף פנימיות והתחשבנות שותפים עם אישור מנהל.
// כל החישובים כאן, בצד השרת, באגורות שלמות.
import { err, toAg, ils, todayIL, needDate, clean, dmy } from './util.js';

// חלוקת סכום באגורות לפי משקלות, בלי לאבד אגורה (שארית לבעלי השבר הגדול)
export function splitBy(amount, weights) {
  const W = weights.reduce((a, w) => a + Math.max(0, w), 0);
  if (!W || !amount) return weights.map(() => 0);
  const raw = weights.map(w => (amount * Math.max(0, w)) / W);
  const out = raw.map(x => (amount >= 0 ? Math.floor(x) : Math.ceil(x)));
  let left = amount - out.reduce((a, x) => a + x, 0);
  const order = raw.map((x, i) => [Math.abs(x - out[i]), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left !== 0 && k < order.length * 2; k++) { const i = order[k % order.length][1]; const s = Math.sign(left); out[i] += s; left -= s; }
  return out;
}

export function registerCapital(app) {
  const { db, r, act, ledger, kvGet } = app;
  const partners = () => db.prepare('SELECT * FROM partners ORDER BY sort, id').all();
  const settings = () => kvGet('settings') || {};
  const today = () => todayIL();
  const by = (c) => c.user.id;

  // ---------- מי מחזיק כסף: עובדים וגורמים נוספים ----------
  const holder = (id) => { const h = db.prepare('SELECT * FROM holders WHERE id=?').get(Number(id)); if (!h) throw err(400, 'האדם שנבחר לא נמצא'); return h; };
  const hname = (id) => db.prepare('SELECT name FROM holders WHERE id=?').get(Number(id))?.name || '';
  const HKIND = { employee: 'עובד', other: 'גורם אחר' };
  // חשבון כסף: קופה, בנק, אצל שותף או אצל עובד/גורם אחר
  function moneyAcc(v, label = 'החשבון') {
    const s = String(v || '');
    if (s === 'cash' || s === 'bank') return s;
    let m = /^held:(\d+)$/.exec(s); if (m) { app.partner(m[1]); return s; }
    m = /^hold:(\d+)$/.exec(s); if (m) { holder(m[1]); return s; }
    throw err(400, `${label} לא תקין`);
  }
  const accName = (acc) => acc === 'cash' ? 'קופת העסק' : acc === 'bank' ? 'חשבון הבנק של העסק' : acc.startsWith('held:') ? `אצל ${app.pname(acc.slice(5))}` : acc.startsWith('hold:') ? `אצל ${hname(acc.slice(5))}` : acc;
  // מי קיבל את הכסף מהלקוח: p:<שותף> או h:<עובד/גורם אחר>
  function collectorOf(v) {
    const s = String(v || '');
    let m = /^p:(\d+)$/.exec(s);
    if (m) { const p = app.partner(m[1]); return { key: `p:${p.id}`, name: p.name, partnerId: p.id, holderId: null, acc: `held:${p.id}` }; }
    m = /^h:(\d+)$/.exec(s);
    if (m) { const h = holder(m[1]); if (!h.active) throw err(400, `${h.name} לא פעיל`); return { key: `h:${h.id}`, name: h.name, partnerId: null, holderId: h.id, acc: `hold:${h.id}` }; }
    throw err(400, 'יש לבחור מי קיבל את הכסף מהלקוח');
  }
  Object.assign(app, { holder, hname, moneyAcc, accName, collectorOf });
  const placesAll = () => ['cash', 'bank', ...partners().map(p => `held:${p.id}`), ...db.prepare('SELECT id FROM holders ORDER BY id').all().map(h => `hold:${h.id}`)];

  r.get('/api/holders', () => db.prepare('SELECT * FROM holders ORDER BY active DESC, id').all().map(h => ({ ...h, kindName: HKIND[h.kind] || h.kind, balance: app.bal(`hold:${h.id}`) })));
  r.post('/api/holders', act({}, (c) => {
    const name = clean(c.body.name, 60); if (!name) throw err(400, 'יש להזין שם');
    const kind = c.body.kind === 'other' ? 'other' : 'employee';
    if (db.prepare('SELECT 1 FROM holders WHERE name=? AND active=1').get(name)) throw err(409, 'כבר קיים אדם בשם הזה');
    const id = Number(db.prepare('INSERT INTO holders(name,kind,phone,active,created_by,created_at) VALUES(?,?,?,1,?,?)').run(name, kind, clean(c.body.phone, 20), by(c), Date.now()).lastInsertRowid);
    c.audit({ action: 'הוספת מחזיק כסף', entity: 'holder', id, after: { name, kind } });
    c.event({ short: `${c.user.name} הוסיף ${HKIND[kind]}`, detail: `${name} נוסף כ${HKIND[kind]} שיכול לקבל כסף מלקוחות`, link: '#/settle' });
    return { id };
  }));
  r.post('/api/holders/:id', act({}, (c) => {
    const h = holder(c.params.id), b = c.body;
    const name = b.name !== undefined ? clean(b.name, 60) : h.name; if (!name) throw err(400, 'יש להזין שם');
    const active = b.active !== undefined ? (b.active ? 1 : 0) : h.active;
    if (!active && app.bal(`hold:${h.id}`) !== 0) throw err(409, `אצל ${h.name} נמצאים ${ils(app.bal(`hold:${h.id}`))} של העסק. קודם יש להעביר אותם.`);
    db.prepare('UPDATE holders SET name=?, active=?, kind=? WHERE id=?').run(name, active, b.kind === 'other' ? 'other' : b.kind === 'employee' ? 'employee' : h.kind, h.id);
    c.audit({ action: 'עדכון מחזיק כסף', entity: 'holder', id: h.id, before: h, after: { name, active } });
    return { ok: true };
  }));

  // ---------- העברת כסף פנימית: עובד → שותף, שותף → שותף, שותף → בנק וכו׳. לא נספרת כהכנסה ----------
  const moveView = (m) => ({ ...m, fromName: accName(m.from_acc), toName: accName(m.to_acc) });
  r.get('/api/moves', () => db.prepare('SELECT * FROM money_moves ORDER BY date DESC, id DESC LIMIT 300').all().map(moveView));
  function recordMove(c, b) {
    const from = moneyAcc(b.from, 'מאיפה יצא הכסף'), to = moneyAcc(b.to, 'לאן הועבר הכסף');
    if (from === to) throw err(400, 'אי אפשר להעביר כסף לאותו מקום');
    const amount = toAg(b.amount); if (amount <= 0) throw err(400, 'הסכום צריך להיות גדול מאפס');
    const date = needDate(b.date || today());
    const time = b.time ? String(b.time) : null; if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw err(400, 'השעה לא תקינה');
    const have = app.bal(from);
    if (have < amount) throw err(409, `אין מספיק כסף ${accName(from).replace(/^אצל /, 'אצל ')}: יש ${ils(have)}, נדרש ${ils(amount)}`);
    const id = Number(db.prepare('INSERT INTO money_moves(date,time,from_acc,to_acc,amount,note,attachment,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(date, time, from, to, amount, clean(b.note), b.attachment ? Number(b.attachment) || null : null, by(c), Date.now()).lastInsertRowid);
    const txn = ledger.post({ kind: 'move', date, memo: `העברת כסף: ${accName(from)} → ${accName(to)}`, refType: 'move', refId: id, lines: [[to, amount], [from, -amount]], by: by(c) });
    db.prepare('UPDATE money_moves SET txn_id=? WHERE id=?').run(txn, id);
    c.audit({ action: 'העברת כסף פנימית', entity: 'money_move', id, after: { from, to, amount, date, time } });
    return { id, from, to, amount, date };
  }
  app.recordMove = recordMove;
  r.post('/api/moves', act({}, (c) => {
    const x = recordMove(c, c.body);
    c.event({ short: `${c.user.name} רשם העברת כסף`, detail: `${ils(x.amount)} עברו מ${accName(x.from).replace(/^אצל /, '')} אל ${accName(x.to).replace(/^אצל /, '')} (${dmy(x.date)}). העברה פנימית — לא הכנסה ולא הוצאה.`, link: '#/settle' });
    return { id: x.id };
  }));

  // ---------- מחזורי השקעה ----------
  const cycles = () => db.prepare('SELECT * FROM cycles ORDER BY start_date, id').all();
  function ensureCycle() {
    let cy = db.prepare('SELECT * FROM cycles ORDER BY id DESC LIMIT 1').get();
    if (!cy) {
      const first = db.prepare('SELECT MIN(date) d FROM purchases').get().d || today();
      const id = Number(db.prepare('INSERT INTO cycles(name,start_date,note,created_at) VALUES(?,?,?,?)').run('מחזור השקעה 1', first, 'נוצר אוטומטית', Date.now()).lastInsertRowid);
      db.prepare('UPDATE purchases SET cycle_id=? WHERE cycle_id IS NULL').run(id);
      cy = db.prepare('SELECT * FROM cycles WHERE id=?').get(id);
    }
    return cy;
  }
  ensureCycle();
  db.prepare('UPDATE purchases SET cycle_id=(SELECT MIN(id) FROM cycles) WHERE cycle_id IS NULL').run();
  app.currentCycle = () => db.prepare('SELECT * FROM cycles ORDER BY id DESC LIMIT 1').get() || ensureCycle();
  // רכישה חדשה: הוספה למחזור הקיים (ברירת מחדל) או פתיחת מחזור חדש
  app.cycleForPurchase = (c, b, date) => {
    if (b.cycle === 'new') {
      const n = db.prepare('SELECT COUNT(*) n FROM cycles').get().n;
      const name = clean(b.cycleName, 60) || `מחזור השקעה ${n + 1}`;
      const id = Number(db.prepare('INSERT INTO cycles(name,start_date,note,created_by,created_at) VALUES(?,?,?,?,?)').run(name, date, clean(b.cycleNote), by(c), Date.now()).lastInsertRowid);
      c.audit({ action: 'פתיחת מחזור השקעה חדש', entity: 'cycle', id, after: { name, start: date } });
      return { id, name, isNew: true };
    }
    if (b.cycleId) { const cy = db.prepare('SELECT * FROM cycles WHERE id=?').get(Number(b.cycleId)); if (!cy) throw err(400, 'מחזור ההשקעה לא נמצא'); return { id: cy.id, name: cy.name }; }
    const cy = app.currentCycle(); return { id: cy.id, name: cy.name };
  };

  // ---------- מפל הכספים ----------
  // לכל מחזור: עלות כל הסחורה שנרכשה בו; תקבולים בפועל על סחורה מהמחזור (לפי הרכישה שממנה יצאו היחידות);
  // קודם מחזירים את מלוא העלות, אחר כך מכסים הוצאות, ורק מהיתרה יש רווח לחלוקה. חוב פתוח של לקוח אינו כסף.
  function waterfall(to = null) {
    const T = to || '9999-12-31';
    let cys = cycles(); if (!cys.length) cys = [ensureCycle()];
    const C = new Map(cys.map(x => [x.id, { id: x.id, name: x.name, start: x.start_date, note: x.note, cost: 0, units: 0, collected: 0, refunds: 0, expenses: 0 }]));
    // מחזור לפי תאריך: המחזור האחרון שהתחיל עד התאריך ושכבר היה קיים כשהפעולה נרשמה
    const byDate = (d, at = Infinity) => { let pick = cys[0].id; for (const x of cys) if (x.start_date <= d && (x.created_at || 0) <= at) pick = x.id; return pick; };
    const puCycle = new Map(db.prepare('SELECT id, cycle_id, date FROM purchases').all().map(p => [p.id, C.has(p.cycle_id) ? p.cycle_id : byDate(p.date)]));
    for (const p of db.prepare('SELECT id, qty, total, date FROM purchases WHERE voided_at IS NULL AND date<=?').all(T)) { const x = C.get(puCycle.get(p.id)); x.cost += p.total; x.units += p.qty; }
    for (const s of db.prepare('SELECT purchase_id, qty, value_out FROM supplier_returns WHERE voided_at IS NULL AND date<=?').all(T)) { const x = C.get(puCycle.get(s.purchase_id) || byDate(T)); x.cost -= s.value_out; x.units -= s.qty; }
    const wCache = new Map();
    const saleW = (saleId) => {
      if (wCache.has(saleId)) return wCache.get(saleId);
      const s = db.prepare('SELECT date, created_at FROM sales WHERE id=?').get(saleId);
      const m = new Map();
      for (const src of app.stock.saleSources(saleId)) { const cid = src.purchaseId && puCycle.has(src.purchaseId) ? puCycle.get(src.purchaseId) : byDate(s?.date || T, s?.created_at ?? Infinity); m.set(cid, (m.get(cid) || 0) + src.qty); }
      const w = [...m.entries()].filter(([, q]) => q > 0);
      const out = w.length ? w : [[byDate(s?.date || T, s?.created_at ?? Infinity), 1]];
      wCache.set(saleId, out); return out;
    };
    const spread = (amount, w, key) => { const parts = splitBy(amount, w.map(x => x[1])); w.forEach(([cid], i) => { C.get(cid)[key] += parts[i]; }); };
    // תקבולים בפועל (קבלות שלא בוטלו), לפי העסקה שהם מכסים
    for (const a of db.prepare(`SELECT i.sale_id, SUM(a.amount) s FROM allocations a JOIN receipts r ON r.id=a.receipt_id JOIN installments i ON i.id=a.installment_id
      WHERE r.voided_at IS NULL AND r.date<=? GROUP BY i.sale_id`).all(T)) spread(a.s, saleW(a.sale_id), 'collected');
    // כסף שהוחזר ללקוחות בהחזרת סחורה
    for (const x of db.prepare('SELECT sale_id, SUM(refund) s FROM sale_returns WHERE date<=? GROUP BY sale_id').all(T)) if (x.s) spread(x.s, saleW(x.sale_id), 'refunds');
    // הוצאות (כולל פער קופה): הוצאה של עסקה — למחזור של הסחורה שנמכרה בה; כללית — לפי התאריך
    for (const e of db.prepare(`SELECT t.ref_type, t.ref_id, t.date, t.created_at, SUM(e.amount) s FROM entries e JOIN txns t ON t.id=e.txn_id WHERE e.account LIKE 'exp:%' AND t.date<=? GROUP BY t.id`).all(T)) {
      if (!e.s) continue;
      const sid = e.ref_type === 'expense' ? db.prepare('SELECT sale_id FROM expenses WHERE id=?').get(e.ref_id)?.sale_id : null;
      if (sid) spread(e.s, saleW(sid), 'expenses'); else C.get(byDate(e.date, e.created_at)).expenses += e.s;
    }
    const list = [...C.values()].map(x => {
      const collected = x.collected - x.refunds;
      const recovered = Math.max(0, Math.min(collected, x.cost));
      const surplus = collected - recovered; // עודף אחרי החזר ההשקעה
      const covered = Math.max(0, Math.min(surplus, x.expenses));
      return { ...x, collected, recovered, toRecover: Math.max(0, x.cost - recovered), surplus, expensesCovered: covered, expensesUncovered: x.expenses - covered,
        profit: surplus - x.expenses, pct: x.cost > 0 ? Math.min(100, Math.floor((recovered / x.cost) * 1000) / 10) : (collected > 0 ? 100 : 0), locked: x.cost - recovered > 0 };
    });
    const sum = (k) => list.reduce((a, x) => a + x[k], 0);
    const B = ledger.balances({ to });
    const allocated = B.get('alloc');
    const pool = sum('surplus') - sum('expenses');
    const cost = sum('cost'), recovered = sum('recovered'), toRecover = sum('toRecover');
    const t = { cost, units: sum('units'), collected: sum('collected'), recovered, toRecover, surplus: sum('surplus'), expenses: sum('expenses'),
      expensesCovered: Math.max(0, Math.min(sum('surplus'), sum('expenses'))), expensesUncovered: Math.max(0, sum('expenses') - Math.max(0, sum('surplus'))),
      pool, allocated, available: Math.max(0, pool - allocated), pct: cost > 0 ? Math.min(100, Math.floor((recovered / cost) * 1000) / 10) : 0 };
    return { cycles: list, ...t };
  }
  app.waterfall = waterfall;

  // הודעת נעילה / פתיחה לחלוקת רווחים
  function lockInfo(W, amount) {
    if (amount > 0) return { locked: false, tone: 'good', text: 'ההשקעה כוסתה במלואה. ניתן לבצע חלוקת רווחים בהתאם ליתרה הזמינה.' };
    if (W.toRecover > 0 && W.available <= 0) return { locked: true, tone: 'bad', text: `טרם הושלם החזר ההשקעה על המלאי. נותרו ${ils(W.toRecover)} להחזר לפני שניתן יהיה להתחיל בחלוקת רווחים.` };
    if (W.expensesUncovered > 0 && W.available <= 0) return { locked: true, tone: 'warn', text: `ההשקעה הוחזרה, אבל יש הוצאות של ${ils(W.expensesUncovered)} שטרם כוסו מהתקבולים. רק אחרי כיסוין ניתן לחלק רווחים.` };
    if (W.available <= 0) return { locked: true, tone: 'warn', text: W.allocated > 0 ? 'כל הרווח שהתקבל בפועל כבר חולק. רווח נוסף יהיה זמין אחרי תקבולים נוספים.' : 'עדיין אין רווח שהתקבל בפועל לחלוקה.' };
    return { locked: true, tone: 'warn', text: 'יש רווח מהתקבולים, אבל הכסף לא פנוי כרגע (התחייבויות, רזרבה או כסף שכבר יצא). ראו פירוט.' };
  }
  app.lockInfo = lockInfo;

  // ---------- השקעה לפי שותף: כמה השקיע, כמה הוקצה להחזר מהתקבולים, כמה הוחזר בפועל ----------
  function capitalByPartner(W, B) {
    const P = partners();
    const rows = P.map(p => {
      const k = (kind) => B.k(`cap:${p.id}`, kind);
      const invested = -(k('invest') + k('purchase') + k('supplier_payment'));
      return { id: p.id, name: p.name, invested, returned: k('capital_return'), profitPct: p.profit_bp / 100 };
    });
    const totalInvested = rows.reduce((a, x) => a + Math.max(0, x.invested), 0);
    const pool = Math.min(W.recovered, totalInvested); // מתוך ההחזר שנצבר — כמה שייך למשקיעים
    const st = settings();
    let ear;
    if (st.capitalOrder === 'seq' && Array.isArray(st.capitalSeq)) {
      const order = [...st.capitalSeq.map(Number), ...rows.map(x => x.id).filter(id => !st.capitalSeq.map(Number).includes(id))];
      let left = pool; ear = new Map();
      for (const id of order) { const x = rows.find(z => z.id === id); if (!x) continue; const a = Math.min(left, Math.max(0, x.invested)); ear.set(id, a); left -= a; }
    } else {
      const parts = splitBy(pool, rows.map(x => Math.max(0, x.invested)));
      ear = new Map(rows.map((x, i) => [x.id, Math.min(parts[i], Math.max(0, x.invested))]));
    }
    return rows.map(x => {
      const earmarked = ear.get(x.id) || 0;
      return { ...x, investPct: totalInvested ? Math.round((Math.max(0, x.invested) / totalInvested) * 1000) / 10 : 0, earmarked,
        due: Math.max(0, earmarked - x.returned), notRecovered: Math.max(0, x.invested - Math.max(earmarked, x.returned)), outstanding: x.invested - x.returned };
    });
  }
  app.capitalOf = (pid) => { const W = waterfall(); const B = ledger.balances(); return capitalByPartner(W, B).find(x => x.id === Number(pid)); };

  // ---------- תמונת מצב כספית מלאה (לוח הבקרה) ----------
  function snapshot() {
    const B = ledger.balances();
    const W = waterfall();
    const D = app.distributable();
    const P = partners();
    const cap = capitalByPartner(W, B);
    const prods = db.prepare('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY id').all().map(p => ({ ...p, s: ledger.stock(p.id) }));
    const unitsLeft = prods.reduce((a, p) => a + p.s.qty, 0);
    const soldUnits = -db.prepare("SELECT COALESCE(SUM(m.qty),0) n FROM inv_moves m JOIN txns t ON t.id=m.txn_id WHERE t.kind IN ('sale','sale_return')").get().n;
    const places = placesAll().map(acc => ({ acc, name: accName(acc), amount: B.get(acc) })).filter(x => x.amount !== 0 || x.acc === 'cash' || x.acc.startsWith('held:'));
    const money = places.reduce((a, x) => a + x.amount, 0);
    const supplierOwed = Object.keys(B.acc).filter(a => a.startsWith('ap:')).reduce((s, a) => s + Math.max(0, -B.acc[a]), 0);
    const capOut = Math.max(0, -B.sumPrefix('cap:'));
    const expenseOwed = -B.sumPrefix('pay:'), profitOwed = -B.sumPrefix('dist:'), reserve = settings().reserve || 0;
    // לאן מיועד הכסף שיש בידי העסק — לפי סדר הקדימויות
    let left = money;
    const take = (need) => { const a = Math.max(0, Math.min(left, need)); left -= a; return a; };
    const designation = [
      { key: 'capital', label: 'מיועד להחזר השקעה לשותפים', amount: take(capOut), need: capOut },
      { key: 'suppliers', label: 'מיועד לתשלום לספקים', amount: take(supplierOwed), need: supplierOwed },
      { key: 'expenses', label: 'מיועד להחזר הוצאות לשותפים', amount: take(expenseOwed), need: expenseOwed },
      { key: 'profitOwed', label: 'רווח שאושר וטרם הועבר', amount: take(profitOwed), need: profitOwed },
      { key: 'reserve', label: 'רזרבה', amount: take(reserve), need: reserve },
      { key: 'available', label: 'זמין לחלוקת רווחים', amount: take(D.amount), need: D.amount },
    ];
    designation.push({ key: 'rest', label: 'יתרה פנויה (הון חוזר)', amount: left, need: left });
    const lock = lockInfo(W, D.amount);
    const pcts = app.pctsAt ? app.pctsAt(today()) : {};
    const shares = splitBy(D.amount, P.map(p => Number(pcts[p.id] ?? p.profit_bp / 100)));
    const gross = -B.get('rev') - B.get('cogs');
    return {
      inventory: { bought: W.units, sold: soldUnits, left: unitsLeft, costValue: B.sumPrefix('inv:'), saleValue: prods.reduce((a, p) => a + p.s.qty * p.planned_price, 0) },
      investment: { stockCost: W.cost, recovered: W.recovered, returnedToInvestors: cap.reduce((a, x) => a + x.returned, 0), waiting: cap.reduce((a, x) => a + x.due, 0),
        toCollect: W.toRecover, pct: W.pct, invested: cap.reduce((a, x) => a + x.invested, 0), businessFunded: Math.max(0, W.recovered - cap.reduce((a, x) => a + x.earmarked, 0)) },
      money: { sales: -B.get('rev'), collected: W.collected, ar: B.get('ar'), places, total: money, expenses: B.sumPrefix('exp:') },
      profit: { gross, afterExpenses: gross - B.sumPrefix('exp:'), forecast: prods.reduce((a, p) => a + Math.round(p.s.qty * (p.planned_price - p.s.avg)), 0),
        waterfallPool: W.pool, distributable: D.amount, distributed: W.allocated, shares: P.map((p, i) => ({ id: p.id, name: p.name, pct: Number(pcts[p.id] ?? p.profit_bp / 100), amount: shares[i] })) },
      partners: cap.map(x => ({ ...x, held: B.get(`held:${x.id}`), allocated: -B.k(`dist:${x.id}`, 'allocation'), withdrawn: B.k(`dist:${x.id}`, 'withdrawal'), profitDue: -B.get(`dist:${x.id}`), expenseDue: -B.get(`pay:${x.id}`) })),
      waterfall: W, distributable: D, lock, designation, liabilities: { capital: capOut, suppliers: supplierOwed, expenses: expenseOwed, profit: profitOwed, reserve },
      capitalOrder: settings().capitalOrder === 'seq' ? 'seq' : 'pro', capitalSeq: settings().capitalSeq || [],
    };
  }
  app.capitalSnapshot = snapshot;
  r.get('/api/capital', () => snapshot());
  r.get('/api/cycles', () => waterfall().cycles);
  r.post('/api/cycles/:id', act({ owner: true }, (c) => {
    const cy = db.prepare('SELECT * FROM cycles WHERE id=?').get(Number(c.params.id)); if (!cy) throw err(404, 'המחזור לא נמצא');
    const name = clean(c.body.name, 60) || cy.name;
    db.prepare('UPDATE cycles SET name=?, note=? WHERE id=?').run(name, clean(c.body.note ?? cy.note), cy.id);
    c.audit({ action: 'עדכון מחזור השקעה', entity: 'cycle', id: cy.id, before: cy, after: { name } });
    return { ok: true };
  }));

  // ---------- התחשבנות שותפים ----------
  const one = (sql, ...a) => db.prepare(sql).get(...a).s;
  function settlementPreview(q = {}) {
    const S = snapshot();
    const B = ledger.balances();
    const P = partners();
    const maxD = S.distributable.amount;
    const want = q.distribute === undefined || q.distribute === null || q.distribute === '' ? maxD : toAg(q.distribute);
    const pcts = app.pctsAt ? app.pctsAt(today()) : {};
    const pctList = P.map(p => Number(pcts[p.id] ?? p.profit_bp / 100));
    const distribute = Math.max(0, Math.min(want, maxD));
    const shares = splitBy(distribute, pctList);
    const rows = S.partners.map((x, i) => {
      const pid = x.id;
      const received = one("SELECT COALESCE(SUM(amount),0) s FROM receipts WHERE voided_at IS NULL AND (collector=? OR (collector IS NULL AND received_by=?))", `p:${pid}`, pid);
      const transferred = one('SELECT COALESCE(SUM(amount),0) s FROM transfers WHERE partner_id=? AND voided_at IS NULL', pid)
        + one("SELECT COALESCE(SUM(amount),0) s FROM money_moves WHERE voided_at IS NULL AND from_acc=? AND to_acc NOT LIKE 'held:%' AND to_acc NOT LIKE 'hold:%'", `held:${pid}`);
      const paidExpenses = -(B.k(`pay:${pid}`, 'expense') + B.k(`pay:${pid}`, 'purchase') + B.k(`pay:${pid}`, 'supplier_payment'));
      const share = shares[i];
      const owe = { expense: Math.max(0, x.expenseDue), capital: x.due, profit: Math.max(0, x.profitDue) + share };
      const owed = owe.expense + owe.capital + owe.profit;
      return { id: pid, name: x.name, investPct: x.investPct, profitPct: pctList[i], invested: x.invested, received, transferred, paidExpenses, reimbursed: B.k(`pay:${pid}`, 'reimburse'),
        capitalEarmarked: x.earmarked, capitalReturned: x.returned, capitalDue: x.due, profitAllocated: x.allocated, profitShareNow: share, withdrawn: x.withdrawn,
        profitDue: Math.max(0, x.profitDue) + share, expenseDue: Math.max(0, x.expenseDue), held: x.held, owe, owed, net: owed - x.held };
    });
    // מי מעביר למי: מי שמחזיק כספי עסק מעביר למי שמגיע לו; יתרה — לקופה או מהקופה
    const parts = (g, amount) => { // ממה מורכב הסכום שהמקבל מקבל: החזר הוצאות → החזר השקעה → רווח
      const out = []; let left = amount;
      for (const [k, kind] of [['expense', 'reimburse'], ['capital', 'capital_return'], ['profit', 'withdrawal']]) { const a = Math.min(left, g.rest[k]); if (a > 0) { out.push({ kind, amount: a }); g.rest[k] -= a; left -= a; } }
      return out;
    };
    const getters = rows.filter(x => x.net > 0).map(x => ({ x, left: x.net, rest: { ...x.owe } }));
    const payers = rows.filter(x => x.net < 0).map(x => ({ x, left: -x.net }));
    const transfers = [];
    const LBL = { reimburse: 'החזר הוצאות', capital_return: 'החזר השקעה', withdrawal: 'רווח' };
    for (const g of getters) for (const y of payers) {
      const a = Math.min(g.left, y.left); if (!a) continue;
      // הסכום שמגיע למקבל — אבל קודם מקזזים מה שהוא עצמו מחזיק
      transfers.push({ from: `held:${y.x.id}`, fromName: y.x.name, toPartner: g.x.id, toName: g.x.name, amount: a, parts: [], text: `${y.x.name} מעביר ל${g.x.name} ${ils(a)}` });
      g.left -= a; y.left -= a;
    }
    for (const y of payers) if (y.left > 0) transfers.push({ from: `held:${y.x.id}`, fromName: y.x.name, toPartner: null, to: 'cash', toName: 'קופת העסק', amount: y.left, parts: [{ kind: 'move', amount: y.left }], text: `${y.x.name} מעביר לקופת העסק ${ils(y.left)}` });
    for (const g of getters) if (g.left > 0) transfers.push({ from: 'cash', fromName: 'קופת העסק', toPartner: g.x.id, toName: g.x.name, amount: g.left, parts: [], text: `העסק משלם ל${g.x.name} ${ils(g.left)}` });
    // פירוק כל העברה לשותף לסוגי תשלום (אחרי קיזוז מה שהוא מחזיק בעצמו)
    for (const x of rows) {
      let selfHeld = Math.max(0, x.held); const selfParts = [];
      const rest = { ...x.owe };
      // קודם: כספי העסק שהשותף מחזיק בעצמו משמשים לתשלום מה שמגיע לו (קיזוז, בלי להעביר כסף)
      for (const [k, kind] of [['expense', 'reimburse'], ['capital', 'capital_return'], ['profit', 'withdrawal']]) { const a = Math.min(selfHeld, rest[k]); if (a > 0) { selfParts.push({ kind, amount: a }); rest[k] -= a; selfHeld -= a; } }
      if (selfParts.length) transfers.push({ from: `held:${x.id}`, fromName: x.name, toPartner: x.id, toName: x.name, amount: selfParts.reduce((a, z) => a + z.amount, 0), parts: selfParts, self: true,
        text: `${x.name} מקזז ${ils(selfParts.reduce((a, z) => a + z.amount, 0))} מכספי העסק שאצלו (${selfParts.map(z => `${LBL[z.kind]} ${ils(z.amount)}`).join(', ')})` });
      const gg = { rest };
      for (const t of transfers.filter(z => z.toPartner === x.id && !z.self)) t.parts = parts(gg, t.amount);
    }
    for (const t of transfers) if (!t.self && t.toPartner) t.text += ` (${t.parts.map(z => `${LBL[z.kind]} ${ils(z.amount)}`).join(', ')})`;
    const ordered = [...transfers.filter(t => t.self), ...transfers.filter(t => !t.self)];
    const cashShort = ordered.filter(t => t.from === 'cash').reduce((a, t) => a + t.amount, 0) > Math.max(0, B.get('cash'));
    const stateId = db.prepare('SELECT COALESCE(MAX(id),0) m FROM txns').get().m;
    return { at: Date.now(), date: today(), distribute, requested: want, maxDistribute: maxD, overMax: want > maxD, shares: P.map((p, i) => ({ id: p.id, name: p.name, pct: pctList[i], amount: shares[i] })),
      partners: rows, transfers: ordered, cashShort, lock: S.lock, waterfall: { cost: S.waterfall.cost, collected: S.waterfall.collected, recovered: S.waterfall.recovered, toRecover: S.waterfall.toRecover,
        expenses: S.waterfall.expenses, pool: S.waterfall.pool, allocated: S.waterfall.allocated, available: S.waterfall.available, pct: S.waterfall.pct, cycles: S.waterfall.cycles },
      money: S.money, designation: S.designation, stateId };
  }
  app.settlementPreview = settlementPreview;
  r.get('/api/settle', (c) => settlementPreview({ distribute: c.q.get('distribute') }));

  // ביצוע התחשבנות: רק המנהל הראשי, אחרי תצוגה מקדימה. מקצה רווח לשותפים (אם יש רווח זמין) ושומר את ההתחשבנות בהיסטוריה.
  // ההעברות בפועל (החזר השקעה, משיכת רווח, העברות בין שותפים) נרשמות כל אחת בנפרד.
  r.post('/api/settle', act({ owner: true }, (c) => {
    const b = c.body;
    const pv = settlementPreview({ distribute: b.distribute });
    if (b.stateId === undefined || Number(b.stateId) !== pv.stateId) throw err(409, 'הנתונים השתנו מאז התצוגה המקדימה (נרשמה פעולה חדשה). יש לרענן את התצוגה ולאשר שוב.', { stale: true });
    if (pv.overMax) throw err(409, pv.maxDistribute === 0 ? pv.lock.text : `אפשר לחלק עד ${ils(pv.maxDistribute)} — לא יותר מהרווח הזמין בפועל.`);
    if (pv.distribute > 0) app.needReauth(c);
    const id = Number(db.prepare('INSERT INTO settlements(at,date,amount,snapshot,note,by_id,by_name) VALUES(?,?,?,?,?,?,?)')
      .run(Date.now(), today(), pv.distribute, JSON.stringify(pv), clean(b.note, 300), c.user.id, c.user.name).lastInsertRowid);
    if (pv.distribute > 0) {
      const lines = [['alloc', pv.distribute], ...pv.shares.filter(s => s.amount).map(s => [`dist:${s.id}`, -s.amount])];
      const txn = ledger.post({ kind: 'allocation', date: today(), memo: `חלוקת רווחים בהתחשבנות שותפים: ${pv.shares.map(s => `${s.name} ${ils(s.amount)}`).join(', ')}`, refType: 'settlement', refId: id, lines, by: by(c) });
      db.prepare('UPDATE settlements SET txn_id=? WHERE id=?').run(txn, id);
    }
    c.audit({ action: 'ביצוע התחשבנות שותפים', entity: 'settlement', id, after: { distribute: pv.distribute, shares: pv.shares, transfers: pv.transfers.map(t => t.text) } });
    c.event({ short: `${c.user.name} אישר התחשבנות שותפים`, detail: `${pv.distribute ? `חולקו ${ils(pv.distribute)}: ${pv.shares.map(s => `${s.name} ${ils(s.amount)} (${s.pct}%)`).join(', ')}.` : 'ללא חלוקת רווחים.'}\n${pv.transfers.map(t => t.text).join('\n') || 'אין העברות נדרשות.'}`, link: `#/settle/${id}` });
    return { id, distribute: pv.distribute };
  }));
  r.get('/api/settlements', () => db.prepare('SELECT id, at, date, amount, note, by_name, voided_at FROM settlements ORDER BY id DESC').all());
  r.get('/api/settlements/:id', (c) => {
    const s = db.prepare('SELECT * FROM settlements WHERE id=?').get(Number(c.params.id)); if (!s) throw err(404, 'ההתחשבנות לא נמצאה');
    return { ...s, snapshot: JSON.parse(s.snapshot) };
  });
}

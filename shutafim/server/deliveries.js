// משלוח וגבייה למכירה: מי שלח (שליח), איזה שותף מנהל את המשלוח, כמה עלה המשלוח לעסק, כמה הלקוח מסר לשליח,
// ומעקב אחרי הכסף של כל גבייה: אצל מי הוא עכשיו, מי מסר למי, וכמה ממנו הגיע למממן המלאי ואושר כהחזר מימון.
// הכול מחובר לרישומים הקיימים: הגבייה = תקבול אחד (קבלה אחת ללקוח), דמי השליח = הוצאה אחת שמשויכת למכירה,
// מסירת כסף = העברה פנימית (לא קבלה ולא תנועת מלאי), וייעוד הכסף אצל המממן = ניתוב (שותף מציע, המנהל הראשי מאשר).
import { err, toAg, ils, todayIL, needDate, clean, dmy, hhmm } from './util.js';

const FEE_MODE = { collection: 'השליח לקח מתוך הגבייה', pocket: 'שותף שילם לשליח מכיסו', held: 'שותף שילם מכספי העסק שאצלו', cash: 'שולם מקופת העסק', none: 'ללא עלות משלוח' };
export const DELIVERY_CAT = 'משלוח / שליח';

export function registerDeliveries(app) {
  const { db, r, act } = app;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const uname = (id) => (id ? one('SELECT name FROM users WHERE id=?', id)?.name || '' : '');
  const direct = () => (app.receiptsDirect ? app.receiptsDirect() : false);
  const accShort = (acc) => app.accName(acc).replace(/^אצל /, '');
  const sale = (id) => { const s = one('SELECT * FROM sales WHERE id=?', Number(id)); if (!s) throw err(404, 'המכירה לא נמצאה'); if (s.voided_at) throw err(409, 'המכירה בוטלה'); return s; };
  const delivery = (id) => { const d = one('SELECT * FROM shipments WHERE id=?', Number(id)); if (!d) throw err(404, 'המשלוח לא נמצא'); if (d.voided_at) throw err(409, 'המשלוח בוטל'); return d; };
  const custOf = (s) => one('SELECT id, name FROM customers WHERE id=?', s.customer_id);
  const liveReceipt = (d) => { const x = d.receipt_id ? one('SELECT * FROM receipts WHERE id=?', d.receipt_id) : null; return x && !x.voided_at ? x : null; };
  const liveExpense = (d) => { const x = d.expense_id ? one('SELECT * FROM expenses WHERE id=?', d.expense_id) : null; return x && !x.voided_at ? x : null; };
  const later = (c, f) => { if (!c.approval?.simulate) f(); };

  // ---------- מממן המלאי: לפי הרכישות שמהן נמכרו היחידות ----------
  function financiers(s) {
    const m = new Map();
    for (const src of app.stock.saleSources(s.id)) {
      if (!src.purchaseId) continue;
      const pu = one('SELECT funding FROM purchases WHERE id=?', src.purchaseId); if (!pu) continue;
      for (const f of JSON.parse(pu.funding || '[]')) {
        if (!['pocket', 'partner'].includes(f.source) || !f.partnerId) continue;
        const k = `${f.partnerId}:${f.source}`;
        const pq = one('SELECT qty FROM purchases WHERE id=?', src.purchaseId)?.qty || 1;
        const share = Math.round(f.amount * src.qty / pq); // החלק של היחידות שנמכרו מתוך המימון של הרכישה
        const x = m.get(k) || { partnerId: Number(f.partnerId), name: app.pname(f.partnerId), kind: f.source, purpose: f.source === 'pocket' ? 'stock' : 'capital', amount: 0, purchases: [] };
        x.amount += share; if (!x.purchases.includes(src.purchaseId)) x.purchases.push(src.purchaseId);
        m.set(k, x);
      }
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  }

  // ---------- מעקב הכסף של גבייה אחת ----------
  function track(d) {
    const pos = new Map(), inflow = new Map(), reserved = new Map(), hist = [];
    const add = (map, acc, x) => map.set(acc, (map.get(acc) || 0) + x);
    const s = one('SELECT * FROM sales WHERE id=?', d.sale_id), cu = custOf(s), courier = app.hname(d.courier_id);
    hist.push({ at: d.created_at, date: d.date, kind: 'delivery', text: `נרשם משלוח: ${courier} (שליח)${d.manager_id ? `, באחריות ${app.pname(d.manager_id)}` : ''}${d.cost ? `, עלות ${ils(d.cost)}` : ''}`, by: uname(d.created_by) });
    const rc = d.receipt_id ? one('SELECT * FROM receipts WHERE id=?', d.receipt_id) : null;
    if (rc) {
      if (!rc.voided_at) { add(pos, rc.dest_acc, rc.amount); add(inflow, rc.dest_acc, rc.amount); }
      hist.push({ at: rc.created_at, date: rc.date, time: hhmm(rc.created_at), kind: 'collect', amount: rc.amount, from: cu?.name, to: accShort(rc.dest_acc), voided: !!rc.voided_at,
        text: `${cu?.name || 'הלקוח'} מסר ל${accShort(rc.dest_acc)} ${ils(rc.amount)} (${rc.method || 'אחר'})${rc.voided_at ? ' · הגבייה בוטלה' : ''}`, by: uname(rc.created_by), link: `#/receipt/${rc.id}` });
    }
    const ex = d.expense_id ? one('SELECT * FROM expenses WHERE id=?', d.expense_id) : null;
    if (ex) {
      const live = !ex.voided_at;
      if (live && ex.source === 'hold') add(pos, `hold:${ex.holder_id}`, -ex.amount);
      hist.push({ at: ex.created_at, date: ex.date, time: ex.time, kind: 'fee', amount: ex.amount, voided: !live,
        text: `דמי משלוח ${ils(ex.amount)} ל${courier}: ${ex.source === 'hold' ? `${courier} לקח מתוך הגבייה` : app.expView(ex).sourceName}${live ? '' : ' · בוטל'}`, by: uname(ex.created_by) });
    }
    for (const m of all('SELECT * FROM money_moves WHERE delivery_id=? ORDER BY id', d.id)) {
      if (!m.voided_at) { add(pos, m.from_acc, -m.amount); add(pos, m.to_acc, m.amount); add(inflow, m.to_acc, m.amount); }
      hist.push({ at: m.created_at, date: m.date, time: m.time || hhmm(m.created_at), kind: 'move', amount: m.amount, from: accShort(m.from_acc), to: accShort(m.to_acc), voided: !!m.voided_at, moveId: m.id,
        text: `${accShort(m.from_acc)} מסר ל${m.to_acc === 'cash' ? 'קופת העסק' : m.to_acc === 'bank' ? 'חשבון הבנק' : accShort(m.to_acc)} ${ils(m.amount)}${m.voided_at ? ' · בוטל' : ''}`, by: uname(m.created_by) });
    }
    // ייעוד הכסף (ניתוב) שנעשה על הגבייה הזו
    const repaid = [];
    let pendingRoute = 0;
    if (rc) for (const g of all("SELECT * FROM routings WHERE receipt_id=? AND kind='route' ORDER BY id", rc.id)) {
      const lines = all('SELECT * FROM routing_lines WHERE routing_id=? ORDER BY id', g.id);
      for (const l of lines) {
        if (g.status === 'pending' && l.state === 'proposed') { add(reserved, g.src_acc, l.amount); pendingRoute += l.amount; }
        if (!['done', 'transferred'].includes(l.state)) continue;
        if (l.payout_id) { add(pos, g.src_acc, -l.amount); repaid.push({ partnerId: l.partner_id, purpose: l.purpose, category: l.category, amount: l.amount, from: g.src_acc, routingId: g.id }); }
        else if (l.move_id) { const mv = one('SELECT * FROM money_moves WHERE id=?', l.move_id); if (mv && !mv.voided_at && !mv.delivery_id) { add(pos, mv.from_acc, -mv.amount); add(pos, mv.to_acc, mv.amount); } }
      }
      const lineTxt = lines.filter(l => l.state !== 'void').map(l => `${app.routingPurpose?.[l.purpose] || l.purpose}${l.partner_id ? ` ל${app.pname(l.partner_id)}` : ''} ${ils(l.amount)}`).join(', ');
      hist.push({ at: g.proposed_at, kind: 'route', amount: g.amount, text: `ייעוד הכסף ש${app.accName(g.src_acc)}: ${lineTxt}`, by: g.proposed_name, routingId: g.id, status: g.status });
      if (g.decided_at && g.status !== 'pending') hist.push({ at: g.decided_at, kind: 'route-decision', text: `${g.status === 'approved' ? '🟢 אושר' : g.status === 'rejected' ? `🔴 נדחה${g.reason ? `: ${g.reason}` : ''}` : g.status === 'reversed' ? '↩️ בוטל בתיקון מתועד' : '⚪ בוטל'} · ניתוב ${g.id}`, by: g.decided_name, routingId: g.id });
    }
    hist.sort((a, b) => (a.at || 0) - (b.at || 0));
    for (const h of hist) if (!h.date && h.at) h.date = todayIL(); // תאריך לתצוגה
    const holders = [...new Set([...pos.keys(), ...inflow.keys()])].map(acc => {
      const pid = /^held:(\d+)$/.exec(acc)?.[1];
      const rep = repaid.filter(x => x.from === acc);
      return { acc, name: acc === 'cash' ? 'קופת העסק' : acc === 'bank' ? 'חשבון הבנק' : accShort(acc), kind: acc.startsWith('hold:') ? 'courier' : pid ? 'partner' : 'business', partnerId: pid ? Number(pid) : null,
        amount: pos.get(acc) || 0, received: inflow.get(acc) || 0, reserved: reserved.get(acc) || 0, available: (pos.get(acc) || 0) - (reserved.get(acc) || 0),
        repaid: rep.reduce((a, x) => a + x.amount, 0), repaidStock: rep.filter(x => x.purpose === 'stock' || x.purpose === 'capital').reduce((a, x) => a + x.amount, 0) };
    }).filter(h => h.amount || h.received || h.repaid);
    return { pos, holders, hist, repaid, pendingRoute, collected: rc && !rc.voided_at ? rc.amount : 0, fee: ex && !ex.voided_at ? ex.amount : 0, receipt: rc };
  }

  function view(d) {
    const s = one('SELECT * FROM sales WHERE id=?', d.sale_id), t = track(d), sv = app.saleView(s);
    const feePayer = d.fee_payer ? app.pname(d.fee_payer) : '';
    return { id: d.id, saleId: d.sale_id, customerId: s.customer_id, customer: custOf(s)?.name, date: d.date, courierId: d.courier_id, courier: app.hname(d.courier_id), managerId: d.manager_id, manager: d.manager_id ? app.pname(d.manager_id) : '',
      cost: d.cost, feeMode: d.fee_mode, feeModeLabel: `${FEE_MODE[d.fee_mode]}${feePayer && ['pocket', 'held'].includes(d.fee_mode) ? ` (${feePayer})` : ''}`, feePayerId: d.fee_payer, note: d.note,
      receiptId: t.receipt && !t.receipt.voided_at ? t.receipt.id : null, collected: t.collected, fee: t.fee, customerOpen: sv.open, saleNet: sv.net, salePaid: sv.paid,
      // כמה השליח צריך למסור: מה שגבה פחות דמי המשלוח שלקח מתוך הגבייה
      toHandOver: t.collected - (d.fee_mode === 'collection' ? t.fee : 0),
      holders: t.holders, history: t.hist, repaid: t.repaid.map(x => ({ ...x, partner: app.pname(x.partnerId) })), pendingRoute: t.pendingRoute,
      createdBy: uname(d.created_by), createdAt: d.created_at };
  }

  // ---------- רישום ----------
  function courierOf(c, b) {
    if (b.newCourier && clean(b.newCourier.name, 60)) {
      const name = clean(b.newCourier.name, 60);
      const ex = one('SELECT * FROM holders WHERE name=? AND active=1', name);
      if (ex) return ex;
      const id = Number(db.prepare('INSERT INTO holders(name,kind,phone,active,created_by,created_at) VALUES(?,?,?,1,?,?)').run(name, 'courier', clean(b.newCourier.phone, 20), c.user.id, Date.now()).lastInsertRowid);
      c.audit({ action: 'הוספת שליח', entity: 'holder', id, after: { name, kind: 'courier' } });
      return one('SELECT * FROM holders WHERE id=?', id);
    }
    const h = app.holder(b.courierId); if (!h.active) throw err(400, `${h.name} לא פעיל`);
    return h;
  }
  const amt = (v, label) => { const a = toAg(v); if (!Number.isInteger(a) || a < 0) throw err(400, `${label} לא תקין`); return a; };

  // הוצאת המשלוח: פעם אחת, משויכת למכירה (ולכן גם לכרטיס הלקוח)
  function feeExpense(c, d, courier) {
    if (d.expense_id || !d.cost || d.fee_mode === 'none') return null;
    const base = { category: DELIVERY_CAT, amount: d.cost / 100, date: d.date, saleId: d.sale_id, payee: courier.name, description: `משלוח ${d.id}`, bearer: 'business', saveCategory: false };
    let b;
    if (d.fee_mode === 'collection') {
      const rc = liveReceipt(d); if (!rc) return null; // נרשם ברגע שנרשמת הגבייה
      if (d.cost > rc.amount) throw err(400, `דמי המשלוח (${ils(d.cost)}) גדולים מהסכום שנגבה (${ils(rc.amount)})`);
      b = { ...base, source: 'hold', holderId: d.courier_id };
    } else if (d.fee_mode === 'cash') b = { ...base, source: 'cash' };
    else b = { ...base, source: d.fee_mode, paidBy: d.fee_payer };
    const x = app.createExpense(c, b, { quiet: true });
    db.prepare('UPDATE shipments SET expense_id=? WHERE id=?').run(x.id, d.id);
    return x;
  }

  // גבייה מהלקוח: תקבול אחד שמוקצה לחוב של המכירה הזו; הכסף נשאר אצל השליח
  function collect(c, d, b) {
    if (liveReceipt(d)) throw err(409, 'לגבייה של המשלוח הזה כבר נרשם תשלום. תשלום נוסף רושמים בכרטיס הלקוח.');
    const amount = amt(b.amount, 'הסכום שנגבה'); if (!amount) throw err(400, 'יש להזין כמה הלקוח מסר לשליח');
    const s = one('SELECT * FROM sales WHERE id=?', d.sale_id);
    const open = app.instRows(s.id).filter(i => i.open > 0);
    const total = open.reduce((a, i) => a + i.open, 0);
    if (amount > total) throw err(400, `הסכום שנגבה (${ils(amount)}) גדול מהיתרה הפתוחה של המכירה (${ils(total)})`);
    let left = amount; const allocations = [];
    for (const i of open) { if (!left) break; const a = Math.min(left, i.open); allocations.push({ installmentId: i.id, amount: a / 100 }); left -= a; }
    const date = needDate(b.date || d.date || todayIL());
    const x = app.recordReceipt(c, { customerId: s.customer_id, date, time: b.time || null, amount, method: b.method || 'מזומן', collector: `h:${d.courier_id}`, destAcc: 'with', note: `גבייה במשלוח ${d.id}`, allocations });
    db.prepare('UPDATE shipments SET receipt_id=? WHERE id=?').run(x.id, d.id);
    return x;
  }

  function create(c, saleId, b) {
    const s = sale(saleId);
    const courier = courierOf(c, b);
    const manager = b.managerId ? app.partner(b.managerId) : null;
    const cost = amt(b.cost || 0, 'עלות המשלוח');
    const mode = FEE_MODE[b.feeMode] ? b.feeMode : cost ? 'collection' : 'none';
    if (mode === 'none' && cost) throw err(400, 'יש לבחור איך שולמו דמי המשלוח');
    if (mode !== 'none' && !cost) throw err(400, 'יש להזין את עלות המשלוח לעסק');
    const payer = ['pocket', 'held'].includes(mode) ? app.partner(b.feePayerId ?? manager?.id).id : null;
    const date = needDate(b.date || s.date);
    const id = Number(db.prepare('INSERT INTO shipments(sale_id,courier_id,manager_id,date,cost,fee_mode,fee_payer,note,idem,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.id, courier.id, manager?.id || null, date, cost, mode, payer, clean(b.note, 300) || null, c.idemKey ? `d:${c.idemKey}:${s.id}` : null, c.user.id, Date.now()).lastInsertRowid);
    let d = one('SELECT * FROM shipments WHERE id=?', id);
    let rc = null;
    if (toAg(b.collected) > 0) { rc = collect(c, d, { amount: b.collected, date, method: b.method, time: b.time }); d = one('SELECT * FROM shipments WHERE id=?', id); }
    const ex = feeExpense(c, d, courier);
    const v = view(one('SELECT * FROM shipments WHERE id=?', id));
    c.audit({ action: 'רישום משלוח וגבייה', entity: 'delivery', id, customerId: s.customer_id, link: `#/sale/${s.id}`,
      after: { sale: s.id, courier: courier.name, manager: manager?.name || null, cost, feeMode: FEE_MODE[mode], feePayer: payer ? app.pname(payer) : null, collected: v.collected, receipt: rc?.docNo || null, expense: ex?.id || null } });
    const txt = `${v.customer}: ${courier.name} שלח${manager ? ` (באחריות ${manager.name})` : ''}${v.collected ? `, גבה ${ils(v.collected)}` : ''}${cost ? `, דמי משלוח ${ils(cost)} (${FEE_MODE[mode]})` : ''}. ${v.collected ? `נשאר אצל ${courier.name} למסירה ${ils(v.toHandOver)}. ` : ''}נשאר ללקוח לשלם ${ils(v.customerOpen)}.`;
    c.event({ short: `${c.user.name} רשם משלוח וגבייה`, detail: txt, link: `#/sale/${s.id}` });
    if (!c.approval && c.user.role !== 'owner') later(c, () => app.notifyOwner?.({ short: `${c.user.name} רשם משלוח וגבייה`, detail: txt, kind: 'request', link: `#/sale/${s.id}` }));
    return { id, delivery: v };
  }
  app.deliveryCreate = create;

  function transfer(c, d, b) {
    const t = track(d);
    const from = app.moneyAcc(b.from, 'ממי עובר הכסף'), to = app.moneyAcc(b.to, 'למי עובר הכסף');
    if (from === to) throw err(400, 'אי אפשר להעביר כסף לאותו מחזיק');
    const amount = amt(b.amount, 'הסכום'); if (!amount) throw err(400, 'הסכום צריך להיות גדול מאפס');
    const h = t.holders.find(x => x.acc === from);
    const avail = h ? h.available : 0;
    if (amount > avail) throw err(409, `מהגבייה הזו נמצאים ${app.accName(from)} ${ils(Math.max(0, avail))} זמינים${h?.reserved ? ` (עוד ${ils(h.reserved)} בניתוב שממתין לאישור)` : ''}. אי אפשר להעביר ${ils(amount)}.`, { kind: 'over_transfer' });
    const mv = app.recordMove(c, { from, to, amount: amount / 100, date: b.date || todayIL(), time: b.time || hhmm(Date.now()), note: clean(b.note, 200) || `משלוח ${d.id}` });
    db.prepare('UPDATE money_moves SET delivery_id=? WHERE id=?').run(d.id, mv.id);
    const s = one('SELECT * FROM sales WHERE id=?', d.sale_id);
    const txt = `${accShort(from)} מסר ל${to === 'cash' ? 'קופת העסק' : accShort(to)} ${ils(amount)} מהגבייה של ${custOf(s)?.name} (${dmy(mv.date)}). העברה פנימית — ללא קבלה ללקוח וללא תנועת מלאי.`;
    c.audit({ action: 'מסירת כסף מגבייה במשלוח', entity: 'delivery', id: d.id, customerId: s.customer_id, link: `#/sale/${s.id}`, after: { from, to, amount, date: mv.date, moveId: mv.id } });
    c.event({ short: `${c.user.name} רשם העברת כסף`, detail: txt, link: `#/sale/${s.id}` });
    if (!c.approval && c.user.role !== 'owner') later(c, () => app.notifyOwner?.({ short: `${c.user.name} רשם העברת כסף`, detail: txt, kind: 'request', link: `#/sale/${s.id}` }));
    return { id: mv.id, delivery: view(one('SELECT * FROM shipments WHERE id=?', d.id)) };
  }

  // ייעוד כסף שהגיע לשותף (למשל לרובי, מממן המלאי): החזר מימון / החזר הוצאה / רווח — דרך מנגנון הניתוב (שותף מציע, המנהל מאשר)
  function route(c, d, b) {
    const t = track(d);
    if (!t.receipt || t.receipt.voided_at) throw err(409, 'עוד לא נרשמה גבייה במשלוח הזה');
    const from = app.moneyAcc(b.from, 'אצל מי הכסף');
    const h = t.holders.find(x => x.acc === from);
    const lines = (Array.isArray(b.lines) ? b.lines : []).filter(l => toAg(l.amount) > 0);
    const total = lines.reduce((a, l) => a + toAg(l.amount), 0);
    if (!total) throw err(400, 'יש להזין סכום לייעוד');
    if (!h || total > h.available) throw err(409, `מהגבייה הזו נמצאים ${app.accName(from)} ${ils(Math.max(0, h?.available || 0))} שעוד לא יועדו. אי אפשר לייעד ${ils(total)}.`, { kind: 'over_route' });
    return app.routingCreate(c, { receiptId: t.receipt.id, src: from, lines, note: clean(b.note, 300) || `משלוח ${d.id}`, idem: c.idemKey ? `dr:${c.idemKey}` : null });
  }

  // ---------- נתיבים ----------
  r.get('/api/sales/:id/card', (c) => {
    const s = one('SELECT * FROM sales WHERE id=?', Number(c.params.id)); if (!s) throw err(404, 'המכירה לא נמצאה');
    const ds = all('SELECT * FROM shipments WHERE sale_id=? AND voided_at IS NULL ORDER BY id', s.id).map(view);
    const sum = (k) => ds.reduce((a, x) => a + x[k], 0);
    const byHolder = new Map();
    for (const x of ds) for (const h of x.holders) { const y = byHolder.get(h.acc) || { ...h, amount: 0, received: 0, repaid: 0, repaidStock: 0, reserved: 0, available: 0 }; for (const k of ['amount', 'received', 'repaid', 'repaidStock', 'reserved', 'available']) y[k] += h[k]; byHolder.set(h.acc, y); }
    return { sale: app.saleView(s), customer: custOf(s), financiers: financiers(s), deliveries: ds,
      summary: { collected: sum('collected'), fee: sum('fee'), holders: [...byHolder.values()] } };
  });
  // יתרות לפי מחזיק (שליח / שותף / קופה), וממה כל יתרה מורכבת
  r.get('/api/deliveries/balances', () => {
    const m = new Map();
    for (const d of all('SELECT * FROM shipments WHERE voided_at IS NULL ORDER BY id')) {
      const v = view(d);
      for (const h of v.holders) {
        if (!h.amount && !h.reserved) continue;
        const y = m.get(h.acc) || { acc: h.acc, name: h.name, kind: h.kind, amount: 0, reserved: 0, items: [] };
        y.amount += h.amount; y.reserved += h.reserved;
        y.items.push({ deliveryId: d.id, saleId: d.sale_id, customer: v.customer, date: v.date, courier: v.courier, amount: h.amount, reserved: h.reserved });
        m.set(h.acc, y);
      }
    }
    const order = { courier: 0, partner: 1, business: 2 };
    return [...m.values()].sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
  });
  r.get('/api/deliveries/:id', (c) => view(delivery(c.params.id)));
  r.post('/api/sales/:id/delivery', act({ direct }, (c) => create(c, c.params.id, c.body)));
  r.post('/api/deliveries/:id/collect', act({ direct }, (c) => {
    const d = delivery(c.params.id), x = collect(c, d, c.body);
    feeExpense(c, one('SELECT * FROM shipments WHERE id=?', d.id), app.holder(d.courier_id));
    const v = view(one('SELECT * FROM shipments WHERE id=?', d.id));
    const txt = `${v.customer} מסר ל${v.courier} ${ils(v.collected)} · קבלה ${x.docNo}. נשאר אצל ${v.courier} למסירה ${ils(v.toHandOver)}. נשאר ללקוח לשלם ${ils(v.customerOpen)}.`;
    c.audit({ action: 'גבייה במשלוח', entity: 'delivery', id: d.id, customerId: v.customerId, link: `#/sale/${v.saleId}`, after: { amount: v.collected, receipt: x.docNo } });
    c.event({ short: `${c.user.name} רשם גבייה במשלוח`, detail: txt, link: `#/sale/${v.saleId}` });
    if (!c.approval && c.user.role !== 'owner') later(c, () => app.notifyOwner?.({ short: `${c.user.name} רשם גבייה במשלוח`, detail: txt, kind: 'request', link: `#/sale/${v.saleId}` }));
    return { id: d.id, receiptId: x.id, receiptNo: x.docNo, delivery: v };
  }));
  r.post('/api/deliveries/:id/transfer', act({ direct }, (c) => transfer(c, delivery(c.params.id), c.body)));
  r.post('/api/deliveries/:id/route', act({ direct: true }, (c) => route(c, delivery(c.params.id), c.body)));

}

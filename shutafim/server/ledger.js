// יומן התנועות: רישום כפול מאוזן. כל סכום באגורות; חיובי = חובה, שלילי = זכות.
// חשבונות:
//   cash          קופת העסק
//   held:<pid>    כספי העסק שמוחזקים אצל שותף
//   inv:<prod>    מלאי לפי עלות
//   ar            חובות לקוחות
//   cap:<pid>     הון שהשקיע שותף (זכות)
//   pay:<pid>     הוצאות ששותף שילם מכיסו וטרם הוחזרו לו (התחייבות)
//   dist:<pid>    רווח שהוקצה לשותף וטרם הועבר אליו (התחייבות)
//   rev           הכנסות ממכירות (לאחר הנחות והחזרות)
//   cogs          עלות היחידות שנמכרו
//   exp:<קטגוריה> הוצאות
//   alloc         רווח שהוקצה לחלוקה (מקטין את הרווח שטרם הוקצה)
//   ap:<ספק>      יתרה לתשלום לספק (התחייבות). יתרת חובה = זיכוי שהספק חייב לנו
//   bank          חשבון הבנק של העסק
//   hold:<id>     כספי העסק שנמצאים אצל עובד / גורם אחר
import { err } from './util.js';

export const KIND_LABEL = {
  invest: 'השקעה', purchase: 'רכישת מלאי', sale: 'מכירה', receipt: 'תקבול מלקוח', transfer: 'העברה פנימית לקופה',
  expense: 'הוצאה', reimburse: 'החזר הוצאה לשותף', capital_return: 'החזר השקעה', allocation: 'הקצאת רווח לחלוקה',
  withdrawal: 'משיכת רווח', sale_return: 'החזרת סחורה', gap: 'התאמת קופה',
  supplier_payment: 'תשלום לספק', supplier_return: 'החזרה לספק', stock_loss: 'פחת / חוסר במלאי', stock_count: 'תיקון ספירת מלאי', charge: 'חיוב לקוח בהוצאה', move: 'העברת כסף פנימית',
};

export function makeLedger(db) {
  const insTxn = db.prepare('INSERT INTO txns(kind,date,memo,ref_type,ref_id,reverses,reason,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const insEnt = db.prepare('INSERT INTO entries(txn_id,account,amount) VALUES(?,?,?)');
  const insInv = db.prepare('INSERT INTO inv_moves(txn_id,product_id,qty,value) VALUES(?,?,?,?)');

  // האם התאריך שייך לתקופה שנסגרה (ולא נפתחה לתיקון)
  function closedFor(date) {
    return db.prepare("SELECT * FROM closings WHERE status='closed' AND ? BETWEEN start AND end").get(date);
  }
  function assertOpen(date) {
    const c = closedFor(date);
    if (c) throw err(409, `התאריך ${date.split('-').reverse().join('.')} שייך לחשבון סגור (${c.start.split('-').reverse().join('.')}–${c.end.split('-').reverse().join('.')}). לתיקון יש לפתוח את החשבון עם סיבה.`, { closed: c.id });
  }

  function post({ kind, date, memo = '', refType = null, refId = null, lines = [], inv = [], by = null, reverses = null, reason = null, allowClosed = false }) {
    if (!allowClosed) assertOpen(date);
    const L = lines.filter(([, a]) => a !== 0);
    const sum = L.reduce((s, [, a]) => s + a, 0);
    if (sum !== 0) throw new Error(`תנועה לא מאוזנת (${kind}): ${sum}`);
    const r = insTxn.run(kind, date, memo, refType, refId, reverses, reason, by, Date.now());
    const id = Number(r.lastInsertRowid);
    for (const [acc, a] of L) insEnt.run(id, acc, a);
    for (const [pid, qty, value] of inv) if (qty || value) insInv.run(id, pid, qty, value);
    return id;
  }

  // ביטול מתועד: תנועה נגדית מלאה באותו תאריך, עם סיבה. המקור נשמר.
  function reverse(txnId, { by, reason }) {
    const t = db.prepare('SELECT * FROM txns WHERE id=?').get(txnId);
    if (!t) throw err(404, 'התנועה לא נמצאה');
    if (t.reverses) throw err(409, 'אי אפשר לבטל תנועת ביטול');
    if (db.prepare('SELECT 1 FROM txns WHERE reverses=?').get(txnId)) throw err(409, 'התנועה כבר בוטלה');
    const lines = db.prepare('SELECT account, amount FROM entries WHERE txn_id=?').all(txnId).map(e => [e.account, -e.amount]);
    const inv = db.prepare('SELECT product_id, qty, value FROM inv_moves WHERE txn_id=?').all(txnId).map(m => [m.product_id, -m.qty, -m.value]);
    return post({ kind: t.kind, date: t.date, memo: 'ביטול: ' + (t.memo || ''), refType: t.ref_type, refId: t.ref_id, lines, inv, by, reverses: txnId, reason });
  }

  function stock(productId, upTo = null) {
    const r = db.prepare(`SELECT COALESCE(SUM(m.qty),0) qty, COALESCE(SUM(m.value),0) value FROM inv_moves m JOIN txns t ON t.id=m.txn_id
      WHERE m.product_id=? ${upTo ? 'AND t.date<=?' : ''}`).get(...(upTo ? [productId, upTo] : [productId]));
    return { qty: r.qty, value: r.value, avg: r.qty > 0 ? r.value / r.qty : 0 };
  }

  // עלות היחידות שיוצאות מהמלאי לפי העלות הממוצעת המשוקללת ברגע זה
  function costOut(productId, qty) {
    const s = stock(productId);
    if (qty > s.qty) throw err(409, `אין מספיק מלאי: נשארו ${s.qty} יחידות`);
    const cost = qty === s.qty ? s.value : Math.round(s.avg * qty);
    return { cost, avg: s.avg };
  }

  // יתרות לפי חשבון (עד תאריך / בטווח תאריכים)
  function balances({ from = null, to = null } = {}) {
    const cond = [], args = [];
    if (from) { cond.push('t.date>=?'); args.push(from); }
    if (to) { cond.push('t.date<=?'); args.push(to); }
    const rows = db.prepare(`SELECT e.account, t.kind, SUM(e.amount) s FROM entries e JOIN txns t ON t.id=e.txn_id ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''} GROUP BY e.account, t.kind`).all(...args);
    const acc = {}, byKind = {};
    for (const r of rows) {
      acc[r.account] = (acc[r.account] || 0) + r.s;
      (byKind[r.account] ||= {})[r.kind] = r.s;
    }
    const get = (a) => acc[a] || 0;
    const k = (a, kind) => (byKind[a] && byKind[a][kind]) || 0;
    const sumPrefix = (p) => Object.keys(acc).filter(a => a.startsWith(p)).reduce((s, a) => s + acc[a], 0);
    const sumPrefixKind = (p, kinds) => Object.keys(byKind).filter(a => a.startsWith(p)).reduce((s, a) => s + kinds.reduce((x, kd) => x + k(a, kd), 0), 0);
    return { acc, byKind, get, k, sumPrefix, sumPrefixKind };
  }

  const isReversed = (txnId) => !!db.prepare('SELECT 1 FROM txns WHERE reverses=?').get(txnId);
  return { post, reverse, stock, costOut, balances, assertOpen, closedFor, isReversed };
}

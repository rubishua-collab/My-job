// התראות יזומות: מלאי נמוך אצל שותף או במחסן, ותשלום לספק שמועדו מתקרב או עבר.
// כל התראה נשלחת פעם אחת כשהמצב נוצר; כשהמצב נפתר היא "מתאפסת" ויכולה להישלח שוב בעתיד.
import { todayIL, addDays, daysBetween, dmy, ils } from './util.js';

const SOON_DAYS = 3;

export function registerAlerts(app) {
  const { db, r, kvGet, kvSet } = app;

  function lowStock() {
    const out = [];
    for (const p of db.prepare('SELECT id, name, low_stock FROM products WHERE low_stock > 0').all()) {
      // רק מיקומים שהמוצר היה בהם אי פעם (כדי לא להתריע על שותף שלא מחזיק את המוצר בכלל)
      const locs = db.prepare(`SELECT DISTINCT loc FROM (SELECT to_loc loc FROM stock_moves WHERE product_id=? AND to_loc IS NOT NULL) JOIN locations l ON l.id=loc WHERE l.active=1`).all(p.id);
      for (const { loc } of locs) {
        const qty = app.stock.qtyAt(p.id, loc);
        if (qty < p.low_stock) out.push({ key: `low:${p.id}:${loc}`, productId: p.id, product: p.name, locId: loc, loc: app.stock.locName(loc), qty, min: p.low_stock });
      }
    }
    return out;
  }

  function supplierDue(today = todayIL()) {
    const out = [];
    const rows = db.prepare(`SELECT p.id, p.supplier_id, p.supplier_due_date, s.name supplier FROM purchases p JOIN suppliers s ON s.id=p.supplier_id
      WHERE p.voided_at IS NULL AND p.supplier_due > 0 AND p.supplier_due_date IS NOT NULL AND p.supplier_due_date <= ? ORDER BY p.supplier_due_date`).all(addDays(today, 7));
    for (const x of rows) {
      const d = app.purchaseDue(x.id);
      if (d.open <= 0) continue;
      const days = daysBetween(today, x.supplier_due_date);
      const stage = days < 0 ? 'over' : days <= SOON_DAYS ? 'soon' : 'week';
      out.push({ key: `due:${x.id}:${stage}`, purchaseId: x.id, supplierId: x.supplier_id, supplier: x.supplier, open: d.open, dueDate: x.supplier_due_date, days, stage });
    }
    return out;
  }

  function all() { return { lowStock: lowStock(), supplierDue: supplierDue() }; }

  // שליחת התראות למה שהשתנה מאז הבדיקה הקודמת
  function check() {
    const { lowStock: low, supplierDue: due } = all();
    const prev = new Set(kvGet('alerts_sent') || []);
    const nowKeys = [];
    for (const x of low) {
      nowKeys.push(x.key);
      if (!prev.has(x.key)) app.notifyOwner({ kind: 'alert', short: `מלאי נמוך: ${x.product} אצל ${x.loc}`,
        detail: `נשארו ${x.qty} יחידות ${x.product} אצל ${x.loc} — מתחת לסף שהוגדר (${x.min}).`, link: '#/stock' });
    }
    for (const x of due) {
      if (x.stage === 'week') continue; // מוצג במסך הבית בלבד
      nowKeys.push(x.key);
      if (!prev.has(x.key)) app.notifyOwner({ kind: 'alert', short: x.stage === 'over' ? `תשלום לספק באיחור: ${x.supplier}` : `תשלום לספק בקרוב: ${x.supplier}`,
        detail: x.stage === 'over' ? `רכישה ${x.purchaseId}: נשארו ${ils(x.open)} לתשלום ל${x.supplier}. המועד היה ${dmy(x.dueDate)} (לפני ${-x.days} ימים).`
          : `רכישה ${x.purchaseId}: נשארו ${ils(x.open)} לתשלום ל${x.supplier} עד ${dmy(x.dueDate)}${x.days ? ` (בעוד ${x.days} ימים)` : ' (היום)'}.`, link: `#/supplier/${x.supplierId}` });
    }
    kvSet('alerts_sent', nowKeys);
  }
  app.checkAlerts = () => { try { check(); } catch (e) { console.error('alerts', e); } };
  app.onAfterAct(app.checkAlerts);
  setInterval(app.checkAlerts, Number(process.env.ALERTS_MS || 3600e3)).unref();

  r.get('/api/alerts', () => all());
}

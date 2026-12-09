// סגירת חשבון שבועי/חודשי, התאמת קופה, חלוקה בין השותפים, תשלום לכל שותף, פתיחה לתיקון וגרסאות מתועדות.
import { err, toAg, ils, todayIL, needDate, dmy, clean, periodOf, isDate, addDays } from './util.js';

export function registerClosings(app) {
  const { db, r, act, ledger, kvGet, kvSet, need, canWrite, needReauth } = app;
  const partners = () => db.prepare('SELECT * FROM partners ORDER BY sort').all();
  const settings = () => kvGet('settings') || { periodType: 'week', weekStart: 0, reserve: 0, categories: [] };
  const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

  // ---------- הגדרות חשבון ----------
  r.get('/api/settings', () => settings());
  r.post('/api/settings', act({ kind: 'settings' }, (c) => {
    const old = settings(), b = c.body;
    const s = {
      periodType: b.periodType === 'month' ? 'month' : b.periodType === 'week' ? 'week' : old.periodType,
      weekStart: b.weekStart !== undefined ? Math.min(6, Math.max(0, Number(b.weekStart) | 0)) : old.weekStart,
      reserve: b.reserve !== undefined ? Math.max(0, toAg(b.reserve)) : old.reserve,
      categories: Array.isArray(b.categories) ? b.categories.map(x => clean(x, 40)).filter(Boolean).slice(0, 100) : old.categories,
      // פרטי העסק שמופיעים על הקבלה
      businessName: b.businessName !== undefined ? clean(b.businessName, 80) : (old.businessName || ''),
      businessId: b.businessId !== undefined ? clean(b.businessId, 20) : (old.businessId || ''),
      businessPhone: b.businessPhone !== undefined ? clean(b.businessPhone, 20) : (old.businessPhone || ''),
      officialReceipts: b.officialReceipts !== undefined ? !!b.officialReceipts : !!old.officialReceipts,
      // סדר החזר ההשקעה: יחסי לסכום שכל שותף השקיע (ברירת מחדל) או לפי סדר שהמנהל קבע
      capitalOrder: b.capitalOrder !== undefined ? (b.capitalOrder === 'seq' ? 'seq' : 'pro') : (old.capitalOrder || 'pro'),
      capitalSeq: Array.isArray(b.capitalSeq) ? b.capitalSeq.map(Number).filter(Boolean).slice(0, 20) : (old.capitalSeq || []),
    };
    kvSet('settings', s);
    const changes = [];
    if (s.periodType !== old.periodType) changes.push({ label: 'סוג החשבון', from: old.periodType === 'month' ? 'חודשי' : 'שבועי', to: s.periodType === 'month' ? 'חודשי' : 'שבועי' });
    if (s.weekStart !== old.weekStart) changes.push({ label: 'יום תחילת השבוע', from: DAYS[old.weekStart], to: DAYS[s.weekStart] });
    if (s.businessName !== (old.businessName || '')) changes.push({ label: 'שם העסק בקבלות', from: old.businessName || '—', to: s.businessName || '—' });
    if (s.reserve !== old.reserve) changes.push({ label: 'רזרבה בעסק', from: ils(old.reserve), to: ils(s.reserve) });
    if (s.capitalOrder !== (old.capitalOrder || 'pro') || JSON.stringify(s.capitalSeq) !== JSON.stringify(old.capitalSeq || [])) changes.push({ label: 'סדר החזר ההשקעה', from: (old.capitalOrder || 'pro') === 'seq' ? 'לפי סדר' : 'יחסי להשקעה', to: s.capitalOrder === 'seq' ? `לפי סדר: ${s.capitalSeq.map(id => app.pname(id)).join(' ← ')}` : 'יחסי להשקעה' });
    c.audit({ action: 'עדכון הגדרות חשבון', entity: 'settings', before: old, after: s });
    if (changes.length) c.event({ short: `${c.user.name} שינה הגדרות חשבון`, detail: changes.map(z => `${z.label} עודכן מ־${z.from} ל־${z.to}`).join('\n'), changes, link: '#/settings' });
    return s;
  }));

  // ---------- עזרי חלוקה ----------
  function splitLines(amount, pcts) {
    const P = partners();
    const bp = P.map(p => Math.round(Number(pcts?.[p.id] ?? p.profit_bp / 100) * 100));
    if (bp.some(x => !Number.isFinite(x) || x < 0)) throw err(400, 'אחוז לא תקין');
    if (bp.reduce((a, x) => a + x, 0) !== 10000) throw err(400, 'סכום האחוזים חייב להיות בדיוק 100%');
    let left = amount;
    const lines = P.map((p, i) => { const a = i === P.length - 1 ? left : Math.round(amount * bp[i] / 10000); left -= a; return { partnerId: p.id, name: p.name, pct: bp[i] / 100, amount: a }; });
    return lines;
  }
  const lastDist = (closingId) => db.prepare('SELECT * FROM distributions WHERE closing_id=? ORDER BY version DESC LIMIT 1').get(closingId);
  function payState(closingId) {
    const d = lastDist(closingId);
    const lines = d ? JSON.parse(d.lines) : [];
    const ids = db.prepare('SELECT id FROM distributions WHERE closing_id=?').all(closingId).map(x => x.id);
    return lines.map(l => {
      const pays = ids.length ? db.prepare(`SELECT * FROM payouts WHERE kind='withdrawal' AND partner_id=? AND voided_at IS NULL AND distribution_id IN (${ids.map(() => '?').join(',')}) ORDER BY date`).all(l.partnerId, ...ids) : [];
      const paid = pays.reduce((a, p) => a + p.amount, 0);
      return { ...l, paid, remaining: l.amount - paid, status: l.amount === 0 ? 'אין סכום' : paid >= l.amount ? (paid > l.amount ? 'שולם ביתר — לקיזוז' : 'הכסף הועבר') : paid > 0 ? 'הועבר חלקית' : 'אושרה חלוקה', payouts: pays.map(p => ({ id: p.id, date: p.date, amount: p.amount, source: app.srcName(p.source), attachment: p.attachment, note: p.note })) };
    });
  }

  // התאמת קופה: מה צפוי בכל מקום מול מה שנספר בפועל
  function reconOf(input) {
    const P = partners();
    const extra = [{ key: 'bank', name: 'חשבון הבנק', acc: 'bank' }, ...db.prepare('SELECT id, name FROM holders ORDER BY id').all().map(x => ({ key: 'h' + x.id, name: `אצל ${x.name}`, acc: `hold:${x.id}` }))]
      .filter(pl => app.bal(pl.acc) !== 0 || (pl.key === 'bank' ? input?.bank !== undefined : input?.hold?.[pl.key.slice(1)] !== undefined));
    const places = [{ key: 'cash', name: 'קופת העסק', acc: 'cash' }, ...P.map(p => ({ key: String(p.id), name: `אצל ${p.name}`, acc: `held:${p.id}` })), ...extra];
    return places.map(pl => {
      const expected = app.bal(pl.acc);
      const raw = pl.key === 'cash' ? input?.cash : pl.key === 'bank' ? input?.bank : pl.key.startsWith('h') ? input?.hold?.[pl.key.slice(1)] : input?.held?.[pl.key];
      const counted = raw === undefined || raw === null || raw === '' ? null : toAg(raw);
      return { ...pl, expected, counted, gap: counted === null ? null : counted - expected };
    });
  }

  // תקופת הסגירה. אם חלק מהתקופה כבר נסגר (למשל מעבר מחשבון שבועי לחודשי), הסגירה מתחילה למחרת הסגירה הקודמת.
  function rangeFrom(b) {
    const s = settings();
    let from, to, type;
    if (isDate(b.from) && isDate(b.to)) { from = b.from; to = b.to; type = b.type || s.periodType; }
    else { const p = periodOf(isDate(b.date) ? b.date : todayIL(), b.type || s.periodType, s.weekStart); from = p.start; to = p.end; type = p.type; }
    const last = db.prepare('SELECT MAX(end) e FROM closings WHERE end>=? AND end<?').get(from, to).e;
    if (last) from = addDays(last, 1);
    return { from, to, type, shifted: !!last };
  }
  const overlap = (from, to, exceptId = 0) => db.prepare('SELECT * FROM closings WHERE start<=? AND end>=? AND id<>?').get(to, from, exceptId);

  r.get('/api/closings/preview', (c) => {
    const { from, to, type, shifted } = rangeFrom(Object.fromEntries(c.q));
    const rep = app.periodReport(from, to);
    const prevEnd = db.prepare('SELECT MAX(end) e FROM closings WHERE end<?').get(from).e;
    return { from, to, type, report: rep, distributable: app.distributable(), recon: reconOf({}), partners: (() => { const at = app.pctsAt ? app.pctsAt(from) : {}; return partners().map(p => ({ id: p.id, name: p.name, pct: at[p.id] ?? p.profit_bp / 100 })); })(),
      existing: overlap(from, to) || null, previousEnd: prevEnd, shifted };
  });

  r.get('/api/closings', () => db.prepare('SELECT * FROM closings ORDER BY start DESC').all().map(cl => ({
    id: cl.id, type: cl.type, start: cl.start, end: cl.end, status: cl.status, version: cl.version, closedAt: cl.closed_at, closedBy: db.prepare('SELECT name FROM users WHERE id=?').get(cl.closed_by)?.name,
    distribution: payState(cl.id), profit: JSON.parse(cl.snapshot || '{}').report?.profit ?? 0 })));

  function closingView(cl) {
    const versions = db.prepare('SELECT * FROM closing_versions WHERE closing_id=? ORDER BY version').all(cl.id).map(v => ({ ...v, snapshot: JSON.parse(v.snapshot), recon: JSON.parse(v.recon || '[]'), distribution: JSON.parse(v.distribution || 'null') }));
    return { id: cl.id, type: cl.type, start: cl.start, end: cl.end, status: cl.status, version: cl.version, reopenReason: cl.reopen_reason, versions, pay: payState(cl.id),
      distributions: db.prepare('SELECT * FROM distributions WHERE closing_id=? ORDER BY version').all(cl.id).map(d => ({ ...d, lines: JSON.parse(d.lines) })) };
  }
  r.get('/api/closings/:id', (c) => {
    const cl = db.prepare('SELECT * FROM closings WHERE id=?').get(Number(c.params.id)); if (!cl) throw err(404, 'החשבון לא נמצא');
    // חשבון היסטורי סגור: השותף צריך אישור גישה מהמנהל הראשי (לזמן מוגבל)
    if (cl.status === 'closed' && !app.hasAccess(c.user, `closing:${cl.id}`)) throw err(403, 'הצפייה בחשבון סגור דורשת אישור של המנהל הראשי. אפשר לשלוח בקשת גישה.', { needAccess: true, resource: `closing:${cl.id}` });
    app.auditView(c, 'צפייה בחשבון היסטורי', { entity: 'closing', id: cl.id, link: `#/closing/${cl.id}` });
    return closingView(cl);
  });

  // סגירה (או סגירה מחדש אחרי תיקון) — כולל התאמת קופה וחלוקה
  function doClose(c, cl) {
    const b = c.body;
    const { from, to, type } = cl ? { from: cl.start, to: cl.end, type: cl.type } : rangeFrom(b);
    if (!cl) { const o = overlap(from, to); if (o) throw err(409, `החשבון לתקופה ${dmy(o.start)}–${dmy(o.end)} כבר נסגר. אי אפשר לסגור או לחלק פעמיים את אותה תקופה.`, { existing: o.id }); }
    const recon = reconOf(b.recon || {});
    if (recon.some(x => x.counted === null)) throw err(400, 'יש להזין כמה כסף נמצא בפועל בקופה ואצל כל שותף (אפשר 0)');
    const gaps = recon.filter(x => x.gap !== 0);
    const gapNote = clean(b.gapNote, 500);
    if (gaps.length && !gapNote) throw err(400, `יש פער בהתאמת הקופה (${gaps.map(g => `${g.name}: ${ils(g.gap)}`).join(', ')}). נדרש הסבר מתועד לפני הסגירה.`, { gaps });
    const today = todayIL(), postDate = to < today ? to : (from > today ? from : today);
    if (gaps.length && b.postGap) {
      // רישום הפער בפועל כתנועת התאמה (מחסור = הוצאה, עודף = הקטנת הוצאות)
      const lines = []; let sum = 0;
      for (const g of gaps) { lines.push([g.acc, g.gap]); sum += g.gap; }
      lines.push(['exp:פער קופה', -sum]);
      ledger.post({ kind: 'gap', date: postDate, memo: 'התאמת קופה בסגירת חשבון', refType: 'closing', refId: cl?.id ?? null, lines, by: c.user.id, reason: gapNote });
    }
    // חלוקה
    const prev = cl ? lastDist(cl.id) : null;
    const prevLines = prev ? JSON.parse(prev.lines) : [];
    const prevTotal = prev ? prev.total : 0;
    const D = app.distributable();
    const amount = b.distribution ? toAg(b.distribution.amount) : prevTotal;
    if (amount < 0) throw err(400, 'סכום חלוקה לא תקין');
    const maxAllowed = D.amount + prevTotal;
    if (amount > maxAllowed) throw err(409, `אפשר לחלק עד ${ils(maxAllowed)}. ${D.why}`);
    const lines = amount || prevLines.length ? splitLines(amount, b.distribution?.pcts || (prevLines.length ? Object.fromEntries(prevLines.map(l => [l.partnerId, l.pct])) : app.pctsAt?.(from))) : [];
    if (amount > 0 || prevTotal > 0) needReauth(c);
    return { from, to, type, recon, gapNote, amount, lines, prevLines, prevTotal, postDate };
  }

  function writeVersion(c, closingId, version, x, reason) {
    const snap = { report: app.periodReport(x.from, x.to), distributableAfter: app.distributable(), closedBy: c.user.name, at: Date.now() };
    let distRow = null;
    if (x.lines.length) {
      // הקצאת הרווח (או הפרש ההקצאה בתיקון) — מקטינה את הרווח שטרם הוקצה ומגדילה את מה שמגיע לכל שותף
      const deltas = x.lines.map(l => ({ ...l, delta: l.amount - (x.prevLines.find(p => p.partnerId === l.partnerId)?.amount || 0) }));
      const tot = deltas.reduce((a, d) => a + d.delta, 0);
      let txn = null;
      if (deltas.some(d => d.delta !== 0)) txn = ledger.post({ kind: 'allocation', date: x.postDate, memo: `חלוקת רווח ${dmy(x.from)}–${dmy(x.to)}${version > 1 ? ` (תיקון גרסה ${version})` : ''}`, refType: 'closing', refId: closingId, by: c.user.id, reason: reason || null, allowClosed: true,
        lines: [['alloc', tot], ...deltas.map(d => [`dist:${d.partnerId}`, -d.delta])] });
      db.prepare('INSERT INTO distributions(closing_id,version,total,lines,approved_by,approved_name,approved_at,txn_id) VALUES(?,?,?,?,?,?,?,?)').run(closingId, version, x.amount, JSON.stringify(x.lines), c.user.id, c.user.name, Date.now(), txn);
      distRow = { total: x.amount, lines: x.lines, approvedBy: c.user.name, approvedAt: Date.now() };
    }
    db.prepare('INSERT INTO closing_versions(closing_id,version,snapshot,recon,distribution,reason,by_id,by_name,at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(closingId, version, JSON.stringify(snap), JSON.stringify({ places: x.recon, note: x.gapNote }), JSON.stringify(distRow), reason || null, c.user.id, c.user.name, Date.now());
    db.prepare("UPDATE closings SET status='closed', version=?, closed_by=?, closed_at=?, snapshot=?, recon=? WHERE id=?").run(version, c.user.id, Date.now(), JSON.stringify(snap), JSON.stringify({ places: x.recon, note: x.gapNote }), closingId);
    return snap;
  }

  r.post('/api/closings', act({ kind: 'closing' }, (c) => {
    const x = doClose(c, null);
    const id = Number(db.prepare("INSERT INTO closings(type,start,end,status,version) VALUES(?,?,?,'closed',1)").run(x.type, x.from, x.to).lastInsertRowid);
    const snap = writeVersion(c, id, 1, x, null);
    c.audit({ action: 'סגירת חשבון' + (x.amount ? ' ואישור חלוקה' : ''), entity: 'closing', id, after: { from: x.from, to: x.to, profit: snap.report.profit, distribution: x.lines, recon: x.recon, gapNote: x.gapNote } });
    c.event({ short: `${c.user.name} סגר חשבון${x.amount ? ' ואישר חלוקה' : ''}`, kind: 'closing',
      detail: `נסגר חשבון ${dmy(x.from)}–${dmy(x.to)}. רווח התקופה ${ils(snap.report.profit)}.${x.amount ? ` אושרה חלוקה של ${ils(x.amount)}: ${x.lines.map(l => `${l.name} ${l.pct}% = ${ils(l.amount)}`).join(', ')}.` : ' ללא חלוקה.'}${x.gapNote ? ` פער בקופה: ${x.gapNote}` : ''}`,
      changes: x.lines.map(l => ({ label: `אחוז חלוקה ל${l.name}`, from: '', to: l.pct + '%' })), link: `#/closing/${id}` });
    return closingView(db.prepare('SELECT * FROM closings WHERE id=?').get(id));
  }));

  r.post('/api/closings/:id/reopen', act({ kind: 'closing', reauth: true }, (c) => {
    const cl = db.prepare('SELECT * FROM closings WHERE id=?').get(Number(c.params.id)); if (!cl) throw err(404, 'החשבון לא נמצא');
    if (cl.status !== 'closed') throw err(409, 'החשבון כבר פתוח לתיקון');
    const why = clean(c.body.reason, 500); if (!why) throw err(400, 'פתיחת חשבון סגור מחייבת סיבה');
    db.prepare("UPDATE closings SET status='reopened', reopen_reason=?, reopened_by=?, reopened_at=? WHERE id=?").run(why, c.user.id, Date.now(), cl.id);
    c.audit({ action: 'פתיחת חשבון סגור לתיקון', entity: 'closing', id: cl.id, before: { status: cl.status }, after: { status: 'reopened', reason: why } });
    c.event({ short: `${c.user.name} פתח חשבון סגור לתיקון`, kind: 'closing', detail: `החשבון ${dmy(cl.start)}–${dmy(cl.end)} נפתח לתיקון. סיבה: ${why}`, link: `#/closing/${cl.id}` });
    return { ok: true };
  }));

  r.post('/api/closings/:id/reclose', act({ kind: 'closing' }, (c) => {
    const cl = db.prepare('SELECT * FROM closings WHERE id=?').get(Number(c.params.id)); if (!cl) throw err(404, 'החשבון לא נמצא');
    if (cl.status !== 'reopened') throw err(409, 'החשבון כבר סגור. כדי לתקן — פתח אותו קודם עם סיבה.');
    if (c.body.version && Number(c.body.version) !== cl.version) throw err(409, 'החשבון עודכן בינתיים. רענן ונסה שוב.');
    const why = clean(c.body.reason, 500) || cl.reopen_reason;
    const x = doClose(c, cl);
    const v = cl.version + 1;
    const before = JSON.parse(cl.snapshot);
    const snap = writeVersion(c, cl.id, v, x, why);
    const pay = payState(cl.id);
    c.audit({ action: `תיקון חשבון סגור (גרסה ${v})`, entity: 'closing', id: cl.id, before: { profit: before.report.profit, distribution: x.prevLines }, after: { profit: snap.report.profit, distribution: x.lines, reason: why } });
    const changes = [{ label: 'רווח התקופה', from: ils(before.report.profit), to: ils(snap.report.profit) },
      ...x.lines.map(l => ({ label: `חלוקה ל${l.name}`, from: ils(x.prevLines.find(p => p.partnerId === l.partnerId)?.amount || 0) + ` (${x.prevLines.find(p => p.partnerId === l.partnerId)?.pct ?? '—'}%)`, to: ils(l.amount) + ` (${l.pct}%)` }))];
    c.event({ short: `${c.user.name} תיקן חשבון סגור`, kind: 'closing', detail: `החשבון ${dmy(cl.start)}–${dmy(cl.end)} נסגר מחדש כגרסה ${v}. סיבה: ${why}\n` + changes.map(z => `${z.label}: ${z.from} ← ${z.to}`).join('\n') + '\n' + pay.map(p => `${p.name}: ${p.remaining >= 0 ? 'להשלים ' + ils(p.remaining) : 'לקזז ' + ils(-p.remaining)}`).join(', '), changes, link: `#/closing/${cl.id}` });
    return closingView(db.prepare('SELECT * FROM closings WHERE id=?').get(cl.id));
  }));

  // סימון "הכסף הועבר" לשותף — בנפרד לכל שותף, עם אסמכתה
  r.post('/api/closings/:id/pay', act({ kind: 'closing' }, (c) => {
    const cl = db.prepare('SELECT * FROM closings WHERE id=?').get(Number(c.params.id)); if (!cl) throw err(404, 'החשבון לא נמצא');
    const d = lastDist(cl.id); if (!d) throw err(400, 'לא אושרה חלוקה בחשבון הזה');
    const st = payState(cl.id).find(l => l.partnerId === Number(c.body.partnerId)); if (!st) throw err(400, 'השותף לא בחלוקה');
    const amount = toAg(c.body.amount ?? st.remaining / 100);
    if (amount <= 0) throw err(400, 'אין יתרה להעברה');
    if (amount > st.remaining) throw err(409, `נשאר להעביר ל${st.name} רק ${ils(Math.max(st.remaining, 0))}`);
    const x = app.recordPayout(c, { kind: 'withdrawal', partnerId: st.partnerId, amount: amount / 100, date: c.body.date || todayIL(), source: c.body.source, distributionId: d.id, note: c.body.note, attachment: c.body.attachment });
    c.event({ short: `${c.user.name} סימן העברת כסף לשותף`, kind: 'closing', detail: `הועברו ${ils(amount)} ל${st.name} על חשבון החלוקה של ${dmy(cl.start)}–${dmy(cl.end)} (מ${app.srcName(x.src)}).`, link: `#/closing/${cl.id}` });
    return { ok: true, pay: payState(cl.id) };
  }));

  void need; void canWrite; void needDate;
}

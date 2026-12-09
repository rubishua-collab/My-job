// פעולות אחידות על רשומות: ארכיון, מחיקה (לסל המחזור), תיקון תשלומים עם מסמך מתקן, שכפול והיסטוריה.
// כל פעולה עוברת בשרת (הרשאות, טרנזקציה אחת, יומן) — כאן רק החלון, האישור וההודעה.
import { api, get, h, raw, $, S, sheet, toast, ils, ilsT, dmy, todayIL, field, bindSubmit, confirmAction, historySheet, refresh, kebab, partnerOptions, esc, ApiError } from './core.js';

const O = () => S.me?.isOwner;
const W = () => S.me?.canWrite;
export { kebab };

// ---------- ארכיון ומחיקה של לקוח / מוצר / ספק ----------
const ENT = {
  customers: { one: 'לקוח', hist: 'customer', list: '#/customers' },
  products: { one: 'מוצר', hist: 'product', list: '#/stock' },
  suppliers: { one: 'ספק', hist: 'supplier', list: '#/suppliers' },
};
export async function archive(table, x, on, after = refresh) {
  const E = ENT[table];
  const reason = await confirmAction({ title: on ? `העברת ${E.one} לארכיון` : 'הוצאה מהארכיון', what: E.one, name: x.name, danger: false, needReason: on, okLabel: on ? '📦 העברה לארכיון' : '↩️ הוצאה מהארכיון',
    effects: on ? ['הנתונים, העסקאות והיתרות נשמרים בדיוק כמו שהם', `ה${E.one} לא יופיע ברשימות הבחירה (אפשר לראות אותו בסינון ״ארכיון״)`, 'אפשר להוציא מהארכיון בכל רגע'] : [`ה${E.one} יחזור לרשימות הרגילות`] });
  if (reason === null) return;
  const send = (confirmDebt) => api('POST', `/api/${table}/${x.id}/archive`, { on, reason, confirmDebt });
  try { await send(false); }
  catch (e) {
    if (!(e instanceof ApiError) || !e.data.needConfirm) throw e;
    const ok = await confirmAction({ title: 'ללקוח יש חוב פתוח', what: 'אזהרה', name: x.name, needReason: false, danger: true, okLabel: 'להעביר לארכיון בכל זאת', effects: [e.message, 'החוב לא נמחק ולא משתנה — הוא ממשיך להופיע בדוחות ובחובות', 'מומלץ לגבות או לסגור את החוב לפני הארכוב'] });
    if (ok === null) return;
    await send(true);
  }
  toast(on ? `${x.name} הועבר לארכיון` : `${x.name} הוצא מהארכיון`);
  await after();
}
export async function remove(table, x, { effects = [], after } = {}) {
  const E = ENT[table];
  const reason = await confirmAction({ what: E.one, name: x.name, restorable: true,
    effects: [...effects, `ה${E.one} יעבור לסל המחזור למשך הזמן שנקבע (ברירת מחדל 30 יום) ואפשר לשחזר אותו`, 'מחיקה אפשרית רק כשאין לו עסקאות או תנועות. אם יש — אפשר להעביר לארכיון'] });
  if (reason === null) return;
  try { await api('POST', `/api/${table}/${x.id}/delete`, { reason }); }
  catch (e) {
    if (!(e instanceof ApiError) || !e.data.archiveInstead) throw e;
    const ok = await confirmAction({ title: 'אי אפשר למחוק', what: E.one, name: x.name, needReason: false, danger: false, okLabel: '📦 העברה לארכיון', effects: [e.message] });
    if (ok !== null) await archive(table, x, true, after || refresh);
    return;
  }
  toast(`${x.name} נמחק והועבר לסל המחזור`);
  if (after) await after(); else location.hash = E.list;
}
export const histItem = (table, x) => ({ icon: '📜', label: 'היסטוריית שינויים', hide: !O(), fn: () => historySheet(ENT[table].hist, x.id, `היסטוריה · ${x.name}`) });

// ---------- לקוח: טופס עריכה מלא ----------
export function customerForm(cu, onDone) {
  const vv = (k) => esc(cu?.[k] || '');
  const s = sheet(cu ? 'עריכת לקוח' : 'לקוח חדש', h`
    ${field('שם', raw(`<input id="nm" value="${vv('name')}">`))}
    ${field('טלפון', raw(`<input id="ph" type="tel" value="${vv('phone')}">`))}
    ${field('כתובת', raw(`<input id="ad" value="${vv('address')}" autocomplete="street-address">`))}
    ${field('שותף אחראי', raw(`<select id="pa"><option value="">ללא</option>${partnerOptions(cu?.partnerId).join('')}</select>`))}
    ${field('הערה', raw(`<input id="nt" value="${vv('note')}">`))}
    <button class="btn block good" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const body = { name: $('#nm', s.el).value, phone: $('#ph', s.el).value, address: $('#ad', s.el).value, partnerId: $('#pa', s.el).value || null, note: $('#nt', s.el).value };
    if (cu) body.version = cu.version;
    const out = await api('POST', cu ? `/api/customers/${cu.id}` : '/api/customers', body, { idem: key });
    s.close(true); toast(cu ? 'פרטי הלקוח עודכנו' : 'הלקוח נוסף'); onDone(out);
  });
}
// תפריט ⋮ בכרטיס לקוח
export function customerMenu(c) {
  return kebab([
    { icon: '✏️', label: 'עריכה', hide: !W(), fn: () => customerForm(c, () => refresh()) },
    histItem('customers', c),
    { icon: '📦', label: 'העברה לארכיון', hide: !W() || c.archived, fn: () => archive('customers', c, true) },
    { icon: '↩️', label: 'הוצאה מהארכיון', hide: !W() || !c.archived, fn: () => archive('customers', c, false) },
    { icon: '🗑️', label: 'מחיקת לקוח', hide: !W(), danger: true, fn: () => remove('customers', c, { effects: c.open ? [`ללקוח חוב פתוח של ${ilsT(c.open)}`] : [] }) },
  ], { label: 'פעולות על הלקוח' });
}

// ---------- תיקון תשלום מלקוח: מבטל את המקורי ומפיק קבלה מתקנת ----------
export async function receiptCorrectForm(r, cu, onDone = refresh) {
  const custs = await get('/api/customers?archived=all').catch(() => []);
  const methods = S.meta.methods || [];
  const s = sheet('תיקון תשלום', h`
    <div class="note-box small">התשלום המקורי (${ilsT(r.amount)} מ־${dmy(r.date)}${r.docNo ? `, קבלה ${r.docNo}` : ''}) יסומן כמבוטל ויישמר בהיסטוריה, ותופק קבלה מתקנת עם הפרטים החדשים. החוב, הקופה ודוחות הרווח יתעדכנו מיד.</div>
    ${field('סכום', raw(`<input id="am" inputmode="decimal" value="${r.amount / 100}">`))}
    ${field('תאריך', raw(`<input id="dt" type="date" value="${r.date}">`))}
    ${field('אמצעי תשלום', raw(`<select id="me">${methods.map(m => `<option ${m === r.method ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>`))}
    ${field('הלקוח', raw(`<select id="cu">${custs.map(x => `<option value="${x.id}" ${x.id === (cu?.id || r.customer_id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`))}
    ${field('מי קיבל', raw(`<select id="rb">${partnerOptions(r.received_by).join('')}</select>`))}
    ${field('לאן הכסף', raw(`<select id="de"><option value="cash" ${r.dest !== 'held' ? 'selected' : ''}>הופקד בקופת העסק</option><option value="held" ${r.dest === 'held' ? 'selected' : ''}>נשאר אצל השותף שקיבל</option></select>`))}
    ${field('סיבת התיקון (חובה)', raw('<input id="rs" maxlength="300" placeholder="למשל: הוקלד 3,000 במקום 2,000">'))}
    <button class="btn block good" id="sv">שמירה והפקת קבלה מתקנת</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const o = await api('POST', `/api/receipts/${r.id}/correct`, { amount: $('#am', s.el).value, date: $('#dt', s.el).value, method: $('#me', s.el).value, customerId: Number($('#cu', s.el).value), receivedBy: Number($('#rb', s.el).value), dest: $('#de', s.el).value, reason: $('#rs', s.el).value }, { idem: key });
    s.close(true); toast(`התשלום תוקן · הופקה קבלה מתקנת מס׳ ${o.docNo}`); onDone(o);
  });
}
// תפריט ⋮ לתשלום מלקוח
export function receiptMenu(r, cu, { onVoid } = {}) {
  return kebab([
    { icon: '👁️', label: 'הצגת הקבלה', hide: !r.docNo, fn: () => { location.hash = '#/receipt/' + r.id; } },
    { icon: '✏️', label: 'תיקון (קבלה מתקנת)', hide: !W() || !!r.voided_at, fn: () => receiptCorrectForm(r, cu) },
    { icon: '🧾', label: 'הקבלה המתקנת', hide: !r.replaced_by, fn: () => { location.hash = '#/receipt/' + r.replaced_by; } },
    { icon: '📜', label: 'היסטוריית שינויים', hide: !O(), fn: () => historySheet('receipt', r.id, 'היסטוריית התשלום') },
    { icon: '⛔', label: 'ביטול תשלום שגוי / כפול', hide: !W() || !!r.voided_at, danger: true, fn: onVoid },
  ], { label: 'פעולות על התשלום' });
}

// ---------- ביטול רשומה כספית (הוצאה, השקעה, תשלום, העברה) עם חלון אישור מפורט ----------
export async function voidRecord({ table, id, what, name, amount, effects = [], onDone = refresh }) {
  const reason = await confirmAction({ title: 'ביטול רשומה', what, name, amount, restorable: false, okLabel: 'אישור ביטול',
    effects: [...effects, 'נרשמת תנועה הפוכה — היתרות, הרווח, הקופה וחשבונות השותפים מתעדכנים מיד', 'הרשומה המקורית נשמרת ומסומנת ״בוטל״ עם הסיבה'] });
  if (reason === null) return;
  await api('POST', `/api/void/${table}/${id}`, { reason });
  toast('הרשומה בוטלה והחשבון עודכן'); await onDone();
}

// ---------- תיקון תשלום לשותף / העברה בין קופות ----------
const KIND = { reimburse: 'החזר הוצאה', capital_return: 'החזר השקעה', withdrawal: 'משיכת רווח' };
const srcOpts = (sel) => [['cash', 'קופת העסק'], ...S.partners.map(p => [`held:${p.id}`, `כספי העסק אצל ${p.name}`])].map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
export function payoutCorrectForm(p, onDone = refresh) {
  const src = p.source || 'cash';
  const s = sheet(`תיקון ${KIND[p.kind] || 'תשלום לשותף'}`, h`
    <div class="note-box small">הרישום המקורי יבוטל (נשמר בהיסטוריה) ויירשם במקומו רישום מתוקן. היתרות וחשבונות השותפים מתעדכנים מיד.</div>
    ${field('שותף', raw(`<select id="pt">${partnerOptions(p.partner_id || p.partnerId).join('')}</select>`))}
    ${field('סכום', raw(`<input id="am" inputmode="decimal" value="${p.amount / 100}">`))}
    ${field('תאריך', raw(`<input id="dt" type="date" value="${p.date}">`))}
    ${field('מאיפה שולם', raw(`<select id="sr">${srcOpts(src)}</select>`))}
    ${field('הערה', raw(`<input id="nt" value="${esc(p.note || '')}">`))}
    ${field('סיבת התיקון (חובה)', raw('<input id="rs" maxlength="300">'))}
    <button class="btn block good" id="sv">שמירת התיקון</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    await api('POST', `/api/payouts/${p.id}/correct`, { partnerId: Number($('#pt', s.el).value), amount: $('#am', s.el).value, date: $('#dt', s.el).value, source: $('#sr', s.el).value, note: $('#nt', s.el).value, reason: $('#rs', s.el).value }, { idem: key });
    s.close(true); toast('התשלום לשותף תוקן'); onDone();
  });
}
export function transferCorrectForm(t, onDone = refresh) {
  const s = sheet('תיקון העברה לקופה', h`
    <div class="note-box small">ההעברה המקורית תבוטל (נשמרת בהיסטוריה) ותירשם העברה מתוקנת.</div>
    ${field('מי העביר', raw(`<select id="pt">${partnerOptions(t.partner_id).join('')}</select>`))}
    ${field('סכום', raw(`<input id="am" inputmode="decimal" value="${t.amount / 100}">`))}
    ${field('תאריך', raw(`<input id="dt" type="date" value="${t.date}">`))}
    ${field('סיבת התיקון (חובה)', raw('<input id="rs" maxlength="300">'))}
    <button class="btn block good" id="sv">שמירת התיקון</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    await api('POST', `/api/transfers/${t.id}/correct`, { partnerId: Number($('#pt', s.el).value), amount: $('#am', s.el).value, date: $('#dt', s.el).value, reason: $('#rs', s.el).value }, { idem: key });
    s.close(true); toast('ההעברה תוקנה'); onDone();
  });
}
export { ils, todayIL };

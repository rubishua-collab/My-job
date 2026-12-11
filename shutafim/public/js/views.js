// מסכים: בית, פירוט סכום, לקוחות וכרטיס לקוח, מלאי ורכישות, שותפים, הוצאות.
import { range, api, get, h, raw, $, $$, sheet, toast, S, ils, ilsT, n, dmy, dt, todayIL, addDays, addMonths, toAg, pname, STATUS, DAYS, bindSubmit, field, segs, kebab, refresh, historySheet, confirmAction } from './core.js';
import { saleForm, receiptForm, investmentForm, expenseForm, purchaseForm, transferForm, payoutForm, voidForm, saleEditForm, scheduleForm, returnForm,
  purchaseDetailsForm, stockTransferForm, lossForm, countForm, supplierReturnForm, supplierPaymentForm, supplierForm, expLine } from './forms.js';
import { homeCards } from './requests.js';
import { customerForm, customerMenu, receiptMenu, voidRecord, archive, remove, histItem, payoutCorrectForm, transferCorrectForm } from './records.js';
import { expenseRow, bindExpenseRows, profitBlock, expensesCenter } from './expenses.js';
import { financeBoard, moveForm } from './capital.js';

const W = () => S.me?.canWrite;
const wbtn = (html) => (W() ? html : '');

// ---------- תקופה נבחרת ----------
export const P = {
  get() { const x = JSON.parse(sessionStorage.getItem('period') || 'null'); return x && x.from ? x : null; },
  set(x) { sessionStorage.setItem('period', JSON.stringify(x)); },
};
function periodOf(date, type, ws) {
  if (type === 'month') { const s = date.slice(0, 8) + '01'; return { from: s, to: addDays(addMonths(s, 1), -1), type }; }
  const d = new Date(date + 'T12:00:00Z').getUTCDay(); const s = addDays(date, -((d - ws + 7) % 7)); return { from: s, to: addDays(s, 6), type: 'week' };
}
export function currentPeriod() {
  const st = S.settings || {};
  return P.get() || periodOf(todayIL(), st.periodType || 'week', st.weekStart || 0);
}
const qs = (p) => `from=${p.from}&to=${p.to}`;
const periodLabel = (p) => p.type === 'custom' ? 'טווח מותאם' : p.type === 'month' ? new Date(p.from + 'T12:00:00Z').toLocaleDateString('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'שבוע';

function periodBar(el, onChange) {
  const p = currentPeriod();
  el.innerHTML = h`<div class="period">
    <button class="btn sec sm" id="pn" aria-label="התקופה הבאה">→</button>
    <div class="lbl" id="pl">${periodLabel(p)}<small>${range(p.from, p.to)}</small></div>
    <button class="btn sec sm" id="pp" aria-label="התקופה הקודמת">←</button>
    <div class="seg"><button data-t="week" class="${p.type === 'week' ? 'on' : ''}">שבוע</button><button data-t="month" class="${p.type === 'month' ? 'on' : ''}">חודש</button><button data-t="custom" class="${p.type === 'custom' ? 'on' : ''}">טווח</button></div>
  </div>`;
  const ws = S.settings?.weekStart || 0;
  const shift = (k) => { const c = currentPeriod(); if (c.type === 'custom') return; const d = c.type === 'month' ? addMonths(c.from, k) : addDays(c.from, 7 * k); P.set(periodOf(d, c.type, ws)); onChange(); };
  $('#pp', el).onclick = () => shift(-1); $('#pn', el).onclick = () => shift(1);
  $$('.seg button', el).forEach(b => b.onclick = () => {
    if (b.dataset.t === 'custom') {
      const c = currentPeriod();
      const s = sheet('טווח תאריכים', h`<div class="grid2">${field('מתאריך', raw(`<input type="date" id="f" value="${c.from}">`))}${field('עד תאריך', raw(`<input type="date" id="t" value="${c.to}">`))}</div><button class="btn block" id="ok">הצגה</button>`);
      $('#ok', s.el).onclick = () => { P.set({ from: $('#f', s.el).value, to: $('#t', s.el).value, type: 'custom' }); s.close(true); onChange(); };
      return;
    }
    P.set(periodOf(todayIL(), b.dataset.t, ws)); onChange();
  });
  $('#pl', el).onclick = () => { sessionStorage.removeItem('period'); onChange(); };
}

const tile = (k, v, key, sub = '', cls = '') => h`<button class="tile ${cls}" data-drill="${key}"><span class="k">${k}</span><span class="v">${v}</span>${sub ? h`<span class="s">${sub}</span>` : ''}</button>`;

// ---------- מסך הבית ----------
export async function homeView(main) {
  main.innerHTML = h`<div id="rqc"></div><div id="rtc"></div><div id="pb"></div>
    ${W() ? h`<div class="quick">
      <button data-q="sale"><span>🧾</span>מכירה חדשה</button><button data-q="receipt"><span>💵</span>קבלת תשלום</button>
      <button data-q="invest"><span>📥</span>הוספת השקעה</button><button data-q="expense"><span>📤</span>הוספת הוצאה</button>
      <button data-q="move"><span>🔁</span>העברת כסף</button><button data-q="settle"><span>⚖️</span>התחשבנות</button>
      <button data-q="close"><span>📒</span>סגירת חשבון</button></div>` : h`<div class="note-box small">הרשאת צפייה בלבד. המנהל הראשי יכול להפוך אותך לאדמין משני.</div>`}
    <div id="alerts"></div><div id="fin"></div><div id="dash"><p class="muted">טוען…</p></div>`;
  const reload = () => homeView(main);
  get('/api/alerts').then(a => { const el = $('#alerts', main); if (!el || (!a.lowStock.length && !a.supplierDue.length)) return;
    el.innerHTML = h`<div class="card alerts"><h3>דורש תשומת לב</h3><ul class="list">
      ${a.supplierDue.map(x => h`<li class="click" data-go="#/supplier/${x.supplierId}"><div class="main"><b class="${x.stage === 'over' ? 'bad' : 'warn'}">${x.stage === 'over' ? 'באיחור' : x.days === 0 ? 'היום' : `בעוד ${x.days} ימים`} · תשלום ל${x.supplier}</b>
        <span class="tiny muted">רכישה ${x.purchaseId} · ${ilsT(x.open)} · מועד ${dmy(x.dueDate)}</span></div><b>${ils(x.open)}</b></li>`)}
      ${a.lowStock.map(x => h`<li class="click" data-go="#/stock"><div class="main"><b class="warn">מלאי נמוך · ${x.product}</b><span class="tiny muted">אצל ${x.loc}: נשארו ${x.qty} (הסף: ${x.min})</span></div><span class="muted">‹</span></li>`)}
    </ul></div>`.s;
    $$('[data-go]', el).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  }).catch(() => {});
  homeCards($('#rqc', main));
  import('./routing.js').then(m => m.routingsCard($('#rtc', main))).catch(() => {});
  periodBar($('#pb', main), reload);
  $$('[data-q]', main).forEach(b => b.onclick = () => ({ sale: () => saleForm({}), receipt: () => receiptForm({ onDone: reload }), invest: () => investmentForm({ onDone: reload }), expense: () => expenseForm({ onDone: reload }), move: () => moveForm({ onDone: reload }), settle: () => { location.hash = '#/settle'; }, close: () => { location.hash = '#/close'; } })[b.dataset.q]());
  financeBoard($('#fin', main)).catch(e => { const el = $('#fin', main); if (el) el.innerHTML = h`<div class="err-box">${e.message}</div>`.s; });
  const p = currentPeriod();
  const d = await get('/api/dashboard?' + qs(p));
  const D = d.distributable;
  $('#dash', main).innerHTML = h`
    ${d.closingRecord ? h`<div class="note-box small">${d.closingRecord.status === 'closed' ? '🔒 החשבון לתקופה הזו נסגר' : '✏️ החשבון לתקופה הזו פתוח לתיקון'} · <a href="#/closing/${d.closingRecord.id}">לצפייה</a></div>` : ''}
    <div class="sec-title">כסף לחלוקה</div>
    <div class="tiles">
      ${tile('כסף זמין לחלוקה עכשיו', ils(D.amount), 'distributable', D.why, 'hero')}
    </div>
    <div class="sec-title">מלאי</div>
    <div class="tiles three">
      ${tile('יחידות שנקנו', n(d.units.bought), 'units_bought', d.units.boughtPeriod ? `בתקופה: ${d.units.boughtPeriod}` : '')}
      ${tile('יחידות שנמכרו', n(d.units.sold), 'units_sold', d.units.soldPeriod ? `בתקופה: ${d.units.soldPeriod}` : '')}
      ${tile('נשארו במלאי', n(d.units.left), 'units_left', raw(`שווי ${ilsT(d.inventoryValue)} · ליומן התנועות ›`))}
    </div>
    <div class="sec-title">השקעות השותפים</div>
    <div class="tiles">${d.partners.map(pp => tile(`${pp.name} השקיע`, ils(pp.invested), `invested:${pp.id}`, raw(`הוחזר לו ${ilsT(pp.returned)}`)))}</div>
    <div class="sec-title">מכירות וגבייה · ${range(d.from, d.to)}</div>
    <div class="tiles">
      ${tile('סך המכירות', ils(d.sales), 'sales', d.discounts || d.returns ? raw(`אחרי הנחות ${ilsT(d.discounts)}${d.returns ? ` והחזרות ${ilsT(d.returns)}` : ''}`) : 'אחרי הנחות והחזרות')}
      ${tile('נגבה בפועל', ils(d.collected), 'collected', 'כולל גבייה של חובות קודמים')}
      ${tile('יתרת חובות לקוחות', ils(d.ar), 'ar', raw(`מכירות התקופה שעדיין בקרדיט: ${ilsT(d.salesOpenCredit)}`), d.ar ? 'warn' : '')}
      ${tile('מתוכה בפיגור', ils(d.overdue), 'overdue', '', d.overdue ? 'bad' : '')}
    </div>
    <div class="sec-title">רווח</div>
    <div class="tiles">
      ${tile('הוצאות התקופה', ils(d.expenses), 'expenses')}
      ${tile('רווח ממכירות התקופה', ils(d.profit), 'profit', raw(`מכירות ${ilsT(d.sales)} − עלות ${ilsT(d.cogs)} − הוצאות ${ilsT(d.expenses)}`))}
      ${tile('צפי רווח מהמלאי שנותר', ils(d.forecast), 'forecast', 'לפי מחיר מכירה מתוכנן', 'span2')}
    </div>
    <div class="sec-title">איפה הכסף</div>
    <div class="tiles">
      ${tile('קופת העסק', ils(d.closing.cash), 'cash')}
      ${d.partners.map(pp => tile(`אצל ${pp.name}`, ils(pp.held), `held:${pp.id}`, 'כספי העסק המוחזקים אצלו'))}
      ${tile('רווח שטרם הוקצה', ils(D.unallocated), 'unallocated')}
    </div>
    <div class="card" style="margin-top:12px"><h3>צפי רווח — מה אם?</h3><div id="whatif"></div></div>`;
  $$('[data-drill]', main).forEach(b => b.onclick = () => (b.dataset.drill === 'units_left' ? (location.hash = '#/activity?view=stock') : drill(b.dataset.drill, p)));
  whatIf($('#whatif', main), d.products, reload);
}

// שינוי המחיר המתוכנן ותחזית מיידית
function whatIf(el, products, reload) {
  el.innerHTML = products.map(p => h`<div class="row" style="margin-bottom:8px"><div class="grow"><b>${p.name}</b><div class="tiny muted">${p.qty} יח׳ · עלות ממוצעת ${ils(Math.round(p.avg))}</div></div>
    <input data-wp="${p.id}" inputmode="decimal" value="${p.planned / 100}" style="width:96px"><span class="num" id="wf${p.id}" style="min-width:90px;text-align:left;font-weight:800">${ilsT(p.forecast)}</span>
    ${W() ? raw(`<button class="btn sm sec" data-ws="${p.id}">שמירה</button>`) : ''}</div>`).join('');
  $$('[data-wp]', el).forEach(inp => inp.oninput = () => { const p = products.find(x => x.id === Number(inp.dataset.wp)); $('#wf' + p.id, el).textContent = ilsT(Math.round(p.qty * (toAg(inp.value) - p.avg))); });
  $$('[data-ws]', el).forEach(b => b.onclick = async () => { try { await api('POST', '/api/products/' + b.dataset.ws, { plannedPrice: $(`[data-wp="${b.dataset.ws}"]`, el).value }); toast('המחיר המתוכנן נשמר'); reload(); } catch (e) { toast(e.message, true); } });
}

// ---------- פירוט: מאיפה הגיע המספר ----------
export async function drill(key, p = currentPeriod()) {
  const s = sheet('פירוט', h`<p class="muted">טוען…</p>`);
  try {
    const d = await get(`/api/drill?key=${encodeURIComponent(key)}&${qs(p)}`);
    const units = d.units !== undefined;
    $('h2', s.root).textContent = d.title;
    s.el.innerHTML = h`
      <div class="calc"><div class="line tot"><span>סה״כ</span>${units ? n(d.units) : ils(d.total)}</div></div>
      ${d.note ? h`<div class="note-box small">${d.note}</div>` : ''}
      ${d.rows.length ? h`<table class="t"><tbody>${d.rows.map(r => h`<tr class="${r.sub ? 'sub' : ''}" ${r.link ? raw(`data-link="${r.link}" style="cursor:pointer"`) : ''}>
        <td style="white-space:nowrap">${dmy(r.date)}</td><td><b>${r.kind}</b>${r.memo ? h`<div class="tiny muted">${r.memo}</div>` : ''}${r.reason ? h`<div class="tiny warn">סיבה: ${r.reason}</div>` : ''}</td>
        <td style="text-align:left;white-space:nowrap">${units ? n(r.units) : ils(r.amount)}</td></tr>`)}</tbody></table>` : h`<p class="muted">אין תנועות.</p>`}`;
    $$('[data-link]', s.el).forEach(tr => tr.onclick = () => { s.close(true); location.hash = tr.dataset.link; });
  } catch (e) { s.el.innerHTML = h`<div class="err-box">${e.message}</div>`; }
}

// ---------- לקוחות ----------
export async function customersView(main) {
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">לקוחות</h1>${wbtn(h`<button class="btn sm" id="nc">＋ לקוח</button> <button class="btn sm sec" id="ns">＋ מכירה</button>`)}</div>
    <div class="search row" style="gap:8px"><input id="q" class="grow" placeholder="חיפוש לפי שם או טלפון" value="${sessionStorage.getItem('cq') || ''}">
      <select id="ca" aria-label="הצגה" style="width:auto"><option value="">פעילים</option><option value="1">בארכיון</option><option value="all">הכול</option></select></div><div class="card" id="cl"><p class="muted">טוען…</p></div>`;
  $('#ca', main).value = sessionStorage.getItem('ca') || '';
  $('#ca', main).onchange = () => { sessionStorage.setItem('ca', $('#ca', main).value); load(); };
  const load = async () => {
    const q = $('#q', main).value; sessionStorage.setItem('cq', q);
    const rows = await get('/api/customers?q=' + encodeURIComponent(q) + '&archived=' + ($('#ca', main).value || ''));
    $('#cl', main).innerHTML = rows.length ? h`<ul class="list">${rows.map(c => h`<li class="click" data-c="${c.id}"><div class="main cust-row">
      <b>${c.name}${c.archived ? h` <span class="chip arch">בארכיון</span>` : ''}</b><span class="end">${c.open ? h`<b class="${c.overdue ? 'bad' : 'warn'}">${ils(c.open)}</b>` : h`<span class="chip paid">שולם</span>`}</span>
      <div class="nums"><span>${c.phone || ''}</span><span>יח׳ <b>${c.units}</b></span><span>קניות <b>${ils(c.value)}</b></span><span>שילם <b>${ils(c.paid)}</b></span><span>נשאר <b>${ils(c.open)}</b></span>${c.nextDue ? h`<span>תשלום הבא <b class="${c.nextDue < todayIL() ? 'bad' : ''}">${dmy(c.nextDue)}</b></span>` : ''}</div></div></li>`)}</ul>` : h`<p class="muted">לא נמצאו לקוחות.</p>`;
    $$('[data-c]', main).forEach(li => li.onclick = () => { location.hash = '#/customer/' + li.dataset.c; });
  };
  let t; $('#q', main).oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
  if (W()) { $('#nc', main).onclick = () => customerForm(null, (o) => { location.hash = '#/customer/' + o.id; }); $('#ns', main).onclick = () => saleForm({}); }
  load();
}

export async function customerView(main, id) {
  const c = await get('/api/customers/' + id);
  const reload = () => customerView(main, id);
  const pend = c.pending || { items: [], collect: 0 };
  main.innerHTML = h`
    <div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/customers">→ לקוחות</a><h1 class="grow">${c.name}</h1>${wbtn(h`<button class="btn ghost sm" id="ec">✏️ עריכה</button>`)}${customerMenu(c)}</div>
    ${c.archived ? h`<div class="note-box small">📦 הלקוח בארכיון. הנתונים והחוב נשמרים; הוא לא מופיע ברשימות הבחירה.</div>` : ''}
    <p class="small">${c.phone ? h`<a href="tel:${c.phone}" class="num">${c.phone}</a>` : ''}${c.address ? h` · ${c.address}` : ''}${c.partnerName ? h` · שותף אחראי: ${c.partnerName}` : ''}${c.note ? h`<span class="muted" style="display:block">${c.note}</span>` : ''}</p>
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><span class="k">יחידות שקנה</span><span class="v">${n(c.units)}</span></div>
      <div class="tile"><span class="k">שווי הקניות</span><span class="v">${ils(c.value)}</span></div>
      <div class="tile"><span class="k">שילם בפועל</span><span class="v">${ils(c.paid)}</span></div>
      <div class="tile ${c.overdue ? 'bad' : c.open ? 'warn' : ''}"><span class="k">חוב רשום</span><span class="v">${ils(c.open)}</span><span class="s">${c.nextDue ? 'תשלום הבא ' + dmy(c.nextDue) : ''}</span></div>
      ${pend.collect ? h`<div class="tile warn"><span class="k">גבייה ממתינה לאישור</span><span class="v">${ils(pend.collect)}</span><span class="s">לא נכלל בחוב עד האישור</span></div>` : ''}
      <div class="tile ${c.profitAfter < 0 ? 'bad' : 'good'}"><span class="k">סה״כ רווח מהלקוח לאחר הוצאות</span><span class="v">${ils(c.profitAfter)}</span><span class="s">פנימי · לא מוצג ללקוח</span></div>
    </div>
    ${c.fin ? h`<details class="card" id="cfin"><summary><b>רווחיות הלקוח</b> <span class="tiny muted">(פנימי)</span> · <b class="${c.fin.profitAfter < 0 ? 'bad' : 'good'}">${ils(c.fin.profitAfter)} · ${c.fin.pct.toLocaleString('he-IL')}%</b></summary>
      <div class="calc">
        <div class="line"><span>סך המכירות</span>${ils(c.fin.sales)}</div>
        ${c.fin.charges ? h`<div class="line small"><span>חיובים נוספים ללקוח (הוצאות על חשבונו)</span>${ils(c.fin.charges)}</div>` : ''}
        <div class="line"><span>עלות הסחורה</span>${ils(-c.fin.cogs)}</div>
        <div class="line tot"><span>רווח גולמי</span>${ils(c.fin.gross)}</div>
        <div class="line"><span>סך ההוצאות המצטברות (${c.expenseHistory.length})</span>${ils(-c.fin.expenses)}</div>
        <div class="line tot big profit-final ${c.fin.profitAfter < 0 ? 'loss' : 'gain'}"><span>רווח לאחר הוצאות</span><b>${ils(c.fin.profitAfter)}</b></div>
        <div class="line small ${c.fin.profitAfter < 0 ? 'bad' : 'good'}"><span>אחוז רווח</span><b>${c.fin.pct.toLocaleString('he-IL')}%</b></div>
        <div class="line small muted"><span>תשלומים שהתקבלו ${ilsT(c.fin.paid)} · יתרת חוב ${ilsT(c.fin.open)}</span><span></span></div>
      </div></details>` : ''}
    ${pend.items.length ? h`<div class="card"><h3>ממתין לאישור</h3><ul class="list">${pend.items.map(p => h`<li class="click" data-go="#/requests/${p.requestId}"><div class="main"><b>${p.kind}${p.amount ? ' · ' + ilsT(p.amount) : ''}</b><span class="tiny muted">${p.user} · ${p.statusLabel}</span><span class="small">${p.summary}</span></div><span class="muted">‹</span></li>`)}</ul></div>` : ''}
    ${wbtn(h`<div class="row" style="margin-bottom:12px"><button class="btn grow" id="ns">＋ מכירה ללקוח</button><button class="btn sec grow" id="nr" ${c.open ? '' : raw('disabled')}>קבלת תשלום</button></div>`)}
    ${c.sales.slice().reverse().map(sl => h`<div class="card">
      <h3><span class="grow">${dmy(sl.date)} · ${sl.product} · ${sl.units} יח׳${sl.returnedQty ? h` <span class="chip void">הוחזרו ${sl.returnedQty}</span>` : ''}</span>${sl.open ? h`<span class="chip ${sl.overdue ? 'overdue' : 'planned'}">פתוח ${ils(sl.open)}</span>` : h`<span class="chip paid">שולם</span>`}</h3>
      <div class="sec-title">חשבון הלקוח</div>
      <div class="calc">
        <div class="line"><span>${sl.qty} × ${ils(sl.unitPrice)}${sl.discount ? ` − הנחה ${ilsT(sl.discount)}` : ''}</span><b>${ils(sl.net)}</b></div>
        ${sl.value !== sl.net ? h`<div class="line"><span>אחרי החזרות וזיכויים</span><b>${ils(sl.value)}</b></div>` : ''}
        ${sl.charges ? h`<div class="line"><span>חיובים נוספים</span>${ils(sl.charges)}</div>` : ''}
        <div class="line"><span>סכום המכירה</span><b>${ils(sl.value + sl.charges)}</b></div>
        <div class="line"><span>שולם</span>${ils(sl.paid)}</div><div class="line tot"><span>נשאר לגבות</span>${ils(sl.open)}</div>
        <div class="line small muted"><span>מוכר: ${sl.seller}${sl.fromName ? ` · נמסר מ${sl.fromName}` : ''} · ${sl.payMode === 'full' ? 'תשלום מלא' : sl.payMode === 'credit' ? `קרדיט ${sl.creditDays} ימים · לפירעון ${dmy(sl.dueDate)}` : 'קרדיט בתשלומים'}</span></div>
      </div>
      <div class="sec-title">הרווח שלנו <span class="tiny muted">(פנימי)</span></div>
      <div class="calc">${profitBlock({ price: sl.value, cost: sl.cost, list: sl.directExpenses, label: 'מכירה אחרי הנחות וזיכויים' })}
        <div class="line small muted"><span>עלות: ${sl.units} × ${ilsT(Math.round(sl.unitCost))}</span><span></span></div></div>
      ${sl.directExpenses.length ? h`<ul class="list exp-list">${sl.directExpenses.map(e => expenseRow(e, { canWrite: W(), onDone: reload }))}</ul>` : ''}
      ${sl.sources.length ? h`<div class="src-list"><span class="tiny muted">מקור הסחורה:</span> ${sl.sources.map(x => x.purchaseId ? h`<a class="chip src" href="#/purchase/${x.purchaseId}">רכישה ${x.purchaseId} · ${x.supplier} · ${x.qty} יח׳${x.returned ? ` (הוחזרו ${x.returned})` : ''}</a>` : h`<span class="chip">${x.qty} יח׳ ללא רכישת מקור</span>`)}</div>` : ''}
      <details><summary class="small">לוח תשלומים (${sl.installments.length})</summary><table class="t"><thead><tr><th>מועד</th><th>סכום</th><th>שולם</th><th>מצב</th></tr></thead><tbody>
        ${sl.installments.map(i => h`<tr><td>${dmy(i.due_date)}${i.is_down ? h`<div class="tiny muted">${sl.payMode === 'full' ? 'תשלום מלא' : 'מקדמה'}</div>` : ''}</td><td>${ils(i.amount)}</td><td>${ils(i.paid)}</td><td><span class="chip ${i.status}">${STATUS[i.status]}</span></td></tr>`)}
      </tbody></table></details>
      ${sl.returns.length ? h`<p class="small warn">${sl.returns.map(r => `החזרה ${dmy(r.date)}: ${r.qty} יח׳, זיכוי ${ilsT(r.credit)}${r.refund ? `, הוחזר ללקוח ${ilsT(r.refund)}` : ''} (${r.reason})`).join(' · ')}</p>` : ''}
      <a class="btn sm sec" href="#/sale/${sl.id}" style="margin-top:8px">🚚 כרטיס המכירה: משלוח, גבייה ואיפה הכסף</a>
      ${wbtn(h`<div class="row" style="margin-top:8px;align-items:center"><button class="btn sm" data-xe="${sl.id}">➕ הוספת הוצאה</button>${sl.units ? h`<button class="btn sm sec" data-ed="${sl.id}">✏️ תיקון</button><button class="btn sm sec" data-sc="${sl.id}">לוח תשלומים</button><button class="btn sm sec" data-rt="${sl.id}">החזרה / ביטול</button>` : h`<span class="chip void">העסקה בוטלה במלואה</span>`}<span class="grow"></span>${kebab([
        { icon: '📋', label: 'שכפול (מכירה חדשה באותם פרטים)', fn: () => saleForm({ customerId: c.id, preset: { productId: sl.productId, qty: sl.qty, unitPrice: sl.unitPrice / 100 }, onDone: refresh }) },
        { icon: '📜', label: 'היסטוריית שינויים', hide: !S.me?.isOwner, fn: () => historySheet('sale', sl.id, 'היסטוריית העסקה') },
        { icon: '↩️', label: 'ביטול העסקה (החזרת כל היחידות)', hide: !sl.units, danger: true, fn: () => returnForm(sale(sl.id), reload) },
      ], { label: 'פעולות על העסקה' })}</div>`)}
    </div>`)}
    <div class="card" id="cexp"><h3><span class="grow">הוצאות הלקוח</span>${c.expenseHistory?.length ? h`<span class="tiny muted">${c.expenseHistory.length} · ${ils(c.fin.expenses)}</span>` : ''}</h3>
      ${wbtn(h`<button class="btn sm" id="ncx" style="margin-bottom:8px">➕ הוספת הוצאה ללקוח</button>`)}
      ${c.expenseHistory?.length ? h`<ul class="list exp-list">${c.expenseHistory.map(e => expenseRow(e, { canWrite: W(), onDone: reload, showLink: false }))}</ul>
        <p class="tiny muted">היסטוריית ההוצאות לפי תאריך. ${c.expenseHistory.some(e => !e.sale_id) ? 'הוצאות ללקוח בלי עסקה מסוימת נכללות ברווח הכולל מהלקוח.' : ''} <a href="#/expenses?customer=${c.id}">פתיחה במרכז ההוצאות</a></p>` : h`<p class="muted small">אין הוצאות ללקוח.</p>`}</div>
    <div class="card"><h3>תשלומים וקבלות</h3>${c.receipts.length ? h`<ul class="list">${c.receipts.map(r => h`<li><div class="main"><b class="${r.voided_at ? 'diff-from' : ''}">${dmy(r.date)} · ${ils(r.amount)} · ${r.method}</b>
      <span class="tiny muted">${r.replaces ? 'מתקן תשלום קודם · ' : ''}${r.docNo ? `קבלה ${r.docNo}${r.docStatus === 'voided' ? ' · בוטלה' : ''} · ` : ''}קיבל: ${r.receivedByName} · ${r.dest === 'held' ? 'הכסף אצל השותף' : 'בקופה'}${r.voided_at ? ` · בוטל: ${r.void_reason}` : ''}${r.routing && !r.voided_at && r.routing.status !== 'legacy' ? ` · ניתוב: ${r.routing.label}` : ''}${r.allocations.length ? ' · כיסה: ' + r.allocations.map(a => `${dmy(a.due_date)} ${ilsT(a.amount)}`).join(', ') : ''}</span>
      ${r.attachment ? h`<a class="tiny" href="/api/files/${r.attachment}" target="_blank">אסמכתה</a>` : ''}</div>
      ${r.docNo ? h`<a class="btn sec sm" href="#/receipt/${r.id}">הצג קבלה</a>` : ''}
      ${receiptMenu(r, c, { onVoid: () => voidRecord({ table: 'receipts', id: r.id, what: 'תשלום מלקוח', name: `${dmy(r.date)} · ${r.method}${r.docNo ? ` · קבלה ${r.docNo}` : ''}`, amount: r.amount, effects: ['החוב של הלקוח יגדל בסכום הזה', 'הקבלה תסומן כמבוטלת'] }) })}</li>`)}</ul>` : h`<p class="muted small">אין תשלומים.</p>`}</div>`;
  const sale = (sid) => c.sales.find(x => x.id === Number(sid));
  const allExp = [...c.sales.flatMap(x => x.directExpenses), ...(c.customerExpenses || [])]; // תאימות לגרסה קודמת של השרת
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  if (W()) {
    $('#ec', main).onclick = () => customerForm(c, () => refresh());
    $('#ns', main).onclick = () => saleForm({ customerId: c.id, onDone: reload });
    $('#nr', main).onclick = () => receiptForm({ customerId: c.id, onDone: reload });
    $$('[data-ed]', main).forEach(b => b.onclick = () => saleEditForm(sale(b.dataset.ed), reload));
    $$('[data-sc]', main).forEach(b => b.onclick = () => scheduleForm(sale(b.dataset.sc), reload));
    $$('[data-rt]', main).forEach(b => b.onclick = () => returnForm(sale(b.dataset.rt), reload));
    $$('[data-xe]', main).forEach(b => b.onclick = () => { const x = sale(b.dataset.xe); expenseForm({ sale: { id: x.id, customerId: c.id, label: `${c.name} (${dmy(x.date)})` }, onDone: reload }); });
    $('#ncx', main).onclick = () => expenseForm({ customer: { id: c.id, name: c.name }, onDone: reload });
  }
  // שורות ההוצאות (עסקאות + לקוח): עריכה, מחיקה באישור, אסמכתה
  bindExpenseRows(main, c.expenseHistory || allExp, { onDone: reload, customerName: c.name });
}

// ---------- מלאי ורכישות ----------
const supCell = (x) => x.supplier ? h`<b>${x.supplier}</b>` : h`<span class="chip warn">ספק טרם שויך</span>`;
export async function stockView(main) {
  const [products, purchases, stockRows, alerts] = await Promise.all([get('/api/products'), get('/api/purchases'), get('/api/stock'), get('/api/alerts')]);
  const isLow = (pid, locId) => alerts.lowStock.some(a => a.productId === pid && a.locId === locId);
  const reload = () => stockView(main);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">מלאי ורכישות</h1>${wbtn(h`<button class="btn sm" id="np">＋ רכישת מלאי</button>`)}</div>
    <div class="chips-row">${wbtn(h`<button class="btn sm sec" id="tr">⇄ העברת מלאי</button><button class="btn sm sec" id="ls">פגום / חסר</button><button class="btn sm sec" id="ct">ספירת מלאי</button>`)}
      <a class="btn sm sec" href="#/suppliers">ספקים</a><a class="btn sm sec" href="#/activity?view=stock">יומן תנועות</a></div>
    ${products.map(p => { const st = stockRows.find(x => x.productId === p.id) || { byLoc: [] }; const rows = purchases.filter(x => x.product_id === p.id); return h`<div class="card"><h3><span class="grow">${p.name}${p.archived ? h` <span class="chip arch">בארכיון</span>` : ''}</span>${kebab([
        { icon: '✏️', label: 'שינוי שם המוצר', hide: !W(), fn: () => renameProduct(p) },
        histItem('products', p),
        { icon: '📦', label: 'העברה לארכיון', hide: !W() || p.archived, fn: () => archive('products', p, true) },
        { icon: '↩️', label: 'הוצאה מהארכיון', hide: !W() || !p.archived, fn: () => archive('products', p, false) },
        { icon: '🗑️', label: 'מחיקת מוצר', hide: !W(), danger: true, fn: () => remove('products', p, { after: refresh, effects: p.qty ? [`יש במלאי ${p.qty} יחידות`] : [] }) },
      ], { label: 'פעולות על המוצר' })}</h3>
      <div class="tiles three">
        <div class="tile"><span class="k">נקנו</span><span class="v">${n(p.bought)}</span></div><div class="tile"><span class="k">נמכרו</span><span class="v">${n(p.sold)}</span></div>
        <a class="tile" href="#/activity?view=stock&product=${p.id}"><span class="k">במלאי</span><span class="v">${n(p.qty)}</span>${p.adjusted ? h`<span class="s">כולל פחת/ספירה ${p.adjusted}</span>` : h`<span class="s">ליומן ›</span>`}</a>
        <div class="tile"><span class="k">עלות ממוצעת משוקללת</span><span class="v">${ils(Math.round(p.avgCost))}</span></div><div class="tile"><span class="k">שווי המלאי</span><span class="v">${ils(p.value)}</span></div>
        <div class="tile"><span class="k">צפי רווח גולמי</span><span class="v" id="fc${p.id}">${ils(p.forecast)}</span></div>
      </div>
      <h3 style="margin:14px 0 6px">איפה המלאי</h3>
      <table class="t"><tbody>${st.byLoc.map(l => h`<tr class="${isLow(p.id, l.locId) ? 'low' : ''}"><td>${l.partnerId ? 'אצל ' : ''}<b>${l.name}</b>${isLow(p.id, l.locId) ? h` <span class="chip warn">מלאי נמוך</span>` : ''}</td><td class="num-c">${n(l.qty)} יח׳</td><td class="num-c">${ils(l.value)}</td>
        <td style="text-align:left">${W() && l.qty > 0 ? h`<button class="btn ghost sm" data-tl="${l.locId}" data-tp="${p.id}">העברה</button>` : ''}</td></tr>`)}</tbody></table>
      <div class="row" style="margin-top:10px"><label class="f grow" style="margin:0"><span>מחיר מכירה מתוכנן ליחידה</span><input data-pp="${p.id}" inputmode="decimal" value="${p.plannedPrice / 100}" ${W() ? '' : raw('disabled')}></label>${wbtn(h`<button class="btn sm" data-sp="${p.id}" style="margin-top:20px">שמירה</button>`)}</div>
      <div class="hint">התחזית מתעדכנת מיד: כמות שנותרה × (מחיר מתוכנן − עלות ממוצעת)</div>
      <div class="row" style="margin-top:8px"><label class="f grow" style="margin:0"><span>התראה כשנשארות אצל שותף או במחסן פחות מ־ (0 = כבוי)</span><input data-ls="${p.id}" inputmode="numeric" value="${p.lowStock || 0}" ${W() ? '' : raw('disabled')}></label>${wbtn(h`<button class="btn sm sec" data-sls="${p.id}" style="margin-top:20px">שמירה</button>`)}</div>
      <h3 style="margin:14px 0 6px">רכישות המוצר</h3>
      ${rows.length ? h`<ul class="list">${rows.map(x => h`<li class="click" data-pu="${x.id}"><div class="main pur-row">
        <span class="pid">#${x.id}</span><span class="${x.voided_at ? 'diff-from' : ''}">${supCell(x)}</span><span class="end"><b>${ils(x.total)}</b></span>
        <div class="nums"><span>${dmy(x.date)}</span><span><b>${x.qty}</b> יח׳ × ${ils(x.unit_cost)}</span><span>נשארו <b>${x.left}</b></span>${x.supplierPay.open > 0 ? h`<span class="warn">לתשלום לספק ${ils(x.supplierPay.open)}</span>` : ''}${x.voided_at ? h`<span class="chip void">בוטלה</span>` : ''}</div></div>
        ${!x.supplier && W() && !x.voided_at ? h`<button class="btn sm" data-as="${x.id}">שיוך ספק</button>` : h`<span class="muted">‹</span>`}</li>`)}</ul>` : h`<p class="muted small">אין רכישות עדיין.</p>`}
    </div>`; })}
    ${wbtn(h`<button class="btn ghost sm" id="nprod">＋ מוצר נוסף</button> <button class="btn ghost sm" id="nloc">＋ מחסן / מיקום</button>`)}`;
  $$('[data-pp]', main).forEach(inp => inp.oninput = () => { const p = products.find(x => x.id === Number(inp.dataset.pp)); $('#fc' + p.id, main).innerHTML = ils(Math.round(p.qty * (toAg(inp.value) - p.avgCost))); });
  $$('[data-pu]', main).forEach(li => li.onclick = (e) => { if (e.target.closest('[data-as]')) return; location.hash = '#/purchase/' + li.dataset.pu; });
  if (W()) {
    $('#np', main).onclick = () => purchaseForm({ onDone: (o) => { location.hash = '#/purchase/' + o.id; } });
    $('#tr', main).onclick = () => stockTransferForm({ onDone: reload });
    $('#ls', main).onclick = () => lossForm({ onDone: reload });
    $('#ct', main).onclick = () => countForm({ onDone: reload });
    $$('[data-tl]', main).forEach(b => b.onclick = () => stockTransferForm({ productId: b.dataset.tp, fromLoc: b.dataset.tl, onDone: reload }));
    $$('[data-as]', main).forEach(b => b.onclick = async (e) => { e.stopPropagation(); purchaseDetailsForm(await get('/api/purchases/' + b.dataset.as), reload); });
    $$('[data-sls]', main).forEach(b => b.onclick = async () => { try { await api('POST', '/api/products/' + b.dataset.sls, { lowStock: $(`[data-ls="${b.dataset.sls}"]`, main).value || 0 }); toast('סף ההתראה נשמר'); reload(); } catch (e) { toast(e.message, true); } });
    $$('[data-sp]', main).forEach(b => b.onclick = async () => { try { await api('POST', '/api/products/' + b.dataset.sp, { plannedPrice: $(`[data-pp="${b.dataset.sp}"]`, main).value }); toast('נשמר'); reload(); } catch (e) { toast(e.message, true); } });
    $('#nprod', main).onclick = () => { const s = sheet('מוצר נוסף', h`${field('שם', raw('<input id="nm">'))}${field('מחיר מכירה מתוכנן', raw('<input id="pp" inputmode="decimal">'))}<button class="btn block" id="sv">שמירה</button>`); bindSubmit(s.el, '#sv', async (k) => { await api('POST', '/api/products', { name: $('#nm', s.el).value, plannedPrice: $('#pp', s.el).value }, { idem: k }); s.close(true); reload(); }); };
    $('#nloc', main).onclick = () => { const s = sheet('מחסן או מיקום מלאי', h`<p class="small muted">לכל שותף יש מיקום משלו. כאן מוסיפים מחסן או מקום נוסף.</p>${field('שם המיקום', raw('<input id="nm" placeholder="מחסן">'))}<button class="btn block" id="sv">שמירה</button>`); bindSubmit(s.el, '#sv', async (k) => { await api('POST', '/api/locations', { name: $('#nm', s.el).value }, { idem: k }); s.close(true); reload(); }); };
  }
}

// ---------- כרטיס רכישה ----------
const SUM_LABELS = [['received', 'התקבלו'], ['sold', 'נמכרו'], ['returnedFromCustomers', 'הוחזרו מלקוחות'], ['returnedToSupplier', 'הוחזרו לספק'], ['damaged', 'פגומים'], ['missing', 'חסרים'], ['countAdj', 'תיקון ספירה']];
export async function purchaseView(main, id) {
  const x = await get('/api/purchases/' + id);
  const reload = () => purchaseView(main, id);
  const sm = x.summary;
  main.innerHTML = h`
    <div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/stock">→ מלאי</a><h1 class="grow">רכישה ${x.id}</h1>${x.voided_at ? h`<span class="chip void">בוטלה</span>` : ''}</div>
    <div class="card">
      <div class="calc">
        <div class="line"><span>ספק</span>${x.supplier ? h`<a href="${x.supplierLink}"><b>${x.supplier}</b></a>` : h`<span class="chip warn">ספק טרם שויך</span>`}</div>
        <div class="line"><span>מוצר · תאריך</span><b>${x.product} · ${dmy(x.date)}</b></div>
        <div class="line"><span>${x.qty} יח׳ × ${ils(x.unit_cost)}${x.extra_cost ? h` + נלוות ${ils(x.extra_cost)}` : ''}</span><b>${ils(x.total)}</b></div>
        <div class="line"><span>מי ביצע את הרכישה</span><b>${x.buyer || '—'}</b></div>
        <div class="line"><span>מי קיבל את הסחורה</span><b>${x.location || '—'}</b></div>
        ${x.doc_no ? h`<div class="line"><span>אסמכתה</span><b>${x.doc_no}</b></div>` : ''}
        ${x.note ? h`<div class="line small"><span>הערה</span><span>${x.note}</span></div>` : ''}
        ${x.attachment ? h`<div class="line"><span>מסמך</span><a href="/api/files/${x.attachment}" target="_blank">צילום המסמך</a></div>` : ''}
      </div>
      <h3>מי מימן</h3>
      <div class="calc">${x.funding.map(f => h`<div class="line"><span>${f.label}</span>${ils(f.amount)}</div>`)}
        ${x.supplierPay.due ? h`<div class="line small"><span>לספק: שולם ${ilsT(x.supplierPay.paid)}${x.supplierPay.returned ? ` · זיכוי החזרה ${ilsT(x.supplierPay.returned)}` : ''}</span><b class="${x.supplierPay.open > 0 ? 'warn' : 'good'}">נשאר ${ils(x.supplierPay.open)}</b></div>` : ''}
        ${x.supplierPay.open > 0 && x.supplierPay.dueDate ? h`<div class="line small"><span>מועד התשלום לספק</span><b class="${x.supplierPay.dueDate < todayIL() ? 'bad' : ''}">${dmy(x.supplierPay.dueDate)}${x.supplierPay.dueDate < todayIL() ? ' · באיחור' : ''}</b></div>` : ''}</div>
      ${wbtn(h`<div class="row">${!x.voided_at ? h`<button class="btn sm sec" id="ed">${x.supplier ? 'תיקון פרטים' : 'שיוך ספק'}</button>` : ''}
        ${sm.left > 0 && !x.voided_at ? h`<button class="btn sm sec" id="mv">⇄ העברה</button>` : ''}
        ${sm.left > 0 && x.supplier && !x.voided_at ? h`<button class="btn sm sec" id="rs">החזרה לספק</button>` : ''}
        ${!x.voided_at ? h`<button class="btn sm ghost" id="vd">ביטול רכישה</button>` : ''}</div>`)}
    </div>
    <div class="sec-title">מה קרה ליחידות</div>
    <div class="tiles three">${SUM_LABELS.filter(([k]) => k === 'received' || k === 'sold' || sm[k]).map(([k, l]) => h`<div class="tile"><span class="k">${l}</span><span class="v">${n(sm[k])}</span></div>`)}
      <div class="tile hero-s"><span class="k">נשארו</span><span class="v">${n(sm.left)}</span><span class="s">${ilsT(x.leftValue)} לפי עלות ממוצעת</span></div></div>
    <div class="card" style="margin-top:12px"><h3>איפה נשארו היחידות</h3>
      ${x.byLoc.length ? h`<table class="t"><tbody>${x.byLoc.map(l => h`<tr><td><b>${l.name}</b></td><td class="num-c">${n(l.qty)} יח׳</td></tr>`)}</tbody></table>` : h`<p class="muted small">לא נשארו יחידות מהרכישה הזו.</p>`}</div>
    <div class="card"><h3>תנועות לפי סדר הזמן</h3><ul class="list tl">${x.timeline.map(t => h`<li><div class="main">
      <span class="tl-k">${dmy(t.date)} · ${t.kind}</span><span class="${t.voided ? 'diff-from' : ''}">${segs(t.segs)}</span>
      <span class="tiny muted">${t.by || ''}${t.at ? ' · ' + dt(t.at) : ''}${t.note && !t.reversal ? ' · ' + t.note : ''}</span>${t.reason ? h`<span class="tiny warn">סיבה: ${t.reason}</span>` : ''}</div>
      ${t.voidable && W() ? h`<button class="btn ghost sm" data-vo="${t.opId}">ביטול</button>` : ''}</li>`)}</ul></div>
    ${x.history.length > 1 ? h`<div class="card"><h3>היסטוריית תיקונים</h3><ul class="list">${x.history.slice(1).map(a => h`<li><div class="main"><b>${a.action}</b><span class="tiny muted">${a.by} · ${dt(a.at)}</span>
      ${(a.after?.changes || []).map(z => h`<span class="tiny" style="display:block">${z.label}: <span class="diff-from">${z.from}</span> ← <span class="diff-to">${z.to}</span></span>`)}
      ${a.after && !a.after.changes ? h`<span class="tiny" style="display:block">${Object.entries(a.after).map(([k2, v2]) => `${k2}: ${typeof v2 === 'object' ? JSON.stringify(v2) : v2}`).join(' · ')}</span>` : ''}</div></li>`)}</ul></div>` : ''}`;
  $$('[data-vo]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול תנועת מלאי', url: `/api/stock/ops/${b.dataset.vo}/void`, onDone: reload }));
  if (!W() || x.voided_at) return;
  $('#ed', main).onclick = () => purchaseDetailsForm(x, reload);
  if ($('#mv', main)) $('#mv', main).onclick = () => stockTransferForm({ productId: x.product_id, fromLoc: x.byLoc[0]?.locId, onDone: reload });
  if ($('#rs', main)) $('#rs', main).onclick = () => supplierReturnForm(x, reload);
  $('#vd', main).onclick = () => {
    if (x.dependents.length) {
      sheet(`אי אפשר לבטל את רכישה ${x.id}`, h`<p class="small">יש ${x.dependents.length} תנועות שתלויות ברכישה הזו. כדי לבטל אותה יש לבטל אותן קודם, או לרשום החזרה לספק או תיקון ספירה:</p>
        <ul class="list">${x.dependents.map(d => h`<li><div class="main"><b>${dmy(d.date)} · ${d.kind}</b><span class="tiny">${d.text}</span></div></li>`)}</ul>`);
      return;
    }
    voidForm({ title: `ביטול רכישה ${x.id}`, url: `/api/purchases/${x.id}/void`, onDone: reload });
  };
}

// ---------- ספקים ----------
export async function suppliersView(main) {
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/stock">→ מלאי</a><h1 class="grow">ספקים</h1>${wbtn(h`<button class="btn sm" id="ns">＋ ספק</button>`)}</div>
    <div class="search row" style="gap:8px"><input id="q" class="grow" placeholder="חיפוש לפי שם או טלפון"><select id="sa" aria-label="הצגה" style="width:auto"><option value="">פעילים</option><option value="1">בארכיון</option><option value="all">הכול</option></select></div><div class="card" id="sl"><p class="muted">טוען…</p></div><div id="cmp"></div>`;
  $('#sa', main).onchange = () => load();
  get('/api/suppliers/prices').then(rows => {
    const byP = {}; for (const r of rows) (byP[r.productId] ||= { name: r.product, list: [] }).list.push(r);
    const el = $('#cmp', main); if (!el || !rows.length) return;
    el.innerHTML = h`<div class="card"><h3>השוואת מחירים בין ספקים</h3><p class="tiny muted">ממוצע משוקלל לפי כמות. "כולל נלוות" = משלוח, מכס וכו׳ מחולקים ליחידה.</p>
      ${Object.values(byP).map(g => h`<h3 style="margin:10px 0 4px">${g.name}</h3><table class="t"><thead><tr><th>ספק</th><th>ממוצע ליחידה</th><th>כולל נלוות</th><th>אחרון</th></tr></thead><tbody>
        ${g.list.sort((a, b) => a.avgLanded - b.avgLanded).map(r => h`<tr class="click" data-sp="${r.supplierId}"><td><b>${r.supplier}</b>${r.cheapest ? h` <span class="chip paid">הזול</span>` : ''}<div class="tiny muted">${r.qty} יח׳ · ${r.purchases} רכישות</div></td>
          <td class="num-c">${ils(r.avgUnit)}</td><td class="num-c">${ils(r.avgLanded)}</td><td class="num-c">${ils(r.lastUnit)}<div class="tiny muted">${dmy(r.lastDate)}</div></td></tr>`)}</tbody></table>`)}</div>`.s;
    $$('[data-sp]', el).forEach(tr => tr.onclick = () => { location.hash = '#/supplier/' + tr.dataset.sp; });
  }).catch(() => {});
  const load = async () => {
    const rows = await get('/api/suppliers?q=' + encodeURIComponent($('#q', main).value) + '&archived=' + $('#sa', main).value);
    $('#sl', main).innerHTML = rows.length ? h`<ul class="list">${rows.map(x => h`<li class="click" data-s="${x.id}"><div class="main cust-row"><b>${x.name}${x.archived ? h` <span class="chip arch">בארכיון</span>` : ''}</b>
      <span class="end">${x.balance > 0 ? h`<b class="warn">לתשלום ${ils(x.balance)}</b>` : x.balance < 0 ? h`<span class="chip paid">זיכוי ${ils(-x.balance)}</span>` : h`<span class="chip paid">אין יתרה</span>`}</span>
      <div class="nums"><span class="num">${x.phone || ''}</span><span>רכישות <b>${x.purchases}</b></span><span>סה״כ <b>${ils(x.bought)}</b></span></div></div></li>`)}</ul>` : h`<p class="muted">אין ספקים.</p>`;
    $$('[data-s]', main).forEach(li => li.onclick = () => { location.hash = '#/supplier/' + li.dataset.s; });
  };
  let t; $('#q', main).oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
  if (W()) $('#ns', main).onclick = () => supplierForm(null, (o) => { location.hash = '#/supplier/' + o.id; });
  load();
}
export async function supplierView(main, id) {
  const x = await get('/api/suppliers/' + id);
  const reload = () => supplierView(main, id);
  main.innerHTML = h`
    <div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/suppliers">→ ספקים</a><h1 class="grow">${x.name}</h1>${wbtn(h`<button class="btn ghost sm" id="ed">✏️ עריכה</button>`)}${kebab([
      histItem('suppliers', x),
      { icon: '📦', label: 'העברה לארכיון', hide: !W() || x.archived, fn: () => archive('suppliers', x, true) },
      { icon: '↩️', label: 'הוצאה מהארכיון', hide: !W() || !x.archived, fn: () => archive('suppliers', x, false) },
      { icon: '🗑️', label: 'מחיקת ספק', hide: !W(), danger: true, fn: () => remove('suppliers', x, { effects: x.balance ? [`יתרה פתוחה מול הספק: ${ilsT(x.balance)}`] : [] }) },
    ], { label: 'פעולות על הספק' })}</div>
    ${x.archived ? h`<div class="note-box small">📦 הספק בארכיון. הרכישות והיתרות נשמרות; הוא לא מופיע ברשימות הבחירה.</div>` : ''}
    ${x.phone ? h`<p><a href="tel:${x.phone}" class="num">${x.phone}</a></p>` : ''}
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><span class="k">רכישות</span><span class="v">${n(x.purchases)}</span><span class="s">${ilsT(x.bought)}</span></div>
      <div class="tile ${x.balance > 0 ? 'warn' : ''}"><span class="k">יתרה פתוחה לספק</span><span class="v">${ils(Math.max(x.balance, 0))}</span>${x.balance < 0 ? h`<span class="s">הספק חייב לנו ${ilsT(-x.balance)} (זיכוי)</span>` : ''}</div>
    </div>
    ${wbtn(x.openDue > 0 ? h`<button class="btn block" id="pay" style="margin-bottom:12px">תשלום לספק</button>` : '')}
    <div class="card"><h3>רכישות</h3>${x.purchasesList.length ? h`<ul class="list">${x.purchasesList.map(p => h`<li class="click" data-go="#/purchase/${p.id}"><div class="main"><b class="${p.voided ? 'diff-from' : ''}">רכישה ${p.id} · ${dmy(p.date)} · ${p.qty} יח׳ · ${ils(p.total)}</b>
      <span class="tiny muted">${p.product}${p.docNo ? ' · ' + p.docNo : ''}${p.due ? ` · לספק: ${ilsT(p.due)}, שולם ${ilsT(p.paid)}${p.returned ? `, זיכוי ${ilsT(p.returned)}` : ''}` : ' · שולם במלואו ברכישה'}</span>
      ${p.open > 0 && p.dueDate ? h`<span class="tiny ${p.dueDate < todayIL() ? 'bad' : 'warn'}" style="display:block">לתשלום עד ${dmy(p.dueDate)}${p.dueDate < todayIL() ? ' · באיחור' : ''}</span>` : ''}</div>
      ${p.open > 0 ? h`<b class="warn">${ils(p.open)}</b>` : h`<span class="muted">‹</span>`}</li>`)}</ul>` : h`<p class="muted small">אין רכישות.</p>`}</div>
    <div class="card"><h3>תשלומים</h3>${x.payments.length ? h`<ul class="list">${x.payments.map(p => h`<li><div class="main"><b class="${p.voided_at ? 'diff-from' : ''}">${dmy(p.date)} · ${ils(p.amount)} · ${p.sourceName}</b>
      <span class="tiny muted">${p.method || ''}${p.allocations.length ? ' · שויך ל: ' + p.allocations.map(a => `רכישה ${a.purchaseId} ${ilsT(a.amount)}`).join(', ') : ''}${p.voided_at ? ' · בוטל: ' + p.void_reason : ''}</span>
      ${p.attachment ? h`<a class="tiny" href="/api/files/${p.attachment}" target="_blank">אסמכתה</a>` : ''}</div>
      ${!p.voided_at && W() ? h`<button class="btn ghost sm" data-vp="${p.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין תשלומים.</p>`}</div>
    <div class="card"><h3>החזרות לספק</h3>${x.returns.length ? h`<ul class="list">${x.returns.map(r => h`<li><div class="main click" data-go="#/purchase/${r.purchase_id}"><b class="${r.voided_at ? 'diff-from' : ''}">${dmy(r.date)} · ${r.qty} יח׳ · זיכוי ${ils(r.credit)}</b>
      <span class="tiny muted">רכישה ${r.purchase_id} · מ${r.fromName} · ${r.reason}${r.voided_at ? ' · בוטל: ' + r.void_reason : ''}</span>${r.attachment ? h`<a class="tiny" href="/api/files/${r.attachment}" target="_blank">אסמכתה</a>` : ''}</div>
      ${kebab([{ icon: '⛔', label: 'ביטול ההחזרה', hide: !W() || !!r.voided_at, danger: true, fn: async () => {
        const why = await confirmAction({ title: 'ביטול החזרה לספק', what: 'החזרה לספק', name: `${r.qty} יח׳ · רכישה ${r.purchase_id}`, amount: r.credit, restorable: false, okLabel: 'אישור ביטול', effects: [`${r.qty} יחידות יחזרו למלאי ב${r.fromName}`, 'הזיכוי מהספק יבוטל והיתרה לספק תחזור', 'העלויות והרווח יתעדכנו בהתאם'] });
        if (why === null) return; await api('POST', `/api/stock/supplier-returns/${r.id}/void`, { reason: why }); toast('ההחזרה בוטלה'); refresh(); } }], { label: 'פעולות על ההחזרה' })}</li>`)}</ul>` : h`<p class="muted small">אין החזרות.</p>`}</div>
    ${x.prices.length ? h`<div class="card"><h3>מחירים מהספק הזה</h3><table class="t"><thead><tr><th>מוצר</th><th>ממוצע ליחידה</th><th>אחרון</th><th>טווח</th></tr></thead><tbody>
      ${x.prices.map(pr => h`<tr><td><b>${pr.product}</b><div class="tiny muted">${pr.qty} יח׳ ב־${pr.purchases} רכישות${pr.avgLanded !== pr.avgUnit ? ` · כולל נלוות ${ilsT(pr.avgLanded)}` : ''}</div>
        ${pr.suppliersForProduct > 1 ? (pr.cheapest ? h`<span class="chip paid">הזול ביותר</span>` : h`<span class="tiny warn">יקר ב־${ilsT(pr.avgLanded - pr.bestAvg)} מהזול ביותר</span>`) : ''}</td>
        <td class="num-c">${ils(pr.avgUnit)}</td><td class="num-c">${ils(pr.lastUnit)}<div class="tiny muted">${dmy(pr.lastDate)}</div></td><td class="num-c tiny">${ilsT(pr.minUnit)}–${ilsT(pr.maxUnit)}</td></tr>`)}</tbody></table>
      <a class="btn ghost sm" href="#/suppliers">השוואה מול ספקים אחרים ›</a></div>` : ''}`;
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  if (!W()) return;
  $('#ed', main).onclick = () => supplierForm(x, reload);
  if ($('#pay', main)) $('#pay', main).onclick = () => supplierPaymentForm(x, reload);
  $$('[data-vp]', main).forEach(b => b.onclick = () => { const p = x.payments.find(z => z.id === Number(b.dataset.vp)); voidRecord({ table: 'supplier_payments', id: p.id, what: 'תשלום לספק', name: `${x.name} · ${dmy(p.date)}`, amount: p.amount, effects: ['היתרה לספק תגדל בסכום הזה', 'הכסף חוזר למקור שממנו שולם'], onDone: reload }); });
}

// ---------- שותפים ----------
export async function partnersView(main) {
  const [full, invs, pays, trs, ph] = await Promise.all([get('/api/partners/full'), get('/api/investments'), get('/api/payouts'), get('/api/transfers'), get('/api/partners/pcts/history').catch(() => [])]);
  const parts = full.partners, settlement = full.settlement;
  const reload = () => partnersView(main);
  const line = (label, v, key, cls = '') => h`<div class="line ${cls}" data-drill="${key}" style="cursor:pointer"><span>${label}</span>${ils(v)}</div>`;
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">שותפים</h1>${wbtn(h`<button class="btn sm" id="ni">＋ השקעה</button>`)}</div>
    <div class="card settle"><h3>מי צריך להעביר למי</h3>
      ${settlement.length ? h`<ul class="list">${settlement.map((x, i) => h`<li><div class="main"><b>${x.text}</b><span class="tiny muted">${x.why}</span>
        <div class="row" style="margin-top:6px">${wbtn(h`<button class="btn sm" data-st="${i}">רישום ההעברה</button>${x.alt ? h`<button class="btn sm sec" data-sa="${i}">או: החזר השקעה ל${x.alt.toName}</button>` : ''}`)}
        <button class="btn ghost sm" data-drill="settle:${x.from ?? x.to}">פירוט התנועות</button></div></div></li>`)}</ul>`
        : h`<p class="small good">אין כרגע העברות פתוחות בין השותפים לבין העסק.</p>`}
      ${full.unallocated ? h`<p class="tiny muted">רווח שטרם חולק בסגירה: ${ilsT(full.unallocated)}. החלק של כל שותף מוצג בכרטיס שלו לפי האחוזים.</p>` : ''}</div>
    ${parts.map(p => h`<div class="card"><h2><span class="grow">${p.name}</span><span class="chip">${p.investPct}% מההשקעה</span><span class="chip planned">${p.profitPct}% מהרווח</span>${kebab([
      { icon: '✏️', label: 'שינוי שם השותף', hide: !S.me?.isOwner, fn: () => renamePartner(p) },
      { icon: '📜', label: 'היסטוריית שינויים', hide: !S.me?.isOwner, fn: () => historySheet('partner', p.id, `היסטוריה · ${p.name}`) },
    ], { label: 'פעולות על השותף' })}</h2>
      <div data-acct="${p.id}"><p class="muted small">טוען את חשבון השותף…</p></div>
      <details class="more-calc"><summary class="small">פירוט נוסף: מלאי שבידיו, השקעות והיתרה המגיעה לו</summary>
      <div class="calc">
        <div class="line" style="cursor:pointer" data-go="#/activity?view=stock&partner=${p.id}"><span>מלאי שבידיו (${n(p.stockUnits)} יח׳)</span>${ils(p.stockValue)}</div>
        ${line('שילם מכיסו עבור העסק', p.paidForBusiness, 'paid_business:' + p.id)}
        <div class="line small muted"><span>מתוכו: מלאי ${ilsT(p.paidForStock)} · הוצאות ${ilsT(p.pocketExpenses)}</span></div>
        ${line('כספי לקוחות שקיבל', p.receivedFromCustomers, 'received:' + p.id)}
        ${line('העביר לקופה', -p.transferredToCash, 'transferred:' + p.id)}
        ${line('החזרים ותשלומים שקיבל מהעסק', p.refundsReceived, 'refunds:' + p.id)}
        <div class="line small muted"><span>חלקו ברווח שטרם חולק (${p.profitPct}%)</span>${ils(p.profitShare)}</div>
      </div>
      <div class="calc">
        ${line('השקעות', p.invested, 'invested:' + p.id)}${line('החזרי השקעה', -p.returned, 'returned:' + p.id)}
        <div class="line tot"><span>הון בעסק</span>${ils(p.capital)}</div>
      </div>
      <div class="calc">
        ${line('הוצאות ששילם מכיסו', p.pocket, 'pocket:' + p.id)}${line('החזרי הוצאות', -p.reimbursed, 'reimbursed:' + p.id)}
        ${line('רווח שהוקצה לו', p.allocated, 'allocated:' + p.id)}${line('רווח שכבר משך', -p.withdrawn, 'withdrawn:' + p.id)}
        <div class="line tot"><span>היתרה המגיעה לו</span>${ils(p.due)}</div>
        <div class="line small muted"><span>מתוכה: החזר הוצאות ${ilsT(p.expenseDue)} · רווח להעברה ${ilsT(p.profitDue)}</span></div>
      </div>
      ${p.held ? h`<div class="calc">${line('כספי העסק המוחזקים אצלו', p.held, 'held:' + p.id, 'warn')}</div>` : ''}
      </details>
      ${wbtn(h`<div class="row">${p.expenseDue > 0 ? h`<button class="btn sm sec" data-pay="reimburse" data-p="${p.id}" data-a="${p.expenseDue}">החזר הוצאה</button>` : ''}
        ${p.capital > 0 ? h`<button class="btn sm sec" data-pay="capital_return" data-p="${p.id}">החזר השקעה</button>` : ''}
        ${p.profitDue > 0 ? h`<button class="btn sm sec" data-pay="withdrawal" data-p="${p.id}" data-a="${p.profitDue}">משיכת רווח</button>` : ''}
        ${p.held > 0 ? h`<button class="btn sm sec" data-tr="${p.id}" data-a="${p.held}">העברה לקופה</button>` : ''}</div>`)}
    </div>`)}
    <div class="card"><h3>אחוזי חלוקת רווחים (ברירת מחדל לכל סגירה)</h3>
      <p class="small muted">נפרד מאחוז ההשקעה. לכל שינוי יש תאריך תחילה: כל סגירה משתמשת באחוזים שבתוקף בתחילת התקופה שלה, וחשבונות שכבר נסגרו לא משתנים. אפשר לשנות גם בכל סגירה בנפרד.</p>
      ${parts.map(p => h`<div class="row" style="margin-bottom:6px"><span class="grow">${p.name}</span><input data-pct="${p.id}" inputmode="decimal" value="${p.profitPct}" style="width:90px" ${W() ? '' : raw('disabled')}> %</div>`)}
      <div class="row"><span class="grow">סה״כ</span><span class="pct-sum" id="psum"></span></div>
      ${wbtn(h`<div class="grid2" style="margin-top:8px">${field('בתוקף מתאריך', raw(`<input type="date" id="pfrom">`), 'ריק = מהיום, או מהיום שאחרי החשבון הסגור האחרון')}${field('סיבה', raw('<input id="preason" placeholder="למשל: הסכם חדש">'))}</div>
        <button class="btn sm good" id="spct">שמירת האחוזים</button>`)}
      ${ph.length ? h`<details style="margin-top:8px"><summary class="small">היסטוריית אחוזים (${ph.length})</summary><ul class="list">${ph.map(x => h`<li><div class="main"><b>${x.from === '0000-01-01' ? 'מההתחלה' : 'מ־' + dmy(x.from)}: ${parts.map(p => `${p.name} ${x.pcts[p.id] ?? '—'}%`).join(' · ')}</b><span class="tiny muted">${x.by || ''}${x.at ? ' · ' + dt(x.at) : ''}${x.reason ? ' · ' + x.reason : ''}</span></div>${x.from > todayIL() ? h`<span class="chip planned">עתידי</span>` : ''}</li>`)}</ul></details>` : ''}</div>
    <div class="card"><h3>השקעות</h3>${invs.length ? h`<ul class="list">${invs.map(i => h`<li><div class="main"><b class="${i.voided_at ? 'diff-from' : ''}">${dmy(i.date)} · ${i.partnerName} · ${ils(i.amount)}</b><span class="tiny muted">${i.dest === 'cash' ? 'לקופה' : 'נשאר אצל השותף'}${i.voided_at ? ' · בוטל: ' + i.void_reason : ''}</span></div>
      ${kebab([
        { icon: '✏️', label: 'תיקון', hide: !W() || !!i.voided_at, fn: () => investmentForm({ edit: i, onDone: refresh }) },
        { icon: '📜', label: 'היסטוריית שינויים', hide: !S.me?.isOwner, fn: () => historySheet('investment', i.id, 'היסטוריית ההשקעה') },
        { icon: '⛔', label: 'ביטול ההשקעה', hide: !W() || !!i.voided_at, danger: true, fn: () => voidRecord({ table: 'investments', id: i.id, what: 'השקעה', name: `${i.partnerName} · ${dmy(i.date)}`, amount: i.amount, effects: [`ההון של ${i.partnerName} בעסק יקטן בסכום הזה`, 'הכסף יוצא מהמקום שאליו הופקד'] }) },
      ], { label: 'פעולות על ההשקעה' })}</li>`)}</ul>` : h`<p class="muted small">אין השקעות שנרשמו בנפרד. השקעה דרך תשלום ישיר לספק מופיעה ברכישות.</p>`}</div>
    <div class="card"><h3>תשלומים לשותפים</h3>${pays.length ? h`<ul class="list">${pays.map(x => h`<li><div class="main"><b class="${x.voided_at ? 'diff-from' : ''}">${dmy(x.date)} · ${x.kindName} · ${x.partnerName} · ${ils(x.amount)}</b><span class="tiny muted">מ${x.sourceName}${x.voided_at ? ' · בוטל: ' + x.void_reason : ''}</span></div>
      ${kebab([
        { icon: '✏️', label: 'תיקון', hide: !W() || !!x.voided_at, fn: () => payoutCorrectForm(x) },
        { icon: '📜', label: 'היסטוריית שינויים', hide: !S.me?.isOwner, fn: () => historySheet('payout', x.id, 'היסטוריית התשלום') },
        { icon: '⛔', label: 'ביטול התשלום', hide: !W() || !!x.voided_at, danger: true, fn: () => voidRecord({ table: 'payouts', id: x.id, what: x.kindName, name: `${x.partnerName} · ${dmy(x.date)}`, amount: x.amount, effects: ['הכסף חוזר למקור שממנו שולם', `היתרה המגיעה ל${x.partnerName} תגדל בהתאם`] }) },
      ], { label: 'פעולות על התשלום' })}</li>`)}</ul>` : h`<p class="muted small">אין.</p>`}</div>
    <div class="card"><h3>העברות לקופה</h3>${trs.length ? h`<ul class="list">${trs.map(t => h`<li><div class="main"><b class="${t.voided_at ? 'diff-from' : ''}">${dmy(t.date)} · ${t.partnerName} → קופה · ${ils(t.amount)}</b>
      <span class="tiny muted">${t.note || ''}${t.replaces ? ' · מתקן העברה קודמת' : ''}${t.voided_at ? ' · בוטל: ' + t.void_reason : ''}</span></div>
      ${kebab([
        { icon: '✏️', label: 'תיקון', hide: !W() || !!t.voided_at, fn: () => transferCorrectForm(t) },
        { icon: '⛔', label: 'ביטול ההעברה', hide: !W() || !!t.voided_at, danger: true, fn: () => voidRecord({ table: 'transfers', id: t.id, what: 'העברה לקופה', name: `${t.partnerName} · ${dmy(t.date)}`, amount: t.amount, effects: [`הסכום יחזור להיות ״כספי העסק אצל ${t.partnerName}״`, 'הקופה תקטן בסכום הזה'] }) },
      ], { label: 'פעולות על ההעברה' })}</li>`)}</ul>` : h`<p class="muted small">אין העברות.</p>`}</div>`;
  $$('[data-drill]', main).forEach(b => b.onclick = () => drill(b.dataset.drill));
  $$('[data-go]', main).forEach(b => b.onclick = () => { location.hash = b.dataset.go; });
  import('./routing.js').then(m => $$('[data-acct]', main).forEach(el => m.partnerAccount(el, el.dataset.acct).catch(e => { el.innerHTML = h`<div class="err-box">${e.message}</div>`.s; })));
  const psum = () => { const t = $$('[data-pct]', main).reduce((a, i) => a + Number(i.value || 0), 0); const el = $('#psum', main); el.textContent = Math.round(t * 100) / 100 + '%'; el.classList.toggle('badsum', Math.abs(t - 100) > 1e-9); };
  $$('[data-pct]', main).forEach(i => i.oninput = psum); psum();
  if (W()) {
    $('#ni', main).onclick = () => investmentForm({ onDone: reload });
    $('#spct', main).onclick = async () => { try { await api('POST', '/api/partners/pcts', { pcts: Object.fromEntries($$('[data-pct]', main).map(i => [i.dataset.pct, i.value])), from: $('#pfrom', main).value, reason: $('#preason', main).value }); toast('האחוזים נשמרו'); refresh(); } catch (e) { toast(e.message, true); } };
    $$('[data-pay]', main).forEach(b => b.onclick = () => payoutForm({ kind: b.dataset.pay, partnerId: b.dataset.p, amount: Number(b.dataset.a) || undefined, onDone: reload }));
    $$('[data-tr]', main).forEach(b => b.onclick = () => transferForm({ partnerId: b.dataset.tr, max: Number(b.dataset.a), onDone: reload }));
    $$('[data-st]', main).forEach(b => b.onclick = () => { const x = settlement[Number(b.dataset.st)];
      if (x.to == null) transferForm({ partnerId: x.from, max: x.amount, onDone: reload });
      else payoutForm({ kind: x.kind, partnerId: x.to, amount: x.amount, source: x.from == null ? 'cash' : `held:${x.from}`, note: x.from == null ? '' : `העברה מ${x.fromName} ל${x.toName}`, onDone: reload }); });
    $$('[data-sa]', main).forEach(b => b.onclick = () => { const x = settlement[Number(b.dataset.sa)];
      payoutForm({ kind: 'capital_return', partnerId: x.alt.to, amount: x.alt.max, source: `held:${x.from}`, note: `החזר השקעה ל${x.alt.toName} מכספי העסק שאצל ${x.fromName}`, onDone: reload }); });
  }
}

// ---------- הוצאות ----------
export async function expensesView(main, q) {
  return expensesCenter(main, q, { periodBar, currentPeriod, W });
}

export { DAYS, dt, pname };

// שינוי שם מוצר (המחיר והסף נערכים ישירות בכרטיס)
function renameProduct(p) {
  const s = sheet('שינוי שם המוצר', h`${field('שם', raw(`<input id="nm" value="${String(p.name).replace(/"/g, '&quot;')}">`))}<p class="tiny muted">השם מתעדכן בכל הרכישות, המכירות והדוחות. הכמויות והעלויות לא משתנות.</p><button class="btn block good" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (k) => { await api('POST', '/api/products/' + p.id, { name: $('#nm', s.el).value }, { idem: k }); s.close(true); toast('שם המוצר עודכן'); refresh(); });
}

function renamePartner(p) {
  const s = sheet('שינוי שם השותף', h`${field('שם', raw(`<input id="nm" value="${String(p.name).replace(/"/g, '&quot;')}">`))}<p class="tiny muted">השם מתעדכן בכל המסכים והדוחות. הסכומים והאחוזים לא משתנים.</p><button class="btn block good" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (k) => { await api('POST', '/api/partners/' + p.id, { name: $('#nm', s.el).value }, { idem: k }); s.close(true); toast('שם השותף עודכן'); location.reload(); });
}

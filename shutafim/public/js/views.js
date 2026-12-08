// מסכים: בית, פירוט סכום, לקוחות וכרטיס לקוח, מלאי ורכישות, שותפים, הוצאות.
import { range, api, get, h, raw, $, $$, sheet, toast, S, ils, ilsT, n, dmy, dt, todayIL, addDays, addMonths, toAg, pname, STATUS, DAYS, bindSubmit, field } from './core.js';
import { saleForm, receiptForm, investmentForm, expenseForm, purchaseForm, transferForm, payoutForm, voidForm, saleEditForm, scheduleForm, returnForm, customerForm } from './forms.js';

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
  main.innerHTML = h`<div id="pb"></div>
    ${W() ? h`<div class="quick">
      <button data-q="sale"><span>🧾</span>מכירה חדשה</button><button data-q="receipt"><span>💵</span>קבלת תשלום</button>
      <button data-q="invest"><span>📥</span>הוספת השקעה</button><button data-q="expense"><span>📤</span>הוספת הוצאה</button>
      <button data-q="close"><span>📒</span>סגירת חשבון</button></div>` : h`<div class="note-box small">הרשאת צפייה בלבד. המנהל הראשי יכול להפוך אותך לאדמין משני.</div>`}
    <div id="dash"><p class="muted">טוען…</p></div>`;
  const reload = () => homeView(main);
  periodBar($('#pb', main), reload);
  $$('[data-q]', main).forEach(b => b.onclick = () => ({ sale: () => saleForm({}), receipt: () => receiptForm({ onDone: reload }), invest: () => investmentForm({ onDone: reload }), expense: () => expenseForm({ onDone: reload }), close: () => { location.hash = '#/close'; } })[b.dataset.q]());
  const p = currentPeriod();
  const d = await get('/api/dashboard?' + qs(p));
  const D = d.distributable;
  $('#dash', main).innerHTML = h`
    ${d.closingRecord ? h`<div class="note-box small">${d.closingRecord.status === 'closed' ? '🔒 החשבון לתקופה הזו נסגר' : '✏️ החשבון לתקופה הזו פתוח לתיקון'} · <a href="#/closing/${d.closingRecord.id}">לצפייה</a></div>` : ''}
    <div class="sec-title">כסף לחלוקה</div>
    <div class="tiles">
      ${tile('כסף זמין לחלוקה עכשיו', ils(D.amount), 'distributable', D.amount ? 'הנמוך מבין רווח שטרם הוקצה ומזומן פנוי' : D.why, 'hero')}
    </div>
    <div class="sec-title">מלאי</div>
    <div class="tiles three">
      ${tile('יחידות שנקנו', n(d.units.bought), 'units_bought', d.units.boughtPeriod ? `בתקופה: ${d.units.boughtPeriod}` : '')}
      ${tile('יחידות שנמכרו', n(d.units.sold), 'units_sold', d.units.soldPeriod ? `בתקופה: ${d.units.soldPeriod}` : '')}
      ${tile('נשארו במלאי', n(d.units.left), 'units_left', raw(`שווי ${ilsT(d.inventoryValue)}`))}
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
  $$('[data-drill]', main).forEach(b => b.onclick = () => drill(b.dataset.drill, p));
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
    <div class="search"><input id="q" placeholder="חיפוש לפי שם או טלפון" value="${sessionStorage.getItem('cq') || ''}"></div><div class="card" id="cl"><p class="muted">טוען…</p></div>`;
  const load = async () => {
    const q = $('#q', main).value; sessionStorage.setItem('cq', q);
    const rows = await get('/api/customers?q=' + encodeURIComponent(q));
    $('#cl', main).innerHTML = rows.length ? h`<ul class="list">${rows.map(c => h`<li class="click" data-c="${c.id}"><div class="main cust-row">
      <b>${c.name}</b><span class="end">${c.open ? h`<b class="${c.overdue ? 'bad' : 'warn'}">${ils(c.open)}</b>` : h`<span class="chip paid">שולם</span>`}</span>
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
  main.innerHTML = h`
    <div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/customers">→ לקוחות</a><h1 class="grow">${c.name}</h1>${wbtn(h`<button class="btn ghost sm" id="ec">עריכה</button>`)}</div>
    ${c.phone ? h`<p><a href="tel:${c.phone}" class="num">${c.phone}</a></p>` : ''}
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><span class="k">יחידות שקנה</span><span class="v">${n(c.units)}</span></div>
      <div class="tile"><span class="k">שווי הקניות</span><span class="v">${ils(c.value)}</span></div>
      <div class="tile"><span class="k">שילם בפועל</span><span class="v">${ils(c.paid)}</span></div>
      <div class="tile ${c.overdue ? 'bad' : c.open ? 'warn' : ''}"><span class="k">נשאר לתשלום</span><span class="v">${ils(c.open)}</span><span class="s">${c.nextDue ? 'תשלום הבא ' + dmy(c.nextDue) : ''}</span></div>
    </div>
    ${wbtn(h`<div class="row" style="margin-bottom:12px"><button class="btn grow" id="ns">＋ מכירה ללקוח</button><button class="btn sec grow" id="nr" ${c.open ? '' : raw('disabled')}>קבלת תשלום</button></div>`)}
    ${c.sales.slice().reverse().map(sl => h`<div class="card">
      <h3><span class="grow">${dmy(sl.date)} · ${sl.product} · ${sl.units} יח׳${sl.returnedQty ? h` <span class="chip void">הוחזרו ${sl.returnedQty}</span>` : ''}</span>${sl.open ? h`<span class="chip ${sl.overdue ? 'overdue' : 'planned'}">פתוח ${ils(sl.open)}</span>` : h`<span class="chip paid">שולם</span>`}</h3>
      <div class="calc">
        <div class="line"><span>${sl.qty} × ${ils(sl.unitPrice)}${sl.discount ? ` − הנחה ${ilsT(sl.discount)}` : ''}</span><b>${ils(sl.net)}</b></div>
        ${sl.value !== sl.net ? h`<div class="line"><span>אחרי החזרות</span><b>${ils(sl.value)}</b></div>` : ''}
        <div class="line"><span>שולם</span>${ils(sl.paid)}</div><div class="line"><span>נשאר</span>${ils(sl.open)}</div>
        <div class="line small muted"><span>עלות יחידה במועד המכירה ${ilsT(Math.round(sl.unitCost))} · רווח גולמי</span>${ils(sl.profit)}</div>
        <div class="line small muted"><span>מוכר: ${sl.seller} · ${sl.payMode === 'full' ? 'תשלום מלא' : sl.payMode === 'credit' ? `קרדיט ${sl.creditDays} ימים · לפירעון ${dmy(sl.dueDate)}` : 'קרדיט בתשלומים'}</span></div>
      </div>
      <table class="t"><thead><tr><th>מועד</th><th>סכום</th><th>שולם</th><th>מצב</th></tr></thead><tbody>
        ${sl.installments.map(i => h`<tr><td>${dmy(i.due_date)}${i.is_down ? h`<div class="tiny muted">${sl.payMode === 'full' ? 'תשלום מלא' : 'מקדמה'}</div>` : ''}</td><td>${ils(i.amount)}</td><td>${ils(i.paid)}</td><td><span class="chip ${i.status}">${STATUS[i.status]}</span></td></tr>`)}
      </tbody></table>
      ${sl.returns.length ? h`<p class="small warn">${sl.returns.map(r => `החזרה ${dmy(r.date)}: ${r.qty} יח׳, זיכוי ${ilsT(r.credit)}${r.refund ? `, הוחזר ללקוח ${ilsT(r.refund)}` : ''} (${r.reason})`).join(' · ')}</p>` : ''}
      ${wbtn(h`<div class="row" style="margin-top:8px">${sl.units ? h`<button class="btn sm sec" data-ed="${sl.id}">תיקון</button><button class="btn sm sec" data-sc="${sl.id}">לוח תשלומים</button><button class="btn sm sec" data-rt="${sl.id}">החזרה / ביטול</button>` : ''}</div>`)}
    </div>`)}
    <div class="card"><h3>תקבולים</h3>${c.receipts.length ? h`<ul class="list">${c.receipts.map(r => h`<li><div class="main"><b class="${r.voided_at ? 'diff-from' : ''}">${dmy(r.date)} · ${ils(r.amount)} · ${r.method}</b>
      <span class="tiny muted">קיבל: ${r.receivedByName} · ${r.dest === 'held' ? 'הכסף אצל השותף' : 'בקופה'}${r.voided_at ? ` · בוטל: ${r.void_reason}` : ''}${r.allocations.length ? ' · כיסה: ' + r.allocations.map(a => `${dmy(a.due_date)} ${ilsT(a.amount)}`).join(', ') : ''}</span>
      ${r.attachment ? h`<a class="tiny" href="/api/files/${r.attachment}" target="_blank">אסמכתה</a>` : ''}</div>
      ${!r.voided_at && W() ? h`<button class="btn ghost sm" data-vr="${r.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין תקבולים.</p>`}</div>`;
  const sale = (sid) => c.sales.find(x => x.id === Number(sid));
  if (W()) {
    $('#ec', main).onclick = () => customerForm(c, reload);
    $('#ns', main).onclick = () => saleForm({ customerId: c.id, onDone: reload });
    $('#nr', main).onclick = () => receiptForm({ customerId: c.id, onDone: reload });
    $$('[data-ed]', main).forEach(b => b.onclick = () => saleEditForm(sale(b.dataset.ed), reload));
    $$('[data-sc]', main).forEach(b => b.onclick = () => scheduleForm(sale(b.dataset.sc), reload));
    $$('[data-rt]', main).forEach(b => b.onclick = () => returnForm(sale(b.dataset.rt), reload));
    $$('[data-vr]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול תקבול', url: `/api/void/receipts/${b.dataset.vr}`, onDone: reload }));
  }
}

// ---------- מלאי ורכישות ----------
export async function stockView(main) {
  const [products, purchases] = await Promise.all([get('/api/products'), get('/api/purchases')]);
  const reload = () => stockView(main);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">מלאי ורכישות</h1>${wbtn(h`<button class="btn sm" id="np">＋ רכישת מלאי</button>`)}</div>
    ${products.map(p => h`<div class="card"><h3><span class="grow">${p.name}</span></h3>
      <div class="tiles three">
        <div class="tile"><span class="k">נקנו</span><span class="v">${n(p.bought)}</span></div><div class="tile"><span class="k">נמכרו</span><span class="v">${n(p.sold)}</span></div><div class="tile"><span class="k">במלאי</span><span class="v">${n(p.qty)}</span></div>
        <div class="tile"><span class="k">עלות ממוצעת משוקללת</span><span class="v">${ils(Math.round(p.avgCost))}</span></div><div class="tile"><span class="k">שווי המלאי</span><span class="v">${ils(p.value)}</span></div>
        <div class="tile"><span class="k">צפי רווח גולמי</span><span class="v" id="fc${p.id}">${ils(p.forecast)}</span></div>
      </div>
      <div class="row" style="margin-top:10px"><label class="f grow" style="margin:0"><span>מחיר מכירה מתוכנן ליחידה</span><input data-pp="${p.id}" inputmode="decimal" value="${p.plannedPrice / 100}" ${W() ? '' : raw('disabled')}></label>${wbtn(h`<button class="btn sm" data-sp="${p.id}" style="margin-top:20px">שמירה</button>`)}</div>
      <div class="hint">התחזית מתעדכנת מיד: כמות שנותרה × (מחיר מתוכנן − עלות ממוצעת)</div></div>`)}
    ${wbtn(h`<button class="btn ghost sm" id="nprod">＋ מוצר נוסף</button>`)}
    <div class="card"><h3>רכישות</h3>${purchases.length ? h`<ul class="list">${purchases.map(x => h`<li><div class="main"><b class="${x.voided_at ? 'diff-from' : ''}">${dmy(x.date)} · ${x.qty} יח׳ × ${ils(x.unit_cost)}${x.extra_cost ? h` + ${ils(x.extra_cost)}` : ''} = ${ils(x.total)}</b>
      <span class="tiny muted">${x.product} · ${x.funding.map(f => f.source === 'partner' ? `${f.partnerName} מכיסו ${ilsT(f.amount)}` : f.source === 'held' ? `מכספי עסק אצל ${f.partnerName} ${ilsT(f.amount)}` : `מהקופה ${ilsT(f.amount)}`).join(' · ')}${x.voided_at ? ' · בוטל: ' + x.void_reason : ''}</span></div>
      ${!x.voided_at && W() ? h`<button class="btn ghost sm" data-vp="${x.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין רכישות עדיין.</p>`}</div>`;
  $$('[data-pp]', main).forEach(inp => inp.oninput = () => { const p = products.find(x => x.id === Number(inp.dataset.pp)); $('#fc' + p.id, main).innerHTML = ils(Math.round(p.qty * (toAg(inp.value) - p.avgCost))); });
  if (W()) {
    $('#np', main).onclick = () => purchaseForm({ onDone: reload });
    $$('[data-sp]', main).forEach(b => b.onclick = async () => { try { await api('POST', '/api/products/' + b.dataset.sp, { plannedPrice: $(`[data-pp="${b.dataset.sp}"]`, main).value }); toast('נשמר'); reload(); } catch (e) { toast(e.message, true); } });
    $$('[data-vp]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול רכישה', url: `/api/purchases/${b.dataset.vp}/void`, onDone: reload }));
    $('#nprod', main).onclick = () => { const s = sheet('מוצר נוסף', h`${field('שם', raw('<input id="nm">'))}${field('מחיר מכירה מתוכנן', raw('<input id="pp" inputmode="decimal">'))}<button class="btn block" id="sv">שמירה</button>`); bindSubmit(s.el, '#sv', async (k) => { await api('POST', '/api/products', { name: $('#nm', s.el).value, plannedPrice: $('#pp', s.el).value }, { idem: k }); s.close(true); reload(); }); };
  }
}

// ---------- שותפים ----------
export async function partnersView(main) {
  const [parts, invs, pays] = await Promise.all([get('/api/partners'), get('/api/investments'), get('/api/payouts')]);
  const reload = () => partnersView(main);
  const line = (label, v, key, cls = '') => h`<div class="line ${cls}" data-drill="${key}" style="cursor:pointer"><span>${label}</span>${ils(v)}</div>`;
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">שותפים</h1>${wbtn(h`<button class="btn sm" id="ni">＋ השקעה</button>`)}</div>
    ${parts.map(p => h`<div class="card"><h2><span class="grow">${p.name}</span><span class="chip">${p.investPct}% מההשקעה</span><span class="chip planned">${p.profitPct}% מהרווח</span></h2>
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
      ${wbtn(h`<div class="row">${p.expenseDue > 0 ? h`<button class="btn sm sec" data-pay="reimburse" data-p="${p.id}" data-a="${p.expenseDue}">החזר הוצאה</button>` : ''}
        ${p.capital > 0 ? h`<button class="btn sm sec" data-pay="capital_return" data-p="${p.id}">החזר השקעה</button>` : ''}
        ${p.profitDue > 0 ? h`<button class="btn sm sec" data-pay="withdrawal" data-p="${p.id}" data-a="${p.profitDue}">משיכת רווח</button>` : ''}
        ${p.held > 0 ? h`<button class="btn sm sec" data-tr="${p.id}" data-a="${p.held}">העברה לקופה</button>` : ''}</div>`)}
    </div>`)}
    <div class="card"><h3>אחוזי חלוקת רווחים (ברירת מחדל לכל סגירה)</h3>
      <p class="small muted">נפרד מאחוז ההשקעה. אפשר לשנות גם בכל סגירה בנפרד.</p>
      ${parts.map(p => h`<div class="row" style="margin-bottom:6px"><span class="grow">${p.name}</span><input data-pct="${p.id}" inputmode="decimal" value="${p.profitPct}" style="width:90px" ${W() ? '' : raw('disabled')}> %</div>`)}
      <div class="row"><span class="grow">סה״כ</span><span class="pct-sum" id="psum"></span></div>
      ${wbtn(h`<button class="btn sm" id="spct" style="margin-top:8px">שמירת האחוזים</button>`)}</div>
    <div class="card"><h3>השקעות</h3>${invs.length ? h`<ul class="list">${invs.map(i => h`<li><div class="main"><b class="${i.voided_at ? 'diff-from' : ''}">${dmy(i.date)} · ${i.partnerName} · ${ils(i.amount)}</b><span class="tiny muted">${i.dest === 'cash' ? 'לקופה' : 'נשאר אצל השותף'}${i.voided_at ? ' · בוטל: ' + i.void_reason : ''}</span></div>
      ${!i.voided_at && W() ? h`<button class="btn ghost sm" data-ei="${i.id}">תיקון</button><button class="btn ghost sm" data-vi="${i.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין השקעות שנרשמו בנפרד. השקעה דרך תשלום ישיר לספק מופיעה ברכישות.</p>`}</div>
    <div class="card"><h3>תשלומים לשותפים</h3>${pays.length ? h`<ul class="list">${pays.map(x => h`<li><div class="main"><b class="${x.voided_at ? 'diff-from' : ''}">${dmy(x.date)} · ${x.kindName} · ${x.partnerName} · ${ils(x.amount)}</b><span class="tiny muted">מ${x.sourceName}${x.voided_at ? ' · בוטל: ' + x.void_reason : ''}</span></div>
      ${!x.voided_at && W() ? h`<button class="btn ghost sm" data-vy="${x.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין.</p>`}</div>`;
  $$('[data-drill]', main).forEach(b => b.onclick = () => drill(b.dataset.drill));
  const psum = () => { const t = $$('[data-pct]', main).reduce((a, i) => a + Number(i.value || 0), 0); const el = $('#psum', main); el.textContent = Math.round(t * 100) / 100 + '%'; el.classList.toggle('badsum', Math.abs(t - 100) > 1e-9); };
  $$('[data-pct]', main).forEach(i => i.oninput = psum); psum();
  if (W()) {
    $('#ni', main).onclick = () => investmentForm({ onDone: reload });
    $('#spct', main).onclick = async () => { try { await api('POST', '/api/partners/pcts', { pcts: Object.fromEntries($$('[data-pct]', main).map(i => [i.dataset.pct, i.value])) }); toast('האחוזים נשמרו'); reload(); } catch (e) { toast(e.message, true); } };
    $$('[data-pay]', main).forEach(b => b.onclick = () => payoutForm({ kind: b.dataset.pay, partnerId: b.dataset.p, amount: Number(b.dataset.a) || undefined, onDone: reload }));
    $$('[data-tr]', main).forEach(b => b.onclick = () => transferForm({ partnerId: b.dataset.tr, max: Number(b.dataset.a), onDone: reload }));
    $$('[data-ei]', main).forEach(b => b.onclick = () => investmentForm({ edit: invs.find(i => i.id === Number(b.dataset.ei)), onDone: reload }));
    $$('[data-vi]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול השקעה', url: `/api/void/investments/${b.dataset.vi}`, onDone: reload }));
    $$('[data-vy]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול תשלום לשותף', url: `/api/void/payouts/${b.dataset.vy}`, onDone: reload }));
  }
}

// ---------- הוצאות ----------
export async function expensesView(main, q) {
  const p = currentPeriod();
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">הוצאות</h1>${wbtn(h`<button class="btn sm" id="ne">＋ הוצאה</button>`)}</div><div id="pb"></div><div class="card" id="el"><p class="muted">טוען…</p></div>`;
  const reload = () => expensesView(main, q);
  periodBar($('#pb', main), reload);
  const rows = await get(`/api/expenses?${qs(p)}`);
  const focus = Number(q.get('id'));
  const tot = rows.filter(r => !r.voided_at).reduce((a, r) => a + r.amount, 0);
  $('#el', main).innerHTML = h`<div class="calc"><div class="line tot"><span>סה״כ הוצאות בתקופה</span>${ils(tot)}</div></div>
    ${rows.length ? h`<ul class="list">${rows.map(e => h`<li style="${e.id === focus ? 'background:#fff8e6' : ''}"><div class="main"><b class="${e.voided_at ? 'diff-from' : ''}">${dmy(e.date)} · ${e.category} · ${ils(e.amount)}</b>
      <span class="tiny muted">${e.description || ''} · ${e.sourceName}${e.version > 1 ? ` · נערך (${e.version - 1})` : ''}${e.voided_at ? ' · בוטל: ' + e.void_reason : ''}</span>
      ${e.attachment ? h`<a class="tiny" href="/api/files/${e.attachment}" target="_blank">אסמכתה</a>` : ''}</div>
      ${!e.voided_at && W() ? h`<button class="btn ghost sm" data-ee="${e.id}">עריכה</button><button class="btn ghost sm" data-ve="${e.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין הוצאות בתקופה.</p>`}`;
  if (W()) {
    $('#ne', main).onclick = () => expenseForm({ onDone: reload });
    $$('[data-ee]', main).forEach(b => b.onclick = () => expenseForm({ edit: rows.find(r => r.id === Number(b.dataset.ee)), onDone: reload }));
    $$('[data-ve]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול הוצאה', url: `/api/void/expenses/${b.dataset.ve}`, onDone: reload }));
  }
}

export { DAYS, dt, pname };

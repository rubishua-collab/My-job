// טפסי הפעולות: מכירה, קבלת תשלום, השקעה, הוצאה, רכישת מלאי, העברה לקופה, תשלום לשותף, תיקונים וביטולים.
import { api, h, raw, $, $$, sheet, toast, field, bindSubmit, partnerOptions, fileField, uploadFrom, S, ils, ilsT, dmy, todayIL, addDays, addMonths, daysBetween, toAg, pname, STATUS, get, confirmAction, supervised } from './core.js';
import { expenseForm as expenseSheet, profitBlock, srcLabel, chargeOf, amountOf } from './expenses.js';

const dateIn = (id, v = todayIL()) => raw(`<input id="${id}" type="date" value="${v}">`);
const money = (id, v = '', ph = '0') => raw(`<input id="${id}" inputmode="decimal" value="${v}" placeholder="${ph}">`);
const methodSel = (id, v = 'מזומן') => raw(`<select id="${id}">${S.meta.methods.map(m => `<option ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>`);
const myPid = () => S.me?.partnerId || S.partners[0]?.id;
const destSel = (id) => raw(`<select id="${id}"><option value="cash">הופקד בקופת העסק</option><option value="held">נשאר אצל השותף שקיבל (כספי העסק אצלו)</option></select>`);
const escA = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// מי קיבל את הכסף מהלקוח: שותף, עובד או גורם אחר
const collectorSel = (id, pid) => raw(`<select id="${id}">${S.partners.map(p => `<option value="p:${p.id}" ${Number(pid) === p.id ? 'selected' : ''}>${escA(p.name)}</option>`).join('')}${(S.meta.holders || []).map(x => `<option value="h:${x.id}">${escA(x.name)} (${x.kind === 'other' ? 'גורם אחר' : 'עובד'})</option>`).join('')}</select>`);
// איפה הכסף נמצא עכשיו (בפועל)
const whereSel = (id) => raw(`<select id="${id}"><option value="cash">הופקד בקופת העסק</option><option value="with">עדיין אצל מי שקיבל</option><option value="bank">הופקד לחשבון הבנק של העסק</option>${S.partners.map(p => `<option value="held:${p.id}">הועבר ל${escA(p.name)}</option>`).join('')}${(S.meta.holders || []).map(x => `<option value="hold:${x.id}">הועבר ל${escA(x.name)}</option>`).join('')}</select>`);
const srcSel = (id, extra = '') => raw(`<select id="${id}"><option value="cash">קופת העסק</option>${S.partners.map(p => `<option value="held:${p.id}">כספי העסק אצל ${p.name.replace(/</g, '')}</option>`).join('')}${extra}</select>`);
const v = (root, id) => $('#' + id, root)?.value;

// ---------- מכירה חדשה ----------
export async function saleForm({ customerId, onDone, preset } = {}) {
  const [customers, products, locs] = await Promise.all([get('/api/customers'), get('/api/products'), get('/api/locations')]);
  const p0 = products[0];
  const s = sheet('מכירה חדשה', h`
    ${customerId ? h`<p><b>${customers.find(c => c.id === customerId)?.name}</b></p>` : h`
      ${field('לקוח', raw(`<select id="cu"><option value="">＋ לקוח חדש</option>${customers.map(c => `<option value="${c.id}">${c.name.replace(/</g, '')}${c.phone ? ' · ' + c.phone : ''}</option>`).join('')}</select>`))}
      <div id="newc" class="grid2">${field('שם הלקוח', raw('<input id="cn">'))}${field('טלפון', raw('<input id="cp" type="tel">'))}</div>`}
    <div class="grid2">
      ${field('תאריך', dateIn('dt'))}
      ${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}">${p.name.replace(/</g, '')} (${p.qty} במלאי)</option>`).join('')}</select>`))}
      ${field('כמות', raw('<input id="qt" inputmode="numeric" placeholder="0">'))}
      ${field('מחיר בפועל ליחידה', money('up', p0 ? p0.plannedPrice / 100 : ''))}
      ${field('הנחה (₪, לא חובה)', money('ds'))}
      ${field('השותף שביצע את המכירה', raw(`<select id="sl">${partnerOptions(myPid()).join('')}</select>`))}
    </div>
    ${field('מאיפה נמסרה הסחורה', raw(`<select id="fl">${locOptions(locs, locOf(locs, myPid()))}</select>`))}
    <div id="lots"></div>
    <div class="exp-box"><div class="row" style="align-items:center"><b class="grow">הוצאות לעסקה <span class="tiny muted">(לא חובה)</span></b><button type="button" class="btn sm" id="xadd">➕ הוספת הוצאה</button></div><ul class="list exp-draft" id="xl"></ul></div>
    <div id="dlv"></div>
    <div class="calc" id="calc"></div>
    <h3>צורת תשלום</h3>
    <div class="seg wide" id="pm" style="margin:8px 0 12px"><button data-v="full" class="on">תשלום מלא עכשיו</button><button data-v="credit">קרדיט בתשלום אחד</button><button data-v="installments">קרדיט בתשלומים</button></div>
    <div id="pmb"></div>
    ${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירת המכירה</button>`);
  const R = s.el;
  let mode = 'full', rows = [], xs = [];
  const net = () => (Number(v(R, 'qt')) || 0) * toAg(v(R, 'up')) - toAg(v(R, 'ds'));
  const prod = () => products.find(p => p.id === Number(v(R, 'pr')));
  const calc = () => {
    const q = Number(v(R, 'qt')) || 0, p = prod(), N = net(), cost = Math.round(q * (p?.avgCost || 0));
    const chg = xs.reduce((a, x) => a + chargeOf(x), 0);
    $('#calc', R).innerHTML = h`<div class="line small muted"><span>${q} × ${ils(toAg(v(R, 'up')))}${toAg(v(R, 'ds')) ? ` − הנחה ${ilsT(toAg(v(R, 'ds')))}` : ''}</span>${ils(q * toAg(v(R, 'up')))}</div>
      ${profitBlock({ price: N, cost, list: xs })}
      <div class="line small muted"><span>עלות ממוצעת במלאי: ${ils(Math.round(p?.avgCost || 0))} ליחידה · פנימי, לא מוצג ללקוח</span><span></span></div>
      ${chg ? h`<div class="line"><span>הלקוח ישלם סה״כ (כולל חיובים)</span><b>${ils(N + chg)}</b></div>` : ''}
      ${p && q > p.qty ? h`<div class="err-box">יש במלאי רק ${p.qty} יחידות</div>` : ''}`;
    if (mode === 'installments') schedSum();
    lp && lp.redraw();
  };
  // הוצאות בטיוטה: נשמרות יחד עם המכירה, באותה פעולה
  const drawX = () => {
    $('#xl', R).innerHTML = xs.map((x, i) => h`<li><div class="main"><div class="row"><b class="grow">${x.category}</b><b class="num">${ils(amountOf(x))}</b></div>
      <span class="tiny muted">${srcLabel(x)}${x.payee ? ' · שולם ל' + x.payee : ''}${chargeOf(x) ? ` · הלקוח ${ilsT(chargeOf(x))}` : ''}</span></div>
      <div class="exp-act">${x.attachment ? h`<a class="icon-btn" href="/api/files/${x.attachment}" target="_blank" aria-label="צפייה באסמכתה">📎</a>` : ''}<button type="button" class="icon-btn" data-xi="${i}" aria-label="עריכה">✏️</button><button type="button" class="icon-btn" data-xd="${i}" aria-label="מחיקה">🗑️</button></div></li>`).join('');
    $$('[data-xi]', R).forEach(b => b.onclick = () => { const i = Number(b.dataset.xi); expenseSheet({ draft: xs[i], onDraft: (d) => { xs[i] = d; drawX(); calc(); } }); });
    $$('[data-xd]', R).forEach(b => b.onclick = async () => { const i = Number(b.dataset.xd);
      const ok = await confirmAction({ title: 'מחיקת הוצאה', what: 'הוצאה', name: xs[i].category, amount: amountOf(xs[i]), needReason: false, effects: ['ההוצאה תוסר מהעסקה והרווח יתעדכן'] });
      if (ok !== null) { xs.splice(i, 1); drawX(); calc(); } });
  };
  $('#xadd', R).onclick = () => expenseSheet({ onDraft: (d) => { xs.push(d); drawX(); calc(); } });
  let flTouched = false;
  const lp = lotPicker($('#lots', R), { getProduct: () => v(R, 'pr'), getLoc: () => v(R, 'fl'), getQty: () => Number(v(R, 'qt')) || 0 });
  $('#fl', R).onchange = () => { flTouched = true; lp.reload(); };
  $('#sl', R).onchange = () => { if (!flTouched) { $('#fl', R).value = locOf(locs, v(R, 'sl')) || $('#fl', R).value; lp.reload(); } };
  const payFields = (pre) => h`<div class="grid2">${field('אמצעי תשלום', methodSel(pre + 'm'))}${field('מי קיבל את הכסף', collectorSel(pre + 'r', v(R, 'sl') || myPid()))}</div>${field('איפה הכסף עכשיו', whereSel(pre + 'd'))}`;
  const renderMode = () => {
    const el = $('#pmb', R);
    if (mode === 'full') el.innerHTML = h`${payFields('f')}<div class="note-box small">יירשם תקבול מלא והעסקה תיסגר.</div>`;
    else if (mode === 'credit') {
      el.innerHTML = h`<div class="grid2">${field('לכמה ימים הקרדיט', raw('<input id="cd" inputmode="numeric" value="30">'))}${field('או תאריך פירעון', dateIn('cdd', addDays(v(R, 'dt') || todayIL(), 30)))}</div><div class="calc" id="cdi"></div>`;
      const sync = (from) => {
        const d = v(R, 'dt');
        if (from === 'days') $('#cdd', R).value = addDays(d, Number(v(R, 'cd')) || 0); else $('#cd', R).value = daysBetween(d, v(R, 'cdd'));
        $('#cdi', R).innerHTML = h`<div class="line"><span>משך הקרדיט</span><b>${v(R, 'cd')} ימים</b></div><div class="line"><span>הלקוח אמור לשלם בתאריך</span><b>${dmy(v(R, 'cdd'))}</b></div>`;
      };
      $('#cd', R).oninput = () => sync('days'); $('#cdd', R).onchange = () => sync('date'); sync('days');
    } else {
      el.innerHTML = h`<div class="grid2">${field('מקדמה ששולמה (לא חובה)', money('dn'))}${field('מספר תשלומים', raw('<input id="ic" inputmode="numeric" value="2">'))}
        ${field('תדירות', raw('<select id="fq"><option value="month">חודשי</option><option value="biweek">כל שבועיים</option><option value="week">שבועי</option></select>'))}${field('מועד תשלום ראשון', dateIn('fd', addMonths(v(R, 'dt') || todayIL(), 1)))}</div>
        <div id="dnf"></div>
        <button class="btn sec sm" id="gen">יצירת לוח תשלומים</button>
        <table class="t" style="margin-top:8px"><thead><tr><th>#</th><th>תאריך</th><th>סכום</th><th></th></tr></thead><tbody id="sch"></tbody></table>
        <button class="btn ghost sm" id="addr">＋ הוספת תשלום</button><div class="calc" id="ssum"></div>`;
      const dnf = () => { $('#dnf', R).innerHTML = toAg(v(R, 'dn')) > 0 ? payFields('d').s : ''; };
      $('#dn', R).oninput = () => { dnf(); schedSum(); }; dnf();
      $('#gen', R).onclick = gen; $('#addr', R).onclick = () => { rows.push({ due: rows.at(-1)?.due || todayIL(), amount: 0 }); drawRows(); };
      ['ic', 'fq', 'fd'].forEach(id => $('#' + id, R).onchange = gen);
      gen();
    }
  };
  function gen() {
    const N = net() - toAg(v(R, 'dn')), k = Math.max(1, Number(v(R, 'ic')) || 1), first = v(R, 'fd'), fq = v(R, 'fq');
    const base = Math.floor(N / k / 100) * 100;
    rows = Array.from({ length: k }, (_, i) => ({ due: fq === 'week' ? addDays(first, 7 * i) : fq === 'biweek' ? addDays(first, 14 * i) : addMonths(first, i), amount: i === k - 1 ? N - base * (k - 1) : base }));
    drawRows();
  }
  function drawRows() {
    $('#sch', R).innerHTML = rows.map((r, i) => h`<tr><td>${i + 1}</td><td><input type="date" data-i="${i}" data-k="due" value="${r.due}"></td><td><input inputmode="decimal" data-i="${i}" data-k="amount" value="${r.amount / 100}"></td><td><button class="btn ghost sm" data-del="${i}">✕</button></td></tr>`).join('');
    $$('#sch input', R).forEach(inp => inp.oninput = () => { const r = rows[inp.dataset.i]; if (inp.dataset.k === 'due') r.due = inp.value; else r.amount = toAg(inp.value); schedSum(); });
    $$('#sch [data-del]', R).forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.del), 1); drawRows(); });
    schedSum();
  }
  function schedSum() {
    const el = $('#ssum', R); if (!el) return;
    const sum = rows.reduce((a, r) => a + r.amount, 0), dn = toAg(v(R, 'dn')), N = net();
    el.innerHTML = h`<div class="line"><span>מקדמה</span>${ils(dn)}</div><div class="line"><span>סכום התשלומים</span>${ils(sum)}</div>
      <div class="line tot"><span>סה״כ מול מחיר העסקה (${ils(N)})</span><span class="${sum + dn === N ? 'good' : 'bad'}">${sum + dn === N ? '✓ תואם' : 'הפרש ' + ilsT(N - sum - dn)}</span></div>`;
  }
  $$('#pm button', R).forEach(b => b.onclick = () => { mode = b.dataset.v; $$('#pm button', R).forEach(x => x.classList.toggle('on', x === b)); renderMode(); calc(); });
  ['qt', 'up', 'ds', 'pr'].forEach(id => $('#' + id, R).oninput = calc);
  $('#pr', R).onchange = () => { const p = prod(); if (p) $('#up', R).value = p.plannedPrice / 100; calc(); lp.reload(); };
  // שכפול: פרטי העסקה הקודמת כנקודת התחלה (אפשר לשנות לפני השמירה)
  if (preset) { if (preset.productId) { $('#pr', R).value = preset.productId; $('#pr', R).onchange(); } if (preset.qty) $('#qt', R).value = preset.qty; if (preset.unitPrice) $('#up', R).value = preset.unitPrice; calc(); lp.reload(); }
  if (!customerId) $('#cu', R).onchange = () => $('#newc', R).classList.toggle('hidden', !!v(R, 'cu'));
  renderMode(); calc();
  // משלוח וגבייה (לא חובה): שליח, השותף שמנהל, עלות המשלוח, כמה הלקוח מסר לשליח
  let dl = null;
  import('./delivery.js').then(async m => { dl = await m.deliveryFields($('#dlv', R), { getOpen: () => net() + xs.reduce((a, x) => a + chargeOf(x), 0) }); })
    .catch(e => { $('#dlv', R).innerHTML = h`<div class="err-box small">${e.message}</div>`.s; });
  bindSubmit(R, '#sv', async (key) => {
    const delivery = dl ? dl.get() : null;
    if (delivery && toAg(delivery.collected) > 0 && mode === 'full') throw new Error('כשהלקוח משלם לשליח, בחר צורת תשלום ״קרדיט״: הגבייה תירשם דרך המשלוח, פעם אחת.');
    const b = { productId: v(R, 'pr'), date: v(R, 'dt'), qty: v(R, 'qt'), unitPrice: v(R, 'up'), discount: v(R, 'ds'), sellerId: v(R, 'sl'), fromLoc: v(R, 'fl'), lots: lp.lots(), payMode: mode, note: v(R, 'nt'),
      expenses: xs.map(x => ({ ...x, date: x.date || v(R, 'dt') })) };
    if (customerId) b.customerId = customerId; else if (v(R, 'cu')) b.customerId = v(R, 'cu'); else b.newCustomer = { name: v(R, 'cn'), phone: v(R, 'cp') };
    if (mode === 'full') b.payment = { method: v(R, 'fm'), collector: v(R, 'fr'), destAcc: v(R, 'fd') };
    if (mode === 'credit') b.dueDate = v(R, 'cdd');
    if (mode === 'installments') { b.down = { amount: v(R, 'dn'), method: v(R, 'dm'), collector: v(R, 'dr'), destAcc: v(R, 'dd') }; b.schedule = rows.map(r => ({ due: r.due, amount: r.amount / 100 })); }
    if (delivery) b.delivery = { ...delivery, date: v(R, 'dt') };
    const out = await api('POST', '/api/sales', b, { idem: key });
    s.close(true); toast(out.deliveryId ? 'המכירה והמשלוח נשמרו' : 'המכירה נשמרה'); if (out.deliveryId && !onDone) { location.hash = `#/sale/${out.id}`; return; } onDone ? onDone(out) : (location.hash = `#/customer/${out.customerId}`);
  });
}

// ---------- קבלת תשלום ----------
export async function receiptForm({ customerId, onDone } = {}) {
  const customers = await get('/api/customers');
  const withDebt = customers.filter(c => c.open > 0);
  const now = new Date().toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
  const s = sheet('קבלת תשלום', h`
    <p class="tiny muted">קבלה מופקת רק על כסף שהתקבל בפועל. תשלום מתוכנן נשאר ממתין בלוח התשלומים.</p>
    ${field('לקוח', raw(`<select id="cu">${(customerId ? customers.filter(c => c.id === Number(customerId)) : withDebt).map(c => `<option value="${c.id}">${c.name.replace(/</g, '')} · חוב ${ilsT(c.open)}</option>`).join('') || '<option value="">אין לקוחות עם חוב פתוח</option>'}</select>`))}
    <div id="pend"></div>
    <div class="grid2">${field('סכום שהתקבל', money('am'))}${field('תאריך התשלום', dateIn('dt'))}
    ${field('שעה', raw(`<input id="tm" type="time" value="${now}">`))}${field('אמצעי תשלום', methodSel('mt'))}
    ${field('מי קיבל את הכסף מהלקוח', collectorSel('rb', myPid()))}${field('איפה הכסף עכשיו', whereSel('ds'))}</div>
    <div class="hint" id="ptype"></div>
    <div id="route"></div>
    <h3>איזה חוב התשלום מכסה</h3>
    <div class="seg wide" id="am2" style="margin:8px 0"><button class="on" data-v="auto">אוטומטי — מהמוקדם למאוחר</button><button data-v="manual">בחירה ידנית</button></div>
    <div id="inst"></div>
    <div id="exps"></div>
    ${fileField('att')}
    ${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv" ${S.settings?.receiptsDirect !== false ? raw('data-direct="1"') : ''}>שמירה והפקת קבלה</button>`);
  const R = s.el; let alloc = 'auto', open = [], cu = null, ed = null;
  // ניתוב הכסף: איפה הכסף עכשיו ולאן הוא מיועד
  const srcNow = () => { const d = v(R, 'ds'), col = v(R, 'rb') || ''; if (d !== 'with') return d; return col.startsWith('p:') ? `held:${col.slice(2)}` : `hold:${col.slice(2)}`; };
  import('./routing.js').then(async m => { ed = await m.routingEditor($('#route', R), { getAmount: () => toAg(v(R, 'am')), getSrc: srcNow }); }).catch(e => { $('#route', R).innerHTML = h`<div class="err-box small">${e.message}</div>`.s; });
  let rt = null; const reroute = () => { clearTimeout(rt); rt = setTimeout(() => ed?.refresh(), 400); };
  $('#rb', R).addEventListener('change', reroute); $('#ds', R).addEventListener('change', reroute);
  const load = async () => {
    const id = v(R, 'cu'); if (!id) return;
    cu = await get('/api/customers/' + id);
    open = cu.sales.flatMap(sl => sl.installments.filter(i => i.open > 0).map(i => ({ ...i, saleDate: sl.date, qty: sl.units })));
    $('#pend', R).innerHTML = cu.pending?.collect ? h`<div class="note-box small">חוב רשום ${ils(cu.open)} · גבייה ממתינה לאישור ${ils(cu.pending.collect)}</div>`.s : '';
    drawInst(); drawExp(); ptype();
  };
  // תשלום מלא / חלקי — לפי היתרה הפתוחה של הלקוח
  const ptype = () => { const tot = open.reduce((a, i) => a + i.open, 0), a = toAg(v(R, 'am')); $('#ptype', R).textContent = !a ? '' : a > tot ? `הסכום גדול מהחוב (${ilsT(tot)})` : a === tot ? `תשלום מלא — החוב ייסגר` : `תשלום חלקי — יישאר חוב של ${ilsT(tot - a)}`; };
  $('#am', R).oninput = () => { ptype(); reroute(); };
  const drawInst = () => {
    $('#inst', R).innerHTML = h`<table class="t"><thead><tr><th>עסקה</th><th>מועד</th><th>יתרה</th><th>${alloc === 'manual' ? 'סכום לכיסוי' : 'מצב'}</th></tr></thead><tbody>
      ${open.map(i => h`<tr><td class="small">${dmy(i.saleDate)} · ${i.qty} יח׳</td><td>${dmy(i.due_date)}</td><td>${ils(i.open)}</td>
      <td>${alloc === 'manual' ? raw(`<input inputmode="decimal" data-inst="${i.id}" placeholder="0">`) : h`<span class="chip ${i.status}">${STATUS[i.status]}</span>`}</td></tr>`)}</tbody></table>
      <div class="hint">סה״כ חוב פתוח: ${ils(open.reduce((a, i) => a + i.open, 0))}</div>`;
  };
  // הוצאות העסקה (שליח וכו׳) — נרשמות פעם אחת לעסקה, לא לכל תשלום
  const drawExp = () => {
    const sales = cu.sales.filter(sl => sl.open > 0 || sl.directExpenses.length);
    $('#exps', R).innerHTML = sales.length ? h`<details class="card" style="margin-top:8px"><summary class="small">הוצאות העסקה (פנימי · לא מופיע בקבלה)</summary>
      ${sales.map(sl => h`<div style="margin:6px 0"><b class="small">${dmy(sl.date)} · ${sl.units} יח׳</b>
        ${sl.directExpenses.map(e => h`<div class="tiny">${expLine(e)}</div>`)}
        <button class="btn ghost sm" data-xs="${sl.id}">＋ הוצאה לעסקה</button></div>`)}</details>`.s : '';
    $$('[data-xs]', R).forEach(b => b.onclick = () => { const sl = cu.sales.find(x => x.id === Number(b.dataset.xs)); expenseSheet({ sale: { id: sl.id, customerId: cu.id, label: `${cu.name} (${dmy(sl.date)})` }, onDone: load }); });
  };
  $('#cu', R).onchange = load;
  $$('#am2 button', R).forEach(b => b.onclick = () => { alloc = b.dataset.v; $$('#am2 button', R).forEach(x => x.classList.toggle('on', x === b)); drawInst(); });
  load();
  bindSubmit(R, '#sv', async (key) => {
    const allocations = alloc === 'manual' ? $$('[data-inst]', R).filter(i => toAg(i.value) > 0).map(i => ({ installmentId: i.dataset.inst, amount: i.value })) : undefined;
    if (ed) ed.check();
    const attachment = await uploadFrom(R, 'att');
    const routing = ed ? { lines: ed.lines() } : undefined;
    const out = await api('POST', '/api/receipts', { customerId: v(R, 'cu'), amount: v(R, 'am'), date: v(R, 'dt'), time: v(R, 'tm') || null, method: v(R, 'mt'), collector: v(R, 'rb'), destAcc: v(R, 'ds'), allocations, note: v(R, 'nt'), attachment, routing }, { idem: key });
    s.close(true); onDone && onDone();
    if (out.routing) toast(out.routing.status === 'approved' ? 'התשלום נרשם והניתוב בוצע' : `התשלום נרשם · הניתוב נשלח לאישור ${S.me.ownerName || 'המנהל'}`);
    if (out.doc) { const { receiptDone } = await import('./receipt.js'); receiptDone(out.doc); } else toast('התשלום נרשם');
  });
}
// שורת הוצאה בעסקה: "שליח · 75 ₪ · שולם מקופת העסק"
export const expLine = (e) => `${e.category}${e.description ? ' (' + e.description + ')' : ''} · ${ilsT(e.amount)} · ${e.source === 'pocket' ? `שולם מכיסו של ${e.paidByName}` : 'שולם מ' + e.sourceName}${e.charge ? ' · חויב ללקוח' : ''}`;

// ---------- השקעה ----------
export function investmentForm({ onDone, edit } = {}) {
  const s = sheet(edit ? 'תיקון השקעה' : 'הוספת השקעה', h`
    <div class="grid2">${field('מי הכניס את הכסף', raw(`<select id="pt">${partnerOptions(edit?.partner_id ?? myPid()).join('')}</select>`))}${field('סכום', money('am', edit ? edit.amount / 100 : ''))}
    ${field('תאריך', dateIn('dt', edit?.date))}${field('לאן נכנס הכסף', raw(`<select id="ds"><option value="cash">לקופת העסק</option><option value="held" ${edit?.dest === 'held' ? 'selected' : ''}>נשאר אצל השותף (כספי עסק אצלו)</option></select>`))}</div>
    <div class="note-box small">שותף ששילם לספק ישירות מכיסו — רושמים זאת ב״רכישת מלאי״ עם מימון ״שותף מכיסו״. כך המלאי וההשקעה מתעדכנים בפעולה אחת, בלי הפקדה כפולה.</div>
    ${edit ? field('סיבת התיקון', raw('<input id="rs">')) : field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const b = { partnerId: v(s.el, 'pt'), amount: v(s.el, 'am'), date: v(s.el, 'dt'), dest: v(s.el, 'ds'), note: v(s.el, 'nt'), reason: v(s.el, 'rs') };
    await api('POST', edit ? `/api/investments/${edit.id}/edit` : '/api/investments', b, { idem: key });
    s.close(true); toast('ההשקעה נשמרה'); onDone && onDone();
  });
}

// ---------- הוצאה ----------
export { expenseSheet as expenseForm };

// ---------- בחירת ספק: חיפוש לפי שם או טלפון, הוספה מהירה מתוך הטופס ----------
// הרשימה לא נבנית מחדש כשהתוצאות לא השתנו, והלחיצה נתפסת ברמת המכל: באייפון המקלדת שולחת
// אירוע הקלדה כשהשדה מאבד פוקוס, ובנייה מחדש של הרשימה באותו רגע ״בלעה״ את הלחיצה על ההצעה.
export const supName = (x) => String(x ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim();
export function supplierPicker(R, el, { initial = null, onPick } = {}) {
  let sel = initial, key = null, rows = [], seq = 0, shown = '', t;
  el.innerHTML = '<div data-body></div><div data-err></div>';
  const body = $('[data-body]', el), errEl = $('[data-err]', el);
  const q = () => $('[data-q]', body), list = () => $('[data-l]', body);
  const setErr = (msg) => {
    errEl.innerHTML = msg ? h`<div class="err-box small sup-err" role="alert">${msg}</div>`.s : '';
    if (msg) (el.closest('.f') || el).scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const pick = (x) => { if (!x) return; sel = x; setErr(''); draw(); };
  const draw = () => {
    if (sel) {
      body.innerHTML = h`<div class="picked"><span>🏷️ <b>${sel.name}</b>${sel.isNew ? h` <span class="tiny warn">ספק חדש: יתווסף בשמירה</span>` : ''}${sel.phone ? h` <span class="tiny muted num">${sel.phone}</span>` : ''}</span><button type="button" class="btn ghost sm" data-chg>החלפה</button></div>`.s;
      onPick && onPick(sel);
      return;
    }
    body.innerHTML = h`<input data-q placeholder="חיפוש ספק לפי שם או טלפון" autocomplete="off" autocorrect="off" spellcheck="false"><div class="pick-list" data-l></div>`.s;
    shown = '';
    q().oninput = () => { clearTimeout(t); t = setTimeout(load, 150); };
    load();
  };
  const load = async () => {
    if (sel || !q()) return;
    const my = ++seq, v = supName(q().value);
    const all = await get('/api/suppliers?q=' + encodeURIComponent(v));
    if (my !== seq || sel || !list()) return;
    rows = all.slice(0, 6);
    const exact = all.filter(x => supName(x.name) === v);
    for (const x of exact) if (!rows.includes(x)) rows.push(x);
    const html = h`${rows.map(x => h`<button type="button" data-id="${x.id}"><b>${x.name}</b>${x.phone ? h` <span class="tiny muted num">${x.phone}</span>` : ''}${x.balance ? h` <span class="tiny warn">יתרה ${ilsT(x.balance)}</span>` : ''}</button>`)}
      ${v && !exact.length ? h`<button type="button" class="add" data-add="${v}">＋ הוסף ספק בשם „${v}”</button>` : ''}
      ${!rows.length && !v ? h`<div class="tiny muted" style="padding:6px">אין עדיין ספקים. הקלד שם כדי להוסיף.</div>` : ''}`.s;
    if (html !== shown) { list().innerHTML = html; shown = html; }
  };
  const add = async (b, name) => {
    if (b.disabled) return;
    // שותף בפיקוח: הספק יתווסף יחד עם הרכישה, בבקשה אחת שממתינה לאישור
    if (supervised()) return pick({ id: null, name, isNew: true });
    b.disabled = true; key = key || newKeyLocal();
    try { const x = await api('POST', '/api/suppliers', { name }, { idem: key }); key = null; toast(`הספק ${x.name} נוסף`); pick(x); }
    catch (e) { b.disabled = false; if (e.message) toast(e.message, true); }
  };
  body.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !body.contains(b)) return;
    e.preventDefault();
    if (b.hasAttribute('data-chg')) { const old = sel; sel = null; draw(); if (old && q()) { q().value = old.name; load(); } q()?.focus(); }
    else if (b.dataset.id) pick(rows.find(x => x.id === Number(b.dataset.id)));
    else if (b.hasAttribute('data-add')) add(b, b.dataset.add);
  });
  draw();
  return {
    get: () => sel,
    // לפני שמירה: אם לא נבחר ספק אבל השם שהוקלד תואם בדיוק לספק אחד — בוחרים אותו
    async resolve({ required = true } = {}) {
      if (sel) return sel;
      clearTimeout(t);
      const v = supName(q()?.value);
      if (!v) { if (required) setErr('יש לבחור ממי נרכש המלאי: הקלד שם ספק ובחר אותו מהרשימה.'); return null; }
      const exact = (await get('/api/suppliers?q=' + encodeURIComponent(v))).filter(x => supName(x.name) === v);
      if (exact.length === 1) { pick(exact[0]); return sel; }
      await load();
      setErr(exact.length > 1 ? `יש ${exact.length} ספקים בשם „${v}”. בחר את הספק הנכון מהרשימה.`
        : `אין עדיין ספק בשם „${v}”. לחץ על „הוסף ספק בשם ${v}” או בחר ספק קיים מהרשימה.`);
      return null;
    },
  };
}
const newKeyLocal = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());

const locOptions = (locs, sel) => locs.map(l => `<option value="${l.id}" ${Number(sel) === l.id ? 'selected' : ''}>${l.partnerId ? 'אצל ' : ''}${String(l.name).replace(/</g, '')}</option>`).join('');
const locOf = (locs, pid) => locs.find(l => l.partnerId === Number(pid))?.id;

// ---------- בחירת רכישות מקור למסירה ממיקום (ברירת מחדל: הוותיקה ביותר) ----------
export function lotPicker(el, { getProduct, getLoc, getQty }) {
  let avail = [], manual = false, vals = {};
  const k = (x) => String(x.purchaseId ?? 'none');
  const fifo = () => { let left = getQty(); const o = {}; for (const a of avail) { const q = Math.min(left, a.qty); o[k(a)] = q; left -= q; } return o; };
  const draw = () => {
    if (!manual) vals = fifo();
    const total = avail.reduce((a, x) => a + x.qty, 0), chosen = Object.values(vals).reduce((a, x) => a + (Number(x) || 0), 0), q = getQty();
    el.innerHTML = h`<div class="lots">
      <div class="row"><span class="grow small"><b>מאילו רכישות נמסרו היחידות</b> <span class="muted">· זמינות כאן ${total}</span></span>
        ${avail.length > 1 ? h`<button type="button" class="btn ghost sm" data-m>${manual ? 'חזרה לברירת המחדל' : 'בחירה ידנית'}</button>` : ''}</div>
      ${avail.length ? h`<table class="t"><tbody>${avail.map(a => h`<tr><td><b>${a.purchaseId ? `רכישה ${a.purchaseId}` : 'ללא רכישת מקור'}</b><div class="tiny muted">${a.supplier}${a.date ? ' · ' + dmy(a.date) : ''} · זמין ${a.qty}</div></td>
        <td style="width:90px">${manual ? raw(`<input inputmode="numeric" data-lot="${k(a)}" value="${vals[k(a)] || ''}" placeholder="0">`) : h`<b class="num">${vals[k(a)] || 0}</b>`}</td></tr>`)}</tbody></table>` : h`<div class="err-box">אין יחידות במיקום שנבחר</div>`}
      ${q > total ? h`<div class="err-box">במיקום הזה יש רק ${total} יחידות</div>` : manual && chosen !== q ? h`<div class="err-box">נבחרו ${chosen} יחידות מתוך ${q}</div>` : ''}</div>`.s;
    const m = $('[data-m]', el); if (m) m.onclick = () => { manual = !manual; draw(); };
    $$('[data-lot]', el).forEach(i => i.oninput = () => { vals[i.dataset.lot] = Number(i.value) || 0; const c2 = Object.values(vals).reduce((a, x) => a + (Number(x) || 0), 0); const e = el.querySelector('.lots > .err-box:last-child'); if (e) e.textContent = c2 === getQty() ? '' : `נבחרו ${c2} יחידות מתוך ${getQty()}`; });
  };
  const load = async () => {
    const p = getProduct(), l = getLoc(); if (!p || !l) { avail = []; return draw(); }
    avail = await get(`/api/stock/available?productId=${p}&locId=${l}`); draw();
  };
  load();
  return { reload: load, redraw: () => { if (!manual) draw(); }, lots: () => manual ? avail.map(a => ({ purchaseId: a.purchaseId, qty: Number(vals[k(a)]) || 0 })).filter(x => x.qty > 0) : undefined, available: () => avail.reduce((a, x) => a + x.qty, 0) };
}

// ---------- רכישת מלאי ----------
const FUND_SRC = [['cash', 'קופת העסק'], ['partner', 'שותף שילם מכיסו (השקעה בעסק)'], ['pocket', 'שותף שילם מכיסו (מגיע לו החזר)'], ['held', 'כספי עסק שאצל שותף'], ['supplier', 'נשאר לתשלום לספק']];
export async function purchaseForm({ onDone, productId } = {}) {
  const [products, locs] = await Promise.all([get('/api/products'), get('/api/locations')]);
  const me = myPid();
  const s = sheet('רכישת מלאי', h`
    <div class="f req"><span>ממי נרכש המלאי? *</span><div id="sup"></div></div>
    <div class="grid2">${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}" ${Number(productId) === p.id ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}${field('תאריך', dateIn('dt'))}
    ${field('כמות יחידות', raw('<input id="qt" inputmode="numeric" placeholder="0">'))}${field('מחיר ליחידה', money('uc'))}
    ${field('עלויות נלוות (משלוח, מכס…)', money('ex'))}${field('מחיר מכירה מתוכנן', money('pp', products[0] ? products[0].plannedPrice / 100 : ''))}</div>
    <div class="calc" id="calc"></div>
    <h3>מי ביצע ומי קיבל את הסחורה</h3>
    <div class="grid2">${field('מי ביצע את הרכישה', raw(`<select id="by">${partnerOptions(me).join('')}</select>`))}${field('מי קיבל את הסחורה / לאן נכנסה', raw(`<select id="lc">${locOptions(locs, locOf(locs, me))}</select>`))}</div>
    <h3>מי שילם</h3>
    <div id="fund"></div><button class="btn ghost sm" id="addf" type="button">＋ פיצול תשלום</button>
    <div class="calc" id="fsum"></div>
    <div class="hint">מימון ״מהקופה״ או ״מכספי עסק אצל שותף״ הוא כסף של העסק — לא נרשם כהשקעה חדשה של שותף.</div>
    <h3>מחזור השקעה</h3>
    <div class="seg wide" id="cyc" style="margin:6px 0"><button type="button" class="on" data-v="current">הוספה למחזור הקיים</button><button type="button" data-v="new">פתיחת מחזור חדש</button></div>
    <div class="hint" id="cyh"></div><div id="cyn" hidden>${field('שם המחזור החדש', raw('<input id="cnm" placeholder="למשל: מחזור השקעה 2">'))}</div>
    <div id="ddw" hidden>${field('עד מתי לשלם לספק', dateIn('dd', addDays(todayIL(), 30)))}<div class="hint">תישלח תזכורת לטלפון 3 ימים לפני המועד, וגם אם עבר.</div></div>
    <div class="grid2">${field('מספר אסמכתה (לא חובה)', raw('<input id="dn" placeholder="חשבונית / תעודת משלוח">'))}${field('הערה', raw('<input id="nt">'))}</div>
    ${fileField('att', 'צילום מסמך (לא חובה)')}
    <button class="btn block" id="sv">שמירת הרכישה</button>`);
  const R = s.el;
  const sup = supplierPicker(R, $('#sup', R));
  let cycle = 'current';
  get('/api/cycles').then(cy => { const c = cy[cy.length - 1]; if (c) $('#cyh', R).textContent = `המחזור הנוכחי: ${c.name} · עלות ${ilsT(c.cost)} · ${c.toRecover ? `נותרו ${ilsT(c.toRecover)} להחזר` : 'ההשקעה הוחזרה'}. הוספה תגדיל את הסכום שצריך לכסות לפני חלוקת רווחים.`; }).catch(() => {});
  $$('#cyc button', R).forEach(b => b.onclick = () => { cycle = b.dataset.v; $$('#cyc button', R).forEach(x => x.classList.toggle('on', x === b)); $('#cyn', R).hidden = cycle !== 'new'; });
  let locTouched = false;
  $('#lc', R).onchange = () => { locTouched = true; };
  $('#by', R).onchange = () => { if (!locTouched) $('#lc', R).value = locOf(locs, v(R, 'by')) || $('#lc', R).value; };
  let fund = [{ source: 'cash', partnerId: '', amount: '' }];
  const total = () => (Number(v(R, 'qt')) || 0) * toAg(v(R, 'uc')) + toAg(v(R, 'ex'));
  const drawFund = () => {
    $('#fund', R).innerHTML = fund.map((f, i) => h`<div class="fund-row">
      ${raw(`<select data-i="${i}" data-k="source">${FUND_SRC.map(([k, l]) => `<option value="${k}" ${f.source === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      <div class="row">${['partner', 'pocket', 'held'].includes(f.source) ? raw(`<select data-i="${i}" data-k="partnerId" style="flex:1">${S.partners.map(p => `<option value="${p.id}" ${String(f.partnerId) === String(p.id) ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`) : ''}
      <input data-i="${i}" data-k="amount" inputmode="decimal" style="flex:1" placeholder="סכום" value="${f.amount}">${fund.length > 1 ? raw(`<button type="button" class="btn ghost sm" data-del="${i}">✕</button>`) : ''}</div></div>`).join('');
    $$('#fund [data-k]', R).forEach(el => { const i = Number(el.dataset.i); if (el.dataset.k === 'partnerId' && !fund[i].partnerId) fund[i].partnerId = el.value; el.oninput = el.onchange = () => { fund[i][el.dataset.k] = el.value; if (el.dataset.k === 'source') { if (['partner', 'pocket', 'held'].includes(el.value) && !fund[i].partnerId) fund[i].partnerId = v(R, 'by'); drawFund(); } sum(); }; });
    $$('#fund [data-del]', R).forEach(b => b.onclick = () => { fund.splice(Number(b.dataset.del), 1); drawFund(); });
    sum();
  };
  const sum = () => {
    const T = total(), F = fund.reduce((a, f) => a + toAg(f.amount), 0), p = products.find(x => x.id === Number(v(R, 'pr')));
    const q = Number(v(R, 'qt')) || 0;
    const newAvg = p && p.qty + q > 0 ? (p.value + T) / (p.qty + q) : 0;
    $('#calc', R).innerHTML = h`<div class="line"><span>${q} × ${ils(toAg(v(R, 'uc')))}${toAg(v(R, 'ex')) ? h` + ${ils(toAg(v(R, 'ex')))}` : ''}</span></div>
      <div class="line tot"><span>סכום כולל</span>${ils(T)}</div>
      ${p ? h`<div class="line small muted"><span>עלות ממוצעת משוקללת אחרי הרכישה (${p.qty + q} יח׳)</span>${ils(Math.round(newAvg))}</div>` : ''}`;
    const due = fund.filter(f => f.source === 'supplier').reduce((a, f) => a + toAg(f.amount), 0);
    $('#fsum', R).innerHTML = h`<div class="line"><span>סה״כ</span><span class="${F === T ? 'good' : 'bad'}">${ils(F)} ${F === T ? '✓' : `(${F < T ? 'חסר' : 'עודף'} ${ilsT(Math.abs(T - F))})`}</span></div>
      ${due ? h`<div class="line small warn"><span>יירשם כחוב לספק</span>${ils(due)}</div>` : ''}`;
    $('#ddw', R).hidden = !fund.some(f => f.source === 'supplier');
  };
  ['qt', 'uc', 'ex'].forEach(id => $('#' + id, R).oninput = () => { if (fund.length === 1) { fund[0].amount = total() / 100 || ''; drawFund(); } else sum(); });
  $('#pr', R).onchange = () => { const p = products.find(x => x.id === Number(v(R, 'pr'))); if (p) $('#pp', R).value = p.plannedPrice / 100; sum(); };
  $('#addf', R).onclick = () => { fund.push({ source: 'partner', partnerId: v(R, 'by'), amount: Math.max(0, total() - fund.reduce((a, f) => a + toAg(f.amount), 0)) / 100 || '' }); drawFund(); };
  drawFund();
  bindSubmit(R, '#sv', async (key) => {
    const sp = await sup.resolve(); if (!sp) throw Object.assign(new Error(''), { silent: true }); // ההסבר מוצג ליד שדה הספק
    const attachment = await uploadFrom(R, 'att');
    const out = await api('POST', '/api/purchases', { supplierId: sp.id || undefined, newSupplier: sp.id ? undefined : { name: sp.name }, productId: v(R, 'pr'), date: v(R, 'dt'), qty: v(R, 'qt'), unitCost: v(R, 'uc'), extraCost: v(R, 'ex'), plannedPrice: v(R, 'pp'),
      buyerId: v(R, 'by'), locationId: v(R, 'lc'), docNo: v(R, 'dn'), note: v(R, 'nt'), attachment, funding: fund.map(f => ({ ...f, amount: f.amount })),
      supplierDueDate: fund.some(f => f.source === 'supplier') ? v(R, 'dd') : undefined, cycle, cycleName: cycle === 'new' ? v(R, 'cnm') : undefined }, { idem: key });
    s.close(true); toast(`רכישה ${out.id} נשמרה והמלאי עודכן`); onDone ? onDone(out) : (location.hash = '#/purchase/' + out.id);
  });
}

// ---------- תיקון פרטי רכישה / השלמת ספק ----------
export function purchaseDetailsForm(pu, onDone) {
  const s = sheet(`רכישה ${pu.id} · תיקון פרטים`, h`
    <p class="small muted">תיקון פרטים לא יוצר קליטת מלאי או חיוב נוסף. לשינוי כמות או מחיר יש לבטל את הרכישה ולרשום אותה מחדש.</p>
    <div class="f"><span>ממי נרכש המלאי</span><div id="sup"></div></div>
    <div class="grid2">${field('מי ביצע את הרכישה', raw(`<select id="by">${partnerOptions(pu.buyer_id || myPid()).join('')}</select>`))}${field('מספר אסמכתה', raw(`<input id="dn" value="${(pu.doc_no || '').replace(/"/g, '&quot;')}">`))}</div>
    ${field('הערה', raw(`<input id="nt" value="${(pu.note || '').replace(/"/g, '&quot;')}">`))}
    ${pu.supplier_due ? field('עד מתי לשלם לספק', dateIn('dd', pu.supplier_due_date || addDays(pu.date, 30))) : ''}
    ${fileField('att', pu.attachment ? 'החלפת צילום המסמך' : 'צילום מסמך')}
    <button class="btn block" id="sv">שמירה</button>`);
  const R = s.el;
  const sup = supplierPicker(R, $('#sup', R), { initial: pu.supplier_id ? { id: pu.supplier_id, name: pu.supplier } : null });
  bindSubmit(R, '#sv', async (key) => {
    const attachment = await uploadFrom(R, 'att');
    const b = { buyerId: v(R, 'by'), docNo: v(R, 'dn'), note: v(R, 'nt') };
    if (pu.supplier_due) b.supplierDueDate = v(R, 'dd');
    const sp = await sup.resolve({ required: false });
    if (!sp && supName($('#sup [data-q]', R)?.value)) throw Object.assign(new Error(''), { silent: true });
    if (sp?.id) b.supplierId = sp.id;
    if (attachment) b.attachment = attachment;
    await api('POST', `/api/purchases/${pu.id}/details`, b, { idem: key }); s.close(true); toast('הפרטים עודכנו'); onDone();
  });
}

// ---------- העברת מלאי בין שותפים / מחסנים ----------
export async function stockTransferForm({ productId, fromLoc, onDone } = {}) {
  const [products, locs] = await Promise.all([get('/api/products'), get('/api/locations')]);
  const from0 = fromLoc || locOf(locs, myPid());
  const s = sheet('העברת מלאי', h`
    <div class="grid2">${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}" ${Number(productId) === p.id ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}${field('תאריך', dateIn('dt'))}
    ${field('מאיפה (מי מוסר)', raw(`<select id="fr">${locOptions(locs, from0)}</select>`))}${field('לאן (מי מקבל)', raw(`<select id="to">${locOptions(locs, locs.find(l => l.id !== Number(from0))?.id)}</select>`))}
    ${field('כמות', raw('<input id="qt" inputmode="numeric" placeholder="0">'))}${field('הערה', raw('<input id="nt">'))}</div>
    <div id="lots"></div>
    <div class="note-box small">העברה מעדכנת את שתי היתרות יחד. הכמות הכוללת בעסק לא משתנה, ואין תנועה כספית.</div>
    <button class="btn block" id="sv">שמירת ההעברה</button>`);
  const R = s.el;
  const lp = lotPicker($('#lots', R), { getProduct: () => v(R, 'pr'), getLoc: () => v(R, 'fr'), getQty: () => Number(v(R, 'qt')) || 0 });
  $('#qt', R).oninput = lp.redraw; $('#fr', R).onchange = lp.reload; $('#pr', R).onchange = lp.reload;
  bindSubmit(R, '#sv', async (key) => {
    await api('POST', '/api/stock/transfer', { productId: v(R, 'pr'), date: v(R, 'dt'), fromLoc: v(R, 'fr'), toLoc: v(R, 'to'), qty: v(R, 'qt'), note: v(R, 'nt'), lots: lp.lots() }, { idem: key });
    s.close(true); toast('ההעברה נרשמה'); onDone && onDone();
  });
}

// ---------- פגום / חסר ----------
export async function lossForm({ productId, locId, onDone } = {}) {
  const [products, locs] = await Promise.all([get('/api/products'), get('/api/locations')]);
  const s = sheet('פגום או חסר', h`
    <div class="seg wide" id="tp" style="margin-bottom:10px"><button type="button" data-v="damaged" class="on">פגום</button><button type="button" data-v="missing">חסר</button></div>
    <div class="grid2">${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}" ${Number(productId) === p.id ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}${field('תאריך', dateIn('dt'))}
    ${field('איפה', raw(`<select id="lc">${locOptions(locs, locId || locOf(locs, myPid()))}</select>`))}${field('כמות', raw('<input id="qt" inputmode="numeric" placeholder="0">'))}</div>
    <div id="lots"></div>
    ${field('סיבה (חובה)', raw('<input id="rs">'))}
    <div class="note-box small">היחידות יוצאות מהמלאי לפי העלות הממוצעת ונרשמות כהוצאת ״פחת מלאי״.</div>
    <button class="btn danger block" id="sv">רישום</button>`);
  const R = s.el; let type = 'damaged';
  $$('#tp button', R).forEach(b => b.onclick = () => { type = b.dataset.v; $$('#tp button', R).forEach(x => x.classList.toggle('on', x === b)); });
  const lp = lotPicker($('#lots', R), { getProduct: () => v(R, 'pr'), getLoc: () => v(R, 'lc'), getQty: () => Number(v(R, 'qt')) || 0 });
  $('#qt', R).oninput = lp.redraw; $('#lc', R).onchange = lp.reload; $('#pr', R).onchange = lp.reload;
  bindSubmit(R, '#sv', async (key) => {
    await api('POST', '/api/stock/loss', { type, productId: v(R, 'pr'), date: v(R, 'dt'), locId: v(R, 'lc'), qty: v(R, 'qt'), reason: v(R, 'rs'), lots: lp.lots() }, { idem: key });
    s.close(true); toast('נרשם'); onDone && onDone();
  });
}

// ---------- ספירת מלאי ----------
export async function countForm({ productId, locId, onDone } = {}) {
  const [products, locs] = await Promise.all([get('/api/products'), get('/api/locations')]);
  const s = sheet('ספירת מלאי', h`
    <div class="grid2">${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}" ${Number(productId) === p.id ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}${field('איפה סופרים', raw(`<select id="lc">${locOptions(locs, locId || locOf(locs, myPid()))}</select>`))}
    ${field('תאריך', dateIn('dt'))}${field('כמות שנספרה', raw('<input id="ct" inputmode="numeric" placeholder="0">'))}</div>
    <div class="calc" id="cmp"></div>
    <div id="rsw">${field('סיבת ההפרש (חובה כשיש הפרש)', raw('<input id="rs">'))}</div>
    <button class="btn block" id="sv">רישום הספירה</button>`);
  const R = s.el; let expected = null;
  const cmp = () => {
    const c = v(R, 'ct'), d = c === '' ? null : Number(c) - expected;
    $('#cmp', R).innerHTML = h`<div class="line"><span>כמות צפויה לפי המערכת</span><b class="num">${expected ?? '…'}</b></div>
      <div class="line"><span>נספר</span><b class="num">${c === '' ? '—' : c}</b></div>
      <div class="line tot"><span>הפרש</span><b class="num ${d ? 'bad' : 'good'}">${d === null ? '—' : d === 0 ? '0 ✓' : (d > 0 ? '+' : '') + d}</b></div>`;
    $('#rsw', R).classList.toggle('hidden', !d);
  };
  const load = async () => { expected = (await get(`/api/stock/expected?productId=${v(R, 'pr')}&locId=${v(R, 'lc')}`)).expected; cmp(); };
  $('#ct', R).oninput = cmp; $('#lc', R).onchange = load; $('#pr', R).onchange = load; load();
  bindSubmit(R, '#sv', async (key) => {
    const out = await api('POST', '/api/stock/count', { productId: v(R, 'pr'), locId: v(R, 'lc'), date: v(R, 'dt'), counted: v(R, 'ct'), expected, reason: v(R, 'rs') }, { idem: key });
    s.close(true); toast(out.diff ? `נרשם הפרש של ${out.diff > 0 ? '+' : ''}${out.diff}` : 'הספירה תואמת'); onDone && onDone();
  });
}

// ---------- החזרה לספק ----------
export async function supplierReturnForm(pu, onDone) {
  const locs = (await get('/api/locations')).filter(l => pu.byLoc.some(b => b.locId === l.id && b.qty > 0));
  const s = sheet(`החזרה לספק · רכישה ${pu.id}`, h`
    <p class="small">ספק: <b>${pu.supplier}</b> · מחיר ליחידה ${ils(pu.unit_cost)}</p>
    <div class="grid2">${field('מאיפה יוצאת הסחורה', raw(`<select id="lc">${locs.map(l => `<option value="${l.id}">${l.name.replace(/</g, '')} (${pu.byLoc.find(b => b.locId === l.id).qty})</option>`).join('')}</select>`))}${field('כמות', raw('<input id="qt" inputmode="numeric" placeholder="0">'))}
    ${field('תאריך', dateIn('dt'))}${field('זיכוי מהספק (₪)', money('cr', '', 'לפי מחיר הרכישה'))}</div>
    <div class="note-box small">הזיכוי מקטין קודם את היתרה לתשלום על הרכישה הזו. אם כבר שולם — הוא יישמר כזיכוי אצל הספק.</div>
    ${field('סיבה (חובה)', raw('<input id="rs">'))}${fileField('att', 'צילום תעודת החזרה / זיכוי (לא חובה)')}<button class="btn danger block" id="sv">רישום ההחזרה</button>`);
  const R = s.el;
  $('#qt', R).oninput = () => { $('#cr', R).placeholder = ilsT((Number(v(R, 'qt')) || 0) * pu.unit_cost); };
  bindSubmit(R, '#sv', async (key) => {
    const attachment = await uploadFrom(R, 'att');
    await api('POST', '/api/stock/supplier-return', { purchaseId: pu.id, locId: v(R, 'lc'), qty: v(R, 'qt'), date: v(R, 'dt'), credit: v(R, 'cr') || undefined, reason: v(R, 'rs'), attachment }, { idem: key });
    s.close(true); toast('ההחזרה לספק נרשמה'); onDone();
  });
}

// ---------- תשלום לספק (גם חלקי) ----------
export function supplierPaymentForm(sup, onDone) {
  const open = sup.purchasesList.filter(p => !p.voided && p.open > 0).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const srcOpts = `<option value="cash">קופת העסק</option>${S.partners.map(p => `<option value="held:${p.id}">כספי העסק אצל ${p.name.replace(/</g, '')}</option><option value="partner:${p.id}">${p.name.replace(/</g, '')} מכיסו (השקעה)</option><option value="pocket:${p.id}">${p.name.replace(/</g, '')} מכיסו (מגיע לו החזר)</option>`).join('')}`;
  const s = sheet(`תשלום לספק · ${sup.name}`, h`
    <div class="calc"><div class="line tot"><span>יתרה פתוחה לספק</span>${ils(sup.openDue)}</div></div>
    <div class="grid2">${field('סכום', money('am', sup.openDue / 100))}${field('תאריך', dateIn('dt'))}
    ${field('מאיפה שולם', raw(`<select id="sr">${srcOpts}</select>`))}${field('אמצעי תשלום', methodSel('mt', 'העברה בנקאית'))}</div>
    <h3>לאילו רכישות התשלום משויך</h3>
    <div class="seg wide" id="am2" style="margin:8px 0"><button class="on" data-v="auto" type="button">אוטומטי — מהוותיקה</button><button data-v="manual" type="button">בחירה ידנית</button></div>
    <table class="t"><thead><tr><th>רכישה</th><th>יתרה</th><th id="h4">ישויך</th></tr></thead><tbody id="al"></tbody></table>
    ${fileField('att')}${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירת התשלום</button>`);
  const R = s.el; let mode = 'auto';
  const draw = () => {
    let left = toAg(v(R, 'am'));
    $('#al', R).innerHTML = open.map(p => { const a = Math.min(left, p.open); left -= a; return h`<tr><td><a href="#/purchase/${p.id}">רכישה ${p.id}</a><div class="tiny muted">${dmy(p.date)} · ${p.qty} יח׳</div></td><td>${ils(p.open)}</td>
      <td>${mode === 'manual' ? raw(`<input inputmode="decimal" data-p="${p.id}" placeholder="0" style="width:90px">`) : ils(a)}</td></tr>`; }).join('') || '<tr><td colspan="3" class="muted">אין רכישות עם יתרה פתוחה</td></tr>';
  };
  $('#am', R).oninput = () => { if (mode === 'auto') draw(); };
  $$('#am2 button', R).forEach(b => b.onclick = () => { mode = b.dataset.v; $$('#am2 button', R).forEach(x => x.classList.toggle('on', x === b)); draw(); });
  draw();
  bindSubmit(R, '#sv', async (key) => {
    const allocations = mode === 'manual' ? $$('[data-p]', R).filter(i => toAg(i.value) > 0).map(i => ({ purchaseId: i.dataset.p, amount: i.value })) : undefined;
    const attachment = await uploadFrom(R, 'att');
    await api('POST', `/api/suppliers/${sup.id}/payments`, { amount: v(R, 'am'), date: v(R, 'dt'), source: v(R, 'sr'), method: v(R, 'mt'), note: v(R, 'nt'), attachment, allocations }, { idem: key });
    s.close(true); toast('התשלום לספק נרשם'); onDone();
  });
}

// ---------- ספק חדש / עריכה ----------
export function supplierForm(sp, onDone) {
  const s = sheet(sp ? 'עריכת ספק' : 'ספק חדש', h`${field('שם הספק', raw(`<input id="nm" value="${(sp?.name || '').replace(/"/g, '&quot;')}">`))}${field('טלפון', raw(`<input id="ph" type="tel" value="${(sp?.phone || '').replace(/"/g, '&quot;')}">`))}${field('הערה', raw(`<input id="nt" value="${(sp?.note || '').replace(/"/g, '&quot;')}">`))}<button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => { const out = await api('POST', sp ? `/api/suppliers/${sp.id}` : '/api/suppliers', { name: v(s.el, 'nm'), phone: v(s.el, 'ph'), note: v(s.el, 'nt') }, { idem: key }); s.close(true); toast('נשמר'); onDone(out); });
}

// ---------- העברה פנימית לקופה ----------
export function transferForm({ partnerId, max, onDone } = {}) {
  const s = sheet('העברה לקופה', h`
    <p class="small muted">כסף שהשותף קיבל מלקוח ועובר עכשיו לקופה. זו העברה פנימית — היא לא נספרת כגבייה נוספת.</p>
    <div class="grid2">${field('השותף', raw(`<select id="pt">${partnerOptions(partnerId ?? myPid()).join('')}</select>`))}${field('סכום', money('am', max ? max / 100 : ''))}</div>
    ${field('תאריך', dateIn('dt'))}${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    await api('POST', '/api/transfers', { partnerId: v(s.el, 'pt'), amount: v(s.el, 'am'), date: v(s.el, 'dt'), note: v(s.el, 'nt') }, { idem: key });
    s.close(true); toast('ההעברה נרשמה'); onDone && onDone();
  });
}

// ---------- תשלום לשותף: החזר הוצאה / החזר השקעה / משיכת רווח ----------
const KIND = { reimburse: 'החזר הוצאה', capital_return: 'החזר השקעה', withdrawal: 'משיכת רווח' };
export function payoutForm({ kind = 'reimburse', partnerId, amount, source, note, onDone } = {}) {
  const s = sheet(KIND[kind] + ' לשותף', h`
    <div class="grid2">${field('השותף', raw(`<select id="pt">${partnerOptions(partnerId ?? myPid()).join('')}</select>`))}${field('סכום', money('am', amount ? amount / 100 : ''))}
    ${field('תאריך', dateIn('dt'))}${field('מאיפה יצא הכסף', srcSel('sr'))}</div>
    <div class="note-box small">${kind === 'reimburse' ? 'החזר הוצאה סוגר את היתרה שמגיעה לשותף, בלי לרשום הוצאה עסקית נוספת.' : kind === 'capital_return' ? 'החזר השקעה מקטין את ההון של השותף בעסק. זה לא רווח ולא הוצאה.' : 'משיכת רווח מתוך רווח שכבר הוקצה לשותף בסגירת חשבון.'}</div>
    ${fileField('att')}${field('הערה', raw(`<input id="nt" value="${(note || '').replace(/"/g, '&quot;')}">`))}
    <button class="btn block" id="sv">שמירה</button>`);
  if (source) $('#sr', s.el).value = source;
  bindSubmit(s.el, '#sv', async (key) => {
    const attachment = await uploadFrom(s.el, 'att');
    await api('POST', '/api/payouts', { kind, partnerId: v(s.el, 'pt'), amount: v(s.el, 'am'), date: v(s.el, 'dt'), source: v(s.el, 'sr'), note: v(s.el, 'nt'), attachment }, { idem: key });
    s.close(true); toast('נשמר'); onDone && onDone();
  });
}

// ---------- ביטול מתועד ----------
export function voidForm({ title, url, onDone }) {
  const s = sheet(title, h`<p class="small">הרשומה המקורית נשמרת, ונרשמת תנועת ביטול נגדית עם הסיבה. אפשר לשחזר את רצף האירועים מיומן הביקורת.</p>
    ${field('סיבת הביטול (חובה)', raw('<input id="rs">'))}<button class="btn danger block" id="sv">ביטול הרשומה</button>`);
  bindSubmit(s.el, '#sv', async (key) => { await api('POST', url, { reason: v(s.el, 'rs') }, { idem: key }); s.close(true); toast('בוטל'); onDone && onDone(); });
}

// ---------- תיקון מכירה / לוח / החזרה ----------
export function saleEditForm(sale, onDone) {
  const s = sheet('תיקון מכירה', h`
    <div class="grid2">${field('מחיר ליחידה', money('up', sale.unitPrice / 100))}${field('הנחה', money('ds', sale.discount / 100))}
    ${field('תאריך', dateIn('dt', sale.date))}${field('השותף המוכר', raw(`<select id="sl">${partnerOptions(sale.sellerId).join('')}</select>`))}</div>
    <div class="note-box small">הכמות לא משתנה כאן (לשינוי כמות: ״החזרה״ או מכירה חדשה). עלות היחידות נשארת כפי שנרשמה במועד המכירה. הפרש במחיר מתעדכן בתשלום האחרון.</div>
    ${field('סיבת התיקון (חובה)', raw('<input id="rs">'))}<button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => { await api('POST', `/api/sales/${sale.id}/edit`, { unitPrice: v(s.el, 'up'), discount: v(s.el, 'ds'), date: v(s.el, 'dt'), sellerId: v(s.el, 'sl'), reason: v(s.el, 'rs'), version: sale.version }, { idem: key }); s.close(true); toast('המכירה עודכנה'); onDone(); });
}
export function scheduleForm(sale, onDone) {
  let rows = sale.installments.map(i => ({ id: i.id, due: i.due_date, amount: i.amount, paid: i.paid, down: i.is_down }));
  const target = rows.reduce((a, r) => a + r.amount, 0);
  const s = sheet('עריכת לוח תשלומים', h`<p class="small muted">סכום כל התשלומים (כולל המקדמה) חייב להישאר ${ils(target)}. תשלום ששולם לא יכול לרדת מתחת למה שכבר שולם עליו.</p>
    <table class="t"><thead><tr><th>תאריך</th><th>סכום</th><th>שולם</th><th></th></tr></thead><tbody id="sch"></tbody></table>
    <button class="btn ghost sm" id="addr">＋ הוספת תשלום</button><div class="calc" id="ssum"></div><button class="btn block" id="sv">שמירת הלוח</button>`);
  const R = s.el;
  const draw = () => {
    $('#sch', R).innerHTML = rows.map((r, i) => h`<tr><td><input type="date" data-i="${i}" data-k="due" value="${r.due}"></td><td><input inputmode="decimal" data-i="${i}" data-k="amount" value="${r.amount / 100}"></td><td>${ils(r.paid || 0)}${r.down ? ' (מקדמה)' : ''}</td><td>${r.paid ? '' : raw(`<button class="btn ghost sm" data-del="${i}">✕</button>`)}</td></tr>`).join('');
    $$('#sch input', R).forEach(inp => inp.oninput = () => { const r = rows[inp.dataset.i]; if (inp.dataset.k === 'due') r.due = inp.value; else r.amount = toAg(inp.value); sum(); });
    $$('#sch [data-del]', R).forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.del), 1); draw(); });
    sum();
  };
  const sum = () => { const t = rows.reduce((a, r) => a + r.amount, 0); $('#ssum', R).innerHTML = h`<div class="line tot"><span>סה״כ</span><span class="${t === target ? 'good' : 'bad'}">${ils(t)} ${t === target ? '✓' : `(הפרש ${ilsT(target - t)})`}</span></div>`; };
  $('#addr', R).onclick = () => { rows.push({ due: rows.at(-1)?.due || todayIL(), amount: 0 }); draw(); };
  draw();
  bindSubmit(R, '#sv', async (key) => { await api('POST', `/api/sales/${sale.id}/schedule`, { schedule: rows.map(r => ({ id: r.id, due: r.due, amount: r.amount / 100 })) }, { idem: key }); s.close(true); toast('הלוח עודכן'); onDone(); });
}
export async function returnForm(sale, onDone) {
  const locs = await get('/api/locations');
  const srcs = (sale.sources || []).filter(x => x.qty - x.returned > 0);
  const s = sheet('החזרת סחורה / ביטול מכירה', h`
    <p class="small">נשארו בעסקה ${sale.units} יחידות. הזיכוי מקטין קודם את החוב הפתוח; אם הלקוח כבר שילם יותר — יוחזר לו כסף מהמקור שתבחר.</p>
    <div class="grid2">${field('כמות להחזרה', raw(`<input id="qt" inputmode="numeric" value="${sale.units}">`))}${field('תאריך', dateIn('dt'))}</div>
    ${field('לאן חזרה הסחורה', raw(`<select id="tl">${locOptions(locs, sale.fromLoc || locOf(locs, sale.sellerId))}</select>`))}
    ${srcs.length > 1 ? h`<div class="lots"><div class="row"><span class="grow small"><b>מאיזו רכישה היחידות שחזרו</b></span><button type="button" class="btn ghost sm" id="lm">בחירה ידנית</button></div>
      <table class="t"><tbody>${srcs.map(x => h`<tr><td><b>רכישה ${x.purchaseId ?? '—'}</b><div class="tiny muted">${x.supplier} · נמכרו ${x.qty}${x.returned ? `, הוחזרו ${x.returned}` : ''}</div></td><td style="width:90px">${raw(`<input inputmode="numeric" data-lot="${x.purchaseId ?? ''}" disabled placeholder="אוטו׳">`)}</td></tr>`)}</tbody></table></div>`
      : srcs.length ? h`<p class="tiny muted">היחידות שייכות לרכישה ${srcs[0].purchaseId ?? '—'} (${srcs[0].supplier}).</p>` : ''}
    ${field('אם צריך להחזיר כסף ללקוח — מאיפה', srcSel('sr'))}
    ${field('סיבה (חובה)', raw('<input id="rs">'))}<button class="btn danger block" id="sv">רישום ההחזרה</button>`);
  let manual = false;
  const lm = $('#lm', s.el); if (lm) lm.onclick = () => { manual = !manual; $$('[data-lot]', s.el).forEach(i => { i.disabled = !manual; i.placeholder = manual ? '0' : 'אוטו׳'; }); lm.textContent = manual ? 'חלוקה אוטומטית' : 'בחירה ידנית'; };
  bindSubmit(s.el, '#sv', async (key) => {
    const lots = manual ? $$('[data-lot]', s.el).filter(i => Number(i.value) > 0).map(i => ({ purchaseId: i.dataset.lot || null, qty: i.value })) : undefined;
    await api('POST', `/api/sales/${sale.id}/return`, { qty: v(s.el, 'qt'), date: v(s.el, 'dt'), toLoc: v(s.el, 'tl'), lots, refundSource: v(s.el, 'sr'), reason: v(s.el, 'rs') }, { idem: key }); s.close(true); toast('ההחזרה נרשמה'); onDone();
  });
}
export { customerForm } from './records.js'; // הטופס המלא (כתובת, שותף אחראי, בדיקת התנגשות)

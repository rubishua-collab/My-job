// טפסי הפעולות: מכירה, קבלת תשלום, השקעה, הוצאה, רכישת מלאי, העברה לקופה, תשלום לשותף, תיקונים וביטולים.
import { api, h, raw, $, $$, sheet, toast, field, bindSubmit, partnerOptions, fileField, uploadFrom, S, ils, ilsT, dmy, todayIL, addDays, addMonths, daysBetween, toAg, pname, STATUS, get } from './core.js';

const dateIn = (id, v = todayIL()) => raw(`<input id="${id}" type="date" value="${v}">`);
const money = (id, v = '', ph = '0') => raw(`<input id="${id}" inputmode="decimal" value="${v}" placeholder="${ph}">`);
const methodSel = (id, v = 'מזומן') => raw(`<select id="${id}">${S.meta.methods.map(m => `<option ${m === v ? 'selected' : ''}>${m}</option>`).join('')}</select>`);
const myPid = () => S.me?.partnerId || S.partners[0]?.id;
const destSel = (id) => raw(`<select id="${id}"><option value="cash">הופקד בקופת העסק</option><option value="held">נשאר אצל השותף שקיבל (כספי העסק אצלו)</option></select>`);
const srcSel = (id, extra = '') => raw(`<select id="${id}"><option value="cash">קופת העסק</option>${S.partners.map(p => `<option value="held:${p.id}">כספי העסק אצל ${p.name.replace(/</g, '')}</option>`).join('')}${extra}</select>`);
const v = (root, id) => $('#' + id, root)?.value;

// ---------- מכירה חדשה ----------
export async function saleForm({ customerId, onDone } = {}) {
  const [customers, products] = await Promise.all([get('/api/customers'), get('/api/products')]);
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
    <div class="calc" id="calc"></div>
    <h3>צורת תשלום</h3>
    <div class="seg wide" id="pm" style="margin:8px 0 12px"><button data-v="full" class="on">תשלום מלא עכשיו</button><button data-v="credit">קרדיט בתשלום אחד</button><button data-v="installments">קרדיט בתשלומים</button></div>
    <div id="pmb"></div>
    ${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירת המכירה</button>`);
  const R = s.el;
  let mode = 'full', rows = [];
  const net = () => (Number(v(R, 'qt')) || 0) * toAg(v(R, 'up')) - toAg(v(R, 'ds'));
  const prod = () => products.find(p => p.id === Number(v(R, 'pr')));
  const calc = () => {
    const q = Number(v(R, 'qt')) || 0, p = prod(), N = net(), cost = Math.round(q * (p?.avgCost || 0));
    $('#calc', R).innerHTML = h`<div class="line"><span>${q} × ${ils(toAg(v(R, 'up')))}</span>${ils(q * toAg(v(R, 'up')))}</div>
      ${toAg(v(R, 'ds')) ? h`<div class="line"><span>הנחה</span>${ils(-toAg(v(R, 'ds')))}</div>` : ''}
      <div class="line tot"><span>מחיר העסקה</span>${ils(N)}</div>
      <div class="line small muted"><span>עלות ממוצעת במלאי (${ils(Math.round(p?.avgCost || 0))} ליחידה)</span>${ils(cost)}</div>
      <div class="line small"><span>רווח גולמי צפוי</span>${ils(N - cost)}</div>
      ${p && q > p.qty ? h`<div class="err-box">יש במלאי רק ${p.qty} יחידות</div>` : ''}`;
    if (mode === 'installments') schedSum();
  };
  const payFields = (pre) => h`<div class="grid2">${field('אמצעי תשלום', methodSel(pre + 'm'))}${field('מי קיבל את הכסף', raw(`<select id="${pre}r">${partnerOptions(v(R, 'sl') || myPid()).join('')}</select>`))}</div>${field('איפה הכסף עכשיו', destSel(pre + 'd'))}`;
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
  $('#pr', R).onchange = () => { const p = prod(); if (p) $('#up', R).value = p.plannedPrice / 100; calc(); };
  if (!customerId) $('#cu', R).onchange = () => $('#newc', R).classList.toggle('hidden', !!v(R, 'cu'));
  renderMode(); calc();
  bindSubmit(R, '#sv', async (key) => {
    const b = { productId: v(R, 'pr'), date: v(R, 'dt'), qty: v(R, 'qt'), unitPrice: v(R, 'up'), discount: v(R, 'ds'), sellerId: v(R, 'sl'), payMode: mode, note: v(R, 'nt') };
    if (customerId) b.customerId = customerId; else if (v(R, 'cu')) b.customerId = v(R, 'cu'); else b.newCustomer = { name: v(R, 'cn'), phone: v(R, 'cp') };
    if (mode === 'full') b.payment = { method: v(R, 'fm'), receivedBy: v(R, 'fr'), dest: v(R, 'fd') };
    if (mode === 'credit') b.dueDate = v(R, 'cdd');
    if (mode === 'installments') { b.down = { amount: v(R, 'dn'), method: v(R, 'dm'), receivedBy: v(R, 'dr'), dest: v(R, 'dd') }; b.schedule = rows.map(r => ({ due: r.due, amount: r.amount / 100 })); }
    const out = await api('POST', '/api/sales', b, { idem: key });
    s.close(true); toast('המכירה נשמרה'); onDone ? onDone(out) : (location.hash = `#/customer/${out.customerId}`);
  });
}

// ---------- קבלת תשלום ----------
export async function receiptForm({ customerId, onDone } = {}) {
  const customers = await get('/api/customers');
  const withDebt = customers.filter(c => c.open > 0);
  const s = sheet('קבלת תשלום', h`
    ${field('לקוח', raw(`<select id="cu">${(customerId ? customers.filter(c => c.id === customerId) : withDebt).map(c => `<option value="${c.id}">${c.name.replace(/</g, '')} · חוב ${ilsT(c.open)}</option>`).join('') || '<option value="">אין לקוחות עם חוב פתוח</option>'}</select>`))}
    <div class="grid2">${field('סכום שהתקבל', money('am'))}${field('תאריך', dateIn('dt'))}
    ${field('אמצעי תשלום', methodSel('mt'))}${field('מי מהשותפים קיבל', raw(`<select id="rb">${partnerOptions(myPid()).join('')}</select>`))}</div>
    ${field('איפה הכסף עכשיו', destSel('ds'), 'אם הכסף אצל השותף — הוא יופיע ככספי העסק המוחזקים אצלו. העברה לקופה תירשם בנפרד כהעברה פנימית.')}
    <h3>איזה חוב התשלום מכסה</h3>
    <div class="seg wide" id="am2" style="margin:8px 0"><button class="on" data-v="auto">אוטומטי — מהמוקדם למאוחר</button><button data-v="manual">בחירה ידנית</button></div>
    <div id="inst"></div>
    ${fileField('att')}
    ${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירת התקבול</button>`);
  const R = s.el; let alloc = 'auto', open = [];
  const load = async () => {
    const id = v(R, 'cu'); if (!id) return;
    const cu = await get('/api/customers/' + id);
    open = cu.sales.flatMap(sl => sl.installments.filter(i => i.open > 0).map(i => ({ ...i, saleDate: sl.date, qty: sl.units })));
    drawInst();
  };
  const drawInst = () => {
    $('#inst', R).innerHTML = h`<table class="t"><thead><tr><th>עסקה</th><th>מועד</th><th>יתרה</th><th>${alloc === 'manual' ? 'סכום לכיסוי' : 'מצב'}</th></tr></thead><tbody>
      ${open.map(i => h`<tr><td class="small">${dmy(i.saleDate)} · ${i.qty} יח׳</td><td>${dmy(i.due_date)}</td><td>${ils(i.open)}</td>
      <td>${alloc === 'manual' ? raw(`<input inputmode="decimal" data-inst="${i.id}" placeholder="0">`) : h`<span class="chip ${i.status}">${STATUS[i.status]}</span>`}</td></tr>`)}</tbody></table>
      <div class="hint">סה״כ חוב פתוח: ${ils(open.reduce((a, i) => a + i.open, 0))}</div>`;
  };
  $('#cu', R).onchange = load;
  $$('#am2 button', R).forEach(b => b.onclick = () => { alloc = b.dataset.v; $$('#am2 button', R).forEach(x => x.classList.toggle('on', x === b)); drawInst(); });
  load();
  bindSubmit(R, '#sv', async (key) => {
    const allocations = alloc === 'manual' ? $$('[data-inst]', R).filter(i => toAg(i.value) > 0).map(i => ({ installmentId: i.dataset.inst, amount: i.value })) : undefined;
    const attachment = await uploadFrom(R, 'att');
    await api('POST', '/api/receipts', { customerId: v(R, 'cu'), amount: v(R, 'am'), date: v(R, 'dt'), method: v(R, 'mt'), receivedBy: v(R, 'rb'), dest: v(R, 'ds'), allocations, note: v(R, 'nt'), attachment }, { idem: key });
    s.close(true); toast('התשלום נרשם'); onDone && onDone();
  });
}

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
export function expenseForm({ onDone, edit } = {}) {
  const cats = S.meta.categories || [];
  const s = sheet(edit ? 'עריכת הוצאה' : 'הוספת הוצאה', h`
    <div class="grid2">${field('סכום', money('am', edit ? edit.amount / 100 : ''))}${field('תאריך', dateIn('dt', edit?.date))}</div>
    ${field('קטגוריה', raw(`<input id="ct" list="cats" value="${(edit?.category || '').replace(/"/g, '&quot;')}"><datalist id="cats">${cats.map(c => `<option value="${c.replace(/"/g, '&quot;')}">`).join('')}</datalist>`))}
    ${field('תיאור', raw(`<input id="de" value="${(edit?.description || '').replace(/"/g, '&quot;')}">`))}
    ${field('מאיזה מקור שולם', raw(`<select id="sr"><option value="cash">קופת העסק</option><option value="pocket" ${edit?.source === 'pocket' ? 'selected' : ''}>מכיסו של שותף (מגיע לו החזר)</option><option value="held" ${edit?.source === 'held' ? 'selected' : ''}>מכספי העסק שאצל שותף</option></select>`))}
    <div id="pbw">${field('מי שילם', raw(`<select id="pb">${partnerOptions(edit?.paid_by ?? myPid()).join('')}</select>`))}</div>
    <div class="note-box small" id="pk"></div>
    ${fileField('att')}
    ${edit ? field('סיבת העריכה', raw('<input id="rs">')) : ''}
    <button class="btn block" id="sv">שמירה</button>`);
  const R = s.el;
  const upd = () => {
    const src = v(R, 'sr');
    $('#pbw', R).classList.toggle('hidden', src === 'cash');
    $('#pk', R).textContent = src === 'pocket' ? `לאחר השמירה יופיע ש־${ilsT(toAg(v(R, 'am')))} מגיעים ל${pname(v(R, 'pb'))} כהחזר הוצאה. ההחזר עצמו לא ייספר כהוצאה נוספת.` : 'ההוצאה תשויך לתקופה לפי תאריך ההוצאה.';
  };
  ['sr', 'pb', 'am'].forEach(id => $('#' + id, R).oninput = upd); upd();
  bindSubmit(R, '#sv', async (key) => {
    const attachment = await uploadFrom(R, 'att');
    const b = { amount: v(R, 'am'), date: v(R, 'dt'), category: v(R, 'ct'), description: v(R, 'de'), source: v(R, 'sr'), paidBy: v(R, 'sr') === 'cash' ? (edit?.paid_by ?? myPid()) : v(R, 'pb'), reason: v(R, 'rs'), version: edit?.version };
    if (attachment) b.attachment = attachment;
    await api('POST', edit ? `/api/expenses/${edit.id}/edit` : '/api/expenses', b, { idem: key });
    s.close(true); toast('ההוצאה נשמרה'); onDone && onDone();
  });
}

// ---------- רכישת מלאי ----------
export async function purchaseForm({ onDone } = {}) {
  const products = await get('/api/products');
  const s = sheet('רכישת מלאי', h`
    <div class="grid2">${field('מוצר', raw(`<select id="pr">${products.map(p => `<option value="${p.id}">${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}${field('תאריך', dateIn('dt'))}
    ${field('כמות יחידות', raw('<input id="qt" inputmode="numeric">'))}${field('עלות ליחידה', money('uc'))}
    ${field('עלויות נלוות (משלוח, מכס…)', money('ex'))}${field('מחיר מכירה מתוכנן', money('pp', products[0] ? products[0].plannedPrice / 100 : ''))}</div>
    <div class="calc" id="calc"></div>
    <h3>מי מימן את הרכישה</h3>
    <div id="fund"></div><button class="btn ghost sm" id="addf">＋ פיצול מימון</button>
    <div class="calc" id="fsum"></div>
    ${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירת הרכישה</button>`);
  const R = s.el;
  let fund = [{ source: 'cash', partnerId: '', amount: '' }];
  const total = () => (Number(v(R, 'qt')) || 0) * toAg(v(R, 'uc')) + toAg(v(R, 'ex'));
  const drawFund = () => {
    $('#fund', R).innerHTML = fund.map((f, i) => h`<div class="grid2" style="align-items:end">
      ${field('מקור', raw(`<select data-i="${i}" data-k="source"><option value="cash" ${f.source === 'cash' ? 'selected' : ''}>קופת העסק</option><option value="partner" ${f.source === 'partner' ? 'selected' : ''}>שותף שילם לספק מכיסו (השקעה)</option><option value="held" ${f.source === 'held' ? 'selected' : ''}>כספי עסק אצל שותף</option></select>`))}
      <div class="row">${f.source !== 'cash' ? raw(`<select data-i="${i}" data-k="partnerId" style="flex:1">${S.partners.map(p => `<option value="${p.id}" ${String(f.partnerId) === String(p.id) ? 'selected' : ''}>${p.name.replace(/</g, '')}</option>`).join('')}</select>`) : ''}
      <input data-i="${i}" data-k="amount" inputmode="decimal" style="flex:1" placeholder="סכום" value="${f.amount}">${fund.length > 1 ? raw(`<button class="btn ghost sm" data-del="${i}">✕</button>`) : ''}</div></div>`).join('');
    $$('#fund [data-k]', R).forEach(el => { const i = Number(el.dataset.i); if (el.dataset.k === 'partnerId' && !fund[i].partnerId) fund[i].partnerId = el.value; el.oninput = el.onchange = () => { fund[i][el.dataset.k] = el.value; if (el.dataset.k === 'source') drawFund(); sum(); }; });
    $$('#fund [data-del]', R).forEach(b => b.onclick = () => { fund.splice(Number(b.dataset.del), 1); drawFund(); });
    sum();
  };
  const sum = () => {
    const T = total(), F = fund.reduce((a, f) => a + toAg(f.amount), 0), p = products.find(x => x.id === Number(v(R, 'pr')));
    const q = Number(v(R, 'qt')) || 0;
    const newAvg = p && p.qty + q > 0 ? (p.value + T) / (p.qty + q) : 0;
    $('#calc', R).innerHTML = h`<div class="line tot"><span>עלות הרכישה</span>${ils(T)}</div>
      ${p ? h`<div class="line small"><span>עלות ממוצעת משוקללת אחרי הרכישה (${p.qty + q} יח׳)</span>${ils(Math.round(newAvg))}</div>` : ''}
      <div class="line small"><span>צפי רווח גולמי מהמלאי</span>${ils(Math.round((p?.qty + q) * (toAg(v(R, 'pp')) - newAvg)))}</div>`;
    $('#fsum', R).innerHTML = h`<div class="line"><span>סה״כ מימון</span><span class="${F === T ? 'good' : 'bad'}">${ils(F)} ${F === T ? '✓' : `(חסר ${ilsT(T - F)})`}</span></div>`;
  };
  ['qt', 'uc', 'ex', 'pp'].forEach(id => $('#' + id, R).oninput = () => { if (fund.length === 1) { fund[0].amount = total() / 100 || ''; drawFund(); } else sum(); });
  $('#pr', R).onchange = () => { const p = products.find(x => x.id === Number(v(R, 'pr'))); if (p) $('#pp', R).value = p.plannedPrice / 100; sum(); };
  $('#addf', R).onclick = () => { fund.push({ source: 'partner', partnerId: S.partners[1]?.id || '', amount: '' }); drawFund(); };
  drawFund();
  bindSubmit(R, '#sv', async (key) => {
    await api('POST', '/api/purchases', { productId: v(R, 'pr'), date: v(R, 'dt'), qty: v(R, 'qt'), unitCost: v(R, 'uc'), extraCost: v(R, 'ex'), plannedPrice: v(R, 'pp'), note: v(R, 'nt'), funding: fund.map(f => ({ ...f, amount: f.amount })) }, { idem: key });
    s.close(true); toast('הרכישה נשמרה והמלאי עודכן'); onDone && onDone();
  });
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
export function payoutForm({ kind = 'reimburse', partnerId, amount, onDone } = {}) {
  const s = sheet(KIND[kind] + ' לשותף', h`
    <div class="grid2">${field('השותף', raw(`<select id="pt">${partnerOptions(partnerId ?? myPid()).join('')}</select>`))}${field('סכום', money('am', amount ? amount / 100 : ''))}
    ${field('תאריך', dateIn('dt'))}${field('מאיפה יצא הכסף', srcSel('sr'))}</div>
    <div class="note-box small">${kind === 'reimburse' ? 'החזר הוצאה סוגר את היתרה שמגיעה לשותף, בלי לרשום הוצאה עסקית נוספת.' : kind === 'capital_return' ? 'החזר השקעה מקטין את ההון של השותף בעסק. זה לא רווח ולא הוצאה.' : 'משיכת רווח מתוך רווח שכבר הוקצה לשותף בסגירת חשבון.'}</div>
    ${fileField('att')}${field('הערה', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שמירה</button>`);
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
export function returnForm(sale, onDone) {
  const s = sheet('החזרת סחורה / ביטול מכירה', h`
    <p class="small">נשארו בעסקה ${sale.units} יחידות. הזיכוי מקטין קודם את החוב הפתוח; אם הלקוח כבר שילם יותר — יוחזר לו כסף מהמקור שתבחר.</p>
    <div class="grid2">${field('כמות להחזרה', raw(`<input id="qt" inputmode="numeric" value="${sale.units}">`))}${field('תאריך', dateIn('dt'))}</div>
    ${field('אם צריך להחזיר כסף ללקוח — מאיפה', srcSel('sr'))}
    ${field('סיבה (חובה)', raw('<input id="rs">'))}<button class="btn danger block" id="sv">רישום ההחזרה</button>`);
  bindSubmit(s.el, '#sv', async (key) => { await api('POST', `/api/sales/${sale.id}/return`, { qty: v(s.el, 'qt'), date: v(s.el, 'dt'), refundSource: v(s.el, 'sr'), reason: v(s.el, 'rs') }, { idem: key }); s.close(true); toast('ההחזרה נרשמה'); onDone(); });
}
export function customerForm(cu, onDone) {
  const s = sheet(cu ? 'עריכת לקוח' : 'לקוח חדש', h`${field('שם', raw(`<input id="nm" value="${(cu?.name || '').replace(/"/g, '&quot;')}">`))}${field('טלפון', raw(`<input id="ph" type="tel" value="${(cu?.phone || '').replace(/"/g, '&quot;')}">`))}${field('הערה', raw(`<input id="nt" value="${(cu?.note || '').replace(/"/g, '&quot;')}">`))}<button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => { const out = await api('POST', cu ? `/api/customers/${cu.id}` : '/api/customers', { name: v(s.el, 'nm'), phone: v(s.el, 'ph'), note: v(s.el, 'nt') }, { idem: key }); s.close(true); toast('נשמר'); onDone(out); });
}

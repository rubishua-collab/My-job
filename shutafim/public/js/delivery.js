// משלוח וגבייה: רישום מתוך המכירה, כרטיס מכירה עם מעקב הכסף, רישום העברת כסף, ייעוד הכסף אצל המממן, ויתרות לפי שליח ושותף.
import { api, get, h, raw, $, $$, sheet, toast, field, bindSubmit, S, ils, ilsT, dmy, dt, todayIL, toAg, refresh } from './core.js';

const W = () => !!S.me?.canWrite;
const O = () => !!S.me?.isOwner;
const escA = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pOpts = (sel) => S.partners.map(p => `<option value="${p.id}" ${Number(sel) === p.id ? 'selected' : ''}>${escA(p.name)}</option>`).join('');
const FEE = [['collection', 'השליח לקח מתוך הגבייה'], ['pocket', 'שותף שילם לשליח מכיסו'], ['held', 'שותף שילם מכספי העסק שאצלו'], ['cash', 'שולם מקופת העסק'], ['none', 'ללא עלות משלוח']];
const methods = () => (S.meta.methods || ['מזומן']).map(m => `<option>${escA(m)}</option>`).join('');
const myPid = () => S.me?.partnerId || S.partners[0]?.id;

// ---------- שדות המשלוח (בטופס מכירה חדשה, או משלוח למכירה קיימת) ----------
export async function deliveryFields(el, { getOpen, collapsible = true } = {}) {
  const holders = (await get('/api/holders')).filter(x => x.active);
  const couriers = [...holders.filter(x => x.kind === 'courier'), ...holders.filter(x => x.kind !== 'courier')];
  let on = !collapsible;
  const draw = () => {
    el.innerHTML = h`<div class="dlv-box${on ? ' on' : ''}">
      ${collapsible ? h`<div class="row" style="align-items:center"><b class="grow">🚚 משלוח וגבייה <span class="tiny muted">(לא חובה)</span></b>
        <button type="button" class="btn sm ${on ? 'ghost' : ''}" id="dl-tg">${on ? 'הסרת המשלוח' : '➕ הוספת משלוח וגבייה'}</button></div>` : ''}
      ${on ? h`<div class="grid2">
        ${field('השליח', raw(`<select id="dl-c">${couriers.map(x => `<option value="${x.id}">${escA(x.name)}${x.kind !== 'courier' ? ` (${escA(x.kindName)})` : ''}</option>`).join('')}<option value="new">＋ שליח חדש</option></select>`))}
        ${field('השותף שמנהל את המשלוח', raw(`<select id="dl-m">${pOpts(myPid())}</select>`))}</div>
        <div id="dl-nc" hidden>${field('שם השליח החדש', raw('<input id="dl-cn" placeholder="למשל: מאור">'))}</div>
        <div class="grid2">${field('עלות המשלוח לעסק', raw('<input id="dl-cost" inputmode="decimal" placeholder="0">'))}
          ${field('איך שולמו דמי המשלוח', raw(`<select id="dl-fm">${FEE.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`))}</div>
        <div id="dl-pw" hidden>${field('מי שילם לשליח', raw(`<select id="dl-fp">${pOpts(myPid())}</select>`))}</div>
        <div class="grid2">${field('כמה הלקוח מסר לשליח', raw('<input id="dl-col" inputmode="decimal" placeholder="0 = עדיין לא נגבה">'))}${field('אמצעי תשלום', raw(`<select id="dl-mt">${methods()}</select>`))}</div>
        <div class="calc" id="dl-calc"></div>` : ''}
    </div>`.s;
    $('#dl-tg', el)?.addEventListener('click', () => { on = !on; draw(); });
    if (!on) return;
    if (!couriers.length) $('#dl-c', el).value = 'new';
    const sync = () => {
      $('#dl-nc', el).hidden = $('#dl-c', el).value !== 'new';
      $('#dl-pw', el).hidden = !['pocket', 'held'].includes($('#dl-fm', el).value);
      if (!$('#dl-pw', el).hidden && !$('#dl-fp', el).dataset.touched) $('#dl-fp', el).value = $('#dl-m', el).value;
      const cost = toAg($('#dl-cost', el).value), col = toAg($('#dl-col', el).value), fm = $('#dl-fm', el).value, open = getOpen ? getOpen() : null;
      const keep = col - (fm === 'collection' ? cost : 0), cname = $('#dl-c', el).value === 'new' ? ($('#dl-cn', el).value || 'השליח') : $('#dl-c', el).selectedOptions[0]?.textContent.replace(/ \(.*\)$/, '');
      $('#dl-calc', el).innerHTML = h`${col ? h`<div class="line"><span>הלקוח מסר ל${cname}</span>${ils(col)}</div>` : ''}
        ${cost ? h`<div class="line"><span>דמי משלוח${fm === 'collection' ? ' (נלקחו מהגבייה)' : ''}</span>${ils(-cost)}</div>` : ''}
        ${col ? h`<div class="line tot"><span>נשאר אצל ${cname} למסירה</span>${ils(keep)}</div>` : ''}
        ${open !== null && col ? h`<div class="line ${open - col > 0 ? 'warn' : 'good'}"><span>${open - col > 0 ? 'נשאר ללקוח לשלם' : 'הלקוח שילם הכול'}</span>${ils(Math.max(0, open - col))}</div>` : ''}
        ${fm === 'collection' && cost && !col ? h`<div class="line small muted"><span>הוצאת המשלוח תירשם כשתירשם הגבייה</span><span></span></div>` : ''}
        ${col && cost > col && fm === 'collection' ? h`<div class="err-box">דמי המשלוח גדולים מהסכום שנגבה</div>` : ''}`;
    };
    $('#dl-fp', el).onchange = () => { $('#dl-fp', el).dataset.touched = '1'; };
    ['dl-c', 'dl-m', 'dl-fm', 'dl-cost', 'dl-col', 'dl-cn'].forEach(id => { const x = $('#' + id, el); x.oninput = x.onchange = sync; });
    sync();
  };
  draw();
  return {
    enabled: () => on,
    refresh: () => on && $('#dl-cost', el)?.oninput?.(),
    get() {
      if (!on) return null;
      const c = $('#dl-c', el).value, b = { managerId: $('#dl-m', el).value, cost: $('#dl-cost', el).value || 0, feeMode: $('#dl-fm', el).value, collected: $('#dl-col', el).value || 0, method: $('#dl-mt', el).value };
      if (c === 'new') { const name = $('#dl-cn', el).value.trim(); if (!name) throw new Error('יש להקליד את שם השליח החדש'); b.newCourier = { name }; } else b.courierId = c;
      if (['pocket', 'held'].includes(b.feeMode)) b.feePayerId = $('#dl-fp', el).value;
      if (b.feeMode === 'none') b.cost = 0;
      if (b.feeMode !== 'none' && !toAg(b.cost)) throw new Error('יש להזין את עלות המשלוח לעסק, או לבחור ״ללא עלות משלוח״');
      return b;
    },
  };
}

// משלוח למכירה קיימת
async function deliverySheet(card, onDone) {
  const s = sheet('הוספת משלוח וגבייה', h`<p class="small muted">${card.customer?.name} · מכירה ${card.sale.id} · נשאר לגבות ${ils(card.sale.open)}</p><div id="dlf"></div>${field('תאריך', raw(`<input id="dl-dt" type="date" value="${todayIL()}">`))}<button class="btn block" id="sv">שמירת המשלוח</button>`);
  const f = await deliveryFields($('#dlf', s.el), { getOpen: () => card.sale.open, collapsible: false });
  bindSubmit(s.el, '#sv', async (key) => {
    const b = f.get(); b.date = $('#dl-dt', s.el).value;
    await api('POST', `/api/sales/${card.sale.id}/delivery`, b, { idem: key });
    s.close(true); toast('המשלוח נשמר'); onDone();
  });
}

function collectSheet(d, onDone) {
  const s = sheet('נרשמה גבייה מהלקוח', h`<p class="small">${d.customer} מסר ל<b>${d.courier}</b>. נשאר ללקוח לשלם ${ils(d.customerOpen)}.</p>
    <div class="grid2">${field('כמה הלקוח מסר', raw('<input id="am" inputmode="decimal">'))}${field('אמצעי תשלום', raw(`<select id="mt">${methods()}</select>`))}</div>
    ${field('תאריך', raw(`<input id="dt" type="date" value="${todayIL()}">`))}
    <div class="hint">יירשם תשלום אחד בכרטיס הלקוח וקבלה אחת. הכסף יוצג כמוחזק אצל ${d.courier}.</div>
    <button class="btn block" id="sv">רישום הגבייה</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const r = await api('POST', `/api/deliveries/${d.id}/collect`, { amount: $('#am', s.el).value, method: $('#mt', s.el).value, date: $('#dt', s.el).value }, { idem: key });
    s.close(true); toast(`הגבייה נרשמה · קבלה ${r.receiptNo}`); onDone();
  });
}

// ---------- רישום העברת כסף: ממי, למי, כמה, מתי. מוגבל ליתרה של הגבייה הזו ----------
export function transferSheet(d, fin, onDone, fromAcc) {
  const avail = d.holders.filter(x => x.available > 0);
  if (!avail.length) return toast('אין כסף מהגבייה הזו שאפשר להעביר', true);
  const finP = fin?.[0];
  const dests = (from) => [
    ...S.partners.filter(p => `held:${p.id}` !== from).map(p => [`held:${p.id}`, `לשותף: ${p.name}${finP && finP.partnerId === p.id ? ' (מממן המלאי)' : ''}`]),
    ['cash', 'הפקדה לקופת העסק'], ['bank', 'הפקדה לחשבון הבנק'],
  ];
  const s = sheet('רישום העברת כסף', h`
    ${field('ממי עובר הכסף', raw(`<select id="fr">${avail.map(x => `<option value="${x.acc}" ${x.acc === fromAcc ? 'selected' : ''}>${escA(x.name)} · זמין ${ilsT(x.available)}</option>`).join('')}</select>`))}
    ${field('למי', raw('<select id="to"></select>'))}
    <div class="grid2">${field('סכום', raw('<input id="am" inputmode="decimal">'))}${field('תאריך', raw(`<input id="dt" type="date" value="${todayIL()}">`))}</div>
    <div class="calc" id="tc"></div>
    <div class="hint">העברה פנימית: לא נוצרת קבלה ללקוח ולא יורד מלאי. אפשר להעביר חלק ולהשאיר את היתרה אצל מי שמחזיק בה.</div>
    <button class="btn block" id="sv">רישום ההעברה</button>`);
  const R = s.el;
  const fillTo = () => {
    const from = $('#fr', R).value, prev = $('#to', R).value;
    $('#to', R).innerHTML = dests(from).map(([v, l]) => `<option value="${v}">${escA(l)}</option>`).join('');
    // ברירת מחדל: שליח → השותף שמנהל את המשלוח; שותף → מממן המלאי
    const def = from.startsWith('hold:') && d.managerId ? `held:${d.managerId}` : finP ? `held:${finP.partnerId}` : 'cash';
    $('#to', R).value = dests(from).some(([v]) => v === prev) ? prev : dests(from).some(([v]) => v === def) ? def : dests(from)[0][0];
    if (!$('#am', R).value) $('#am', R).value = avail.find(x => x.acc === from).available / 100;
    calc();
  };
  const calc = () => {
    const h0 = avail.find(x => x.acc === $('#fr', R).value), a = toAg($('#am', R).value), to = $('#to', R).selectedOptions[0]?.textContent || '';
    $('#tc', R).innerHTML = h`<div class="line"><span>זמין אצל ${h0.name}</span>${ils(h0.available)}</div><div class="line"><span>עובר ${to.replace(/^לשותף: /, 'ל')}</span>${ils(a)}</div>
      <div class="line tot"><span>יישאר אצל ${h0.name}</span>${ils(h0.available - a)}</div>${a > h0.available ? h`<div class="err-box">אפשר להעביר עד ${ils(h0.available)} מהגבייה הזו</div>` : ''}`;
  };
  $('#fr', R).onchange = () => { $('#am', R).value = ''; fillTo(); };
  $('#to', R).onchange = calc; $('#am', R).oninput = calc;
  fillTo();
  bindSubmit(R, '#sv', async (key) => {
    await api('POST', `/api/deliveries/${d.id}/transfer`, { from: $('#fr', R).value, to: $('#to', R).value, amount: $('#am', R).value, date: $('#dt', R).value }, { idem: key });
    s.close(true); toast('ההעברה נרשמה'); onDone();
  });
}

// ---------- ייעוד כסף שהגיע לשותף: החזר מימון המלאי / החזר הוצאה / רווח ----------
async function routeSheet(d, holder, fin, onDone) {
  const pid = holder.partnerId, f = fin.find(x => x.partnerId === pid);
  const needs = await get('/api/routing/needs').catch(() => []);
  const me = (Array.isArray(needs) ? needs : needs.partners || []).find(x => x.id === pid);
  const opts = [[f?.purpose || 'stock', f?.purpose === 'capital' ? 'החזר מימון המלאי (השקעה)' : 'החזר מימון המלאי'], ...(me?.expenses || []).filter(e => e.avail > 0).map(e => [`expense:${e.category}`, `החזר הוצאה: ${e.category}`]), ['profit', 'רווח שאושר']];
  const s = sheet(`ייעוד הכסף שהגיע ל${holder.name}`, h`
    <div class="calc"><div class="line"><span>התקבלו אצל ${holder.name} מהגבייה הזו</span>${ils(holder.received)}</div><div class="line tot"><span>עוד לא יועדו</span>${ils(holder.available)}</div></div>
    ${field('הסכום מיועד ל', raw(`<select id="pu">${opts.map(([v, l]) => `<option value="${escA(v)}">${escA(l)}</option>`).join('')}</select>`))}
    ${field('סכום', raw(`<input id="am" inputmode="decimal" value="${holder.available / 100}">`))}
    <div class="hint">${O() ? 'רק הסכום שמאושר כהחזר מימון מקטין את חוב העסק ל' + holder.name + ' על המלאי.' : 'ההצעה תישלח לאישור המנהל הראשי. החוב יקטן רק אחרי האישור.'}</div>
    <button class="btn block" id="sv">${O() ? 'אישור הייעוד' : 'שליחה לאישור'}</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const v = $('#pu', s.el).value, [purpose, category] = v.startsWith('expense:') ? ['expense', v.slice(8)] : [v, null];
    const r = await api('POST', `/api/deliveries/${d.id}/route`, { from: holder.acc, lines: [{ purpose, partnerId: pid, category, amount: $('#am', s.el).value }] }, { idem: key });
    s.close(true); toast(r.status === 'pending' ? 'נשלח לאישור המנהל הראשי' : 'אושר: החוב עודכן'); onDone();
  });
}

const holderRow = (x, { d, fin } = {}) => {
  const isFin = fin?.some(f => f.partnerId === x.partnerId);
  return h`<div class="line hold-row"><span>${x.kind === 'courier' ? '🛵' : x.kind === 'partner' ? '🤝' : '🏦'} ${x.name}${isFin ? h` <span class="chip tiny">מממן המלאי</span>` : ''}
    ${x.kind === 'partner' && (x.received || x.repaid) ? h`<span class="tiny muted"> · התקבלו ${ilsT(x.received)}${x.repaidStock ? ` · אושרו כהחזר מימון ${ilsT(x.repaidStock)}` : ''}${x.repaid - x.repaidStock ? ` · יועדו להחזר אחר ${ilsT(x.repaid - x.repaidStock)}` : ''}${x.reserved ? ` · ${ilsT(x.reserved)} ממתינים לאישור` : ''}</span>` : ''}</span>
    <b>${ils(x.amount)}</b></div>`;
};

// ---------- כרטיס מכירה ----------
export async function saleCardView(main, id) {
  main.innerHTML = '<p class="muted">טוען…</p>';
  const c = await get(`/api/sales/${id}/card`), sl = c.sale, sm = c.summary;
  const fin = c.financiers;
  main.innerHTML = h`<div class="row" style="align-items:center"><a href="#/customer/${c.customer.id}" class="back">→ ${c.customer.name}</a></div>
    <h2 class="page-title">מכירה ${sl.id} · ${sl.product} · ${sl.units} יח׳</h2>
    <div class="card sum-card" id="sum">
      <div class="tiles">
        <div class="tile"><span>נגבה</span><b>${ils(sm.collected)}</b></div>
        <div class="tile"><span>הוצאת משלוח</span><b>${ils(sm.fee)}</b></div>
        <div class="tile ${sl.open ? 'warn' : ''}"><span>נשאר ללקוח</span><b>${ils(sl.open)}</b></div>
      </div>
      ${sm.holders.length ? h`<div class="sec-title">איפה הכסף עכשיו</div><div class="calc" id="holders">${sm.holders.filter(x => x.amount || x.received).map(x => holderRow(x, { fin }))}</div>` : ''}
    </div>
    <div class="card"><div class="calc">
      <div class="line"><span>סכום המכירה</span><b>${ils(sl.value + sl.charges)}</b></div><div class="line"><span>שולם</span>${ils(sl.paid)}</div>
      <div class="line small muted"><span>מוכר: ${sl.seller} · ${dmy(sl.date)}</span><span></span></div>
      <div class="line small"><span>מממן המלאי: ${fin.length ? fin.map(f => `${f.name} (${f.kind === 'pocket' ? 'מכיסו, מגיע לו החזר' : 'השקעה'})`).join(', ') : 'לא ידוע (מכירה ממלאי בלי רכישת מקור)'}</span><span>${sl.sources.filter(x => x.purchaseId).map(x => h`<a class="chip src" href="#/purchase/${x.purchaseId}">רכישה ${x.purchaseId}</a>`)}</span></div>
    </div></div>
    <div id="dls">${c.deliveries.map(d => h`<div class="card dlv" data-d="${d.id}">
      <h3><span class="grow">🚚 משלוח ${d.id} · ${d.courier}</span><span class="tiny muted">${dmy(d.date)}</span></h3>
      <div class="calc">
        <div class="line"><span>השליח</span><b>${d.courier}</b></div>
        ${d.manager ? h`<div class="line"><span>השותף שמנהל את המשלוח</span><b>${d.manager}</b></div>` : ''}
        <div class="line"><span>עלות המשלוח לעסק</span>${ils(d.cost)}</div>
        ${d.cost ? h`<div class="line small muted"><span>${d.feeModeLabel}${d.cost && !d.fee ? ' · תירשם עם הגבייה' : ''}</span><span></span></div>` : ''}
        <div class="line"><span>הלקוח מסר לשליח</span>${d.collected ? ils(d.collected) : h`<span class="muted">עדיין לא נגבה</span>`}</div>
        ${d.collected ? h`<div class="line"><span>להעברה אחרי דמי המשלוח</span>${ils(d.toHandOver)}</div>` : ''}
      </div>
      ${d.holders.filter(x => x.amount || x.received).length ? h`<div class="sec-title">הכסף מהגבייה הזו</div><div class="calc">${d.holders.filter(x => x.amount || x.received).map(x => holderRow(x, { d, fin }))}</div>` : ''}
      ${W() ? h`<div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px">
        ${!d.collected ? h`<button class="btn sm" data-col="${d.id}">💵 נרשמה גבייה</button>` : ''}
        ${d.holders.some(x => x.available > 0) ? h`<button class="btn sm" data-tr="${d.id}">🔁 רישום העברת כסף</button>` : ''}
        ${d.holders.filter(x => x.kind === 'partner' && x.available > 0 && fin.some(f => f.partnerId === x.partnerId)).map(x => h`<button class="btn sm sec" data-rt="${d.id}" data-acc="${x.acc}">🎯 ייעוד הכסף אצל ${x.name}</button>`)}
      </div>` : ''}
      <details class="hist" open><summary class="small">היסטוריה (${d.history.length})</summary><ul class="list tl">
        ${d.history.map(x => h`<li class="${x.voided ? 'void' : ''}"><div class="main"><b class="wrap">${x.text}</b><span class="tiny muted">${x.date ? dmy(x.date) : ''}${x.time ? ' ' + x.time : x.at ? ' · ' + dt(x.at) : ''}${x.by ? ` · נרשם על ידי ${x.by}` : ''}</span></div>
          ${x.link ? h`<a class="tiny" href="${x.link}">קבלה</a>` : x.routingId ? h`<a class="tiny" href="#/routing/${x.routingId}">ניתוב</a>` : ''}</li>`)}
      </ul></details>
    </div>`)}</div>
    ${W() ? h`<button class="btn block sec" id="adl">${c.deliveries.length ? '➕ משלוח נוסף' : '🚚 הוספת משלוח וגבייה'}</button>` : ''}
    ${!c.deliveries.length ? h`<p class="muted small" style="margin-top:8px">למכירה הזו עדיין לא נרשם משלוח.</p>` : ''}`;
  const again = () => saleCardView(main, id);
  const dOf = (x) => c.deliveries.find(d => d.id === Number(x));
  $('#adl', main)?.addEventListener('click', () => deliverySheet(c, again));
  $$('[data-col]', main).forEach(b => b.onclick = () => collectSheet(dOf(b.dataset.col), again));
  $$('[data-tr]', main).forEach(b => b.onclick = () => transferSheet(dOf(b.dataset.tr), fin, again));
  $$('[data-rt]', main).forEach(b => b.onclick = () => { const d = dOf(b.dataset.rt); routeSheet(d, d.holders.find(x => x.acc === b.dataset.acc), fin, again); });
}

// ---------- מסך המנהל: יתרות לפי שליח ושותף ----------
export async function balancesView(main) {
  main.innerHTML = '<p class="muted">טוען…</p>';
  const rows = await get('/api/deliveries/balances');
  const total = rows.reduce((a, x) => a + x.amount, 0);
  main.innerHTML = h`<h2 class="page-title">🛵 כסף מגביות במשלוח</h2>
    <p class="small muted">כמה כסף מגביות של משלוחים נמצא כרגע אצל כל שליח, שותף או בקופה. לחיצה פותחת את המכירות שמהן מורכבת היתרה.</p>
    <div class="card"><div class="calc"><div class="line tot"><span>סה״כ</span>${ils(total)}</div></div></div>
    ${rows.length ? rows.map(x => h`<div class="card"><details><summary><span class="grow">${x.kind === 'courier' ? '🛵' : x.kind === 'partner' ? '🤝' : '🏦'} <b>${x.name}</b>${x.reserved ? h` <span class="tiny muted">(${ilsT(x.reserved)} ממתינים לאישור ייעוד)</span>` : ''}</span><b>${ils(x.amount)}</b></summary>
      <ul class="list">${x.items.map(i => h`<li class="click" data-go="#/sale/${i.saleId}"><div class="main"><b>${i.customer}</b><span class="tiny muted">מכירה ${i.saleId} · ${dmy(i.date)} · שליח: ${i.courier}</span></div><b>${ils(i.amount)}</b></li>`)}</ul></details></div>`)
    : h`<div class="card"><p class="muted">אין כרגע כסף מגביות שממתין להעברה.</p></div>`}`;
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
}

export { refresh };

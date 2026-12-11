// הוצאות ברמת העסקה והלקוח: טופס מהיר (סוג + סכום, כל השאר ממולא אוטומטית), רשימת הוצאות עם עריכה/מחיקה/אסמכתה,
// חישוב רווח לאחר הוצאות, ומרכז ההוצאות (סינון, סיכומים לפי יום/שבוע/חודש, התחשבנות שותפים, ייצוא).
import { api, h, raw, $, $$, sheet, toast, field, bindSubmit, fileField, uploadFrom, S, ils, ilsT, dmy, todayIL, toAg, pname, get, kebab, confirmAction, historySheet, refresh, esc } from './core.js';

const LS = (k, v) => { try { if (v === undefined) return localStorage.getItem('exp.' + k); localStorage.setItem('exp.' + k, v); } catch { return null; } };
const nowHM = () => new Date().toLocaleTimeString('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false });
const q = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export const types = () => S.meta.expenseTypes || ['משלוח / שליח', 'הובלה', 'דלק', 'נסיעות', 'אריזה', 'עמלת מכירה', 'עמלת סליקה', 'אחסנה', 'תיקונים', 'הוצאה אחרת'];
const BEARER = { business: 'על חשבון העסק', customer: 'על חשבון הלקוח', split: 'חלוקה עם הלקוח' };
export const srcLabel = (x) => x.source === 'hold' ? `כספי העסק אצל ${x.holderName || 'השליח'}` : x.source === 'pocket' ? `${pname(x.paidBy ?? x.paid_by)} מכיסו` : x.source === 'held' ? `כספי העסק אצל ${pname(x.paidBy ?? x.paid_by)}` : 'קופת העסק';
// החלק של הלקוח בהוצאה (טיוטה או הוצאה שנשמרה)
// הוצאה שנשמרה (יש לה מזהה) — סכומים באגורות; טיוטה בטופס — סכומים בשקלים כפי שהוקלדו
export const chargeOf = (x) => x.id ? (x.charge_amount || 0) : x.bearer === 'customer' ? toAg(x.amount) : x.bearer === 'split' ? toAg(x.chargeAmount) : 0;
export const amountOf = (x) => x.id ? x.amount : toAg(x.amount);

// ---------- טופס הוצאה ----------
// מצבים: טיוטה בתוך מכירה חדשה (onDraft) / הוצאה לעסקה (sale) / ללקוח (customer) / כללית / עריכה (edit) / שכפול (copy)
export async function expenseForm({ onDone, edit, sale, copy, customer, draft, onDraft, saleCtx } = {}) {
  const pre = edit ? { ...edit, amount: edit.amount / 100, chargeAmount: (edit.charge_amount || 0) / 100, paidBy: edit.paid_by } : copy ? { ...copy, amount: copy.amount / 100, chargeAmount: (copy.charge_amount || 0) / 100, paidBy: copy.paid_by, date: todayIL(), time: nowHM() } : draft || null;
  const isDraft = !!onDraft;
  const saved = S.meta.categories || [];
  const allTypes = [...types(), ...saved.filter(x => !types().includes(x))];
  let link = isDraft ? { saleId: 'new' } : sale ? { customerId: sale.customerId || null, saleId: sale.id, label: sale.label }
    : edit?.customer_id ? { customerId: edit.customer_id, saleId: edit.sale_id || null, label: edit.customerName }
      : customer ? { customerId: customer.id, saleId: null, label: customer.name } : null;
  const fixedLink = isDraft || !!sale;
  const src0 = pre?.source || 'cash', pb0 = pre?.paidBy ?? (Number(LS('pb')) || S.me?.partnerId || S.partners[0]?.id);
  const bearer0 = pre?.bearer || (pre?.charge_amount ? (pre.charge_amount >= pre.amount * 100 ? 'customer' : 'split') : 'business');
  const s = sheet(edit ? 'עריכת הוצאה' : copy ? 'שכפול הוצאה' : '➕ הוספת הוצאה', h`
    ${isDraft ? h`<div class="note-box small">ההוצאה תשויך לעסקה ולמכירה הזו ותופחת מהרווח שלה.</div>`
      : sale ? h`<div class="note-box small">הוצאה לעסקה של <b>${sale.label}</b></div>` : h`
      <div class="seg wide" id="mode" style="margin-bottom:10px"><button type="button" data-v="general" class="${link ? '' : 'on'}">הוצאה כללית</button><button type="button" data-v="customer" class="${link ? 'on' : ''}">ללקוח / לעסקה</button></div>
      <div id="cuw" class="${link ? '' : 'hidden'}">
        ${field('לקוח', raw(`<input id="cq" placeholder="חיפוש לפי שם או טלפון" autocomplete="off" value="${q(link?.label || '')}">`))}<div id="cr"></div>
        <div id="sw"></div>
      </div>`}
    <label class="f"><span>סוג ההוצאה <b class="bad">*</b></span>
      <div class="chips" id="ty">${raw(allTypes.map(t => `<button type="button" class="chip ${pre?.category === t ? 'on' : ''}" data-t="${q(t)}">${q(t)}</button>`).join(''))}</div>
      <input id="ct" list="ex-cats" placeholder="או הקלד סוג חדש" value="${q(pre?.category || '')}" autocomplete="off"><datalist id="ex-cats">${raw(allTypes.map(c => `<option value="${q(c)}">`).join(''))}</datalist>
      <div class="hint hidden" id="ctn"><label class="row small" style="gap:6px"><input type="checkbox" id="svc" checked> לשמור את הסוג החדש לשימוש עתידי</label></div>
    </label>
    ${field(raw('סכום ההוצאה (₪) <b class="bad">*</b>'), raw(`<input id="am" inputmode="decimal" class="big-in" placeholder="0" value="${pre?.amount ?? ''}">`))}
    <div id="brw" class="${link?.saleId ? '' : 'hidden'}">
      <label class="f"><span>מי נושא בעלות</span>
      <div class="seg wide" id="br">${raw(Object.entries(BEARER).map(([v, l]) => `<button type="button" data-v="${v}" class="${bearer0 === v ? 'on' : ''}">${l}</button>`).join(''))}</div></label>
      <div id="chw" class="${bearer0 === 'split' ? '' : 'hidden'}">${field('החלק של הלקוח (₪)', raw(`<input id="cha" inputmode="decimal" value="${pre?.chargeAmount || ''}">`))}</div>
      <div class="hint" id="brh"></div>
    </div>
    <label class="f"><span>מי שילם</span>
      <div class="seg wide" id="sr">${raw([['cash', 'קופת העסק'], ['pocket', 'שותף מכיסו'], ['held', 'כספי העסק אצל שותף']].map(([v, l]) => `<button type="button" data-v="${v}" class="${src0 === v ? 'on' : ''}">${l}</button>`).join(''))}</div>
      <select id="pb" class="${src0 === 'cash' ? 'hidden' : ''}" style="margin-top:6px">${raw(S.partners.map(p => `<option value="${p.id}" ${Number(pb0) === p.id ? 'selected' : ''}>${q(p.name)}</option>`).join(''))}</select>
      <div class="hint" id="pk"></div></label>
    <details class="more" ${pre && (pre.payee || pre.description || pre.attachment) ? 'open' : ''}><summary class="small">פרטים נוספים (לא חובה) — מועד, למי שולם, אמצעי תשלום, הערות, אסמכתה</summary>
      <div class="grid2">${field('תאריך', raw(`<input id="dt" type="date" value="${pre?.date || todayIL()}">`))}${field('שעה', raw(`<input id="tm" type="time" value="${pre?.time ?? (edit ? '' : nowHM())}">`))}</div>
      <div class="grid2">${field('למי שולם', raw(`<input id="py" placeholder="למשל: שליח, תחנת דלק" value="${q(pre?.payee || '')}">`))}
      ${field('אמצעי תשלום', raw(`<select id="mt"><option value="">—</option>${S.meta.methods.map(m => `<option ${m === (pre?.method ?? (edit ? '' : LS('mt') || 'מזומן')) ? 'selected' : ''}>${q(m)}</option>`).join('')}</select>`))}</div>
      ${field('הערות', raw(`<input id="de" value="${q(pre?.description || '')}">`))}
      ${pre?.attachment ? h`<p class="small">📎 <a href="/api/files/${pre.attachment}" target="_blank">אסמכתה קיימת</a> — אפשר להחליף:</p>` : ''}
      ${fileField('att', 'צילום קבלה או אסמכתה')}
      ${edit ? field('סיבת השינוי (לא חובה)', raw('<input id="rs">')) : ''}
    </details>
    <div id="fe"></div>
    <button class="btn block" id="sv" type="button">${isDraft ? 'הוספה לעסקה' : 'שמירת ההוצאה'}</button>`);
  const R = s.el;
  const val = (id) => $('#' + id, R)?.value ?? '';
  let src = src0, bearer = bearer0;
  const upd = () => {
    $('#pb', R).classList.toggle('hidden', src === 'cash');
    const a = toAg(val('am'));
    $('#pk', R).textContent = src === 'pocket' ? `העסק יחזיר ל${pname(val('pb'))} ${a ? ilsT(a) : 'את הסכום'} — ההחזר מנוהל בנפרד ולא מוריד את הרווח פעם נוספת.` : src === 'held' ? `שולם מכספי העסק שמוחזקים אצל ${pname(val('pb'))}.` : '';
    $('#chw', R).classList.toggle('hidden', bearer !== 'split');
    const ch = bearer === 'customer' ? a : bearer === 'split' ? toAg(val('cha')) : 0;
    $('#brh', R).textContent = bearer === 'business' ? 'מקטין את הרווח בלבד. חוב הלקוח לא משתנה.' : bearer === 'customer' ? `יתווסף חיוב של ${ilsT(a)} לחוב הלקוח (מוצג בנפרד). הרווח לא משתנה.` : `הלקוח יחויב ב־${ilsT(ch)} והעסק יישא ב־${ilsT(Math.max(a - ch, 0))}.`;
    const c = val('ct').trim(); $('#ctn', R).classList.toggle('hidden', !c || allTypes.includes(c));
  };
  $$('#ty [data-t]', R).forEach(b => b.onclick = () => { $('#ct', R).value = b.dataset.t; $$('#ty [data-t]', R).forEach(x => x.classList.toggle('on', x === b)); upd(); $('#am', R).focus(); });
  $('#ct', R).oninput = () => { $$('#ty [data-t]', R).forEach(x => x.classList.toggle('on', x.dataset.t === val('ct'))); upd(); };
  $$('#sr button', R).forEach(b => b.onclick = () => { src = b.dataset.v; $$('#sr button', R).forEach(x => x.classList.toggle('on', x === b)); upd(); });
  $$('#br button', R).forEach(b => b.onclick = () => { bearer = b.dataset.v; $$('#br button', R).forEach(x => x.classList.toggle('on', x === b)); upd(); });
  ['am', 'pb', 'cha'].forEach(id => { const el = $('#' + id, R); if (el) el.oninput = upd; });
  $('#pb', R).onchange = upd;
  upd();
  // שיוך ללקוח ולעסקה (הוצאה עצמאית)
  const showBearer = () => { $('#brw', R).classList.toggle('hidden', !link?.saleId); if (!link?.saleId) { bearer = 'business'; $$('#br button', R).forEach(x => x.classList.toggle('on', x.dataset.v === 'business')); upd(); } };
  const pickCustomer = async (cid, name) => {
    link = { customerId: cid, saleId: link?.customerId === cid ? link.saleId : null, label: name };
    $('#cq', R).value = name; $('#cr', R).innerHTML = '';
    const c = await get('/api/customers/' + cid);
    $('#sw', R).innerHTML = h`${field('לאיזו עסקה', raw(`<select id="sa"><option value="">ללקוח בלבד (בלי עסקה מסוימת)</option>${c.sales.slice().reverse().map(x => `<option value="${x.id}" ${link.saleId === x.id ? 'selected' : ''}>${dmy(x.date)} · ${q(x.product || '')} · ${x.units} יח׳ · ${ilsT(x.value)}</option>`).join('')}</select>`), 'חיוב הלקוח אפשרי רק בהוצאה לעסקה מסוימת')}`.s;
    $('#sa', R).onchange = () => { link.saleId = Number($('#sa', R).value) || null; showBearer(); };
    showBearer();
  };
  if (!fixedLink) {
    $$('#mode button', R).forEach(b => b.onclick = () => { $$('#mode button', R).forEach(x => x.classList.toggle('on', x === b)); $('#cuw', R).classList.toggle('hidden', b.dataset.v !== 'customer'); if (b.dataset.v === 'general') { link = null; showBearer(); } });
    let t; $('#cq', R).oninput = () => { clearTimeout(t); t = setTimeout(async () => {
      const qq = $('#cq', R).value.trim(); if (qq.length < 2) { $('#cr', R).innerHTML = ''; return; }
      const list = await get('/api/customers?q=' + encodeURIComponent(qq));
      $('#cr', R).innerHTML = h`<ul class="list pick">${list.slice(0, 8).map(c => h`<li class="click" data-c="${c.id}" data-n="${c.name}"><b>${c.name}</b><span class="tiny muted num">${c.phone || ''}</span></li>`)}</ul>`.s;
      $$('[data-c]', R).forEach(li => li.onclick = () => pickCustomer(Number(li.dataset.c), li.dataset.n));
    }, 200); };
    if (link?.customerId) pickCustomer(link.customerId, link.label || '');
  }
  const collect = () => {
    const cat = val('ct').trim(), a = toAg(val('am'));
    if (!cat) throw new Error('יש לבחור או להקליד סוג הוצאה');
    if (!(a > 0)) throw new Error('יש להזין סכום הוצאה');
    if (bearer === 'split') { const ch = toAg(val('cha')); if (!(ch > 0 && ch < a)) throw new Error('בחלוקה: החלק של הלקוח צריך להיות גדול מאפס וקטן מסכום ההוצאה'); }
    if (src !== 'cash') LS('pb', val('pb')); if (val('mt')) LS('mt', val('mt'));
    return { category: cat, amount: val('am'), date: val('dt'), time: val('tm'), source: src, paidBy: src === 'cash' ? null : Number(val('pb')), payee: val('py'), method: val('mt'), description: val('de'),
      bearer: link?.saleId ? bearer : 'business', chargeAmount: bearer === 'split' ? val('cha') : undefined, saveCategory: $('#svc', R)?.checked !== false };
  };
  if (isDraft) {
    $('#sv', R).onclick = async () => {
      try {
        const d = collect();
        const att = await uploadFrom(R, 'att'); d.attachment = att || pre?.attachment || null;
        s.close(true); onDraft(d);
      } catch (e) { $('#fe', R).innerHTML = h`<div class="err-box">${e.message}</div>`.s; }
    };
    return;
  }
  bindSubmit(R, '#sv', async (key) => {
    const b = collect();
    const att = await uploadFrom(R, 'att'); if (att) b.attachment = att;
    const L = link || { customerId: null, saleId: null };
    b.saleId = L.saleId || null; b.customerId = L.customerId || null;
    if (edit) { b.version = edit.version; b.reason = val('rs'); await api('POST', `/api/expenses/${edit.id}/edit`, b, { idem: key }); }
    else await api('POST', '/api/expenses', b, { idem: key });
    s.close(true); toast(edit ? 'ההוצאה עודכנה' : 'ההוצאה נשמרה'); onDone ? onDone() : refresh();
  });
}

// ---------- מחיקה (באישור) ושחזור ----------
export async function deleteExpense(e, onDone = refresh) {
  const reason = await confirmAction({ title: 'מחיקת הוצאה', what: 'הוצאה', name: `${e.category}${e.description ? ' · ' + e.description : ''} · ${dmy(e.date)}`, amount: e.amount, restorable: !!S.me?.isOwner,
    effects: ['ההוצאה תוסר מהרווח של העסקה, הלקוח, התקופה וחלוקת הרווחים', e.source === 'pocket' ? `ההחזר המגיע ל${e.paidByName} יקטן` : 'הכסף חוזר למקור שממנו שולם', ...(e.charge_amount ? [`החיוב של הלקוח (${ilsT(e.charge_amount)}) יבוטל והחוב שלו יקטן`] : []), 'נשמר תיעוד מלא: מי מחק, מתי ולמה'] });
  if (reason === null) return;
  await api('POST', `/api/void/expenses/${e.id}`, { reason });
  toast('ההוצאה נמחקה והחשבון עודכן'); await onDone();
}
export async function restoreExpense(e, onDone = refresh) {
  const ok = await confirmAction({ title: 'שחזור הוצאה', what: 'הוצאה', name: `${e.category} · ${dmy(e.date)}`, amount: e.amount, needReason: false, danger: false, okLabel: 'שחזור',
    effects: ['ההוצאה תירשם מחדש באותם פרטים', ...(e.charge_amount ? ['החיוב של הלקוח יירשם מחדש'] : []), 'הרווח, הקופה וחשבונות השותפים יתעדכנו'] });
  if (ok === null) return;
  await api('POST', `/api/expenses/${e.id}/restore`, {});
  toast('ההוצאה שוחזרה'); await onDone();
}

// שורת הוצאה עם פעולות: ✏️ עריכה, 🗑️ מחיקה, 📎 אסמכתה (+ תפריט ⋮)
export function expenseRow(e, { canWrite, onDone = refresh, showLink = false, customerName } = {}) {
  const ch = e.charge_amount || 0;
  return h`<li class="exp-row${e.voided_at ? ' voided' : ''}" data-x="${e.id}"><div class="main">
      <div class="row" style="gap:6px"><b class="grow ${e.voided_at ? 'diff-from' : ''}">${e.category}</b><b class="num">${ils(e.amount)}</b></div>
      <span class="tiny muted">${dmy(e.date)}${e.time ? ' ' + e.time : ''} · ${e.sourceName}${e.payee ? ' · שולם ל' + e.payee : ''}${e.method ? ' · ' + e.method : ''}${showLink && e.customerName ? ` · ${e.customerName}${e.saleLabel ? ' (' + e.saleLabel + ')' : ''}` : ''}</span>
      ${e.description ? h`<span class="tiny">${e.description}</span>` : ''}
      <span class="tiny">${ch ? h`<span class="chip planned">${ch >= e.amount ? 'על חשבון הלקוח' : `הלקוח ${ilsT(ch)} · העסק ${ilsT(e.amount - ch)}`}</span> ` : ''}${e.reimbStatus ? h`<span class="chip ${e.reimbStatus === 'done' ? 'paid' : 'warn'}">${e.reimbStatus === 'done' ? 'הוחזר לשותף' : e.reimbStatus === 'partial' ? `הוחזר חלקית · נותרו ${ilsT(e.reimbLeft)}` : 'טרם הוחזר לשותף'}</span>` : ''}${e.voided_at ? h`<span class="chip void">נמחקה: ${e.void_reason}</span>` : ''}${e.version > 1 ? h` <span class="tiny muted">נערכה</span>` : ''}</span>
    </div>
    <div class="exp-act">${e.attachment ? h`<a class="icon-btn" href="/api/files/${e.attachment}" target="_blank" title="צפייה באסמכתה" aria-label="צפייה באסמכתה">📎</a>` : ''}
    ${canWrite && !e.voided_at ? h`<button class="icon-btn" data-xe-ed="${e.id}" aria-label="עריכה" title="עריכה">✏️</button><button class="icon-btn" data-xe-del="${e.id}" aria-label="מחיקה" title="מחיקה">🗑️</button>` : ''}
    ${kebab([
      { icon: '📋', label: 'שכפול (הוצאה חדשה באותם פרטים)', hide: !canWrite, fn: () => expenseForm({ copy: e, onDone }) },
      { icon: '📜', label: 'היסטוריית שינויים', hide: !S.me?.isOwner, fn: () => historySheet('expense', e.id, 'היסטוריית ההוצאה') },
      { icon: '♻️', label: 'שחזור ההוצאה', hide: !S.me?.isOwner || !e.voided_at, fn: () => restoreExpense(e, onDone) },
    ], { label: 'פעולות על ההוצאה' })}</div></li>`;
}
export function bindExpenseRows(root, list, { onDone = refresh, customerName } = {}) {
  $$('[data-xe-ed]', root).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); const e = list.find(x => x.id === Number(b.dataset.xeEd)); expenseForm({ edit: { ...e, customerName: customerName || e.customerName }, onDone }); });
  $$('[data-xe-del]', root).forEach(b => b.onclick = (ev) => { ev.stopPropagation(); deleteExpense(list.find(x => x.id === Number(b.dataset.xeDel)), onDone).catch(er => toast(er.message, true)); });
}

// חישוב הרווח: מחיר, עלות, רווח גולמי, פירוט הוצאות, סה״כ, רווח לאחר הוצאות ואחוז — ירוק ברווח, אדום בהפסד
export function profitBlock({ price, cost, list, label = 'מחיר העסקה' }) {
  const tot = list.reduce((a, e) => a + amountOf(e), 0), ch = list.reduce((a, e) => a + chargeOf(e), 0);
  const gross = price - cost, after = gross - tot + ch, pct = price + ch ? Math.round(after / (price + ch) * 1000) / 10 : 0;
  return h`<div class="line"><span>${label}</span>${ils(price)}</div>
    <div class="line"><span>עלות הסחורה</span>${ils(cost)}</div>
    <div class="line tot"><span>רווח גולמי</span>${ils(gross)}</div>
    ${list.length ? h`<div class="line small muted" style="margin-top:6px"><span><b>פירוט הוצאות</b></span><span></span></div>
      ${list.map(e => h`<div class="line small"><span>${e.category}${chargeOf(e) ? h` <span class="tiny muted">(${chargeOf(e) >= amountOf(e) ? 'על חשבון הלקוח' : `הלקוח ${ilsT(chargeOf(e))}`})</span>` : ''}</span>${ils(amountOf(e))}</div>`)}
      <div class="line"><span>סה״כ הוצאות</span>${ils(tot)}</div>
      ${ch ? h`<div class="line small"><span>מתוכן על חשבון הלקוח (נוסף לחוב שלו)</span>${ils(ch)}</div>` : ''}` : ''}
    <div class="line tot big profit-final ${after < 0 ? 'loss' : 'gain'}"><span>${list.length ? 'רווח לאחר הוצאות' : 'רווח'}</span><b>${ils(after)}</b></div>
    <div class="line small ${after < 0 ? 'bad' : 'good'}"><span>אחוז רווח${list.length ? ' לאחר הוצאות' : ''}</span><b>${pct.toLocaleString('he-IL')}%</b></div>`;
}

// ---------- מרכז ההוצאות ----------
const weekStart = (d) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - x.getUTCDay() + (S.settings?.weekStart || 0) - (x.getUTCDay() < (S.settings?.weekStart || 0) ? 7 : 0)); return x.toISOString().slice(0, 10); };
export async function expensesCenter(main, qs0, { periodBar, currentPeriod, W }) {
  const p = currentPeriod();
  const F = Object.fromEntries(['customer', 'partner', 'category', 'method', 'reimb', 'min', 'max', 'q', 'sale', 'link', 'voided'].map(k => [k, qs0.get(k) || sessionStorage.getItem('xf.' + k) || '']));
  if (qs0.get('sale')) F.sale = qs0.get('sale');
  const group = sessionStorage.getItem('xf.group') || 'day';
  const [customers] = await Promise.all([get('/api/customers?archived=all')]);
  const reload = () => expensesCenter(main, qs0, { periodBar, currentPeriod, W });
  const active = Object.entries(F).filter(([k, v]) => v && k !== 'sale').length + (F.sale ? 1 : 0);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">הוצאות</h1>${W() ? h`<button class="btn sm" id="ne">➕ הוספת הוצאה</button>` : ''}</div>
    <div id="pb"></div>
    <details class="card filters" ${active ? 'open' : ''}><summary><b>סינון וחיפוש</b>${active ? h` <span class="chip planned">${active} פעילים</span>` : ''}</summary>
      ${field('חיפוש חופשי', raw(`<input id="f-q" value="${q(F.q)}" placeholder="סוג, הערה, למי שולם, לקוח…">`))}
      <div class="grid2">
        ${field('לקוח', raw(`<select id="f-customer"><option value="">כל הלקוחות</option>${customers.map(c => `<option value="${c.id}" ${String(c.id) === F.customer ? 'selected' : ''}>${q(c.name)}</option>`).join('')}</select>`))}
        ${field('שיוך', raw(`<select id="f-link"><option value="">הכול</option><option value="customer" ${F.link === 'customer' ? 'selected' : ''}>ללקוח / לעסקה</option><option value="general" ${F.link === 'general' ? 'selected' : ''}>הוצאות כלליות</option></select>`))}
        ${field('שותף ששילם מכיסו', raw(`<select id="f-partner"><option value="">כולם</option>${S.partners.map(x => `<option value="${x.id}" ${String(x.id) === F.partner ? 'selected' : ''}>${q(x.name)}</option>`).join('')}</select>`))}
        ${field('מצב החזר לשותף', raw(`<select id="f-reimb"><option value="">הכול</option><option value="open" ${F.reimb === 'open' ? 'selected' : ''}>טרם הוחזרו</option><option value="done" ${F.reimb === 'done' ? 'selected' : ''}>הוחזרו</option></select>`))}
        ${field('סוג הוצאה', raw(`<select id="f-category"><option value="">כל הסוגים</option>${[...types(), ...(S.meta.categories || [])].map(c => `<option ${c === F.category ? 'selected' : ''}>${q(c)}</option>`).join('')}</select>`))}
        ${field('אמצעי תשלום', raw(`<select id="f-method"><option value="">הכול</option>${S.meta.methods.map(m => `<option ${m === F.method ? 'selected' : ''}>${q(m)}</option>`).join('')}</select>`))}
        ${field('סכום מ־', raw(`<input id="f-min" inputmode="decimal" value="${q(F.min)}">`))}${field('עד', raw(`<input id="f-max" inputmode="decimal" value="${q(F.max)}">`))}
      </div>
      <label class="row small" style="gap:6px;margin:4px 0 10px"><input type="checkbox" id="f-voided" ${F.voided === 'all' ? 'checked' : ''}> להציג גם הוצאות שנמחקו</label>
      ${F.sale ? h`<p class="small">מסונן לעסקה אחת · <a href="javascript:void 0" id="f-nosale">ביטול</a></p>` : ''}
      <div class="row"><button class="btn sm grow" id="f-go" type="button">החלת הסינון</button><button class="btn sm sec" id="f-clear" type="button">ניקוי</button></div>
    </details>
    <div id="ex-sum"></div><div id="ex-set"></div><div class="card" id="el"><p class="muted">טוען…</p></div>`;
  periodBar($('#pb', main), reload);
  const save = () => { for (const k of Object.keys(F)) { const el = $('#f-' + k, main); if (el) F[k] = el.type === 'checkbox' ? (el.checked ? 'all' : '') : el.value.trim(); sessionStorage.setItem('xf.' + k, F[k]); } };
  $('#f-go', main).onclick = () => { save(); reload(); };
  $('#f-clear', main).onclick = () => { for (const k of Object.keys(F)) sessionStorage.removeItem('xf.' + k); if (qs0.get('sale')) location.hash = '#/expenses'; else reload(); };
  if ($('#f-nosale', main)) $('#f-nosale', main).onclick = () => { location.hash = '#/expenses'; };
  if ($('#ne', main)) $('#ne', main).onclick = () => expenseForm({ onDone: reload });
  const params = new URLSearchParams({ from: p.from, to: p.to });
  for (const [k, v] of Object.entries(F)) if (v) params.set(k, v);
  const [rows, st] = await Promise.all([get('/api/expenses?' + params), get(`/api/expenses/settlement?from=${p.from}&to=${p.to}`).catch(() => null)]);
  const live = rows.filter(r => !r.voided_at);
  const tot = live.reduce((a, r) => a + r.amount, 0), ch = live.reduce((a, r) => a + (r.charge_amount || 0), 0), pocket = live.filter(r => r.source === 'pocket').reduce((a, r) => a + r.amount, 0);
  // סיכום לפי יום / שבוע / חודש
  const key = (d) => group === 'month' ? d.slice(0, 7) : group === 'week' ? weekStart(d) : d;
  const lab = (k) => group === 'month' ? `${k.slice(5, 7)}/${k.slice(0, 4)}` : group === 'week' ? `שבוע מ־${dmy(k)}` : dmy(k);
  const buckets = {}; for (const r of live) (buckets[key(r.date)] ||= { n: 0, a: 0 }, buckets[key(r.date)].n++, buckets[key(r.date)].a += r.amount);
  const cats = {}; for (const r of live) cats[r.category] = (cats[r.category] || 0) + r.amount;
  $('#ex-sum', main).innerHTML = h`<div class="card"><h3>סיכום הוצאות ${dmy(p.from)}–${dmy(p.to)}</h3>
    <div class="tiles" style="margin-bottom:8px">
      <div class="tile"><span class="k">סה״כ הוצאות</span><span class="v">${ils(tot)}</span><span class="s">${live.length} הוצאות</span></div>
      <div class="tile"><span class="k">על חשבון העסק</span><span class="v">${ils(tot - ch)}</span></div>
      ${ch ? h`<div class="tile"><span class="k">חויבו ללקוחות</span><span class="v">${ils(ch)}</span></div>` : ''}
      <div class="tile"><span class="k">שולמו מכיס שותפים</span><span class="v">${ils(pocket)}</span></div>
    </div>
    <div class="seg" id="grp" style="margin-bottom:6px">${raw([['day', 'יומי'], ['week', 'שבועי'], ['month', 'חודשי']].map(([v, l]) => `<button type="button" data-v="${v}" class="${group === v ? 'on' : ''}">${l}</button>`).join(''))}</div>
    <div class="calc">${Object.keys(buckets).sort().reverse().map(k => h`<div class="line small"><span>${lab(k)} <span class="tiny muted">(${buckets[k].n})</span></span>${ils(buckets[k].a)}</div>`)}${!live.length ? h`<p class="muted small">אין הוצאות בטווח.</p>` : ''}</div>
    ${Object.keys(cats).length ? h`<details><summary class="small">לפי סוג הוצאה</summary><div class="calc">${Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => h`<div class="line small"><span>${k}</span>${ils(v)}</div>`)}</div></details>` : ''}
    <div class="row" style="margin-top:8px"><a class="btn sm sec" href="/api/expenses.csv?${esc(params.toString())}" download>ייצוא לאקסל</a><button class="btn sm sec" type="button" id="prt">הדפסה / PDF</button></div></div>`;
  $$('#grp button', main).forEach(b => b.onclick = () => { sessionStorage.setItem('xf.group', b.dataset.v); reload(); });
  $('#prt', main).onclick = () => window.print();
  // התחשבנות שותפים לתקופה
  if (st) $('#ex-set', main).innerHTML = h`<div class="card"><h3>התחשבנות שותפים בתקופה</h3>
    <table class="t"><thead><tr><th>שותף</th><th>שילם מכיסו</th><th>הוחזר לו</th><th>יתרת החזר</th><th>חלק ברווח</th></tr></thead><tbody>
    ${st.partners.map(x => h`<tr><td>${x.name}<div class="tiny muted">${x.pct}%</div></td><td>${ils(x.pocketPeriod)}</td><td>${ils(x.reimbursedPeriod)}</td><td class="${x.due > 0 ? 'warn' : ''}">${ils(x.due)}</td><td class="${x.share < 0 ? 'bad' : ''}">${ils(x.share)}</td></tr>`)}</tbody></table>
    <div class="calc"><div class="line"><span>מכירות</span>${ils(st.sales)}</div><div class="line"><span>עלות הסחורה</span>${ils(-st.cogs)}</div>
      <div class="line"><span>סך ההוצאות המשותפות</span>${ils(-st.expenses)}</div>
      <div class="line tot big profit-final ${st.profit < 0 ? 'loss' : 'gain'}"><span>הרווח הסופי לחלוקה</span><b>${ils(st.profit)}</b></div></div>
    <p class="tiny muted">ההוצאות מופחתות מהרווח המשותף לפני החלוקה. החזר לשותף ששילם מכיסו מנוהל בנפרד ואינו מופחת שוב. ״יתרת החזר״ — נכון לסוף התקופה (כולל רכישות שהשותף שילם מכיסו).</p></div>`;
  const focus = Number(qs0.get('id'));
  $('#el', main).innerHTML = rows.length ? h`<ul class="list exp-list">${rows.map(e => expenseRow(e, { canWrite: W(), onDone: reload, showLink: true }))}</ul>` : h`<p class="muted small">לא נמצאו הוצאות לפי הסינון.</p>`;
  bindExpenseRows(main, rows, { onDone: reload });
  if (focus) { const li = $(`[data-x="${focus}"]`, main); if (li) { li.style.background = '#fff8e6'; li.scrollIntoView({ block: 'center' }); } }
}

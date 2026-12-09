// ניתוב כספים: עורך הניתוב בקבלת תשלום, מרכז האישורים של המנהל, פרטי ניתוב, חשבון שותף מפורט וקבלה פנימית.
import { api, get, h, raw, $, $$, S, sheet, toast, field, ils, ilsT, dmy, dt, toAg, esc, bindSubmit, refresh } from './core.js';

const O = () => !!S.me?.isOwner;
const W = () => !!S.me?.canWrite;
const ownerName = () => S.me?.ownerName || (O() ? S.me.name : 'המנהל הראשי');
const STOCK = 'רכישת מלאי';
const PURPOSE = { stock: 'החזר רכישת מלאי', expense: 'החזר הוצאות ששולמו מהכיס', capital: 'החזר השקעה', profit: 'תשלום רווח שאושר', cash: 'הפקדה לקופת העסק', bank: 'הפקדה לחשבון הבנק' };
const lineName = (l) => `${PURPOSE[l.purpose]}${l.partnerId ? ` ל${l.partnerName || S.partners.find(p => p.id === Number(l.partnerId))?.name || ''}` : ''}${l.purpose === 'expense' ? ` · ${l.category}` : ''}`;
const chipOf = (st) => ({ pending: 'warn', approved: 'paid', rejected: 'overdue', cancelled: '', reversed: '' })[st] || '';

// ---------- עורך הניתוב ----------
// getAmount() באגורות, getSrc() = cash / bank / held:<שותף> / hold:<עובד>. receiptId — לניתוב קבלה קיימת.
export async function routingEditor(el, { getAmount, getSrc, receiptId = null }) {
  let N = await get('/api/routing/needs');
  let lines = [], dirty = false, unrouted = 0, timer = null, srcName = '';
  const partnerOf = (id) => N.partners.find(p => p.id === Number(id));
  const availOf = (l) => {
    const p = partnerOf(l.partnerId); if (!p) return Infinity;
    if (l.purpose === 'stock') return p.stock.avail;
    if (l.purpose === 'expense') return p.expenses.find(e => e.category === l.category)?.avail || 0;
    if (l.purpose === 'capital') return p.capital.avail;
    if (l.purpose === 'profit') return p.profit.avail;
    return Infinity;
  };
  const needsTransfer = (l) => (l.partnerId ? getSrc() !== `held:${l.partnerId}` : getSrc() !== l.purpose);
  const options = () => {
    const out = [];
    for (const p of N.partners) {
      if (p.stock.avail > 0) out.push({ purpose: 'stock', partnerId: p.id, category: STOCK, label: `${p.name} · ${PURPOSE.stock} (נותרו ${ilsT(p.stock.avail)})` });
      for (const e of p.expenses) if (e.avail > 0) out.push({ purpose: 'expense', partnerId: p.id, category: e.category, label: `${p.name} · החזר ${e.category} (נותרו ${ilsT(e.avail)})` });
      if (p.capital.avail > 0) out.push({ purpose: 'capital', partnerId: p.id, label: `${p.name} · ${PURPOSE.capital} (אפשר עד ${ilsT(p.capital.avail)})` });
      if (p.profit.avail > 0) out.push({ purpose: 'profit', partnerId: p.id, label: `${p.name} · ${PURPOSE.profit} (${ilsT(p.profit.avail)})` });
    }
    out.push({ purpose: 'cash', label: getSrc() === 'cash' ? 'נשאר בקופת העסק' : PURPOSE.cash }, { purpose: 'bank', label: getSrc() === 'bank' ? 'נשאר בחשבון הבנק' : PURPOSE.bank });
    return out;
  };
  const key = (l) => `${l.purpose}|${l.partnerId || ''}|${l.purpose === 'expense' ? l.category : ''}`;
  el.innerHTML = h`<div class="card route-ed" id="red"><h3>ניתוב הכסף</h3>
    <p class="tiny muted">לאן מיועד הכסף שהתקבל. ${O() ? 'הניתוב שלך מאושר ומבוצע מיד.' : `הניתוב יישלח לאישור ${ownerName()}; הקבלה וחוב הלקוח מתעדכנים מיד, וההתחשבנות בין השותפים — רק אחרי האישור.`}</p>
    <div class="rt-sum"><div><span>התקבל</span><b id="r-got"></b></div><div><span>נותב</span><b id="r-rt"></b></div><div><span>טרם נותב</span><b id="r-left"></b></div></div>
    <div class="tiny muted" id="r-src"></div>
    <div id="r-lines"></div>
    <div class="row" style="gap:6px;margin-top:6px"><select id="r-add" class="grow"></select><button type="button" class="btn sm sec" id="r-addb">הוספה</button></div>
    <button type="button" class="btn ghost sm" id="r-sug" style="margin-top:6px">הצעה לפי סדר העדיפויות</button>
    <div id="r-err"></div>
    <div id="r-imp"></div></div>`.s;
  const draw = () => {
    const amount = getAmount(), routed = lines.reduce((s, l) => s + l.amount, 0), left = amount - routed;
    $('#r-got', el).innerHTML = ils(amount).s; $('#r-rt', el).innerHTML = ils(routed).s;
    $('#r-left', el).innerHTML = ils(left).s; $('#r-left', el).className = left < 0 ? 'bad' : left > 0 ? 'warn' : 'good';
    $('#r-src', el).textContent = srcName ? `הכסף נמצא עכשיו: ${srcName}${left > 0 ? ` · ${ilsT(left)} יישארו ״ממתינים לניתוב״` : ''}` : '';
    $('#r-lines', el).innerHTML = lines.length ? lines.map((l, i) => h`<div class="r-line">
      <div class="grow"><b class="small">${lineName(l)}</b>${l.amount > availOf(l) ? h`<div class="tiny bad">יותר מהיתרה (${ilsT(availOf(l))})</div>` : ''}
        ${needsTransfer(l) && !(l.purpose === 'cash' && getSrc() === 'cash') ? h`<label class="tiny row" style="gap:4px"><input type="checkbox" data-dn="${i}" ${l.doneNow ? raw('checked') : ''}> ${l.partnerId ? `הכסף כבר הועבר בפועל ל${partnerOf(l.partnerId)?.name || ''}` : 'הכסף כבר הופקד בפועל'}</label>` : ''}</div>
      <input data-la="${i}" inputmode="decimal" value="${l.amount / 100}" style="width:96px"><button type="button" class="btn ghost sm" data-lx="${i}" aria-label="הסרה">✕</button></div>`).join('') : h`<p class="tiny muted">אין שורות ניתוב — כל הסכום יישאר ״ממתין לניתוב״.</p>`.s;
    const used = new Set(lines.map(key));
    $('#r-add', el).innerHTML = '<option value="">＋ מטרה נוספת…</option>' + options().filter(o => !used.has(key(o))).map((o, i) => `<option value="${i}" data-k="${esc(key(o))}">${esc(o.label)}</option>`).join('');
    $('#r-err', el).innerHTML = left < 0 ? h`<div class="err-box">אי אפשר לנתב יותר מהסכום שהתקבל (חריגה של ${ilsT(-left)})</div>`.s : '';
    // לפני ואחרי לכל שותף שמושפע
    const ids = [...new Set(lines.filter(l => l.partnerId).map(l => Number(l.partnerId)))];
    $('#r-imp', el).innerHTML = ids.length ? h`<div class="calc"><div class="line small muted"><span>חוב העסק לשותף</span><span>לפני ← אחרי</span></div>${ids.map(id => {
      const p = partnerOf(id); const minus = lines.filter(l => Number(l.partnerId) === id && l.purpose !== 'profit').reduce((s, l) => s + l.amount, 0);
      const pr = lines.filter(l => Number(l.partnerId) === id && l.purpose === 'profit').reduce((s, l) => s + l.amount, 0);
      return h`<div class="line"><span>${p.name}</span><span>${ils(p.owed)} ← <b>${ils(p.owed - minus)}</b></span></div>${pr ? h`<div class="line small"><span>רווח לתשלום ל${p.name}</span><span>${ils(p.profit.due)} ← ${ils(p.profit.due - pr)}</span></div>` : ''}`;
    })}${lines.some(l => l.partnerId && needsTransfer(l) && !l.doneNow) ? h`<p class="tiny muted">כסף שמיועד לשותף ונמצא אצל מישהו אחר יירשם ״ממתין להעברה״ — החוב יירד רק אחרי שההעברה תבוצע ותאושר.</p>` : ''}</div>`.s : '';
    $$('[data-la]', el).forEach(inp => inp.oninput = () => { dirty = true; lines[Number(inp.dataset.la)].amount = toAg(inp.value); drawSoft(); });
    $$('[data-lx]', el).forEach(b => b.onclick = () => { dirty = true; lines.splice(Number(b.dataset.lx), 1); draw(); });
    $$('[data-dn]', el).forEach(cb => cb.onchange = () => { lines[Number(cb.dataset.dn)].doneNow = cb.checked; draw(); });
  };
  // עדכון בלי לבנות מחדש את השדות (כדי לא לאבד פוקוס בזמן הקלדה)
  const drawSoft = () => {
    const amount = getAmount(), routed = lines.reduce((s, l) => s + l.amount, 0), left = amount - routed;
    $('#r-rt', el).innerHTML = ils(routed).s; $('#r-left', el).innerHTML = ils(left).s; $('#r-left', el).className = left < 0 ? 'bad' : left > 0 ? 'warn' : 'good';
    $('#r-err', el).innerHTML = left < 0 ? h`<div class="err-box">אי אפשר לנתב יותר מהסכום שהתקבל (חריגה של ${ilsT(-left)})</div>`.s : '';
    clearTimeout(timer); timer = setTimeout(draw, 700);
  };
  $('#r-addb', el).onclick = () => {
    const sel = $('#r-add', el); const opt = sel.selectedOptions[0]; if (!opt?.dataset.k) return;
    const o = options().find(x => key(x) === opt.dataset.k); if (!o) return;
    const left = Math.max(0, getAmount() - lines.reduce((s, l) => s + l.amount, 0));
    dirty = true; lines.push({ purpose: o.purpose, partnerId: o.partnerId || null, category: o.category || null, amount: Math.min(left, availOf(o)), doneNow: false }); draw();
  };
  const suggest = async () => {
    const amount = getAmount(), src = getSrc();
    const q = receiptId ? `receiptId=${receiptId}` : `amount=${amount / 100}&src=${encodeURIComponent(src)}`;
    try { const s = await get('/api/routing/suggest?' + q); lines = s.lines.map(l => ({ ...l, doneNow: false })); unrouted = s.unrouted; srcName = s.srcName; } catch (e) { toast(e.message, true); }
    void unrouted; draw();
  };
  $('#r-sug', el).onclick = () => { dirty = false; suggest(); };
  await suggest();
  return {
    // סכום / מקבל השתנו: הצעה מחדש (אם לא נערך ידנית), אחרת רק חישוב מחדש
    refresh: () => { if (!dirty) suggest(); else { get(`/api/routing/suggest?amount=0&src=${encodeURIComponent(getSrc())}`).then(s => { srcName = s.srcName; draw(); }).catch(() => draw()); } },
    reload: async () => { N = await get('/api/routing/needs'); draw(); },
    setLines: (ls) => { lines = ls.map(l => ({ ...l })); dirty = true; draw(); },
    lines: () => lines.filter(l => l.amount > 0).map(l => ({ purpose: l.purpose, partnerId: l.partnerId, category: l.category, amount: l.amount / 100, doneNow: !!l.doneNow })),
    check: () => { const left = getAmount() - lines.reduce((s, l) => s + l.amount, 0); if (left < 0) throw new Error(`אי אפשר לנתב יותר מהסכום שהתקבל (חריגה של ${ilsT(-left)})`); const bad = lines.find(l => l.amount > availOf(l)); if (bad) throw new Error(`${lineName(bad)}: הסכום גדול מהיתרה (${ilsT(availOf(bad))})`); },
  };
}

// ניתוב לקבלה קיימת (ממתינה לניתוב או נותבה חלקית)
export function routeReceiptSheet(receiptId, { amount, onDone } = {}) {
  const s = sheet('ניתוב הכסף מהקבלה', h`<div id="re"></div>${field('הערה', raw('<input id="rn">'))}<button class="btn block" id="rs" data-direct="1">${O() ? 'אישור וביצוע הניתוב' : `שליחה לאישור ${ownerName()}`}</button>`);
  let ed;
  routingEditor($('#re', s.el), { getAmount: () => amount, getSrc: () => 'cash', receiptId }).then(x => { ed = x; });
  bindSubmit(s.el, '#rs', async (key) => {
    ed.check();
    const out = await api('POST', `/api/receipts/${receiptId}/route`, { lines: ed.lines(), note: $('#rn', s.el).value }, { idem: key });
    s.close(true); toast(out.status === 'approved' ? 'הניתוב אושר ובוצע' : `הניתוב נשלח לאישור ${ownerName()}`); onDone && onDone();
  });
}

// ---------- כרטיס בבית: ניתובים שממתינים לאישור ----------
export async function routingsCard(el) {
  if (!el) return;
  try {
    const list = await get('/api/routings?status=pending' + (O() ? '' : '&mine=1'));
    const cnt = await get('/api/routings/count');
    if (!list.length && !cnt.awaiting && !O()) { el.innerHTML = ''; return; }
    el.innerHTML = h`<div class="card route-card ${list.length ? 'attn' : ''}" id="rtc-card"><h3><span class="grow">${O() ? 'ניתובי כספים הממתינים לאישור' : 'ניתובי הכספים שלי'}</span><span class="chip ${list.length ? 'warn' : ''}">${list.length}</span></h3>
      ${list.length ? h`<ul class="list">${list.slice(0, 5).map(g => h`<li class="click" data-rt="${g.id}"><div class="main">
        <b>${g.kind === 'transfer' ? 'דיווח העברה' : `${g.customer} · ${ilsT(g.receiptAmount)}`}</b>
        <span class="tiny muted">${g.proposedBy} · ${dt(g.proposedAt)}${g.receiptNo ? ` · קבלה ${g.receiptNo}` : ''} · הכסף ${g.srcName}</span>
        <span class="tiny">${g.kind === 'transfer' ? g.transferLine?.text || '' : g.lines.map(l => `${lineName(l)} ${ilsT(l.amount)}`).join(' · ')}</span></div><span class="muted">‹</span></li>`)}</ul>`
        : h`<p class="small good">אין ניתובים שממתינים לאישור.</p>`}
      ${cnt.awaiting ? h`<p class="tiny warn">${cnt.awaiting} שורות אושרו וממתינות להעברה בפועל</p>` : ''}
      <a class="btn ghost sm" href="#/routings">לכל הניתובים</a></div>`.s;
    $$('[data-rt]', el).forEach(li => li.onclick = () => { location.hash = '#/routing/' + li.dataset.rt; });
  } catch { el.innerHTML = ''; }
}

// ---------- רשימת ניתובים ----------
export async function routingsView(main, q = new URLSearchParams()) {
  const st = q.get('status') || 'pending';
  const list = await get(`/api/routings?status=${st}${!O() && q.get('mine') ? '&mine=1' : ''}`);
  const tabs = [['pending', 'ממתינים לאישור'], ['approved', 'אושרו'], ['rejected', 'נדחו'], ['all', 'הכול']];
  main.innerHTML = h`<h1 style="margin-bottom:10px">ניתובי כספים</h1>
    <div class="seg wide" id="st">${tabs.map(([k, l]) => h`<button data-v="${k}" class="${st === k ? 'on' : ''}">${l}</button>`)}</div>
    ${list.length ? list.map(g => routingCardHtml(g)) : h`<p class="muted">אין ניתובים.</p>`}`;
  $$('#st button', main).forEach(b => b.onclick = () => { location.hash = '#/routings?status=' + b.dataset.v; });
  bindCards(main, () => routingsView(main, q));
}

function routingCardHtml(g) {
  return h`<div class="card rt-item" data-id="${g.id}">
    <div class="row"><b class="grow">${g.kind === 'transfer' ? 'דיווח על העברה בפועל' : `${g.customer} · קבלה ${g.receiptNo || '—'}`}</b><span class="chip ${chipOf(g.status)}">${g.statusLabel}</span></div>
    <div class="calc">
      <div class="line"><span>מי ביצע</span><b>${g.proposedBy}</b></div>
      <div class="line"><span>מתי</span><span>${dt(g.proposedAt)}</span></div>
      ${g.kind === 'route' ? h`<div class="line"><span>סכום שהתקבל</span><b>${ils(g.receiptAmount)}</b></div><div class="line"><span>מי קיבל</span><span>${g.collector}</span></div>` : ''}
      <div class="line"><span>איפה הכסף</span><span>${g.srcName}</span></div>
    </div>
    ${g.kind === 'transfer' ? h`<p class="small">${g.transferLine?.text || ''}</p>` : h`<div class="calc"><div class="line small muted"><span>הניתוב ${g.status === 'pending' ? 'המוצע' : ''}</span></div>
      ${g.lines.map(l => h`<div class="line"><span>${lineName(l)}${l.state !== 'proposed' ? h` <span class="tiny muted">· ${l.stateLabel}</span>` : ''}</span>${ils(l.amount)}</div>`)}
      ${g.unrouted ? h`<div class="line small warn"><span>ממתין לניתוב</span>${ils(g.unrouted)}</div>` : ''}</div>`}
    ${(g.impact || []).length ? h`<div class="calc"><div class="line small muted"><span>יתרת החוב לשותף</span><span>לפני ← אחרי האישור</span></div>${g.impact.map(x => h`<div class="line"><span>${x.name}</span><span>${ils(x.before)} ← <b>${ils(x.after)}</b></span></div>`)}</div>` : ''}
    ${g.reason ? h`<p class="small bad">סיבת הדחייה: ${g.reason}</p>` : ''}
    <div class="row" style="gap:6px;flex-wrap:wrap">
      ${O() && g.status === 'pending' ? h`<button class="btn sm good" data-ok="${g.id}">✅ אישור</button>${g.kind === 'route' ? h`<button class="btn sm sec" data-ed="${g.id}">✏️ שינוי ואישור</button>` : ''}<button class="btn sm danger" data-no="${g.id}">❌ דחייה</button>` : ''}
      <a class="btn ghost sm" href="#/routing/${g.id}">👁️ צפייה בפרטים</a></div></div>`;
}

function bindCards(root, reload) {
  const find = async (id) => get('/api/routings/' + id);
  $$('[data-ok]', root).forEach(b => b.onclick = async () => {
    if (b.disabled) return; b.disabled = true;
    try { await api('POST', `/api/routings/${b.dataset.ok}/approve`, {}); toast('הניתוב אושר'); reload(); } catch (e) { toast(e.message, true); b.disabled = false; }
  });
  $$('[data-no]', root).forEach(b => b.onclick = () => rejectSheet(b.dataset.no, reload));
  $$('[data-ed]', root).forEach(b => b.onclick = async () => editSheet(await find(b.dataset.ed), reload));
}

function rejectSheet(id, reload) {
  const s = sheet('דחיית ניתוב', h`<p class="small">הקבלה נשארת בתוקף וחוב הלקוח לא חוזר. הכסף נשאר במקומו וממתין לניתוב חדש.</p>
    ${field('סיבת הדחייה', raw('<input id="rr" placeholder="חובה">'))}${field('הערות', raw('<input id="rnn">'))}<button class="btn block danger" id="rsv" data-direct="1">❌ דחייה</button>`);
  bindSubmit(s.el, '#rsv', async () => { await api('POST', `/api/routings/${id}/reject`, { reason: $('#rr', s.el).value, note: $('#rnn', s.el).value }); s.close(true); toast('הניתוב נדחה'); reload(); });
}

async function editSheet(g, reload) {
  const s = sheet('שינוי ואישור', h`<p class="small">${g.customer} · ${ils(g.receiptAmount)} · הוצע על ידי ${g.proposedBy}</p><div id="re"></div>${field('הערה', raw('<input id="rn">'))}<button class="btn block good" id="rs" data-direct="1">אישור הניתוב המעודכן</button>`);
  const free = g.unrouted + g.lines.reduce((a, l) => a + l.amount, 0);
  const ed = await routingEditor($('#re', s.el), { getAmount: () => free, getSrc: () => g.src, receiptId: null });
  s.el.querySelector('#r-sug').insertAdjacentHTML('afterend', '<p class="tiny muted">מוצגת ההצעה של השותף. אפשר לשנות סכומים, לפצל או להוסיף מטרה.</p>');
  ed.setLines(g.lines.map(l => ({ purpose: l.purpose, partnerId: l.partnerId, category: l.category, amount: l.amount, doneNow: l.doneNow })));
  bindSubmit(s.el, '#rs', async () => { ed.check(); await api('POST', `/api/routings/${g.id}/approve`, { lines: ed.lines(), note: $('#rn', s.el).value, version: g.version }); s.close(true); toast('הניתוב שונה ואושר'); reload(); });
}

// ---------- פרטי ניתוב ----------
export async function routingView(main, id) {
  const g = await get('/api/routings/' + id);
  const reload = () => routingView(main, id);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/routings">→ ניתובי כספים</a><span class="grow"></span>${g.receiptId ? h`<a class="btn ghost sm" href="#/receipt/${g.receiptId}">לקבלה</a>` : ''}</div>
    <h1 style="margin-bottom:8px">ניתוב ${g.id}</h1>
    ${routingCardHtml({ ...g, lines: g.lines.filter(l => l.state !== 'void') })}
    ${g.original ? h`<div class="card"><h3>מה שהוצע במקור על ידי ${g.proposedBy}</h3><div class="calc">${g.original.map(l => h`<div class="line"><span>${lineName(l)}</span>${ils(l.amount)}</div>`)}</div></div>` : ''}
    ${g.lines.some(l => l.state === 'awaiting') ? h`<div class="card"><h3>ממתין להעברה בפועל</h3><p class="small muted">הכסף אושר לניתוב אבל עדיין נמצא ${g.srcName}. החוב לשותף יירד כשההעברה תבוצע${O() ? '' : ` ותאושר על ידי ${ownerName()}`}.</p>
      ${g.lines.filter(l => l.state === 'awaiting').map(l => h`<div class="row" style="margin:6px 0"><span class="grow small">${lineName(l)} · ${ils(l.amount)}</span>${l.transferPending ? h`<span class="chip warn">דיווח ממתין לאישור</span>` : W() ? h`<button class="btn sm" data-tr="${l.id}">${O() ? 'ההעברה בוצעה' : 'דיווח: העברתי'}</button>` : ''}</div>`)}</div>` : ''}
    <div class="card"><h3>פרטים</h3><div class="calc">
      ${g.decidedBy ? h`<div class="line"><span>${g.status === 'rejected' ? 'נדחה על ידי' : 'אושר על ידי'}</span><b>${g.decidedBy}</b></div><div class="line"><span>מתי</span><span>${dt(g.decidedAt)}</span></div>` : ''}
      ${g.decisionNote ? h`<div class="line"><span>הערת המנהל</span><span>${g.decisionNote}</span></div>` : ''}
      ${g.note ? h`<div class="line"><span>הערת המציע</span><span>${g.note}</span></div>` : ''}
      ${g.reversedAt ? h`<div class="line"><span>בוטל בתנועת תיקון</span><span>${dt(g.reversedAt)} · ${g.reverseReason}</span></div>` : ''}
      ${(g.after || []).map(x => h`<div class="line"><span>החוב ל${x.name} אחרי האישור</span><b>${ils(x.owed)}</b></div>`)}
    </div>
    ${O() && g.status === 'approved' && g.kind === 'route' ? h`<button class="btn sm danger" id="rev">↩️ ביטול בתנועת תיקון</button>` : ''}
    ${g.status === 'pending' && g.proposedById === S.me.id && !O() ? h`<button class="btn sm sec" id="cnl">ביטול ההצעה שלי</button>` : ''}</div>
    <div class="card"><h3>היסטוריה</h3><ul class="list">${g.history.map(x => h`<li><div class="main"><b>${x.action}</b><span class="tiny muted">${x.user} · ${dt(x.at)}${x.after?.reason ? ' · ' + x.after.reason : ''}</span></div></li>`)}
      ${g.transfers.map(t => h`<li><div class="main"><b>דיווח העברה · ${t.statusLabel}</b><span class="tiny muted">${t.by} · ${dt(t.at)}${t.decidedBy ? ` · ${t.decidedBy} ${dt(t.decidedAt)}` : ''}</span></div></li>`)}</ul></div>`;
  bindCards(main, reload);
  $$('[data-tr]', main).forEach(b => b.onclick = async () => { try { const out = await api('POST', `/api/routing-lines/${b.dataset.tr}/transfer`, {}); toast(out.status === 'approved' ? 'ההעברה נרשמה והחוב עודכן' : `הדיווח נשלח לאישור ${ownerName()}`); reload(); } catch (e) { toast(e.message, true); } });
  const rev = $('#rev', main); if (rev) rev.onclick = () => {
    const s = sheet('ביטול ניתוב בתנועת תיקון', h`<p class="small">כל מה שבוצע בניתוב הזה יבוטל בתנועות נגדיות מתועדות: החוב לשותף יחזור, והכסף יחזור להיות ${g.srcName}. הקבלה וחוב הלקוח לא משתנים.</p>${field('סיבה', raw('<input id="rr">'))}<button class="btn block danger" id="rv" data-direct="1">ביטול הניתוב</button>`);
    bindSubmit(s.el, '#rv', async () => { await api('POST', `/api/routings/${g.id}/reverse`, { reason: $('#rr', s.el).value }); s.close(true); toast('הניתוב בוטל'); reload(); });
  };
  const cnl = $('#cnl', main); if (cnl) cnl.onclick = async () => { try { await api('POST', `/api/routings/${g.id}/cancel`, {}); toast('ההצעה בוטלה'); reload(); } catch (e) { toast(e.message, true); } };
}

// ---------- חשבון שותף מפורט ----------
export async function partnerAccount(el, pid) {
  const a = await get(`/api/partners/${pid}/account`);
  const name = a.partner.name;
  const rowsSheet = (title, rows, note) => {
    const s = sheet(title, h`${note ? h`<div class="note-box small">${note}</div>` : ''}<div class="calc"><div class="line tot"><span>סה״כ</span>${ils(rows.reduce((x, r) => x + r.amount, 0))}</div></div>
      ${rows.length ? h`<table class="t"><tbody>${rows.map(r => h`<tr ${r.link ? raw(`data-link="${esc(r.link)}" style="cursor:pointer"`) : ''}><td style="white-space:nowrap">${dmy(r.date)}</td><td><b>${r.kind}</b><div class="tiny muted">${r.memo}</div></td><td style="text-align:left;white-space:nowrap">${ils(r.amount)}</td></tr>`)}</tbody></table>` : h`<p class="muted">אין תנועות.</p>`}`);
    $$('[data-link]', s.el).forEach(tr => tr.onclick = () => { s.close(true); location.hash = tr.dataset.link; });
  };
  const itemsSheet = (title, items) => {
    const s = sheet(title, h`${items.length ? items.map(i => h`<div class="card it-card" ${i.link ? raw(`data-link="${esc(i.link)}"`) : ''}>
      <div class="row"><b class="grow">${i.description || i.category}</b><b>${ils(i.amount)}</b></div>
      <div class="calc small">
        <div class="line"><span>תאריך ושעה</span><span>${dmy(i.date)}${i.time ? ' ' + i.time : ''}</span></div>
        <div class="line"><span>מי שילם בפועל</span><span>${i.paidBy}</span></div>
        <div class="line"><span>למי שולם</span><span>${i.payee || '—'}</span></div>
        <div class="line"><span>לקוח משויך</span><span>${i.customer || '—'}</span></div>
        <div class="line"><span>אסמכתה / קבלה</span><span>${i.attachment ? raw(`<a href="/api/files/${Number(i.attachment)}" target="_blank" rel="noopener">צפייה</a>`) : '—'}</span></div>
        <div class="line"><span>כבר הוחזר</span><span>${ils(i.reimbursed)}</span></div>
        <div class="line tot"><span>נותר להחזיר</span><span>${ils(i.left)}</span></div>
      </div></div>`) : h`<p class="muted">אין.</p>`}`);
    $$('[data-link]', s.el).forEach(c => c.onclick = (e) => { if (e.target.closest('a')) return; s.close(true); location.hash = c.dataset.link; });
  };
  const L = (label, amount, k, cls = '') => h`<div class="line click ${cls}" data-k="${k}"><span>${label}</span>${ils(amount)}</div>`;
  const reLabel = (c) => c === STOCK ? 'החזר מלאי' : `החזר ${c}`;
  const leftLabel = (c) => c === STOCK ? 'יתרת מלאי' : `יתרת ${c}`;
  el.innerHTML = h`<div class="acct">
    <div class="acct-h">${name} | חשבון שותף</div>
    <div class="calc"><div class="line small muted"><span>הוצאות ששולמו מכיסו</span></div>
      ${a.paid.cats.length ? a.paid.cats.map((c, i) => L(c.category, c.amount, 'p' + i)) : h`<div class="line small muted"><span>אין</span></div>`}
      <div class="line tot"><span>סה״כ ששולם</span>${ils(a.paid.total)}</div></div>
    <div class="calc"><div class="line small muted"><span>החזרים שהתקבלו</span></div>
      ${a.reimbursed.cats.length ? a.reimbursed.cats.map((c, i) => L(reLabel(c.category), c.amount, 'r' + i)) : h`<div class="line small muted"><span>עדיין לא התקבלו החזרים</span></div>`}
      <div class="line tot"><span>סה״כ הוחזר</span>${ils(a.reimbursed.total)}</div></div>
    <div class="calc"><div class="line small muted"><span>יתרות להחזר</span></div>
      ${a.remaining.cats.map((c, i) => L(leftLabel(c.category), c.amount, 'l' + i))}
      ${a.remaining.capital.invested ? L('השקעה שטרם הוחזרה', a.remaining.capital.outstanding, 'cap') : ''}
      <div class="line tot big"><span>סה״כ העסק חייב ל${name}</span><b>${ils(a.remaining.total)}</b></div></div>
    <div class="calc"><div class="line small muted"><span>כספים והכנסות</span></div>
      ${L('כספי לקוחות שהתקבלו', a.money.received.amount, 'm-received')}
      ${L('כספים שנותבו להחזרים', a.money.routed.amount, 'm-routed')}
      ${L('כספים שהועברו לקופה', a.money.toCash.amount, 'm-toCash')}
      ${L('כספים הממתינים לניתוב', a.money.unrouted.amount, 'm-unrouted', a.money.unrouted.amount ? 'warn' : '')}
      ${L('כספים הממתינים לאישור', a.money.pendingApproval.amount, 'm-pendingApproval', a.money.pendingApproval.amount ? 'warn' : '')}
      ${a.money.awaiting.amount ? L('אושרו וממתינים להעברה בפועל', a.money.awaiting.amount, 'm-awaiting', 'warn') : ''}
      <div class="line small muted"><span>כספי העסק שנמצאים אצלו עכשיו</span>${ils(a.money.held)}</div></div>
    <div class="calc"><div class="line small muted"><span>רווחים</span></div>
      ${L('רווח שנצבר (חשבונאי)', a.profit.accrued, 'pf-acc')}
      <div class="line"><span>אחוז השותף ברווח</span><span class="num">${a.profit.pct}%</span></div>
      ${L('רווח שטרם חולק', a.profit.undistributed, 'pf-und')}
      ${L('רווח שאושר לחלוקה', a.profit.approved, 'pf-app')}
      ${L('רווח ששולם בפועל', a.profit.paid, 'pf-paid')}
      <div class="line tot"><span>יתרת רווח לתשלום</span>${ils(a.profit.due)}</div>
      <div class="line small muted"><span>מזה זמין לחלוקה בכסף עכשיו</span>${ils(a.profit.available)}</div></div>
  </div>`.s;
  const { drill } = await import('./views.js');
  const K = {
    cap: () => drill('invested:' + pid),
    'm-received': () => rowsSheet(`כספי לקוחות ש${name} קיבל`, a.money.received.rows),
    'm-routed': () => rowsSheet('כספים שנותבו להחזרים', a.money.routed.rows),
    'm-toCash': () => rowsSheet('כספים שהועברו לקופה', a.money.toCash.rows),
    'm-unrouted': () => rowsSheet('כספים הממתינים לניתוב', a.money.unrouted.rows, 'כסף שהתקבל מלקוחות ועוד לא נקבע לאן הוא מיועד. אפשר לנתב מהקבלה.'),
    'm-pendingApproval': () => rowsSheet(`כספים הממתינים לאישור ${ownerName()}`, a.money.pendingApproval.rows),
    'm-awaiting': () => rowsSheet('אושרו וממתינים להעברה בפועל', a.money.awaiting.rows),
    'pf-acc': () => rowsSheet('רווח שנצבר', [], `החלק של ${name} (${a.profit.pct}%) ברווח החשבונאי המצטבר: מכירות פחות עלות הסחורה והוצאות. זה לא כסף פנוי — ${a.profit.why || ''}`),
    'pf-und': () => drill('unallocated'),
    'pf-app': () => drill('allocated:' + pid),
    'pf-paid': () => drill('withdrawn:' + pid),
  };
  a.paid.cats.forEach((c, i) => { K['p' + i] = () => itemsSheet(`${c.category} · ששולם מכיסו של ${name}`, c.items); });
  a.reimbursed.cats.forEach((c, i) => { K['r' + i] = () => rowsSheet(`${reLabel(c.category)} ל${name}`, c.rows); });
  a.remaining.cats.forEach((c, i) => { K['l' + i] = () => itemsSheet(`${leftLabel(c.category)} · מה עוד לא הוחזר`, c.items); });
  $$('[data-k]', el).forEach(x => x.onclick = () => K[x.dataset.k]?.());
}

// ---------- קבלה פנימית: פרטי הניתוב (לא חלק מהקבלה ללקוח) ----------
export async function receiptInternal(el, receiptId) {
  try {
    const x = await get(`/api/receipts/${receiptId}/internal`);
    const st = x.routing;
    el.innerHTML = h`<div class="card internal"><h3>פרטים פנימיים <span class="tiny muted">(לא מופיעים בקבלה ללקוח)</span></h3>
      <div class="calc">
        <div class="line"><span>מספר קבלה</span><b>${x.receiptNo}</b></div>
        <div class="line"><span>לקוח</span><span>${x.customer}</span></div>
        <div class="line"><span>סכום ששולם</span><b>${ils(x.amount)}</b></div>
        <div class="line"><span>יתרת חוב קודמת</span>${ils(x.before)}</div>
        <div class="line"><span>יתרת חוב חדשה</span>${ils(x.after)}</div>
        <div class="line"><span>מי קיבל את הכסף</span><span>${x.collector}</span></div>
        <div class="line"><span>איפה הכסף</span><span>${x.where}</span></div>
        <div class="line"><span>אמצעי תשלום</span><span>${x.method}</span></div>
        <div class="line"><span>סטטוס ניתוב</span><b>${st.label}</b></div>
      </div>
      ${x.routings.map(g => h`<div class="calc"><div class="line"><b>ניתוב ${g.id}${g.kind === 'transfer' ? ' (דיווח העברה)' : ''}</b><span class="chip ${chipOf(g.status)}">${g.statusLabel}</span></div>
        ${g.lines.map(l => h`<div class="line small"><span>${lineName(l)} · ${l.stateLabel}</span>${ils(l.amount)}</div>`)}
        <div class="line tiny muted"><span>הוצע: ${g.proposedBy} · ${dt(g.proposedAt)}${g.decidedBy ? ` · ${g.status === 'rejected' ? 'נדחה' : 'אושר'}: ${g.decidedBy} · ${dt(g.decidedAt)}` : ''}</span><a href="#/routing/${g.id}">פרטים</a></div>
        ${g.reason ? h`<div class="line small bad"><span>סיבת הדחייה: ${g.reason}</span></div>` : ''}</div>`)}
      ${x.canRoute && st.unrouted > 0 && W() ? h`<button class="btn sm" id="rt-go">ניתוב ${ilsT(st.unrouted)} שטרם נותבו</button>` : ''}
    </div>`.s;
    const b = $('#rt-go', el); if (b) b.onclick = () => routeReceiptSheet(receiptId, { amount: st.unrouted, onDone: () => receiptInternal(el, receiptId) });
  } catch (e) { el.innerHTML = h`<div class="err-box">${e.message}</div>`.s; }
}

// ---------- הגדרות: סדר עדיפויות ורישום קבלות של שותפים ----------
export async function routingSettings(el) {
  const s = await get('/api/routing/settings');
  let ord = [...s.order];
  const draw = () => {
    el.innerHTML = h`<h3>ניתוב כספים</h3><p class="small muted">ההצעה האוטומטית בקבלת תשלום עוברת לפי הסדר הזה. אין חלוקת רווחים אוטומטית כל עוד לא הוחזרו המלאי וההוצאות. אפשר תמיד לשנות ידנית בכל קבלה.</p>
      <ol class="ord">${ord.map((k, i) => h`<li><span class="grow">${s.labels[k]}</span><button class="btn ghost sm" data-up="${i}" ${i ? '' : raw('disabled')} aria-label="למעלה">▲</button><button class="btn ghost sm" data-dn="${i}" ${i < ord.length - 1 ? '' : raw('disabled')} aria-label="למטה">▼</button></li>`)}</ol>
      <label class="row small" style="gap:8px;margin:8px 0"><input type="checkbox" id="rdir" ${s.receiptsDirect ? raw('checked') : ''}> קבלת תשלום ששותף רושם נכנסת מיד (חוב הלקוח יורד והקבלה מופקת). הניתוב הפנימי תמיד ממתין לאישורך.</label>
      <button class="btn sm" id="rsave">שמירה</button>`.s;
    $$('[data-up]', el).forEach(b => b.onclick = () => { const i = Number(b.dataset.up); [ord[i - 1], ord[i]] = [ord[i], ord[i - 1]]; draw(); });
    $$('[data-dn]', el).forEach(b => b.onclick = () => { const i = Number(b.dataset.dn); [ord[i + 1], ord[i]] = [ord[i], ord[i + 1]]; draw(); });
    $('#rsave', el).onclick = async () => { try { await api('POST', '/api/routing/settings', { order: ord, receiptsDirect: $('#rdir', el).checked }); S.settings = { ...S.settings, receiptsDirect: $('#rdir', el).checked, routingOrder: ord }; toast('הגדרות הניתוב נשמרו'); } catch (e) { toast(e.message, true); } };
  };
  draw();
}

export { refresh };

// החזר השקעה והתחשבנות שותפים: לוח בקרה כספי במסך הבית, לשונית ״התחשבנות שותפים״, העברת כסף פנימית ומחזיקי כסף.
// כל המספרים מגיעים מהשרת (באגורות) — כאן רק מציגים.
import { api, get, h, raw, $, $$, sheet, toast, S, ils, ilsT, n, dmy, dt, field, bindSubmit, refresh, esc, toAg } from './core.js';

const W = () => S.me?.canWrite;
const OWN = () => S.me?.isOwner;
const holders = () => (S.meta?.holders || []);
const tile = (k, v, s = '', cls = '') => h`<div class="tile ${cls}"><span class="k">${k}</span><span class="v">${v}</span>${s ? h`<span class="s">${s}</span>` : ''}</div>`;
const bar = (pct) => h`<div class="pbar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i><b>${pct}%</b></div>`;
export const lockBanner = (L) => L ? h`<div class="lockmsg ${L.tone}">${L.tone === 'good' ? '✅' : '🔒'} ${L.text}</div>` : '';

// כל המקומות שבהם יכול להיות כסף של העסק
export function accOptions(sel = '', { exclude = [] } = {}) {
  const opts = [['cash', 'קופת העסק'], ['bank', 'חשבון הבנק של העסק'], ...S.partners.map(p => [`held:${p.id}`, `אצל ${p.name}`]), ...holders().map(x => [`hold:${x.id}`, `אצל ${x.name} (${x.kind === 'other' ? 'גורם אחר' : 'עובד'})`])];
  return opts.filter(([k]) => !exclude.includes(k)).map(([k, l]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
}

// ---------- לוח בקרה כספי (מסך הבית) ----------
export async function financeBoard(el) {
  const c = await get('/api/capital');
  const I = c.investment, M = c.money, Pf = c.profit, inv = c.inventory;
  el.innerHTML = h`
    ${lockBanner(c.lock)}
    <div class="sec-title">📦 ניהול מלאי</div>
    <div class="tiles three">
      ${tile('נרכשו', n(inv.bought), 'יחידות')}${tile('נמכרו', n(inv.sold), 'יחידות')}${tile('נותרו', n(inv.left), 'יחידות')}
    </div>
    <div class="tiles" style="margin-top:8px">${tile('שווי מלאי לפי עלות', ils(inv.costValue))}${tile('שווי מכירה פוטנציאלי', ils(inv.saleValue), 'לפי מחיר מכירה מתוכנן')}</div>
    <div class="sec-title">💰 השקעה והחזר קרן</div>
    <div class="card fin">
      <div class="row"><b class="grow">החזר עלות הסחורה מהתקבולים</b><b>${ils(I.recovered)} / ${ils(I.stockCost)}</b></div>
      ${bar(I.pct)}
      <div class="tiles" style="margin-top:10px">
        ${tile('סך ההשקעה במלאי', ils(I.stockCost), raw(`מתוכה השקעת השותפים ${ilsT(I.invested)}`))}
        ${tile('יתרה לגבייה לכיסוי ההשקעה', ils(I.toCollect), I.toCollect ? 'עד אז אין חלוקת רווחים' : 'ההשקעה כוסתה', I.toCollect ? 'warn' : '')}
        ${tile('הוחזר בפועל למשקיעים', ils(I.returnedToInvestors))}
        ${tile('נצבר וממתין להחזר', ils(I.waiting), 'החזר השקעה שאפשר להעביר לשותפים')}
      </div>
    </div>
    <div class="sec-title">💵 תקבולים וחובות</div>
    <div class="tiles">
      ${tile('סך המכירות', ils(M.sales))}${tile('התקבל בפועל', ils(M.collected), 'אחרי החזרים ללקוחות')}
      ${tile('חובות לקוחות', ils(M.ar), 'לא נספרים לחלוקה', M.ar ? 'warn' : '')}${tile('סך ההוצאות', ils(M.expenses))}
    </div>
    <div class="card" style="margin-top:8px"><h3>איפה הכסף <span class="grow"></span><b>${ils(M.total)}</b></h3>
      <ul class="list">${M.places.map(p => h`<li><div class="main">${p.name}</div><b>${ils(p.amount)}</b></li>`)}</ul>
      <div class="hint">כסף שנמצא אצל שותף אינו בהכרח שלו — ראו ״למה מיועד הכסף״.</div></div>
    <div class="sec-title">📊 רווחים וחלוקה</div>
    <div class="tiles">
      ${tile('רווח גולמי', ils(Pf.gross), 'מכירות פחות עלות הסחורה שנמכרה')}${tile('רווח לאחר הוצאות', ils(Pf.afterExpenses), 'חשבונאי — כולל חובות פתוחים')}
      ${tile('רווח צפוי מיתרת המלאי', ils(Pf.forecast))}${tile('רווחים שכבר חולקו', ils(Pf.distributed))}
      ${tile('רווח זמין לחלוקה בפועל', ils(Pf.distributable), Pf.distributable ? 'מכסף שהתקבל אחרי החזר ההשקעה וההוצאות' : 'נעול', Pf.distributable ? 'hero' : 'hero')}
    </div>
    <div class="card" style="margin-top:8px"><h3>לכל שותף</h3>
      <table class="t"><thead><tr><th></th>${c.partners.map(p => h`<th>${p.name}</th>`)}</tr></thead><tbody>
        <tr><td>חלק ברווח הזמין</td>${Pf.shares.map(s => h`<td>${ils(s.amount)}<div class="tiny muted">${s.pct}%</div></td>`)}</tr>
        <tr><td>רווח שאושר וטרם נמשך</td>${c.partners.map(p => h`<td>${ils(p.profitDue)}</td>`)}</tr>
        <tr><td>החזר השקעה שממתין לו</td>${c.partners.map(p => h`<td>${ils(p.due)}</td>`)}</tr>
        <tr><td>כספי עסק אצלו</td>${c.partners.map(p => h`<td>${ils(p.held)}</td>`)}</tr>
      </tbody></table>
      <a class="btn sec block" href="#/settle" style="margin-top:10px">⚖️ להתחשבנות שותפים</a></div>`;
}

// ---------- העברת כסף פנימית ----------
export function moveForm({ from = 'cash', to = '', amount = '', note = '', onDone } = {}) {
  const s = sheet('העברת כסף פנימית', h`
    <p class="small muted">העברה בין מי שמחזיק את כספי העסק (עובד → שותף, שותף → שותף, הפקדה לבנק…). זו לא הכנסה ולא הוצאה.</p>
    <div class="grid2">${field('מאיפה', raw(`<select id="mf">${accOptions(from)}</select>`))}${field('לאן', raw(`<select id="mt">${accOptions(to || (from === 'cash' ? 'bank' : 'cash'))}</select>`))}
    ${field('סכום', raw(`<input id="ma" inputmode="decimal" value="${amount ? amount / 100 : ''}" placeholder="0">`))}${field('תאריך', raw(`<input id="md" type="date" value="${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())}">`))}</div>
    ${field('הערה', raw(`<input id="mn" value="${esc(note)}">`))}
    <button class="btn block" id="sv">שמירה</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    await api('POST', '/api/moves', { from: $('#mf', s.el).value, to: $('#mt', s.el).value, amount: $('#ma', s.el).value, date: $('#md', s.el).value, note: $('#mn', s.el).value }, { idem: key });
    s.close(true); toast('ההעברה נרשמה'); onDone ? onDone() : refresh();
  });
}

export function holderForm({ onDone } = {}) {
  const s = sheet('עובד / גורם שמקבל כסף', h`
    ${field('שם', raw('<input id="hn" placeholder="למשל: משה">'))}
    <div class="seg wide" id="hk" style="margin:8px 0"><button class="on" data-v="employee">עובד</button><button data-v="other">גורם אחר</button></div>
    <button class="btn block" id="sv">הוספה</button>`);
  let kind = 'employee';
  $$('#hk button', s.el).forEach(b => b.onclick = () => { kind = b.dataset.v; $$('#hk button', s.el).forEach(x => x.classList.toggle('on', x === b)); });
  bindSubmit(s.el, '#sv', async (key) => {
    await api('POST', '/api/holders', { name: $('#hn', s.el).value, kind }, { idem: key });
    try { S.meta = await get('/api/meta'); } catch { /* */ }
    s.close(true); toast('נוסף'); onDone ? onDone() : refresh();
  });
}

// ---------- תצוגת ההתחשבנות (משמשת גם לתצוגה מקדימה וגם להיסטוריה) ----------
const LBL = { reimburse: 'החזר הוצאות', capital_return: 'החזר השקעה', withdrawal: 'רווח', move: 'העברה לקופה' };
function settleTable(pv) {
  const P = pv.partners;
  const row = (label, k, opt = {}) => h`<tr${opt.strong ? raw(' class="tot"') : ''}><td>${label}</td>${P.map(p => h`<td>${opt.pct ? `${p[k]}%` : ils(p[k])}</td>`)}</tr>`;
  return h`<div class="scroll-x"><table class="t settle"><thead><tr><th></th>${P.map(p => h`<th>${p.name}</th>`)}</tr></thead><tbody>
    ${row('אחוז השקעה', 'investPct', { pct: true })}${row('אחוז ברווחים', 'profitPct', { pct: true })}
    ${row('השקיע', 'invested')}${row('קיבל מלקוחות', 'received')}${row('העביר לעסק', 'transferred')}${row('שילם על הוצאות', 'paidExpenses')}
    ${row('קיבל החזר הוצאות', 'reimbursed')}${row('הוקצה להחזר השקעתו מהתקבולים', 'capitalEarmarked')}${row('קיבל בחזרה מההשקעה', 'capitalReturned')}
    ${row('רווח שאושר עד היום', 'profitAllocated')}${row('חלקו בחלוקה הזו', 'profitShareNow')}${row('כבר משך', 'withdrawn')}
    <tr class="sub"><td colspan="${P.length + 1}">מה מגיע לו עכשיו</td></tr>
    ${row('החזר הוצאות', 'expenseDue')}${row('החזר השקעה', 'capitalDue')}${row('רווח', 'profitDue')}${row('סה״כ מגיע לו', 'owed', { strong: true })}
    ${row('כספי עסק שאצלו', 'held')}
    <tr class="tot"><td>יתרה (+ מקבל / − מעביר)</td>${P.map(p => h`<td class="${p.net > 0 ? 'good' : p.net < 0 ? 'bad' : ''}">${ils(p.net)}</td>`)}</tr>
  </tbody></table></div>`;
}
function waterfallCard(w) {
  return h`<div class="card"><h3>סדר הכספים</h3>
    <div class="calc">
      <div class="line"><span>התקבל בפועל מלקוחות</span>${ils(w.collected)}</div>
      <div class="line"><span>① החזר עלות כל הסחורה שנרכשה (${w.pct}%)</span>${ils(-w.recovered)}</div>
      ${w.toRecover ? h`<div class="line small bad"><span>עוד נדרש לגבות לכיסוי ההשקעה</span>${ils(w.toRecover)}</div>` : ''}
      <div class="line"><span>② כיסוי הוצאות העסק</span>${ils(-Math.min(w.expenses, Math.max(0, w.collected - w.recovered)))}</div>
      <div class="line"><span>③ רווח מהתקבולים</span>${ils(Math.max(0, w.pool))}</div>
      <div class="line"><span>חולק כבר</span>${ils(-w.allocated)}</div>
      <div class="line tot"><span>④ זמין לחלוקה</span>${ils(w.available)}</div>
    </div>
    ${(w.cycles || []).length ? h`<h3 style="margin-top:12px">מחזורי השקעה</h3>${w.cycles.map(cy => h`<div class="cyc">
      <div class="row"><b class="grow">${cy.name}</b><span class="tiny muted">מ־${dmy(cy.start)}</span></div>${bar(cy.pct)}
      <div class="tiny muted">עלות ${ilsT(cy.cost)} (${cy.units} יח׳) · התקבל ${ilsT(cy.collected)} · ${cy.toRecover ? `נותרו ${ilsT(cy.toRecover)} להחזר` : `עודף ${ilsT(cy.surplus)}`} · הוצאות ${ilsT(cy.expenses)}</div></div>`)}` : ''}
  </div>`;
}
function transfersList(pv, { actions }) {
  if (!pv.transfers.length) return h`<p class="muted small">אין העברות נדרשות — החשבון מאוזן.</p>`;
  return h`<ul class="list">${pv.transfers.map((t, i) => h`<li><div class="main"><b class="wrap">${t.text}</b>
    ${t.parts?.length ? h`<span class="tiny muted">${t.parts.map(p => `${LBL[p.kind]} ${ilsT(p.amount)}`).join(' · ')}</span>` : ''}</div>
    ${actions && W() ? h`<button class="btn sm" data-tr="${i}">רישום</button>` : ''}</li>`)}</ul>
    ${pv.cashShort ? h`<div class="note-box small warn">בקופה אין מספיק כסף לכל התשלומים מהקופה. אפשר לרשום חלק עכשיו ואת השאר אחר כך.</div>` : ''}`;
}
// רישום העברה בפועל: כל רכיב נרשם כפעולה נפרדת (החזר הוצאה / החזר השקעה / משיכת רווח / העברה לקופה)
async function recordTransfer(t) {
  const parts = t.parts || [];
  const s = sheet('רישום העברה', h`<p><b>${t.text}</b></p>
    <ul class="list">${parts.map(p => h`<li><div class="main">${LBL[p.kind]}${t.toPartner ? ` ל${t.toName}` : ''}</div><b>${ils(p.amount)}</b></li>`)}</ul>
    ${field('מאיפה יוצא הכסף', raw(`<select id="src">${accOptions(t.from)}</select>`))}
    <div class="hint">כל שורה נשמרת כפעולה נפרדת ביומן, עם תאריך ומי רשם.</div>
    <button class="btn block" id="sv">רישום ${parts.length > 1 ? `${parts.length} הפעולות` : 'הפעולה'}</button>`);
  bindSubmit(s.el, '#sv', async (key) => {
    const src = $('#src', s.el).value, today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
    let k = 0;
    for (const p of parts) {
      if (p.kind === 'move') await api('POST', '/api/moves', { from: src, to: t.to || 'cash', amount: p.amount / 100, date: today, note: 'בהתחשבנות שותפים' }, { idem: key + ':' + k++ });
      else await api('POST', '/api/payouts', { kind: p.kind, partnerId: t.toPartner, amount: p.amount / 100, date: today, source: src, note: 'בהתחשבנות שותפים' }, { idem: key + ':' + k++ });
    }
    s.close(true); toast('נרשם'); refresh();
  });
}

// ---------- לשונית התחשבנות שותפים ----------
export async function settleView(main, id) {
  if (id) return settlementView(main, id);
  main.innerHTML = h`<h2 class="page-title">⚖️ התחשבנות שותפים</h2><div id="sv-body"><p class="muted">טוען…</p></div>`;
  const pv = await get('/api/settle');
  const [hist, hl] = await Promise.all([get('/api/settlements'), get('/api/holders')]);
  const body = $('#sv-body', main);
  body.innerHTML = h`
    ${lockBanner(pv.lock)}
    ${waterfallCard(pv.waterfall)}
    <div class="card"><h3>איפה הכסף ולמה הוא מיועד<span class="grow"></span>${W() ? h`<button class="btn sm sec" id="mv">העברת כסף</button>` : ''}</h3>
      <ul class="list">${pv.money.places.map(p => h`<li><div class="main">${p.name}</div><b>${ils(p.amount)}</b></li>`)}
        <li class="tot"><div class="main"><b>סה״כ בידי העסק</b></div><b>${ils(pv.money.total)}</b></li></ul>
      <h3 style="margin-top:10px">מתוך הכסף</h3>
      <ul class="list">${pv.designation.filter(d => d.amount || d.key === 'available').map(d => h`<li><div class="main">${d.label}${d.need > d.amount ? h`<span class="tiny bad"> (חסרים ${ilsT(d.need - d.amount)})</span>` : ''}</div><b>${ils(d.amount)}</b></li>`)}</ul>
    </div>
    <div class="card"><h3>מצב כל שותף</h3>${settleTable(pv)}</div>
    <div class="card"><h3>מי חייב למי וכמה</h3>${transfersList(pv, { actions: true })}</div>
    <div class="card"><h3>ביצוע התחשבנות</h3>
      ${field('סכום לחלוקת רווחים עכשיו', raw(`<input id="da" inputmode="decimal" value="${pv.maxDistribute / 100}" ${pv.maxDistribute ? '' : 'disabled'}>`), raw(`אפשר לחלק עד ${ilsT(pv.maxDistribute)} — רק מכסף שהתקבל בפועל, אחרי החזר ההשקעה וההוצאות.`))}
      <button class="btn block" id="go">ביצוע התחשבנות — תצוגה מקדימה</button>
      ${OWN() ? '' : h`<div class="hint">האישור עצמו שמור למנהל הראשי.</div>`}</div>
    <div class="card"><h3>עובדים וגורמים שמקבלים כסף<span class="grow"></span>${W() ? h`<button class="btn sm sec" id="addh">＋ הוספה</button>` : ''}</h3>
      ${hl.length ? h`<ul class="list">${hl.map(x => h`<li><div class="main">${x.name} <span class="tiny muted">${x.kindName}${x.active ? '' : ' · לא פעיל'}</span></div><b>${ils(x.balance)}</b></li>`)}</ul>` : h`<p class="muted small">עדיין לא הוגדרו. עובד שמקבל כסף מלקוח יופיע כאן עם הכסף שאצלו.</p>`}</div>
    ${OWN() ? h`<div class="card"><h3>סדר החזר ההשקעה</h3>
      <div class="seg wide" id="co"><button data-v="pro" class="${pv.designation && S.settings?.capitalOrder !== 'seq' ? 'on' : ''}">יחסי לסכום שכל אחד השקיע</button><button data-v="seq" class="${S.settings?.capitalOrder === 'seq' ? 'on' : ''}">לפי סדר שאני קובע</button></div>
      <div id="cso"></div><div class="hint">אחוז ההשקעה ואחוז חלוקת הרווחים נפרדים. את אחוזי הרווח משנים במסך השותפים.</div></div>` : ''}
    <div class="card"><h3>היסטוריית התחשבנויות</h3>
      ${hist.length ? h`<ul class="list">${hist.map(x => h`<li class="click" data-go="#/settle/${x.id}"><div class="main"><b>${dmy(x.date)} · ${x.amount ? `חולקו ${ilsT(x.amount)}` : 'ללא חלוקה'}</b><span class="tiny muted">${x.by_name || ''} · ${dt(x.at)}${x.note ? ' · ' + x.note : ''}</span></div><span class="muted">‹</span></li>`)}</ul>` : h`<p class="muted small">עדיין לא בוצעה התחשבנות.</p>`}</div>`;
  $$('[data-go]', body).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  $$('[data-tr]', body).forEach(b => b.onclick = () => recordTransfer(pv.transfers[Number(b.dataset.tr)]));
  const mv = $('#mv', body); if (mv) mv.onclick = () => moveForm({});
  const ah = $('#addh', body); if (ah) ah.onclick = () => holderForm({});
  $('#go', body).onclick = () => previewSheet($('#da', body).value);
  if (OWN()) {
    const order = () => S.settings?.capitalSeq?.length ? S.settings.capitalSeq : S.partners.map(p => p.id);
    const drawSeq = () => { $('#cso', body).innerHTML = S.settings?.capitalOrder === 'seq' ? h`<ol class="small">${order().map((pid, i) => h`<li>${S.partners.find(p => p.id === Number(pid))?.name || ''} ${i ? h`<button class="btn ghost sm" data-up="${i}">↑ להקדים</button>` : ''}</li>`)}</ol>`.s : ''; $$('[data-up]', body).forEach(b => b.onclick = () => { const o = [...order()]; const i = Number(b.dataset.up); [o[i - 1], o[i]] = [o[i], o[i - 1]]; save('seq', o); }); };
    const save = async (mode, seq) => { S.settings = await api('POST', '/api/settings', { capitalOrder: mode, capitalSeq: seq || order() }); toast('סדר ההחזר נשמר'); refresh(); };
    $$('#co button', body).forEach(b => b.onclick = () => save(b.dataset.v));
    drawSeq();
  }
}

// תצוגה מקדימה של כל החישובים לפני האישור
async function previewSheet(amount) {
  const pv = await get('/api/settle?distribute=' + encodeURIComponent(toAg(amount) / 100));
  const s = sheet('תצוגה מקדימה — התחשבנות שותפים', h`
    ${lockBanner(pv.lock)}
    ${pv.overMax ? h`<div class="note-box bad small">ביקשת לחלק ${ilsT(pv.requested)}, אבל אפשר לחלק עד ${ilsT(pv.maxDistribute)}. התצוגה מחושבת לפי ${ilsT(pv.distribute)}.</div>` : ''}
    <div class="calc"><div class="line tot"><span>חלוקת רווחים בהתחשבנות הזו</span>${ils(pv.distribute)}</div>
      ${pv.shares.map(x => h`<div class="line"><span>${x.name} (${x.pct}%)</span>${ils(x.amount)}</div>`)}</div>
    ${settleTable(pv)}
    <h3 style="margin-top:12px">העברות לאיזון החשבון</h3>${transfersList(pv, { actions: false })}
    <div class="hint">באישור: הרווח מוקצה לשותפים וההתחשבנות נשמרת בהיסטוריה. ההעברות עצמן נרשמות אחר כך כל אחת בנפרד (כפתור ״רישום״).</div>
    ${OWN() ? h`${field('הערה (לא חובה)', raw('<input id="nt">'))}<button class="btn block" id="ok" ${pv.overMax ? 'disabled' : ''}>אישור ושמירת ההתחשבנות</button>` : h`<div class="note-box small">רק המנהל הראשי יכול לאשר התחשבנות.</div>`}`);
  const ok = $('#ok', s.el);
  if (ok) bindSubmit(s.el, '#ok', async (key) => {
    const out = await api('POST', '/api/settle', { distribute: pv.distribute / 100, stateId: pv.stateId, note: $('#nt', s.el).value }, { idem: key });
    s.close(true); toast(out.distribute ? `ההתחשבנות אושרה · חולקו ${ilsT(out.distribute)}` : 'ההתחשבנות נשמרה'); location.hash = '#/settle/' + out.id;
  });
}

// התחשבנות שאושרה: תצוגה מלאה מההיסטוריה + דוח PDF (הדפסה / שמירה כ־PDF)
async function settlementView(main, id) {
  const x = await get('/api/settlements/' + id);
  const pv = x.snapshot;
  main.innerHTML = h`<div class="row no-print"><a href="#/settle" class="btn ghost sm">→ להתחשבנות</a><span class="grow"></span><button class="btn sm" id="pr">הפקת דוח PDF</button></div>
    <div class="report">
      <h2 class="page-title">דוח התחשבנות שותפים מס׳ ${x.id}</h2>
      <p class="small muted">אושר ע״י ${x.by_name || ''} · ${dt(x.at)}${x.note ? ` · ${x.note}` : ''}</p>
      <div class="calc"><div class="line tot"><span>חלוקת רווחים</span>${ils(pv.distribute)}</div>${pv.shares.map(s => h`<div class="line"><span>${s.name} (${s.pct}%)</span>${ils(s.amount)}</div>`)}</div>
      ${waterfallCard(pv.waterfall)}
      <div class="card"><h3>מצב כל שותף (לפני האישור)</h3>${settleTable(pv)}</div>
      <div class="card"><h3>העברות לאיזון החשבון</h3>${transfersList(pv, { actions: false })}</div>
      <div class="card"><h3>לאן היה מיועד הכסף</h3><ul class="list">${pv.designation.filter(d => d.amount).map(d => h`<li><div class="main">${d.label}</div><b>${ils(d.amount)}</b></li>`)}</ul></div>
    </div>`;
  $('#pr', main).onclick = () => { const t = document.title; document.title = `התחשבנות-שותפים-${x.id}`; window.print(); document.title = t; };
}

// רענון אוטומטי של מסכי הכסף כשהם פתוחים (בלי ללחוץ על רענון)
let timer = null;
export function autoRefresh(on) {
  clearInterval(timer); timer = null;
  if (on) timer = setInterval(() => { if (!document.hidden && !document.querySelector('.sheet') && /^#\/(home|settle)?$/.test(location.hash || '#/home')) refresh(); }, 30000);
}

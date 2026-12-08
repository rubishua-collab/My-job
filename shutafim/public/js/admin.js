// סגירת חשבון וחלוקה, מרכז התראות, הגדרות (טלפון, הזמנות, הרשאות, גיבויים), יומן ביקורת ותנועות.
import { range, api, get, h, raw, $, $$, sheet, toast, S, ils, ilsT, dmy, dt, todayIL, toAg, pname, DAYS, bindSubmit, field, fileField, uploadFrom, esc, segs } from './core.js';
import { voidForm } from './forms.js';
import { connectPhoneUI } from './push.js';
import { inviteForm } from './auth.js';

const W = () => S.me?.canWrite;
const O = () => S.me?.isOwner;

// ---------- עוד ----------
export function moreView(main) {
  const item = (href, icon, label, sub = '') => h`<li class="click" data-go="${href}"><span style="font-size:1.3rem">${icon}</span><div class="main"><b>${label}</b>${sub ? h`<span class="tiny muted">${sub}</span>` : ''}</div><span class="muted">‹</span></li>`;
  main.innerHTML = h`<h1 style="margin-bottom:10px">עוד</h1><div class="card"><ul class="list">
    ${S.me?.isOwner || S.me?.canWrite ? item('#/requests', '✅', O() ? 'בקשות לאישור' : 'הבקשות שלי', O() ? 'אישור, החזרה לתיקון או דחייה של שינויי השותף' : 'מה ממתין לאישור, מה אושר ומה הוחזר') : ''}
    ${O() ? item('#/online', '🟢', 'מחוברים עכשיו', 'מכשירים, פעילות אחרונה, ניתוק והשהיית גישה') : ''}
    ${O() ? item('#/users', '👤', 'ניהול משתמשים והזמנות', 'הזמנה אישית, הרשאות, איפוס סיסמה') : ''}
    ${item('#/expenses', '📤', 'הוצאות', 'לפי שבוע או חודש, עם אסמכתאות')}
    ${item('#/closings', '📒', 'חשבונות וחלוקה', 'סגירת חשבון, חלוקה בין השותפים, גרסאות')}
    ${item('#/events', '🔔', 'מרכז התראות', O() ? 'כל שינוי שהשותף ביצע ומצב המסירה לטלפון' : 'הפעולות שלך')}
    ${item('#/suppliers', '🚚', 'ספקים', 'רכישות, תשלומים, החזרות ויתרה פתוחה')}
    ${item('#/activity', '🧾', 'יומן תנועות', 'כסף ומלאי, עם סינון לפי שותף, ספק, לקוח ומוצר')}
    ${O() ? item('#/audit', '🛡️', 'יומן פעילות', 'כניסות, צפיות, ייצוא, בקשות, החלטות ושינויים — מוגן מעריכה') : ''}
    ${item('#/settings', '⚙️', 'הגדרות', O() ? 'חשבון, טלפון, הזמנות, הרשאות, גיבויים' : 'חשבון ואבטחה')}
  </ul></div>
  <button class="btn sec block" id="lo">יציאה</button>`;
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  $('#lo', main).onclick = async () => { await api('POST', '/api/auth/logout', {}); location.hash = '#/login'; location.reload(); };
}

// ---------- חשבונות ----------
export async function closingsView(main) {
  const list = await get('/api/closings');
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">חשבונות וחלוקה</h1>${W() ? h`<a class="btn sm" href="#/close">＋ סגירת חשבון</a>` : ''}</div>
    <div class="card">${list.length ? h`<ul class="list">${list.map(c => h`<li class="click" data-go="#/closing/${c.id}"><div class="main"><b>${range(c.start, c.end)} · ${c.type === 'month' ? 'חודשי' : 'שבועי'}</b>
      <span class="tiny muted">רווח ${ilsT(c.profit)} · נסגר ע״י ${c.closedBy || ''} ${dt(c.closedAt)}${c.version > 1 ? ` · גרסה ${c.version}` : ''}</span>
      <span class="tiny">${c.distribution.map(l => `${l.name}: ${ilsT(l.amount)} — ${l.status}`).join(' · ') || 'ללא חלוקה'}</span></div>
      <span class="chip ${c.status === 'closed' ? 'paid' : 'warn'}">${c.status === 'closed' ? 'סגור' : 'פתוח לתיקון'}</span></li>`)}</ul>` : h`<p class="muted">עדיין לא נסגר חשבון.</p>`}</div>`;
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
}

const reportTable = (r, P) => h`<table class="t"><tbody>
  <tr><td>יתרת פתיחה (קופה + אצל השותפים)</td><td>${ils(r.opening.total)}</td></tr>
  <tr><td>השקעות</td><td>${ils(r.investments)}</td></tr>
  <tr><td>רכישות מלאי</td><td>${ils(r.purchases)}</td></tr>
  <tr><td>מכירות (אחרי הנחות והחזרות)</td><td>${ils(r.sales)}</td></tr>
  <tr><td>גבייה בפועל</td><td>${ils(r.collected)}</td></tr>
  <tr><td>חובות לקוחות פתוחים בסוף התקופה</td><td>${ils(r.ar)}</td></tr>
  <tr><td>הוצאות</td><td>${ils(r.expenses)}</td></tr>
  <tr><td>עלות היחידות שנמכרו</td><td>${ils(r.cogs)}</td></tr>
  <tr class="sub"><td>רווח ממכירות התקופה</td><td>${ils(r.profit)}</td></tr>
  <tr><td>תשלומים לשותפים (החזר הוצאה / השקעה / רווח)</td><td>${ils(r.payouts.reimburse)} / ${ils(r.payouts.capital_return)} / ${ils(r.payouts.withdrawal)}</td></tr>
  <tr class="sub"><td>יתרת קופה בסוף התקופה</td><td>${ils(r.closing.cash)}</td></tr>
  ${P.map(p => h`<tr><td>הכסף שנמצא אצל ${p.name}</td><td>${ils(r.closing.held[p.id] || 0)}</td></tr>`)}
</tbody></table>`;

// אשף הסגירה: דוח → התאמת קופה → חלוקה → אישור
export async function closeView(main, q) {
  const params = new URLSearchParams(); if (q.get('type')) params.set('type', q.get('type')); if (q.get('date')) params.set('date', q.get('date'));
  const pv = await get('/api/closings/preview?' + params);
  const P = pv.partners;
  if (pv.existing) {
    main.innerHTML = h`<h1>סגירת חשבון</h1><div class="card"><div class="note-box">החשבון לתקופה ${dmy(pv.existing.start)}–${dmy(pv.existing.end)} כבר נסגר. אי אפשר לסגור או לחלק אותו פעמיים.</div>
      <a class="btn" href="#/closing/${pv.existing.id}">לחשבון הסגור</a> <a class="btn sec" href="#/close?date=${addDaysStr(pv.existing.end, 1)}">לתקופה הבאה</a></div>`;
    return;
  }
  const D = pv.distributable;
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/closings">→</a><h1 class="grow">סגירת חשבון</h1></div>
    <div class="card"><div class="row"><div class="grow"><b>${range(pv.from, pv.to)}</b><div class="tiny muted">${pv.type === 'month' ? 'חשבון חודשי' : 'חשבון שבועי'}${pv.shifted ? ' · מתחיל אחרי הסגירה הקודמת' : ''}</div></div>
      <div class="seg"><button data-t="week" class="${pv.type === 'week' ? 'on' : ''}">שבועי</button><button data-t="month" class="${pv.type === 'month' ? 'on' : ''}">חודשי</button></div></div>
      <div class="row" style="margin-top:8px"><button class="btn ghost sm" id="prev">תקופה קודמת</button><button class="btn ghost sm" id="next">תקופה הבאה</button></div>
      ${pv.to >= todayIL() ? h`<div class="note-box small">התקופה עדיין לא הסתיימה. אחרי הסגירה לא ניתן לרשום תנועות בתאריכים שלה בלי לפתוח את החשבון לתיקון.</div>` : ''}</div>
    <div class="card"><h3>1 · דוח לפני סגירה</h3>${reportTable(pv.report, P)}
      <p class="tiny muted">חוב לקוח שלא שולם עובר לתקופה הבאה. כשהכסף יתקבל — הוא יופיע בגבייה של התקופה שבה התקבל.</p></div>
    <div class="card"><h3>2 · התאמת קופה</h3><p class="small muted">כל שותף מזין כמה כסף של העסק מוחזק אצלו בפועל עכשיו.</p>
      <table class="t"><thead><tr><th>מקום</th><th>צפוי</th><th>בפועל</th><th>פער</th></tr></thead><tbody>
      ${pv.recon.map(r => h`<tr><td>${r.name}</td><td>${ils(r.expected)}</td><td><input data-rc="${r.key}" inputmode="decimal" value="${r.expected / 100}" style="width:100px"></td><td data-gap="${r.key}"></td></tr>`)}</tbody></table>
      <div id="gapw" class="hidden">${field('הסבר לפער (חובה)', raw('<input id="gn">'))}<label class="row small"><input type="checkbox" id="gp"> רשום את הפער כתנועת ״התאמת קופה״ (מחסור נרשם כהוצאה)</label></div></div>
    <div class="card"><h3>3 · חלוקה בין השותפים</h3>
      <div class="calc">
        <div class="line"><span>רווח מצטבר שטרם הוקצה</span>${ils(D.unallocated)}</div>
        <div class="line"><span>מזומן פנוי (אחרי התחייבויות${D.reserve ? ' ורזרבה' : ''})</span>${ils(D.freeCash)}</div>
        <div class="line tot"><span>זמין לחלוקה</span>${ils(D.amount)}</div></div>
      <div class="note-box small">${D.why}</div>
      ${field('כמה לחלק עכשיו', raw(`<input id="da" inputmode="decimal" value="${D.amount / 100}">`), 'אפשר לחלק רק חלק ולהשאיר את השאר בעסק')}
      ${P.map(p => h`<div class="row" style="margin-bottom:6px"><span class="grow">${p.name}</span><input data-dp="${p.id}" inputmode="decimal" value="${p.pct}" style="width:80px"> %</div>`)}
      <div class="row"><span class="grow">סה״כ אחוזים</span><span class="pct-sum" id="dps"></span></div>
      <div id="dprev"></div></div>
    <div id="cerr"></div>
    ${W() ? h`<button class="btn block" id="cl">סגירת החשבון${D.amount ? ' ואישור החלוקה' : ''}</button>` : h`<div class="note-box">הרשאת צפייה בלבד.</div>`}`;
  const go = (p) => { location.hash = '#/close?' + new URLSearchParams(p); };
  $$('.seg button', main).forEach(b => b.onclick = () => go({ type: b.dataset.t }));
  $('#prev', main).onclick = () => go({ type: pv.type, date: addDaysStr(pv.from, -1) });
  $('#next', main).onclick = () => go({ type: pv.type, date: addDaysStr(pv.to, 1) });
  const upd = () => {
    let gaps = 0;
    pv.recon.forEach(r => { const g = toAg($(`[data-rc="${r.key}"]`, main).value) - r.expected; gaps += g !== 0; $(`[data-gap="${r.key}"]`, main).innerHTML = g ? h`<b class="bad">${ils(g)}</b>`.s : '✓'; });
    $('#gapw', main).classList.toggle('hidden', !gaps);
    const amt = toAg($('#da', main).value), pcts = $$('[data-dp]', main).map(i => [Number(i.dataset.dp), Number(i.value || 0)]);
    const sum = pcts.reduce((a, [, x]) => a + x, 0);
    $('#dps', main).textContent = Math.round(sum * 100) / 100 + '%'; $('#dps', main).classList.toggle('badsum', Math.abs(sum - 100) > 1e-9);
    let left = amt;
    const lines = pcts.map(([id, pc], i) => { const a = i === pcts.length - 1 ? left : Math.round(amt * pc / 100); left -= a; return { id, pc, a }; });
    $('#dprev', main).innerHTML = h`<table class="t" style="margin-top:8px"><thead><tr><th>שותף</th><th>מגיע</th><th>כבר קיבל</th><th>נשאר להעביר</th></tr></thead><tbody>
      ${lines.map(l => h`<tr><td>${pname(l.id)} (${l.pc}%)</td><td>${ils(l.a)}</td><td>${ils(0)}</td><td>${ils(l.a)}</td></tr>`)}</tbody></table>
      <div class="calc"><div class="line"><span>יישאר בקופה ואצל השותפים אחרי ההעברות</span>${ils(pv.recon.reduce((a, r) => a + r.expected, 0) - amt)}</div>
      ${amt > D.amount ? h`<div class="err-box">אפשר לחלק עד ${ils(D.amount)}</div>` : ''}</div>`;
  };
  $$('input', main).forEach(i => i.oninput = upd); upd();
  if (W()) bindSubmit(main, '#cl', async (key) => {
    const recon = { cash: $('[data-rc="cash"]', main).value, held: Object.fromEntries(P.map(p => [p.id, $(`[data-rc="${p.id}"]`, main).value])) };
    const out = await api('POST', '/api/closings', { from: pv.from, to: pv.to, type: pv.type, recon, gapNote: $('#gn', main).value, postGap: $('#gp', main).checked,
      distribution: { amount: $('#da', main).value, pcts: Object.fromEntries($$('[data-dp]', main).map(i => [i.dataset.dp, i.value])) } }, { idem: key });
    toast('החשבון נסגר'); location.hash = '#/closing/' + out.id;
  });
}
const addDaysStr = (d, k) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };

export async function closingView(main, id) {
  const c = await get('/api/closings/' + id);
  const reload = () => closingView(main, id);
  const last = c.versions.at(-1);
  const P = S.partners;
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/closings">→</a><h1 class="grow">חשבון ${range(c.start, c.end)}</h1><span class="chip ${c.status === 'closed' ? 'paid' : 'warn'}">${c.status === 'closed' ? 'סגור' : 'פתוח לתיקון'}</span></div>
    ${c.status === 'reopened' ? h`<div class="note-box">החשבון נפתח לתיקון: ${c.reopenReason}. אפשר לרשום תיקונים בתאריכי התקופה, ואז לסגור מחדש כגרסה ${c.version + 1}.</div>` : ''}
    <div class="card"><h3>חלוקה בין השותפים</h3>
      ${c.pay.length ? h`<table class="t"><thead><tr><th>שותף</th><th>מגיע</th><th>קיבל</th><th>נשאר</th><th>מצב</th></tr></thead><tbody>
        ${c.pay.map(l => h`<tr><td>${l.name} (${l.pct}%)</td><td>${ils(l.amount)}</td><td>${ils(l.paid)}</td><td>${l.remaining >= 0 ? ils(l.remaining) : h`<span class="bad">לקזז ${ils(-l.remaining)}</span>`}</td>
        <td><span class="chip ${l.status === 'הכסף הועבר' ? 'paid' : l.remaining < 0 ? 'overdue' : 'planned'}">${l.status}</span>${W() && l.remaining > 0 ? h`<br><button class="btn sm" data-pay="${l.partnerId}" data-a="${l.remaining}" style="margin-top:4px">סימון העברה</button>` : ''}</td></tr>
        ${l.payouts.map(p => h`<tr><td colspan="5" class="tiny muted">↳ ${dmy(p.date)} הועברו ${ilsT(p.amount)} מ${p.source}${p.attachment ? raw(` · <a href="/api/files/${p.attachment}" target="_blank">אסמכתה</a>`) : ''}</td></tr>`)}`)}</tbody></table>
        <p class="tiny muted">״אושרה חלוקה״ = הסכום הוקצה לשותף. ״הכסף הועבר״ = סומן תשלום בפועל. יתרה שלילית אחרי תיקון תקוזז מהחלוקה הבאה.</p>` : h`<p class="muted small">בחשבון הזה לא אושרה חלוקה.</p>`}
      ${c.distributions.map(d => h`<p class="tiny muted">גרסה ${d.version}: אישר ${d.approved_name} ב־${dt(d.approved_at)} · ${ilsT(d.total)} · ${d.lines.map(l => `${l.name} ${l.pct}%`).join(' / ')}</p>`)}
    </div>
    <div class="card"><h3><span class="grow">עותק החשבון (גרסה ${last.version})</span></h3>
      <p class="tiny muted">נסגר ע״י ${last.by_name} ב־${dt(last.at)}${last.reason ? ` · סיבת תיקון: ${last.reason}` : ''}</p>
      ${reportTable(last.snapshot.report, P)}
      <h3 style="margin-top:10px">התאמת קופה</h3>
      <table class="t"><tbody>${(last.recon.places || []).map(r => h`<tr><td>${r.name}</td><td>צפוי ${ils(r.expected)}</td><td>בפועל ${ils(r.counted)}</td><td>${r.gap ? h`<b class="bad">פער ${ils(r.gap)}</b>` : '✓'}</td></tr>`)}</tbody></table>
      ${last.recon.note ? h`<p class="small">הסבר לפער: ${last.recon.note}</p>` : ''}</div>
    ${c.versions.length > 1 ? h`<div class="card"><h3>השוואת גרסאות</h3><div class="row">${field('גרסה', raw(`<select id="va">${c.versions.map(v => `<option ${v.version === 1 ? 'selected' : ''}>${v.version}</option>`).join('')}</select>`))}${field('מול', raw(`<select id="vb">${c.versions.map(v => `<option ${v.version === last.version ? 'selected' : ''}>${v.version}</option>`).join('')}</select>`))}</div><div id="cmp"></div></div>` : ''}
    ${W() ? h`<div class="row">${c.status === 'closed' ? h`<button class="btn warn" id="ro">פתיחה לתיקון</button>` : h`<button class="btn" id="rc">סגירה מחדש (גרסה ${c.version + 1})</button>`}</div>` : ''}`;
  if (c.versions.length > 1) {
    const cmp = () => {
      const a = c.versions.find(v => v.version === Number($('#va', main).value)), b = c.versions.find(v => v.version === Number($('#vb', main).value));
      const rows = [['מכירות', 'sales'], ['גבייה', 'collected'], ['הוצאות', 'expenses'], ['עלות יחידות', 'cogs'], ['רווח', 'profit'], ['חובות פתוחים', 'ar']].map(([l, k]) => [l, a.snapshot.report[k], b.snapshot.report[k]]);
      rows.push(['יתרת קופה', a.snapshot.report.closing.cash, b.snapshot.report.closing.cash]);
      rows.push(['סכום החלוקה', a.distribution?.total || 0, b.distribution?.total || 0]);
      for (const p of P) rows.push([`חלוקה ל${p.name}`, a.distribution?.lines.find(l => l.partnerId === p.id)?.amount || 0, b.distribution?.lines.find(l => l.partnerId === p.id)?.amount || 0]);
      $('#cmp', main).innerHTML = h`<table class="t"><thead><tr><th></th><th>גרסה ${a.version}</th><th>גרסה ${b.version}</th><th>הפרש</th></tr></thead><tbody>${rows.map(([l, x, y]) => h`<tr><td>${l}</td><td>${ils(x)}</td><td>${ils(y)}</td><td class="${y - x ? 'warn' : 'muted'}">${y - x ? ils(y - x) : '—'}</td></tr>`)}</tbody></table>
        ${b.reason ? h`<p class="small">סיבת התיקון: ${b.reason} · ${b.by_name} · ${dt(b.at)}</p>` : ''}`;
    };
    $('#va', main).onchange = cmp; $('#vb', main).onchange = cmp; cmp();
  }
  if (!W()) return;
  $$('[data-pay]', main).forEach(b => b.onclick = () => {
    const s = sheet('סימון העברת כסף ל' + pname(b.dataset.pay), h`<div class="grid2">${field('סכום', raw(`<input id="am" inputmode="decimal" value="${Number(b.dataset.a) / 100}">`))}${field('תאריך', raw(`<input id="dt" type="date" value="${todayIL()}">`))}</div>
      ${field('מאיפה יצא הכסף', raw(`<select id="sr"><option value="cash">קופת העסק</option>${P.map(p => `<option value="held:${p.id}">כספי העסק אצל ${p.name.replace(/</g, '')}</option>`).join('')}</select>`))}
      ${fileField('att')}${field('הערה', raw('<input id="nt">'))}<button class="btn block" id="sv">הכסף הועבר</button>`);
    bindSubmit(s.el, '#sv', async (key) => { const attachment = await uploadFrom(s.el, 'att'); await api('POST', `/api/closings/${c.id}/pay`, { partnerId: b.dataset.pay, amount: $('#am', s.el).value, date: $('#dt', s.el).value, source: $('#sr', s.el).value, note: $('#nt', s.el).value, attachment }, { idem: key }); s.close(true); toast('ההעברה סומנה'); reload(); });
  });
  if ($('#ro', main)) $('#ro', main).onclick = () => {
    const s = sheet('פתיחת חשבון סגור לתיקון', h`<p class="small">התיקון יישמר כגרסה חדשה. הגרסה המקורית נשארת, ואפשר להשוות ביניהן.</p>${field('סיבה (חובה)', raw('<input id="rs">'))}<button class="btn warn block" id="sv">פתיחה לתיקון</button>`);
    bindSubmit(s.el, '#sv', async (key) => { await api('POST', `/api/closings/${c.id}/reopen`, { reason: $('#rs', s.el).value }, { idem: key }); s.close(true); reload(); });
  };
  if ($('#rc', main)) $('#rc', main).onclick = async () => {
    const pv = await get('/api/closings/preview?from=' + c.start + '&to=' + c.start);
    const prev = c.distributions.at(-1);
    const s = sheet('סגירה מחדש', h`
      <p class="small">כולל את התיקונים שנרשמו. ההפרש בחלוקה יחושב מול מה שכבר שולם.</p>
      <h3>התאמת קופה</h3>${pv.recon.map(r => field(`${r.name} (צפוי ${ilsT(r.expected)})`, raw(`<input data-rc="${r.key}" inputmode="decimal" value="${r.expected / 100}">`)))}
      ${field('הסבר לפער (אם יש)', raw('<input id="gn">'))}
      <h3>חלוקה מתוקנת</h3><p class="tiny muted">זמין כעת: ${ilsT(pv.distributable.amount + (prev?.total || 0))} (כולל מה שכבר הוקצה בחשבון הזה)</p>
      ${field('סכום החלוקה', raw(`<input id="da" inputmode="decimal" value="${(prev?.total || 0) / 100}">`))}
      ${P.map(p => field(`${p.name} %`, raw(`<input data-dp="${p.id}" inputmode="decimal" value="${prev?.lines.find(l => l.partnerId === p.id)?.pct ?? (S.partners.find(x => x.id === p.id)?.profitPct)}">`)))}
      ${field('סיבת התיקון', raw(`<input id="rs" value="${(c.reopenReason || '').replace(/"/g, '&quot;')}">`))}
      <button class="btn block" id="sv">סגירה מחדש</button>`);
    bindSubmit(s.el, '#sv', async (key) => {
      await api('POST', `/api/closings/${c.id}/reclose`, { version: c.version, reason: $('#rs', s.el).value, gapNote: $('#gn', s.el).value,
        recon: { cash: $('[data-rc="cash"]', s.el).value, held: Object.fromEntries(P.map(p => [p.id, $(`[data-rc="${p.id}"]`, s.el).value])) },
        distribution: { amount: $('#da', s.el).value, pcts: Object.fromEntries($$('[data-dp]', s.el).map(i => [i.dataset.dp, i.value])) } }, { idem: key });
      s.close(true); toast('החשבון נסגר מחדש'); reload();
    });
  };
}

// ---------- מרכז התראות ----------
const DELIV = { sent: ['נמסר לטלפון', 'paid'], retry: ['ממתין לשליחה חוזרת', 'warn'], failed: ['המסירה נכשלה', 'overdue'], none: ['לא חובר טלפון', ''] };
export async function eventsView(main) {
  const d = await get('/api/events');
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">מרכז התראות</h1>${O() && d.unseen ? h`<button class="btn sm sec" id="sa">סימון הכול כנקרא</button>` : ''}</div>
    ${O() ? '' : h`<div class="note-box small">כל פעולה שאתה שומר נשלחת גם למנהל הראשי. אי אפשר להשתיק או למחוק את ההיסטוריה.</div>`}
    <div class="card">${d.items.length ? h`<ul class="list">${d.items.map(e => h`<li class="click" data-go="#/events/${e.id}"><div class="main"><b style="${e.seen || !O() ? '' : 'color:var(--brand)'}">${e.seen || !O() ? '' : '● '}${e.short}</b>
      <span class="tiny muted">${e.when} · ${e.actor || ''}</span><span class="tiny">${String(e.detail || '').split('\n')[0]}</span></div>
      ${O() ? h`<span class="chip ${DELIV[e.delivery][1]}">${DELIV[e.delivery][0]}</span>` : ''}</li>`)}</ul>` : h`<p class="muted">אין התראות.</p>`}</div>`;
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  if ($('#sa', main)) $('#sa', main).onclick = async () => { await api('POST', '/api/events/seen-all', {}); eventsView(main); };
}
export async function eventView(main, id) {
  const e = await get('/api/events/' + id);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/events">→</a><h1 class="grow">${e.short}</h1></div>
    <div class="card"><p class="muted small">${e.when} · בוצע ע״י <b>${e.actor || 'המערכת'}</b></p>
      ${e.changes.length ? h`<table class="t"><tbody>${e.changes.map(c => h`<tr><td>${c.label}</td><td>${c.from ? h`<span class="diff-from">${c.from}</span> ← ` : ''}<span class="diff-to">${c.to}</span></td></tr>`)}</tbody></table>` : ''}
      <p style="white-space:pre-line">${e.detail}</p>
      ${e.link ? h`<a class="btn sm" href="${e.link}">מעבר לרשומה</a>` : ''}</div>
    ${e.deliveries ? h`<div class="card"><h3>מצב המסירה לטלפון</h3>${e.deliveries.length ? h`<ul class="list">${e.deliveries.map(d => h`<li><div class="main"><b>${d.label || 'מכשיר'}</b><span class="tiny muted">${d.status === 'sent' ? 'נמסר ' + dt(d.sent_at) : d.status === 'retry' || d.status === 'pending' ? `ניסיון ${d.attempts}, הבא ${dt(d.next_at)} · ${d.last_error || ''}` : d.status === 'gone' ? 'המכשיר נותק' : 'נכשל: ' + (d.last_error || d.last_status)}</span></div></li>`)}</ul>
      ${e.delivery !== 'sent' ? h`<button class="btn sm sec" id="rs">שליחה חוזרת עכשיו</button>` : ''}` : h`<p class="small muted">לא היה טלפון מחובר בזמן האירוע. האירוע שמור כאן.</p>`}</div>` : ''}`;
  if ($('#rs', main)) $('#rs', main).onclick = async () => { await api('POST', `/api/events/${id}/resend`, {}); eventView(main, id); };
}

// ---------- הגדרות ----------
export async function settingsView(main, reloadMe) {
  const st = await get('/api/settings');
  main.innerHTML = h`<h1 style="margin-bottom:10px">הגדרות</h1>
    <div class="card"><h3>חשבון שבועי או חודשי</h3>
      <div class="seg wide" id="pt" style="margin-bottom:10px"><button data-v="week" class="${st.periodType === 'week' ? 'on' : ''}">שבועי</button><button data-v="month" class="${st.periodType === 'month' ? 'on' : ''}">חודשי</button></div>
      ${field('יום תחילת השבוע', raw(`<select id="ws">${DAYS.map((d, i) => `<option value="${i}" ${i === st.weekStart ? 'selected' : ''}>${d}</option>`).join('')}</select>`))}
      ${field('רזרבה שנשארת בעסק (₪)', raw(`<input id="rv" inputmode="decimal" value="${st.reserve / 100}">`), 'הסכום הזה לא ייחשב ככסף זמין לחלוקה')}
      ${field('קטגוריות הוצאה (מופרדות בפסיק)', raw(`<input id="ct" value="${(st.categories || []).join(', ').replace(/"/g, '&quot;')}">`))}
      <h3 style="margin-top:12px">פרטי העסק בקבלות</h3>
      ${field('שם העסק', raw(`<input id="bn" value="${esc(st.businessName || '')}">`))}
      <div class="grid2">${field('ע.מ. / ח.פ. (לא חובה)', raw(`<input id="bi" inputmode="numeric" value="${esc(st.businessId || '')}">`))}${field('טלפון העסק', raw(`<input id="bp" inputmode="tel" value="${esc(st.businessPhone || '')}">`))}</div>
      <label class="row small" style="gap:8px"><input type="checkbox" id="of" ${st.officialReceipts ? raw('checked') : ''}> מחוברת מערכת קבלות רשמית (אחרת המסמך נקרא ״אישור קבלת תשלום״)</label>
      ${W() ? h`<button class="btn sm" id="ss">שמירה</button>` : ''}</div>
    <div class="card"><h3>🔔 חיבור האייפון שלי</h3><p class="small muted">${O() ? 'כל בקשה חדשה, שינוי או משיכה של בקשה, כניסה ממכשיר חדש, ניסיונות כניסה חריגים ושינויי הרשאות שולחים התראה לאייפון הזה. במסך הנעילה מופיע נוסח כללי בלבד; הפרטים נפתחים אחרי כניסה. רק המנהל הראשי משנה את המכשיר שמקבל התראות מנהל.' : 'תקבל התראה כשבקשה שלך אושרה, נדחתה או הוחזרה לתיקון.'}</p><div id="push"></div></div>
    ${O() ? h`
      <div class="card"><h3>שותפים והרשאות</h3><div id="users"></div></div>
      <div class="card"><h3>הזמנות</h3><div id="invs"></div><button class="btn sm sec" id="ni">＋ הזמנה חדשה</button></div>
      <div class="card"><h3>גיבויים</h3><div id="bk"></div></div>` : ''}
    <div class="card"><h3>האבטחה שלי</h3>
      <p class="small">אימות דו-שלבי: <b class="good">פעיל</b> · שם משתמש: <b>${S.me.username || 'לא הוגדר'}</b></p>
      <div class="row" style="gap:8px">${field('שם משתמש לכניסה', raw(`<input id="un" class="ltr" autocapitalize="none" value="${esc(S.me.username || '')}">`))}<button class="btn sm sec" id="sun" style="align-self:end">שמירה</button></div>
      <p class="tiny muted">אחרי ההגדרה — התנתק והיכנס פעם אחת עם שם המשתמש כדי לוודא שהוא עובד. הכניסה בדוא״ל ממשיכה לעבוד.</p>
      <button class="btn sm sec" id="rcv">הפקת קודי שחזור חדשים</button>
      ${field('סיסמה נוכחית', raw('<input id="cp" type="password" autocomplete="current-password">'))}${field('סיסמה חדשה', raw('<input id="np" type="password" autocomplete="new-password">'))}
      <button class="btn sm sec" id="chp">שינוי סיסמה</button></div>`;
  let ptype = st.periodType;
  $$('#pt button', main).forEach(b => b.onclick = () => { ptype = b.dataset.v; $$('#pt button', main).forEach(x => x.classList.toggle('on', x === b)); });
  if (W()) $('#ss', main).onclick = async () => { try { await api('POST', '/api/settings', { periodType: ptype, weekStart: $('#ws', main).value, reserve: $('#rv', main).value, categories: $('#ct', main).value.split(',').map(s => s.trim()), businessName: $('#bn', main).value, businessId: $('#bi', main).value, businessPhone: $('#bp', main).value, officialReceipts: $('#of', main).checked }); sessionStorage.removeItem('period'); await reloadMe(); toast('ההגדרות נשמרו'); } catch (e) { toast(e.message, true); } };
  $('#sun', main).onclick = async () => { try { await api('POST', '/api/auth/username', { username: $('#un', main).value }); await reloadMe(true); toast('שם המשתמש נשמר. נסה להיכנס איתו.'); } catch (e) { toast(e.message, true); } };
  $('#rcv', main).onclick = async () => {
    if (!confirm('להפיק קודי שחזור חדשים? הקודים הקודמים יפסיקו לעבוד.')) return;
    try { const o = await api('POST', '/api/auth/recovery', {}); sheet('קודי שחזור חדשים', h`<p class="small">שמור אותם במקום בטוח (לא בטלפון הזה). כל קוד עובד פעם אחת.</p><p class="code">${o.recovery.join('  ')}</p>`); } catch (e) { toast(e.message, true); }
  };
  $('#chp', main).onclick = async () => { try { await api('POST', '/api/auth/password', { current: $('#cp', main).value, password: $('#np', main).value }); toast('הסיסמה שונתה. שאר החיבורים נותקו.'); } catch (e) { toast(e.message, true); } };
  connectPhoneUI($('#push', main));
  if (!O()) return;
  const users = async () => {
    const list = await get('/api/users');
    const el = $('#users', main);
    el.innerHTML = list.filter(u => u.role === 'partner').map(u => h`<div style="margin-bottom:10px"><b>${u.name}</b> <span class="tiny muted">${u.login}</span>
      ${u.active ? '' : h` <span class="chip overdue">גישה בוטלה</span>`}
      <label class="row" style="margin:8px 0"><input type="checkbox" data-sec="${u.id}" ${u.secondary_admin ? raw('checked') : ''} ${u.active ? '' : raw('disabled')}> <b>אדמין משני בפיקוח</b></label>
      <p class="tiny muted">${u.secondary_admin ? 'אדמין משני בפיקוח: עובד בכל המסכים ומכין שינויים, וכל שינוי נשלח אליך לאישור לפני שהוא נכנס לחשבון.' : 'צפייה בלבד.'} בעלות באתר, הזמנות, הרשאות והטלפון להתראות — רק אצלך.</p>
      <p class="tiny muted">חיבורים פעילים: ${u.sessions.length}${u.sessions[0] ? ` · אחרון ${dt(u.sessions[0].last_at)}` : ''} · אימות דו-שלבי: ${u.totp_on ? 'פעיל' : 'לא הוגדר'}</p>
      <div class="row">${u.active ? h`<button class="btn sm danger" data-off="${u.id}">ביטול הרשאה מיידי</button><button class="btn sm sec" data-lo="${u.id}">ניתוק כל החיבורים</button>` : h`<button class="btn sm" data-on="${u.id}">החזרת גישה</button>`}
      <button class="btn sm ghost" data-r2="${u.id}">איפוס אימות דו-שלבי</button></div></div>`).join('') || '<p class="muted small">השותף עדיין לא הצטרף. שלח לו הזמנה.</p>';
    const doit = async (url, body, msg) => { try { await api('POST', url, body); toast(msg); users(); } catch (e) { toast(e.message, true); users(); } };
    $$('[data-sec]', el).forEach(c => c.onchange = () => doit(`/api/users/${c.dataset.sec}/secondary`, { on: c.checked }, c.checked ? 'השותף הוא עכשיו אדמין משני' : 'השותף חזר לצפייה בלבד'));
    $$('[data-off]', el).forEach(b => b.onclick = () => confirm('לבטל את הגישה של השותף ולנתק אותו מיד?') && doit(`/api/users/${b.dataset.off}/active`, { on: false }, 'הגישה בוטלה וכל החיבורים נותקו'));
    $$('[data-on]', el).forEach(b => b.onclick = () => doit(`/api/users/${b.dataset.on}/active`, { on: true }, 'הגישה הוחזרה'));
    $$('[data-lo]', el).forEach(b => b.onclick = () => doit(`/api/users/${b.dataset.lo}/logout-all`, {}, 'כל החיבורים נותקו'));
    $$('[data-r2]', el).forEach(b => b.onclick = () => confirm('לאפס את האימות הדו-שלבי של השותף? הוא ינותק ויידרש להגדיר אותו מחדש.') && doit(`/api/users/${b.dataset.r2}/reset-2fa`, {}, 'האימות אופס'));
  };
  const invs = async () => {
    const list = await get('/api/invites');
    const ST = { pending: ['ממתינה', 'planned'], verified: ['פרטי הקשר אומתו', 'planned'], used: ['נוצלה', 'paid'], expired: ['פג תוקף', 'void'], revoked: ['בוטלה', 'void'] };
    $('#invs', main).innerHTML = list.length ? h`<ul class="list">${list.map(i => h`<li><div class="main"><b>${i.name} · <span class="num">${i.contact}</span></b>
      <span class="tiny muted">נוצרה ${dt(i.createdAt)} · בתוקף עד ${dt(i.expiresAt)}${i.usedAt ? ' · נוצלה ' + dt(i.usedAt) : ''}</span>
      ${i.manualCode ? h`<div class="note-box small">קוד האימות שהשותף ביקש: <b class="num">${i.manualCode}</b> — מסור אותו לשותף עצמו בשיחה ישירה.</div>` : ''}</div>
      <span class="chip ${ST[i.status][1]}">${ST[i.status][0]}</span>
      ${['pending', 'verified'].includes(i.status) ? h`<button class="btn ghost sm" data-rv="${i.id}">ביטול</button>` : ''}${i.status !== 'used' ? h`<button class="btn ghost sm" data-ri="${i.id}">הנפקה מחדש</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין הזמנות.</p>`;
    $$('[data-rv]', main).forEach(b => b.onclick = async () => { await api('POST', `/api/invites/${b.dataset.rv}/revoke`, {}); invs(); });
    $$('[data-ri]', main).forEach(b => b.onclick = async () => {
      try { const o = await api('POST', `/api/invites/${b.dataset.ri}/reissue`, {}); const link = o.link.startsWith('http') ? o.link : location.origin + '/' + o.link.replace(/^\//, ''); sheet('הזמנה חדשה', h`<p>ההזמנה הקודמת בוטלה. הקישור החדש:</p><p class="code">${link}</p><a class="btn sm" href="https://wa.me/?text=${encodeURIComponent('הזמנה לחשבון שותפים: ' + link)}" target="_blank">שליחה בוואטסאפ</a>`); invs(); }
      catch (e) { toast(e.message, true); }
    });
  };
  $('#ni', main).onclick = () => { const s = sheet('הזמנת שותף', h`<div id="f"></div>`); inviteForm($('#f', s.el), invs); };
  const bk = async () => {
    const list = await get('/api/backups');
    $('#bk', main).innerHTML = h`<p class="small muted">גיבוי אוטומטי מוצפן פעם ביום, ומיד אחריו בדיקת שחזור (פתיחת העותק, בדיקת תקינות והשוואת רשומות ויתרות).</p>
      ${list.slice(0, 5).map(b => h`<p class="small">${b.ok ? '✅' : '❌'} ${b.when} · ${Math.round(b.size / 1024)}KB · ${b.ok ? 'שחזור נבדק ותקין' : 'בדיקת השחזור נכשלה'}</p>`)}
      <button class="btn sm sec" id="bn">גיבוי ובדיקת שחזור עכשיו</button>`;
    $('#bn', main).onclick = async () => { try { const o = await api('POST', '/api/backups', {}); toast(o.ok ? 'הגיבוי נוצר והשחזור נבדק' : 'בדיקת השחזור נכשלה', !o.ok); bk(); } catch (e) { toast(e.message, true); } };
  };
  users(); invs(); bk();
}

// ---------- יומן ביקורת ותנועות ----------
export async function auditView(main) {
  const [users, customers] = await Promise.all([get('/api/users').catch(() => []), get('/api/customers').catch(() => [])]);
  const kinds = ['כניסה', 'יציאה', 'ניתוק', 'צפייה', 'הורדת', 'ייצוא', 'בקשה', 'אישור בקשה', 'דחייה', 'החזרה לתיקון', 'שינוי הרשאה', 'קבלת תשלום', 'הוצאה', 'מכירה', 'סיסמה'];
  main.innerHTML = h`<h1 style="margin-bottom:10px">יומן פעילות</h1><p class="small muted">היומן מוגן מעריכה ומחיקה. נרשמים: כניסות וניתוקים, צפייה בכרטיסי לקוח וחשבונות היסטוריים, הורדות וייצוא, בקשות, החלטות ושינויים (לפני/אחרי, מי ביקש, מי אישר ומתי). סיסמאות, קודים ומפתחות לא נרשמים.</p>
    <details class="card filt" open><summary>סינון</summary><div class="grid2">
      ${field('משתמש', raw(`<select id="fu"><option value="">כולם</option>${users.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>`))}
      ${field('לקוח', raw(`<select id="fc"><option value="">כל הלקוחות</option>${customers.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>`))}
      ${field('סוג פעולה', raw(`<select id="fa"><option value="">הכול</option>${kinds.map(k => `<option>${k}</option>`).join('')}</select>`))}
      ${field('חיפוש חופשי', raw('<input id="q" placeholder="פעולה או משתמש">'))}
      ${field('מתאריך', raw('<input type="date" id="ff">'))}${field('עד תאריך', raw('<input type="date" id="ft">'))}
    </div></details><div class="card" id="al"></div>`;
  const load = async () => {
    const p = new URLSearchParams(Object.entries({ user: $('#fu', main).value, customer: $('#fc', main).value, action: $('#fa', main).value, q: $('#q', main).value, from: $('#ff', main).value, to: $('#ft', main).value }).filter(([, v]) => v));
    const rows = await get('/api/audit?' + p);
    const show = (o) => o ? Object.entries(o).filter(([k]) => !/^(id|txn_id|created_at|created_by)$/.test(k)).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : '';
    $('#al', main).innerHTML = rows.length ? h`<ul class="list">${rows.map(a => h`<li ${a.link ? raw(`class="click" data-go="${esc(a.link)}"`) : ''}><div class="main"><b class="${/חריג|שגוי/.test(a.action) ? 'bad' : ''}">${a.action}</b>
      <span class="tiny muted">${dt(a.at)} · ${a.user_name || '—'}${a.approved_name ? ` · אושר ע״י ${a.approved_name}` : ''}${a.request_id ? ` · בקשה ${a.request_id}` : ''}${a.ip ? ' · ' + a.ip : ''}</span>
      ${a.before ? h`<span class="tiny diff-from" style="display:block">לפני: ${show(a.before)}</span>` : ''}${a.after ? h`<span class="tiny" style="display:block">אחרי: ${show(a.after)}</span>` : ''}</div></li>`)}</ul>`.s : '<p class="muted">אין רשומות.</p>';
    $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  };
  let t; ['fu', 'fc', 'fa', 'ff', 'ft'].forEach(id => { $('#' + id, main).onchange = load; });
  $('#q', main).oninput = () => { clearTimeout(t); t = setTimeout(load, 250); };
  load();
}
export async function activityView(main, q = new URLSearchParams()) {
  const keys = ['view', 'partner', 'supplier', 'customer', 'product', 'kind', 'from', 'to'];
  const cur = Object.fromEntries(keys.map(k => [k, q.get(k) || '']));
  if (!cur.view) cur.view = 'all';
  const qs = new URLSearchParams(Object.entries(cur).filter(([, v]) => v)).toString();
  const d = await get('/api/journal?' + qs);
  const opt = (list, val, all) => `<option value="">${all}</option>` + list.map(x => `<option value="${x.id}" ${String(x.id) === String(val) ? 'selected' : ''}>${esc(x.name ?? x.label)}</option>`).join('');
  const kinds = d.filters.kinds.filter(k => cur.view === 'all' || k.id.startsWith(cur.view === 'stock' ? 'stock:' : 'money:'));
  const active = keys.slice(1).filter(k => cur[k]).length;
  main.innerHTML = h`<h1 style="margin-bottom:10px">יומן תנועות</h1>
    <div class="seg" id="vw">${[['all', 'הכול'], ['stock', 'מלאי'], ['money', 'כסף']].map(([k, l]) => h`<button data-v="${k}" class="${cur.view === k ? 'on' : ''}">${l}</button>`)}</div>
    <details class="card filt" ${active ? raw('open') : ''}><summary>סינון${active ? ` (${active})` : ''}</summary>
      <div class="grid2">
        ${field('שותף', raw(`<select data-f="partner">${opt(S.partners, cur.partner, 'כל השותפים')}</select>`))}
        ${field('ספק', raw(`<select data-f="supplier">${opt(d.filters.suppliers, cur.supplier, 'כל הספקים')}</select>`))}
        ${field('לקוח', raw(`<select data-f="customer">${opt(d.filters.customers, cur.customer, 'כל הלקוחות')}</select>`))}
        ${field('מוצר', raw(`<select data-f="product">${opt(d.filters.products, cur.product, 'כל המוצרים')}</select>`))}
        ${field('סוג פעולה', raw(`<select data-f="kind">${opt(kinds, cur.kind, 'כל הסוגים')}</select>`))}
        <div></div>
        ${field('מתאריך', raw(`<input type="date" data-f="from" value="${esc(cur.from)}">`))}${field('עד תאריך', raw(`<input type="date" data-f="to" value="${esc(cur.to)}">`))}
      </div>${active ? h`<button class="btn ghost sm" id="clr">ניקוי הסינון</button>` : ''}</details>
    <div class="row" style="margin-bottom:8px"><p class="small muted grow" style="margin:0">שום תנועה לא נמחקת: תיקון נרשם כתנועה נגדית עם סיבה (↩︎). ${d.rows.length} תנועות${d.more ? ' (מוצגות 500 האחרונות; בייצוא — כולן)' : ''}.</p>
      <a class="btn sm sec" id="csv" href="/api/journal.csv?${esc(qs)}" download>ייצוא לאקסל</a></div>
    <div class="card">${d.rows.length ? h`<ul class="list">${d.rows.map(r => h`<li ${r.link ? raw(`data-go="${esc(r.link)}" class="click"`) : ''}><div class="main">
      <span class="tl-k">${dmy(r.date)} · ${r.type === 'stock' ? 'מלאי' : 'כסף'} · ${r.kind}${r.reversal ? ' ↩︎' : ''}</span>
      <span class="${r.voided ? 'diff-from' : ''}">${segs(r.segs)}${r.type === 'money' ? h` · <b>${ils(r.amount)}</b>` : ''}</span>
      <span class="tiny muted">${r.by || ''}${r.at ? ' · ' + dt(r.at) : ''}</span>${r.reason ? h`<span class="tiny warn">סיבה: ${r.reason}</span>` : ''}</div>
      ${r.voidable && W() ? h`<button class="btn ghost sm" data-vo="${r.id}">ביטול</button>` : ''}</li>`)}</ul>` : h`<p class="muted">אין תנועות שמתאימות לסינון.</p>`}</div>`;
  const go = (patch) => { const nx = { ...cur, ...patch }; location.hash = '#/activity?' + new URLSearchParams(Object.entries(nx).filter(([, v]) => v)).toString(); };
  $$('[data-v]', main).forEach(b => b.onclick = () => go({ view: b.dataset.v, kind: '' }));
  $$('[data-f]', main).forEach(el => el.onchange = () => go({ [el.dataset.f]: el.value }));
  if ($('#clr', main)) $('#clr', main).onclick = () => go(Object.fromEntries(keys.slice(1).map(k => [k, ''])));
  $$('[data-go]', main).forEach(li => li.onclick = (e) => { if (e.target.closest('a,button')) return; location.hash = li.dataset.go; });
  $$('[data-vo]', main).forEach(b => b.onclick = () => voidForm({ title: 'ביטול תנועת מלאי', url: `/api/stock/ops/${b.dataset.vo}/void`, onDone: () => activityView(main, q) }));
}

// מרכז האישורים: בקשות של השותף, החלטות המנהל, מחוברים עכשיו, ניהול משתמשים והזמנות.
import { api, get, h, raw, $, $$, sheet, toast, S, ils, ilsT, n, dmy, dt, field, esc, kebab, confirmAction, historySheet, refresh, bindSubmit } from './core.js';
import { inviteForm, waShareSheet } from './auth.js';

const O = () => S.me?.isOwner;
const ST = { draft: 'planned', pending: 'warn', returned: 'overdue', approved: 'paid', rejected: 'void', withdrawn: 'void' };
const val = (r) => r.unit === 'units' ? n(r.after) : ils(r.after);
const was = (r) => r.unit === 'units' ? n(r.before) : ils(r.before);
const ago = (t) => { if (!t) return ''; const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? 'עכשיו' : m < 60 ? `לפני ${m} דק׳` : m < 24 * 60 ? `לפני ${Math.round(m / 60)} שע׳` : dt(t); };

// ---------- כרטיסים במסך הבית ----------
export async function homeCards(el) {
  try {
    const c = await get('/api/requests/count');
    if (O()) {
      const on = await get('/api/online').catch(() => null);
      el.innerHTML = h`<div class="row" style="gap:8px;margin-bottom:10px">
        <a class="tile grow ${c.pending ? 'warn' : ''}" href="#/requests?status=pending"><span class="k">ממתין לאישור שלי</span><span class="v">${n(c.pending)}</span><span class="s">${c.pending ? 'לחץ לבדיקה ואישור' : 'אין בקשות פתוחות'}</span></a>
        ${on ? h`<a class="tile grow" href="#/online"><span class="k">מחוברים עכשיו</span><span class="v">${n(on.online)}</span><span class="s">${on.users.filter(u => u.status !== 'away').map(u => u.name).join(', ') || '—'}</span></a>` : ''}
      </div>`.s;
    } else if (S.me?.canWrite) {
      el.innerHTML = h`<a class="tile block-tile ${c.returned ? 'bad' : ''}" href="#/requests" style="margin-bottom:10px"><span class="k">הבקשות שלי</span>
        <span class="v">${n(c.pending)} ממתינות</span><span class="s">${c.returned ? `${c.returned} הוחזרו לתיקון · ` : ''}${c.draftLines ? `טיוטה פתוחה: ${c.draftLines} שורות` : 'כל שינוי נשלח לאישור ' + (S.me.ownerName || 'המנהל')}</span></a>`.s;
    }
  } catch { /* */ }
}

// ---------- רשימת בקשות ----------
export async function requestsView(main, q = new URLSearchParams()) {
  const cur = Object.fromEntries(['status', 'user', 'customer', 'kind', 'from', 'to'].map(k => [k, q.get(k) || '']));
  if (!cur.status && O()) cur.status = 'pending';
  const qs = new URLSearchParams(Object.entries(cur).filter(([, v]) => v)).toString();
  const [rows, customers] = await Promise.all([get('/api/requests?' + qs), get('/api/customers').catch(() => [])]);
  const users = O() ? await get('/api/users').catch(() => []) : [];
  const tabs = O() ? [['pending', 'ממתין לאישור'], ['returned', 'הוחזרו לתיקון'], ['approved', 'אושרו'], ['rejected', 'נדחו'], ['', 'הכול']]
    : [['open', 'פתוחות'], ['approved', 'אושרו'], ['rejected', 'נדחו'], ['', 'הכול']];
  const kinds = ['גבייה', 'מכירה', 'הוצאה', 'רכישת מלאי', 'השקעה', 'גישה'];
  main.innerHTML = h`<h1 style="margin-bottom:10px">${O() ? 'בקשות לאישור' : 'הבקשות שלי'}</h1>
    <div class="seg wide" id="st">${tabs.map(([k, l]) => h`<button data-v="${k}" class="${cur.status === k ? 'on' : ''}">${l}</button>`)}</div>
    <details class="card filt"><summary>סינון</summary><div class="grid2">
      ${O() ? field('שותף', raw(`<select data-f="user"><option value="">כולם</option>${users.filter(u => u.role !== 'owner').map(u => `<option value="${u.id}" ${String(u.id) === cur.user ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`)) : ''}
      ${field('לקוח', raw(`<select data-f="customer"><option value="">כל הלקוחות</option>${customers.map(c => `<option value="${c.id}" ${String(c.id) === cur.customer ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`))}
      ${field('סוג פעולה', raw(`<select data-f="kind"><option value="">הכול</option>${kinds.map(k => `<option ${k === cur.kind ? 'selected' : ''}>${k}</option>`).join('')}</select>`))}
      ${field('מתאריך', raw(`<input type="date" data-f="from" value="${esc(cur.from)}">`))}${field('עד תאריך', raw(`<input type="date" data-f="to" value="${esc(cur.to)}">`))}
    </div></details>
    ${!O() ? h`<button class="btn sec sm" id="acc" style="margin-bottom:10px">בקשת גישה לחשבון סגור / ייצוא</button>` : ''}
    <div class="card">${rows.length ? h`<ul class="list">${rows.map(r => h`<li class="click" data-go="#/requests/${r.id}"><div class="main">
      <b>${r.title}${r.customer ? ' · ' + r.customer : ''}</b>
      <span class="small">${r.summary}</span>
      <span class="tiny muted">${r.user} · הוגש ${dt(r.submittedAt || r.createdAt)}${r.businessDate ? ' · תאריך עסקי ' + dmy(r.businessDate) : ''}${r.lines > 1 ? ` · ${r.lines} שורות` : ''}</span></div>
      <span class="chip ${ST[r.status]}">${r.statusLabel}</span></li>`)}</ul>` : h`<p class="muted">אין בקשות.</p>`}</div>`;
  const go = (patch) => { location.hash = '#/requests?' + new URLSearchParams(Object.entries({ ...cur, ...patch }).filter(([, v]) => v !== '')).toString() + (patch.status === '' ? '&status=' : ''); };
  $$('#st button', main).forEach(b => b.onclick = () => go({ status: b.dataset.v }));
  $$('[data-f]', main).forEach(x => x.onchange = () => go({ [x.dataset.f]: x.value }));
  $$('[data-go]', main).forEach(li => li.onclick = () => { location.hash = li.dataset.go; });
  if ($('#acc', main)) $('#acc', main).onclick = () => accessForm();
}

export async function accessForm(resource) {
  const closings = await get('/api/closings').catch(() => []);
  const s = sheet('בקשת גישה', h`
    ${field('למה מבקשים גישה', raw(`<select id="rs">${closings.filter(c => c.status === 'closed').map(c => `<option value="closing:${c.id}" ${resource === 'closing:' + c.id ? 'selected' : ''}>חשבון סגור ${dmy(c.start)}–${dmy(c.end)}</option>`).join('')}<option value="export" ${resource === 'export' ? 'selected' : ''}>ייצוא מרוכז לאקסל</option></select>`))}
    <div class="grid2" id="rng">${field('מתאריך', raw('<input type="date" id="fr">'))}${field('עד תאריך', raw('<input type="date" id="to">'))}</div>
    ${field('למשך (שעות)', raw('<input id="hr" inputmode="numeric" value="24">'))}
    ${field('הסבר קצר', raw('<input id="nt">'))}
    <button class="btn block" id="sv">שלח ל${S.me.ownerName || 'המנהל'} לאישור</button>`);
  const R = s.el;
  const upd = () => $('#rng', R).classList.toggle('hidden', $('#rs', R).value !== 'export'); $('#rs', R).onchange = upd; upd();
  $('#sv', R).onclick = async () => {
    try { await api('POST', '/api/requests/access', { resource: $('#rs', R).value, from: $('#fr', R).value || null, to: $('#to', R).value || null, hours: $('#hr', R).value, note: $('#nt', R).value }); }
    catch (e) { if (!e.pending) toast(e.message, true); }
    s.close(true);
  };
}

// ---------- בקשה אחת ----------
export async function requestView(main, id) {
  let r = await get('/api/requests/' + id);
  const draw = (warn) => {
    const groups = [...new Set(r.impact.map(x => x.group))];
    main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/requests">→ בקשות</a><h1 class="grow">${r.title}</h1><span class="chip ${ST[r.status]}">${r.statusLabel}</span></div>
      ${warn ? h`<div class="err-box">${warn}</div>` : ''}
      <div class="card"><p class="small muted" style="margin:0">${r.user}${r.customer ? h` · לקוח: <a href="#/customer/${r.customerId}">${r.customer}</a>` : ''} · גרסה ${r.version}</p>
        <p class="tiny muted">נוצרה ${dt(r.createdAt)}${r.submittedAt ? ' · הוגשה ' + dt(r.submittedAt) : ''}${r.decidedAt ? ` · ${r.status === 'approved' ? 'אושרה' : 'הוחלט'} ${dt(r.decidedAt)} ע״י ${r.decidedBy}` : ''}</p>
        ${r.decisionNote ? h`<div class="note-box small">הערת ${r.decidedBy || 'המנהל'}: <b>${r.decisionNote}</b></div>` : ''}
        ${r.access ? h`<p><b>${r.access.text}</b></p>${r.result?.grant ? h`<p class="small good">הגישה בתוקף עד ${dt(r.result.grant.until)}</p>` : ''}` : ''}
        ${r.error ? h`<div class="err-box">אי אפשר לבצע כרגע: ${r.error}</div>` : ''}</div>
      ${r.items.map((it, i) => h`<div class="card"><h3><span class="grow">${r.items.length > 1 ? `${i + 1}. ` : ''}${it.kind}</span><span class="tiny muted">תאריך עסקי ${dmy(it.businessDate)}</span></h3>
        <p>${it.summary}</p>
        ${it.changes.length ? h`<table class="t"><thead><tr><th>שדה</th><th>ערך קיים</th><th>ערך מוצע</th></tr></thead><tbody>${it.changes.map(c => h`<tr><td>${c.label}</td><td class="diff-from">${c.from}</td><td><b>${c.to}</b></td></tr>`)}</tbody></table>` : ''}
        ${it.error ? h`<div class="err-box">${it.error}</div>` : ''}
        ${r.canEdit && it.fields.length ? h`<details><summary class="small">תיקון השורה</summary>${it.fields.map(f => field(f.label, raw(`<input data-it="${it.id}" data-k="${f.key}" value="${esc(f.value)}">`)))}
          <div class="row"><button class="btn sm" data-save="${it.id}">שמירת התיקון</button>${['draft', 'returned'].includes(r.status) && r.items.length > 1 ? h`<button class="btn sm ghost" data-rm="${it.id}">הסרת השורה</button>` : ''}</div></details>` : ''}
        ${it.link && r.status === 'approved' ? h`<a class="small" href="${it.link}">לרשומה שנוצרה ›</a>` : ''}
        ${r.result?.items?.[i]?.receiptId ? h` · <a class="small" href="#/receipt/${r.result.items[i].receiptId}">הצג קבלה</a>` : ''}
      </div>`)}
      ${groups.length ? h`<div class="card"><h3>${r.status === 'approved' ? 'ההשפעה שבוצעה' : 'ההשפעה אם תאושר'}</h3>
        ${groups.map(g => h`<div class="sec-title">${g}</div><table class="t"><tbody>${r.impact.filter(x => x.group === g).map(x => h`<tr><td>${x.label}</td>
          ${x.delta ? h`<td colspan="2"><b>${ils(x.after)}</b></td>` : h`<td class="diff-from">${was(x)}</td><td><b>${val(x)}</b></td>`}</tr>`)}</tbody></table>`)}
        ${r.items.some(i => i.kind === 'גבייה') && r.status !== 'approved' ? h`<p class="tiny muted">היתרות, הקופה והקבלה מתעדכנות רק אחרי אישור.</p>` : ''}</div>` : ''}
      ${r.canDecide ? h`<div class="card"><h3>ההחלטה שלך</h3>${field('הערה לשותף', raw('<input id="dn" placeholder="חובה בהחזרה לתיקון או בדחייה">'))}
        ${r.needsReauth ? h`<p class="tiny muted">פעולה רגישה — יתבקש קוד מאפליקציית האימות.</p>` : ''}
        <button class="btn block" id="ok" ${r.error ? raw('disabled') : ''}>אשר ובצע</button>
        <div class="row" style="margin-top:8px"><button class="btn sec grow" id="rt">החזר לתיקון</button><button class="btn danger grow" id="rj">דחה</button></div></div>` : ''}
      ${r.canSubmit ? h`<button class="btn block" id="sb">שלח ל${S.me.ownerName || 'המנהל'} לאישור</button>` : ''}
      ${r.canWithdraw ? h`<button class="btn ghost block" id="wd">משיכת הבקשה</button>` : ''}
      <div class="card"><h3>היסטוריה</h3><ul class="list tl">${r.log.map(l => h`<li><div class="main"><b>${l.action}</b><span class="tiny muted">${dt(l.at)} · ${l.user_name}${l.version ? ' · גרסה ' + l.version : ''}</span>
        ${l.note ? h`<span class="small">״${l.note}״</span>` : ''}${l.data?.changes ? h`<span class="tiny">${l.data.changes.map(c => `${c.label}: ${c.from} → ${c.to}`).join(' · ')}</span>` : ''}</div></li>`)}</ul></div>`;
    const act = async (path, body, msg) => {
      try { const o = await api('POST', `/api/requests/${r.id}/${path}`, body); toast(msg); r = o.request || o; if (!r.items) r = await get('/api/requests/' + id); draw(); }
      catch (e) {
        if (e.data?.changed && e.data.request) { r = e.data.request; draw(e.message); return; }
        toast(e.message, true);
      }
    };
    if ($('#ok', main)) {
      $('#ok', main).onclick = () => act('approve', { version: r.version, hash: r.hash, note: $('#dn', main).value }, 'אושר ובוצע');
      $('#rt', main).onclick = () => act('return', { note: $('#dn', main).value }, 'הוחזר לתיקון');
      $('#rj', main).onclick = () => act('reject', { note: $('#dn', main).value }, 'הבקשה נדחתה');
    }
    if ($('#sb', main)) $('#sb', main).onclick = () => act('submit', {}, 'נשלח לאישור');
    if ($('#wd', main)) $('#wd', main).onclick = () => confirm('למשוך את הבקשה?') && act('withdraw', {}, 'הבקשה נמשכה');
    $$('[data-save]', main).forEach(b => b.onclick = () => {
      const fields = Object.fromEntries($$(`[data-it="${b.dataset.save}"]`, main).map(x => [x.dataset.k, x.value]));
      act(`items/${b.dataset.save}`, { fields }, 'התיקון נשמר');
    });
    $$('[data-rm]', main).forEach(b => b.onclick = () => act(`items/${b.dataset.rm}/remove`, {}, 'השורה הוסרה'));
  };
  draw();
}

// ---------- מחוברים עכשיו ----------
export async function onlineView(main) {
  const d = await get('/api/online');
  const dot = { active: 'good', idle: 'warn', away: 'muted' };
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><h1 class="grow">מחוברים עכשיו · ${d.online}</h1><span class="tiny muted">מתרענן אוטומטית</span></div>
    ${d.users.map(u => h`<div class="card"><h3><span class="grow"><span class="${dot[u.status]}">●</span> ${u.name}</span><span class="chip">${u.roleLabel}</span></h3>
      ${!u.active ? h`<p class="bad small">הגישה מושהית</p>` : ''}
      ${u.sessions.length ? h`<ul class="list">${u.sessions.map(s => h`<li><div class="main"><b>${s.device}${s.here ? ' · המכשיר הזה' : ''}</b>
        <span class="tiny"><span class="${dot[s.status]}">${s.statusLabel}</span> · פעילות אחרונה ${ago(s.status === 'away' ? s.seenAt : s.activeAt)}</span>
        <span class="tiny muted">כניסה ${dt(s.loginAt)} · נראה ${dt(s.seenAt)}${s.ip ? ' · ' + s.ip : ''}</span></div>
        ${!s.here ? h`<button class="btn ghost sm" data-rv="${s.sid}">נתק מכשיר</button>` : ''}</li>`)}</ul>` : h`<p class="muted small">אין חיבורים פעילים${u.lastSeen ? ' · נראה לאחרונה ' + dt(u.lastSeen) : ''}</p>`}
      ${u.role !== 'owner' ? h`<div class="row" style="margin-top:8px">${u.sessions.length ? h`<button class="btn sm sec" data-all="${u.id}">נתק מכל המכשירים</button>` : ''}
        ${u.active ? h`<button class="btn sm danger" data-off="${u.id}">השהה גישה</button>` : h`<button class="btn sm" data-on="${u.id}">החזרת גישה</button>`}</div>` : ''}
    </div>`)}`;
  const doit = async (url, body, msg) => { try { await api('POST', url, body); toast(msg); } catch (e) { toast(e.message, true); } onlineView(main); };
  $$('[data-rv]', main).forEach(b => b.onclick = () => doit(`/api/sessions/${b.dataset.rv}/revoke`, {}, 'המכשיר נותק'));
  $$('[data-all]', main).forEach(b => b.onclick = () => doit(`/api/users/${b.dataset.all}/logout-all`, {}, 'כל המכשירים נותקו'));
  $$('[data-off]', main).forEach(b => b.onclick = () => confirm('להשהות את הגישה? כל המכשירים ינותקו וגם כניסה מחדש תיחסם.') && doit(`/api/users/${b.dataset.off}/active`, { on: false }, 'הגישה הושהתה'));
  $$('[data-on]', main).forEach(b => b.onclick = () => doit(`/api/users/${b.dataset.on}/active`, { on: true }, 'הגישה הוחזרה'));
  clearTimeout(onlineView.t);
  onlineView.t = setTimeout(() => { if (location.hash.startsWith('#/online') && !document.hidden) onlineView(main).catch(() => {}); }, 20000);
}

// ---------- ניהול משתמשים והזמנות ----------
export async function usersView(main) {
  const [list, invs] = await Promise.all([get('/api/users'), get('/api/invites')]);
  const IS = { pending: 'planned', used: 'paid', expired: 'void', revoked: 'void' };
  const MS = { delivered: 'paid', sent: 'planned', delayed: 'planned', failed: 'overdue', bounced: 'overdue', complained: 'overdue', not_configured: 'overdue' };
  const FAIL = { wrong: 'קוד שגוי', 'קוד שגוי': 'קוד שגוי', superseded: 'הוזן קוד ישן (נשלח קוד חדש יותר)', code_expired: 'הקוד פג', code_used: 'קוד שכבר נוצל', locked: 'הקוד ננעל אחרי ניסיונות שגויים', expired: 'ההזמנה פגה', revoked: 'ההזמנה בוטלה', used: 'כבר הופעל', ticket_expired: 'עבר זמן רב מדי בין האימות להשלמה', username: 'שם משתמש לא תקין', username_taken: 'שם משתמש תפוס', password: 'סיסמה חלשה', wa_failed: 'שליחת הקוד בוואטסאפ נכשלה', mail_failed: 'שליחת המייל נכשלה', need_email: 'חסרה כתובת דוא״ל', email_taken: 'כתובת בשימוש בחשבון אחר', awaiting_approval: 'ממתין לאישורך', approved: 'אושר', rejected: 'נדחה', whatsapp: 'נשלח בוואטסאפ', email: 'נשלח בדוא״ל' };
  const OKR = new Set(['whatsapp', 'email', 'approved', 'awaiting_approval']);
  const left = (ms) => { const m = Math.floor(ms / 60e3); return m >= 60 ? `${Math.floor(m / 60)} שע׳ ${m % 60} דק׳` : `${m} דק׳`; };
  const review = list.filter(u => u.origin?.review);
  main.innerHTML = h`<h1 style="margin-bottom:10px">ניהול משתמשים והזמנות</h1>
    <p class="small muted">חשבון חדש נפתח רק מהזמנה אישית שלך, אחרי שהמוזמן הזין קוד שנשלח לטלפון או לכתובת שאישרת. אין הרשמה ציבורית.</p>
    ${invs.some(i => i.awaitingApproval) ? h`<div class="card warn-card"><h3>🟣 ממתינים לאישורך (${invs.filter(i => i.awaitingApproval).length})</h3>
      <p class="small">המוזמנים האלה השלימו הרשמה ואימתו בקוד כתובת דוא״ל <b>שלא הגדרת בהזמנה</b>. החשבון ייפתח רק אם תאשר. אם אינך מכיר את הכתובת — דחה.</p>
      <ul class="list">${invs.filter(i => i.awaitingApproval).map(i => h`<li><div class="main"><b>${i.name || ''} · ${i.roleLabel}</b>
        <span class="small num ltr" dir="ltr" style="display:block;text-align:right">${i.claimEmail}</span>
        <span class="tiny muted">שם משתמש מבוקש: ${i.pendingUsername}${i.phone ? ' · הוזמן בטלפון ' + i.phone : ''}</span></div>
        <div class="row" style="gap:6px"><button class="btn sm good" data-approve="${i.id}">אישור</button><button class="btn sm ghost" data-reject="${i.id}">דחייה</button></div></li>`)}</ul></div>` : ''}
    <div class="card"><h3>הזמן משתמש</h3><div id="newinv"></div></div>
    ${review.length ? h`<div class="card"><h3>⚠️ חשבונות לבדיקה (${review.length})</h3>
      <p class="small">לחשבונות האלה אין הזמנה מאומתת בדוא״ל במנגנון החדש. הגישה שלהם <b>לא שונתה</b>. בדוק כל אחד והחלט אם להשאיר או לחסום (במסך המשתמשים למטה).</p>
      <ul class="list">${review.map(u => h`<li><div class="main"><b>${u.name}</b><span class="tiny muted">${u.login}${u.username ? ' · ' + u.username : ''} · נוצר ${dt(u.created_at)} · ${u.origin.label}${u.active ? '' : ' · חסום'}</span></div></li>`)}</ul></div>` : ''}
    <div class="card"><h3>הזמנות</h3>
      <p class="tiny muted">🔵 המייל נשלח / ההזמנה הוכנה לוואטסאפ · 🟡 ממתין לאימות (המוזמן התחיל) · 🟣 ממתין לאישורך לכתובת המייל · 🟢 החשבון הופעל · 🔴 ההזמנה פגה · 🟠 שליחת המייל נכשלה · ⚫ ההזמנה בוטלה</p>
      ${invs.length ? h`<ul class="list">${invs.map(i => h`<li><div class="main"><b><span class="inv-stage">${i.stageIcon} ${i.stageLabel}</span> · ${i.name || ''}</b>
        <span class="small num ltr" dir="ltr" style="display:block;text-align:right">${i.email || ''}${i.email && i.phone ? ' · ' : ''}${i.phone || ''}</span>
        <span class="tiny inv-meta">הזמנה ב${i.channel === 'whatsapp' ? '🟢 וואטסאפ' : '📧 דוא״ל'}${i.channel === 'whatsapp' && !i.email ? ' · ללא כתובת — כתובת שהמוזמן יזין תחכה לאישורך' : ''}${i.verifiedChannel ? ' · אומת ב' + (i.verifiedChannel === 'whatsapp' ? 'וואטסאפ' : 'דוא״ל') : ''}</span>
        <span class="tiny inv-meta">תפקיד: ${i.roleLabel}${i.partnerName ? ' · שותף: ' + i.partnerName : ' · ללא שיוך לשותף'}</span>
        <span class="tiny muted inv-meta">נשלחה ${dt(i.sentAt)} · ${i.status === 'pending' ? h`פוקעת ${dt(i.expiresAt)} · <b>נותרו ${left(i.leftMs)}</b>` : i.status === 'expired' ? h`פגה ${dt(i.expiresAt)}` : ''}${i.usedAt ? ' · הופעלה ' + dt(i.usedAt) : ''}${i.revokedAt ? ' · בוטלה ' + dt(i.revokedAt) : ''}</span>
        <span class="tiny inv-meta">${i.channel === 'whatsapp' && !i.mail ? 'שליחה' : 'מסירת המייל'}: <span class="chip wrap ${MS[i.mail] || ''}">${i.mailLabel}</span></span>
        ${i.mailError ? h`<span class="tiny bad inv-meta">סיבה: ${i.mailError}</span>` : ''}
        ${i.mailNote ? h`<span class="tiny muted inv-meta">${i.mailNote}</span>` : ''}
        <span class="tiny muted inv-meta">ניסיון אימות אחרון: ${i.lastAttemptAt ? dt(i.lastAttemptAt) : 'עדיין לא'}${i.lastFail ? h` · <span class="bad">סיבת כישלון: ${FAIL[i.lastFail] || i.lastFail}</span>` : ''}</span></div>
        ${kebab([
          { icon: '✅', label: 'אישור כתובת המייל והפעלת החשבון', hide: !i.canApprove, good: true, fn: () => approveInv(i) },
          { icon: '❌', label: 'דחיית כתובת המייל', hide: !i.canApprove, danger: true, fn: () => rejectInv(i) },
          { icon: i.channel === 'whatsapp' ? '🟢' : '📨', label: i.channel === 'whatsapp' ? 'שליחה מחדש בוואטסאפ (קישור נוסף + תוקף חדש)' : 'שליחת הזמנה מחדש (קוד חדש + תוקף חדש)', hide: !i.canResend, fn: () => resendInv(i.id) },
          { icon: '🔢', label: 'שליחת קוד אימות חדש', hide: !i.canCode, fn: () => codeInv(i.id) },
          { icon: '⏳', label: 'הארכת תוקף ב-48 שעות', hide: !i.canExtend, fn: () => doit(`/api/invites/${i.id}/extend`, {}, 'תוקף ההזמנה הוארך ב-48 שעות') },
          { icon: '✏️', label: 'תיקון כתובת או פרטים והנפקה מחדש', hide: !i.canEdit, fn: () => editInvite(i, reload) },
          { icon: '📜', label: 'היסטוריית ניסיונות האימות', fn: () => attemptsInv(i) },
          { icon: '⛔', label: 'ביטול ההזמנה', hide: !i.canRevoke, danger: true, fn: () => revokeInv(i) },
          { icon: '🗑️', label: 'מחיקת ההזמנה', hide: !i.canDelete, danger: true, fn: () => deleteInv(i) },
        ], { label: 'פעולות על ההזמנה' })}</li>`)}</ul>
        ${invs.some(i => i.canDelete) ? h`<button class="btn ghost sm" id="inv-clean">🧹 מחיקת הזמנות ישנות (שנוצלו, בוטלו או פגו)</button>` : ''}
        <p class="tiny muted">״שליחת הזמנה מחדש״ שולחת קוד חדש ומחדשת את התוקף ל-48 שעות. הקוד הקודם מפסיק לעבוד, אבל קישורים שכבר נשלחו ממשיכים לעבוד. תיקון כתובת הדוא״ל מבטל את הקישורים שנשלחו לכתובת הקודמת. קוד האימות עצמו לעולם לא מוצג כאן. ״נמסר״ מוצג רק לפי אישור מספק הדיוור.</p>` : h`<p class="muted small">אין הזמנות.</p>`}
      <button class="btn ghost sm" id="rf">רענון מצב המסירה</button></div>
    <div class="card"><h3>משתמשים</h3><ul class="list">${list.map(u => h`<li><div class="main"><b>${u.name} · ${u.roleLabel}</b>
      <span class="tiny">${u.status && u.status !== 'active' ? h`<span class="chip overdue">${u.statusLabel}</span> ` : ''}${u.partnerName ? h`שותף: ${u.partnerName} · ` : u.role === 'owner' ? '' : 'לא שותף · '}התחברות אחרונה: ${u.last_login_at ? dt(u.last_login_at) : 'עוד לא התחבר'}</span>
      ${u.block_reason ? h`<span class="tiny muted" style="display:block">סיבה: ${u.block_reason}</span>` : ''}
      <span class="tiny muted">${u.username ? 'שם משתמש: ' + u.username + ' · ' : ''}${u.login} · דוא״ל לקודי אימות: ${u.email || '—'} (${u.email_verified_at ? 'מאומת' : 'טרם אומת — יאומת בכניסה הבאה'}) · חיבורים: ${u.sessions.length}</span>
      <span class="tiny muted" style="display:block">מקור: ${u.origin?.label || '—'}</span>
      ${u.role !== 'owner' ? h`<label class="row tiny" style="margin:6px 0"><input type="radio" name="r${u.id}" data-role="${u.id}" value="0" ${!u.secondary_admin ? raw('checked') : ''} ${u.active ? '' : raw('disabled')}> צפייה בלבד
        <input type="radio" name="r${u.id}" data-role="${u.id}" value="1" ${u.secondary_admin ? raw('checked') : ''} ${u.active ? '' : raw('disabled')}> אדמין משני בפיקוח</label>
        ` : ''}
    </div>${kebab([
      { icon: '✏️', label: 'עריכת פרטים והרשאה', hide: u.role === 'owner', fn: () => editUser(u, reload) },
      { icon: '🔑', label: 'קישור איפוס סיסמה', hide: u.role === 'owner', fn: () => resetLink(u.id) },
      { icon: '📴', label: 'ניתוק מכל המכשירים', hide: u.role === 'owner' || !u.sessions.length, fn: () => logoutAll(u) },
      { icon: '⏸️', label: 'השעיה זמנית', hide: u.role === 'owner' || u.status !== 'active', fn: () => setStatus(u, 'suspended') },
      { icon: '🚫', label: 'חסימה', hide: u.role === 'owner' || u.status === 'blocked', danger: true, fn: () => setStatus(u, 'blocked') },
      { icon: '▶️', label: 'החזרה לפעילות', hide: u.role === 'owner' || u.status === 'active', good: true, fn: () => setStatus(u, 'active') },
      { icon: '📜', label: 'היסטוריית שינויים', fn: () => historySheet('user', u.id, `היסטוריה · ${u.name}`) },
      { icon: '🗑️', label: 'מחיקת משתמש', hide: u.role === 'owner', danger: true, fn: () => deleteUser(u) },
    ], { label: 'פעולות על המשתמש' })}</li>`)}</ul><p class="tiny muted">השעיה או חסימה מנתקות מיד את כל המכשירים של המשתמש, כולל מכשיר שכבר מחובר: הבקשה הבאה שלו נדחית בשרת. מחיקת משתמש לא מוחקת את הפעולות שעשה — ההיסטוריה העסקית ויומן הפעילות נשמרים, והמשתמש עובר לסל המחזור.</p></div>`.s;
  const reload = () => refresh();
  inviteForm($('#newinv', main), () => setTimeout(reload, 1500));
  const doit = async (url, body, msg) => { try { await api('POST', url, body); toast(msg); } catch (e) { toast(e.message, true); } refresh(); };
  $('#rf', main).onclick = reload;
  $$('[data-role]', main).forEach(x => x.onchange = () => doit(`/api/users/${x.dataset.role}/secondary`, { on: x.value === '1' }, 'ההרשאה עודכנה'));
  if ($('#inv-clean', main)) $('#inv-clean', main).onclick = async () => {
    const ok = await confirmAction({ title: 'מחיקת הזמנות ישנות', what: 'כל ההזמנות שנוצלו, בוטלו או שפג תוקפן', needReason: false, okLabel: 'מחיקה', restorable: true, effects: ['הזמנות ממתינות לא נמחקות', 'החשבונות שנפתחו מההזמנות לא מושפעים'] });
    if (ok === null) return; await doit('/api/invites/cleanup', {}, 'ההזמנות הישנות נמחקו');
  };
  $$('[data-approve]', main).forEach(b => b.onclick = () => approveInv(invs.find(i => i.id === Number(b.dataset.approve))));
  $$('[data-reject]', main).forEach(b => b.onclick = () => rejectInv(invs.find(i => i.id === Number(b.dataset.reject))));
  async function approveInv(i) {
    const ok = await confirmAction({ title: 'אישור כתובת המייל', what: 'כתובת', name: i.claimEmail, needReason: false, danger: false, okLabel: 'אישור והפעלת החשבון', effects: [`ייפתח חשבון ${i.roleLabel} עם שם המשתמש ${i.pendingUsername}`, 'המוזמן יקבל הודעה בדוא״ל שהחשבון אושר', 'כל כניסה שלו תחייב קוד שיישלח לכתובת הזו'] });
    if (ok !== null) await doit(`/api/invites/${i.id}/approve`, {}, 'הכתובת אושרה והחשבון הופעל');
  }
  async function rejectInv(i) {
    const ok = await confirmAction({ title: 'דחיית כתובת המייל', what: 'כתובת', name: i.claimEmail, needReason: false, okLabel: 'דחייה', effects: ['לא ייפתח חשבון', 'ההזמנה נשארת פתוחה: המוזמן יוכל להירשם שוב, ותוכל גם לבטל אותה'] });
    if (ok !== null) await doit(`/api/invites/${i.id}/reject`, {}, 'הכתובת נדחתה');
  }
  async function resendInv(id) {
    try { const o = await api('POST', `/api/invites/${id}/resend`, {}); if (o.share) { waShareSheet(o); refresh(); return; } toast(o.mail === 'sent' ? 'ההזמנה נשלחה מחדש עם קוד חדש' : 'השליחה נכשלה: ' + (o.mailError || o.mailLabel), o.mail !== 'sent'); } catch (e) { toast(e.message, true); }
    refresh();
  }
  async function codeInv(id) {
    try { const o = await api('POST', `/api/invites/${id}/code`, {}); toast(o.mail === 'sent' ? 'נשלח קוד אימות חדש למוזמן. הקוד הקודם בוטל' : 'השליחה נכשלה: ' + (o.mailError || o.mailLabel), o.mail !== 'sent'); } catch (e) { toast(e.message, true); }
    refresh();
  }
  async function attemptsInv(i) {
    const d = await get(`/api/invites/${i.id}/attempts`);
    sheet(`היסטוריית אימות · ${i.email || i.phone}`, h`
      <h3>ניסיונות</h3>${d.attempts.length ? h`<ul class="list">${d.attempts.map(a => h`<li><div class="main"><b>${a.ok ? '✅' : '❌'} ${a.kindLabel}</b><span class="tiny muted">${dt(a.at)}${a.device ? ' · ' + a.device : ''}${a.ip ? ' · ' + a.ip : ''}${a.reason ? h` · <span class="${OKR.has(a.reason) ? '' : 'bad'}">${FAIL[a.reason] || a.reason}</span>` : ''}</span></div></li>`)}</ul>` : h`<p class="muted small">המוזמן עדיין לא פתח את הקישור ולא ניסה לאמת קוד.</p>`}
      <h3>קודים שנשלחו</h3>${d.codes.length ? h`<ul class="list">${d.codes.map(c => h`<li><div class="main"><b>${c.statusLabel} · ${c.channel === 'whatsapp' ? '🟢 וואטסאפ' : '📧 דוא״ל'}</b><span class="tiny muted">נשלח ${dt(c.created_at)} ${c.by_whom === 'invitee' ? '(לבקשת המוזמן)' : c.by_whom === 'owner' ? '(על ידך)' : ''} · בתוקף עד ${dt(c.expires_at)}${c.tries ? ' · ניסיונות שגויים: ' + c.tries : ''}</span></div></li>`)}</ul>` : ''}
      <p class="tiny muted">הקודים עצמם לא נשמרים ולא מוצגים — רק מתי נשלחו ומה מצבם.</p>`);
  }
  async function revokeInv(i) {
    const ok = await confirmAction({ title: 'ביטול הזמנה', what: 'הזמנה', name: i.email || i.phone, needReason: false, okLabel: 'ביטול ההזמנה', effects: ['הקישור והקוד יפסיקו לעבוד מיד'] });
    if (ok !== null) await doit(`/api/invites/${i.id}/revoke`, {}, 'ההזמנה בוטלה');
  }
  async function deleteInv(i) {
    const ok = await confirmAction({ what: 'הזמנה', name: i.email || i.phone, needReason: false, restorable: true, effects: ['ההזמנה תוסר מהרשימה ותעבור לסל המחזור'] });
    if (ok !== null) await doit(`/api/invites/${i.id}/delete`, {}, 'ההזמנה נמחקה');
  }
  async function resetLink(id) {
    const o = await api('POST', `/api/users/${id}/reset-link`, {}); const link = o.link.startsWith('http') ? o.link : location.origin + '/' + o.link.replace(/^\//, '');
    sheet('קישור לאיפוס סיסמה', h`<p>התפקיד וההרשאות נשמרים. כל החיבורים של המשתמש ינותקו אחרי האיפוס.</p><p class="code">${link}</p><p class="tiny muted">הקישור אישי וחד-פעמי, בתוקף עד ${dt(o.expiresAt)}. מסור אותו בערוץ פרטי בלבד.</p>`);
  }
  async function logoutAll(u) {
    const ok = await confirmAction({ title: 'ניתוק מכל המכשירים', what: 'משתמש', name: u.name, needReason: false, danger: false, okLabel: 'ניתוק', effects: [`${u.sessions.length} חיבורים פעילים ינותקו מיד`, 'המשתמש יוכל להתחבר שוב עם קוד מהדוא״ל'] });
    if (ok !== null) await doit(`/api/users/${u.id}/logout-all`, {}, 'המשתמש נותק מכל המכשירים');
  }
  async function setStatus(u, st) {
    const T = { suspended: ['השעיה זמנית', 'השעיה', ['כל המכשירים ינותקו מיד', 'ההרשאות והשיוך נשמרים — אפשר להחזיר לפעילות בכל רגע']], blocked: ['חסימת משתמש', 'חסימה', ['כל המכשירים ינותקו מיד', 'הזמנות ממתינות לכתובת שלו יבוטלו', 'ההיסטוריה נשמרת']], active: ['החזרה לפעילות', 'החזרה לפעילות', ['המשתמש יוכל להתחבר שוב (נדרש אימות בקוד מהדוא״ל שלך)']] }[st];
    const r = await confirmAction({ title: T[0], what: 'משתמש', name: u.name, needReason: st !== 'active', danger: st !== 'active', okLabel: T[1], effects: T[2] });
    if (r !== null) await doit(`/api/users/${u.id}/status`, { status: st, reason: r }, st === 'active' ? 'המשתמש הוחזר לפעילות' : `${T[1]} בוצעה — המשתמש נותק מכל המכשירים`);
  }
  async function deleteUser(u) {
    const r = await confirmAction({ title: 'מחיקת משתמש', what: 'משתמש', name: `${u.name} (${u.email || u.login})`, restorable: true,
      effects: ['הגישה נחסמת וכל המכשירים מתנתקים מיד', 'הפעולות שעשה, הבקשות, הקבלות ויומן הפעילות נשמרים ולא נמחקים', ...(u.partnerName ? [`השותף ${u.partnerName} מתפנה לשיוך חדש`] : []), 'שחזור מסל המחזור מחזיר את המשתמש במצב מושעה'] });
    if (r !== null) await doit(`/api/users/${u.id}/delete`, { reason: r }, 'המשתמש נמחק ועבר לסל המחזור');
  }
}


// עריכת משתמש: שם, שם משתמש, דוא״ל (שינוי מחייב אימות מחדש), שותף משויך והרשאה
async function editUser(u, done) {
  const meta = await get('/api/invites/meta');
  const s = sheet(`עריכת משתמש · ${u.name}`, h`
    ${field('שם', raw(`<input id="eu-n" value="${esc(u.name)}" maxlength="60">`))}
    ${field('שם משתמש', raw(`<input id="eu-u" class="ltr" value="${esc(u.username || '')}" autocapitalize="off">`))}
    ${field('דוא״ל לקודי אימות', raw(`<input id="eu-e" class="ltr" type="email" value="${esc(u.email || '')}">`), 'שינוי הכתובת מנתק את המשתמש, והכתובת החדשה תאומת בקוד בכניסה הבאה')}
    ${field('שותף משויך', raw(`<select id="eu-p">${meta.partners.map(p => `<option value="${p.id}" ${p.id === u.partner_id ? 'selected' : ''} ${!p.free && p.id !== u.partner_id ? 'disabled' : ''}>${esc(p.name)}${!p.free && p.id !== u.partner_id ? ' (משויך)' : ''}</option>`).join('')}${u.role === 'owner' ? '' : `<option value="none" ${u.partner_id ? '' : 'selected'}>ללא שיוך — לא שותף</option>`}</select>`))}
    ${field('הרשאה', raw(`<select id="eu-r"><option value="viewer" ${!u.secondary_admin ? 'selected' : ''}>צפייה בלבד</option><option value="secondary" ${u.secondary_admin ? 'selected' : ''}>אדמין משני בפיקוח</option></select>`))}
    <p class="tiny muted">שמירה דורשת אימות בקוד מהדוא״ל שלך.</p>
    <button class="btn block good" id="eu-ok">שמירה</button>`);
  bindSubmit(s.el, '#eu-ok', async () => {
    await api('POST', `/api/users/${u.id}/edit`, { name: $('#eu-n', s.el).value, username: $('#eu-u', s.el).value, email: $('#eu-e', s.el).value, partnerId: $('#eu-p', s.el).value === 'none' ? 'none' : Number($('#eu-p', s.el).value), role: $('#eu-r', s.el).value });
    s.close(true); toast('פרטי המשתמש עודכנו'); done();
  });
}
// תיקון הזמנה שטרם נוצלה: הקישור והקוד הקודמים מבוטלים ונשלחים חדשים
async function editInvite(i, done) {
  const meta = await get('/api/invites/meta');
  const s = sheet('תיקון פרטי הזמנה', h`
    <div class="note-box small">${i.channel === 'whatsapp' ? 'שינוי הטלפון או הכתובת מבטל את הקישורים והקוד שנשלחו. בסיום תוכן הודעת וואטסאפ חדשה לשליחה.' : 'שמירה מבטלת מיד את הקישור והקוד שנשלחו, ושולחת הזמנה חדשה לכתובת המעודכנת.'}</div>
    ${i.channel === 'whatsapp' ? field('טלפון המוזמן (וואטסאפ)', raw(`<input id="ei-ph" class="ltr" type="tel" value="${esc(i.phone || '')}">`)) : ''}
    ${field(i.channel === 'whatsapp' ? 'דוא״ל המוזמן (מומלץ)' : 'דוא״ל המוזמן', raw(`<input id="ei-e" class="ltr" type="email" value="${esc(i.email)}">`))}
    ${field('שם (לא חובה)', raw(`<input id="ei-n" value="${esc(i.name || '')}">`))}
    ${field('שותף משויך', raw(`<select id="ei-p">${meta.partners.map(p => `<option value="${p.id}" ${p.id === i.partnerId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="none" ${i.partnerId ? '' : 'selected'}>ללא שיוך — לא שותף</option></select>`))}
    ${field('הרשאה', raw(`<select id="ei-r">${meta.roles.map(r => `<option value="${r.v}" ${r.v === i.role ? 'selected' : ''}>${r.label}</option>`).join('')}</select>`))}
    <button class="btn block good" id="ei-ok">שמירה ושליחה מחדש</button>`);
  bindSubmit(s.el, '#ei-ok', async () => {
    const o = await api('POST', `/api/invites/${i.id}/edit`, { ...($('#ei-ph', s.el) ? { phone: $('#ei-ph', s.el).value } : {}), email: $('#ei-e', s.el).value, name: $('#ei-n', s.el).value, partnerId: $('#ei-p', s.el).value === 'none' ? 'none' : Number($('#ei-p', s.el).value), role: $('#ei-r', s.el).value });
    s.close(true); if (o.share) waShareSheet(o); else toast(o.mail === 'sent' || o.view?.mail === 'sent' ? 'ההזמנה עודכנה ונשלחה מחדש' : 'ההזמנה עודכנה'); done();
  });
}

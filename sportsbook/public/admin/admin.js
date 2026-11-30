// אורבט — פאנל ניהול (דומיין נפרד)
import { esc, money, moneyText, fmtOdds, fmtTime, fmtTimeS, fmtDate, fmtDateTime, isoDay, flag, api, toast, LOGO, LiveSocket } from './lib.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const S = { me: null, sock: null, live: new Map(), feeds: {} };
const STATE_HE = { up: 'תקין', delayed: 'מתעכב', down: 'מנותק', recovering: 'משלים נתונים' };
const STATE_CLS = { up: 'ok', delayed: 'warn', down: 'bad', recovering: 'warn' };
const FEED_HE = { live_data: 'נתוני משחק — Live Data', odds: 'יחסים — Unified Odds Feed' };
const HOLD_HE = { bet_stop: 'עצירת ספק', score: 'ממתין ליחסים אחרי שינוי תוצאה', feed: 'עיכוב חיבור', provider: 'ספק השהה', manual: 'סגור', mapping: 'ממתין להתאמה' };
const signCls = (v) => (Number(v) < 0 ? 'neg' : Number(v) > 0 ? 'pos' : '');

// ---------- כניסה + אימות דו־שלבי ----------
async function boot() {
  let me;
  try { me = await api('/admin-api/me'); } catch { return renderLogin(); }
  if (me.step === 'totp') return renderTotp(me.totp);
  S.me = me; start();
}

function loginShell(inner) {
  app.innerHTML = `<div style="min-height:100vh;display:grid;place-items:center;padding:20px">
    <div class="card stack" style="max-width:420px;width:100%;padding:24px">
      <div class="logo" style="justify-content:center;width:100%">${LOGO}</div>
      <div style="text-align:center" class="muted">פאנל ניהול · גישה למורשים בלבד</div>${inner}</div></div>`;
}
function renderLogin(err = '') {
  loginShell(`<form id="lf" class="stack"><div><label>שם משתמש</label><input id="u" autocomplete="username" required></div>
    <div><label>סיסמה</label><input id="p" type="password" autocomplete="current-password" required></div>
    ${err ? `<div class="notice bad" style="border-radius:10px;padding:8px;background:rgba(255,77,94,.12)">${esc(err)}</div>` : ''}
    <button class="btn primary block">המשך</button></form>`);
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { const r = await api('/admin-api/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } }); renderTotp(r.totp); }
    catch (er) { renderLogin(er.message); }
  };
}
function renderTotp(t, err = '') {
  loginShell(`<form id="tf" class="stack">
    ${t.need === 'setup' ? `<h3>הפעלת אימות דו־שלבי (חובה למנהלים)</h3><p class="small muted">סרוק באפליקציית אימות (Google Authenticator, Microsoft Authenticator, 1Password) או הזן את המפתח ידנית:</p>
      <div style="display:grid;place-items:center"><img class="qr" src="${t.qr}" alt="קוד QR להגדרת אימות"></div><div class="mono small" id="secret">${esc(t.secret)}</div>` : '<h3>אימות דו־שלבי</h3><p class="small muted">הזן את הקוד בן 6 הספרות מאפליקציית האימות</p>'}
    <div><label>קוד אימות</label><input id="c" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required style="font-size:22px;letter-spacing:6px;text-align:center"></div>
    ${err ? `<div class="chip bad">${esc(err)}</div>` : ''}
    <button class="btn primary block">כניסה</button></form>`);
  $('#c').focus();
  $('#tf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/admin-api/totp', { method: 'POST', body: { code: $('#c').value } }); S.me = await api('/admin-api/me'); start(); }
    catch (er) { renderTotp(t, er.message); }
  };
}

// ---------- מעטפת ----------
function nav() {
  const o = S.me.user.role === 'owner';
  const items = [['#/', 'לוח בקרה'], ['#/tree', 'משתמשים והיררכיה'], ['#/reports', 'דוחות'], ['#/live', 'לייב וחיבורים'],
    ...(o ? [['#/mapping', 'התאמת משחקים'], ['#/sports', 'ענפים, ליגות וכיסוי'], ['#/compliance', 'רישוי וציות'], ['#/settings', 'הגדרות']] : []),
    ['#/audit', 'יומן ביקורת']];
  return items.map(([h, t]) => `<a href="${h}" data-nav="${h}">${t}</a>`).join('') + (o && S.me.mode === 'demo' ? `<div class="sep"></div><a href="#/demo" data-nav="#/demo">ספק הדגמה ⚡</a>` : '');
}
function start() {
  const u = S.me.user;
  app.innerHTML = `${S.me.mode === 'demo' ? '<div class="demo-ribbon">סביבת הדגמה · יתרות בדיקה · אין כסף אמיתי</div>' : ''}
    <header class="a-top"><div class="a-top-in"><button class="btn sm menu-btn" id="mb" aria-label="תפריט">☰</button><a href="#/" class="logo">${LOGO}</a><span class="chip info">ניהול</span>
      <div class="who"><b>${esc(u.display_name || u.username)}</b><br><span class="muted">${esc(u.role_he)}</span></div><button class="btn sm ghost" id="lo">יציאה</button></div></header>
    <div class="a-layout"><nav class="a-nav card" id="nav">${nav()}</nav><main id="main"></main></div><div id="drawer"></div>`;
  $('#lo').onclick = async () => { await api('/admin-api/logout', { method: 'POST' }).catch(() => {}); location.hash = ''; location.reload(); };
  $('#mb').onclick = () => $('#nav').classList.toggle('open');
  S.sock = new LiveSocket({ device: 'admin', onMessage: onLive, onState: (s) => { if (s === 'unauthorized') location.reload(); } });
  S.sock.setTopics(['live']);
  window.addEventListener('hashchange', route);
  route();
}

function onLive(m) {
  const main = $('#main');
  if (m.t === 'feed') { S.feeds[m.feed] = m; if (['dash', 'live', 'demo'].includes(main.dataset.view)) main._refresh?.(); }
  if ((m.t === 'match' || m.t === 'markets') && ['live', 'demo', 'dash'].includes(main.dataset.view)) main._live?.(m);
  if ((m.t === 'balance' || m.t === 'ticket') && ['tree', 'user'].includes(main.dataset.view)) main._live?.(m);
  if (m.t === 'mapping_review') toast('משחק חדש ממתין לבדיקת התאמה', 'warn');
}

function route() {
  $('#nav')?.classList.remove('open');
  $('#drawer').innerHTML = '';
  const [path, qs] = (location.hash || '#/').slice(1).split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const p = path.split('/').filter(Boolean);
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === '#/' + (p[0] || '') || (p[0] === 'user' && a.dataset.nav === '#/tree')));
  const main = $('#main'); main._live = null; main._refresh = null; main.dataset.view = '';
  main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
  const v = { '': viewDash, tree: viewTree, user: viewUser, reports: viewReports, live: viewLive, mapping: viewMapping, sports: viewSports, compliance: viewCompliance, audit: viewAudit, settings: viewSettings, demo: viewDemo, ticket: viewTicket }[p[0] || ''] || viewDash;
  Promise.resolve(v(q, p[1])).catch((e) => { main.innerHTML = `<div class="card"><b class="bad">${esc(e.message)}</b></div>`; });
}

// ---------- תקופות ----------
function periods() {
  const now = new Date(); const d = (x) => isoDay(x);
  const sun = new Date(now); sun.setDate(now.getDate() - now.getDay());
  const prevSun = new Date(sun); prevSun.setDate(sun.getDate() - 7); const prevSat = new Date(sun); prevSat.setDate(sun.getDate() - 1);
  const m1 = new Date(now.getFullYear(), now.getMonth(), 1);
  return { today: ['היום', d(now), d(now)], week: ['שבוע נוכחי', d(sun), d(now)], prev: ['שבוע קודם', d(prevSun), d(prevSat)], month: ['החודש', d(m1), d(now)] };
}
function periodPicker(q) {
  const P = periods(); const cur = q.from ? null : 'week';
  return `<div class="row wrap"><select id="per" style="width:auto">${Object.entries(P).map(([k, [n]]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${n}</option>`).join('')}<option value="custom" ${q.from ? 'selected' : ''}>טווח מותאם</option></select>
    <input type="date" id="pf" value="${q.from || P.week[1]}" style="width:auto"><input type="date" id="pt" value="${q.to || P.week[2]}" style="width:auto"><button class="btn sm" id="pgo">הצג</button></div>`;
}
function bindPeriod(go) {
  $('#per').onchange = () => { const v = $('#per').value; if (v !== 'custom') { const [, f, t] = periods()[v]; $('#pf').value = f; $('#pt').value = t; go($('#pf').value, $('#pt').value); } };
  $('#pgo').onclick = () => go($('#pf').value, $('#pt').value);
}
const setQ = (base, obj) => { const sp = new URLSearchParams(); for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') sp.set(k, v); location.hash = `${base}?${sp}`; };

// ---------- לוח בקרה ----------
async function viewDash() {
  const main = $('#main'); main.dataset.view = 'dash';
  const draw = async () => {
    const [f, rep] = await Promise.all([api('/admin-api/feeds'), api('/admin-api/reports?group=day')]);
    main.innerHTML = `<div class="page-h"><h1>לוח בקרה</h1><span class="grow"></span><span class="chip ${S.me.mode === 'demo' ? 'warn' : 'ok'}">${S.me.mode === 'demo' ? 'סביבת הדגמה' : 'כסף אמיתי'}</span></div>
      ${feedCards(f)}
      <div class="grid3" style="margin-top:12px">
        <div class="card"><div class="muted small">סכומי הימור (7 ימים)</div><div class="state">${money(rep.total.stakes)}</div><div class="small muted">${rep.total.tickets || 0} טפסים</div></div>
        <div class="card"><div class="muted small">החזרים ששולמו</div><div class="state">${money((rep.total.payouts || 0) + (rep.total.refunds || 0))}</div><div class="small muted">תיקונים: ${money(rep.total.corrections)}</div></div>
        <div class="card"><div class="muted small">טפסים פתוחים</div><div class="state">${rep.total.open_count || 0}</div><div class="small muted">סכום פתוח ${money(rep.total.open_stake)}</div></div>
      </div>
      ${latencyTable(f.latency)}`;
  };
  main._refresh = draw;
  await draw();
}

function feedCards(f) {
  return `<div class="grid2">${f.feeds.map((x) => `<section class="card feed-card ${x.state}">
      <div class="row"><h3 class="grow" style="margin:0">${FEED_HE[x.feed]}</h3><span class="chip">${esc(x.provider === 'demo' ? 'ספק הדגמה' : 'Sportradar')}</span></div>
      <div class="state ${STATE_CLS[x.state]}">${STATE_HE[x.state]}</div>
      <div class="small muted">הודעה אחרונה: ${x.last_msg_at ? fmtTimeS(x.last_msg_at) : '—'} · דופק: ${x.last_alive_at ? fmtTimeS(x.last_alive_at) : '—'} · מאז ${fmtTimeS(x.since)}</div>
      ${x.note ? `<div class="small">${esc(x.note)}</div>` : ''}
      ${x.state !== 'up' && x.affected?.length ? `<div class="small warn" style="margin-top:6px">משחקים מושפעים (${x.affected.length}): ${x.affected.slice(0, 12).map((id) => esc(f.match_names[id] || '#' + id)).join(' · ')}</div>` : ''}
    </section>`).join('')}
    <section class="card"><div class="row"><h3 class="grow" style="margin:0">שירות הקליטה</h3><span class="chip ${f.ingest?.alive ? 'ok' : 'bad'}">${f.ingest?.alive ? 'פעיל' : 'לא מגיב'}</span></div>
      <div class="small muted">דופק אחרון: ${f.ingest ? fmtTimeS(f.ingest.updated_at) : '—'} · הודעות: ${f.ingest?.stats?.messages ?? 0} · כפילויות שסוננו: ${f.ingest?.stats?.duplicates ?? 0} · פערי רצף: ${f.ingest?.stats?.gaps ?? 0}</div></section>
    <section class="card"><h3 style="margin:0 0 6px">אירועי ניתוק אחרונים</h3>${f.incidents.slice(0, 5).map((i) => `<div class="small">${FEED_HE[i.feed]} · ${STATE_HE[i.kind] || i.kind} · ${fmtDateTime(i.started_at)}${i.ended_at ? ` — ${fmtTimeS(i.ended_at)}` : ' — <b class="warn">פעיל</b>'} · ${i.affected.length} משחקים · השלמה ${i.recovered_msgs} / כפילויות ${i.duplicates}</div>`).join('') || '<div class="small muted">אין</div>'}</section></div>`;
}

function latencyTable(lat) {
  const KIND = { server_to_screen: 'מהשרת עד המסך', provider_to_server: 'מהספק עד השרת' };
  return `<section class="card" style="margin-top:12px"><h3>מהירות הפצה (שעה אחרונה)</h3><div class="tbl-wrap"><table><thead><tr><th>מדידה</th><th>מכשיר</th><th class="n">דגימות</th><th class="n">חציון (ms)</th><th class="n">95% (ms)</th><th class="n">מקסימום</th></tr></thead><tbody>
    ${lat.map((l) => `<tr><td>${KIND[l.kind] || l.kind}</td><td>${esc(l.device || '—')}</td><td class="n">${l.n}</td><td class="n">${Math.round(l.p50)}</td><td class="n ${l.kind === 'server_to_screen' && l.p95 > 1000 ? 'neg' : ''}">${Math.round(l.p95)}</td><td class="n">${Math.round(l.max)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">אין עדיין דגימות</td></tr>'}</tbody></table></div>
    <div class="small muted" style="margin-top:6px">יעד: עד 1,000ms ב־95% מהעדכונים, מרגע קבלת ההודעה בשרת ועד ההצגה במכשיר.</div></section>`;
}

// ---------- היררכיה (כמו טבלת ״חשבון שלי״ בדוגמה) ----------
async function viewTree(q) {
  const main = $('#main'); main.dataset.view = 'tree';
  const parent = q.parent_id || S.me.user.id;
  const d = await api(`/admin-api/tree?parent_id=${parent}${q.from ? `&from=${q.from}&to=${q.to}` : ''}`);
  const canCreate = d.child_role && (S.me.user.role === 'owner' || (d.child_role === 'agent' && S.me.user.perms.create_agents) || (d.child_role === 'player' && S.me.user.perms.create_players));
  const isPlayers = d.child_role === 'player';
  const draw = () => {
    main.innerHTML = `<div class="crumbs">${d.breadcrumbs.map((b, i) => `${i ? '<span class="sep">‹</span>' : ''}<a href="#/tree?parent_id=${b.id}">${esc(b.display_name || b.username)} <span class="tiny dim">(${esc(b.role_he)})</span></a>`).join('')}</div>
      <div class="page-h"><h1>${esc(d.child_role_he || '')} תחת ${esc(d.parent.display_name || d.parent.username)}</h1><span class="grow"></span>
        ${canCreate ? `<button class="btn primary" id="newU">＋ פתיחת ${esc(d.child_role_he)}</button>` : ''}${d.parent.id !== S.me.user.id ? `<a class="btn" href="#/user/${d.parent.id}">פרטי ${esc(d.parent.role_he)}</a>` : ''}</div>
      <div class="card" style="margin-bottom:12px">${periodPicker(q)}</div>
      <div class="tbl-wrap"><table><thead><tr><th>שם משתמש</th><th>סטטוס</th>${isPlayers ? '<th class="n">יתרה</th>' : '<th class="n">שחקנים</th><th class="n">יתרות שחקנים</th>'}<th class="n">טפסים פתוחים</th><th class="n">טפסים בתקופה</th><th class="n">מחזור</th><th class="n">החזרים</th><th class="n">ביטולים</th><th class="n">תיקונים</th><th class="n">רווח גולמי</th><th></th></tr></thead><tbody>
        ${d.rows.map((r) => `<tr data-uid="${r.id}">
          <td><a href="${isPlayers ? `#/user/${r.id}` : `#/tree?parent_id=${r.id}`}"><b>${esc(r.username)}</b></a><br><span class="tiny muted">${esc(r.display_name)}</span></td>
          <td><button class="toggle ${r.status === 'active' ? 'on' : 'off'}" data-st="${r.id}" data-cur="${r.status}" aria-label="סטטוס">${r.status === 'active' ? 'ON' : 'OFF'}</button></td>
          ${isPlayers ? `<td class="n" data-bal="${r.id}">${money(r.balance)}</td>` : `<td class="n">${r.players ?? 0}</td><td class="n">${money(r.balance_total)}</td>`}
          <td class="n">${r.open_now} · ${money(r.open_now_stake)}</td>
          <td class="n">${r.tickets}</td>
          <td class="n"><a class="drill" href="#/reports?metric=stakes&under=${r.id}&from=${d.from}&to=${d.to}">${money(r.stakes)}</a></td>
          <td class="n"><a class="drill" href="#/reports?metric=payouts&under=${r.id}&from=${d.from}&to=${d.to}">${money(r.payouts)}</a></td>
          <td class="n"><a class="drill" href="#/reports?metric=refunds&under=${r.id}&from=${d.from}&to=${d.to}">${money(r.refunds)}</a></td>
          <td class="n"><a class="drill" href="#/reports?metric=corrections&under=${r.id}&from=${d.from}&to=${d.to}">${money(r.corrections)}</a></td>
          <td class="n ${signCls(r.gross)}">${money(r.gross)}</td>
          <td><a class="btn sm" href="#/user/${r.id}">פרטים</a></td></tr>`).join('') || `<tr><td colspan="12" class="empty">אין עדיין ${esc(d.child_role_he || 'משתמשים')}</td></tr>`}
        ${d.rows.length ? `<tr class="total"><td>סיכום כללי</td><td></td>${isPlayers ? `<td class="n">${money(d.rows.reduce((a, r) => a + r.balance, 0))}</td>` : `<td class="n">${d.rows.reduce((a, r) => a + (r.players || 0), 0)}</td><td class="n">${money(d.rows.reduce((a, r) => a + r.balance_total, 0))}</td>`}
          <td class="n">${d.rows.reduce((a, r) => a + r.open_now, 0)}</td><td class="n">${d.total.tickets || 0}</td><td class="n">${money(d.total.stakes)}</td><td class="n">${money(d.total.payouts)}</td><td class="n">${money(d.total.refunds)}</td><td class="n">${money(d.total.corrections)}</td><td class="n ${signCls(d.total.gross)}">${money(d.total.gross)}</td><td></td></tr>` : ''}
      </tbody></table></div>
      <p class="small muted">לחיצה על שם ${isPlayers ? 'שחקן פותחת את החשבון שלו' : 'פותחת את המשתמשים שתחתיו'}. לחיצה על סכום פותחת את הטפסים והתנועות שמהם חושב.</p>`;
    bindPeriod((f, t) => setQ('#/tree', { parent_id: q.parent_id, from: f, to: t }));
    $$('[data-st]').forEach((b) => b.onclick = async () => {
      const next = b.dataset.cur === 'active' ? 'suspended' : 'active';
      if (!confirm(next === 'suspended' ? 'להשעות את המשתמש? הגישה תיחסם מיד בכל המכשירים.' : 'להפעיל מחדש את המשתמש?')) return;
      try { await api(`/admin-api/users/${b.dataset.st}`, { method: 'PATCH', body: { status: next } }); toast('עודכן', 'ok'); viewTree(q); } catch (e) { toast(esc(e.message), 'bad'); }
    });
    $('#newU')?.addEventListener('click', () => createUserForm(d));
  };
  draw();
  main._live = (m) => { if (m.t === 'balance') { const c = $(`[data-bal="${m.user_id}"]`); if (c) c.innerHTML = money(m.balance); } };
}

function permInputs(role, perms = {}, granter = S.me.user) {
  const defs = S.me.perm_defs[role] || {};
  return `<div class="perm-grid">${Object.entries(defs).map(([k, d]) => {
    const limited = granter.role !== 'owner' && (d.type === 'bool' ? !granter.perms?.[k] : false);
    const v = perms[k] ?? (d.type === 'money' ? d.def * 100 : d.def);
    return d.type === 'bool' ? `<label><input type="checkbox" data-perm="${k}" ${v ? 'checked' : ''} ${limited ? 'disabled' : ''}> ${esc(d.he)}${limited ? ' <span class="tiny dim">(לא בהרשאות שלך)</span>' : ''}</label>`
      : `<label>${esc(d.he)} <input type="number" min="0" data-perm="${k}" data-type="${d.type}" value="${d.type === 'money' ? v / 100 : v}"></label>`;
  }).join('')}</div>`;
}
function readPerms(root) {
  const out = {};
  root.querySelectorAll('[data-perm]').forEach((i) => { out[i.dataset.perm] = i.type === 'checkbox' ? i.checked : i.dataset.type === 'money' ? Math.round(Number(i.value) * 100) : Number(i.value); });
  return out;
}

function createUserForm(d) {
  const role = d.child_role;
  $('#drawer').innerHTML = `<div class="sheet-backdrop" id="bd"></div><div class="drawer stack"><div class="row"><h2 class="grow">פתיחת ${esc(d.child_role_he)} תחת ${esc(d.parent.username)}</h2><button class="btn sm" id="x">סגירה</button></div>
    <form id="cf" class="stack">
      <div class="grid2"><div><label>שם משתמש</label><input name="username" required minlength="3" maxlength="32"></div><div><label>שם לתצוגה</label><input name="display_name"></div></div>
      <div><label>סיסמה ראשונית (לפחות 8 תווים)</label><input name="password" type="text" required minlength="8" autocomplete="new-password"></div>
      ${role === 'player' ? `<h3>פרטי זיהוי (נשמרים בנפרד, גישה לפי הרשאה)</h3><div class="grid2"><div><label>שם מלא</label><input name="full_name"></div><div><label>מספר זהות</label><input name="id_number"></div><div><label>תאריך לידה</label><input name="birth_date" type="date"></div><div><label>טלפון</label><input name="phone" inputmode="tel"></div></div>
        <div class="small muted">${S.me.mode === 'demo' ? 'בסביבת הדגמה החשבון מסומן כ״הדגמה״.' : 'השחקן לא יוכל להמר עד שיושלם אימות זהות, גיל ומיקום אצל ספק האימות — גם כשהחשבון נפתח על ידי סוכן.'}</div>`
      : `<h3>הרשאות ומגבלות</h3>${permInputs(role, {}, role === 'agent' && S.me.user.role === 'owner' ? S.me.user : S.me.user)}`}
      <button class="btn primary">פתיחה</button></form></div>`;
  const close = () => { $('#drawer').innerHTML = ''; };
  $('#x').onclick = close; $('#bd').onclick = close;
  $('#cf').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target).entries());
    const body = { role, parent_id: d.parent.id, username: f.username, password: f.password, display_name: f.display_name };
    if (role === 'player') body.profile = { full_name: f.full_name, id_number: f.id_number, birth_date: f.birth_date || null, phone: f.phone };
    else body.perms = readPerms(e.target);
    try { await api('/admin-api/users', { method: 'POST', body }); toast('נפתח בהצלחה', 'ok'); close(); route(); } catch (er) { toast(esc(er.message), 'bad'); }
  };
}

// ---------- משתמש ----------
async function viewUser(q, id) {
  const main = $('#main'); main.dataset.view = 'user';
  const d = await api(`/admin-api/users/${id}`);
  const u = d.user;
  const [tickets, txs, audit] = await Promise.all([api(`/admin-api/users/${id}/tickets`), u.role === 'player' ? api(`/admin-api/users/${id}/transactions`) : [], api(`/admin-api/audit?user_id=${id}&limit=50`)]);
  const me = S.me.user;
  const can = (p) => me.role === 'owner' || me.perms?.[p];
  main.innerHTML = `<div class="page-h"><h1>${esc(u.display_name || u.username)}</h1><span class="chip">${esc(u.role_he)}</span><span class="chip ${u.status === 'active' ? 'ok' : 'bad'}">${u.status === 'active' ? 'פעיל' : 'מושעה'}</span><span class="grow"></span>
      ${d.parent ? `<a class="btn sm" href="#/tree?parent_id=${d.parent.id}">‹ אל ${esc(d.parent.username)}</a>` : ''}${u.role !== 'player' ? `<a class="btn sm" href="#/tree?parent_id=${u.id}">המשתמשים שתחתיו</a>` : ''}</div>
    <div class="grid2">
      <section class="card stack"><h3>חשבון</h3><div class="kv"><span>שם משתמש</span><span>${esc(u.username)}</span><span>נפתח</span><span>${fmtDateTime(u.created_at)}</span>${u.role === 'player' ? `<span>יתרה</span><b data-bal="${u.id}">${money(u.balance)}</b>` : `<span>אימות דו־שלבי</span><span>${u.totp_enabled ? 'פעיל' : 'טרם הוגדר'}</span>`}</div>
        ${u.role === 'player' && can('adjust_balance') && S.me.mode === 'demo' ? `<form id="bf" class="row wrap"><input name="amount" inputmode="decimal" placeholder="סכום ₪ (שלילי = משיכה)" style="flex:1;min-width:150px"><input name="note" placeholder="הערה" style="flex:1;min-width:120px"><button class="btn sm primary">טעינת יתרת בדיקה</button></form>` : ''}
        <form id="pwf" class="row wrap"><input name="password" placeholder="סיסמה חדשה" minlength="8" style="flex:1;min-width:150px"><button class="btn sm">איפוס סיסמה</button></form></section>
      ${u.role === 'player' ? `<section class="card stack"><h3>פרטי זיהוי ${d.profile?.pii_masked ? '<span class="chip">מוסתר לפי הרשאה</span>' : ''}</h3>
        <div class="kv"><span>שם מלא</span><span>${esc(d.profile?.full_name || '—')}</span><span>תעודת זהות</span><span>${esc(d.profile?.id_number || '—')}</span><span>טלפון</span><span>${esc(d.profile?.phone || '—')}</span>
        <span>אימות זהות</span><span>${esc({ demo: 'הדגמה', verified: 'מאומת', pending: 'ממתין', rejected: 'נדחה' }[d.profile?.kyc_status] || '—')}</span><span>אימות גיל</span><span>${d.profile?.age_verified ? 'כן' : 'לא'}</span></div></section>`
      : `<section class="card stack"><h3>הרשאות ומגבלות</h3><form id="permf">${permInputs(u.role, u.perms, me.role === 'owner' ? me : me)}<button class="btn sm primary" style="margin-top:8px">שמירת הרשאות</button></form></section>`}
    </div>
    ${u.role === 'player' ? `<section class="card stack" style="margin-top:12px"><h3>הגבלות ומשחק אחראי</h3>
      ${(d.restrictions || []).map((r) => { const active = !r.lifted_at && (!r.ends_at || new Date(r.ends_at) > new Date()); return `<div class="row wrap" style="border-bottom:1px solid var(--line);padding:6px 0"><span class="chip ${active ? 'bad' : ''}">${esc({ timeout: 'הפסקה זמנית', self_exclusion: 'הרחקה עצמית', operator_block: 'חסימת מפעיל' }[r.kind])}</span><span class="grow">${esc(r.reason_he)} · ${fmtDateTime(r.starts_at)} — ${r.ends_at ? fmtDateTime(r.ends_at) : 'ללא סיום'}${r.lifted_at ? ` · הוסר ${fmtDateTime(r.lifted_at)}` : ''}<br><span class="tiny dim">נוצר על ידי ${esc(r.created_by_name || '')}</span></span>
        ${active ? (r.kind === 'operator_block' ? `<button class="btn sm" data-lift="${r.id}">הסרת חסימה</button>` : '<span class="small warn">לא ניתן להסרה לפני תום התקופה</span>') : ''}</div>`; }).join('') || '<div class="small muted">אין הגבלות</div>'}
      <div class="small muted">מגבלות שהשחקן הגדיר: ${(d.limits || []).filter((l) => l.amount != null).map((l) => `${{ deposit: 'הפקדה', loss: 'הפסד', time: 'זמן' }[l.kind]} ${{ day: 'יומית', week: 'שבועית', month: 'חודשית' }[l.period]}: ${l.kind === 'time' ? l.amount + ' דק׳' : moneyText(l.amount)}`).join(' · ') || 'אין'}</div>
      ${can('suspend_users') ? `<form id="blk" class="row wrap"><input name="reason_he" placeholder="סיבת החסימה (תוצג לשחקן)" style="flex:2;min-width:180px"><input name="days" type="number" min="0" placeholder="ימים (ריק=ללא)" style="flex:1;min-width:110px"><button class="btn sm danger">חסימת שחקן</button></form>` : ''}</section>` : ''}
    <section class="card" style="margin-top:12px"><h3>טפסים ${u.role !== 'player' ? '(כל השחקנים שתחתיו)' : ''}</h3><div class="tbl-wrap"><table><thead><tr><th>אסמכתה</th><th>שעה</th>${u.role !== 'player' ? '<th>שחקן</th>' : ''}<th>בחירות</th><th class="n">יחס</th><th class="n">סכום</th><th class="n">החזר</th><th>סטטוס</th></tr></thead><tbody>
      ${tickets.map((t) => `<tr><td><a href="#/ticket/${t.id}" class="num">${esc(t.ref)}</a></td><td>${fmtDateTime(t.created_at)}</td>${u.role !== 'player' ? `<td>${esc(t.username)}</td>` : ''}<td class="small">${t.selections.map((s) => `${esc(s.match)} · ${esc(s.outcome)} @${fmtOdds(s.odds)}`).join('<br>')}</td><td class="n">${Number(t.total_odds).toFixed(2)}</td><td class="n">${money(t.stake)}</td><td class="n">${money(t.status === 'open' ? t.potential_return : t.payout)}</td><td>${esc(t.status_he)}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">אין טפסים</td></tr>'}</tbody></table></div></section>
    ${u.role === 'player' ? `<section class="card" style="margin-top:12px"><h3>תנועות</h3><div class="tbl-wrap"><table><thead><tr><th>שעה</th><th>סוג</th><th>טופס</th><th class="n">סכום</th><th class="n">יתרה אחרי</th><th>מבצע / הערה</th></tr></thead><tbody>
      ${txs.map((t) => `<tr><td>${fmtDateTime(t.at)}</td><td>${esc(t.type_he)}</td><td>${t.ticket_id ? `<a href="#/ticket/${t.ticket_id}" class="num">${esc(t.ticket_ref)}</a>` : ''}</td><td class="n ${signCls(t.amount)}">${money(t.amount, { sign: true })}</td><td class="n">${money(t.balance_after)}</td><td class="small">${esc(t.actor_name || '')} ${esc(t.note || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">אין תנועות</td></tr>'}</tbody></table></div></section>` : ''}
    <section class="card" style="margin-top:12px"><h3>יומן ביקורת</h3>${auditTable(audit)}</section>`;
  $('#bf')?.addEventListener('submit', async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await api(`/admin-api/users/${id}/balance`, { method: 'POST', body: { amount: Number(f.amount), note: f.note } }); toast('היתרה עודכנה', 'ok'); viewUser(q, id); } catch (er) { toast(esc(er.message), 'bad'); } });
  $('#pwf')?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api(`/admin-api/users/${id}`, { method: 'PATCH', body: { password: new FormData(e.target).get('password') } }); toast('הסיסמה אופסה וכל ההפעלות נותקו', 'ok'); e.target.reset(); } catch (er) { toast(esc(er.message), 'bad'); } });
  $('#permf')?.addEventListener('submit', async (e) => { e.preventDefault(); try { await api(`/admin-api/users/${id}`, { method: 'PATCH', body: { perms: readPerms(e.target) } }); toast('ההרשאות נשמרו', 'ok'); viewUser(q, id); } catch (er) { toast(esc(er.message), 'bad'); } });
  $('#blk')?.addEventListener('submit', async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); try { await api(`/admin-api/users/${id}/block`, { method: 'POST', body: { reason_he: f.reason_he, days: f.days ? Number(f.days) : null } }); toast('השחקן נחסם בכל המכשירים', 'ok'); viewUser(q, id); } catch (er) { toast(esc(er.message), 'bad'); } });
  $$('[data-lift]').forEach((b) => b.onclick = async () => { try { await api(`/admin-api/restrictions/${b.dataset.lift}/lift`, { method: 'POST' }); toast('החסימה הוסרה', 'ok'); viewUser(q, id); } catch (er) { toast(esc(er.message), 'bad'); } });
  main._live = (m) => { if (m.t === 'balance') { const c = $(`[data-bal="${m.user_id}"]`); if (c) c.innerHTML = money(m.balance); } };
}

function auditTable(rows) {
  const v = (o) => (o && Object.keys(o).length ? esc(JSON.stringify(o)).slice(0, 300) : '');
  return `<div class="tbl-wrap"><table><thead><tr><th>שעה</th><th>מבצע</th><th>פעולה</th><th>חשבון מושפע</th><th>לפני</th><th>אחרי</th><th>IP</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="small">${fmtDateTime(r.at)}<br><span class="tiny dim">${fmtTimeS(r.at)}</span></td><td>${esc(r.actor_name)}<br><span class="tiny dim">${esc(r.actor_role)}</span></td><td>${esc(r.action)}</td><td>${esc(r.target_name || '')}</td><td class="tiny mono">${v(r.before)}</td><td class="tiny mono">${v(r.after)}</td><td class="tiny">${esc(r.ip || '')}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">אין רשומות</td></tr>'}</tbody></table></div>`;
}

// ---------- טופס ----------
async function viewTicket(q, id) {
  const main = $('#main');
  const t = await api(`/admin-api/tickets/${id}`);
  main.innerHTML = `<div class="page-h"><h1>טופס <span class="num">${esc(t.ref)}</span></h1><span class="chip">${esc(t.status_he)}</span><span class="grow"></span><a class="btn sm" href="#/user/${t.user_id}">לשחקן ${esc(t.username)}</a></div>
    <div class="grid2"><section class="card"><div class="kv"><span>נוצר</span><span>${fmtDateTime(t.created_at)} <span class="tiny dim">${fmtTimeS(t.created_at)}</span></span><span>סוג</span><span>${t.kind === 'combo' ? 'משולב' : 'יחיד'}${t.is_live ? ' · לייב' : ''}</span><span>יחס מאושר</span><span class="num">${Number(t.total_odds).toFixed(3)}</span><span>סכום</span><span>${money(t.stake)}</span><span>החזר אפשרי</span><span>${money(t.potential_return)}</span><span>שולם</span><span>${money(t.payout)}</span><span>הוכרע</span><span>${t.settled_at ? fmtDateTime(t.settled_at) : '—'}</span></div></section>
    <section class="card"><h3>בחירות (ביחסים שאושרו)</h3>${t.selections.map((s) => `<div style="border-bottom:1px solid var(--line);padding:6px 0"><b>${esc(s.match)}</b> <span class="tiny dim">${esc(s.league)}</span><br>${esc(s.market)} · ${esc(s.outcome)} · <b class="num">${fmtOdds(s.odds)}</b> · <span class="${s.result === 'won' ? 'ok' : s.result === 'lost' ? 'bad' : 'muted'}">${esc(s.result_he)}</span></div>`).join('')}</section></div>
    <section class="card" style="margin-top:12px"><h3>תנועות הטופס</h3><div class="tbl-wrap"><table><thead><tr><th>שעה</th><th>סוג</th><th class="n">סכום</th><th class="n">יתרה אחרי</th><th>הערה</th></tr></thead><tbody>${t.transactions.map((x) => `<tr><td>${fmtDateTime(x.at)} <span class="tiny dim">${fmtTimeS(x.at)}</span></td><td>${esc(x.type_he)}</td><td class="n ${signCls(x.amount)}">${money(x.amount, { sign: true })}</td><td class="n">${money(x.balance_after)}</td><td class="small">${esc(x.note || '')}</td></tr>`).join('')}</tbody></table></div></section>`;
}

// ---------- דוחות ----------
async function viewReports(q) {
  const main = $('#main'); main.dataset.view = 'reports';
  const groups = { owner: ['admin', 'agent', 'player', 'day'], admin: ['agent', 'player', 'day'], agent: ['player', 'day'] }[S.me.user.role];
  const GH = { admin: 'אדמין משני', agent: 'סוכן', player: 'שחקן', day: 'תאריך' };
  const group = q.group || groups[0];
  const qp = new URLSearchParams({ group, ...(q.from ? { from: q.from, to: q.to } : {}), ...(q.under ? { under: q.under } : {}) });
  const rep = await api('/admin-api/reports?' + qp);
  const canExport = S.me.user.role === 'owner' || S.me.user.perms.export_reports;
  const cell = (r, metric, val, extra = '') => `<a class="drill" href="#/reports?${new URLSearchParams({ ...q, group, metric, ...(group === 'day' ? { day: r.key } : { under: r.key }), from: rep.from, to: rep.to })}">${val}</a>${extra}`;
  main.innerHTML = `<div class="page-h"><h1>דוחות</h1><span class="grow"></span>${canExport ? `<a class="btn sm" href="/admin-api/reports.csv?${qp}" download>⬇ ייצוא CSV</a>` : ''}</div>
    <div class="card row wrap" style="margin-bottom:12px">${periodPicker(q)}<select id="grp" style="width:auto">${groups.map((g) => `<option value="${g}" ${g === group ? 'selected' : ''}>לפי ${GH[g]}</option>`).join('')}</select>${q.under ? `<span class="chip">מסונן לפי משתמש #${esc(q.under)} <a href="#/reports?group=${group}">✕</a></span>` : ''}</div>
    <div class="tbl-wrap"><table><thead><tr><th>${GH[group]}</th><th class="n">טפסים</th><th class="n">סכומי הימור שהתקבלו</th><th class="n">החזרי זכייה ששולמו</th><th class="n">החזרי ביטול</th><th class="n">תיקוני הכרעה</th><th class="n">רווח גולמי</th><th class="n">טפסים פתוחים</th><th class="n">הפקדות</th></tr></thead><tbody>
      ${rep.rows.map((r) => `<tr><td>${group === 'day' ? esc(r.name) : `<a href="#/user/${r.key}">${esc(r.name || '#' + r.key)}</a>`}</td><td class="n">${r.tickets}</td>
        <td class="n">${cell(r, 'stakes', money(r.stakes))}</td><td class="n">${cell(r, 'payouts', money(r.payouts))}</td><td class="n">${cell(r, 'refunds', money(r.refunds))}</td><td class="n">${cell(r, 'corrections', money(r.corrections))}</td>
        <td class="n ${signCls(r.gross)}">${money(r.gross)}</td><td class="n">${cell(r, 'open', `${r.open_count} · ${money(r.open_stake)}`)}</td><td class="n">${cell(r, 'deposits', money(r.deposits))}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">אין פעילות בתקופה</td></tr>'}
      <tr class="total"><td>סה״כ</td><td class="n">${rep.total.tickets || 0}</td><td class="n">${money(rep.total.stakes)}</td><td class="n">${money(rep.total.payouts)}</td><td class="n">${money(rep.total.refunds)}</td><td class="n">${money(rep.total.corrections)}</td><td class="n ${signCls(rep.total.gross)}">${money(rep.total.gross)}</td><td class="n">${rep.total.open_count || 0} · ${money(rep.total.open_stake)}</td><td class="n">${money(rep.total.deposits)}</td></tr>
    </tbody></table></div><p class="small muted">רווח גולמי = סכומי הימור − החזרי זכייה − החזרי ביטול − תיקונים. כל סכום לחיץ ומציג את הטפסים והתנועות שמהם חושב.</p>`;
  bindPeriod((f, t) => setQ('#/reports', { group, under: q.under, from: f, to: t }));
  $('#grp').onchange = () => setQ('#/reports', { group: $('#grp').value, under: q.under, from: q.from, to: q.to });
  if (q.metric) showDetail(q, rep);
}

async function showDetail(q, rep) {
  const p = new URLSearchParams({ metric: q.metric, from: rep.from, to: rep.to, ...(q.under ? { under: q.under } : {}), ...(q.day ? { day: q.day } : {}) });
  const d = await api('/admin-api/reports/detail?' + p);
  const MH = { stakes: 'חיובי הימור', tickets: 'חיובי הימור', payouts: 'החזרי זכייה', refunds: 'החזרי ביטול', corrections: 'תיקוני הכרעה', deposits: 'הפקדות ומשיכות', open: 'טפסים פתוחים', gross: 'כל התנועות' };
  const sum = d.kind === 'tickets' ? d.rows.reduce((a, r) => a + r.stake, 0) : d.rows.reduce((a, r) => a + Number(r.amount), 0);
  $('#drawer').innerHTML = `<div class="sheet-backdrop" id="bd"></div><div class="drawer"><div class="row"><h2 class="grow">${MH[q.metric]} · ${d.rows.length} רשומות</h2><button class="btn sm" id="x">סגירה</button></div>
    <p class="small muted">${fmtDate(rep.from)}–${fmtDate(rep.to)}${q.day ? ` · ${esc(q.day)}` : ''} · סכום: <b>${money(Math.abs(sum))}</b></p>
    <div class="tbl-wrap"><table><thead>${d.kind === 'tickets' ? '<tr><th>אסמכתה</th><th>שעה</th><th>שחקן</th><th>סוכן</th><th class="n">סכום</th><th class="n">החזר אפשרי</th></tr>' : '<tr><th>שעה</th><th>שחקן</th><th>סוג</th><th>טופס</th><th class="n">סכום</th><th>הערה</th></tr>'}</thead><tbody>
    ${d.rows.map((r) => d.kind === 'tickets' ? `<tr><td><a href="#/ticket/${r.id}" class="num">${esc(r.ref)}</a></td><td>${fmtDateTime(r.created_at)}</td><td>${esc(r.player_name)}</td><td>${esc(r.agent_name || '')}</td><td class="n">${money(r.stake)}</td><td class="n">${money(r.potential_return)}</td></tr>`
      : `<tr><td>${fmtDateTime(r.at)}</td><td>${esc(r.player_name)}</td><td>${esc(r.type_he)}</td><td>${r.ticket_id ? `<a href="#/ticket/${r.ticket_id}" class="num">${esc(r.ticket_ref)}</a>` : ''}</td><td class="n ${signCls(r.amount)}">${money(r.amount, { sign: true })}</td><td class="small">${esc(r.note || '')}</td></tr>`).join('')}</tbody></table></div></div>`;
  const close = () => { const qq = { ...q }; delete qq.metric; delete qq.day; setQ('#/reports', qq); };
  $('#x').onclick = close; $('#bd').onclick = close;
}

// ---------- לייב וחיבורים ----------
async function viewLive() {
  const main = $('#main'); main.dataset.view = 'live';
  const draw = async () => {
    const [f, live] = await Promise.all([api('/admin-api/feeds'), api('/admin-api/live')]);
    for (const m of live) S.live.set(m.id, m);
    main.innerHTML = `<div class="page-h"><h1>לייב וחיבורים</h1></div>${feedCards(f)}${latencyTable(f.latency)}
      <section class="card" style="margin-top:12px"><h3>משחקים בלייב (${live.length})</h3><div class="tbl-wrap"><table><thead><tr><th>משחק</th><th>תוצאה</th><th>שלב</th><th>סנכרון</th><th>שווקים</th><th>עודכן</th></tr></thead><tbody id="lt">
      ${live.map(liveRow).join('')}</tbody></table></div></section>`;
  };
  main._refresh = draw;
  main._live = (m) => {
    const id = m.t === 'match' ? m.id : m.match_id; const cur = S.live.get(id); if (!cur) return;
    if (m.t === 'match') Object.assign(cur, { score: m.score, clock: m.clock, status: m.status, ld_updated_at: m.ld_updated_at, sync_state: m.sync_state });
    else for (const mk of m.markets) { const c = cur.markets.find((x) => x.id === mk.id); if (c) Object.assign(c, mk); }
    const row = $(`tr[data-lm="${id}"]`); if (row) row.outerHTML = liveRow(cur);
  };
  await draw();
}
function liveRow(m) {
  return `<tr data-lm="${m.id}"><td><a href="#/live">${esc(m.home_he)} – ${esc(m.away_he)}</a><br><span class="tiny dim">${esc(m.league_he)}</span></td><td class="n"><b>${m.score?.home ?? 0}–${m.score?.away ?? 0}</b></td>
    <td class="small">${esc(m.clock?.phase || '')} ${m.clock?.minute != null ? m.clock.minute + '׳' : ''}</td><td><span class="chip ${m.sync_state === 'ok' ? 'ok' : 'warn'}">${esc({ ok: 'מסונכרן', score_pending: 'ממתין ליחסים', recovering: 'משלים', feed_down: 'חיבור נפל' }[m.sync_state] || m.sync_state)}</span></td>
    <td>${(m.markets || []).map((mk) => `<span class="mini-mk ${mk.status}">${esc(mk.key)} ${mk.status === 'active' ? '✓' : '🔒 ' + (mk.holds || []).map((h) => HOLD_HE[h]).join(', ')}</span>`).join('')}</td><td class="small">${m.ld_updated_at ? fmtTimeS(m.ld_updated_at) : '—'}</td></tr>`;
}

// ---------- התאמות ----------
async function viewMapping() {
  const main = $('#main');
  const rows = await api('/admin-api/mapping');
  main.innerHTML = `<div class="page-h"><h1>התאמת משחקים בין החיבורים</h1></div>
    <p class="muted">משחק שלא הותאם בוודאות בין חיבור נתוני המשחק לחיבור היחסים מופיע כאן. ההימורים עליו חסומים עד לאישור.</p>
    <div class="tbl-wrap"><table><thead><tr><th>מצב</th><th>משחק (חיבור זה)</th><th>מזהה</th><th>מועמד להתאמה</th><th>ציון</th><th></th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td><span class="chip ${r.mapping_status === 'review' ? 'warn' : 'bad'}">${r.mapping_status === 'review' ? 'לבדיקה' : 'לא הותאם'}</span></td>
      <td><b>${esc(r.home_he)} – ${esc(r.away_he)}</b><br><span class="tiny dim">${esc(r.sport_he)} · ${esc(r.league_he)} · ${fmtDateTime(r.start_at)}</span><br><span class="tiny">${esc(r.mapping_note || '')}</span></td>
      <td class="tiny mono">${r.uof_id ? 'UOF ' + esc(r.uof_id) : 'LD ' + esc(r.ld_id)}</td>
      <td>${r.cand_id ? `${esc(r.cand_home)} – ${esc(r.cand_away)}<br><span class="tiny dim">${fmtDateTime(r.cand_start)} · ${r.cand_ld ? 'LD ' + esc(r.cand_ld) : 'UOF ' + esc(r.cand_uof)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="n">${r.mapping_score != null ? Math.round(r.mapping_score * 100) + '%' : ''}</td>
      <td>${r.cand_id ? `<button class="btn sm primary" data-acc="${r.id}">אישור התאמה</button> ` : `<input placeholder="מזהה משחק מקביל" data-tg="${r.id}" style="width:150px;min-height:36px"> <button class="btn sm" data-link="${r.id}">קישור</button> `}<button class="btn sm danger" data-rej="${r.id}">דחייה</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">אין משחקים שממתינים להתאמה</td></tr>'}</tbody></table></div>`;
  const act = async (id, body) => { try { await api(`/admin-api/mapping/${id}`, { method: 'POST', body }); toast('עודכן', 'ok'); viewMapping(); } catch (e) { toast(esc(e.message), 'bad'); } };
  $$('[data-acc]').forEach((b) => b.onclick = () => act(b.dataset.acc, { accept: true }));
  $$('[data-rej]').forEach((b) => b.onclick = () => act(b.dataset.rej, { accept: false }));
  $$('[data-link]').forEach((b) => b.onclick = () => act(b.dataset.link, { accept: true, target_id: $(`[data-tg="${b.dataset.link}"]`).value }));
}

// ---------- ענפים, ליגות, כיסוי ----------
async function viewSports(q) {
  const main = $('#main');
  const sports = await api('/admin-api/sports');
  const filt = (q.f || '').toLowerCase();
  const yes = (v) => (v ? '<span class="cov-yes">✓</span>' : '<span class="cov-no">—</span>');
  main.innerHTML = `<div class="page-h"><h1>ענפים, ליגות וטבלת כיסוי</h1></div>
    <p class="muted">אפשר להפעיל כל ענף וליגה שכלולים בחבילת הספק. ליגה עם תוצאות בלבד מוצגת לצפייה עם סימון ״תוצאות בלבד״, ללא הימורים.</p>
    <input id="lf" placeholder="סינון ליגה / מדינה" value="${esc(q.f || '')}" style="max-width:320px;margin-bottom:12px">
    ${sports.map((s) => `<section class="card" style="margin-bottom:12px;padding:0;overflow:hidden">
      <div class="row" style="padding:12px;background:var(--card2)"><h3 class="grow" style="margin:0">${esc(s.name_he)} <span class="tiny dim">${esc(s.name_en)}</span></h3>${s.in_package ? '' : '<span class="chip">לא בחבילה</span>'}
        <button class="toggle ${s.enabled ? 'on' : 'off'}" data-sport="${s.id}" data-en="${s.enabled}">${s.enabled ? 'ON' : 'OFF'}</button></div>
      <div class="tbl-wrap" style="border:0;border-radius:0"><table><thead><tr><th>ליגה</th><th>תוצאה חיה</th><th>אירועי משחק</th><th>יחסים לפני משחק</th><th>יחסים בלייב</th><th>תצוגה</th><th>מובילה</th><th>פעילה</th></tr></thead><tbody>
      ${s.leagues.filter((l) => !filt || `${l.name_he} ${l.name_en} ${l.country_he} ${l.country_en}`.toLowerCase().includes(filt)).map((l) => `<tr><td>${flag(l.country_code)} ${esc(l.country_he)} · <b>${esc(l.name_he)}</b> <span class="tiny dim">${esc(l.name_en)}</span></td>
        <td>${yes(l.coverage.live_score)}</td><td>${yes(l.coverage.events)}</td><td>${yes(l.coverage.prematch_odds)}</td><td>${yes(l.coverage.live_odds)}</td>
        <td>${l.results_only ? '<span class="chip info">תוצאות בלבד</span>' : l.coverage.live_odds ? '<span class="chip ok">מלא</span>' : '<span class="chip">לפני משחק</span>'}</td>
        <td><input type="checkbox" data-feat="${l.id}" ${l.featured ? 'checked' : ''}></td><td><button class="toggle ${l.enabled ? 'on' : 'off'}" data-league="${l.id}" data-en="${l.enabled}">${l.enabled ? 'ON' : 'OFF'}</button></td></tr>`).join('')}</tbody></table></div></section>`).join('')}`;
  $('#lf').onchange = () => setQ('#/sports', { f: $('#lf').value });
  $$('[data-sport]').forEach((b) => b.onclick = async () => { try { await api(`/admin-api/sports/${b.dataset.sport}`, { method: 'PATCH', body: { enabled: b.dataset.en !== 'true' } }); viewSports(q); } catch (e) { toast(esc(e.message), 'bad'); } });
  $$('[data-league]').forEach((b) => b.onclick = async () => { try { await api(`/admin-api/leagues/${b.dataset.league}`, { method: 'PATCH', body: { enabled: b.dataset.en !== 'true' } }); viewSports(q); } catch (e) { toast(esc(e.message), 'bad'); } });
  $$('[data-feat]').forEach((c) => c.onchange = async () => { try { await api(`/admin-api/leagues/${c.dataset.feat}`, { method: 'PATCH', body: { featured: c.checked } }); } catch (e) { toast(esc(e.message), 'bad'); } });
}

// ---------- ציות ----------
async function viewCompliance() {
  const main = $('#main');
  const c = await api('/admin-api/compliance');
  const ST = { missing: ['חסר', 'bad'], configured: ['הוגדר — טרם אומת', 'warn'], verified: ['אומת', 'ok'] };
  main.innerHTML = `<div class="page-h"><h1>רישוי וציות</h1><span class="grow"></span><span class="chip ${c.ready ? 'ok' : 'bad'}">${c.ready ? 'מוכן להפעלה מסחרית' : `חסרים ${c.missing} · לא אומתו ${c.unverified}`}</span></div>
    <div class="card" style="margin-bottom:12px"><b>מצב נוכחי: ${c.mode === 'demo' ? 'סביבת הדגמה — יתרות בדיקה בלבד' : 'כסף אמיתי'}</b>
      <p class="small muted">המעבר לכסף אמיתי נעשה בהגדרת השרת (APP_MODE=real) ובסביבה נפרדת. גם אז, השרת לא יקבל אף טופס עד שכל הפריטים למטה יסומנו ״אומת״ עם אסמכתה.</p></div>
    <div class="tbl-wrap"><table><thead><tr><th>פריט</th><th>ערך</th><th>מצב</th><th>אסמכתה לאימות</th><th></th></tr></thead><tbody>
    ${c.items.map((i) => `<tr><td><b>${esc(i.label_he)}</b></td><td><input data-v="${i.key}" value="${esc(i.value || '')}" style="min-width:180px"></td><td><span class="chip ${ST[i.status][1]}">${ST[i.status][0]}</span>${i.verified_at ? `<br><span class="tiny dim">${fmtDateTime(i.verified_at)}</span>` : ''}</td>
      <td><input data-e="${i.key}" value="${esc(i.evidence || '')}" placeholder="מספר מסמך / קישור / תאריך"></td>
      <td class="row"><button class="btn sm" data-save="${i.key}">שמירה</button><button class="btn sm primary" data-ver="${i.key}">סימון ״אומת״</button></td></tr>`).join('')}</tbody></table></div>`;
  const save = async (key, status) => { try { await api(`/admin-api/compliance/${key}`, { method: 'PATCH', body: { value: $(`[data-v="${key}"]`).value, evidence: $(`[data-e="${key}"]`).value || undefined, ...(status ? { status } : {}) } }); toast('נשמר', 'ok'); viewCompliance(); } catch (e) { toast(esc(e.message), 'bad'); } };
  $$('[data-save]').forEach((b) => b.onclick = () => save(b.dataset.save));
  $$('[data-ver]').forEach((b) => b.onclick = () => save(b.dataset.ver, 'verified'));
}

async function viewAudit() {
  const main = $('#main');
  const rows = await api('/admin-api/audit?limit=500');
  main.innerHTML = `<div class="page-h"><h1>יומן ביקורת</h1></div><p class="muted small">כל פעולה נרשמת: מבצע, שעה, החשבון שהושפע, ערך לפני ואחרי. מוצגות רק פעולות בתחום הניהול שלך.</p>${auditTable(rows)}`;
}

async function viewSettings() {
  const main = $('#main');
  const s = await api('/admin-api/settings');
  const b = s.betting;
  main.innerHTML = `<div class="page-h"><h1>הגדרות</h1></div><div class="grid2">
    <form class="card stack" id="betf"><h3>מגבלות הימור</h3>
      <div class="grid2"><div><label>סכום מינימלי (₪)</label><input name="min_stake" type="number" step="0.01" value="${b.min_stake / 100}"></div><div><label>סכום מרבי (₪)</label><input name="max_stake" type="number" value="${b.max_stake / 100}"></div>
      <div><label>החזר מרבי לטופס (₪)</label><input name="max_payout" type="number" value="${b.max_payout / 100}"></div><div><label>בחירות מרביות בטופס</label><input name="max_selections" type="number" value="${b.max_selections}"></div></div>
      <button class="btn primary">שמירה</button></form>
    <form class="card stack" id="supf"><h3>פרטי תמיכה (מוצגים לשחקנים)</h3>
      <div><label>טלפון</label><input name="phone" value="${esc(s.support?.phone || '')}"></div><div><label>דוא״ל</label><input name="email" value="${esc(s.support?.email || '')}"></div><div><label>שעות</label><input name="hours" value="${esc(s.support?.hours || '')}"></div>
      <button class="btn primary">שמירה</button></form>
    <form class="card stack" id="rgf"><h3>משחק אחראי</h3><div><label>המתנה להקלת מגבלה (שעות)</label><input name="increase_delay_hours" type="number" value="${s.rg?.increase_delay_hours ?? 24}"></div>
      <div><label>הסבר לשחקן על מועדי כניסה לתוקף</label><textarea name="market_note_he" rows="3">${esc(s.rg?.market_note_he || '')}</textarea></div><button class="btn primary">שמירה</button></form></div>`;
  const put = (key, body) => api(`/admin-api/settings/${key}`, { method: 'PUT', body }).then(() => toast('נשמר', 'ok')).catch((e) => toast(esc(e.message), 'bad'));
  $('#betf').onsubmit = (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); put('betting', { min_stake: Math.round(f.min_stake * 100), max_stake: Math.round(f.max_stake * 100), max_payout: Math.round(f.max_payout * 100), max_selections: Number(f.max_selections) }); };
  $('#supf').onsubmit = (e) => { e.preventDefault(); put('support', Object.fromEntries(new FormData(e.target))); };
  $('#rgf').onsubmit = (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); put('rg', { increase_delay_hours: Number(f.increase_delay_hours), market_note_he: f.market_note_he }); };
}

// ---------- ספק הדגמה ----------
async function viewDemo() {
  const main = $('#main'); main.dataset.view = 'demo';
  const st = await api('/admin-api/demo/status', { method: 'POST', body: {} });
  const barca = st.result?.barca;
  const live = await api('/admin-api/live');
  const bm = live.find((m) => m.home_he === 'ברצלונה' && m.status === 'live');
  if (bm) S.live.set(bm.id, bm);
  const B = [
    ['goal', 'שער לברצלונה', { team: 'home', order: 'goal_first' }, 'gold'],
    ['goal', 'שער לברצלונה — עצירה קודם', { team: 'home', order: 'stop_first' }, ''],
    ['goal', 'שער לריאל סוסיאדד', { team: 'away' }, ''],
    ['disallow', 'פסילת שער (VAR)', {}, 'danger'],
    ['bet_stop', 'עצירת שוק', {}, 'danger'], ['reopen', 'פתיחת שוק', {}, ''],
    ['disconnect', 'ניתוק ספק — שני החיבורים', { feed: 'both' }, 'danger'], ['disconnect', 'ניתוק נתוני משחק', { feed: 'live_data' }, ''], ['disconnect', 'ניתוק יחסים', { feed: 'odds' }, ''],
    ['reconnect', 'חיבור מחדש', { feed: 'both' }, 'primary'], ['duplicate', 'שליחת ההודעה האחרונה שוב (כפילות)', {}, ''],
    ['end', 'סיום והכרעה', {}, ''], ['correct_settlement', 'תיקון הכרעה (שער לאורחת)', {}, ''], ['reset_barca', 'משחק ברצלונה חדש (0–0)', {}, ''],
  ];
  const draw = (m) => `<section class="card" id="bcard" style="margin-top:12px">${m ? `<div class="row"><h3 class="grow" style="margin:0">${esc(m.home_he)} – ${esc(m.away_he)}</h3><span class="chip live">לייב</span></div>
      <div class="state num" style="font-size:36px">${m.score.home}–${m.score.away}</div><div class="small muted">${esc(m.clock?.phase || '')} · דקה ${m.clock?.minute ?? ''} · עודכן ${m.ld_updated_at ? fmtTimeS(m.ld_updated_at) : '—'}</div>
      <div style="margin-top:6px">${(m.markets || []).map((mk) => `<span class="mini-mk ${mk.status}">${esc(mk.key)} ${mk.status === 'active' ? '✓ פעיל' : '🔒 ' + (mk.holds || []).map((h) => HOLD_HE[h]).join(', ')}</span>`).join('')}</div>` : '<div class="muted">אין משחק הדגמה פעיל — לחץ ״משחק ברצלונה חדש״</div>'}</section>`;
  main.innerHTML = `<div class="page-h"><h1>ספק הדגמה</h1><span class="chip warn">זמין רק בסביבת הדגמה</span></div>
    <p class="muted">מדמה את שני החיבורים של Sportradar עד שיהיו מפתחות. כל לחיצה שולחת הודעות לשירות הקליטה — אותו מסלול שישמש את הפיד המסחרי.</p>
    <div class="demo-btns">${B.map(([c, t, a, k], i) => `<button class="btn ${k}" data-b="${i}">${t}</button>`).join('')}</div>
    <div class="small muted" style="margin-top:8px">חיבורים: נתוני משחק ${st.result?.connected?.live_data ? '✓' : '✗'} · יחסים ${st.result?.connected?.odds ? '✓' : '✗'} · מזהה ${esc(barca?.ld_id || '')}</div>
    <div id="bwrap">${draw(bm)}</div><div id="feeds" style="margin-top:12px"></div>`;
  const feeds = async () => { const f = await api('/admin-api/feeds'); $('#feeds').innerHTML = feedCards(f); };
  feeds();
  $$('[data-b]').forEach((b) => b.onclick = async () => {
    const [c, t, a] = B[Number(b.dataset.b)];
    b.disabled = true;
    try { const r = await api(`/admin-api/demo/${c}`, { method: 'POST', body: a }); toast(`${esc(t)}: ${r.result?.error ? esc(r.result.error) : 'נשלח'}`, r.result?.error ? 'bad' : 'ok'); if (c === 'reset_barca') setTimeout(viewDemo, 800); }
    catch (e) { toast(esc(e.message), 'bad'); } finally { b.disabled = false; }
  });
  main._refresh = feeds;
  main._live = (m) => {
    const id = m.t === 'match' ? m.id : m.match_id; const cur = S.live.get(id); if (!cur || cur !== bm) return;
    if (m.t === 'match') Object.assign(cur, { score: m.score, clock: m.clock, ld_updated_at: m.ld_updated_at }); else for (const mk of m.markets) { const c = cur.markets.find((x) => x.id === mk.id); if (c) Object.assign(c, mk); }
    $('#bwrap').innerHTML = draw(cur);
    if (m.event) toast(esc(m.event.text_he), 'goal');
  };
}

boot();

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

// ---------- כניסה לחשבון משתמש (חץ ליד ״פרטים״) ----------
const ENTER_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M3 12h11"/><path d="M10 8l4 4-4 4"/></svg>';
const RET_KEY = 'ob_imp_return';
function enterBtn(r) {
  if (!S.me.can_login_as) return '';
  return `<button type="button" class="btn sm enter-btn" data-enter="${r.id}" aria-label="כניסה לחשבון ${esc(r.username)}" title="כניסה לחשבון ${esc(r.username)}">${ENTER_ICON}</button>`;
}
const store = { get: (k) => { try { return JSON.parse(sessionStorage.getItem(k) || localStorage.getItem(k) || 'null'); } catch { return null; } },
  set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } },
  del: (k) => { try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch { /* */ } } };
document.addEventListener('click', async (e) => {
  const b = e.target.closest?.('[data-enter]');
  if (!b) return;
  e.preventDefault();
  if (b.disabled) return;
  b.disabled = true;
  // שומרים את המקום ברשימה רק בכניסה הראשונה מהחשבון המקורי — ״חזרה לחשבון שלי״ תמיד חוזרת לשם
  if (!S.me.impersonation) store.set(RET_KEY, { hash: location.hash || '#/', scroll: scrollY, uid: b.dataset.enter, at: Date.now() });
  try {
    const r = await api('/admin-api/impersonate', { method: 'POST', body: { user_id: Number(b.dataset.enter) } });
    if (r.redirect) { location.href = r.redirect; return; }
    // מסך הבית של החשבון: רשימת המשתמשים שלו עם הנתונים (כמו ״חשבון שלי״)
    location.hash = '#/tree'; location.reload();
  } catch (er) { b.disabled = false; toast(esc(er.message), 'bad'); }
});
async function backToMine() {
  await api('/admin-api/impersonate/exit', { method: 'POST' }).catch(() => {});
  const ret = store.get(RET_KEY);
  if (ret) store.set('ob_imp_restore', ret);
  store.del(RET_KEY);
  location.hash = ret?.hash || '#/'; location.reload();
}
// אחרי החזרה: אותה רשימה (כולל טווח תאריכים ומסננים שבכתובת), אותו מיקום גלילה, והשורה מודגשת
function restoreAfterReturn() {
  const r = store.get('ob_imp_restore');
  if (!r) return;
  store.del('ob_imp_restore');
  requestAnimationFrame(() => {
    scrollTo(0, r.scroll || 0);
    const row = document.querySelector(`tr[data-uid="${r.uid}"]`);
    if (row) { row.classList.add('row-flash'); const b = row.getBoundingClientRect(); if (b.top < 0 || b.bottom > innerHeight) row.scrollIntoView({ block: 'center' }); row.querySelector('[data-enter]')?.focus({ preventScroll: true }); }
  });
}
function impBar() {
  const i = S.me.impersonation;
  if (!i) return '';
  return `<div class="imp-bar" role="status"><span>אתה פועל כעת בחשבון <b>${esc(i.acting.username)}</b> <span class="tiny">(${esc(i.acting.role_he)})</span> · החשבון שלך: ${esc(i.real.username)}</span>
    <button class="btn sm" id="impBack">חזרה לחשבון שלי</button></div>`;
}

// ---------- מעטפת ----------
function nav() {
  const o = S.me.user.role === 'owner';
  const rv = S.me.user.role !== 'agent';
  const items = [['#/', 'לוח בקרה'], ['#/tree', 'משתמשים והיררכיה'], ['#/reviews', `בדיקת זמנים <span class="chip bad" id="rvBadge" style="display:none"></span>`], ...(rv ? [['#/reviews-report', 'דוח בקשות בדיקה']] : []), ['#/reports', 'דוחות'], ['#/live', 'לייב וחיבורים'],
    ...(o ? [['#/health', 'מצב נתוני לייב'], ['#/region', 'אזורים ותרגילים'], ['#/mapping', 'התאמת משחקים'], ['#/sports', 'ענפים, ליגות וכיסוי'], ['#/compliance', 'רישוי וציות'], ['#/settings', 'הגדרות']] : []),
    ['#/audit', 'יומן ביקורת']];
  return items.map(([h, t]) => `<a href="${h}" data-nav="${h}">${t}</a>`).join('') + (o && S.me.mode === 'demo' ? `<div class="sep"></div><a href="#/demo" data-nav="#/demo">ספק הדגמה ⚡</a>` : '');
}
function start() {
  const u = S.me.user;
  document.body.classList.toggle('has-imp', !!S.me.impersonation);
  app.innerHTML = `${S.me.mode === 'demo' ? '<div class="demo-ribbon">סביבת הדגמה · יתרות בדיקה · אין כסף אמיתי</div>' : ''}
    <header class="a-top">${impBar()}<div class="a-top-in"><button class="btn sm menu-btn" id="mb" aria-label="תפריט">☰</button><a href="#/" class="logo">${LOGO}</a><span class="chip info">ניהול</span><a href="#/inbox" class="btn sm ghost" id="bell" aria-label="התראות">🔔</a>
      <div class="who"><b>${esc(u.display_name || u.username)}</b><br><span class="muted">${esc(u.role_he)}</span></div><button class="btn sm ghost" id="lo">יציאה</button></div></header>
    <div class="a-layout"><nav class="a-nav card" id="nav">${nav()}</nav><main id="main"></main></div><div id="drawer"></div>`;
  $('#lo').onclick = async () => { await api('/admin-api/logout', { method: 'POST' }).catch(() => {}); location.hash = ''; location.reload(); };
  $('#impBack')?.addEventListener('click', backToMine);
  if (S.me.imp_ended) toast(`הגישה הזמנית הסתיימה: ${esc(S.me.imp_ended)}`, 'bad', 8000);
  $('#mb').onclick = () => $('#nav').classList.toggle('open');
  S.sock = new LiveSocket({ device: 'admin', onMessage: onLive, onState: (s) => { if (s === 'unauthorized') location.reload(); } });
  S.sock.setTopics(['live']);
  window.addEventListener('hashchange', route);
  refreshCounts();
  route();
}
async function refreshCounts() {
  try {
    const c = await api('/admin-api/reviews/counts'); const b = $('#rvBadge');
    if (b) { b.textContent = c.new + c.appeals; b.style.display = c.new + c.appeals ? '' : 'none'; }
    const n = await api('/admin-api/notifications'); const bell = $('#bell'); if (bell) bell.innerHTML = `🔔${n.unread ? ` <span class="chip bad">${n.unread}</span>` : ''}`;
  } catch { /* ignore */ }
}

function onLive(m) {
  const main = $('#main');
  if (m.t === 'feed') { S.feeds[m.feed] = m; if (['dash', 'live', 'demo'].includes(main.dataset.view)) main._refresh?.(); }
  if ((m.t === 'match' || m.t === 'markets') && ['live', 'demo', 'dash'].includes(main.dataset.view)) main._live?.(m);
  if ((m.t === 'balance' || m.t === 'ticket') && ['tree', 'user'].includes(main.dataset.view)) main._live?.(m);
  if (m.t === 'mapping_review') toast('משחק חדש ממתין לבדיקת התאמה', 'warn');
  if (m.t === 'review') { refreshCounts(); if (m.kind === 'new' || m.kind === 'appeal') toast(`${m.kind === 'appeal' ? 'ערעור חדש' : 'בקשת בדיקת זמנים חדשה'} · <a href="#/review/${m.review_id}">${esc(m.ref)}</a>`, 'warn', 8000); if (['reviews', 'review'].includes(main.dataset.view)) main._refresh?.(m); }
  if (m.t === 'notify') refreshCounts();
}

function route() {
  // חזרה מאתר השחקנים (״חזרה לחשבון שלי״) — לאותה רשימה ושורה שמהן נכנסו
  if ((location.hash || '').startsWith('#/back')) {
    const ret = store.get(RET_KEY); store.del(RET_KEY);
    if (ret) store.set('ob_imp_restore', ret);
    location.replace(location.pathname + (ret?.hash || '#/'));
    return;
  }
  $('#nav')?.classList.remove('open');
  $('#drawer').innerHTML = '';
  const [path, qs] = (location.hash || '#/').slice(1).split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  const p = path.split('/').filter(Boolean);
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === '#/' + (p[0] || '') || (p[0] === 'user' && a.dataset.nav === '#/tree') || (p[0] === 'review' && a.dataset.nav === '#/reviews')));
  const main = $('#main'); main._live = null; main._refresh = null; main.dataset.view = '';
  main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
  const v = { reviews: viewReviews, review: viewReview, 'reviews-report': viewReviewsReport, health: viewHealth, 'health-match': viewHealthMatch, region: viewRegion, inbox: viewInbox, '': viewDash, tree: viewTree, user: viewUser, reports: viewReports, live: viewLive, mapping: viewMapping, sports: viewSports, compliance: viewCompliance, audit: viewAudit, settings: viewSettings, demo: viewDemo, ticket: viewTicket }[p[0] || ''] || viewDash;
  Promise.resolve(v(q, p[1])).then(restoreAfterReturn).catch((e) => { main.innerHTML = `<div class="card"><b class="bad">${esc(e.message)}</b></div>`; });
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
    const tc = S.me.user.role === 'agent' ? '' : await tifoCard();
    main.innerHTML = `<div class="page-h"><h1>לוח בקרה</h1><span class="grow"></span><span class="chip ${S.me.mode === 'demo' ? 'warn' : 'ok'}">${S.me.mode === 'demo' ? 'סביבת הדגמה' : 'כסף אמיתי'}</span></div>
      ${tc}${feedCards(f)}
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
      <div class="row"><h3 class="grow" style="margin:0">${FEED_HE[x.feed]}</h3><span class="chip">${esc(x.provider === 'demo' ? 'ספק הדגמה' : x.provider === 'tifo' ? 'TifoSports' : 'Sportradar')}</span></div>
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
          <td class="act-cell"><a class="btn sm" href="#/user/${r.id}">פרטים</a>${enterBtn(r)}</td></tr>`).join('') || `<tr><td colspan="12" class="empty">אין עדיין ${esc(d.child_role_he || 'משתמשים')}</td></tr>`}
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
  main.innerHTML = `<div class="page-h"><h1>${esc(u.display_name || u.username)}</h1><span class="chip">${esc(u.role_he)}</span><span class="chip ${u.status === 'active' ? 'ok' : 'bad'}">${u.status === 'active' ? 'פעיל' : 'מושעה'}</span><span class="grow"></span>${Number(u.id) !== Number(S.me.user.id) ? enterBtn(u).replace('enter-btn"', 'enter-btn" style="min-width:auto"').replace(ENTER_ICON, `${ENTER_ICON} כניסה לחשבון`) : ''}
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
  setTimeout(async () => {
    for (const sel of $$('[data-evsel]')) {
      const evs = await api(`/admin-api/selections/${sel.dataset.evsel}/events`).catch(() => []);
      sel.innerHTML = evs.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join('') + '<option value="">ללא אירוע מסוים</option>';
    }
    $$('[data-openrv]').forEach((b) => b.onclick = async () => {
      const ev = $(`[data-evsel="${b.dataset.openrv}"]`).value;
      try { const r = await api('/admin-api/reviews', { method: 'POST', body: { selection_id: Number(b.dataset.openrv), event_id: ev ? Number(ev) : null, note: S.me.user.role === 'agent' ? 'נפתח על ידי הסוכן בשם השחקן' : 'נפתח ביוזמת הנהלה' } }); location.hash = `#/review/${r.review.id}`; }
      catch (e) { toast(esc(e.message), 'bad'); }
    });
  }, 0);
  main.innerHTML = `<div class="page-h"><h1>טופס <span class="num">${esc(t.ref)}</span></h1><span class="chip">${esc(t.status_he)}</span><span class="grow"></span><a class="btn sm" href="#/user/${t.user_id}">לשחקן ${esc(t.username)}</a></div>
    <div class="grid2"><section class="card"><div class="kv"><span>נוצר</span><span>${fmtDateTime(t.created_at)} <span class="tiny dim">${fmtTimeS(t.created_at)}</span></span><span>סוג</span><span>${t.kind === 'combo' ? 'משולב' : 'יחיד'}${t.is_live ? ' · לייב' : ''}</span><span>יחס מאושר</span><span class="num">${Number(t.total_odds).toFixed(3)}</span><span>סכום</span><span>${money(t.stake)}</span><span>החזר אפשרי</span><span>${money(t.potential_return)}</span><span>שולם</span><span>${money(t.payout)}</span><span>הוכרע</span><span>${t.settled_at ? fmtDateTime(t.settled_at) : '—'}</span></div></section>
    <section class="card"><h3>בחירות (ביחסים שאושרו)</h3>${t.selections.map((s) => `<div style="border-bottom:1px solid var(--line);padding:6px 0"><b>${esc(s.match)}</b> <span class="tiny dim">${esc(s.league)}</span><br>${esc(s.market)} · ${esc(s.outcome)} · נבחר <span class="num">${fmtOdds(s.odds_seen ?? s.odds)}</span> · אושר <b class="num">${fmtOdds(s.odds)}</b> · <span class="${s.result === 'won' ? 'ok' : s.result === 'lost' ? 'bad' : 'muted'}">${esc(s.result_he)}</span>${s.void_override ? ' <span class="chip warn">נפסלה בבדיקה</span>' : ''}
      <div class="row wrap" style="margin-top:4px"><select data-evsel="${s.id}" style="width:auto;min-height:36px"></select><button class="btn sm" data-openrv="${s.id}">${S.me.user.role === 'agent' ? 'פתח בקשה בשם השחקן' : 'פתח בדיקת זמנים'}</button></div></div>`).join('')}</section></div>
    <div class="kv small" style="margin-top:8px"><span>נקלט בשרת (UTC)</span><span class="num">${esc(t.received_at || '')}</span><span>אושר (UTC)</span><span class="num">${esc(t.accepted_at || '')}</span><span>תקנון</span><span>${esc(t.terms_version || '')}</span>${t.eff_total_odds ? `<span>יחס מחושב מחדש</span><span class="num">${Number(t.eff_total_odds).toFixed(3)} · החזר ${money(t.eff_potential_return)}</span>` : ''}</div>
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

// ===================== בדיקת זמנים =====================
const TZ = 'Asia/Jerusalem'; // תצוגה לפי שעון ישראל; הזמנים נשמרים ב-UTC
const STATUS_CLS = { received: 'bad', in_review: 'info', awaiting_data: 'warn', escalated: 'warn', decided: 'ok', appealed: 'bad', closed: '' };
const VERDICT_CLS = { WITHIN: 'warn', AFTER_STALE: 'warn', OUTSIDE: 'ok', AFTER_VALID: 'ok', NO_DATA: 'bad', NOT_RELEVANT: 'ok', EVENT_CANCELLED: 'info', NO_EVENT: 'info' };
function tLocal(iso, prec = 'ms') {
  if (!iso) return '<span class="muted">אין זמן מדויק</span>';
  const d = new Date(iso);
  const loc = d.toLocaleString('he-IL', { timeZone: TZ, hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + (prec === 'ms' ? '.' + String(d.getMilliseconds()).padStart(3, '0') : '');
  return `<span class="num">${loc}</span> <span class="tiny dim">(שעון ישראל)</span><br><span class="tiny dim num">${esc(d.toISOString())} UTC</span>`;
}

async function viewReviews(q) {
  const main = $('#main'); main.dataset.view = 'reviews';
  const F = [['ticket', 'מספר טופס'], ['ref', 'מספר פנייה'], ['player', 'שחקן'], ['agent', 'סוכן'], ['admin', 'אדמין'], ['match', 'משחק'], ['league', 'ליגה']];
  const draw = async () => {
    const list = await api('/admin-api/reviews?' + new URLSearchParams(Object.entries(q).filter(([, v]) => v)));
    main.innerHTML = `<div class="page-h"><h1>בדיקת זמנים</h1><span class="grow"></span><span class="small muted">כלל 25 השניות · אפשר לפתוח בדיקה גם מתוך טופס</span></div>
      <form id="rf" class="card row wrap" style="margin-bottom:12px">${F.map(([k, l]) => `<input name="${k}" placeholder="${l}" value="${esc(q[k] || '')}" style="flex:1;min-width:130px">`).join('')}
        <input type="date" name="from" value="${esc(q.from || '')}" style="width:auto"><input type="date" name="to" value="${esc(q.to || '')}" style="width:auto">
        <select name="status" style="width:auto"><option value="">כל הסטטוסים</option>${Object.entries({ received: 'התקבלה', in_review: 'בבדיקה', awaiting_data: 'ממתינה לאימות', escalated: 'הועברה לראשי', decided: 'הוכרעה', appealed: 'ערעור', closed: 'נסגרה' }).map(([k, v]) => `<option value="${k}" ${q.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="btn sm primary">חיפוש</button></form>
      <div class="tbl-wrap"><table><thead><tr><th>פנייה</th><th>סטטוס</th><th>טופס</th><th>שחקן / סוכן / אדמין</th><th>משחק · בחירה</th><th>אירוע</th><th>נפתחה</th><th>החלטה</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td><a href="#/review/${r.id}"><b class="num">${esc(r.ref)}</b></a>${r.parent_id ? ' <span class="chip bad">ערעור</span>' : ''}${r.reopened ? ' <span class="chip warn">נפתחה מחדש</span>' : ''}</td><td><span class="chip ${STATUS_CLS[r.status]}">${esc(r.status_he)}</span></td><td class="num">${esc(r.ticket_ref)}</td>
        <td>${esc(r.player)}<br><span class="tiny dim">${esc(r.agent || '')} · ${esc(r.admin || '')}</span></td><td>${esc(r.match)}<br><span class="tiny dim">${esc(r.label_he)} · ${esc(r.league)}</span></td><td class="small">${esc(r.event_text || '—')}</td><td class="small">${fmtDateTime(r.created_at)}<br><span class="tiny dim">${esc({ player: 'שחקן', agent: 'סוכן בשם שחקן', admin: 'הנהלה' }[r.source])}</span></td><td class="small">${esc(r.decision_he || '')}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">אין פניות</td></tr>'}</tbody></table></div>`;
    $('#rf').onsubmit = (e) => { e.preventDefault(); setQ('#/reviews', Object.fromEntries(new FormData(e.target))); };
  };
  main._refresh = draw;
  await draw();
}

async function viewReview(q, id) {
  const main = $('#main'); main.dataset.view = 'review';
  const draw = async () => {
    const r = await api(`/admin-api/reviews/${id}`);
    if (r.view !== 'staff') {
      main.innerHTML = `<div class="page-h"><h1>פנייה <span class="num">${esc(r.ref)}</span></h1><span class="chip ${STATUS_CLS[r.status]}">${esc(r.status_he)}</span></div>
        <section class="card stack"><div class="small muted">טופס ${esc(r.ticket_ref)} · ${esc(r.match)} · שחקן ${esc(r.player_name)} · הוגשה על ידי ${esc(r.opened_by_name)}</div>
        ${r.decision ? `<div><b>${esc(r.decision_he)}</b> — ${esc(r.decision_reason)} · ${money(r.money_delta, { sign: true })}</div>` : '<div class="muted">בטיפול ההנהלה</div>'}
        ${r.log.map((l) => `<div class="small">${fmtDateTime(l.at)} · ${esc(l.message_he || l.action)}</div>`).join('')}
        ${r.can_appeal ? `<textarea id="apn" rows="2" placeholder="נימוק הערעור בשם השחקן"></textarea><button class="btn gold" id="apb">הגשת ערעור בשם השחקן</button>` : ''}</section>`;
      $('#apb')?.addEventListener('click', async () => { try { await api(`/admin-api/reviews/${r.id}/appeal`, { method: 'POST', body: { note: $('#apn').value } }); toast('הערעור הוגש', 'ok'); draw(); } catch (e) { toast(esc(e.message), 'bad'); } });
      return;
    }
    const a = r.analysis || {};
    const decided = ['decided', 'closed'].includes(r.status);
    main.innerHTML = `${a.demo ? '<div class="demo-ribbon" style="border-radius:10px;margin-bottom:8px">נתוני הדגמה — לא משחק חי</div>' : ''}
      <div class="page-h"><h1>בדיקה <span class="num">${esc(r.ref)}</span></h1><span class="chip ${STATUS_CLS[r.status]}">${esc(r.status_he)}</span>${r.parent ? `<span class="chip bad">ערעור על <a href="#/review/${r.parent.id}">${esc(r.parent.ref)}</a></span>` : ''}${r.reopened ? `<span class="chip warn">נפתחה מחדש: ${esc(r.reopen_reason || '')}</span>` : ''}<span class="grow"></span>
        <a class="btn sm" href="/admin-api/reviews/${r.id}/print" target="_blank" rel="noopener">⬇ PDF</a><a class="btn sm" href="#/ticket/${r.ticket_id}">לטופס</a></div>
      <section class="card verdict ${VERDICT_CLS[a.verdict] || ''}" style="margin-bottom:12px"><div class="big-answer">${esc(a.headline || '')}</div>
        <div class="row wrap" style="margin-top:8px"><span class="chip ${VERDICT_CLS[a.verdict]}">${esc(a.verdict_he || '')}</span>${a.delta_ms != null ? `<span class="chip">הפרש מדויק: <span class="num">${(a.delta_ms / 1000).toFixed(a.event?.precision === 'ms' ? 3 : 0)}</span> שנ׳</span>` : ''}<span class="chip">חלון ${(a.window_ms || 25000) / 1000} שנ׳ · תקנון ${esc(a.terms_version || '')}</span>${a.threshold_crossing ? '<span class="chip bad">טווח אי־ודאות חוצה את הסף</span>' : ''}${a.ticket?.queue_ms != null ? `<span class="chip">זמן בתור עד האישור: <span class="num">${(a.ticket.queue_ms / 1000).toFixed(3)}</span> שנ׳</span>` : ''}</div>
        <ul class="small">${(a.reasons || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></section>
      <section class="card small" style="margin-bottom:12px"><h3>ארבעת הזמנים <span class="tiny dim">(שעון ישראל, כולל שניות · נשמר ב-UTC)</span></h3>
        <div class="tbl-wrap"><table><tbody>
          <tr><td style="width:280px">בקשת ההימור נקלטה בשרת</td><td>${tLocal(a.ticket?.received_at)}</td></tr>
          <tr><td>ההימור אושר</td><td>${tLocal(a.ticket?.accepted_at)}</td></tr>
          <tr><td>הודעת הספק על האירוע נשלחה</td><td>${a.event ? tLocal(a.event.sent_at) : '—'}</td></tr>
          <tr><td>הודעת הספק הגיעה לשרת</td><td>${a.event ? tLocal(a.event.received_at) : '—'}</td></tr>
          <tr><td><b>שעת האירוע במגרש (מאומתת)</b></td><td>${a.event?.occurred_at ? tLocal(a.event.occurred_at, a.event.precision) : '<b class="bad">אין זמן אירוע מאומת — נדרשת בדיקה ידנית</b>'}</td></tr>
          ${a.before_after ? `<tr><td>ההימור התקבל</td><td><b>${a.before_after === 'before' ? 'לפני' : 'אחרי'} האירוע</b> · ${(Math.abs(a.delta_ms) / 1000).toFixed(3)} שנ׳ · ${a.verdict === 'WITHIN' ? '<span class="chip warn">בתוך חלון 25 השניות</span>' : a.verdict === 'OUTSIDE' ? '<span class="chip ok">מחוץ לחלון</span>' : ''}</td></tr>` : ''}
        </tbody></table></div></section>
      <div class="grid3">
        <section class="card small"><h3>הטופס</h3><div class="kv"><span>טופס</span><span class="num">${esc(a.ticket?.ref)}</span><span>שחקן</span><span>${esc(r.player_name)}</span><span>הוגש על ידי</span><span>${esc(r.opened_by_name)} (${esc({ player: 'שחקן', agent: 'סוכן בשם השחקן', admin: 'הנהלה' }[r.source])})</span>
          <span>בחירה</span><span>${esc(a.selection?.label)}</span><span>יחס שנבחר</span><span class="num">${fmtOdds(a.selection?.odds_seen ?? a.selection?.odds_accepted)}</span><span>יחס שאושר</span><span class="num">${fmtOdds(a.selection?.odds_accepted)} (גרסה ${a.selection?.odds_version})</span><span>גרסת שוק</span><span class="num">${a.selection?.market_version ?? '—'}</span><span>ניסיונות שליחה</span><span>${a.ticket?.attempts ?? 1}</span></div>${r.note ? `<p>הערת המגיש: ${esc(r.note)}</p>` : ''}</section>
        <section class="card small"><h3>האירוע</h3>${a.event ? `<div class="kv"><span>אירוע</span><span>${esc(a.event.label)}${a.event.minute != null ? `, דקה ${a.event.minute}` : ''}</span><span>מקור מוסמך</span><span>${esc(a.event.source_he)}</span><span>שדה הזמן</span><span class="mono">${esc(a.event.time_field || '—')}</span><span>דיוק</span><span>${esc(a.event.precision_he)}${a.event.uncertainty_ms ? ` · ±${a.event.uncertainty_ms / 1000} שנ׳` : ''}</span><span>VAR</span><span>${esc({ checking: 'בבדיקה', confirmed: 'אושר', overturned: 'נפסל' }[a.event.var_state] || '—')}</span>${a.event.conflict ? `<span>סתירה</span><span class="bad">${esc(a.event.conflict.source)}: ${esc(a.event.conflict.occurred_at || 'ללא זמן')}</span>` : ''}</div>` : '<div class="muted">לא נבחר אירוע</div>'}
          ${r.events?.length ? `<label style="margin-top:6px">אירוע אחר במשחק</label><select id="otherEv">${r.events.map((e) => `<option value="${e.id}" ${e.id === r.event_id ? 'selected' : ''}>${esc(e.label)}</option>`).join('')}</select><button class="btn sm" id="otherEvBtn" style="margin-top:4px">פתח בדיקה לאירוע הזה</button>` : ''}</section>
        <section class="card small"><h3>הסמכות לתחרות</h3>${a.authority ? `<div class="kv"><span>יחסים</span><span>${esc(a.authority.odds)}</span><span>אימות אירוע</span><span>${esc(a.authority.event)}</span><span>שדה זמן</span><span class="mono">${esc(a.authority.time_field)}</span><span>נתונים רשמיים</span><span>${a.authority.official ? 'כן' : 'לא'}</span><span>זכויות אומתו</span><span>${a.authority.rights_verified ? 'כן' : 'לא'}</span></div>` : '—'}
          <p class="tiny muted">שעון הטלפון של השחקן, שעון השידור וזמן הגעת התראה אינם ראיה לזמן האירוע במגרש.</p></section>
      </div>
      <section class="card" style="margin-top:12px"><h3>ציר זמן <span class="tiny dim">(שעון ישראל · נשמר ב-UTC)</span></h3>
        <div class="tbl-wrap"><table><thead><tr><th style="width:240px">זמן</th><th>מה קרה</th></tr></thead><tbody>${(a.timeline || []).map((x) => `<tr class="tl-${x.kind}"><td>${tLocal(x.at, ['event'].includes(x.kind) ? a.event?.precision : 'ms')}</td><td>${x.authoritative ? '<b>' : ''}${esc(x.text)}${x.authoritative ? '</b>' : ''}</td></tr>`).join('')}</tbody></table></div></section>
      ${r.recommendation ? `<div class="card" style="margin-top:12px"><b>המלצת ${esc(r.recommended_by_name)}:</b> ${r.recommendation === 'void' ? 'לפסול' : 'להשאיר בתוקף'} — ${esc(r.recommendation_reason)}</div>` : ''}
      ${decided ? `<div class="card" style="margin-top:12px"><b>${esc(r.decision_he)}</b> — ${esc(r.decision_reason)}<br><span class="small muted">הוכרע על ידי ${esc(r.decided_by_name)} (${esc(r.decision_level)}) · ${fmtDateTime(r.decided_at)} · השפעה כספית ${money(r.money_delta, { sign: true })}</span></div>` : `
      <section class="card stack" style="margin-top:12px"><h3>פעולות</h3>
        <textarea id="reason" rows="2" placeholder="נימוק (חובה להחלטה ולהמלצה) — יימסר לשחקן"></textarea>
        <div class="row wrap">
          ${r.permissions.decide ? `<button class="btn primary" data-dec="keep">השאר את ההימור בתוקף</button><button class="btn danger" data-dec="void" ${a.can_void ? '' : 'disabled title="פסילה מכוח כלל הזמן חסומה"'}>פסול את הבחירה</button><button class="btn" data-dec="no_data">אין די נתונים — השאר בתוקף</button>` : ''}
          <button class="btn" data-act="request_data">בקש אימות נוסף</button>
          ${S.me.user.role !== 'owner' ? `<button class="btn" data-rec="keep">המלץ: להשאיר</button><button class="btn" data-rec="void" ${a.can_void ? '' : 'disabled'}>המלץ: לפסול</button><button class="btn gold" data-act="escalate">העבר לאדמין הראשי</button>` : ''}
        </div>${!a.can_void ? '<div class="small warn">פסילה מכוח כלל 25 השניות חסומה בבדיקה הזו לכל דרגות הניהול.</div>' : ''}</section>`}
      <section class="card" style="margin-top:12px"><h3>יומן הפנייה</h3>${r.log.map((l) => `<div class="small" style="border-bottom:1px solid var(--line);padding:4px 0">${fmtDateTime(l.at)} · <b>${esc(l.actor_name)}</b> (${esc(l.actor_role)}) · ${esc(l.action)} ${l.message_he ? `· <span class="muted">לשחקן: ${esc(l.message_he)}</span>` : ''} <span class="tiny dim mono">${esc(JSON.stringify(l.data)).slice(0, 200)}</span></div>`).join('')}</section>`;
    const reason = () => $('#reason').value.trim();
    $$('[data-act]').forEach((b) => b.onclick = async () => { try { await api(`/admin-api/reviews/${r.id}/action`, { method: 'POST', body: { action: b.dataset.act, reason: reason(), version: r.version } }); toast('עודכן', 'ok'); draw(); } catch (e) { toast(esc(e.message), 'bad'); draw(); } });
    $$('[data-rec]').forEach((b) => b.onclick = async () => { try { await api(`/admin-api/reviews/${r.id}/action`, { method: 'POST', body: { action: 'recommend', recommendation: b.dataset.rec, reason: reason(), version: r.version } }); toast('ההמלצה הועברה לאדמין הראשי', 'ok'); draw(); } catch (e) { toast(esc(e.message), 'bad'); draw(); } });
    $$('[data-dec]').forEach((b) => b.onclick = () => confirmDecision(r, b.dataset.dec, reason(), draw));
    $('#otherEvBtn')?.addEventListener('click', async () => { try { const n = await api('/admin-api/reviews', { method: 'POST', body: { selection_id: r.selection_id, event_id: Number($('#otherEv').value), note: 'נפתח מתוך בדיקה קיימת' } }); location.hash = `#/review/${n.review.id}`; } catch (e) { toast(esc(e.message), 'bad'); } });
  };
  main._refresh = (m) => { if (!m || Number(m.review_id) === Number(id)) draw(); };
  await draw();
}

async function confirmDecision(r, decision, reason, done) {
  if (reason.length < 5) { toast('נדרש נימוק להחלטה', 'bad'); $('#reason').focus(); return; }
  const p = await api(`/admin-api/reviews/${r.id}/preview?decision=${decision}`);
  const DH = { keep: 'השאר את ההימור בתוקף', void: 'פסול את הבחירה', no_data: 'אין די נתונים — השאר בתוקף' };
  $('#drawer').innerHTML = `<div class="sheet-backdrop" id="bd"></div><div class="drawer stack"><h2>אישור: ${DH[decision]}</h2>
    <div class="notice ${p.delta ? 'warn' : 'ok'}" style="padding:10px;border-radius:10px">${p.delta ? `שינוי ביתרת השחקן: <b>${money(p.delta, { sign: true })}</b> (${money(p.balance_before)} ← ${money(p.balance_after)})` : 'אין שינוי ביתרה'}</div>
    <div class="tbl-wrap"><table><thead><tr><th></th><th>לפני</th><th>אחרי</th></tr></thead><tbody>
      <tr><td>סטטוס הטופס</td><td>${esc(p.before.status_he)}</td><td>${esc(p.after.status_he)}</td></tr>
      <tr><td>יחס כולל</td><td class="num">${Number(p.before.total_odds).toFixed(3)}</td><td class="num">${Number(p.after.total_odds).toFixed(3)}</td></tr>
      <tr><td>החזר אפשרי</td><td>${money(p.before.potential_return)}</td><td>${money(p.after.potential_return)}</td></tr>
      <tr><td>שולם</td><td>${money(p.before.payout)}</td><td>${money(p.after.payout)}</td></tr></tbody></table></div>
    <h3>בחירות בטופס ${p.kind === 'combo' ? '(משולב)' : ''}</h3>${p.selections.map((x) => `<div class="small">${x.affected ? '➤ ' : ''}${esc(x.label)} · <span class="num">${fmtOdds(x.odds)}</span> · ${esc(x.result || 'ממתין')}${x.affected ? ' <b>(הבחירה הנבדקת)</b>' : ' (ללא שינוי)'}</div>`).join('')}
    <div class="small"><b>נימוק:</b> ${esc(reason)}</div>
    <div class="row"><button class="btn primary" id="okDec">אישור סופי</button><button class="btn" id="noDec">ביטול</button></div></div>`;
  const close = () => { $('#drawer').innerHTML = ''; };
  $('#bd').onclick = close; $('#noDec').onclick = close;
  $('#okDec').onclick = async () => {
    $('#okDec').disabled = true;
    try { const res = await api(`/admin-api/reviews/${r.id}/decide`, { method: 'POST', body: { decision, reason, version: r.version } }); toast(`ההחלטה נשמרה${res.money?.delta ? ` · ${moneyText(res.money.delta)}` : ''}`, 'ok'); }
    catch (e) { toast(esc(e.message), 'bad'); }
    close(); done();
  };
}

async function viewReviewsReport(q) {
  const main = $('#main'); main.dataset.view = 'reviews-report';
  const group = q.group || 'league';
  const qp = new URLSearchParams(Object.entries({ ...q, group }).filter(([, v]) => v));
  const r = await api('/admin-api/reviews/report?' + qp);
  const GH = { league: 'ליגה', agent: 'סוכן', admin: 'אדמין', provider: 'ספק', day: 'תאריך' };
  main.innerHTML = `<div class="page-h"><h1>דוח בקשות בדיקה</h1><span class="grow"></span><a class="btn sm" href="/admin-api/reviews/report.xlsx?${qp}" download>⬇ Excel</a></div>
    <form id="rrf" class="card row wrap" style="margin-bottom:12px"><input type="date" name="from" value="${esc(q.from || '')}" style="width:auto"><input type="date" name="to" value="${esc(q.to || '')}" style="width:auto">
      <input name="agent" placeholder="סוכן" value="${esc(q.agent || '')}" style="width:130px"><input name="admin" placeholder="אדמין" value="${esc(q.admin || '')}" style="width:130px"><input name="league" placeholder="ליגה" value="${esc(q.league || '')}" style="width:130px">
      <select name="group" style="width:auto">${Object.entries(GH).map(([k, v]) => `<option value="${k}" ${k === group ? 'selected' : ''}>לפי ${v}</option>`).join('')}</select><button class="btn sm primary">הצג</button></form>
    <div class="tbl-wrap"><table><thead><tr><th>${GH[group]}</th><th class="n">בקשות</th><th class="n">נשארו בתוקף</th><th class="n">נפסלו</th><th class="n">ללא ראיה מספקת</th><th class="n">פתוחות</th><th class="n">ערעורים</th><th class="n">זיכויים</th><th class="n">השפעה כספית</th></tr></thead><tbody>
      ${r.rows.map((x) => `<tr><td>${esc(x.key)}</td><td class="n"><a class="drill" href="#/reviews?${new URLSearchParams({ ...(group === 'league' ? { league: x.key } : group === 'agent' ? { agent: x.key } : group === 'admin' ? { admin: x.key } : {}) })}">${x.total}</a></td><td class="n">${x.kept}</td><td class="n">${x.voided}</td><td class="n">${x.no_data}</td><td class="n">${x.open}</td><td class="n">${x.appeals}</td><td class="n">${x.credits}</td><td class="n">${money(x.money)}</td></tr>`).join('') || '<tr><td colspan="9" class="empty">אין בקשות בתקופה</td></tr>'}
      <tr class="total"><td>סה״כ</td><td class="n">${r.total.total || 0}</td><td class="n">${r.total.kept || 0}</td><td class="n">${r.total.voided || 0}</td><td class="n">${r.total.no_data || 0}</td><td class="n">${r.total.open || 0}</td><td class="n">${r.total.appeals || 0}</td><td class="n">${r.total.credits || 0}</td><td class="n">${money(r.total.money)}</td></tr></tbody></table></div>`;
  $('#rrf').onsubmit = (e) => { e.preventDefault(); setQ('#/reviews-report', Object.fromEntries(new FormData(e.target))); };
}

// חיווי ספק הנתונים TifoSports — מצב החיבור, עדכון אחרון, לייב, סיום הניסיון
const CONN_HE = { not_started: 'לא הופעל', awaiting_activation: 'ממתין ללחיצה על ״התחל חיבור״', starting: 'מתחבר…', subscribed: 'מחובר לערוץ', disconnected: 'מנותק — מתחבר מחדש' };
async function tifoCard() {
  let p; try { p = await api('/admin-api/provider'); } catch { return ''; }
  if (!p.active) return '';
  if (!p.activation) {
    return `<section class="card feed-card delayed" style="margin-bottom:12px"><h3>ספק הנתונים · TifoSports</h3>
      <div class="state warn">${p.key_set ? 'מוכן להפעלה' : 'חסר מפתח בשרת'}</div>
      <div class="notice warn" style="margin:8px 0"><b>שימו לב:</b> הלחיצה על ״התחל חיבור״ שולחת את הקריאה הראשונה לספק — <b>והיא מתחילה את 14 ימי הניסיון</b>. עד הלחיצה האתר לא פונה לספק בכלל.
        לפני הלחיצה ודאו: (1) המפתח נשמר בשרת, (2) כתובת ה-IP של השער הוזנה בלוח של TifoSports, (3) כדאי להתחיל לפני סוף שבוע עמוס כדי לבדוק משחקים חיים.</div>
      ${S.me.user.role === 'owner' && p.key_set ? `<label class="row" style="color:var(--text)"><input type="checkbox" id="tfOk"> הבנתי שהחיבור הראשון מתחיל את 14 ימי הניסיון</label><button class="btn primary" id="tfGo" style="margin-top:8px">התחל חיבור</button>` : '<div class="small muted">רק האדמין הראשי יכול להפעיל, ורק אחרי שהמפתח נשמר בשרת.</div>'}
    </section>`;
  }
  const ok = p.connection === 'subscribed' && p.feed_status === 'up' && !p.recovering && p.feeds.every((f) => f.state === 'up');
  const cls = ok ? 'up' : p.recovering || p.feed_status === 'stale' ? 'delayed' : 'down';
  const stateTxt = !p.key_set ? 'חסר מפתח בשרת (TIFOSPORTS_API_KEY)' : p.recovering ? 'משלים נתונים (שחזור)…' : p.feed_status === 'stale' ? 'הספק מדווח עיכוב — לייב מושהה' : p.feed_status === 'down' ? 'הפיד למטה — הכול מושהה' : ok ? 'תקין' : (CONN_HE[p.connection] || p.connection);
  const err = p.last_error ? `<div class="notice bad small" style="margin-top:8px">${esc(p.last_error.code)}: ${esc(p.last_error.message)} <span class="tiny">(${fmtTimeS(p.last_error.at)})</span></div>` : '';
  return `<section class="card feed-card ${cls}" style="margin-bottom:12px"><div class="row wrap"><h3 class="grow" style="margin:0">ספק הנתונים · TifoSports</h3>
      <span class="chip ${p.account_state === 'trial' ? 'warn' : p.account_state === 'stopped' ? 'bad' : 'ok'}">${esc({ trial: 'תקופת ניסיון', pro: 'מנוי בתשלום', grace: 'ימי חסד', stopped: 'המפתח הופסק' }[p.account_state] || 'מצב חשבון לא ידוע')}</span></div>
    <div class="state ${ok ? 'ok' : cls === 'delayed' ? 'warn' : 'bad'}">${esc(stateTxt)}</div>
    <div class="kv small" style="margin-top:6px">
      <span>חיבור</span><span>${esc(CONN_HE[p.connection] || p.connection)}${p.gateway ? ' · דרך שער IP קבוע' : ''}</span>
      <span>עדכון אחרון</span><span class="num">${p.last_message_at || p.last_update ? fmtTimeS(p.last_message_at || p.last_update) : '—'}</span>
      <span>משחקים בלייב</span><span><b>${p.live}</b>${p.live_no_coverage ? ` · ${p.live_no_coverage} בלי כיסוי לייב` : ''} · ${p.upcoming} לפני המשחק</span>
      <span>סיום הניסיון</span><span>${p.trial_ends_at ? `${fmtDateTime(p.trial_ends_at)} · נותרו ${p.trial_days_left} ימים` : 'יתחיל בקריאה הראשונה לספק'}</span>
      ${p.ends_at ? `<span>מנוי עד</span><span>${fmtDateTime(p.ends_at)}</span>` : ''}
      <span>IP מורשה אצל הספק</span><span class="num">${esc((p.allowed_ips || []).join(', ') || '—')}</span>
      <span>בדיקות טופס (24 ש׳)</span><span>${p.checks.n} · תקינות ${p.checks.ok} · חריגות זמן ${p.checks.timeouts}${p.checks.p95 != null ? ` · 95%: ${Math.round(p.checks.p95)}ms` : ''}</span>
      <span>הכרעות (24 ש׳)</span><span>${p.settlements.n} · תיקונים ${p.settlements.corrections} · חזרות ${p.settlements.withdrawn}</span>
    </div>${err}</section>`;
}

document.addEventListener('click', async (e) => {
  if (e.target?.id !== 'tfGo') return;
  if (!document.getElementById('tfOk')?.checked) { toast('יש לסמן שהבנת שהחיבור הראשון מתחיל את תקופת הניסיון', 'bad'); return; }
  try { await api('/admin-api/provider/activate', { method: 'POST', body: { confirm: true } }); toast('החיבור הופעל — שירות הקליטה מתחבר לספק (עד חצי דקה)', 'ok'); setTimeout(route, 1500); } catch (err) { toast(esc(err.message), 'bad'); }
});

async function viewHealth() {
  const main = $('#main'); main.dataset.view = 'health';
  const draw = async () => {
    const h = await api('/admin-api/health');
    const ms = (v) => (v == null ? '—' : `${Math.round(v)}ms`);
    main.innerHTML = `${h.demo ? '<div class="demo-ribbon" style="border-radius:10px;margin-bottom:8px">החיבורים כרגע: ספק הדגמה — הנתונים אינם ממשחק חי</div>' : ''}
      <div class="page-h"><h1>מצב נתוני לייב</h1></div>
      ${await tifoCard()}
      <div class="grid2">${h.feeds.map((f) => `<section class="card feed-card ${f.state}"><h3>${FEED_HE[f.feed]}</h3><div class="state ${STATE_CLS[f.state]}">${STATE_HE[f.state]}</div><div class="small muted">ספק: ${esc(f.provider)} · הודעה אחרונה ${f.last_msg_at ? fmtTimeS(f.last_msg_at) : '—'}</div>${f.note ? `<div class="small">${esc(f.note)}</div>` : ''}</section>`).join('')}</div>
      <section class="card" style="margin-top:12px"><h3>לפי ספק וליגה (24 שעות)</h3><div class="tbl-wrap"><table><thead><tr><th>ספק</th><th>ליגה</th><th class="n">אירועים</th><th class="n">זמן מאומת</th><th class="n">עיכוב חציון</th><th class="n">95%</th><th class="n">99%</th><th class="n">חסרים</th><th class="n">סתירות</th><th class="n">תיקונים</th><th>עדכון אחרון</th></tr></thead><tbody>
        ${h.leagues.map((l) => `<tr><td>${esc(l.provider_he)}</td><td>${esc(l.league || '—')}</td><td class="n">${l.events}</td><td class="n">${l.verified_rate == null ? '—' : Math.round(l.verified_rate * 100) + '%'}</td><td class="n">${ms(l.p50)}</td><td class="n">${ms(l.p95)}</td><td class="n">${ms(l.p99)}</td><td class="n">${l.gaps}</td><td class="n">${l.conflicts}</td><td class="n">${l.corrections}</td><td class="small">${l.last_ld ? fmtTimeS(l.last_ld) : l.last_at ? fmtTimeS(l.last_at) : '—'}</td></tr>`).join('') || '<tr><td colspan="11" class="empty">אין עדיין מדידות</td></tr>'}</tbody></table></div>
        <p class="tiny muted">עיכוב = מזמן ההתרחשות לפי הספק ועד הקליטה באתר. ״זמן מאומת״ = שיעור האירועים עם זמן התרחשות מדויק (לא דקה בלבד).</p></section>
      <section class="card" style="margin-top:12px"><h3>משחקים בלייב</h3><div class="tbl-wrap"><table><thead><tr><th>משחק</th><th>סנכרון</th><th class="n">שווקים מושהים</th><th>עדכון אחרון</th></tr></thead><tbody>${h.liveMatches.map((m) => `<tr><td><a href="#/health-match/${m.id}">${esc(m.home_he)} – ${esc(m.away_he)}</a><br><span class="tiny dim">${esc(m.league)}</span></td><td>${esc(m.sync_state)}</td><td class="n">${m.suspended}/${m.markets}</td><td class="small">${m.ld_updated_at ? fmtTimeS(m.ld_updated_at) : '—'}</td></tr>`).join('')}</tbody></table></div></section>
      <div class="grid2" style="margin-top:12px"><section class="card"><h3>ניתוקים והתאוששות</h3>${h.incidents.map((i) => `<div class="small">${FEED_HE[i.feed]} · ${esc(STATE_HE[i.kind] || i.kind)} · ${fmtDateTime(i.started_at)} · משך ${ms(i.duration_ms)} · השלמה ${i.recovered_msgs} / כפילויות ${i.duplicates} · ${i.affected} משחקים</div>`).join('') || '<div class="muted small">אין</div>'}</section>
        <section class="card"><h3>שעוני שרתים</h3>${h.clocks.map((c) => `<div class="small">${esc(c.host)} · סטייה מול שעון המסד: <b class="${Math.abs(c.skew_ms) > 100 ? 'bad' : 'ok'}">${Number(c.skew_ms).toFixed(1)}ms</b></div>`).join('') || '<div class="muted small">אין דגימות</div>'}<p class="tiny muted">זמן קליטת הטפסים נלקח משעון מסד הנתונים הראשי (מקור אחד). סטייה מעל 100ms מתריעה.</p></section></div>
      <section class="card" style="margin-top:12px"><h3>מקורות מוסמכים לכל תחרות</h3><div class="tbl-wrap"><table><thead><tr><th>ליגה</th><th>יחסים</th><th>אימות אירוע</th><th>שדה זמן</th><th>דיוק</th><th>רשמי</th><th>זכויות אומתו</th><th>מועמדים / הערות</th><th></th></tr></thead><tbody>
        ${h.sources.slice(0, 60).map((s) => `<tr><td>${esc(s.sport)} · ${esc(s.country_he)} · ${esc(s.league)}</td><td><select data-src="${s.league_id}" data-f="odds_provider">${['tifosports', 'sportradar_uof', 'demo'].map((x) => `<option ${x === s.odds_provider ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
          <td><select data-src="${s.league_id}" data-f="event_provider">${['tifosports', 'sportradar_ld', 'stats_perform', 'genius_sports', 'demo'].map((x) => `<option ${x === s.event_provider ? 'selected' : ''}>${x}</option>`).join('')}</select></td>
          <td><input data-src="${s.league_id}" data-f="time_field" value="${esc(s.time_field)}" style="width:130px;min-height:34px"></td><td>${esc(s.expected_precision)}</td>
          <td><input type="checkbox" data-src="${s.league_id}" data-f="official_data" ${s.official_data ? 'checked' : ''}></td><td><input type="checkbox" data-src="${s.league_id}" data-f="rights_verified" ${s.rights_verified ? 'checked' : ''}></td>
          <td class="tiny">${esc((s.candidates || []).join(', '))}${s.notes ? `<br>${esc(s.notes)}` : ''}</td><td><button class="btn sm" data-save-src="${s.league_id}">שמירה</button></td></tr>`).join('')}</tbody></table></div></section>`;
    $$('[data-save-src]').forEach((b) => b.onclick = async () => {
      const id = b.dataset.saveSrc; const body = {};
      $$(`[data-src="${id}"]`).forEach((el) => { body[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; });
      try { await api(`/admin-api/sources/${id}`, { method: 'PATCH', body }); toast('נשמר', 'ok'); } catch (e) { toast(esc(e.message), 'bad'); }
    });
  };
  main._refresh = draw;
  await draw();
}

async function viewHealthMatch(q, id) {
  const main = $('#main');
  const d = await api(`/admin-api/health/match/${id}`);
  const H = { bet_stop: 'עצירת ספק', score: 'שינוי תוצאה — ממתין ליחסים', feed: 'עיכוב חיבור', provider: 'ספק השהה', manual: 'סגור' };
  main.innerHTML = `<div class="page-h"><h1>${esc(d.match.home_he)} – ${esc(d.match.away_he)}</h1><span class="chip">${esc(d.match.sync_state)}</span><a class="btn sm" href="#/health">‹ חזרה</a></div>
    <section class="card"><h3>שווקים ומצב</h3>${d.markets.map((m) => `<div class="small">${esc(m.name_he)} · <b class="${m.status === 'active' ? 'ok' : 'warn'}">${esc(m.status)}</b> ${['bet_stop', 'score', 'feed', 'provider', 'manual'].filter((h) => m['hold_' + h]).map((h) => `<span class="chip warn">${H[h]}</span>`).join('')}</div>`).join('')}</section>
    <section class="card" style="margin-top:12px"><h3>היסטוריית השהיות</h3>${d.log.slice(0, 80).map((l) => `<div class="small">${fmtTimeS(l.at)} · ${esc(l.key)} · ${esc(l.status)} ${(l.holds || []).map((h) => H[h]).join(', ')}</div>`).join('')}</section>
    <section class="card" style="margin-top:12px"><h3>אירועים</h3>${d.events.map((e) => `<div class="small">${esc(e.text_he)} · התרחש ${e.occurred_at ? fmtTimeS(e.occurred_at) : 'לא ידוע'} (${esc(e.precision || '—')}, ${esc(e.source || '—')}) · נקלט ${fmtTimeS(e.received_at)}${e.cancelled ? ' · <b class="bad">נפסל</b>' : ''}${e.conflict ? ' · <b class="bad">סתירה</b>' : ''}</div>`).join('')}</section>`;
}

async function viewRegion() {
  const main = $('#main');
  const d = await api('/admin-api/region');
  main.innerHTML = `<div class="page-h"><h1>אזורים ותרגילים</h1></div>
    <section class="card stack"><div>השרת הזה פועל באזור: <b>${esc(d.this_region)}</b></div><div>האזור המוסמך לאשר טפסים ולעדכן יתרות: <b class="${d.authority.active_region === d.this_region ? 'ok' : 'warn'}">${esc(d.authority.active_region)}</b> · epoch ${d.authority.epoch} · ${fmtDateTime(d.authority.changed_at)} · ${esc(d.authority.changed_by || '')}</div>
      <div class="notice info" style="padding:8px;border-radius:10px">בכל רגע רק אזור אחד מוסמך. העברה לאזור הגיבוי נעשית אחרי שמסד הנתונים שם קודם לראשי (Aurora Global Database), ומונעת אישור כפול גם אם שני האזורים פעילים.</div>
      <form id="rgf" class="row wrap"><input name="active_region" placeholder="אזור יעד, למשל eu-west-1" style="flex:1"><input name="note" placeholder="סיבה" style="flex:1"><button class="btn danger">העבר סמכות</button></form></section>
    <section class="card" style="margin-top:12px"><h3>תרגילים</h3>${d.drills.map((x) => `<div class="small">${esc(x.kind)} · ${fmtDateTime(x.started_at)} · התאוששות ${x.recovery_ms != null ? x.recovery_ms + 'ms' : '—'} · <span class="mono">${esc(JSON.stringify(x.result || {})).slice(0, 300)}</span></div>`).join('') || '<div class="muted small">טרם תועדו תרגילים בסביבה הזו</div>'}</section>`;
  $('#rgf').onsubmit = async (e) => { e.preventDefault(); if (!confirm('להעביר את סמכות אישור הטפסים?')) return; try { await api('/admin-api/region', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); viewRegion(); } catch (er) { toast(esc(er.message), 'bad'); } };
}

async function viewInbox() {
  const main = $('#main');
  const d = await api('/admin-api/notifications');
  main.innerHTML = `<h1>התראות</h1>${d.items.map((n) => `<a class="card" style="display:block;margin-bottom:8px;color:inherit;${n.read_at ? 'opacity:.7' : ''}" href="${esc(n.link || '#/')}"><b>${esc(n.title_he)}</b><div class="small">${esc(n.body_he)}</div><div class="tiny dim">${fmtDateTime(n.at)}</div></a>`).join('') || '<div class="card empty">אין התראות</div>'}`;
  await api('/admin-api/notifications/read', { method: 'POST', body: {} }).catch(() => {});
  refreshCounts();
}

boot();

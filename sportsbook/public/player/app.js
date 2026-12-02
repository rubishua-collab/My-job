// אורבט — אתר השחקנים
import { esc, money, moneyText, fmtOdds, fmtTime, fmtTimeS, fmtDate, fmtDateTime, isoDay, flag, uid, api, toast, LOGO, LiveSocket } from './lib.js';
import { LEGAL } from './legal.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const isDesktop = () => matchMedia('(min-width: 1000px)').matches;

const ICON = {
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4M3.5 3.5a12 12 0 0 0 0 17M20.5 3.5a12 12 0 0 1 0 17"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  starOn: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6z"/><path d="M9 9h6M9 13h6"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M6 9l6 6 6-6"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
};
const SPORT_ICON = {
  soccer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7l4 3-1.5 4.5h-5L8 10z"/><path d="M12 3v4M16 10l4.5-1.5M14.5 14.5l2.5 4M9.5 14.5L7 18.5M8 10L3.5 8.5"/></svg>',
  basketball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3 3 3 9.8 0 12.8M18.4 5.6c-3 3-3 9.8 0 12.8"/></svg>',
  tennis: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M5.5 5.5c4 2.5 4 10.5 0 13M18.5 5.5c-4 2.5-4 10.5 0 13"/></svg>',
  football: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-35 12 12)"/><path d="M9 15l6-6M10 11l1 1M12 9l1 1M11 13l1 1"/></svg>',
  hockey: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><ellipse cx="12" cy="16" rx="7" ry="2.5"/><path d="M5 16v2c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-2M4 4l6 9M20 4l-6 9"/></svg>',
  baseball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M7 4.5c2 4.5 2 10.5 0 15M17 4.5c-2 4.5-2 10.5 0 15"/></svg>',
  handball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3.5 9h17M3.5 15h17M12 3c-3 4-3 14 0 18"/></svg>',
  boxing: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 4h7a4 4 0 0 1 4 4v4a3 3 0 0 1-3 3H9a4 4 0 0 1-4-4V6a2 2 0 0 1 2-2z"/><path d="M8 15v5h8v-5"/></svg>',
  ball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/></svg>',
};
const HOLD_HE = { bet_stop: 'השוק בהשהיה בעקבות אירוע במשחק', score: 'השוק בהשהיה בעקבות אירוע במשחק', feed: 'העדכון מתעכב', provider: 'מושהה על ידי הספק', manual: 'סגור', mapping: 'ממתין להתאמת מקורות נתונים' };

const S = {
  me: null, cfg: null, sports: [], fav: { match: new Set(), league: new Set() },
  matches: new Map(), detail: null, feeds: { live_data: { state: 'up' }, odds: { state: 'up' } },
  homeSport: sessionStorage.getItem('homeSport') || 'all', sel: new Set(JSON.parse(sessionStorage.getItem('selLeagues') || '[]')),
  openCountries: new Set(), mkIdx: 0, trend: new Map(), slipOpen: false, search: '', searchRes: null,
  slip: loadSlip(), sending: false, slipMsg: null,
};
function loadSlip() { try { return JSON.parse(localStorage.getItem('ob_slip')) || { items: [], stake: '', idem: null }; } catch { return { items: [], stake: '', idem: null }; } }
function saveSlip() { localStorage.setItem('ob_slip', JSON.stringify(S.slip)); }

let sock;

// ================= התחלה =================
async function boot() {
  S.cfg = await api('/api/config').catch(() => ({ mode: 'demo' }));
  // כניסה מתוך הניהול: קוד חד־פעמי בחלק ה־# של הכתובת (לא נשלח לשרת בכתובת ולא נשמר בהיסטוריה)
  const m = location.hash.match(/^#imp=([A-Za-z0-9_-]+)/);
  if (m) {
    history.replaceState(null, '', location.pathname + '#/');
    try { await api('/api/impersonate', { method: 'POST', body: { token: m[1] } }); }
    catch (e) { return renderLogin(e.message); }
  }
  try { S.me = await api('/api/me'); } catch { return renderLogin(); }
  await afterLogin();
}

async function afterLogin() {
  const [sports, favs] = await Promise.all([api('/api/sports'), api('/api/favorites')]);
  S.sports = sports;
  for (const f of favs) S.fav[f.kind].add(Number(f.ref_id));
  renderShell();
  sock = new LiveSocket({ device: /iPhone|iPad|Android/i.test(navigator.userAgent) ? 'mobile' : 'desktop', onMessage: onLive, onState: (s) => { if (s === 'unauthorized') location.reload(); } });
  window.addEventListener('hashchange', route);
  route();
}

function renderLogin(err = '') {
  app.innerHTML = `
  <div class="login"><div class="pitch"></div>
    <form class="box stack" id="lf" autocomplete="on">
      <div class="logo">${LOGO}</div>
      <div class="tag">הימורי ספורט · ליין רץ</div>
      ${S.cfg?.mode === 'demo' ? '<div class="notice warn">סביבת הדגמה — יתרות בדיקה בלבד, ללא כסף אמיתי</div>' : ''}
      <div><label for="u">שם משתמש</label><input id="u" name="username" autocomplete="username" required></div>
      <div><label for="p">סיסמה</label><input id="p" name="password" type="password" autocomplete="current-password" required></div>
      ${err ? `<div class="notice bad">${esc(err)}</div>` : ''}
      <button class="btn primary block" type="submit">כניסה</button>
      <div class="small muted" style="text-align:center">משחק אחראי · השירות למבוגרים בלבד, בכפוף לחוק במדינת הפעילות</div>
    </form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', body: { username: $('#u').value, password: $('#p').value } }); S.me = await api('/api/me'); await afterLogin(); }
    catch (er) { renderLogin(er.message); }
  };
}

// ================= מעטפת =================
function renderShell() {
  const nav = [['#/', 'בית', ICON.home], ['#/live', 'ליין רץ', ICON.live], ['#/favorites', 'מועדפים', ICON.star], ['#/tickets', 'הטפסים שלי', ICON.ticket]];
  const u = S.me.user;
  const imp = S.me.impersonation;
  document.body.classList.toggle('has-imp', !!imp);
  app.innerHTML = `
    ${S.cfg.mode === 'demo' ? '<div class="demo-ribbon">סביבת הדגמה · יתרות בדיקה · אין כסף אמיתי</div>' : ''}
    <header class="topbar">${imp ? `<div class="imp-bar" role="status"><span>אתה פועל כעת בחשבון <b>${esc(imp.acting.username)}</b> · החשבון שלך: ${esc(imp.real.username)}</span><button class="btn sm" id="impBack">חזרה לחשבון שלי</button></div>` : ''}<div class="topbar-in">
      <a href="#/" class="logo m-only" aria-label="דף הבית">${LOGO}</a>
      <a href="#/account" class="tb-cell tb-user d-only">${ICON.user}<span>${esc(u.username)}</span></a>
      <a href="#/account" class="tb-cell tb-bal" id="bal" aria-label="החשבון שלי"></a>
      <a href="#/inbox" class="tb-cell bell" id="bell" aria-label="הודעות"></a>
      <span class="tb-gap"></span>
      <a href="#/legal/rules" class="tb-cell d-only">חוקים</a>
      <span class="tb-cell d-only num" id="clock"></span>
      <a href="#" class="tb-cell tb-out d-only" id="tbOut">${ICON.logout}<span>התנתק</span></a>
    </div><div id="feedBanner"></div></header>
    <div class="layout">
      <main id="main"></main>
      <aside class="side" aria-label="ניווט וטופס">
        <nav class="sidenav" aria-label="ניווט ראשי">
          <a href="#/" class="side-logo" aria-label="דף הבית">${LOGO}</a>
          ${nav.map(([h, t]) => `<a href="${h}" data-nav="${h}">${t}</a>`).join('')}
          <a href="#/account" data-nav="#/account">החשבון שלי</a>
          <a href="#/rg" data-nav="#/rg">משחק אחראי</a>
        </nav>
        <div class="slip-col" id="slipCol" aria-label="טופס הימור"></div>
      </aside>
    </div>
    <div id="slipbar"></div>
    <nav class="bottomnav" aria-label="ניווט">
      <a href="#/" data-nav="#/">${ICON.home}<span>בית</span></a>
      <a href="#/live" data-nav="#/live">${ICON.live}<span>ליין רץ</span></a>
      <a href="#" class="slipbtn" id="slipBtn" aria-label="טופס הימור"><span class="bubble" id="slipCount">0</span><span>טופס</span></a>
      <a href="#/favorites" data-nav="#/favorites">${ICON.star}<span>מועדפים</span></a>
      <a href="#/tickets" data-nav="#/tickets">${ICON.ticket}<span>הטפסים שלי</span></a>
    </nav>
    <div id="sheet"></div><div id="overlay"></div>`;
  $('#slipBtn').onclick = (e) => { e.preventDefault(); openSlip(); };
  $('#tbOut').onclick = (e) => { e.preventDefault(); imp ? $('#impBack').click() : logout(); };
  $('#impBack')?.addEventListener('click', async () => {
    try { const r = await api('/api/impersonate/exit', { method: 'POST' }); location.href = r.redirect; } catch { location.reload(); }
  });
  const tick = () => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ''); };
  tick(); clearInterval(S.clockT); S.clockT = setInterval(tick, 15000);
  renderBalance(); renderSlip(); renderRestriction();
  api('/api/notifications').then((d) => { S.unread = d.unread; renderBell(); }).catch(() => {});
}

function renderBalance() {
  const el = $('#bal'); if (!el) return;
  el.innerHTML = `${ICON.wallet}<span class="bal-v">${money(S.me.user.balance)}</span>`;
}

function renderFeedBanner() {
  const el = $('#feedBanner'); if (!el) return;
  const bad = Object.entries(S.feeds).filter(([, f]) => f.state !== 'up');
  if (!bad.length) { el.innerHTML = ''; return; }
  const last = Math.max(...Object.values(S.feeds).map((f) => new Date(f.last_msg_at || 0).getTime()), ...[...S.matches.values()].map((m) => new Date(m.ld_updated_at || 0).getTime()));
  const rec = bad.some(([, f]) => f.state === 'recovering');
  el.innerHTML = `<div class="feed-banner" role="alert">${rec ? 'משלימים עדכונים שהתעכבו…' : 'העדכון מתעכב'} · ההימורים בלייב מושהים${last > 0 ? ` · עדכון אחרון ${fmtTimeS(last)}` : ''}</div>`;
}

function renderRestriction() {
  const el = $('#overlay'); if (!el) return;
  const r = S.me.restrictions?.[0];
  if (!r && !S.me.suspended) { el.innerHTML = ''; return; }
  const sup = S.me.support || S.cfg.support || {};
  const kindHe = r ? { timeout: 'הפסקה זמנית', self_exclusion: 'הרחקה עצמית', operator_block: 'חסימה על ידי המפעיל' }[r.kind] : 'החשבון מושעה';
  el.innerHTML = `<div class="restricted" role="alertdialog" aria-labelledby="rt"><div class="card stack">
    <h2 id="rt">${esc(kindHe)}</h2>
    <p>${esc(r?.reason_he || 'החשבון הושעה על ידי המפעיל.')}</p>
    <div class="kv"><span>מתאריך</span><span>${r ? fmtDateTime(r.starts_at) : '—'}</span><span>עד</span><span>${r?.ends_at ? fmtDateTime(r.ends_at) : 'ללא מועד סיום'}</span></div>
    <div class="notice info">כל שליחת טופס נדחית בזמן ההגבלה, בכל המכשירים. ${r && r.kind !== 'operator_block' ? 'הגבלה שביקשת בעצמך לא ניתנת לביטול לפני תום התקופה — גם לא על ידי סוכן או מנהל.' : ''}</div>
    <div><b>תמיכה:</b> ${esc(sup.phone || '')} · ${esc(sup.email || '')} <span class="muted">${esc(sup.hours || '')}</span></div>
    <div class="row wrap"><a class="btn" href="#/account">היסטוריית עסקאות</a><a class="btn" href="#/legal/support">פנייה לתמיכה</a><button class="btn ghost" id="lo">התנתקות</button></div>
  </div></div>`;
  $('#lo').onclick = logout;
  $$('#overlay a').forEach((a) => a.addEventListener('click', () => { el.innerHTML = ''; setTimeout(renderRestriction, 30000); }));
}

async function logout() { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.hash = ''; location.reload(); }

// ================= ניתוב =================
const scrollPos = new Map();
let currentKey = '';
function route() {
  if (currentKey) scrollPos.set(currentKey, scrollY);
  const h = location.hash || '#/';
  const [path, qs] = h.slice(1).split('?');
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  currentKey = h;
  $$('[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === '#' + (path === '' ? '/' : path) || (a.dataset.nav === '#/' && path === '/games')));
  closeSlip();
  const main = $('#main');
  main.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
  const done = () => requestAnimationFrame(() => scrollTo(0, scrollPos.get(h) || 0));
  const p = path.split('/').filter(Boolean);
  let view;
  if (!p.length) view = viewHome();
  else if (p[0] === 'games') view = viewGames(q);
  else if (p[0] === 'live') view = viewLive(q);
  else if (p[0] === 'match') view = viewMatch(Number(p[1]));
  else if (p[0] === 'favorites') view = viewGames({ fav: '1' }, 'מועדפים');
  else if (p[0] === 'tickets') view = viewTickets(q);
  else if (p[0] === 'requests') view = viewRequests(p[1]);
  else if (p[0] === 'inbox') view = viewInbox();
  else if (p[0] === 'account') view = viewAccount();
  else if (p[0] === 'rg') view = viewRG();
  else if (p[0] === 'legal') view = viewLegal(p[1]);
  else view = viewHome();
  Promise.resolve(view).then(done).catch((e) => { main.innerHTML = `<div class="card notice bad">${esc(e.message)}</div>`; });
}

// השעון מתקדם במקום — רק הטקסט מתעדכן, בלי לצייר מחדש ובלי קפיצת גלילה
setInterval(() => {
  for (const el of document.querySelectorAll('[data-clk],[data-clkf]')) {
    const id = Number(el.dataset.clk || el.dataset.clkf);
    const m = S.detail?.id === id ? S.detail : S.matches.get(id);
    if (!m || m.status !== 'live' || !m.clock?.running || m.sport === 'tennis') continue;
    const t = el.dataset.clk && m.sport === 'soccer' ? liveMinute(m) : clockText(m);
    if (el.textContent !== t) el.textContent = t;
  }
}, 1000);

// ================= דף הבית: ענפים, תאריכים, מדינות וליגות =================
function nextDays() { const out = []; for (let i = 1; i <= 4; i++) out.push(new Date(Date.now() + i * 864e5)); return out; }

function leagueRow(l, sport) {
  const id = `lg${l.id}`;
  return `<label class="lg ${l.featured ? 'feat' : ''}" for="${id}">
    <input type="checkbox" id="${id}" data-league="${l.id}" ${S.sel.has(l.id) ? 'checked' : ''}>
    ${flag(l.country_code)}<span class="nm"><span class="c">${esc(l.country_he)}</span> - ${esc(l.name_he)}</span>
    ${l.results_only ? '<span class="chip info badge">תוצאות בלבד</span>' : ''}
    ${l.upcoming ? `<span class="tiny dim">${l.upcoming}</span>` : ''}
  </label>`;
}

function sportCard(s) {
  const featured = s.leagues.filter((l) => l.featured);
  const byCountry = new Map();
  for (const l of s.leagues.filter((x) => !x.featured)) { const k = l.country_he || 'אחר'; if (!byCountry.has(k)) byCountry.set(k, []); byCountry.get(k).push(l); }
  const countries = [...byCountry.entries()].sort((a, b) => a[0].localeCompare(b[0], 'he'));
  return `<section class="card sport" id="sp-${s.key}">
    <div class="sport-head">
      <span class="ico">${SPORT_ICON[s.icon] || SPORT_ICON.ball}</span><h2>${esc(s.name_he)}</h2>
      <div class="dates" role="group" aria-label="בחירת תאריך">
        <a class="today" href="#/games?sport=${s.key}&today=1">משחקי היום</a>
        ${nextDays().map((d) => `<a href="#/games?sport=${s.key}&date=${isoDay(d)}">${fmtDate(d)}</a>`).join('')}
        <a class="fav" href="#/favorites">מועדפים</a>
      </div>
    </div>
    ${featured.length ? `<div class="sec-label">ליגות מובילות</div><div class="countries cols"><div class="country open"><div class="lgs">${featured.map((l) => leagueRow(l, s)).join('')}</div></div></div>` : ''}
    <div class="sec-label">כל המדינות (${s.leagues.length - featured.length})</div>
    <div class="countries cols">
      ${countries.map(([c, ls]) => `<div class="country ${S.openCountries.has(s.key + c) ? 'open' : ''}" data-ck="${esc(s.key + c)}">
        <button type="button" aria-expanded="${S.openCountries.has(s.key + c)}">${flag(ls[0].country_code)}<span>${esc(c)}</span><span class="cnt">${ls.length}</span><span class="chev">${ICON.chev}</span></button>
        <div class="lgs">${ls.map((l) => leagueRow(l, s)).join('')}</div></div>`).join('')}
    </div>
  </section>`;
}

function viewHome() {
  const main = $('#main');
  const sports = S.sports.filter((s) => s.leagues.length);
  main.innerHTML = `
    <div class="search" role="search">${ICON.search}<input id="q" type="search" placeholder="חיפוש קבוצה, משחק או ליגה — עברית / English" value="${esc(S.search)}" autocomplete="off" enterkeyhint="search"></div>
    <div class="sport-tabs" role="tablist">
      <button role="tab" data-sport="all" class="${S.homeSport === 'all' ? 'on' : ''}">הכל</button>
      ${sports.map((s) => `<button role="tab" data-sport="${s.key}" class="${S.homeSport === s.key ? 'on' : ''}">${SPORT_ICON[s.icon] || ''}${esc(s.name_he)}</button>`).join('')}
    </div>
    <div id="homeBody"></div><div id="selbar"></div>`;
  const body = $('#homeBody');
  const renderBody = () => {
    if (S.search.length >= 2 && S.searchRes) { body.innerHTML = searchResults(); bindHome(); return; }
    body.innerHTML = sports.filter((s) => S.homeSport === 'all' || s.key === S.homeSport).map(sportCard).join('') || '<div class="empty">אין ענפים פעילים</div>';
    bindHome();
  };
  let t;
  $('#q').addEventListener('input', (e) => {
    S.search = e.target.value.trim(); clearTimeout(t);
    t = setTimeout(async () => { S.searchRes = S.search.length >= 2 ? await api('/api/search?q=' + encodeURIComponent(S.search)) : null; renderBody(); }, 250);
  });
  $$('.sport-tabs button').forEach((b) => b.onclick = () => { S.homeSport = b.dataset.sport; sessionStorage.setItem('homeSport', S.homeSport); $$('.sport-tabs button').forEach((x) => x.classList.toggle('on', x === b)); renderBody(); });
  renderBody(); renderSelbar();
  if (S.search.length >= 2) $('#q').dispatchEvent(new Event('input'));
}

function searchResults() {
  const r = S.searchRes;
  if (!r.leagues.length && !r.matches.length) return '<div class="card empty">לא נמצאו תוצאות</div>';
  for (const m of r.matches) S.matches.set(m.id, m);
  setTopics(r.matches.map((m) => `m:${m.id}`));
  return `${r.leagues.length ? `<div class="card sport"><div class="sec-label">ליגות</div><div class="countries"><div class="country open"><div class="lgs">${r.leagues.map((l) => leagueRow(l)).join('')}</div></div></div></div>` : ''}
    ${r.matches.length ? groupByLeague(r.matches) : ''}`;
}

function bindHome() {
  $$('.country > button').forEach((b) => b.onclick = () => { const c = b.parentElement; c.classList.toggle('open'); const k = c.dataset.ck; if (c.classList.contains('open')) S.openCountries.add(k); else S.openCountries.delete(k); b.setAttribute('aria-expanded', c.classList.contains('open')); });
  $$('[data-league]').forEach((cb) => cb.onchange = () => { const id = Number(cb.dataset.league); if (cb.checked) S.sel.add(id); else S.sel.delete(id); $$(`[data-league="${id}"]`).forEach((x) => x.checked = cb.checked); sessionStorage.setItem('selLeagues', JSON.stringify([...S.sel])); renderSelbar(); });
  bindMatches($('#homeBody'));
}

function renderSelbar() {
  const el = $('#selbar'); if (!el) return;
  el.innerHTML = S.sel.size ? `<div class="selbar"><button class="btn primary" id="showSel">הצג משחקים · ${S.sel.size} ליגות</button><button class="btn" id="clrSel">נקה</button></div>` : '';
  if (!S.sel.size) return;
  $('#showSel').onclick = () => { location.hash = `#/games?leagues=${[...S.sel].join(',')}`; };
  $('#clrSel').onclick = () => { S.sel.clear(); sessionStorage.setItem('selLeagues', '[]'); $$('[data-league]').forEach((x) => x.checked = false); renderSelbar(); };
}

// ================= רשימת משחקים =================
// שעון רץ: בין עדכוני הספק השעון מתקדם לבד (לפי seconds בזמן הקבלה); שעון יורד בכדורסל/הוקי — מוצג כפי שנשלח
function clockSecs(c) {
  if (!c || c.seconds == null) return null;
  if (!c.running || c.countdown || !c.at) return Number(c.seconds);
  return Number(c.seconds) + Math.max(0, Math.floor((Date.now() - new Date(c.at).getTime()) / 1000));
}
function liveMinute(m) {
  const c = m.clock || {};
  if (c.phase === 'HT') return 'מחצית';
  const s = clockSecs(c);
  if (s != null && !c.countdown) return `${Math.floor(s / 60)}'`;
  if (c.minute != null) return `${c.minute}'`;
  return c.period || 'לייב';
}
function clockText(m) {
  const c = m.clock || {}, s = m.score || {};
  const mmss = (sec) => `${String(Math.floor((sec || 0) / 60)).padStart(2, '0')}:${String((sec || 0) % 60).padStart(2, '0')}`;
  if (m.status === 'ended') return 'הסתיים';
  if (m.status === 'postponed') return 'נדחה';
  if (m.status === 'abandoned' || m.status === 'interrupted') return 'הופסק';
  if (m.status === 'cancelled') return 'בוטל';
  if (m.status !== 'live') return fmtTime(m.start_at);
  switch (m.sport) {
    case 'soccer': return c.phase === 'HT' ? 'מחצית' : `${clockSecs(c) != null ? Math.floor(clockSecs(c) / 60) : c.minute ?? ''}׳ · ${c.phase === '1H' ? 'מחצית 1' : c.phase === '2H' ? 'מחצית 2' : c.phase === 'ET' ? 'הארכה' : c.phase === 'PEN' ? 'פנדלים' : (c.period || '')}`;
    case 'basketball': return `${c.phase === 'OT' ? 'הארכה' : 'רבע ' + String(c.phase || '').replace('Q', '')} · ${mmss(c.remaining_sec)}`;
    case 'american_football': return `רבע ${String(c.phase || '').replace('Q', '')} · ${mmss(c.remaining_sec)}`;
    case 'ice_hockey': return `שליש ${String(c.phase || '').replace('P', '')} · ${mmss(c.remaining_sec)}`;
    case 'tennis': return `מערכה ${(s.sets || []).length + 1}`;
    default: return c.period || 'לייב';
  }
}

function scoreCells(m, side) {
  const s = m.score || {};
  if (m.status !== 'live' && m.status !== 'ended') return '';
  if (m.sport === 'tennis') {
    const i = side === 'home' ? 0 : 1;
    const sets = (s.sets || []).map((x) => x[i]).join(' ');
    return `<span class="sc sets num">${sets}${sets ? ' · ' : ''}${(s.games || [])[i] ?? 0}</span><span class="sc num">${(s.points || [])[i] ?? ''}${s.server === side ? ' •' : ''}</span>`;
  }
  return `<span class="sc num">${s[side] ?? 0}</span>`;
}

function oddBtn(m, mk, o) {
  const locked = mk.status !== 'active' || !o.active || m.results_only;
  const sel = S.slip.items.some((x) => x.outcome_id === o.id);
  const tr = S.trend.get(o.id);
  const trend = tr && tr.until > Date.now() ? tr.dir : '';
  const lbl = ['1x2', 'ml', 'ml_ot'].includes(slotOf(mk)) && ['1', 'X', '2'].includes(o.key) ? o.key : o.name_he;
  if (locked) {
    const why = (mk.holds || []).map((h) => HOLD_HE[h]).filter(Boolean)[0] || 'מושהה';
    return `<button class="odd locked" disabled aria-label="${esc(o.name_he)} — מושהה: ${esc(why)}" title="${esc(why)}"><span class="lbl">${esc(lbl)}</span><span class="val">🔒 מושהה</span></button>`;
  }
  return `<button class="odd ${sel ? 'sel' : ''} ${trend}" data-o="${o.id}" data-mk="${mk.id}" data-m="${m.id}" aria-pressed="${sel}" aria-label="${esc(o.name_he)} ${fmtOdds(o.odds)}${trend === 'up' ? ' — היחס עלה' : trend === 'down' ? ' — היחס ירד' : ''}">
    <span class="lbl">${esc(lbl)}</span><span class="val">${trend ? `<span class="trend" aria-hidden="true" title="${trend === 'up' ? 'עלה' : 'ירד'}">${trend === 'up' ? '▲' : '▼'}</span>` : ''}${fmtOdds(o.odds)}</span></button>`;
}

function mainMarkets(m) { return (m.markets || []).filter((x) => x.outcomes?.length); }

function matchRow(m) {
  const mks = mainMarkets(m);
  const show = isDesktop() ? mks.slice(0, 3) : [mks[Math.min(S.mkIdx, mks.length - 1)]].filter(Boolean);
  const stale = m.status === 'live' && Object.values(S.feeds).some((f) => f.state !== 'up');
  const upd = Math.max(new Date(m.ld_updated_at || 0).getTime(), new Date(m.odds_updated_at || 0).getTime());
  return `<div class="match" data-mid="${m.id}">
    <div class="m-top">
      <div class="m-time">${m.status === 'live' ? `<span class="chip live">לייב</span><span class="live-min" data-clkf="${m.id}">${esc(clockText(m))}</span>` : `<span>${fmtDate(m.start_at)}</span><span>${esc(clockText(m))}</span>`}</div>
      <div class="m-teams" data-open="${m.id}" role="link" tabindex="0" aria-label="פתיחת ${esc(m.home_he)} נגד ${esc(m.away_he)}">
        <div class="m-team"><span class="t">${esc(m.home_he)}</span>${scoreCells(m, 'home')}</div>
        <div class="m-team"><span class="t">${esc(m.away_he)}</span>${scoreCells(m, 'away')}</div>
        <div class="m-meta">${m.live_coverage === false ? '<span class="chip warn">אין כיסוי לייב מהספק</span>' : ''}${m.results_only ? '<span class="chip info">תוצאות בלבד</span>' : ''}${m.mapping_status !== 'matched' ? '<span class="chip warn">ממתין לאימות נתונים</span>' : ''}
          ${m.status === 'live' ? `<span class="updated ${stale ? 'stale' : ''}">${stale ? 'העדכון מתעכב · ' : ''}עודכן ${upd ? fmtTimeS(upd) : '—'}</span>` : ''}</div>
      </div>
      <button class="star ${S.fav.match.has(m.id) ? 'on' : ''}" data-fav="${m.id}" aria-label="מועדפים" aria-pressed="${S.fav.match.has(m.id)}">${S.fav.match.has(m.id) ? ICON.starOn : ICON.star}</button>
    </div>
    <div class="mk-row">
      ${show.map((mk) => `<div class="odds-grid" title="${esc(mk.name_he || '')}">${mk.outcomes.map((o) => oddBtn(m, mk, o)).join('')}</div>`).join('') || (m.results_only ? '' : '<div class="grow small dim">אין יחסים זמינים כרגע</div>')}
      ${m.market_count > show.length ? `<button class="more" data-open="${m.id}" aria-label="כל השווקים">+${m.market_count - show.length}</button>` : ''}
    </div>
  </div>`;
}

// טבלת יחסים במחשב: עמודה לכל שוק ראשי, הבחירות זו מתחת לזו (בית / חוץ / תיקו)
const SLOT_HE = { '1x2': 'תוצאה 1X2', ou: 'מעל / מתחת', next_goal: 'השער הבא', ht_1x2: '1X2', ml: 'מנצחת', spread: 'הנדיקפ', total: 'סה״כ' };
// מפתח שוק: <סוג>[:<קו>][@<מזהה ספק>]
const slotOf = (mk) => String(mk.key).split(/[:@]/)[0];
function leagueSlots(ms) {
  const order = []; for (const m of ms) for (const mk of mainMarkets(m)) { const k = slotOf(mk); if (!order.includes(k)) order.push(k); }
  const full = order.filter((k) => !k.startsWith('ht_')).slice(0, 3), half = order.filter((k) => k.startsWith('ht_')).slice(0, 1);
  return { full, half, all: [...full, ...half] };
}
function orderOutcomes(mk) {
  const rank = { 1: 0, over: 0, yes: 0, 2: 1, under: 1, no: 1, X: 2, none: 2 };
  return [...mk.outcomes].sort((a, b) => (rank[a.key] ?? 9) - (rank[b.key] ?? 9));
}
function cellLbl(mk, o) {
  const k = slotOf(mk), line = String(mk.key).split('@')[0].split(':')[1];
  if (k === 'ou' || k === 'total') return `${o.key === 'over' ? 'o' : 'u'} ${line}`;
  if (k === 'spread') { const v = Number(line) * (o.key === '1' ? 1 : -1); return `${v > 0 ? '+' : ''}${v}`; }
  return '';
}
function tableOdd(m, mk, o) {
  const locked = mk.status !== 'active' || !o.active || m.results_only;
  const lbl = cellLbl(mk, o);
  if (locked) { const why = (mk.holds || []).map((h) => HOLD_HE[h]).filter(Boolean)[0] || 'מושהה'; return `<button class="todd locked" disabled title="${esc(why)}" aria-label="${esc(o.name_he)} — מושהה">${lbl ? `<span class="tl">${esc(lbl)}</span>` : ''}<span class="tv">🔒</span></button>`; }
  const sel = S.slip.items.some((x) => x.outcome_id === o.id);
  const tr = S.trend.get(o.id); const trend = tr && tr.until > Date.now() ? tr.dir : '';
  return `<button class="todd odd ${sel ? 'sel' : ''} ${trend}" data-o="${o.id}" data-mk="${mk.id}" data-m="${m.id}" aria-pressed="${sel}" aria-label="${esc(o.name_he)} ${fmtOdds(o.odds)}">${lbl ? `<span class="tl">${esc(lbl)}</span>` : ''}<span class="tv">${trend ? `<span class="trend">${trend === 'up' ? '▲' : '▼'}</span>` : ''}${fmtOdds(o.odds)}</span></button>`;
}
function matchRowTable(m, slots) {
  const mks = mainMarkets(m);
  const has3 = mks.some((mk) => mk.outcomes.length === 3);
  const live = m.status === 'live';
  const cells = slots.all.map((k) => {
    const mk = mks.find((x) => slotOf(x) === k);
    if (!mk) return '<div class="tcell"></div>';
    return `<div class="tcell" title="${esc(mk.name_he || '')}">${orderOutcomes(mk).map((o) => tableOdd(m, mk, o)).join('')}</div>`;
  }).join('');
  const shown = mks.filter((mk) => slots.all.includes(slotOf(mk))).length;
  return `<div class="match trow" data-mid="${m.id}" data-table="1">
    <div class="tcell ttime">
      <button class="star ${S.fav.match.has(m.id) ? 'on' : ''}" data-fav="${m.id}" aria-label="מועדפים" aria-pressed="${S.fav.match.has(m.id)}">${S.fav.match.has(m.id) ? ICON.starOn : ICON.star}</button>
      ${live ? `<span class="live-min" data-clk="${m.id}">${esc(m.sport === 'soccer' ? liveMinute(m) : clockText(m))}</span>` : `<span>${fmtDate(m.start_at)}</span><span>${fmtTime(m.start_at)}</span>`}
    </div>
    <div class="tcell tteams" data-open="${m.id}" role="link" tabindex="0" aria-label="פתיחת ${esc(m.home_he)} נגד ${esc(m.away_he)}">
      <div class="tt">${live || m.status === 'ended' ? `<span class="tsc num">${m.sport === 'tennis' ? ((m.score?.sets || []).filter((x) => x[0] > x[1]).length) : (m.score?.home ?? 0)}</span>` : ''}<span class="t">${esc(m.home_he)}</span></div>
      <div class="tt">${live || m.status === 'ended' ? `<span class="tsc num">${m.sport === 'tennis' ? ((m.score?.sets || []).filter((x) => x[1] > x[0]).length) : (m.score?.away ?? 0)}</span>` : ''}<span class="t">${esc(m.away_he)}</span></div>
      ${has3 ? '<div class="tt draw"><span class="t">תיקו</span></div>' : ''}
      ${m.live_coverage === false ? '<span class="chip warn tiny">אין כיסוי לייב מהספק</span>' : ''}${m.results_only ? '<span class="chip info tiny">תוצאות בלבד</span>' : ''}${m.mapping_status !== 'matched' ? '<span class="chip warn tiny">ממתין לאימות נתונים</span>' : ''}
    </div>
    ${cells}
    <div class="tcell tmore"><button class="more" data-open="${m.id}" aria-label="כל השווקים">+${Math.max(0, (m.market_count || 0) - shown)}</button></div>
  </div>`;
}

function groupByLeague(list) {
  const groups = new Map();
  for (const m of list) { const k = m.league_id; if (!groups.has(k)) groups.set(k, { m, list: [] }); groups.get(k).list.push(m); }
  const desk = isDesktop();
  return [...groups.values()].map(({ m, list: ms }) => {
    const slots = desk ? leagueSlots(ms) : null;
    const cols = slots ? slots.all.length : 0;
    return `<section class="lg-block ${desk ? 'tbl' : 'card'}" style="--cols:${cols}">
    <div class="lg-title">${flag(m.country_code)}<span>${esc(m.country_he)} - ${esc(m.league_he)}</span>
      <span class="lg-cnt">${ICON.refresh}${ms.length}</span>
      <button class="star ${S.fav.league.has(m.league_id) ? 'on' : ''}" data-favl="${m.league_id}" aria-label="ליגה במועדפים">${S.fav.league.has(m.league_id) ? ICON.starOn : ICON.star}</button></div>
    ${desk ? `<div class="thead">
      <div class="th2 ttime" style="grid-row:span 2">זמן אירוע</div><div class="th2 tteams" style="grid-row:span 2">אירוע</div>
      ${slots.full.length ? `<div class="th1" style="grid-column:span ${slots.full.length}">משחק מלא</div>` : ''}${slots.half.length ? `<div class="th1" style="grid-column:span ${slots.half.length}">מחצית ראשונה</div>` : ''}
      <div class="th2 tmore" style="grid-row:span 2"></div>
      ${slots.all.map((k) => `<div class="th3">${esc(SLOT_HE[k] || k)}</div>`).join('')}
    </div>` : ''}
    ${ms.map((x) => desk ? matchRowTable(x, slots) : matchRow(x)).join('')}</section>`;
  }).join('');
}

function marketTabs(list) {
  const keys = new Set(); for (const m of list) mainMarkets(m).forEach((mk, i) => keys.add(i));
  const names = ['תוצאה', 'הנדיקפ / מעל-מתחת', 'סה״כ'];
  if (isDesktop() || keys.size < 2) return '';
  return `<div class="mtabs" role="tablist">${[...keys].sort().map((i) => `<button role="tab" data-mki="${i}" class="${S.mkIdx === i ? 'on' : ''}">${names[i] || 'שוק ' + (i + 1)}</button>`).join('')}</div>`;
}

async function viewGames(q, title) {
  const main = $('#main');
  const params = new URLSearchParams();
  if (q.leagues) params.set('leagues', q.leagues);
  if (q.date) params.set('date', q.date);
  if (q.sport) params.set('sport', q.sport);
  if (q.today) params.set('today', '1');
  if (q.fav) params.set('fav', '1');
  const list = await api('/api/matches?' + params);
  for (const m of list) S.matches.set(m.id, m);
  const sport = S.sports.find((s) => s.key === q.sport);
  const head = title || (q.today ? `משחקי היום${sport ? ' · ' + sport.name_he : ''}` : q.date ? `${sport ? sport.name_he + ' · ' : ''}${fmtDate(q.date)}` : 'משחקים בליגות שבחרת');
  main.dataset.view = 'games';
  const draw = () => {
    main.innerHTML = `<div class="row" style="margin-bottom:10px"><h1 class="grow">${esc(head)}</h1><a class="btn sm" href="#/">‹ חזרה</a></div>
      ${marketTabs(list)}
      ${list.length ? groupByLeague(list) : `<div class="card empty">${q.fav ? 'עוד לא סימנת מועדפים. לחץ על ☆ ליד משחק או ליגה.' : 'אין משחקים בבחירה הזו'}</div>`}`;
    $$('[data-mki]').forEach((b) => b.onclick = () => { S.mkIdx = Number(b.dataset.mki); draw(); });
    bindMatches(main);
  };
  draw();
  main._redraw = draw;
  setTopics(list.map((m) => `m:${m.id}`));
}

async function viewLive(q) {
  const main = $('#main');
  const list = await api('/api/live');
  for (const m of list) S.matches.set(m.id, m);
  const sports = [...new Set(list.map((m) => m.sport))];
  let f = q.sport || 'all';
  main.dataset.view = 'live';
  const draw = () => {
    const cur = [...S.matches.values()].filter((m) => m.status === 'live' && (f === 'all' || m.sport === f));
    const bySport = new Map(); for (const m of cur) { if (!bySport.has(m.sport_he)) bySport.set(m.sport_he, []); bySport.get(m.sport_he).push(m); }
    main.innerHTML = `<div class="row" style="margin-bottom:10px"><h1 class="grow">ליין רץ</h1><span class="chip live">${cur.length} משחקים</span></div>
      <div class="mtabs" role="tablist"><button data-ls="all" class="${f === 'all' ? 'on' : ''}">הכל</button>${sports.map((s) => { const sp = S.sports.find((x) => x.key === s); return `<button data-ls="${s}" class="${f === s ? 'on' : ''}">${esc(sp?.name_he || s)}</button>`; }).join('')}</div>
      ${marketTabs(cur)}
      ${[...bySport.entries()].map(([sh, ms]) => `<h2 style="margin:14px 4px 8px">${esc(sh)}</h2>${groupByLeague(ms)}`).join('') || '<div class="card empty">אין כרגע משחקים בלייב</div>'}`;
    $$('[data-ls]').forEach((b) => b.onclick = () => { f = b.dataset.ls; draw(); });
    $$('[data-mki]').forEach((b) => b.onclick = () => { S.mkIdx = Number(b.dataset.mki); draw(); });
    bindMatches(main);
  };
  draw();
  main._redraw = draw;
  setTopics(['live', ...list.map((m) => `m:${m.id}`)]);
}

function bindMatches(root) {
  root.addEventListener('click', onMatchClick);
}
function onMatchClick(e) {
  const odd = e.target.closest('.odd[data-o]');
  if (odd) { e.preventDefault(); toggleSelection(Number(odd.dataset.m), Number(odd.dataset.mk), Number(odd.dataset.o)); return; }
  const fav = e.target.closest('[data-fav]');
  if (fav) { toggleFav('match', Number(fav.dataset.fav), fav); return; }
  const favl = e.target.closest('[data-favl]');
  if (favl) { toggleFav('league', Number(favl.dataset.favl), favl); return; }
  const open = e.target.closest('[data-open]');
  if (open) location.hash = `#/match/${open.dataset.open}`;
}
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches?.('[data-open]')) location.hash = `#/match/${e.target.dataset.open}`; });

async function toggleFav(kind, id, btn) {
  const on = !S.fav[kind].has(id);
  if (on) S.fav[kind].add(id); else S.fav[kind].delete(id);
  btn.classList.toggle('on', on); btn.innerHTML = on ? ICON.starOn : ICON.star; btn.setAttribute('aria-pressed', on);
  await api('/api/favorites', { method: 'POST', body: { kind, ref_id: id, on } }).catch(() => toast('שמירת המועדף נכשלה', 'bad'));
}

// ================= עמוד משחק =================
async function viewMatch(id) {
  const main = $('#main');
  const m = await api(`/api/match/${id}`);
  S.detail = m; S.matches.set(m.id, { ...(S.matches.get(m.id) || {}), ...m });
  main.dataset.view = 'match';
  let tab = 'markets';
  const draw = () => {
    const d = S.detail;
    const groups = new Map(); for (const mk of d.markets.filter((x) => x.outcomes.length)) { const g = mk.grp || 'main'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(mk); }
    const G = { main: 'ראשיים', goals: 'שערים', half: 'מחצית', more: 'נוספים' };
    const periods = (d.score?.periods || []).map((p, i) => `<span>${d.sport === 'ice_hockey' ? 'ש' : 'ר'}${i + 1}: ${p[0]}–${p[1]}</span>`).join('') + (d.score?.sets || []).map((p, i) => `<span>מ${i + 1}: ${p[0]}–${p[1]}</span>`).join('');
    const stale = Object.values(S.feeds).some((f) => f.state !== 'up');
    main.innerHTML = `
      <div class="row" style="margin-bottom:8px"><a class="btn sm" href="javascript:history.back()">‹ חזרה</a><span class="grow small muted">${flag(d.country_code)} ${esc(d.country_he)} · ${esc(d.league_he)}</span>
        <button class="star ${S.fav.match.has(d.id) ? 'on' : ''}" data-fav="${d.id}" aria-label="מועדפים">${S.fav.match.has(d.id) ? ICON.starOn : ICON.star}</button></div>
      <section class="card scoreboard" data-sb="${d.id}">
        ${d.status === 'live' ? '<span class="chip live">לייב</span>' : `<span class="chip">${esc(clockText(d))}</span>`}
        <div class="sb-teams"><div class="sb-team">${esc(d.home_he)}</div>
          <div class="sb-score" aria-live="polite">${d.status === 'scheduled' ? '–' : d.sport === 'tennis' ? `${d.score.home}–${d.score.away}` : `${d.score.home ?? 0}–${d.score.away ?? 0}`}</div>
          <div class="sb-team">${esc(d.away_he)}</div></div>
        ${d.live_coverage === false ? `<div class="chip warn">${d.close_reason === 'not_live' ? 'המשחק נסגר בלי כיסוי לייב מהספק — התוצאה תתעדכן בהכרעה' : 'אין כיסוי לייב מהספק'}</div>` : ''}
        <div class="sb-sub" data-clkf="${d.id}">${d.status === 'live' ? esc(clockText(d)) : fmtDateTime(d.start_at)}${d.sport === 'tennis' && d.status === 'live' ? ` · משחקון ${(d.score.games || []).join('–')} · נקודות ${(d.score.points || []).join('–')}` : ''}</div>
        ${periods ? `<div class="periods">${periods}</div>` : ''}
        <div class="updated ${stale ? 'stale' : ''}" style="margin-top:8px">${stale ? 'העדכון מתעכב · ' : ''}עדכון אחרון ${d.ld_updated_at || d.odds_updated_at ? fmtTimeS(Math.max(new Date(d.ld_updated_at || 0), new Date(d.odds_updated_at || 0))) : '—'}</div>
        ${d.results_only ? '<div class="notice info" style="margin-top:10px">ליגה זו מוצגת לצפייה בלבד — תוצאות ללא יחסים</div>' : ''}
        ${d.mapping_status !== 'matched' ? '<div class="notice warn" style="margin-top:10px">ההימורים על משחק זה חסומים עד לאימות התאמת מקורות הנתונים</div>' : ''}
      </section>
      <div class="seg" style="margin:12px 0" role="tablist"><button data-tab="markets" class="${tab === 'markets' ? 'on' : ''}">שווקים (${d.markets.length})</button><button data-tab="events" class="${tab === 'events' ? 'on' : ''}">ציר אירועים (${d.events.length})</button><button data-tab="rules" class="${tab === 'rules' ? 'on' : ''}">כללים</button></div>
      <div id="mtab">${tab === 'markets' ? [...groups.entries()].map(([g, mks]) => `<h3 style="margin:10px 4px">${G[g] || g}</h3>${mks.map((mk) => `<section class="card market"><div class="market-h"><span class="grow">${esc(mk.name_he)}</span>${mk.status !== 'active' ? `<span class="chip warn">🔒 ${esc((mk.holds || []).map((h) => HOLD_HE[h]).filter(Boolean)[0] || 'מושהה')}</span>` : ''}</div><div class="odds-grid ${mk.outcomes.length > 3 ? 'many' : ''}">${mk.outcomes.map((o) => oddBtn(d, mk, { ...o, name_he: o.name_he })).join('')}</div></section>`).join('')}`).join('') || '<div class="card empty">אין שווקים פתוחים</div>'
        : tab === 'events' ? `<section class="card" style="padding:0"><ul class="timeline">${d.events.map((ev) => `<li class="${ev.type === 'goal' || ev.type === 'touchdown' ? 'goal' : ''} ${ev.cancelled ? 'cancelled' : ''} ${ev.type === 'goal_cancelled' ? 'annul' : ''}"><span class="min">${ev.minute != null ? ev.minute + '׳' : ''}</span><span class="ic">${{ goal: '⚽', touchdown: '🏈', goal_cancelled: '❌', yellow_card: '🟨', red_card: '🟥', period_start: '▶', period_end: '⏸', match_end: '🏁', score_correction: '✎', point: '•', game: '🎾', set: '🏆', score: '🏀' }[ev.type] || '•'}</span><span class="txt grow">${esc(ev.text_he)}${ev.cancelled ? ' <span class="chip bad">נפסל</span>' : ''}</span><span class="tiny dim">${fmtTimeS(ev.received_at)}</span></li>`).join('') || '<li class="empty">אין אירועים עדיין</li>'}</ul></section>`
        : `<section class="card legal">${LEGAL.matchRules(d)}</section>`}</div>`;
    $$('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; draw(); });
  };
  draw();
  main._redraw = draw;
  main.onclick = onMatchClick;
  setTopics([`m:${id}`]);
}

// ================= עדכונים חיים =================
function setTopics(list) {
  const slipT = S.slip.items.map((x) => `m:${x.match_id}`);
  sock?.setTopics([...new Set([...list, ...slipT])]);
}

function patchMatchDom(id) {
  const m = S.matches.get(id); if (!m) return;
  const main = $('#main');
  if (main.dataset.view === 'match' && S.detail?.id === id) { main._redraw?.(); return; }
  for (const el of $$(`.match[data-mid="${id}"]`)) {
    const tmp = document.createElement('div');
    tmp.innerHTML = el.dataset.table ? matchRowTable(m, leagueSlots([...el.parentElement.querySelectorAll('.match[data-mid]')].map((x) => S.matches.get(Number(x.dataset.mid))).filter(Boolean))) : matchRow(m);
    const nu = tmp.firstElementChild;
    if (el._flash > Date.now()) nu.classList.add('flash'); nu._flash = el._flash;
    el.replaceWith(nu);
  }
}

function onLive(msg) {
  if (msg.t === 'match') {
    const m = S.matches.get(msg.id);
    if (m) {
      Object.assign(m, { status: msg.status, score: msg.score, clock: msg.clock, ld_updated_at: msg.ld_updated_at, sync_state: msg.sync_state, ...('live_coverage' in msg ? { live_coverage: msg.live_coverage, close_reason: msg.close_reason } : {}) });
      if (S.detail?.id === msg.id) Object.assign(S.detail, { status: msg.status, score: msg.score, clock: msg.clock, ld_updated_at: msg.ld_updated_at, ...('live_coverage' in msg ? { live_coverage: msg.live_coverage, close_reason: msg.close_reason } : {}) });
      if (msg.event && ['goal', 'goal_cancelled', 'touchdown', 'red_card'].includes(msg.event.type)) {
        toast(`<b>${esc(msg.event.text_he)}</b><div class="small muted">${esc(m.home_he)} ${m.score.home}–${m.score.away} ${esc(m.away_he)}</div>`, 'goal', 6000);
        $$(`.match[data-mid="${msg.id}"]`).forEach((el) => { el._flash = Date.now() + 2400; });
      }
      if (msg.event && S.detail?.id === msg.id) {
        if (msg.event.type === 'goal_cancelled') api(`/api/match/${msg.id}`).then((d) => { S.detail.events = d.events; $('#main')._redraw?.(); }).catch(() => {});
        else S.detail.events.unshift({ ...msg.event, received_at: new Date().toISOString(), cancelled: false });
      }
      patchMatchDom(msg.id);
      if (msg.status === 'live' && !$$(`.match[data-mid="${msg.id}"]`).length && $('#main').dataset.view === 'live') $('#main')._redraw?.();
    } else if (msg.status === 'live' && $('#main').dataset.view === 'live') {
      api(`/api/match/${msg.id}`).then((d) => { S.matches.set(d.id, { ...d, markets: d.markets.filter((x) => x.grp === 'main' || x.grp === 'half') }); $('#main')._redraw?.(); }).catch(() => {});
    }
  } else if (msg.t === 'markets') {
    const targets = [S.matches.get(msg.match_id), S.detail?.id === msg.match_id ? S.detail : null].filter(Boolean);
    for (const m of targets) {
      for (const nu of msg.markets) {
        const cur = (m.markets || []).find((x) => x.id === nu.id);
        if (!cur) { if (m === S.detail) m.markets.push(nu); continue; }
        for (const o of nu.outcomes) {
          const co = cur.outcomes.find((x) => x.id === o.id);
          if (co && Number(co.odds) !== Number(o.odds)) S.trend.set(o.id, { dir: Number(o.odds) > Number(co.odds) ? 'up' : 'down', until: Date.now() + 6000 });
        }
        const bettable = m.mapping_status === 'matched';
        Object.assign(cur, { status: bettable ? nu.status : 'suspended', holds: bettable ? nu.holds : [...nu.holds, 'mapping'], outcomes: nu.outcomes.map((o) => ({ ...(cur.outcomes.find((x) => x.id === o.id) || {}), ...o })) });
      }
      if (msg.odds_updated_at) m.odds_updated_at = msg.odds_updated_at;
    }
    if (targets.length) { patchMatchDom(msg.match_id); setTimeout(() => patchMatchDom(msg.match_id), 6100); }
    updateSlipFromMarkets(msg.markets);
  } else if (msg.t === 'feed') {
    S.feeds[msg.feed] = msg; renderFeedBanner();
    for (const id of $$('.match[data-mid]').map((e) => Number(e.dataset.mid))) patchMatchDom(id);
  } else if (msg.t === 'balance') {
    S.me.user.balance = msg.balance; renderBalance();
  } else if (msg.t === 'ticket') {
    if ($('#main').dataset.view === 'tickets') $('#main')._redraw?.();
    if (msg.status === 'won') toast('טופס זכה! ההחזר זוכה ביתרה', 'ok');
  } else if (msg.t === 'notify') {
    S.unread = (S.unread || 0) + 1; renderBell();
    toast(`<b>${esc(msg.title_he)}</b><div class="small">${esc(msg.body_he)}</div>`, 'ok', 7000);
    if ($('#main').dataset.view === 'requests') route();
  } else if (msg.t === 'user_restricted') {
    api('/api/me').then((me) => { S.me = me; renderRestriction(); renderBalance(); renderSlip(); }).catch(() => location.reload());
  }
}

// ================= טופס הימור =================
function findOutcome(matchId, marketId, outcomeId) {
  const m = S.detail?.id === matchId ? S.detail : S.matches.get(matchId);
  const mk = m?.markets?.find((x) => x.id === marketId);
  const o = mk?.outcomes.find((x) => x.id === outcomeId);
  return { m, mk, o };
}

function toggleSelection(matchId, marketId, outcomeId) {
  const i = S.slip.items.findIndex((x) => x.outcome_id === outcomeId);
  if (i >= 0) S.slip.items.splice(i, 1);
  else {
    const { m, mk, o } = findOutcome(matchId, marketId, outcomeId);
    if (!o) return;
    // החלפת בחירה באותו שוק
    S.slip.items = S.slip.items.filter((x) => x.market_id !== marketId);
    S.slip.items.push({ outcome_id: o.id, market_id: mk.id, match_id: m.id, match: `${m.home_he} – ${m.away_he}`, market: mk.name_he || '', outcome: o.name_he, odds: Number(o.odds), v: o.v, cur: Number(o.odds), curV: o.v, status: mk.status, holds: mk.holds || [], live: m.status === 'live' });
  }
  S.slip.idem = null; S.slipMsg = null; saveSlip();
  patchMatchDom(matchId); renderSlip();
  setTopics([...(sock?.topics || [])].filter((t) => !t.startsWith('m:') || true));
}

function updateSlipFromMarkets(markets) {
  let changed = false;
  for (const mk of markets) for (const it of S.slip.items.filter((x) => x.market_id === mk.id)) {
    const o = mk.outcomes.find((x) => x.id === it.outcome_id);
    const st = o && o.active ? mk.status : 'suspended';
    if (it.status !== st || (o && (Number(o.odds) !== it.cur || o.v !== it.curV))) changed = true;
    it.status = st; it.holds = mk.holds || [];
    if (o) { it.cur = Number(o.odds); it.curV = o.v; }
  }
  if (changed) { saveSlip(); renderSlip(); }
}

function slipCalc() {
  const items = S.slip.items;
  const stake = Math.round(Number(String(S.slip.stake).replace(',', '.')) * 100) || 0;
  const odds = items.reduce((a, x) => a * x.odds, 1);
  const total = Math.round(odds * 1000) / 1000;
  const ret = Math.floor(stake * total);
  const sameMatch = new Set(items.map((x) => x.match_id)).size !== items.length;
  const blocked = items.filter((x) => x.status !== 'active');
  const changed = items.filter((x) => x.cur !== x.odds || x.curV !== x.v);
  return { stake, total, ret, profit: ret - stake, sameMatch, blocked, changed, kind: items.length > 1 ? 'combo' : 'single' };
}

function slipHtml() {
  const it = S.slip.items;
  if (!it.length) return `<h2>טופס הימור</h2><div class="empty">לחץ על יחס כדי להוסיף בחירה לטופס</div>`;
  const c = slipCalc();
  const restricted = S.me.restrictions?.length || S.me.suspended;
  return `<div class="slip">
    <div class="row"><h2 class="grow" style="margin:0">טופס ${c.kind === 'combo' ? 'משולב' : 'יחיד'}</h2><button class="btn sm ghost" id="slipClear">ניקוי</button></div>
    ${it.map((x) => {
      const ch = x.cur !== x.odds || x.curV !== x.v;
      const bl = x.status !== 'active';
      return `<div class="sel-item ${bl ? 'blocked' : ''} ${ch ? 'changed' : ''}" data-sel="${x.outcome_id}">
        <div class="row"><span class="grow small muted">${x.live ? '<span class="chip live">לייב</span> ' : ''}${esc(x.match)}</span><button class="x" data-rm="${x.outcome_id}" aria-label="הסרת הבחירה">×</button></div>
        <div class="row"><span class="grow"><span class="small muted">${esc(x.market)}</span><br><span class="o">${esc(x.outcome)}</span></span>
          <span class="oddv">${ch ? `<span class="oldodds">${fmtOdds(x.odds)}</span>${x.cur > x.odds ? '▲' : '▼'} ${fmtOdds(x.cur)}` : fmtOdds(x.odds)}</span></div>
        ${bl ? `<div class="notice bad">🔒 הבחירה מושהית — ${esc((x.holds || []).map((h) => HOLD_HE[h]).filter(Boolean)[0] || 'השוק סגור כרגע')}</div>` : ''}
        ${ch && !bl ? `<div class="notice warn">היחס השתנה: היה ${fmtOdds(x.odds)}, עכשיו ${fmtOdds(x.cur)}</div>` : ''}
      </div>`;
    }).join('')}
    ${c.sameMatch ? '<div class="notice bad">בטופס משולב אפשר בחירה אחת לכל משחק</div>' : ''}
    <div><label for="stake">סכום הימור (₪)</label><input id="stake" inputmode="decimal" value="${esc(S.slip.stake)}" placeholder="0.00" aria-describedby="sumbox"></div>
    <div class="quick">${[20, 50, 100, 200].map((v) => `<button data-q="${v}">${v} ₪</button>`).join('')}</div>
    <div class="sum" id="sumbox">
      <span class="muted">בחירות</span><span>${it.length}</span>
      <span class="muted">יחס כולל</span><b class="num">${c.total.toFixed(2)}</b>
      <span class="muted">סכום ההימור</span><span>${money(c.stake)}</span>
      <span>החזר אפשרי <span class="tiny muted">(כולל הסכום)</span></span><span class="big">${money(c.ret)}</span>
      <span>רווח אפשרי <span class="tiny muted">(החזר פחות סכום)</span></span><span class="profit">${money(c.profit)}</span>
    </div>
    ${S.slipMsg ? `<div class="notice ${S.slipMsg.kind}" role="alert">${S.slipMsg.html}</div>` : ''}
    ${restricted ? '<div class="notice bad">החשבון מוגבל — לא ניתן לשלוח טפסים</div>' : ''}
    ${c.changed.length && !c.blocked.length
      ? `<button class="btn gold block" id="acceptOdds">אשר יחסים חדשים (${c.changed.length})</button>`
      : `<button class="btn primary block" id="placeBtn" ${S.sending || !c.stake || c.blocked.length || c.sameMatch ? 'disabled' : ''}>${S.sending ? '<span class="spinner"></span> שולח…' : `שליחת טופס · ${moneyText(c.stake)}`}</button>`}
    ${it.some((x) => x.live) ? `<div class="notice info small">כלל 25 השניות: בהימור לייב, אם הבקשה נקלטה בשרת פחות מ־25 שניות לפני אירוע מהותי שהשפיע על הבחירה — ניתן לשקול פסילת הבחירה. <a href="#/legal/rules">התקנון המלא</a></div>` : ''}
    <div class="tiny muted">היחסים, מצב השוק והיתרה נבדקים שוב בשרת בזמן השליחה. ״הבקשה התקבלה״ אינו אישור — רק ״ההימור אושר״ עם אסמכתה.</div>
  </div>`;
}

function renderSlip() {
  const n = S.slip.items.length;
  const cnt = $('#slipCount'); if (cnt) cnt.textContent = n;
  const col = $('#slipCol'); if (col) { col.innerHTML = slipHtml(); bindSlip(col); }
  const sheet = $('#sheet');
  if (sheet && S.slipOpen && !isDesktop()) { sheet.innerHTML = `<div class="sheet-backdrop" id="sb"></div><div class="slip-sheet" role="dialog" aria-label="טופס הימור"><div class="grab"></div>${slipHtml()}</div>`; bindSlip(sheet); $('#sb').onclick = closeSlip; }
  const bar = $('#slipbar');
  if (bar) {
    const c = slipCalc();
    bar.innerHTML = n && !S.slipOpen && !isDesktop() && !S.sel.size ? `<div class="slipbar" id="sbar" role="button" tabindex="0"><span class="chip">${n}</span><span class="grow">טופס ${n > 1 ? 'משולב' : 'יחיד'} · יחס <span class="num">${c.total.toFixed(2)}</span></span>${c.blocked.length ? '<span class="chip bad">🔒 מושהה</span>' : c.changed.length ? '<span class="chip warn">יחס השתנה</span>' : ''}<span class="btn sm primary">לטופס</span></div>` : '';
    $('#sbar')?.addEventListener('click', openSlip);
  }
}
function openSlip() { if (isDesktop()) return; S.slipOpen = true; renderSlip(); }
function closeSlip() { if (!S.slipOpen) return; S.slipOpen = false; const s = $('#sheet'); if (s) s.innerHTML = ''; renderSlip(); }

function bindSlip(root) {
  root.querySelector('#slipClear')?.addEventListener('click', () => { S.slip = { items: [], stake: S.slip.stake, idem: null }; S.slipMsg = null; saveSlip(); renderSlip(); $$('.odd.sel').forEach((b) => b.classList.remove('sel')); });
  root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { const it = S.slip.items.find((x) => x.outcome_id === Number(b.dataset.rm)); if (it) toggleSelection(it.match_id, it.market_id, it.outcome_id); });
  const st = root.querySelector('#stake');
  if (st) st.oninput = () => { S.slip.stake = st.value; S.slip.idem = null; saveSlip(); const pos = st.selectionStart; renderSlip(); const n = (isDesktop() ? $('#slipCol') : $('#sheet'))?.querySelector('#stake'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
  root.querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { S.slip.stake = b.dataset.q; S.slip.idem = null; saveSlip(); renderSlip(); });
  root.querySelector('#acceptOdds')?.addEventListener('click', () => { for (const x of S.slip.items) { x.odds = x.cur; x.v = x.curV; } S.slip.idem = null; S.slipMsg = { kind: 'info', html: 'אישרת את היחסים החדשים. בדוק את ההחזר ושלח.' }; saveSlip(); renderSlip(); });
  root.querySelector('#placeBtn')?.addEventListener('click', () => placeBet());
}

// שליחה עם מזהה בקשה קבוע — לחיצה כפולה, שני חלונות או ניסיון חוזר אחרי ניתוק לא ייצרו טופס כפול
async function placeBet(attempt = 0) {
  if (S.sending && attempt === 0) return;
  const c = slipCalc();
  if (!S.slip.idem) { S.slip.idem = uid(); saveSlip(); }
  S.sending = true; S.slipMsg = { kind: 'info', html: 'הבקשה נשלחה לשרת — ממתינה לאישור (היחס ומצב השוק נבדקים שוב)…' }; renderSlip();
  try {
    const r = await api('/api/tickets', { method: 'POST', body: { idem_key: S.slip.idem, stake: c.stake, kind: c.kind, selections: S.slip.items.map((x) => ({ outcome_id: x.outcome_id, odds: x.odds, v: x.v })) } });
    S.sending = false;
    const t = r.ticket;
    S.slip = { items: [], stake: S.slip.stake, idem: null }; saveSlip();
    S.slipMsg = { kind: 'ok', html: `<div>① הבקשה התקבלה בשרת · <span class="num">${fmtTimeS(t.received_at)}</span></div><div><b>② ההימור אושר</b> · <span class="num">${fmtTimeS(t.accepted_at)}</span> · אסמכתה <b class="num">${esc(t.ref)}</b></div>סכום ${money(t.stake)} · החזר אפשרי ${money(t.potential_return)}` };
    if (r.balance != null) { S.me.user.balance = r.balance; renderBalance(); }
    toast(`ההימור אושר · ${esc(t.ref)}`, 'ok');
    $$('.odd.sel').forEach((b) => b.classList.remove('sel'));
    renderSlip();
  } catch (e) {
    if (e.network && attempt < 3) { S.slipMsg = { kind: 'warn', html: 'החיבור נותק — שולח שוב עם אותו מזהה (ללא חיוב כפול)…' }; renderSlip(); await new Promise((r) => setTimeout(r, 800 * (attempt + 1))); return placeBet(attempt + 1); }
    S.sending = false;
    if (e.code === 'ODDS_CHANGED') {
      for (const ch of e.extra.changes || []) { const it = S.slip.items.find((x) => x.outcome_id === ch.outcome_id); if (it) { it.cur = ch.new_odds; it.curV = ch.v; } }
      S.slip.idem = null;
      S.slipMsg = { kind: 'warn', html: `${e.extra?.request ? `① הבקשה התקבלה · <span class="num">${fmtTimeS(e.extra.request.received_at)}</span> — <b>לא אושרה</b><br>` : ''}היחס השתנה לפני האישור. ${(e.extra.changes || []).map((ch) => `${esc(ch.match)}: ${fmtOdds(ch.old_odds)} ← ${fmtOdds(ch.new_odds)}`).join('<br>')}<br>יש לאשר את היחס החדש במפורש.` };
    } else if (e.code === 'SELECTION_BLOCKED') {
      for (const b of e.extra.blocked || []) { const it = S.slip.items.find((x) => x.outcome_id === b.outcome_id); if (it) { it.status = 'suspended'; it.holds = []; } }
      S.slip.idem = null;
      S.slipMsg = { kind: 'bad', html: `${e.extra?.request ? `① הבקשה התקבלה בשרת · <span class="num">${fmtTimeS(e.extra.request.received_at)}</span><br>` : ''}<b>② ההימור לא אושר ולא חויב:</b> ${esc(e.message)}` };
    } else if (e.network) {
      S.slipMsg = { kind: 'bad', html: 'אין חיבור לשרת. אפשר לנסות שוב — הטופס לא יחויב פעמיים.' };
    } else {
      S.slip.idem = e.code === 'RESTRICTED' ? S.slip.idem : null;
      S.slipMsg = { kind: 'bad', html: `הטופס נדחה: ${esc(e.message)}${e.extra?.restriction?.ends_at ? `<br>עד ${fmtDateTime(e.extra.restriction.ends_at)}` : ''}${e.extra?.support ? `<br>תמיכה: ${esc(e.extra.support.phone || '')} ${esc(e.extra.support.email || '')}` : ''}` };
      if (e.code === 'RESTRICTED') api('/api/me').then((me) => { S.me = me; renderRestriction(); }).catch(() => {});
    }
    saveSlip(); renderSlip();
  }
}

// ================= הטפסים שלי =================
async function viewTickets(q) {
  const main = $('#main');
  let tab = q.tab || 'open';
  main.dataset.view = 'tickets';
  const draw = async () => {
    const list = await api(`/api/tickets?status=${tab}`);
    main.innerHTML = `<div class="row" style="margin-bottom:8px"><h1 class="grow">הטפסים שלי</h1><a class="btn sm" href="#/requests">הפניות שלי</a></div>
      <div class="seg" style="margin-bottom:12px" role="tablist"><button data-t="open" class="${tab === 'open' ? 'on' : ''}">פתוחים</button><button data-t="live" class="${tab === 'live' ? 'on' : ''}">לייב</button><button data-t="settled" class="${tab === 'settled' ? 'on' : ''}">הוכרעו</button></div>
      ${list.map(ticketCard).join('') || '<div class="card empty">אין טפסים להצגה</div>'}`;
    $$('[data-t]').forEach((b) => b.onclick = () => { tab = b.dataset.t; draw(); });
    $$('[data-rq]').forEach((b) => b.onclick = () => openReviewSheet(JSON.parse(b.dataset.rq)));
  };
  main._redraw = draw;
  await draw();
  setTopics([]);
}

function ticketCard(t) {
  const cls = { open: 'info', won: 'ok', lost: 'bad', void: 'warn', cancelled: 'warn' }[t.status];
  const recalc = t.eff_total_odds != null && Number(t.eff_total_odds) !== Number(t.total_odds);
  return `<section class="card ticket">
    <div class="ticket-h"><span class="chip ${cls}">${esc(t.status_he)}</span>${t.is_live ? '<span class="chip live">לייב</span>' : ''}<b class="num">${esc(t.ref)}</b><span class="grow"></span>
      <span class="small muted">${t.received_at ? `נקלט ${fmtTimeS(t.received_at)} · אושר ${fmtTimeS(t.accepted_at)}` : fmtDateTime(t.created_at)} · ${fmtDate(t.created_at)}</span></div>
    <div class="ticket-b">
      ${t.selections.map((s) => `<div class="ts"><span class="grow"><b>${esc(s.match)}</b><br><span class="muted">${esc(s.market)}</span> · ${esc(s.outcome)}<br><span class="tiny dim">${esc(s.league)}${s.match_status === 'live' ? ' · לייב' : ''}${['ended'].includes(s.match_status) ? ` · סיום ${s.score?.home}–${s.score?.away}` : ''}</span>
          ${s.void_override ? '<br><span class="chip warn">הבחירה נפסלה בבדיקת זמנים — יחס 1.00</span>' : ''}</span>
        <span style="text-align:left"><b class="num">${fmtOdds(s.odds)}</b>${s.odds_seen != null && Number(s.odds_seen) !== Number(s.odds) ? `<br><span class="tiny dim">נבחר ${fmtOdds(s.odds_seen)}</span>` : ''}<br><span class="tiny ${s.result === 'won' ? 'ok' : s.result === 'lost' ? 'bad' : 'muted'}">${esc(s.result_he)}</span>
          <br><button class="btn sm" style="margin-top:6px" data-rq='${esc(JSON.stringify({ sel: s.id, ticket: t.ref, match: s.match, label: `${s.market}: ${s.outcome}`, odds: s.odds, stake: t.stake, at: t.received_at, status: t.status_he }))}'>בקש בדיקת זמנים</button></span></div>`).join('')}
      <div class="sum"><span class="muted">${t.kind === 'combo' ? 'טופס משולב' : 'הימור יחיד'} · יחס שאושר</span><b class="num">${Number(t.total_odds).toFixed(2)}</b>
        ${recalc ? `<span class="warn">יחס מחושב מחדש (אחרי פסילה)</span><b class="num warn">${Number(t.eff_total_odds).toFixed(2)}</b>` : ''}
        <span class="muted">סכום</span><span>${money(t.stake)}</span>
        ${t.status === 'open' ? `<span>החזר אפשרי</span><span class="big">${money(t.eff_potential_return ?? t.potential_return)}</span><span class="muted">רווח אפשרי</span><span class="profit">${money((t.eff_potential_return ?? t.potential_return) - t.stake)}</span>` : `<span>שולם</span><span class="big">${money(t.payout)}</span>`}
      </div>
      <div class="tiny dim">תקנון ${esc(t.terms_version || 'v1')}</div>
    </div></section>`;
}

// ---- בקשת בדיקת זמנים מתוך הטופס ----
async function openReviewSheet(d) {
  const evs = await api(`/api/selections/${d.sel}/events`).catch(() => []);
  const sheet = $('#sheet');
  sheet.innerHTML = `<div class="sheet-backdrop" id="sb"></div><div class="slip-sheet" role="dialog" aria-label="בקשת בדיקת זמנים"><div class="grab"></div>
    <h2>בקשת בדיקת זמנים</h2>
    <div class="sum"><span class="muted">טופס</span><b class="num">${esc(d.ticket)}</b><span class="muted">משחק</span><span>${esc(d.match)}</span><span class="muted">בחירה</span><span>${esc(d.label)}</span>
      <span class="muted">יחס שאושר</span><span class="num">${fmtOdds(d.odds)}</span><span class="muted">סכום</span><span>${money(d.stake)}</span><span class="muted">נקלט בשרת</span><span class="num">${d.at ? fmtTimeS(d.at) : '—'}</span><span class="muted">סטטוס</span><span>${esc(d.status)}</span></div>
    <label for="rqev" style="margin-top:10px">האירוע המדובר</label>
    <select id="rqev">${evs.length ? evs.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join('') : ''}<option value="">${evs.length ? 'אירוע אחר / לא בטוח' : 'לא נרשם אירוע רלוונטי — בקשה כללית'}</option></select>
    <label for="rqnote" style="margin-top:10px">הערה (לא חובה)</label><textarea id="rqnote" rows="2" maxlength="500" placeholder="למשל: שלחתי לפני השער"></textarea>
    <div class="notice info" style="margin-top:10px">הבדיקה נעשית לפי זמן קליטת הבקשה בשרת וזמן האירוע המאומת במגרש. שעון הטלפון, שידור הטלוויזיה וזמן קבלת התראה אינם ראיה לזמן האירוע.</div>
    <div id="rqmsg"></div>
    <button class="btn primary block" id="rqsend" style="margin-top:10px">שליחת בקשה</button></div>`;
  $('#sb').onclick = () => { sheet.innerHTML = ''; };
  $('#rqsend').onclick = async () => {
    $('#rqsend').disabled = true;
    try {
      const r = await api('/api/reviews', { method: 'POST', body: { selection_id: d.sel, event_id: $('#rqev').value ? Number($('#rqev').value) : null, note: $('#rqnote').value } });
      sheet.innerHTML = '';
      toast(`${r.existing ? 'פנייה קיימת' : 'הפנייה נשלחה'} · מספר <b class="num">${esc(r.review.ref)}</b>`, 'ok');
      location.hash = `#/requests/${r.review.id}`;
    } catch (e) { $('#rqmsg').innerHTML = `<div class="notice bad">${esc(e.message)}</div>`; $('#rqsend').disabled = false; }
  };
}

const RSTEPS = [['received', 'התקבלה'], ['in_review', 'בבדיקה'], ['awaiting_data', 'ממתינה לאימות נתונים'], ['decided', 'התקבלה החלטה'], ['appealed', 'הוגש ערעור']];
async function viewRequests(id) {
  const main = $('#main'); main.dataset.view = 'requests';
  if (!id) {
    const list = await api('/api/reviews');
    main.innerHTML = `<h1>הפניות שלי</h1>${list.map((r) => `<a class="card row" style="margin-bottom:8px;color:inherit" href="#/requests/${r.id}"><span class="grow"><b class="num">${esc(r.ref)}</b> · טופס <span class="num">${esc(r.ticket_ref)}</span><br><span class="small muted">${esc(r.match)} · ${esc(r.label_he)}</span></span><span class="chip ${r.status === 'decided' ? 'ok' : 'info'}">${esc(r.status_he)}</span></a>`).join('') || '<div class="card empty">אין פניות. אפשר לבקש בדיקת זמנים מתוך ״הטפסים שלי״.</div>'}`;
    setTopics([]); return;
  }
  const r = await api(`/api/reviews/${id}`);
  const cur = r.status === 'escalated' ? 'in_review' : r.status === 'closed' ? 'decided' : r.status;
  const idx = RSTEPS.findIndex((x) => x[0] === cur);
  main.innerHTML = `<div class="row" style="margin-bottom:8px"><a class="btn sm" href="#/requests">‹ הפניות שלי</a><span class="grow"></span></div>
    <section class="card stack"><div class="row"><h2 class="grow" style="margin:0">פנייה <span class="num">${esc(r.ref)}</span></h2><span class="chip info">${esc(r.status_he)}</span></div>
      <div class="small muted">טופס <span class="num">${esc(r.ticket_ref)}</span> · ${esc(r.match)} · נפתחה ${fmtDateTime(r.created_at)}${r.source !== 'player' ? ` · הוגשה על ידי ${esc(r.opened_by_name)} בשמך` : ''}</div>
      <ol class="steps">${RSTEPS.map(([k, t], i) => `<li class="${i < idx ? 'done' : i === idx ? 'cur' : ''}">${t}</li>`).join('')}</ol>
      ${r.reopened ? `<div class="notice warn">הפנייה נפתחה מחדש: ${esc(r.reopen_reason || '')}</div>` : ''}
      ${r.decision ? `<div class="notice ${r.decision === 'void' ? 'warn' : 'ok'}"><b>${esc(r.decision_he)}</b><br>${esc(r.decision_reason)}<br>${r.money_delta ? `השפעה כספית: ${money(r.money_delta, { sign: true })}` : 'ללא שינוי ביתרה'}</div>` : ''}
      ${r.appeal ? `<div class="notice info">ערעור <span class="num">${esc(r.appeal.ref)}</span>: ${r.appeal.decision ? `${esc(r.appeal.decision_reason)}` : 'בטיפול האדמין הראשי'}</div>` : ''}
      <h3>מהלך הפנייה</h3>${r.log.map((l) => `<div class="tx"><span class="grow">${esc(l.message_he || l.action)}</span><span class="tiny dim">${fmtDateTime(l.at)}</span></div>`).join('')}
      ${r.can_appeal ? `<h3>ערעור</h3><textarea id="apnote" rows="2" placeholder="נימוק הערעור"></textarea><button class="btn gold" id="apbtn">הגשת ערעור לאדמין הראשי</button>` : ''}
    </section>`;
  $('#apbtn')?.addEventListener('click', async () => { try { await api(`/api/reviews/${r.id}/appeal`, { method: 'POST', body: { note: $('#apnote').value } }); toast('הערעור הוגש', 'ok'); viewRequests(id); } catch (e) { toast(esc(e.message), 'bad'); } });
  setTopics([]);
}

async function viewInbox() {
  const main = $('#main'); main.dataset.view = 'inbox';
  const d = await api('/api/notifications');
  main.innerHTML = `<h1>הודעות</h1>${d.items.map((n) => `<a class="card" style="display:block;margin-bottom:8px;color:inherit;${n.read_at ? 'opacity:.7' : ''}" href="${esc(n.link || '#/inbox')}"><b>${esc(n.title_he)}</b><div class="small">${esc(n.body_he)}</div><div class="tiny dim">${fmtDateTime(n.at)}</div></a>`).join('') || '<div class="card empty">אין הודעות</div>'}`;
  await api('/api/notifications/read', { method: 'POST', body: {} }).catch(() => {});
  S.unread = 0; renderBell();
  setTopics([]);
}
function renderBell() { const b = $('#bell'); if (b) b.innerHTML = `🔔${S.unread ? `<span class="badge-n">${S.unread}</span>` : ''}`; }

// ================= חשבון, תנועות =================
async function viewAccount() {
  const main = $('#main');
  const [me, txs] = await Promise.all([api('/api/me'), api('/api/transactions')]);
  S.me = me; renderBalance();
  main.dataset.view = 'account';
  main.innerHTML = `<h1>החשבון שלי</h1>
    <section class="card stack">
      <div class="row"><div class="grow"><div class="muted small">יתרה זמינה</div><div style="font-size:30px;font-weight:900">${money(me.user.balance)}</div></div>${me.mode === 'demo' ? '<span class="chip warn">יתרת בדיקה</span>' : ''}</div>
      <div class="kv small"><span>שם משתמש</span><span>${esc(me.user.username)}</span><span>אימות זהות</span><span>${esc({ demo: 'הדגמה', verified: 'מאומת', pending: 'ממתין לאימות', rejected: 'נדחה' }[me.profile?.kyc_status] || '—')}</span></div>
    </section>
    <section class="card menu-list" style="padding:0;margin-top:12px">
      <a href="#/tickets">הטפסים שלי</a><a href="#/requests">הפניות שלי — בדיקת זמנים</a><a href="#/inbox">הודעות</a><a href="#/rg">משחק אחראי — מגבלות, הפסקה והרחקה</a>
      <a href="#/legal/rules">כללי הכרעת הימורים</a><a href="#/legal/terms">תנאי שימוש</a><a href="#/legal/privacy">מדיניות פרטיות</a><a href="#/legal/support">תמיכה ויצירת קשר</a>
      <a href="#" id="logoutL">התנתקות</a>
    </section>
    <h2 style="margin:18px 4px 8px">היסטוריית עסקאות</h2>
    <section class="card">${txs.map((t) => `<div class="tx"><span class="grow"><b>${esc(t.type_he)}</b>${t.ticket_ref ? ` · <span class="num">${esc(t.ticket_ref)}</span>` : ''}<br><span class="tiny dim">${fmtDateTime(t.at)}${t.note ? ' · ' + esc(t.note) : ''}</span></span>
      <span style="text-align:left"><b class="${t.amount >= 0 ? 'ok' : 'bad'}">${money(t.amount, { sign: true })}</b><br><span class="tiny dim">יתרה ${money(t.balance_after)}</span></span></div>`).join('') || '<div class="empty">אין תנועות</div>'}</section>`;
  $('#logoutL').onclick = (e) => { e.preventDefault(); logout(); };
  setTopics([]);
}

// ================= משחק אחראי =================
async function viewRG() {
  const main = $('#main');
  const d = await api('/api/rg');
  main.dataset.view = 'rg';
  const P = { day: 'יום', week: 'שבוע', month: 'חודש' };
  const lim = (k, p) => d.limits.find((l) => l.kind === k && l.period === p);
  const limCell = (k, p) => { const l = lim(k, p); const unit = k === 'time' ? ' דק׳' : ' ₪'; const val = (v) => v == null ? 'ללא' : (k === 'time' ? v : (v / 100).toFixed(0)) + unit; return `${val(l?.amount)}${l?.pending_from ? `<br><span class="tiny warn">${l.pending_remove ? 'הסרה' : 'שינוי ל־' + val(l.pending_amount)} בתוקף מ־${fmtDateTime(l.pending_from)}</span>` : ''}`; };
  main.innerHTML = `<h1>משחק אחראי</h1>
    <p class="muted">${esc(d.rules?.market_note_he || '')}</p>
    <section class="card"><h3>הפעילות שלך</h3><div class="tbl-wrap"><table><thead><tr><th></th><th>24 שעות</th><th>7 ימים</th><th>30 יום</th></tr></thead><tbody>
      <tr><td>הפקדות</td>${['day', 'week', 'month'].map((p) => `<td>${money(d.sums[p].deposits)}</td>`).join('')}</tr>
      <tr><td>הפסד נטו</td>${['day', 'week', 'month'].map((p) => `<td>${money(d.sums[p].net_loss)}</td>`).join('')}</tr>
      <tr><td>זמן משחק</td>${['day', 'week', 'month'].map((p) => `<td>${d.sums[p].minutes} דק׳</td>`).join('')}</tr></tbody></table></div>
      <a class="btn sm" style="margin-top:10px" href="#/account">להיסטוריית העסקאות המלאה</a></section>
    <section class="card stack" style="margin-top:12px"><h3>המגבלות שלך</h3>
      <div class="tbl-wrap"><table><thead><tr><th>מגבלה</th>${Object.values(P).map((p) => `<th>${p}</th>`).join('')}</tr></thead><tbody>
        ${[['deposit', 'הפקדה'], ['loss', 'הפסד'], ['time', 'זמן משחק']].map(([k, n]) => `<tr><td>${n}</td>${Object.keys(P).map((p) => `<td>${limCell(k, p)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <form id="limf" class="row wrap">
        <select id="lk" style="flex:1;min-width:120px"><option value="deposit">הפקדה</option><option value="loss">הפסד</option><option value="time">זמן משחק (דקות)</option></select>
        <select id="lp" style="flex:1;min-width:100px"><option value="day">יומית</option><option value="week">שבועית</option><option value="month">חודשית</option></select>
        <input id="la" inputmode="decimal" placeholder="סכום / דקות (ריק = ללא)" style="flex:2;min-width:160px">
        <button class="btn primary">שמירה</button></form>
      <div class="notice info">החמרה (הורדת מגבלה) נכנסת לתוקף מיד. הקלה או הסרה נכנסות לתוקף רק אחרי ${d.rules?.increase_delay_hours ?? 24} שעות.</div>
    </section>
    <section class="card stack" style="margin-top:12px"><h3>הפסקה זמנית</h3>
      <div class="row wrap"><select id="to" style="flex:1">${d.options.timeout.map((o) => `<option value="${o.key}">${o.he}</option>`).join('')}</select><button class="btn" id="toBtn">לקחת הפסקה</button></div>
      <h3>הרחקה עצמית</h3>
      <div class="row wrap"><select id="se" style="flex:1">${d.options.self_exclusion.map((o) => `<option value="${o.key}">${o.he}</option>`).join('')}</select><button class="btn danger" id="seBtn">הרחקה עצמית</button></div>
      <div class="notice warn">הפסקה והרחקה נכנסות לתוקף מיד בכל המכשירים, כולל טופס שכבר פתוח. לא ניתן לבטל אותן לפני תום התקופה — גם לא על ידי סוכן או מנהל.</div>
    </section>
    ${d.restrictions.length ? `<section class="card" style="margin-top:12px"><h3>היסטוריית הגבלות</h3>${d.restrictions.map((r) => `<div class="tx"><span class="grow">${esc(r.reason_he)}<br><span class="tiny dim">${fmtDateTime(r.starts_at)} — ${r.ends_at ? fmtDateTime(r.ends_at) : 'ללא סיום'}</span></span></div>`).join('')}</section>` : ''}`;
  $('#limf').onsubmit = async (e) => {
    e.preventDefault();
    const k = $('#lk').value; const raw = $('#la').value.trim();
    const amount = raw === '' ? null : k === 'time' ? Math.round(Number(raw)) : Math.round(Number(raw) * 100);
    try { const r = await api('/api/rg/limit', { method: 'POST', body: { kind: k, period: $('#lp').value, amount } }); toast(`המגבלה נשמרה — בתוקף ${esc(r.effective)}`, 'ok'); viewRG(); } catch (er) { toast(esc(er.message), 'bad'); }
  };
  const restrict = (kind, sel) => async () => {
    const label = sel.options[sel.selectedIndex].text;
    if (!confirm(`${kind === 'timeout' ? 'הפסקה זמנית' : 'הרחקה עצמית'} למשך ${label}.\nלא ניתן לבטל לפני תום התקופה. להמשיך?`)) return;
    try { await api('/api/rg/restrict', { method: 'POST', body: { kind, option: sel.value } }); S.me = await api('/api/me'); renderRestriction(); } catch (er) { toast(esc(er.message), 'bad'); }
  };
  $('#toBtn').onclick = restrict('timeout', $('#to'));
  $('#seBtn').onclick = restrict('self_exclusion', $('#se'));
  setTopics([]);
}

async function viewLegal(page) {
  const main = $('#main');
  main.dataset.view = 'legal';
  const rules = await api('/api/rules').catch(() => ({}));
  main.innerHTML = `<section class="card legal">${(LEGAL[page] || LEGAL.terms)(rules, S.cfg)}</section>`;
  setTopics([]);
}

window.addEventListener('resize', (() => { let w = isDesktop(); return () => { if (isDesktop() !== w) { w = isDesktop(); closeSlip(); renderSlip(); $('#main')._redraw?.(); } }; })());
setInterval(() => { for (const [id, t] of S.trend) if (t.until < Date.now()) S.trend.delete(id); }, 5000);
boot();

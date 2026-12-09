// מרכז ההתראות (מחיקה, החלקה, בחירה מרובה, נקרא/לא נקרא, סינון, ביטול תוך 10 שניות) וסל המחזור (מנהל ראשי).
import { api, get, h, raw, $, $$, S, toast, dt, dmy, kebab, confirmAction, undoToast, setUnseen, refresh, field } from './core.js';

const O = () => S.me?.isOwner;
const DELIV = { sent: ['נמסר לטלפון', 'paid'], retry: ['ממתין לשליחה חוזרת', 'warn'], failed: ['המסירה נכשלה', 'overdue'], none: ['', ''] };

// ---------- מרכז התראות ----------
const F = { kind: '', from: '', to: '', unread: false };
let selecting = false;
const chosen = new Set();

export async function eventsView(main) {
  const qs = new URLSearchParams();
  if (F.kind) qs.set('kind', F.kind); if (F.from) qs.set('from', F.from); if (F.to) qs.set('to', F.to); if (F.unread) qs.set('unread', '1');
  const d = await get('/api/events?' + qs);
  setUnseen(d.unseen);
  for (const id of [...chosen]) if (!d.items.some(e => e.id === id)) chosen.delete(id);
  const filtered = F.kind || F.from || F.to || F.unread;
  const readN = d.items.filter(e => e.seen).length;
  main.innerHTML = h`<div class="row" style="margin-bottom:8px;align-items:center"><h1 class="grow">מרכז התראות</h1>
      ${d.items.length ? h`<button class="btn sm sec" id="ev-sel" type="button">${selecting ? 'סיום בחירה' : 'בחירה'}</button>` : ''}
      ${kebab([
        { icon: '✓', label: 'סימון הכול כנקרא', fn: () => markAll(main), hide: !d.unseen },
        { icon: '🧹', label: `מחיקת התראות שנקראו${readN ? ` (${readN})` : ''}`, fn: () => delRead(main), hide: !readN, danger: true },
        { icon: '🗑️', label: 'מחיקת כל ההתראות', fn: () => delAll(main, d.items.length), hide: !d.items.length, danger: true },
      ], { label: 'פעולות על ההתראות' })}</div>
    <details class="card" ${filtered ? raw('open') : ''} style="padding:8px 12px"><summary class="small"><b>סינון</b>${filtered ? ' · פעיל' : ''}</summary>
      <div class="grid2" style="margin-top:8px">
        ${field('סוג', raw(`<select id="f-kind"><option value="">הכול</option>${d.kinds.map(k => `<option value="${k.v}" ${F.kind === k.v ? 'selected' : ''}>${k.label}</option>`).join('')}</select>`))}
        <label class="f row" style="align-items:center;gap:8px"><input type="checkbox" id="f-unread" class="pick" ${F.unread ? 'checked' : ''}><span>לא נקראו בלבד</span></label>
        ${field('מתאריך', raw(`<input type="date" id="f-from" value="${F.from}">`))}
        ${field('עד תאריך', raw(`<input type="date" id="f-to" value="${F.to}">`))}
      </div>${filtered ? h`<button class="btn ghost sm" id="f-clear" type="button">ניקוי סינון</button>` : ''}</details>
    ${selecting ? h`<div class="sel-bar"><label class="row" style="gap:6px;align-items:center"><input type="checkbox" class="pick" id="sel-all" ${chosen.size && chosen.size === d.items.length ? raw('checked') : ''}> הכול</label>
      <span class="grow small">נבחרו <b class="num">${chosen.size}</b></span>
      <button class="btn sm sec" id="sel-read" type="button" ${chosen.size ? '' : raw('disabled')}>נקרא</button>
      <button class="btn sm sec" id="sel-unread" type="button" ${chosen.size ? '' : raw('disabled')}>לא נקרא</button>
      <button class="btn sm danger" id="sel-del" type="button" ${chosen.size ? '' : raw('disabled')}>🗑️ מחיקה</button></div>` : ''}
    ${O() ? '' : h`<div class="note-box small">כל פעולה שאתה שומר נשלחת גם למנהל הראשי. מחיקה כאן מסתירה רק מהרשימה שלך — הפעולה עצמה, יומן הפעילות והבקשות לא נמחקים.</div>`}
    <div class="card" style="padding:4px 10px">${d.items.length ? h`<ul class="list" id="ev-list">${d.items.map(e => row(e))}</ul>`
      : h`<p class="muted" style="text-align:center;padding:24px 0">${filtered ? 'אין התראות שמתאימות לסינון.' : 'אין התראות חדשות'}</p>`}</div>
    <p class="tiny muted">מחיקת התראה לא מוחקת את הפעולה המקורית, את יומן האבטחה או בקשות שממתינות לאישור. בטלפון: החליקו התראה שמאלה כדי למחוק.</p>`.s;

  const set = () => eventsView(main);
  $('#f-kind', main).onchange = (e) => { F.kind = e.target.value; set(); };
  $('#f-unread', main).onchange = (e) => { F.unread = e.target.checked; set(); };
  $('#f-from', main).onchange = (e) => { F.from = e.target.value; set(); };
  $('#f-to', main).onchange = (e) => { F.to = e.target.value; set(); };
  if ($('#f-clear', main)) $('#f-clear', main).onclick = () => { Object.assign(F, { kind: '', from: '', to: '', unread: false }); set(); };
  if ($('#ev-sel', main)) $('#ev-sel', main).onclick = () => { selecting = !selecting; chosen.clear(); set(); };
  if (selecting) {
    $('#sel-all', main).onchange = (e) => { chosen.clear(); if (e.target.checked) d.items.forEach(x => chosen.add(x.id)); set(); };
    $('#sel-read', main).onclick = () => mark(main, [...chosen], true);
    $('#sel-unread', main).onclick = () => mark(main, [...chosen], false);
    $('#sel-del', main).onclick = () => del(main, [...chosen]);
  }
  for (const li of $$('#ev-list .ev-row', main)) {
    const id = Number(li.dataset.id), e = d.items.find(x => x.id === id);
    const open = () => { location.hash = '#/events/' + id; };
    const cb = $('input[type=checkbox]', li);
    if (cb) cb.onchange = () => { cb.checked ? chosen.add(id) : chosen.delete(id); set(); };
    $('.ev-main', li).onclick = () => { if (selecting) { cb.checked = !cb.checked; cb.onchange(); } else open(); };
    $('.icon-btn', li).onclick = (ev) => { ev.stopPropagation(); del(main, [id]); };
    $('.ev-del', li).onclick = () => del(main, [id]);
    swipe(li, () => del(main, [id]));
    li._menu = [e, open];
  }
}
function row(e) {
  const [dl, dc] = DELIV[e.delivery] || DELIV.none;
  return h`<li class="ev-row ${e.seen ? '' : 'unread'}" data-id="${e.id}"><div class="ev-del">🗑️ מחיקה</div><div class="ev-in">
    ${selecting ? h`<input type="checkbox" aria-label="בחירה" ${chosen.has(e.id) ? raw('checked') : ''}>` : ''}
    <div class="main ev-main grow click"><b class="t" style="${e.seen ? '' : 'color:var(--brand)'}">${e.short}</b>
      <span class="tiny muted">${e.when}${e.actor ? h` · ${e.actor}` : ''}${!e.seen ? ' · לא נקראה' : ''}</span><span class="tiny">${String(e.detail || '').split('\n')[0]}</span>
      ${O() && dl ? h`<span class="chip ${dc}" style="margin-top:4px;align-self:flex-start">${dl}</span>` : ''}</div>
    ${selecting ? '' : kebab([
      { icon: '👁️', label: 'צפייה בפרטים', fn: () => { location.hash = '#/events/' + e.id; } },
      { icon: e.seen ? '●' : '✓', label: e.seen ? 'סימון כלא נקראה' : 'סימון כנקראה', fn: () => mark(document.getElementById('main'), [e.id], !e.seen) },
      { icon: '🗑️', label: 'מחיקה', danger: true, fn: () => del(document.getElementById('main'), [e.id]) },
    ], { label: 'פעולות על ההתראה' })}
    <button class="icon-btn" type="button" aria-label="מחיקת ההתראה" title="מחיקה">🗑️</button></div></li>`;
}
// החלקה שמאלה (כמו באייפון): מעבר לסף — מוחק; פחות — חוזר למקום
function swipe(li, onDelete) {
  const inner = $('.ev-in', li); let x0 = null, y0 = 0, dx = 0, lock = null;
  li.addEventListener('touchstart', (e) => { if (selecting) return; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lock = null; inner.style.transition = 'none'; }, { passive: true });
  li.addEventListener('touchmove', (e) => {
    if (x0 === null) return;
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (lock === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) lock = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
    if (lock !== 'x') return;
    dx = Math.min(0, mx); inner.style.transform = `translateX(${dx}px)`;
  }, { passive: true });
  li.addEventListener('touchend', () => {
    if (x0 === null) return; x0 = null; inner.style.transition = '';
    if (lock === 'x' && dx < -Math.min(140, li.offsetWidth * 0.35)) { inner.style.transform = `translateX(-100%)`; setTimeout(onDelete, 120); }
    else if (lock === 'x' && dx < -50) inner.style.transform = 'translateX(-96px)';
    else inner.style.transform = '';
  });
}
async function mark(main, ids, seen) {
  if (!ids.length) return;
  const r = await api('POST', '/api/events/seen', { ids, seen });
  setUnseen(r.unseen); chosen.clear(); await keep(main);
  toast(seen ? 'סומן כנקרא' : 'סומן כלא נקרא');
}
async function markAll(main) { const r = await api('POST', '/api/events/seen-all', {}); setUnseen(r.unseen); await keep(main); toast('כל ההתראות סומנו כנקראו'); }
async function doDelete(main, body, msg) {
  const r = await api('POST', '/api/events/delete', body);
  setUnseen(r.unseen); chosen.clear(); if (selecting && body.all) selecting = false;
  await keep(main);
  if (!r.ids.length) return toast('אין התראות למחיקה');
  undoToast(msg(r.ids.length), async () => { const x = await api('POST', '/api/events/restore', { ids: r.ids }); setUnseen(x.unseen); if (location.hash.startsWith('#/events')) await keep(main); });
}
const del = (main, ids) => doDelete(main, { ids }, (n) => n === 1 ? 'ההתראה נמחקה' : `נמחקו ${n} התראות`);
const delRead = (main) => doDelete(main, { read: true }, (n) => `נמחקו ${n} התראות שנקראו`);
async function delAll(main, n) {
  const ok = await confirmAction({ title: 'מחיקת כל ההתראות', what: 'כל ההתראות במרכז שלך', name: `${n} התראות`, needReason: false, okLabel: 'מחיקת הכול',
    effects: ['הרשימה תתרוקן והמונה בפעמון יתאפס', 'הפעולות עצמן, יומן הפעילות והבקשות הממתינות לא נמחקים', 'אפשר לבטל תוך 10 שניות'] });
  if (ok === null) return;
  await doDelete(main, { all: true }, (k) => `נמחקו כל ההתראות (${k})`);
}
async function keep(main) { if (location.hash.startsWith('#/events') && !/^#\/events\/\d/.test(location.hash)) { const y = scrollY; await eventsView(main); scrollTo(0, y); } }

// ---------- סל מחזור (מנהל ראשי) ----------
const B = { q: '', kind: '', show: 'deleted' };
const binChosen = new Set();
export async function binView(main) {
  if (!O()) { main.innerHTML = h`<div class="err-box">סל המחזור זמין למנהל הראשי בלבד</div>`.s; return; }
  const d = await get(`/api/bin?q=${encodeURIComponent(B.q)}&kind=${B.kind}&show=${B.show}`);
  for (const id of [...binChosen]) if (!d.items.some(x => x.id === id && x.status === 'deleted')) binChosen.delete(id);
  main.innerHTML = h`<div class="row" style="margin-bottom:8px;align-items:center"><a class="btn ghost sm" href="#/more">→</a><h1 class="grow">♻️ סל מחזור</h1>
      ${kebab([{ icon: '⚙️', label: `זמן שמירה: ${d.days} ימים`, fn: () => binDays(main, d.days) }], { label: 'הגדרות סל המחזור' })}</div>
    <p class="small muted">לקוחות, מוצרים, ספקים, משתמשים והזמנות שנמחקו נשמרים כאן ${d.days} ימים ואפשר לשחזר אותם. תנועות כספיות, קבלות ויומן האבטחה לא נמחקים לעולם — הם מבוטלים או מתוקנים ונשמרים בהיסטוריה.</p>
    <div class="card" style="padding:10px"><div class="grid2">
      ${field('חיפוש', raw(`<input id="b-q" value="${B.q.replace(/"/g, '&quot;')}" placeholder="שם, מי מחק, סיבה">`))}
      ${field('סוג', raw(`<select id="b-k"><option value="">הכול</option>${d.kinds.map(k => `<option value="${k.v}" ${B.kind === k.v ? 'selected' : ''}>${k.label}</option>`).join('')}</select>`))}
      ${field('הצגה', raw(`<select id="b-s"><option value="deleted" ${B.show === 'deleted' ? 'selected' : ''}>ממתינים לשחזור</option><option value="restored" ${B.show === 'restored' ? 'selected' : ''}>שוחזרו</option><option value="purged" ${B.show === 'purged' ? 'selected' : ''}>נמחקו לצמיתות</option><option value="all" ${B.show === 'all' ? 'selected' : ''}>הכול</option></select>`))}
    </div></div>
    ${binChosen.size ? h`<div class="sel-bar"><span class="grow small">נבחרו <b class="num">${binChosen.size}</b></span><button class="btn sm good" id="b-rs" type="button">♻️ שחזור הנבחרים</button><button class="btn sm sec" id="b-cl" type="button">ניקוי</button></div>` : ''}
    <div class="card" style="padding:4px 10px">${d.items.length ? h`<ul class="list">${d.items.map(x => h`<li data-id="${x.id}">
      ${x.status === 'deleted' ? h`<input type="checkbox" class="pick" aria-label="בחירה" ${binChosen.has(x.id) ? raw('checked') : ''}>` : ''}
      <div class="main"><b>${x.label}</b><span class="tiny"><span class="chip">${x.kind}</span> ${x.status === 'restored' ? h`<span class="chip paid">שוחזר ${dt(x.restoredAt)} · ${x.restoredBy || ''}</span>` : x.status === 'purged' ? h`<span class="chip void">נמחק לצמיתות</span>` : ''}</span>
        <span class="tiny muted">נמחק ${dt(x.at)} · ${x.by || ''}${x.approvedBy ? h` · אושר ע״י ${x.approvedBy}` : ''}${x.reason ? h` · סיבה: ${x.reason}` : ''}</span>
        ${x.status === 'deleted' ? h`<span class="tiny muted">יימחק לצמיתות ב־${dmy(new Date(x.expiresAt).toISOString().slice(0, 10))}</span>` : ''}</div>
      ${kebab([
        { icon: '👁️', label: 'הנתונים המקוריים', fn: () => original(x) },
        { icon: '♻️', label: 'שחזור', good: true, hide: x.status !== 'deleted', fn: () => restore(main, [x.id], x.label) },
      ])}</li>`)}</ul>` : h`<p class="muted" style="text-align:center;padding:24px 0">סל המחזור ריק</p>`}</div>`.s;
  let t;
  $('#b-q', main).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { B.q = e.target.value.trim(); binView(main).then(() => { const i = $('#b-q', main); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 300); };
  $('#b-k', main).onchange = (e) => { B.kind = e.target.value; binView(main); };
  $('#b-s', main).onchange = (e) => { B.show = e.target.value; binView(main); };
  $$('li[data-id] input.pick', main).forEach(cb => cb.onchange = () => { const id = Number(cb.closest('li').dataset.id); cb.checked ? binChosen.add(id) : binChosen.delete(id); keepBin(main); });
  if ($('#b-rs', main)) $('#b-rs', main).onclick = () => restore(main, [...binChosen]);
  if ($('#b-cl', main)) $('#b-cl', main).onclick = () => { binChosen.clear(); keepBin(main); };
}
async function keepBin(main) { const y = scrollY; await binView(main); scrollTo(0, y); }
async function restore(main, ids, label) {
  const ok = await confirmAction({ title: 'שחזור מסל המחזור', what: ids.length === 1 ? 'שחזור' : `שחזור ${ids.length} רשומות`, name: label, needReason: false, danger: false, okLabel: '♻️ שחזור',
    effects: ['הרשומה תחזור למקומה עם הנתונים המקוריים', 'לפני השחזור נבדקות כפילויות והתנגשויות (טלפון, שם, דוא״ל, שותף משויך)', 'משתמש ששוחזר חוזר במצב מושעה — יש להפעיל אותו ידנית', ...(ids.length > 1 ? ['שחזור של כמה רשומות יחד דורש אימות בקוד מהדוא״ל'] : [])] });
  if (ok === null) return;
  try { const r = await api('POST', '/api/bin/restore', { ids }); binChosen.clear(); await keepBin(main); toast(`שוחזר: ${r.restored.join(', ')}`); }
  catch (e) { toast(e.message, true); }
}
function original(x) {
  const hide = /pass|hash|token|code|secret|totp/i;
  const rows = Object.entries(x.data || {}).filter(([k, v]) => !hide.test(k) && v !== null && v !== '' && typeof v !== 'object');
  import('./core.js').then(({ sheet }) => sheet(`הנתונים המקוריים · ${x.label}`, h`<table class="t"><tbody>${rows.map(([k, v]) => h`<tr><td class="muted">${k}</td><td>${String(v)}</td></tr>`)}</tbody></table>`));
}
async function binDays(main, days) {
  const { sheet, bindSubmit } = await import('./core.js');
  const s = sheet('זמן שמירה בסל המחזור', h`${field('ימים (7–3650)', raw(`<input id="bd" inputmode="numeric" value="${days}">`), 'אחרי הזמן הזה רשומה שלא שוחזרה נמחקת לצמיתות (רק אם אין לה תנועות). תנועות כספיות ויומני אבטחה לא נמחקים לעולם.')}<button class="btn block good" id="bd-ok">שמירה</button>`);
  bindSubmit(s.el, '#bd-ok', async () => { await api('POST', '/api/bin/settings', { days: Number($('#bd', s.el).value) }); s.close(true); await keepBin(main); toast('נשמר'); });
}
export { refresh };

// עזרים לדפדפן: קריאות לשרת (עם מפתח חד-פעמי ואימות חוזר), עיצוב סכומים ותאריכים לפי ישראל, חלונות והודעות.
export const S = { me: null, partners: [], settings: {}, meta: { methods: [], categories: [] }, unseen: 0 };

// ---------- תבניות HTML בטוחות ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
const val = (v) => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : v === null || v === undefined || v === false ? '' : esc(v);
export const h = (str, ...vals) => raw(str.reduce((a, s, i) => a + s + (i < vals.length ? val(vals[i]) : ''), ''));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- עיצוב ----------
const nf = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 });
// סכום כסף: שלם — בלי אגורות; עם אגורות — תמיד שתי ספרות (5,262.50)
const nf2 = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (ag) => { const v = Math.abs(ag || 0); return v % 100 ? nf2.format(v / 100) : nf.format(v / 100); };
export const ils = (ag) => raw(`<span class="num">${(ag < 0 ? '-' : '') + money(ag)}&nbsp;₪</span>`);
export const ilsT = (ag) => '\u2066' + (ag < 0 ? '-' : '') + money(ag) + ' ₪\u2069';
export const range = (a, b) => raw(`<span class="num">${a.split('-').reverse().join('.')} – ${b.split('-').reverse().join('.')}</span>`);
export const n = (x) => raw(`<span class="num">${nf.format(x || 0)}</span>`);
export const dmy = (d) => (d ? d.split('-').reverse().join('.') : '');
const TZ = 'Asia/Jerusalem';
export const todayIL = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const dt = (t) => t ? new Date(t).toLocaleString('he-IL', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
export const addDays = (d, k) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
export const addMonths = (d, k) => { const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + k, 1, 12)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0, 12)).getUTCDate(); t.setUTCDate(Math.min(dd, last)); return t.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const toAg = (v) => Math.round(Number(String(v ?? '').replace(/[₪,\s]/g, '') || 0) * 100);
export const pname = (id) => S.partners.find(p => p.id === Number(id))?.name || '';
export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const STATUS = { paid: 'שולם', overdue: 'בפיגור', planned: 'מתוכנן' };

// ---------- קריאות לשרת ----------
export class ApiError extends Error { constructor(status, data) { super(data.error || 'שגיאה'); this.status = status; this.data = data; } }
// שינוי של שותף בפיקוח לא נכנס לחשבון: נשמר כבקשה לאישור. האות הזה עוצר את המשך הטופס בשקט.
export class PendingSignal extends Error { constructor(data) { super(''); this.pending = data; } }
export const supervised = () => !!S.me && !S.me.isOwner && !!S.me.canWrite;
function pendingNotice(d) {
  const who = d.owner || S.me?.ownerName || 'המנהל הראשי';
  const s = sheet(d.draft ? 'נשמר בטיוטה' : `נשלח ל${who} לאישור`, h`
    <div class="${d.draft ? 'note-box' : 'ok-box'}">${d.draft ? 'השורה נוספה לטיוטה. אפשר להמשיך להוסיף שורות ולשלוח הכול יחד.' : `הבקשה ממתינה לאישור של ${who}. היתרות והקופה יתעדכנו רק אחרי האישור.`}</div>
    ${d.summary ? h`<p>${d.summary}</p>` : ''}
    <div class="row" style="gap:8px"><a class="btn grow" href="#/requests/${d.requestId}">${d.draft ? 'לטיוטה' : 'לבקשה'}</a><button class="btn sec grow" id="pc">סגירה</button></div>`);
  $('#pc', s.el).onclick = () => s.close(true);
  $('a', s.el).onclick = () => s.close(true);
}
export async function api(method, url, body, opts = {}) {
  const headers = { 'X-Req': '1' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.idem) headers['Idempotency-Key'] = opts.idem;
  if (S.draftNext && method !== 'GET') headers['X-Request-Mode'] = 'draft';
  let res;
  try { res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch { throw new ApiError(0, { error: 'אין חיבור לשרת. הפעולה לא נשלחה או שלא התקבל אישור — אפשר לנסות שוב בבטחה, היא לא תירשם פעמיים.' }); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 403 && data.reauth && !opts.noReauth) {
    const ok = await askReauth();
    if (ok) return api(method, url, body, { ...opts, noReauth: true });
  }
  if (res.status === 401 && !opts.public && !/^#\/(login|setup|join|reset|activate)/.test(location.hash)) location.hash = '#/login';
  if (!res.ok) throw new ApiError(res.status, data);
  if (data && data.pending && method !== 'GET' && !opts.raw) { pendingNotice(data); throw new PendingSignal(data); }
  return data;
}
export const get = (u) => api('GET', u);
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random());

// ---------- מסך קוד האימות מהדוא״ל (כניסה, שחזור סיסמה, אימות חוזר, שינוי סיסמה/דוא״ל) ----------
// info: מה שהשרת החזיר (emailMasked, email2Masked, expiresAt, resendAt, sent). הודעת ״נשלח״ מוצגת רק אם ספק הדיוור אישר.
// הזמנים מחושבים יחסית לרגע הקבלה (resendAt = רגע השליחה + 30 שניות), כדי ששעון לא מדויק בטלפון לא ישבש את הספירה.
const RESEND_SEC = 30;
// קוד שהודבק: ספרות בכל כתב הופכות לספרות רגילות; רווחים, מקפים וסימני כיוון נסתרים (RTL/LTR) מוסרים. אפסים בהתחלה נשמרים.
const ZEROS = [0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040, 0xff10];
export const normCode = (s) => [...String(s ?? '')].map(ch => { const cp = ch.codePointAt(0); const z = ZEROS.find(z => cp >= z && cp <= z + 9); return z === undefined ? '' : String(cp - z); }).join('');
// שדה קוד: בלי maxlength (כדי שהדבקה עם רווח או סימן נסתר בהתחלה לא תחתוך את הספרה האחרונה), כיוון משמאל לימין, מילוי אוטומטי מהדוא״ל/SMS
export function bindOtp(inp, onFull) {
  const fix = () => { const v = normCode(inp.value).slice(0, 6); if (v !== inp.value) inp.value = v; return v; };
  inp.addEventListener('paste', (e) => {
    const t = (e.clipboardData || window.clipboardData)?.getData('text');
    if (t == null) return;
    e.preventDefault(); inp.value = normCode(t).slice(0, 6); inp.dispatchEvent(new Event('input'));
  });
  inp.addEventListener('input', () => { if (fix().length === 6 && onFull) onFull(inp.value); });
  return fix;
}
const otpInput = (id) => `<input id="${id}" class="otp ltr" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="one-time-code" placeholder="••••••" aria-label="קוד בן 6 ספרות">`;
export function codeBox(el, { info, onVerify, onResend, onBack, backLabel = 'חזרה למסך ההתחברות', note = '', extra } = {}) {
  const two = !!info.email2Masked;
  let exp = 0, rs = 0, busy = false, timer;
  const stamp = (o) => { const sent = (o.resendAt || 0) - RESEND_SEC * 1000; exp = Date.now() + Math.max(0, (o.expiresAt || 0) - sent); rs = Date.now() + Math.max(0, (o.resendAt || 0) - sent); };
  stamp(info);
  el.innerHTML = h`<h2>אימות באמצעות דואר אלקטרוני</h2>
    <div id="cb-sent">${info.sent ? h`<div class="ok-box small">${two ? h`שלחנו קוד בן 6 ספרות לכל אחת מהכתובות: <span class="num ltr">${info.emailMasked}</span> (הנוכחית) ו-<span class="num ltr">${info.email2Masked}</span> (החדשה).` : h`שלחנו קוד בן 6 ספרות אל <span class="num ltr">${info.emailMasked}</span>.`}</div>` : ''}</div>
    ${note ? h`<p class="small muted">${note}</p>` : ''}
    ${field(two ? h`הקוד שנשלח לכתובת הנוכחית (${info.emailMasked})` : 'קוד האימות מהדוא״ל', raw(otpInput('oc')))}
    ${two ? field(h`הקוד שנשלח לכתובת החדשה (${info.email2Masked})`, raw(otpInput('oc2'))) : ''}
    <p class="small" id="cb-exp" aria-live="polite"></p>
    <div id="cb-err" aria-live="assertive"></div>
    <button class="btn block" id="cb-go">אישור</button>
    <div class="row" style="gap:8px;margin-top:8px;align-items:center"><button class="btn ghost sm" id="cb-rs">שליחת קוד חדש</button><span class="tiny muted" id="cb-rst"></span></div>
    ${onBack ? h`<button class="btn ghost block" id="cb-back" style="margin-top:6px">${backLabel}</button>` : ''}
    <p class="tiny muted">הקוד תקף 5 דקות ולשימוש חד-פעמי. לא מוצאים את ההודעה? בדקו בתיקיית הספאם או ״קידומי מכירות״. אין להעביר את הקוד לאיש.</p>
    <div id="cb-extra"></div>`;
  const i1 = $('#oc', el), i2 = $('#oc2', el);
  const err = (m) => { $('#cb-err', el).innerHTML = m ? h`<div class="err-box">${m}</div>`.s : ''; };
  const mm = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const tick = () => {
    if (!el.isConnected) return clearInterval(timer);
    const left = exp - Date.now(), w = rs - Date.now();
    $('#cb-exp', el).innerHTML = left > 0 ? h`הקוד תקף עוד <b class="num">${mm(left)}</b>`.s : h`<span class="bad">תוקף הקוד פג. בקשו קוד חדש.</span>`.s;
    const b = $('#cb-rs', el); b.disabled = w > 0 || busy;
    $('#cb-rst', el).textContent = w > 0 ? `אפשר לבקש קוד חדש בעוד ${Math.ceil(w / 1000)} שניות` : '';
  };
  const clean = (inp) => { const v = normCode(inp.value).slice(0, 6); if (v !== inp.value) inp.value = v; return v; };
  const ready = () => clean(i1).length === 6 && (!i2 || clean(i2).length === 6);
  const submit = async () => {
    if (busy) return;
    if (!ready()) { err(two ? 'יש להזין את שני הקודים, 6 ספרות בכל אחד' : 'יש להזין את 6 הספרות מהדוא״ל'); return; }
    if (exp - Date.now() <= 0) { err('תוקף הקוד פג. בקשו קוד חדש.'); return; }
    busy = true; err(''); i1.disabled = true; if (i2) i2.disabled = true; $('#cb-go', el).disabled = true; $('#cb-go', el).textContent = 'בודק…';
    try { await onVerify(i1.value, i2?.value); clearInterval(timer); return; }
    catch (e) {
      err(e.message);
      if (e.data?.restart) { $('#cb-go', el).classList.add('hidden'); }
      i1.value = ''; if (i2) i2.value = '';
    }
    busy = false; i1.disabled = false; if (i2) i2.disabled = false; $('#cb-go', el).disabled = false; $('#cb-go', el).textContent = 'אישור'; i1.focus(); tick();
  };
  for (const inp of [i1, i2].filter(Boolean)) {
    inp.addEventListener('paste', (e) => { const t = e.clipboardData?.getData('text'); if (t == null) return; e.preventDefault(); inp.value = normCode(t).slice(0, 6); inp.dispatchEvent(new Event('input')); });
    inp.addEventListener('input', () => { clean(inp); if (inp === i1 && i2 && i1.value.length === 6 && i2.value.length < 6) i2.focus(); if (ready()) submit(); });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
  }
  $('#cb-go', el).onclick = submit;
  $('#cb-rs', el).onclick = async () => {
    if (busy) return;
    busy = true; tick(); err('');
    try {
      const o = await onResend();
      stamp(o); i1.value = ''; if (i2) i2.value = '';
      $('#cb-go', el).classList.remove('hidden');
      $('#cb-sent', el).innerHTML = !o.sent ? h`<div class="note-box small">הבקשה התקבלה. אם הפרטים שייכים לחשבון פעיל, נשלח קוד חדש והקוד הקודם בוטל.</div>`.s : h`<div class="ok-box small">נשלח קוד חדש${o.email2Masked ? ' לשתי הכתובות' : h` אל <span class="num ltr">${o.emailMasked || info.emailMasked}</span>`}. הקוד הקודם כבר לא תקף.</div>`.s;
      i1.focus();
    } catch (e) { err(e.message); }
    busy = false; tick();
  };
  if (onBack) $('#cb-back', el).onclick = () => { clearInterval(timer); onBack(); };
  if (extra) extra($('#cb-extra', el));
  tick(); timer = setInterval(tick, 1000);
  setTimeout(() => i1.focus(), 60);
  return { stop: () => clearInterval(timer) };
}

// אימות חוזר לפני פעולה רגישה: קוד נשלח לדוא״ל הרשום
function askReauth() {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet('אימות חוזר', h`<p class="muted small">לפעולה הזו נדרש אימות נוסף.</p><div id="ra"><p>שולח קוד לדוא״ל…</p></div>`, { onClose: () => { if (!done) resolve(false); } });
    const box = $('#ra', s.el);
    api('POST', '/api/auth/reauth/send', {}, { noReauth: true }).then((o) => {
      let ch = o.challenge;
      codeBox(box, {
        info: o,
        onVerify: async (code) => { await api('POST', '/api/auth/reauth', { challenge: ch, code }, { noReauth: true }); done = true; s.close(true); resolve(true); },
        onResend: () => api('POST', '/api/auth/reauth/resend', { challenge: ch }, { noReauth: true }),
        onBack: () => s.close(), backLabel: 'ביטול',
      });
    }).catch((e) => { box.innerHTML = h`<div class="err-box">${e.message}</div>`.s; });
  });
}

// ---------- חלון תחתון ----------
export function sheet(title, body, { onClose } = {}) {
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = h`<div class="sheet" role="dialog" aria-modal="true"><header><h2>${title}</h2><button class="x" aria-label="סגירה">✕</button></header><div class="sheet-body">${body}</div></div>`.s;
  document.body.appendChild(bg);
  document.body.style.overflow = 'hidden';
  let closed = false;
  const close = (silent) => { if (closed) return; closed = true; bg.remove(); if (!$('.sheet-bg')) document.body.style.overflow = ''; if (!silent && onClose) onClose(); };
  $('.x', bg).onclick = () => close();
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  return { el: $('.sheet-body', bg), close, root: bg };
}

export function toast(msg, bad = false) {
  if (!msg) return;
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), bad ? 6000 : 3000);
}

// טופס: שליחה אחת בכל פעם, מפתח חד-פעמי לכל פתיחת טופס (שליחה חוזרת אחרי ניתוק לא נרשמת פעמיים)
export function bindSubmit(root, btnSel, fn) {
  const key = newKey();
  const btn = $(btnSel, root);
  const box = document.createElement('div'); btn.before(box);
  // שותף בפיקוח: כל שמירה נשלחת לאישור המנהל, ואפשר גם לצבור שורות בטיוטה
  if (supervised() && !btn.dataset.direct) {
    btn.textContent = `שלח ל${S.me.ownerName || 'המנהל'} לאישור`;
    const dr = document.createElement('button'); dr.className = 'btn ghost block'; dr.textContent = 'שמירה בטיוטה'; dr.type = 'button';
    btn.after(dr); dr.onclick = () => { S.draftNext = true; btn.onclick(); };
  }
  btn.onclick = async () => {
    if (btn.disabled) { S.draftNext = false; return; }
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'שולח…'; box.innerHTML = '';
    try { await fn(key); }
    catch (e) {
      if (e instanceof PendingSignal) { const bg = root.closest('.sheet-bg'); if (bg) { bg.remove(); if (!document.querySelector('.sheet-bg')) document.body.style.overflow = ''; } return; }
      if (!e.silent) box.innerHTML = h`<div class="err-box">${e.message}</div>`.s;
    }
    finally { S.draftNext = false; btn.disabled = false; btn.textContent = label; }
  };
}

export const partnerOptions = (sel) => S.partners.map(p => h`<option value="${p.id}" ${Number(sel) === p.id ? raw('selected') : ''}>${p.name}</option>`);
export const field = (label, input, hint) => h`<label class="f"><span>${label}</span>${input}${hint ? h`<div class="hint">${hint}</div>` : ''}</label>`;

// קובץ אסמכתה: צילום מהמצלמה או קובץ, מוקטן ונשלח לשרת (מוצפן שם)
export function fileField(id, label = 'צילום אסמכתה (לא חובה)') {
  return h`<label class="f"><span>${label}</span><input type="file" id="${id}" accept="image/*,application/pdf" capture="environment"><div class="hint" id="${id}-st"></div></label>`;
}
export async function uploadFrom(root, id) {
  const inp = $('#' + id, root); const f = inp?.files?.[0]; if (!f) return null;
  $('#' + id + '-st', root).textContent = 'מעלה…';
  let blob = f, mime = f.type || 'application/octet-stream';
  if (/^image\//.test(mime) && f.size > 900 * 1024) {
    const img = await createImageBitmap(f).catch(() => null);
    if (img) { const sc = Math.min(1, 1800 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = img.width * sc; c.height = img.height * sc; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82)); mime = 'image/jpeg'; }
  }
  const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  const out = await api('POST', '/api/files', { data, mime, name: f.name });
  $('#' + id + '-st', root).textContent = 'צורף ✓';
  return out.id;
}

// תיאור תנועה מהשרת: קטעי טקסט, חלקם קישורים לכרטיס (לקוח, ספק, רכישה)
export const segs = (arr = []) => raw(arr.map(s => s.href && /^#\/[\w/?=&.-]*$/.test(s.href) ? `<a href="${esc(s.href)}">${esc(s.t)}</a>` : esc(s.t)).join(''));

// ---------- כלים אחידים לניהול רשומות ----------
// רענון המסך הנוכחי בלי לאבד את מיקום הגלילה (אחרי עריכה, מחיקה או שחזור)
export async function refresh() { const y = window.scrollY; S.keepScroll = true; try { await S.route?.(); } finally { S.keepScroll = false; } window.scrollTo(0, y); }
// מונה הפעמון: מתעדכן מיד מתשובת השרת
export function setUnseen(n) { S.unseen = n; const b = document.getElementById('unseen'); if (b) { b.textContent = n; b.classList.toggle('hidden', !n); } }

// תפריט ⋮: פריטים [{ icon, label, fn, danger, good, hide }]. נפתח ליד הכפתור, נסגר בלחיצה בחוץ, בגלילה או ב־Esc.
const KEBABS = new Map();
export function kebab(items, { label = 'פעולות' } = {}) {
  const list = items.filter(x => x && !x.hide);
  if (!list.length) return raw('');
  const id = 'k' + Math.random().toString(36).slice(2, 9);
  KEBABS.set(id, list);
  if (KEBABS.size > 400) KEBABS.delete(KEBABS.keys().next().value);
  return raw(`<button class="kebab" type="button" data-kebab="${id}" aria-label="${esc(label)}" aria-haspopup="menu">⋮</button>`);
}
function closeMenus() { $$('.kmenu').forEach(m => m.remove()); }
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-kebab]');
  if (!b) { if (!e.target.closest?.('.kmenu')) closeMenus(); return; }
  e.preventDefault(); e.stopPropagation();
  const open = $('.kmenu'); closeMenus(); if (open && open.dataset.for === b.dataset.kebab) return;
  const items = KEBABS.get(b.dataset.kebab) || [];
  const m = document.createElement('div'); m.className = 'kmenu'; m.setAttribute('role', 'menu'); m.dataset.for = b.dataset.kebab;
  m.innerHTML = items.map((x, i) => `<button type="button" role="menuitem" data-i="${i}" class="${x.danger ? 'danger' : x.good ? 'good' : ''}"><span>${esc(x.icon || '')}</span>${esc(x.label)}</button>`).join('');
  document.body.appendChild(m); menuY = window.scrollY;
  const r = b.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
  const top = r.bottom + mh + 8 > window.innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4;
  m.style.left = left + 'px'; m.style.top = (top + window.scrollY) + 'px';
  m.onclick = (ev) => { const it = ev.target.closest('[data-i]'); if (!it) return; closeMenus(); Promise.resolve().then(() => items[Number(it.dataset.i)].fn()).catch(err => { if (!(err instanceof PendingSignal)) toast(err.message, true); }); };
  m.querySelector('button')?.focus({ preventScroll: true });
}, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
let menuY = 0; // נסגר רק בגלילה של ממש, לא בתזוזה קטנה בזמן הנגיעה
window.addEventListener('scroll', () => { if ($('.kmenu') && Math.abs(window.scrollY - menuY) > 60) closeMenus(); }, { passive: true });

// חלון אישור מחיקה / ביטול: מה נמחק, סכום, מה יושפע, האם אפשר לשחזר, וסיבה.
// מחזיר את הסיבה ('' כשאין צורך בסיבה), או null אם בוטל.
export function confirmAction({ title = 'אישור מחיקה', what, name, amount, effects = [], restorable, needReason = true, okLabel = 'אישור מחיקה', danger = true, note } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet(title, h`
      <div class="${danger ? 'err-box' : 'note-box'}" style="margin-bottom:10px;white-space:normal">${what ? h`<div><b>${what}</b>${name ? h`: ${name}` : ''}</div>` : ''}${amount !== undefined && amount !== null ? h`<div>סכום: ${ils(amount)}</div>` : ''}</div>
      ${effects.length ? h`<p class="small"><b>מה יקרה:</b></p><ul class="small bullets">${effects.map(x => h`<li>${x}</li>`)}</ul>` : ''}
      ${restorable === true ? h`<p class="small">♻️ אפשר לשחזר מסל המחזור (תחת ״עוד״).</p>` : restorable === false ? h`<p class="small">הרשומה המקורית נשמרת בהיסטוריה ומסומנת כמבוטלת. אי אפשר להחזיר אותה — אפשר לרשום מחדש.</p>` : ''}
      ${note ? h`<p class="small muted">${note}</p>` : ''}
      ${needReason ? field('סיבה (חובה)', raw('<input id="ca-r" maxlength="300" placeholder="למשל: נרשם בטעות">')) : ''}
      <div id="ca-e"></div>
      <div class="row" style="gap:8px"><button class="btn sec grow" id="ca-no" type="button">ביטול</button><button class="btn ${danger ? 'danger' : 'good'} grow" id="ca-ok" type="button">${okLabel}</button></div>`,
      { onClose: () => { if (!done) resolve(null); } });
    $('#ca-no', s.el).onclick = () => s.close();
    $('#ca-ok', s.el).onclick = () => {
      const r = needReason ? $('#ca-r', s.el).value.trim() : '';
      if (needReason && !r) { $('#ca-e', s.el).innerHTML = h`<div class="err-box">יש לכתוב סיבה</div>`.s; $('#ca-r', s.el).focus(); return; }
      done = true; s.close(true); resolve(r);
    };
    setTimeout(() => $('#ca-r', s.el)?.focus(), 60);
  });
}

// הודעה עם כפתור ״ביטול״ (ברירת מחדל 10 שניות)
export function undoToast(msg, onUndo, secs = 10) {
  $$('.toast.undo').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast undo'; t.setAttribute('role', 'status');
  t.innerHTML = h`<span class="grow">${msg}</span><button type="button" class="btn sm">↩️ ביטול (<span class="num">${secs}</span>)</button>`.s;
  document.body.appendChild(t);
  let left = secs;
  const iv = setInterval(() => { left--; const c = t.querySelector('.num'); if (c) c.textContent = left; if (left <= 0) { clearInterval(iv); t.remove(); } }, 1000);
  t.querySelector('button').onclick = async () => { clearInterval(iv); t.remove(); try { await onUndo(); toast('הפעולה בוטלה ✓'); } catch (e) { toast(e.message, true); } };
}

// היסטוריית שינויים של רשומה (מנהל ראשי)
export async function historySheet(entity, id, title = 'היסטוריית שינויים') {
  const s = sheet(title, h`<p class="muted">טוען…</p>`);
  try {
    const rows = await get(`/api/history/${entity}/${id}`);
    s.el.innerHTML = rows.length ? h`<ul class="list">${rows.map(r => h`<li><div class="main"><b>${r.action}</b>
      <span class="tiny muted">${dt(r.at)} · ${r.by || ''}${r.approvedBy ? h` · אושר ע״י ${r.approvedBy}` : ''}</span>
      ${diffLines(r.before, r.after)}</div></li>`)}</ul>`.s : h`<p class="muted">אין שינויים מתועדים לרשומה הזו.</p>`.s;
  } catch (e) { s.el.innerHTML = h`<div class="err-box">${e.message}</div>`.s; }
}
const HIDE = /^(id|version|txn_id|created_at|updated_at|password|pass|hash|token|code|secret)/i;
const fmtV = (v) => v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
function diffLines(b, a) {
  b = b || {}; a = a || {};
  if (typeof b !== 'object' || typeof a !== 'object') return '';
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter(k => !HIDE.test(k) && fmtV(b[k]) !== fmtV(a[k])).slice(0, 12);
  return keys.length ? h`<div class="tiny">${keys.map(k => h`<div>${k}: <s class="muted">${fmtV(b[k]).slice(0, 80)}</s> ← <b>${fmtV(a[k]).slice(0, 80)}</b></div>`)}</div>` : '';
}
